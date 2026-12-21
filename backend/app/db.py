from collections.abc import Iterator

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings

# Connections one pod opens at most. Two pods, a third during a rolling update
# and one still stopping make 60 of PostgreSQL's 100 (max_connections).
POOL_SIZE = 5
MAX_OVERFLOW = 10
# Requests that may hold a session at once (SessionDep in app/auth.py); the
# others wait without a thread. Fewer than the pool's connections, always: a
# request keeps its connection from the token check to its end, but needs a
# worker thread for each step. Were every connection taken, the next requests
# would fill the threads waiting for one, and those that hold them could never
# go on. The 3 left over are for /ready and for exports, which open their own.
MAX_SESSIONS = POOL_SIZE + MAX_OVERFLOW - 3


def hide_row_values(context: ExceptionContext) -> None:
    """Keep only the first line of a PostgreSQL error, before it is raised.

    An error nothing catches ends in the log with its message, and
    PostgreSQL's DETAIL quotes users' data: Key (email)=(...), or the whole
    row a CHECK refused. The constraint's name is in the first line."""
    original, wrapped = context.original_exception, context.sqlalchemy_exception
    primary = getattr(getattr(original, "diag", None), "message_primary", None)
    if primary and wrapped is not None:
        wrapped.args = (str(wrapped.args[0]).replace(str(original), primary),)
        original.args = (primary,)


engine = create_engine(
    settings.db_url,
    pool_size=POOL_SIZE,
    max_overflow=MAX_OVERFLOW,
    pool_pre_ping=True,
    connect_args={"connect_timeout": 3},
    # Errors name the statement, never the values sent with it
    hide_parameters=True,
)
event.listen(engine, "handle_error", hide_row_values)

SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def get_session() -> Iterator[Session]:
    """Provide one database session per request and close it afterwards."""
    with SessionLocal() as session:
        yield session


def database_is_reachable() -> bool:
    """Return True if a trivial query against the database succeeds."""
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return False
    return True
