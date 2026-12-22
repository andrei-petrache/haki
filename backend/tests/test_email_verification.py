"""E-mail verification (app/verification.py, app/email_verification.py)."""

import logging
import smtplib
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from inspect import signature
from typing import Any, Self

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import mail, password_reset, verification
from app.config import LOCAL_BASE_URL, Settings, settings
from app.models import EmailSend, EmailVerificationToken, User
from app.security import create_reset_token
from app.verification import LinkSender
from tests.conftest import register_and_login

EMAIL = "verify@example.com"
OTHER = "mallory@example.com"
PASSWORD = "correct-horse-battery"
PATH = "/auth/email-verification"

Outbox = list[tuple[str, str, str]]


@pytest.fixture(autouse=True)
def enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "email_verification_enabled", True)
    # Every account of a test is a new one, unless the test moves this
    since = datetime.now(UTC) - timedelta(days=1)
    monkeypatch.setattr(settings, "email_verification_since", since)
    monkeypatch.setattr(settings, "public_base_url", "https://haki.example/")


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> Outbox:
    """The (address, link, language) of every verification e-mail sent."""
    outbox: Outbox = []
    monkeypatch.setattr(
        verification,
        "send_verification",
        lambda to, link, language: outbox.append((to, link, language)),
    )
    return outbox


@pytest.fixture
def before_the_feature(monkeypatch: pytest.MonkeyPatch) -> Callable[[], None]:
    """Make every account made so far one that existed before the feature."""

    def move() -> None:
        since = datetime.now(UTC) + timedelta(minutes=1)
        monkeypatch.setattr(settings, "email_verification_since", since)

    return move


def token_from(link: str) -> str:
    return link.split("#token=", 1)[1]


def signup(client: TestClient, email: str = EMAIL, **headers: str) -> Any:
    body = {"email": email, "password": PASSWORD}
    return client.post("/auth/signup", json=body, headers=headers)


def ask(client: TestClient, headers: dict[str, str]) -> Any:
    return client.post(PATH, headers=headers)


def confirm(client: TestClient, token: str, headers: dict[str, str] | None = None):
    return client.post(f"{PATH}/confirm", json={"token": token}, headers=headers)


def state(client: TestClient, headers: dict[str, str]) -> dict[str, bool]:
    response = client.get(PATH, headers=headers)
    assert response.status_code == 200
    return response.json()


VERIFIED = {"verified": True, "reminder": False}
REMINDED = {"verified": False, "reminder": True}
EXISTING = {"verified": False, "reminder": False}


# The flag off


def test_off_nothing_exists_and_signup_sends_nothing(
    client: TestClient, session: Session, sent: Outbox, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "email_verification_enabled", False)

    response = signup(client)

    assert response.status_code == 201
    assert set(response.json()) == {
        "id",
        "email",
        "daily_calorie_target",
        "language",
        "target_mode",
        "goal_kg_per_week",
        "created_at",
        "can_invite",
    }
    assert sent == []
    count = select(func.count()).select_from(EmailVerificationToken)
    assert session.scalar(count) == 0
    # 404 comes before the login check, as for a path that does not exist
    assert client.get(PATH).status_code == 404
    assert client.post(PATH).status_code == 404
    assert confirm(client, "x").status_code == 404


# Signup and sending


def test_signup_sends_a_link_and_the_link_verifies_the_address(
    client: TestClient, session: Session, sent: Outbox
) -> None:
    headers = register_and_login(client, EMAIL)
    assert state(client, headers) == REMINDED
    [(to, link, _)] = sent

    response = confirm(client, token_from(link))

    assert to == EMAIL
    assert link.startswith("https://haki.example/verify-email#token=")
    assert response.status_code == 204
    assert response.content == b""
    assert state(client, headers) == VERIFIED
    # A used link leaves no row behind
    count = select(func.count()).select_from(EmailVerificationToken)
    assert session.scalar(count) == 0


def test_an_unverified_user_can_use_the_app(client: TestClient, sent: Outbox) -> None:
    headers = register_and_login(client, EMAIL)

    assert client.get("/auth/me", headers=headers).status_code == 200
    created = client.post("/exercises", json={"name": "Squat"}, headers=headers)
    assert created.status_code == 201


def test_a_taken_email_sends_nothing(client: TestClient, sent: Outbox) -> None:
    signup(client)

    response = signup(client)

    assert response.status_code == 409
    assert len(sent) == 1


@pytest.mark.parametrize(
    "error",
    [
        ConnectionRefusedError("no server"),
        smtplib.SMTPRecipientsRefused({EMAIL: (550, b"no such mailbox")}),
    ],
)
def test_a_mail_failure_never_fails_signup_or_reaches_the_log(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    error: Exception,
) -> None:
    def refuse(message: Any) -> None:
        raise error

    monkeypatch.setattr(settings, "mail_backend", "smtp")
    monkeypatch.setattr(mail, "send", refuse)

    with caplog.at_level(logging.DEBUG):
        response = signup(client)

    assert response.status_code == 201
    [record] = [r for r in caplog.records if r.name == "app.mail"]
    assert type(error).__name__ in record.getMessage()
    assert EMAIL not in caplog.text
    assert "#token=" not in caplog.text


@pytest.mark.parametrize(
    ("refused_by", "last"), [("the connection", 202), ("the server", 429)]
)
def test_only_a_mail_that_surely_did_not_go_out_is_not_counted(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, refused_by: str, last: int
) -> None:
    class Refusing:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            if refused_by == "the connection":
                raise ConnectionRefusedError

        def __enter__(self) -> Self:
            return self

        def __exit__(self, *exc: object) -> None: ...

        def send_message(self, message: Any) -> None:
            # Perhaps after the server took it
            raise TimeoutError

    monkeypatch.setattr(settings, "mail_backend", "smtp")
    monkeypatch.setattr(smtplib, "SMTP", Refusing)
    headers = register_and_login(client, EMAIL)

    answers = [ask(client, headers).status_code for _ in range(3)]

    assert answers == [202, 202, last]


def test_only_the_hash_of_the_token_is_stored(
    client: TestClient, session: Session, sent: Outbox
) -> None:
    signup(client)

    token = token_from(sent[0][1])

    row = session.scalars(select(EmailVerificationToken)).one()
    assert row.token_hash == verification.token_hash(token)
    assert token not in row.token_hash


def test_at_most_three_links_an_hour_with_the_one_from_signup(
    client: TestClient, session: Session, sent: Outbox
) -> None:
    headers = register_and_login(client, EMAIL)

    answers = [ask(client, headers) for _ in range(3)]

    assert [a.status_code for a in answers] == [202, 202, 429]
    assert answers[2].json()["code"] == "verification_limit"
    assert 3590 < int(answers[2].headers["retry-after"]) <= 3600
    assert len(sent) == 3
    # The refused request left the last link alone
    assert confirm(client, token_from(sent[2][1])).status_code == 204


def age_sends(session: Session, by: timedelta) -> None:
    for row in session.scalars(select(EmailSend)):
        row.sent_at -= by
    session.commit()


def delete_account(client: TestClient, headers: dict[str, str]) -> None:
    body = {"password": PASSWORD}
    response = client.request("DELETE", "/auth/me", json=body, headers=headers)
    assert response.status_code == 204


def test_the_limit_is_per_address_and_ends_after_an_hour(
    client: TestClient, session: Session, sent: Outbox
) -> None:
    mine = register_and_login(client, EMAIL)
    theirs = register_and_login(client, OTHER)
    for _ in range(3):
        ask(client, mine)

    assert ask(client, mine).status_code == 429
    assert ask(client, theirs).status_code == 202

    age_sends(session, timedelta(minutes=61))
    assert ask(client, mine).status_code == 202


def test_deleting_the_account_does_not_start_the_limit_over(
    client: TestClient, sent: Outbox
) -> None:
    # Else anyone could flood a stranger's mailbox: sign up, delete, repeat
    for _ in range(5):
        headers = register_and_login(client, EMAIL)
        ask(client, headers)
        ask(client, headers)
        delete_account(client, headers)

    assert len(sent) == 3
    # Signing up still works, without a link; asking for one says why
    headers = register_and_login(client, EMAIL)
    assert state(client, headers) == REMINDED
    assert ask(client, headers).status_code == 429


def test_at_most_six_links_a_day(
    client: TestClient, session: Session, sent: Outbox
) -> None:
    headers = register_and_login(client, EMAIL)
    ask(client, headers)
    ask(client, headers)
    age_sends(session, timedelta(hours=2))
    for _ in range(3):
        assert ask(client, headers).status_code == 202
    age_sends(session, timedelta(hours=2))

    refused = ask(client, headers)

    assert refused.status_code == 429
    # The first three are 4 hours old: 20 more until they no longer count
    assert 71_900 < int(refused.headers["retry-after"]) <= 72_000
    age_sends(session, timedelta(hours=20, seconds=1))
    assert ask(client, headers).status_code == 202


def test_only_a_keyed_hash_of_the_address_is_kept_for_a_day(
    client: TestClient,
    session: Session,
    sent: Outbox,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    signup(client)
    [row] = session.scalars(select(EmailSend))
    stored = row.address_hash

    # Without the key, guessing an address does not find it
    assert stored == verification.address_hash(EMAIL)
    monkeypatch.setattr(settings, "jwt_secret_key", "another-key-" * 4)
    assert stored != verification.address_hash(EMAIL)

    # A link to anybody clears what no longer counts
    age_sends(session, timedelta(days=1, seconds=1))
    signup(client, email=OTHER)
    kept = session.scalars(select(EmailSend.address_hash)).all()
    assert kept == [verification.address_hash(OTHER)]


def test_nothing_is_sent_to_a_verified_address(
    client: TestClient, sent: Outbox
) -> None:
    headers = register_and_login(client, EMAIL)
    confirm(client, token_from(sent[0][1]))

    response = ask(client, headers)

    assert response.status_code == 202
    assert response.json() == VERIFIED
    assert len(sent) == 1


def test_sending_and_the_status_need_a_login(client: TestClient) -> None:
    assert client.post(PATH).status_code == 401
    assert client.get(PATH).status_code == 401


def test_a_host_header_never_changes_the_link(client: TestClient, sent: Outbox) -> None:
    signup(client, **{"Host": "evil.example", "X-Forwarded-Host": "evil.example"})

    assert "evil" not in sent[0][1]


# Confirming


def test_a_link_works_once(client: TestClient, sent: Outbox) -> None:
    headers = register_and_login(client, EMAIL)
    token = token_from(sent[0][1])
    assert confirm(client, token).status_code == 204

    again = confirm(client, token)

    assert again.status_code == 400
    assert again.json()["code"] == "invalid_verification_token"
    assert state(client, headers) == VERIFIED


def test_an_expired_link_is_refused(
    client: TestClient, session: Session, sent: Outbox
) -> None:
    headers = register_and_login(client, EMAIL)
    row = session.scalars(select(EmailVerificationToken)).one()
    assert row.expires_at - row.created_at == timedelta(hours=24)
    row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    session.commit()

    response = confirm(client, token_from(sent[0][1]))

    assert response.status_code == 400
    assert state(client, headers) == REMINDED


def test_a_newer_link_replaces_the_one_before(client: TestClient, sent: Outbox) -> None:
    headers = register_and_login(client, EMAIL)
    ask(client, headers)
    old, new = (token_from(link) for _, link, _ in sent)

    assert confirm(client, old).status_code == 400
    assert state(client, headers) == REMINDED
    assert confirm(client, new).status_code == 204
    assert state(client, headers) == VERIFIED


def test_a_link_verifies_its_own_account_whoever_is_signed_in(
    client: TestClient, sent: Outbox
) -> None:
    mine = register_and_login(client, EMAIL)
    theirs = register_and_login(client, OTHER)
    assert [to for to, _, _ in sent] == [EMAIL, OTHER]

    response = confirm(client, token_from(sent[0][1]), headers=theirs)

    assert response.status_code == 204
    assert state(client, mine) == VERIFIED
    assert state(client, theirs) == REMINDED
    # Nor did it use up the other account's own link
    assert confirm(client, token_from(sent[1][1])).status_code == 204


def test_every_refusal_looks_the_same(client: TestClient, sent: Outbox) -> None:
    headers = register_and_login(client, EMAIL)
    used = token_from(sent[0][1])
    confirm(client, used)
    access = headers["Authorization"].removeprefix("Bearer ")
    deleted = register_and_login(client, OTHER)
    client.request("DELETE", "/auth/me", json={"password": PASSWORD}, headers=deleted)

    answers = [
        confirm(client, token)
        for token in (used, "never-issued", access[:200], token_from(sent[1][1]))
    ]

    assert {a.status_code for a in answers} == {400}
    assert len({a.text for a in answers}) == 1


def test_a_verification_token_opens_nothing_else(
    client: TestClient, sent: Outbox, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "password_reset_enabled", True)
    register_and_login(client, EMAIL)
    token = token_from(sent[0][1])
    bearer = {"Authorization": f"Bearer {token}"}

    assert client.get("/auth/me", headers=bearer).status_code == 401
    assert client.post("/auth/renew", headers=bearer).status_code == 401
    body = {"token": token, "new_password": "a-brand-new-password"}
    assert client.post("/auth/password-reset/confirm", json=body).status_code == 400


def test_a_login_or_reset_token_verifies_nothing(
    client: TestClient, sent: Outbox
) -> None:
    headers = register_and_login(client, EMAIL)
    uid = client.get("/auth/me", headers=headers).json()["id"]
    login = headers["Authorization"].removeprefix("Bearer ")

    answers = [
        confirm(client, token) for token in (login, create_reset_token(uid, None))
    ]

    # Too long for a verification token, or unknown: never accepted
    assert all(answer.status_code in (400, 422) for answer in answers)
    assert state(client, headers) == REMINDED


def test_a_password_change_keeps_the_link_in_the_mailbox(
    client: TestClient, sent: Outbox
) -> None:
    # It moves the stamp that ends the other sessions; the link has none
    headers = register_and_login(client, EMAIL)
    body = {"current_password": PASSWORD, "new_password": "a-brand-new-password"}
    changed = client.put("/auth/me/password", json=body, headers=headers)
    assert changed.status_code == 200

    assert confirm(client, token_from(sent[0][1])).status_code == 204

    fresh = {"Authorization": f"Bearer {changed.json()['access_token']}"}
    assert state(client, fresh) == VERIFIED


@pytest.mark.parametrize("token", ["", "x" * 201])
def test_a_token_has_a_bounded_length(client: TestClient, token: str) -> None:
    assert confirm(client, token).status_code == 422


# Accounts from before the feature, and the password reset


def test_an_existing_account_gets_no_reminder_and_may_still_confirm(
    client: TestClient, sent: Outbox, before_the_feature: Callable[[], None]
) -> None:
    headers = register_and_login(client, EMAIL)
    before_the_feature()

    assert state(client, headers) == EXISTING
    assert ask(client, headers).json() == EXISTING
    assert confirm(client, token_from(sent[-1][1])).status_code == 204
    assert state(client, headers) == VERIFIED


@pytest.fixture
def resets(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str]]:
    """The (address, link) of every reset e-mail sent, with the reset on."""
    outbox: list[tuple[str, str]] = []
    monkeypatch.setattr(settings, "password_reset_enabled", True)
    monkeypatch.setattr(
        password_reset,
        "send_password_reset",
        lambda to, link: outbox.append((to, link)),
    )
    return outbox


def ask_reset(client: TestClient, email: str = EMAIL) -> Any:
    return client.post("/auth/password-reset", json={"email": email})


def test_a_reset_goes_only_to_a_verified_address_with_the_same_answer(
    client: TestClient, sent: Outbox, resets: list[tuple[str, str]]
) -> None:
    signup(client)

    unverified = ask_reset(client)
    unknown = ask_reset(client, "nobody@example.com")

    assert resets == []
    assert unverified.status_code == unknown.status_code == 202
    assert unverified.json() == unknown.json()

    confirm(client, token_from(sent[0][1]))
    verified = ask_reset(client)

    assert [to for to, _ in resets] == [EMAIL]
    assert verified.json() == unknown.json()


def test_the_reset_looks_at_the_verification_only_after_the_answer(
    client: TestClient, sent: Outbox, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Before it, the time to the answer would tell who has an account
    monkeypatch.setattr(settings, "password_reset_enabled", True)
    signup(client)
    looked: list[object] = []
    later: list[tuple[object, ...]] = []
    monkeypatch.setattr(password_reset, "is_trusted", looked.append)
    monkeypatch.setattr(password_reset, "deliver", lambda *job: later.append(job))

    ask_reset(client)

    assert looked == []
    [(job, *args)] = later
    job(*args)
    assert len(looked) == 1


def test_a_reset_reaches_an_existing_account_and_verifies_its_address(
    client: TestClient,
    sent: Outbox,
    resets: list[tuple[str, str]],
    before_the_feature: Callable[[], None],
) -> None:
    register_and_login(client, EMAIL)
    before_the_feature()

    ask_reset(client)
    body = {"token": token_from(resets[0][1]), "new_password": "a-brand-new-password"}
    response = client.post("/auth/password-reset/confirm", json=body)

    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    assert state(client, headers) == VERIFIED


def test_with_the_flag_off_a_reset_goes_out_and_verifies_nothing(
    client: TestClient,
    session: Session,
    resets: list[tuple[str, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "email_verification_enabled", False)
    signup(client)

    ask_reset(client)
    body = {"token": token_from(resets[0][1]), "new_password": "a-brand-new-password"}
    assert client.post("/auth/password-reset/confirm", json=body).status_code == 200

    assert session.scalar(select(User.email_verified_at)) is None


# The e-mail and the settings


@pytest.mark.parametrize(
    ("language", "browser", "expected"),
    [
        (None, "ro-RO,ro;q=0.9,en;q=0.8", "ro"),
        (None, "ro;q=0.9", "ro"),
        (None, "en-US,en;q=0.9,ro;q=0.8", "en"),
        (None, "rom", "en"),
        (None, None, "en"),
        ("ro", "en-US", "ro"),
        ("en", "ro-RO", "en"),
    ],
)
def test_the_language_is_the_accounts_or_else_the_browsers(
    language: str | None, browser: str | None, expected: str
) -> None:
    assert verification.mail_language(language, browser) == expected


def test_signup_writes_in_the_browsers_language(
    client: TestClient, sent: Outbox
) -> None:
    signup(client, **{"Accept-Language": "ro-RO,ro;q=0.9"})

    assert sent[0][2] == "ro"


@pytest.mark.parametrize(
    ("language", "phrase"),
    [("en", "within 24 hours"), ("ro", "cel mult 24 de ore"), ("de", "within 24")],
)
def test_the_email_has_the_link_and_cannot_add_headers(
    language: str, phrase: str
) -> None:
    link = "https://haki.example/verify-email#token=t"

    message = mail.verification_message(EMAIL, link, language)

    assert message["To"] == EMAIL
    assert link in message.get_content()
    assert phrase in message.get_content()
    # What SMTP would carry: accents in the subject are encoded
    message.as_bytes().decode("ascii")
    with pytest.raises(ValueError):
        mail.verification_message("a@example.com\r\nBcc: x@example.com", link, language)


def test_prod_refuses_the_log_backend_for_verification_links() -> None:
    since = datetime(2027, 1, 1, tzinfo=UTC)
    on: dict[str, Any] = {
        "environment": "prod",
        "email_verification_enabled": True,
        "email_verification_since": since,
        "public_base_url": "https://haki.example",
    }

    with pytest.raises(ValidationError, match="MAIL_BACKEND=smtp"):
        Settings(**on, mail_backend="log")
    Settings(**on, mail_backend="smtp")


@pytest.mark.parametrize("url", [None, LOCAL_BASE_URL, f"{LOCAL_BASE_URL}/"])
def test_prod_refuses_links_to_the_local_default(url: str | None) -> None:
    given = {} if url is None else {"public_base_url": url}
    on: dict[str, Any] = {
        "email_verification_enabled": True,
        "email_verification_since": datetime(2027, 1, 1, tzinfo=UTC),
        "mail_backend": "smtp",
        **given,
    }

    with pytest.raises(ValidationError, match="PUBLIC_BASE_URL"):
        Settings(**on, environment="prod")
    Settings(**on, environment="staging")
    Settings(**{**on, "email_verification_enabled": False}, environment="prod")


def test_the_link_is_sent_with_the_session_of_the_request() -> None:
    # A second Depends(get_session) would be a second connection per request,
    # outside whatever limit the endpoints' own session has
    assert set(signature(LinkSender).parameters) == {"request", "background"}


@pytest.mark.parametrize("since", [None, "2027-01-01T00:00:00"])
def test_the_flag_needs_the_moment_it_went_live_with_a_zone(since: str | None) -> None:
    with pytest.raises(ValidationError, match="(?i)email_verification_since"):
        Settings(email_verification_enabled=True, email_verification_since=since)
