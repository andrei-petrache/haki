"""The endpoints of e-mail verification (app/verification.py has the rules).

Behind settings.email_verification_enabled (off until a real mail provider
exists); off, every endpoint answers 404 and signup sends nothing.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, select

from app.auth import CurrentUser, SessionDep
from app.config import settings
from app.errors import ApiError, ErrorCode
from app.models import EmailVerificationToken, User
from app.schemas import EmailVerificationConfirmIn, EmailVerificationResponse
from app.verification import LinkSenderDep, is_trusted, lock_user, token_hash


def require_enabled() -> None:
    """Off, the endpoints answer as if they did not exist."""
    if not settings.email_verification_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")


router = APIRouter(
    prefix="/auth/email-verification",
    tags=["auth"],
    dependencies=[Depends(require_enabled)],
)


def status_of(user: User) -> EmailVerificationResponse:
    return EmailVerificationResponse(
        verified=user.email_verified_at is not None, reminder=not is_trusted(user)
    )


@router.get("", response_model=EmailVerificationResponse)
def verification_status(current_user: CurrentUser) -> EmailVerificationResponse:
    """Whether the current user's address is verified, and whether to remind
    them: not for accounts older than the feature."""
    return status_of(current_user)


@router.post(
    "", status_code=status.HTTP_202_ACCEPTED, response_model=EmailVerificationResponse
)
def send_link(
    current_user: CurrentUser, session: SessionDep, links: LinkSenderDep
) -> EmailVerificationResponse:
    """Send the current user a new link; the ones before it stop working.
    Nothing is sent to an address already verified.

    429 above 3 links an hour or 6 a day to the address, those from signup
    included, also of an account deleted since. Retry-After says when.
    """
    wait = links.send(session, current_user)
    if wait:
        raise ApiError(ErrorCode.VERIFICATION_LIMIT, headers={"Retry-After": str(wait)})
    return status_of(current_user)


@router.post("/confirm", status_code=status.HTTP_204_NO_CONTENT)
def confirm(data: EmailVerificationConfirmIn, session: SessionDep) -> None:
    """Verify the address a link was sent to.

    No login: the link may open in another browser than the app's. It
    verifies the account the link was made for, whoever is signed in, and the
    answer never says which. 400 for a token that is unknown, expired, used,
    or replaced by a newer link, all alike.
    """
    tokens = EmailVerificationToken
    valid = select(tokens.user_id).where(
        tokens.token_hash == token_hash(data.token),
        tokens.expires_at > datetime.now(UTC),
    )
    owner = session.scalar(valid)
    user = None if owner is None else lock_user(session, owner)
    # Asked again under the lock: of two confirms at once, one finds it used
    if user is None or session.scalar(valid) is None:
        raise ApiError(ErrorCode.INVALID_VERIFICATION_TOKEN)
    user.email_verified_at = user.email_verified_at or datetime.now(UTC)
    session.execute(delete(tokens).where(tokens.user_id == user.id))
    session.commit()
