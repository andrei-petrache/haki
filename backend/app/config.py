from ipaddress import ip_address
from typing import Literal
from urllib.parse import urlsplit

from pydantic import AwareDatetime, Field, field_validator, model_validator

from app.db_config import DatabaseSettings

# HS256 signs with a 256-bit key: anything shorter is easier to brute-force
MIN_JWT_SECRET_BYTES = 32
# The placeholder in .env.example starts with this; it is public on GitHub
PLACEHOLDER_PREFIX = "change-me"
GENERATE_HINT = 'python -c "import secrets; print(secrets.token_urlsafe(32))"'

# Where compose serves the app; links from prod must lead elsewhere
LOCAL_BASE_URL = "http://127.0.0.1:8080"


def is_local(host: str) -> bool:
    """Whether a host name or address is the reader's own computer or network."""
    if host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        return not ip_address(host).is_global
    except ValueError:
        return False


class Settings(DatabaseSettings):
    """Application settings: the database (DatabaseSettings) plus auth.

    Read from environment variables or the .env file, like DatabaseSettings.
    """

    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    # How long a login lasts without the app being opened: a client renews
    # its token (POST /auth/renew) when it is used, so this is the idle limit.
    # 7 days
    access_token_expire_minutes: int = Field(default=7 * 24 * 60, ge=1, le=43_200)
    # The most a login lasts however often it is renewed, then the password
    # is asked again. This also bounds what a stolen token can do. NIST SP
    # 800-63B recommends at most 30 days for a password alone (AAL1)
    session_max_days: int = Field(default=30, ge=1, le=90)
    # Each Argon2 hash or check allocates 64 MiB, so at most this many run at
    # once: about 4 x 64 MiB = 256 MiB. Size the pod's memory limit from it.
    password_hash_concurrency: int = Field(default=4, ge=1, le=64)
    # How long a login or signup waits for a free slot before getting a 503
    password_hash_wait_seconds: float = Field(default=2.0, ge=0, le=30)
    # Prometheus metrics are served on this port, never on the API's (see
    # app/metrics.py). 0 turns the metrics server off (most tests).
    metrics_port: int = Field(default=9000, ge=0, le=65535)
    # Body weight and the adaptive target (app/body.py). Weight is health
    # data (GDPR Art. 9): off until users can give consent (phase 4), so
    # off by default and in prod; staging turns it on. Off, every endpoint
    # of it answers 404 as if it did not exist.
    body_weight_enabled: bool = False
    # Barcode lookup through Open Food Facts (app/barcode.py); off, 404
    barcode_enabled: bool = False
    # Calls to Open Food Facts per pod and minute. It allows 15 product reads
    # a minute per IP address and may ban one that goes over
    # (https://openfoodfacts.github.io/openfoodfacts-server/api/). Prod and
    # staging leave through the same address, and each pod counts alone, so
    # count every pod that can call within one minute: with both rolled out
    # at once, prod's 2 old and 2 new ones and staging's 1 and 1. 6 x 2 = 12,
    # and 3 would make 18, hence the upper bound. Count again before adding a
    # replica.
    off_requests_per_minute: int = Field(default=2, ge=1, le=2)
    # Password reset by e-mail (app/password_reset.py). Off by default and in
    # prod until a real mail provider exists (phase 7, Andrei's choice: it
    # costs money); off, its endpoints answer 404.
    password_reset_enabled: bool = False
    # E-mail verification (app/verification.py): off by default, for the same
    # reason; off, its endpoints answer 404 and signup sends no mail.
    email_verification_enabled: bool = False
    # Accounts made before this moment (ISO 8601, with a zone) count as
    # existing ones and need no verification. Required with the flag: set it
    # to when the flag goes live. Accounts made between a moment too early and
    # the start get a reminder, and no password reset until they confirm.
    email_verification_since: AwareDatetime | None = None
    # Signup by invitation only (app/invitations.py): off by default, and
    # then anyone may sign up and its endpoints answer 404. On, an empty
    # database has nobody who could invite: sign up first, then turn it on
    # with your account's id in INVITATION_USER_IDS.
    # The links are built from PUBLIC_BASE_URL (below).
    invitations_enabled: bool = False
    # The accounts that may invite, by id: a JSON list, like [1]. Ids, because
    # an e-mail address does not belong in a public repo. [] or unset:
    # nobody may; an empty string stops the start.
    invitation_user_ids: frozenset[int] = frozenset()
    # Open invitations a user may have at once, and how long each is valid
    invitations_max_open: int = Field(default=5, ge=1, le=50)
    invitation_days: int = Field(default=7, ge=1, le=30)
    # "log" writes the links to the server log, "smtp" sends them through
    # SMTP_HOST (locally Mailpit, from compose). The log backend hands an
    # account to whoever can read the logs, so prod refuses it (below).
    mail_backend: Literal["log", "smtp"] = "log"
    smtp_host: str = "localhost"
    smtp_port: int = Field(default=1025, ge=1, le=65535)
    mail_from: str = "Haki <no-reply@haki.invalid>"
    # Links in e-mails and invitations are built from this, never from a request's Host
    public_base_url: str = LOCAL_BASE_URL
    # "prod" turns on the checks that only prod needs
    environment: Literal["dev", "staging", "prod"] = "dev"

    @model_validator(mode="after")
    def prod_never_logs_links(self) -> Settings:
        """A reset link in prod's logs would let anyone who reads them take
        over an account, and a verification link vouch for an address that is
        not theirs: fail at startup instead."""
        if (
            self.environment == "prod"
            and (self.password_reset_enabled or self.email_verification_enabled)
            and self.mail_backend == "log"
        ):
            raise ValueError(
                "PASSWORD_RESET_ENABLED and EMAIL_VERIFICATION_ENABLED need "
                "MAIL_BACKEND=smtp in prod: the log backend writes links to the log"
            )
        return self

    @model_validator(mode="after")
    def prod_links_lead_to_prod(self) -> Settings:
        """A link in an e-mail or an invitation lets its holder act for an
        account, so in prod it goes over HTTPS, to a host other than the
        reader's own computer: fail at startup otherwise. A feature that makes
        links adds itself to `makers`."""
        makers = {
            "PASSWORD_RESET_ENABLED": self.password_reset_enabled,
            "EMAIL_VERIFICATION_ENABLED": self.email_verification_enabled,
            "INVITATIONS_ENABLED": self.invitations_enabled,
        }
        on = [name for name, enabled in makers.items() if enabled]
        if self.environment != "prod" or not on:
            return self
        base = urlsplit(self.public_base_url)
        if base.scheme != "https" or not base.hostname or is_local(base.hostname):
            raise ValueError(
                f"PUBLIC_BASE_URL must be set in prod for {', '.join(on)}, to an "
                "https address that is not this computer: links are built from it"
            )
        return self

    @model_validator(mode="after")
    def verification_needs_its_start(self) -> Settings:
        """Without it, accounts older than the feature would lose the
        password reset: they never got a link to confirm."""
        if self.email_verification_enabled and self.email_verification_since is None:
            raise ValueError(
                "EMAIL_VERIFICATION_ENABLED needs EMAIL_VERIFICATION_SINCE, the "
                "moment it goes live: accounts made before need no verification"
            )
        return self

    @field_validator("jwt_secret_key")
    @classmethod
    def jwt_secret_key_must_be_strong(cls, value: str) -> str:
        """Refuse keys anyone could know or guess, so the app fails at startup.

        Whoever knows the key can sign a token for any user id.
        """
        if value.startswith(PLACEHOLDER_PREFIX):
            raise ValueError(
                "JWT_SECRET_KEY is still the placeholder from .env.example; "
                f"generate one with: {GENERATE_HINT}"
            )
        if len(value.encode()) < MIN_JWT_SECRET_BYTES:
            raise ValueError(
                f"JWT_SECRET_KEY must be at least {MIN_JWT_SECRET_BYTES} bytes; "
                f"generate one with: {GENERATE_HINT}"
            )
        return value


settings = Settings()
