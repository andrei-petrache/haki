from collections.abc import Iterator

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings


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
