import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash

from app.config import settings

# Argon2 with the library's recommended parameters (salted, deliberately slow)
password_hash = PasswordHash.recommended()


class HashingBusy(Exception):
    """Every hashing slot stayed busy for longer than the allowed wait."""


class ConcurrencyLimit:
    """Lets at most `capacity` callers in at once; others wait up to `timeout`."""

    def __init__(self, capacity: int, timeout: float) -> None:
        self._slots = threading.BoundedSemaphore(capacity)
        self._timeout = timeout

    @contextmanager
    def slot(self) -> Iterator[None]:
        if not self._slots.acquire(timeout=self._timeout):
            raise HashingBusy
        try:
            yield
        finally:
            self._slots.release()


# Bounds memory however many requests arrive, with or without a proxy in front
hashing_limit = ConcurrencyLimit(
    settings.password_hash_concurrency, settings.password_hash_wait_seconds
)


def hash_password(password: str) -> str:
    """Return an Argon2 hash of the given plain-text password."""
    with hashing_limit.slot():
        return password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    """Check a plain-text password against a stored hash."""
    with hashing_limit.slot():
        return password_hash.verify(password, hashed)


EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


def as_utc(moment: datetime) -> datetime:
    """SQLite returns a time without its zone; it is UTC."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def password_stamp(changed_at: datetime | None) -> int | None:
    """The moment of the last password change, or of logging out the other
    devices, in whole microseconds since the epoch; None if neither happened.

    A token carries it (claim "pwc") and must match the user's current one,
    so a password change refuses every token issued before it. Exact, unlike
    "iat", which has whole seconds: a token from the same second as the
    change would pass, or the fresh one would fail.
    """
    if changed_at is None:
        return None
    return (as_utc(changed_at) - EPOCH) // timedelta(microseconds=1)


@dataclass(frozen=True)
class TokenClaims:
    user_id: int
    # None for a token issued while the password had never been changed
    password_stamp: int | None
    # When the password was last given (Unix seconds): renewals carry it on
    signed_in_at: int


# What a token is for (claim "typ"). Both kinds are signed with the same key,
# so each decoder refuses the other kind: a reset link must never open the API.
ACCESS = "access"
RESET = "reset"
RESET_TOKEN_MINUTES = 30
# How far ahead of ours the clock that signed a token may be
CLOCK_SKEW_SECONDS = 60


def session_end(signed_in_at: int) -> int:
    """When a login ends, however often it was renewed (Unix seconds)."""
    return signed_in_at + settings.session_max_days * 24 * 60 * 60


def create_token(
    user_id: int,
    stamp: int | None,
    typ: str,
    lifetime: timedelta,
    signed_in_at: int | None = None,
) -> str:
    now = datetime.now(UTC)
    payload: dict[str, object] = {
        "sub": str(user_id),
        "typ": typ,
        "iat": now,
        "exp": now + lifetime,
    }
    if stamp is not None:
        payload["pwc"] = stamp
    if signed_in_at is not None:
        # OpenID Connect's name for it
        payload["auth_time"] = signed_in_at
        end = datetime.fromtimestamp(session_end(signed_in_at), UTC)
        payload["exp"] = min(now + lifetime, end)
    return jwt.encode(
        payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm
    )


def create_access_token(
    user_id: int, stamp: int | None = None, signed_in_at: int | None = None
) -> str:
    """Create a signed JWT that identifies the user and expires, tied to the
    user's current password_stamp. A new login, unless `signed_in_at` says
    when the one it renews began."""
    if signed_in_at is None:
        signed_in_at = int(datetime.now(UTC).timestamp())
    lifetime = timedelta(minutes=settings.access_token_expire_minutes)
    return create_token(user_id, stamp, ACCESS, lifetime, signed_in_at)


def renew_access_token(claims: TokenClaims) -> str:
    """A new token for the login that `claims` belong to.

    The password stamp is the old token's, never read again from the user: a
    password change that lands during a renewal then refuses its result too.
    """
    return create_access_token(
        claims.user_id, claims.password_stamp, claims.signed_in_at
    )


def create_reset_token(user_id: int, stamp: int | None) -> str:
    """A password reset token: 30 minutes, tied to the current password_stamp,
    so the reset it allows (which changes the stamp) uses it up."""
    lifetime = timedelta(minutes=RESET_TOKEN_MINUTES)
    return create_token(user_id, stamp, RESET, lifetime)


def decode_claims(token: str, typ: str) -> TokenClaims | None:
    """The claims of a valid token of kind `typ`, or None. A token without
    "typ" is an access token: those issued before the claim existed. One
    without "auth_time" is from before renewals: a login itself issued it, so
    its "iat" is that login."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            # "iat" is checked below, with a margin: a renewal replaces a
            # working token, so another pod's clock a moment behind the one
            # that signed it must not refuse the new one
            options={"require": ["exp", "sub", "iat"], "verify_iat": False},
        )
        if payload.get("typ", ACCESS) != typ:
            return None
        stamp = payload.get("pwc")
        if stamp is not None and not isinstance(stamp, int):
            return None
        signed_in_at = payload.get("auth_time", payload["iat"])
        if not isinstance(signed_in_at, int):
            return None
        now = datetime.now(UTC).timestamp()
        # The end is already in "exp"; checked again, a lower
        # SESSION_MAX_DAYS also applies to the tokens issued before it
        if signed_in_at > now + CLOCK_SKEW_SECONDS or now >= session_end(signed_in_at):
            return None
        return TokenClaims(
            user_id=int(payload["sub"]),
            password_stamp=stamp,
            signed_in_at=signed_in_at,
        )
    except jwt.InvalidTokenError, ValueError:
        return None


def decode_token(token: str) -> TokenClaims | None:
    """The claims of a valid access token, or None if invalid, expired or
    of another kind."""
    return decode_claims(token, ACCESS)


def decode_reset_token(token: str) -> TokenClaims | None:
    """The claims of a valid reset token, or None."""
    return decode_claims(token, RESET)


def decode_access_token(token: str) -> int | None:
    """Return the user id from a valid token, or None if invalid or expired."""
    claims = decode_token(token)
    return None if claims is None else claims.user_id
