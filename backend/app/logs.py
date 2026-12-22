"""Tracebacks in the logs without what a user typed.

An exception's message often quotes the value that caused it: a password in
a failed validation, an e-mail in a duplicate key, the text of a number that
could not be read. So a logged exception shows its type and every line of
code it passed through, but not its message, unless its type is known to
name only code, files or what the server did. Database and validation
errors also say what went wrong and where, without the values.
"""

import logging
import sys
import traceback
from types import TracebackType
from typing import Any

import psycopg
from fastapi.exceptions import ValidationException
from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

# The database is unreachable, overloaded or shutting down, or a lock was
# not free in time; a name the code uses does not exist
SAFE_MESSAGES = (psycopg.OperationalError, PoolTimeoutError, NameError, ImportError)
# SQLSTATE classes whose first line names only tables, columns and
# constraints: 23 a constraint refused a row, 42 the SQL itself is wrong.
# Others quote values, e.g. 22: invalid input syntax for type integer: "..."
SAFE_SQLSTATES = ("23", "42")
# A list that breaks its response model has the same problem in every row
MAX_PROBLEMS = 10


def describe_database_error(exc: psycopg.Error) -> str:
    """What PostgreSQL refused; never its DETAIL, which quotes the row."""
    if isinstance(exc, SAFE_MESSAGES):
        return str(exc)
    message = exc.diag.message_primary
    if message and (exc.sqlstate or "").startswith(SAFE_SQLSTATES):
        return f"SQLSTATE {exc.sqlstate}, {message}"
    return f"SQLSTATE {exc.sqlstate}, constraint {exc.diag.constraint_name}"


def safe_details(exc: BaseException) -> str:
    """What can be said of an exception besides its type."""
    if isinstance(exc, DBAPIError):
        # The statement has placeholders where the values go
        statement = f"\n[SQL: {exc.statement}]"
        if isinstance(exc.orig, psycopg.Error):
            return describe_database_error(exc.orig) + statement
        if isinstance(exc, OperationalError):
            return f"{exc.orig}{statement}"
    if isinstance(exc, psycopg.Error):
        return describe_database_error(exc)
    if isinstance(exc, SAFE_MESSAGES):
        return str(exc)
    if isinstance(exc, OSError) and exc.strerror:
        return f"{exc.strerror}: {exc.filename}"
    if isinstance(exc, (ValidationException, ValidationError)):
        problems = [f"{each.get('type')} at {each.get('loc')}" for each in exc.errors()]
        more = len(problems) - MAX_PROBLEMS
        return "; ".join(problems[:MAX_PROBLEMS]) + (
            f"; {more} more" if more > 0 else ""
        )
    return "(message not logged)"


def describe(exc: BaseException) -> str:
    """The exception's lines of code, its type and what is safe to add; for
    a group, each exception in it too."""
    text = (
        "Traceback (most recent call last):\n"
        + "".join(traceback.format_tb(exc.__traceback__))
        + f"{type(exc).__module__}.{type(exc).__qualname__}: {safe_details(exc)}\n"
    )
    if isinstance(exc, BaseExceptionGroup):
        for number, inner in enumerate(exc.exceptions, start=1):
            text += f"\nIn the group, {number}:\n\n{safe_traceback(inner)}\n"
    return text


def safe_traceback(exc: BaseException) -> str:
    """The exception as Python prints it, its causes first, with
    safe_details() in place of each message."""
    lines: list[str] = []
    seen: set[int] = set()
    current: BaseException | None = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        lines.insert(0, describe(current))
        if current.__cause__ is not None:
            current = current.__cause__
        else:
            current = None if current.__suppress_context__ else current.__context__
    return "\nWhich led to:\n\n".join(lines).rstrip()


def keep_values_out_of_tracebacks() -> None:
    """Make every logger of the process, uvicorn's included, write
    safe_traceback(): a formatter uses a record's `exc_text` when it is set."""
    make_record = logging.getLogRecordFactory()
    if getattr(make_record, "keeps_values_out", False):
        return

    def safe_record(*args: Any, **kwargs: Any) -> logging.LogRecord:
        record = make_record(*args, **kwargs)
        if record.exc_info and record.exc_info[1] is not None:
            record.exc_text = safe_traceback(record.exc_info[1])
        return record

    safe_record.keeps_values_out = True  # type: ignore[attr-defined]
    logging.setLogRecordFactory(safe_record)


def print_safely(
    kind: type[BaseException], exc: BaseException, tb: TracebackType | None
) -> None:
    """sys.excepthook: how a command that fails says why."""
    if isinstance(exc, KeyboardInterrupt):
        sys.__excepthook__(kind, exc, tb)
        return
    print(safe_traceback(exc), file=sys.stderr)


def keep_values_out_of_crashes() -> None:
    """For commands (migrations, app.erasures, app.catalog_import), whose
    errors Python prints itself: the same rule there, and in their loggers.
    Call it once the settings are read: their errors hold no user's data and
    say which one is missing."""
    keep_values_out_of_tracebacks()
    sys.excepthook = print_safely
