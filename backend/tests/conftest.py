import os

# Tests must not depend on a local .env file or a running database.
# setdefault keeps a real value if one is already set (e.g. in CI).
# These must be set before any app module is imported.
# A placeholder database for the app's settings, unless the DB_* settings
# are given (CI's integration job): the two must not be set together.
if "DB_HOST" not in os.environ:
    os.environ.setdefault(
        "DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/test"
    )
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-not-for-production")
# No metrics server per test client; tests/test_metrics.py starts its own
os.environ.setdefault("METRICS_PORT", "0")

import asyncio  # noqa: E402
from collections.abc import Callable, Iterator  # noqa: E402
from datetime import date  # noqa: E402
from typing import Any  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import Engine, create_engine, event  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from app import body, dashboard, foods, mail, schemas, summary  # noqa: E402
from app.db import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture(autouse=True)
def mail_slots(monkeypatch: pytest.MonkeyPatch) -> None:
    """A semaphore belongs to the first event loop that waits on it. The app
    has one loop, the tests one each."""
    monkeypatch.setattr(mail, "slots", asyncio.Semaphore(mail.SENDS_AT_ONCE))


@pytest.fixture
def engine() -> Iterator[Engine]:
    """A fresh in-memory SQLite database per test, with every table."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    # SQLite ignores foreign keys unless asked; PostgreSQL always enforces them
    @event.listens_for(engine, "connect")
    def enable_foreign_keys(dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture
def session(engine: Engine) -> Iterator[Session]:
    """A session on the test's database, for arranging and checking rows."""
    with Session(engine, expire_on_commit=False) as session:
        yield session


@pytest.fixture
def client(engine: Engine) -> Iterator[TestClient]:
    """A test client backed by the test's in-memory SQLite database."""
    testing_session = sessionmaker(bind=engine, expire_on_commit=False)

    def override_get_session() -> Iterator[Session]:
        with testing_session() as session:
            yield session

    app.dependency_overrides[get_session] = override_get_session
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def freeze_today(monkeypatch: pytest.MonkeyPatch) -> Callable[[date], None]:
    """Make the app's today a given day until the test ends.

    A test that computes a date from today and sends it reads the clock
    once, the app reads it again; a run that crosses midnight in between
    moves the app's limits a day past the test's dates. Freezing the app to
    the test's day makes both one read. It replaces the clock where the app
    looks it up: date.today() in app.schemas, server_today() elsewhere.
    """

    def freeze(day: date) -> None:
        class FrozenDate(date):
            @classmethod
            def today(cls) -> date:
                return day

        monkeypatch.setattr(schemas, "date", FrozenDate)
        for module in (body, dashboard, foods, summary):
            monkeypatch.setattr(module, "server_today", lambda: day)

    return freeze


def register_and_login(client: TestClient, email: str) -> dict[str, str]:
    """Create an account and return headers authenticating as that user."""
    password = "correct-horse-battery"
    client.post("/auth/signup", json={"email": email, "password": password})
    response = client.post("/auth/login", json={"email": email, "password": password})
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
def auth_headers(client: TestClient) -> dict[str, str]:
    return register_and_login(client, "andrei@example.com")


@pytest.fixture
def other_auth_headers(client: TestClient) -> dict[str, str]:
    return register_and_login(client, "mallory@example.com")
