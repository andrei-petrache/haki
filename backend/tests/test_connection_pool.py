"""Many requests at once must not lock the worker threads against the
database connections (app/db.py, MAX_SESSIONS)."""

import asyncio
from collections import Counter
from collections.abc import Iterator
from pathlib import Path

import httpx2
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import QueuePool

from app.db import MAX_OVERFLOW, MAX_SESSIONS, POOL_SIZE, get_session
from app.main import app
from app.models import Base, User
from app.security import create_access_token

# More than the 40 worker threads and the connections together
REQUESTS = 80


def test_sessions_leave_connections_free() -> None:
    assert MAX_SESSIONS < POOL_SIZE + MAX_OVERFLOW


def test_a_burst_of_requests_is_answered(tmp_path: Path) -> None:
    # A pool like the real one, which the other tests' single connection is
    # not; a short timeout, so a deadlock fails in 2 s instead of 30
    engine = create_engine(
        f"sqlite:///{tmp_path / 'pool.db'}",
        poolclass=QueuePool,
        pool_size=POOL_SIZE,
        max_overflow=MAX_OVERFLOW,
        pool_timeout=2,
    )
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)
    with sessions() as session:
        user = User(email="burst@example.com", password_hash="not-a-real-hash")
        session.add(user)
        session.commit()
        headers = {"Authorization": f"Bearer {create_access_token(user.id)}"}

    def override_get_session() -> Iterator[Session]:
        with sessions() as session:
            yield session

    async def burst() -> Counter[int]:
        transport = httpx2.ASGITransport(app=app)
        async with httpx2.AsyncClient(
            transport=transport, base_url="http://test", headers=headers
        ) as client:
            responses = await asyncio.gather(
                *(client.get("/foods") for _ in range(REQUESTS))
            )
        return Counter(response.status_code for response in responses)

    app.dependency_overrides[get_session] = override_get_session
    try:
        statuses = asyncio.run(burst())
    finally:
        app.dependency_overrides.clear()
        engine.dispose()

    assert statuses == {200: REQUESTS}
