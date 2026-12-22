"""How many e-mails go out at once (app.mail.deliver)."""

import asyncio
import inspect
import logging
import threading
from collections.abc import Callable
from typing import Any

import pytest

from app import mail


class SilentServer:
    """A mail server that takes a connection and says nothing until let go."""

    def __init__(self) -> None:
        self.answer = threading.Event()
        self.lock = threading.Lock()
        self.started = 0

    def send(self) -> None:
        with self.lock:
            self.started += 1
        assert self.answer.wait(10)


async def until(ready: Callable[[], bool]) -> None:
    async with asyncio.timeout(10):
        while not ready():
            await asyncio.sleep(0.01)


def in_background(count: int, job: Callable[[], None]) -> list[asyncio.Task[Any]]:
    return [asyncio.create_task(mail.deliver(job)) for _ in range(count)]


def test_mails_waiting_for_a_silent_server_hold_only_a_few_threads() -> None:
    server = SilentServer()

    async def burst() -> int:
        # Like 45 signups at once: more than the 40 threads every request needs
        tasks = in_background(45, server.send)
        await until(lambda: server.started >= mail.SENDS_AT_ONCE)
        # Time for any more to start, if the cap did not hold
        await asyncio.sleep(0.1)
        at_once = server.started
        server.answer.set()
        await asyncio.gather(*tasks)
        return at_once

    assert asyncio.run(burst()) == mail.SENDS_AT_ONCE
    # Those over the cap were late, not lost
    assert server.started == 45


def test_a_mail_past_the_longest_queue_is_dropped_and_logged(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(mail, "PENDING_AT_MOST", 6)
    server = SilentServer()

    async def burst() -> None:
        tasks = in_background(6, server.send)
        await until(lambda: server.started == mail.SENDS_AT_ONCE)
        await mail.deliver(server.send)
        server.answer.set()
        await asyncio.gather(*tasks)
        # The queue is empty again: the next one goes out
        await mail.deliver(server.send)

    with caplog.at_level(logging.ERROR):
        asyncio.run(burst())

    assert server.started == 7
    [record] = caplog.records
    assert record.getMessage() == "An e-mail was not sent: 6 are waiting already"


def test_a_failed_mail_frees_its_place(caplog: pytest.LogCaptureFixture) -> None:
    def fail() -> None:
        raise TimeoutError("someone@example.com")

    async def many() -> None:
        for _ in range(mail.PENDING_AT_MOST + 1):
            await mail.deliver(fail)

    asyncio.run(many())

    messages = {record.getMessage() for record in caplog.records}
    assert messages == {"An e-mail was not sent: TimeoutError"}


def test_deliver_waits_in_the_event_loop_not_in_a_thread() -> None:
    # Starlette runs a background task that is not async in a shared thread
    assert inspect.iscoroutinefunction(mail.deliver)
