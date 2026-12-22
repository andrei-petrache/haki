"""Invitations: while settings.invitations_enabled is on, signup needs one,
and the accounts in settings.invitation_user_ids can make a few. Off (the
default), signup is open and these endpoints answer 404.

The link carries the code in its fragment (PUBLIC_BASE_URL/invite#code=…),
which neither the proxy's log nor a Referer ever sees. It is shown once,
when made. No endpoint says whether a code is valid: signup alone tries
one, inside the login rate limit in Nginx.
"""

import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, func, select

from app.auth import CurrentUser, SessionDep
from app.config import settings
from app.errors import ApiError, ErrorCode
from app.invitation_codes import code_hash
from app.locks import lock_account
from app.models import Invitation
from app.schemas import IdPath, InvitationResponse, NewInvitationResponse


def require_enabled() -> None:
    """Off, the endpoints answer as if they did not exist."""
    if not settings.invitations_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")


router = APIRouter(
    prefix="/auth/me/invitations",
    tags=["auth"],
    dependencies=[Depends(require_enabled)],
)


def invitation_link(code: str) -> str:
    """Built from the setting, never from the request's Host header."""
    return f"{settings.public_base_url.rstrip('/')}/invite#code={code}"


@router.post(
    "", status_code=status.HTTP_201_CREATED, response_model=NewInvitationResponse
)
def create_invitation(
    current_user: CurrentUser, session: SessionDep
) -> NewInvitationResponse:
    """Make an invitation; its link is in this answer only. 403
    invitation_not_allowed for an account that may not invite, 409
    invitation_limit with INVITATIONS_MAX_OPEN open ones already."""
    if current_user.id not in settings.invitation_user_ids:
        raise ApiError(ErrorCode.INVITATION_NOT_ALLOWED)
    now = datetime.now(UTC)
    # One at a time per user, so the limit is exact
    lock_account(session, current_user)
    session.execute(
        delete(Invitation).where(
            Invitation.user_id == current_user.id, Invitation.expires_at <= now
        )
    )
    still_open = session.scalar(
        select(func.count())
        .select_from(Invitation)
        .where(Invitation.user_id == current_user.id)
    )
    if (still_open or 0) >= settings.invitations_max_open:
        raise ApiError(ErrorCode.INVITATION_LIMIT)
    code = secrets.token_urlsafe(32)
    invitation = Invitation(
        user_id=current_user.id,
        code_hash=code_hash(code),
        created_at=now,
        expires_at=now + timedelta(days=settings.invitation_days),
    )
    session.add(invitation)
    session.commit()
    return NewInvitationResponse(
        id=invitation.id,
        created_at=invitation.created_at,
        expires_at=invitation.expires_at,
        link=invitation_link(code),
    )


@router.get("", response_model=list[InvitationResponse])
def list_invitations(
    current_user: CurrentUser, session: SessionDep
) -> list[Invitation]:
    """The current user's open invitations, newest first. A used one is gone."""
    query = (
        select(Invitation)
        .where(
            Invitation.user_id == current_user.id,
            Invitation.expires_at > datetime.now(UTC),
        )
        .order_by(Invitation.id.desc())
    )
    return list(session.scalars(query))


@router.delete("/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_invitation(
    invitation_id: IdPath, current_user: CurrentUser, session: SessionDep
) -> Response:
    """Withdraw one of the current user's invitations: its link stops
    working. 404 for another user's, and for one that was just used: one
    DELETE decides, so 204 means that nobody signed up with it."""
    result = session.execute(
        delete(Invitation).where(
            Invitation.id == invitation_id, Invitation.user_id == current_user.id
        )
    )
    if result.rowcount != 1:
        raise ApiError(ErrorCode.INVITATION_NOT_FOUND)
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
