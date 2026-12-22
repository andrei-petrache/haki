"""A logged error shows where it happened, not what the user sent (app/logs.py)."""

import json
import logging
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import APIRouter
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient
from pydantic import BaseModel
from sqlalchemy.exc import OperationalError

from app import catalog_import, erasures, logs
from app.db import engine, get_session
from app.main import app
from app.security import create_access_token

PASSWORD, EMAIL = "typed-password", "typed@example.com"


def crash() -> None:
    """Fail the way a broken error handler does: one error during another."""
    try:
        raise RequestValidationError([{"input": PASSWORD}], body={"email": EMAIL})
    except RequestValidationError:
        raise ValueError(f"cannot encode {PASSWORD}") from None


def crash_again() -> None:
    try:
        crash()
    except ValueError as exc:
        raise RuntimeError(EMAIL) from exc


# Uvicorn's logger for a crash in the app, and one of the app's own
@pytest.mark.parametrize("logger", ["uvicorn.error", "app.main"])
def test_a_crash_is_logged_with_its_code_but_not_its_values(
    logger: str, caplog: pytest.LogCaptureFixture
) -> None:
    try:
        crash_again()
    except RuntimeError as exc:
        logging.getLogger(logger).error("Exception in ASGI application", exc_info=exc)

    assert PASSWORD not in caplog.text
    assert EMAIL not in caplog.text
    # What finding the bug needs: each error's type and line, the cause first
    cause = caplog.text.index("builtins.ValueError: (message not logged)")
    assert cause < caplog.text.index("builtins.RuntimeError: (message not logged)")
    assert "in crash_again" in caplog.text


def test_an_unreachable_database_is_logged_with_its_reason(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    def broken() -> None:
        raise OperationalError("SELECT 1", {}, Exception("connection refused"))

    app.dependency_overrides[get_session] = broken
    token = {"Authorization": f"Bearer {create_access_token(1)}"}

    response = client.delete("/foods/424242", headers=token)
    login = client.post("/auth/login", json={"email": EMAIL, "password": PASSWORD})

    assert (response.status_code, login.status_code) == (503, 503)
    assert "connection refused" in caplog.text
    assert "Database unavailable during DELETE /foods/{food_id}" in caplog.text
    for typed in ("424242", EMAIL, PASSWORD):
        assert typed not in caplog.text


def test_the_apps_engine_leaves_the_values_out_of_its_errors() -> None:
    assert engine.hide_parameters is True


def test_a_response_that_breaks_its_model_names_the_endpoint_and_the_field(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    class Answer(BaseModel):
        amount: int

    router = APIRouter()

    @router.get("/broken/{item}", response_model=list[Answer])
    def broken(item: str) -> list[dict[str, str]]:
        return [{"amount": PASSWORD}] * 12

    routes = list(app.router.routes)
    app.include_router(router)
    try:
        response = TestClient(app, raise_server_exceptions=False).get("/broken/typed")
        with pytest.raises(Exception) as caught:
            client.get("/broken/typed")
    finally:
        app.router.routes[:] = routes
    logging.getLogger("uvicorn.error").error("Exception", exc_info=caught.value)

    assert (response.status_code, response.text) == (500, "Internal Server Error")
    assert "Unhandled error in GET /broken/{item}" in caplog.text
    assert "int_parsing at ('response', 0, 'amount')" in caplog.text
    assert "2 more" in caplog.text
    assert PASSWORD not in caplog.text


def test_each_error_of_a_group_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    try:
        crash_again()
    except RuntimeError as exc:
        group = ExceptionGroup(EMAIL, [exc, KeyError(PASSWORD)])

    logging.getLogger("uvicorn.error").error("Exception", exc_info=group)

    assert "in crash_again" in caplog.text
    for kind in ("ExceptionGroup", "RuntimeError", "ValueError", "KeyError"):
        assert f"builtins.{kind}: (message not logged)" in caplog.text
    assert PASSWORD not in caplog.text
    assert EMAIL not in caplog.text


def test_a_failed_command_prints_where_but_not_the_values(tmp_path: Path) -> None:
    log = tmp_path / "erasures.jsonl"
    entry = dict.fromkeys(erasures.FIELDS, PASSWORD)
    log.write_text(json.dumps(entry), encoding="utf-8")
    env = {key: value for key, value in os.environ.items() if not key.startswith("DB_")}
    env["DATABASE_URL"] = "sqlite://"

    result = subprocess.run(
        [sys.executable, "-m", "app.erasures", "reapply", str(log)],
        cwd=Path(__file__).resolve().parents[1],
        env=env,
        capture_output=True,
        text=True,
    )

    assert result.returncode == 1
    assert "builtins.ValueError: (message not logged)" in result.stderr
    assert "in parse" in result.stderr
    assert PASSWORD not in result.stderr


def test_the_catalog_import_follows_the_rule_too(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail(*_: object) -> None:
        raise ValueError(PASSWORD)

    monkeypatch.setattr(sys, "excepthook", sys.__excepthook__)
    monkeypatch.setattr(catalog_import, "check_files", lambda _: None)
    monkeypatch.setattr(catalog_import, "import_catalog", fail)

    with pytest.raises(ValueError, match=PASSWORD):
        catalog_import.main()

    assert sys.excepthook is logs.print_safely
