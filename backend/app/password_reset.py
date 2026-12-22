"""Password reset by e-mail: ask for a link, then set a new password with it.

The link carries a reset token in its fragment (PUBLIC_BASE_URL/reset#token=…),
which neither the proxy's log nor a Referer ever sees. The token is a JWT of
kind "reset" (app.security), valid 30 minutes and tied to the password stamp:
the reset changes the stamp, so a link works once, and any password change
kills the links sent before it. No token is stored.

Behind settings.password_reset_enabled (off in prod until a real mail
provider exists); off, both endpoints answer 404.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import Connection, Engine, delete, func, select
from sqlalchemy.orm import Session

from app.auth import SessionDep, end_sessions, issued_for
from app.config import settings
from app.errors import ApiError, ErrorCode
from app.mail import MailServerUnreachable, deliver, send_password_reset
from app.models import PasswordResetRequest, User
from app.schemas import (
    AcceptedResponse,
    PasswordResetConfirmIn,
    PasswordResetIn,
    TokenResponse,
)
from app.security import (
    create_reset_token,
    decode_reset_token,
    hash_password,
    password_stamp,
)
from app.verification import is_trusted

# Per account, so nobody can flood someone's mailbox. Counted in the
# database (two pods), under a lock on the user
MAX_REQUESTS_PER_HOUR = 3
WINDOW = timedelta(hours=1)
# The same answer whether or not the e-mail has an account
ACCEPTED = "If that e-mail has an account, a reset link is on its way"


def require_enabled() -> None:
    """Off, the endpoints answer as if they did not exist."""
    if not settings.password_reset_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")


router = APIRouter(
    prefix="/auth/password-reset",
    tags=["auth"],
    dependencies=[Depends(require_enabled)],
)


def reset_link(token: str) -> str:
    """Built from the setting, never from the request's Host header."""
    return f"{settings.public_base_url.rstrip('/')}/reset#token={token}"


def send_reset_link(bind: Engine | Connection, user_id: int | None) -> None:
    """Send the account a reset link, unless there is no account, its address
    still waits for its verification (app/verification.py), or it had
    MAX_REQUESTS_PER_HOUR already.

    All of it is decided here, after the answer: before it, the time taken
    would tell these cases apart.
    """
    if user_id is None:
        return
    # A session of its own: the request's is not for work after the response
    with Session(bind=bind) as session:
        # Locked until the commit, so requests at once are counted one by
        # one. NO KEY UPDATE does not block inserts of the user's own rows
        user = session.get(User, user_id, with_for_update={"key_share": True})
        if user is None or not is_trusted(user):
            return
        now = datetime.now(UTC)
        session.execute(
            delete(PasswordResetRequest).where(
                PasswordResetRequest.user_id == user.id,
                PasswordResetRequest.created_at < now - WINDOW,
            )
        )
        recent = session.scalar(
            select(func.count())
            .select_from(PasswordResetRequest)
            .where(PasswordResetRequest.user_id == user.id)
        )
        # The address stored for the account, never one from the request
        to = user.email
        token = create_reset_token(user.id, password_stamp(user.password_changed_at))
        allowed = (recent or 0) < MAX_REQUESTS_PER_HOUR
        request = PasswordResetRequest(user_id=user.id, created_at=now)
        if allowed:
            session.add(request)
            session.flush()
        request_id = request.id
        session.commit()
    # Outside the session: a slow mail server holds no database connection
    if allowed:
        try:
            send_password_reset(to, reset_link(token))
        except MailServerUnreachable:
            # Not sent, so not counted: an outage must not use up the limit
            with Session(bind=bind) as session, session.begin():
                sent = PasswordResetRequest.id == request_id
                session.execute(delete(PasswordResetRequest).where(sent))
            raise


@router.post("", status_code=status.HTTP_202_ACCEPTED, response_model=AcceptedResponse)
def request_reset(
    data: PasswordResetIn, session: SessionDep, background: BackgroundTasks
) -> AcceptedResponse:
    """Send a reset link to the account's e-mail, if there is an account.

    Always 202 with the same body, so nobody learns which e-mails have an
    account; above 3 requests an hour for one account, or to an unverified
    address, nothing is sent. Nor does the time to the answer tell: all that
    depends on the account comes after it. Only the lookup comes before, so an
    unreachable database is still a 503 and not a promise.
    """
    user_id = session.scalar(select(User.id).where(User.email == data.email.lower()))
    bind = session.get_bind()
    # Give the connection back now, not after the mail
    session.commit()
    background.add_task(deliver, send_reset_link, bind, user_id)
    return AcceptedResponse(detail=ACCEPTED)


@router.post("/confirm", response_model=TokenResponse)
def confirm_reset(data: PasswordResetConfirmIn, session: SessionDep) -> TokenResponse:
    """Set a new password with a reset token, and sign out everywhere: every
    token issued before is refused from now on. Returns a fresh token.

    400 for a token that is not a reset token (an access token never resets
    a password), has expired, or was used up since by a password change or
    by logging out the other devices, even one that lands at the same moment.
    """
    claims = decode_reset_token(data.token)
    user = None if claims is None else session.get(User, claims.user_id)
    if claims is None or user is None or not issued_for(claims, user):
        raise ApiError(ErrorCode.INVALID_RESET_TOKEN)
    values: dict[str, Any] = {"password_hash": hash_password(data.new_password)}
    # The link reached the mailbox, which is all a verification proves
    if settings.email_verification_enabled and user.email_verified_at is None:
        values["email_verified_at"] = datetime.now(UTC)
    token = end_sessions(session, user, **values)
    if token is None:
        raise ApiError(ErrorCode.INVALID_RESET_TOKEN)
    return token
