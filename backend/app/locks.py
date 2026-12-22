"""One lock per user, for requests that read rows and then write what follows
from them: a meal's entries are counted before one is added, a workout is
loaded before it is replaced, a food is looked up before it is logged.

Two such requests of one user at once (a double tap on Save, two devices)
would both read the old rows. With the lock the second waits, a few
milliseconds, and reads what the first one wrote.

It is the user's row, not the workout's, the food's or the exercise's. Those
requests touch several of them, and so does deleting the account: with one
lock, taken before anything else, no two can wait for each other.
"""

from sqlalchemy.orm import Session

from app.auth import unauthorized
from app.errors import ErrorCode
from app.models import User


def lock_account(session: Session, user: User) -> None:
    """Make the user's other locking requests wait until this one commits.

    Call it first in the endpoint: rows loaded before it may be out of date.
    401 if the account was deleted meanwhile, as for any later request.

    FOR NO KEY UPDATE, not FOR UPDATE: plain inserts of the user's rows, whose
    foreign key takes FOR KEY SHARE, do not wait. It does wait for the FOR
    SHARE and FOR UPDATE of app.consent.lock_user. A no-op on SQLite.
    """
    found = session.get(
        User, user.id, with_for_update={"key_share": True}, populate_existing=True
    )
    if found is None:
        raise unauthorized(ErrorCode.INVALID_TOKEN)
