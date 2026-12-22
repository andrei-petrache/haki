from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import ColumnElement, and_, delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import MAX_SESSIONS, get_session
from app.errors import ApiError, ErrorCode
from app.invitation_codes import check_invitation, use_up_invitation
from app.models import Erasure, User
from app.schemas import (
    AccountDeleteIn,
    AccountSettingsIn,
    CalorieTargetIn,
    LoginRequest,
    LogoutOthersIn,
    PasswordChangeIn,
    SignupRequest,
    TokenResponse,
    UserResponse,
)
from app.security import (
    CLOCK_SKEW_SECONDS,
    TokenClaims,
    as_utc,
    create_access_token,
    decode_token,
    hash_password,
    password_stamp,
    renew_access_token,
    verify_password,
)
from app.verification import LinkSenderDep

router = APIRouter(prefix="/auth", tags=["auth"])

# The one Depends() every endpoint shares, so the limit counts them together
# (app/db.py says why there is one). Scope "function": the session closes
# before the response is sent, so a slow download never holds a connection.
SessionDep = Annotated[
    Session,
    Depends(get_session, scope="function", max_concurrency=MAX_SESSIONS),
]
bearer_scheme = HTTPBearer(auto_error=False)

# Checked when the email is unknown, so a failed login takes the same time
# whether or not the account exists (prevents probing for registered emails).
DUMMY_PASSWORD_HASH = hash_password("dummy-password-for-timing")


def unauthorized(code: ErrorCode) -> ApiError:
    """Build a 401 response that tells clients to use a bearer token."""
    return ApiError(code, headers={"WWW-Authenticate": "Bearer"})


def get_token_claims(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> TokenClaims:
    """The bearer token's claims, or 401. Not enough to let a request in: the
    user may be gone or have a new password (get_current_user)."""
    if credentials is None:
        raise unauthorized(ErrorCode.NOT_AUTHENTICATED)
    claims = decode_token(credentials.credentials)
    if claims is None:
        raise unauthorized(ErrorCode.INVALID_TOKEN)
    return claims


ClaimsDep = Annotated[TokenClaims, Depends(get_token_claims)]


def issued_for(claims: TokenClaims, user: User) -> bool:
    """Whether a valid token was issued for this very account, as it is now.

    Not after a password change or a logout of the other devices: the stamp
    moved. Nor when the login is older than the account: a restored or new
    database hands user ids out again, and a token signed before it would
    open the account that now has its id. The margin is for the clocks of
    two pods, and for accounts whose time the database's clock set.
    """
    created = as_utc(user.created_at).timestamp()
    return (
        claims.password_stamp == password_stamp(user.password_changed_at)
        and claims.signed_in_at >= created - CLOCK_SKEW_SECONDS
    )


def get_current_user(claims: ClaimsDep, session: SessionDep) -> User:
    """Resolve the user from the bearer token, or reject the request with 401."""
    user = session.get(User, claims.user_id)
    if user is None or not issued_for(claims, user):
        raise unauthorized(ErrorCode.INVALID_TOKEN)
    return user


def wrong_password() -> ApiError:
    """403, not 401: the token is valid, and clients sign out on a 401."""
    return ApiError(ErrorCode.WRONG_PASSWORD)


def token_for(user: User) -> TokenResponse:
    """A fresh token for the user, tied to their current password."""
    stamp = password_stamp(user.password_changed_at)
    return TokenResponse(access_token=create_access_token(user.id, stamp))


CurrentUser = Annotated[User, Depends(get_current_user)]


def as_loaded(user: User) -> ColumnElement[bool]:
    """The user's row, if it is still there and nothing moved its password
    stamp since this request loaded it.

    Checked by the write itself, so of several requests at once exactly one
    finds the row, and no lock is held while a password is hashed.
    """
    return and_(
        User.id == user.id,
        User.password_changed_at.is_not_distinct_from(user.password_changed_at),
    )


def save_account(session: Session, user: User, **values: Any) -> bool:
    """Write these columns of the user's row and commit. False, and nothing
    written, if another request ended this session or deleted the account."""
    query = update(User).where(as_loaded(user)).values(**values)
    saved = session.scalar(query.returning(User.id))
    session.commit()
    return saved is not None


def end_sessions(session: Session, user: User, **values: Any) -> TokenResponse | None:
    """End every session of the account by moving its password stamp, writing
    `values` with it, and return the only token that works from now on. None
    if another request was first, as in save_account."""
    now = datetime.now(UTC)
    if not save_account(session, user, password_changed_at=now, **values):
        return None
    # From `now`, never from the row read again: that could already hold the
    # stamp of a later change, which this request must not get a token for
    token = create_access_token(user.id, password_stamp(now))
    return TokenResponse(access_token=token)


@router.post(
    "/signup", status_code=status.HTTP_201_CREATED, response_model=UserResponse
)
def signup(data: SignupRequest, session: SessionDep, links: LinkSenderDep) -> User:
    """Register a new account.

    While INVITATIONS_ENABLED is on, this needs an invitation: 403
    invitation_required without one, 400 invalid_invitation if it cannot be
    used. Both come before the e-mail is looked at, so without a valid
    invitation nobody learns whether an address has an account.
    """
    # Before the password: a stranger costs no Argon2 hash
    check_invitation(session, data.invitation)
    user = User(
        email=data.email.lower(),
        password_hash=hash_password(data.password),
        # This clock, not the database's default: the tokens' login time comes
        # from it too, and issued_for compares the two
        created_at=datetime.now(UTC),
    )
    session.add(user)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise ApiError(ErrorCode.EMAIL_TAKEN) from None
    # In the same transaction, and after the user, the order in which deleting
    # an account locks them too: the other way round, the two can deadlock
    use_up_invitation(session, data.invitation)
    session.commit()
    session.refresh(user)
    # Nothing while EMAIL_VERIFICATION_ENABLED is off
    links.send(session, user)
    return user


@router.post("/login", response_model=TokenResponse)
def login(data: LoginRequest, session: SessionDep) -> TokenResponse:
    """Exchange valid credentials for an access token."""
    user = session.scalar(select(User).where(User.email == data.email.lower()))
    stored_hash = user.password_hash if user else DUMMY_PASSWORD_HASH
    password_ok = verify_password(data.password, stored_hash)
    if user is None or not password_ok:
        raise unauthorized(ErrorCode.INVALID_CREDENTIALS)
    return token_for(user)


@router.post("/renew", response_model=TokenResponse)
def renew(claims: ClaimsDep, current_user: CurrentUser) -> TokenResponse:
    """Exchange a token that is still valid for a new one, so that whoever
    keeps using the app stays logged in.

    The new token expires a full lifetime from now, but never later than
    session_max_days after the password was last given: from then on, 401.
    Nothing is stored and the old token keeps working until it expires, so
    several tabs may renew at once. No password is hashed: as cheap as any
    other request, so outside the login rate limit in Nginx.
    """
    return TokenResponse(access_token=renew_access_token(claims))


@router.post("/logout-others", response_model=TokenResponse)
def logout_others(
    data: LogoutOthersIn, current_user: CurrentUser, session: SessionDep
) -> TokenResponse:
    """End every other session of the account at once, keeping the password.
    Returns a fresh token, the only one that works from now on, for the
    device that asked.

    The current password is asked, 403 if it is wrong: with a stolen token
    alone, a thief could call this in a loop, take each new token and end
    every session the owner opens before they can change the password.
    """
    if not verify_password(data.password, current_user.password_hash):
        raise wrong_password()
    # A password change that landed in between has ended this session:
    # overwriting its stamp would let whoever knows the old password survive
    # the change
    token = end_sessions(session, current_user)
    if token is None:
        raise unauthorized(ErrorCode.INVALID_TOKEN)
    return token


@router.get("/me", response_model=UserResponse)
def me(current_user: CurrentUser) -> User:
    """Return the currently authenticated user."""
    return current_user


@router.put("/me", response_model=UserResponse)
def update_settings(
    data: AccountSettingsIn, current_user: CurrentUser, session: SessionDep
) -> User:
    """Set the current user's account settings: today only the language
    ("en", "ro", or null to follow the browser)."""
    if not save_account(session, current_user, language=data.language):
        raise unauthorized(ErrorCode.INVALID_TOKEN)
    return current_user


@router.put("/me/password", response_model=TokenResponse)
def change_password(
    data: PasswordChangeIn, current_user: CurrentUser, session: SessionDep
) -> TokenResponse:
    """Replace the current user's password, given the current one, and sign
    out everywhere else: every token issued before the change is refused
    from now on. Returns a fresh token for the device that made the change.

    403 if the current password is wrong: the token is fine, so not a 401,
    which clients rightly read as "signed out". That 401 comes if another
    request changed the password first: this session ended with it.
    """
    if not verify_password(data.current_password, current_user.password_hash):
        raise wrong_password()
    new_hash = hash_password(data.new_password)
    token = end_sessions(session, current_user, password_hash=new_hash)
    if token is None:
        raise unauthorized(ErrorCode.INVALID_TOKEN)
    return token


@router.put("/me/target", response_model=UserResponse)
def set_calorie_target(
    data: CalorieTargetIn, current_user: CurrentUser, session: SessionDep
) -> User:
    """Set the current user's daily calorie target, or clear it with null."""
    target = data.daily_calorie_target
    if not save_account(session, current_user, daily_calorie_target=target):
        raise unauthorized(ErrorCode.INVALID_TOKEN)
    return current_user


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    data: Annotated[AccountDeleteIn, Body()],
    current_user: CurrentUser,
    session: SessionDep,
) -> Response:
    """Delete the current user and every row of theirs, in one transaction,
    given the current password. 403 if it is wrong, and nothing is deleted.

    One DELETE of the user row: every table of user data hangs off users
    with ON DELETE CASCADE, directly or through its parent. Every table
    ending empty, including meal_entries' RESTRICT on foods and the
    exercises' deferred references, is checked on PostgreSQL by
    tests/integration/test_delete_account_pg.py. Every token of the account
    is refused afterwards: its user is gone. So is a second deletion sent
    at once, or one whose password was changed in the meantime (401).
    """
    if not verify_password(data.password, current_user.password_hash):
        raise wrong_password()
    query = delete(User).where(as_loaded(current_user)).returning(User.id)
    if session.scalar(query) is None:
        raise unauthorized(ErrorCode.INVALID_TOKEN)
    # In the same transaction: a restore from an older dump deletes the
    # account again (app/erasures.py); id and created_at, nothing personal
    session.add(
        Erasure(
            user_id=current_user.id,
            user_created_at=current_user.created_at,
            kind="account",
            erased_at=datetime.now(UTC),
        )
    )
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
