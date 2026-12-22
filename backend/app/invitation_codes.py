"""The code of an invitation, and what signup does with it.

The code is 32 random bytes; only its SHA-256 is stored, so a dump of the
database invites nobody. Using it up is one DELETE in the transaction that
creates the account: of two signups with one code, the second waits for the
first, then finds no row and creates nothing; an address already taken
leaves the code as it was.

The endpoints are in app/invitations.py; this module knows nothing of
app.auth, which imports it for signup.
"""

import hashlib
from datetime import UTC, datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import settings
from app.errors import ApiError, ErrorCode
from app.models import Invitation


def code_hash(code: str) -> str:
    """Plain SHA-256: 32 random bytes cannot be guessed, unlike a password."""
    return hashlib.sha256(code.encode()).hexdigest()


def check_invitation(session: Session, code: str | None) -> None:
    """Refuse a signup without a usable invitation, using nothing up. Does
    nothing while INVITATIONS_ENABLED is off."""
    if not settings.invitations_enabled:
        return
    if not code:
        raise ApiError(ErrorCode.INVITATION_REQUIRED)
    found = session.scalar(
        select(Invitation.id).where(
            Invitation.code_hash == code_hash(code),
            Invitation.expires_at > datetime.now(UTC),
        )
    )
    if found is None:
        raise ApiError(ErrorCode.INVALID_INVITATION)


def use_up_invitation(session: Session, code: str | None) -> None:
    """Delete the invitation, or 400 if another signup was faster. Without a
    commit: the caller's creates the account too. Does nothing while
    INVITATIONS_ENABLED is off."""
    if not settings.invitations_enabled:
        return
    result = session.execute(
        delete(Invitation).where(
            Invitation.code_hash == code_hash(code or ""),
            Invitation.expires_at > datetime.now(UTC),
        )
    )
    if result.rowcount != 1:
        raise ApiError(ErrorCode.INVALID_INVITATION)
