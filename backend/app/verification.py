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
import hmac
import math
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import BackgroundTasks, Depends, Request
from sqlalchemy import Connection, Engine, delete, select
from sqlalchemy.orm import Session

from app.config import settings
from app.erasures import utc
from app.mail import MailServerUnreachable, deliver, send_verification
from app.models import EmailSend, EmailVerificationToken, User

TOKEN_LIFETIME = timedelta(hours=24)
# Links per address, those from signup included, so nobody can flood the
# mailbox of someone whose address they sign up with, not even by deleting the
# account and signing up again (EmailSend)
LONGEST_WINDOW = timedelta(days=1)
LIMITS = ((3, timedelta(hours=1)), (6, LONGEST_WINDOW))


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


def address_hash(address: str) -> str:
    """Keyed, unlike token_hash: addresses can be guessed, and without the key
    a dump of the table would answer whether one is in it."""
    key = settings.jwt_secret_key.encode()
    return hmac.digest(key, f"email-send:{address}".encode(), "sha256").hex()


def wait_seconds(session: Session, address: str, now: datetime) -> int:
    """How long until the address may get another link; 0 if it may now.
    Counting is exact: the caller holds the lock on the address's account, and
    an address has one account at a time."""
    sent = [
        utc(at)
        for at in session.scalars(
            select(EmailSend.sent_at)
            .where(EmailSend.address_hash == address_hash(address))
            .order_by(EmailSend.sent_at.desc())
        )
    ]
    # The limit is free again when the oldest link that fills it leaves
    ends = [sent[most - 1] + window for most, window in LIMITS if len(sent) >= most]
    longest = max(((end - now).total_seconds() for end in ends), default=0)
    return max(0, math.ceil(longest))


def forget_old_sends(session: Session, now: datetime) -> None:
    """Delete everybody's rows that no longer count. Rows another request is
    deleting are skipped, so two at once never wait for each other."""
    old = select(EmailSend.id).where(EmailSend.sent_at < now - LONGEST_WINDOW)
    session.execute(
        delete(EmailSend)
        .where(EmailSend.id.in_(old.with_for_update(skip_locked=True)))
        .execution_options(synchronize_session=False)
    )


def issue_token(session: Session, user: User, now: datetime) -> str:
    """A new token for the user, locked by the caller; it replaces the one
    before."""
    tokens = EmailVerificationToken
    session.execute(delete(tokens).where(tokens.user_id == user.id))
    token = secrets.token_urlsafe(32)
    session.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=token_hash(token),
            created_at=now,
            expires_at=now + TOKEN_LIFETIME,
        )
    )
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


def send_counted(
    bind: Engine | Connection, send_id: int, to: str, link: str, language: str
) -> None:
    """Send the link counted in the EmailSend row `send_id`."""
    try:
        send_verification(to, link, language)
    except MailServerUnreachable:
        # Not sent, so not counted: an outage must not use up the limit
        with Session(bind=bind) as session, session.begin():
            session.execute(delete(EmailSend).where(EmailSend.id == send_id))
        raise


class LinkSender:
    """Sends the current request's user a verification link. It asks for no
    session of its own: the endpoint passes its one, so a request never holds
    two connections."""

    def __init__(self, request: Request, background: BackgroundTasks) -> None:
        self._accept_language = request.headers.get("accept-language")
        self._background = background

    def send(self, session: Session, user: User) -> int:
        """Send a link unless the feature is off, the address is verified, or
        it had its LIMITS. Returns the seconds to wait in that last case,
        else 0: signup goes on without a link.

        The mail goes out after the response, so a slow or broken mail server
        never delays or fails a signup. The commit is the last use of the
        database: no connection is held meanwhile.
        """
        if not settings.email_verification_enabled:
            return 0
        locked = lock_user(session, user.id)
        if locked is None or locked.email_verified_at is not None:
            return 0
        now = datetime.now(UTC)
        forget_old_sends(session, now)
        wait = wait_seconds(session, locked.email, now)
        if wait:
            session.commit()  # frees the lock
            return wait
        # The address stored for the account, never one from the request
        to = locked.email
        language = mail_language(locked.language, self._accept_language)
        link = verification_link(issue_token(session, locked, now))
        counted = EmailSend(address_hash=address_hash(to), sent_at=now)
        session.add(counted)
        session.flush()
        job = (session.get_bind(), counted.id, to, link, language)
        session.commit()
        self._background.add_task(deliver, send_counted, *job)
        return 0


LinkSenderDep = Annotated[LinkSender, Depends()]
