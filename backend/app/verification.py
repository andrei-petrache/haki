"""E-mail verification: who counts as verified, and sending the link.

The link carries a token in its fragment (PUBLIC_BASE_URL/verify-email#token=…),
which neither the proxy's log nor a Referer ever sees. The token is 32 random
bytes; only its SHA-256 is stored, so a dump of the database confirms nothing.
It is valid 24 hours, works once, and a newer link replaces it. It belongs to
the account, not to a session or the password: changing the password or
logging out does not kill a link that waits in the mailbox.

Accounts made before settings.email_verification_since never got a link at
signup: they are trusted as they are, with no reminder, and may still confirm
their address. Their email_verified_at stays null, since nobody proved it.

The endpoints are in app/email_verification.py; this module knows nothing of
app.auth, which imports it to send the first link at signup.
"""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import BackgroundTasks, Depends, Request
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.config import settings
from app.erasures import utc
from app.errors import ApiError, ErrorCode
from app.mail import deliver, send_verification
from app.models import EmailVerificationToken, User

TOKEN_LIFETIME = timedelta(hours=24)
# Per account, the link sent at signup included, so nobody can flood the
# mailbox of someone whose address they signed up with. Exact: counted in the
# database under a lock on the user
MAX_LINKS_PER_HOUR = 3
WINDOW = timedelta(hours=1)


def is_trusted(user: User) -> bool:
    """Whether mail such as a password reset may go to the user's address:
    it is verified, or the account is older than the feature, or the feature
    is off. An untrusted user can use the app and sees a reminder."""
    since = settings.email_verification_since
    if not settings.email_verification_enabled or since is None:
        return True
    return user.email_verified_at is not None or utc(user.created_at) < since


def token_hash(token: str) -> str:
    """Plain SHA-256: 32 random bytes cannot be guessed, unlike a password."""
    return hashlib.sha256(token.encode()).hexdigest()


def lock_user(session: Session, user_id: int) -> User | None:
    """The user, read again under a row lock held until the commit, so links
    are sent and confirmed one at a time per account. NO KEY UPDATE, so it
    never waits for (or holds up) an insert of the user's own rows."""
    return session.get(
        User, user_id, populate_existing=True, with_for_update={"key_share": True}
    )


def issue_token(session: Session, user: User) -> str:
    """A new token for the user, locked by the caller; the ones before it
    expire. 429 above MAX_LINKS_PER_HOUR. Commits, which frees the lock."""
    now = datetime.now(UTC)
    tokens = EmailVerificationToken
    session.execute(
        delete(tokens).where(
            tokens.user_id == user.id, tokens.created_at < now - WINDOW
        )
    )
    recent = session.scalar(
        select(func.count()).select_from(tokens).where(tokens.user_id == user.id)
    )
    if (recent or 0) >= MAX_LINKS_PER_HOUR:
        raise ApiError(
            ErrorCode.VERIFICATION_LIMIT,
            headers={"Retry-After": str(int(WINDOW.total_seconds()))},
        )
    session.execute(
        update(tokens)
        .where(tokens.user_id == user.id, tokens.expires_at > now)
        .values(expires_at=now)
    )
    token = secrets.token_urlsafe(32)
    session.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=token_hash(token),
            created_at=now,
            expires_at=now + TOKEN_LIFETIME,
        )
    )
    session.commit()
    return token


def verification_link(token: str) -> str:
    """Built from the setting, never from the request's Host header."""
    return f"{settings.public_base_url.rstrip('/')}/verify-email#token={token}"


def mail_language(language: str | None, accept_language: str | None) -> str:
    """The account's language; null follows the browser, which names its own
    first in Accept-Language. A new account has none yet."""
    if language is not None:
        return language
    first = (accept_language or "").split(",")[0].split(";")[0].strip().lower()
    return "ro" if first.split("-")[0] == "ro" else "en"


class LinkSender:
    """Sends the current request's user a verification link. It asks for no
    session of its own: the endpoint passes its one, so a request never holds
    two connections."""

    def __init__(self, request: Request, background: BackgroundTasks) -> None:
        self._accept_language = request.headers.get("accept-language")
        self._background = background

    def send(self, session: Session, user: User) -> None:
        """Send a link unless the feature is off or the address is verified.

        The mail goes out after the response, so a slow or broken mail server
        never delays or fails a signup. issue_token's commit is the last use
        of the database: no connection is held meanwhile.
        """
        if not settings.email_verification_enabled:
            return
        locked = lock_user(session, user.id)
        if locked is None or locked.email_verified_at is not None:
            return
        # The address stored for the account, never one from the request
        to = locked.email
        language = mail_language(locked.language, self._accept_language)
        link = verification_link(issue_token(session, locked))
        self._background.add_task(deliver, send_verification, to, link, language)


LinkSenderDep = Annotated[LinkSender, Depends()]
