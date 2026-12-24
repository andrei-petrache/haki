import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
    false,
    func,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    column_property,
    mapped_column,
    relationship,
)

MEAL_TYPES = ("breakfast", "lunch", "dinner", "snack")

# A list of strings: JSONB in PostgreSQL, which a GIN index can search with
# @> ("contains"); plain JSON elsewhere (the tests' SQLite)
StringList = JSON().with_variant(JSONB(), "postgresql")
# A list of objects, or one object; None is stored as SQL NULL, not JSON null
JsonList = StringList
JsonObject = JSON(none_as_null=True).with_variant(
    JSONB(none_as_null=True), "postgresql"
)
IdList = JSON().with_variant(JSONB(), "postgresql")


class Base(DeclarativeBase):
    """Base class for all ORM models."""


class User(Base):
    """A registered user of the app."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "target_mode IN ('manual', 'adaptive')", name="ck_users_target_mode"
        ),
        CheckConstraint(
            "goal_kg_per_week BETWEEN -1 AND 0.5", name="ck_users_goal_kg_per_week"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    # When the password was last changed or the other devices logged out
    # (POST /auth/logout-others); null if never. Every token carries it
    # (app.security.password_stamp), so either one refuses older tokens.
    password_changed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )
    daily_calorie_target: Mapped[int | None] = mapped_column(default=None)
    # When the user proved that `email` is theirs (app/verification.py); null
    # if never. It vouches for this address only: changing the address must
    # clear this and delete the account's EmailVerificationTokens.
    email_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )
    # "en" or "ro"; null follows the browser's language
    language: Mapped[str | None] = mapped_column(String(5), default=None)
    # "manual": daily_calorie_target is the target. "adaptive": it is only
    # the fallback while the estimate is collecting (app/body.py). The
    # server default fills existing rows, and the previous version's inserts.
    target_mode: Mapped[str] = mapped_column(
        String(10), default="manual", server_default="manual"
    )
    # Kg a week the user wants to gain (positive) or lose (negative)
    goal_kg_per_week: Mapped[float | None] = mapped_column(
        Numeric(3, 2, asdecimal=False), default=None
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class PasswordResetRequest(Base):
    """When a reset link was asked for an account: at most 3 an hour per
    account (app/password_reset.py). The token itself is never stored: it
    is a signed JWT that the reset uses up (app.security.create_reset_token).
    Rows older than an hour are deleted at the account's next request."""

    __tablename__ = "password_reset_requests"
    __table_args__ = (
        Index("ix_password_reset_requests_user_id_created_at", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class EmailVerificationToken(Base):
    """The last verification link sent to an account (app/verification.py):
    only the token's SHA-256. A newer link replaces it and confirming deletes
    it. How many were sent is counted in EmailSend."""

    __tablename__ = "email_verification_tokens"
    __table_args__ = (
        UniqueConstraint("token_hash", name="uq_email_verification_tokens_token_hash"),
        Index("ix_email_verification_tokens_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Invitation(Base):
    """An open invitation to sign up (app/invitations.py), of the user who
    made it: only the SHA-256 of its code. The signup that uses it deletes
    it, so who invited whom is never stored. Expired rows are deleted when
    their user next makes an invitation."""

    __tablename__ = "invitations"
    __table_args__ = (
        UniqueConstraint("code_hash", name="uq_invitations_code_hash"),
        Index("ix_invitations_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    code_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Consent(Base):
    """A consent the user gave (GDPR Art. 7 and 9), kept as history: giving
    adds a row, withdrawing sets withdrawn_at. Valid while the latest row of
    the purpose is not withdrawn and its version is the current one
    (app/consent.py). The text accepted is in the repository under its
    version; text_sha256 proves which one was shown."""

    __tablename__ = "consents"
    __table_args__ = (
        CheckConstraint("purpose IN ('health_data')", name="ck_consents_purpose"),
        Index("ix_consents_user_id_purpose", "user_id", "purpose"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    purpose: Mapped[str] = mapped_column(String(30))
    version: Mapped[str] = mapped_column(String(20))
    # The language the text was shown in, and its hash
    locale: Mapped[str] = mapped_column(String(5))
    text_sha256: Mapped[str] = mapped_column(String(64))
    given_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    withdrawn_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )


class EmailSend(Base):
    """One verification link sent to an address, to limit how many it gets
    (app/verification.py). Tied to the address and not to the account, or
    deleting the account and signing up again would start the count over.

    The address is stored only as an HMAC-SHA256 under the server's key, so
    the table alone is no list of addresses. Still personal data, and it
    outlives the account: rows over a day old are deleted whenever a link is
    sent to anybody. Not in the export: only the hash says whose a row is."""

    __tablename__ = "email_sends"
    __table_args__ = (Index("ix_email_sends_address_hash", "address_hash"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    address_hash: Mapped[str] = mapped_column(String(64))
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Erasure(Base):
    """What a restore from an older dump must erase again (app/erasures.py):
    a deleted account, or health data deleted when its consent was
    withdrawn. No personal data: the user's id and created_at (the id alone
    could match a new user after a restore resets the id sequence).

    Not user data: no foreign key, so a row outlives the account it is
    about, and neither the export nor the account deletion touches it."""

    __tablename__ = "erasures"
    __table_args__ = (
        CheckConstraint("kind IN ('account', 'consent')", name="ck_erasures_kind"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int]
    user_created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    kind: Mapped[str] = mapped_column(String(20))
    # The consent withdrawn, for kind "consent"
    purpose: Mapped[str | None] = mapped_column(String(30), default=None)
    erased_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class OffProduct(Base):
    """A product from Open Food Facts, cached (app/barcode.py).

    A database of its own under the ODbL: never mixed with the catalog or
    with users' foods. Not a plain copy: app/off_products.py lists what is
    changed.
    Only products found are stored. Not user data: no user_id."""

    __tablename__ = "off_products"

    # The barcode as a GTIN-14, zero-padded (a UPC-A and its EAN-13 match)
    gtin: Mapped[str] = mapped_column(String(14), primary_key=True)
    name: Mapped[str | None] = mapped_column(String(200), default=None)
    name_ro: Mapped[str | None] = mapped_column(String(200), default=None)
    brand: Mapped[str | None] = mapped_column(String(200), default=None)
    quantity: Mapped[str | None] = mapped_column(String(100), default=None)
    # Null where Open Food Facts gives no number; missing kcal come from its
    # kilojoules. Out-of-range values are kept here, left out of the answer
    calories_per_100g: Mapped[float | None] = mapped_column(default=None)
    protein_per_100g: Mapped[float | None] = mapped_column(default=None)
    carbs_per_100g: Mapped[float | None] = mapped_column(default=None)
    fat_per_100g: Mapped[float | None] = mapped_column(default=None)
    # Open Food Facts' own last change, a Unix time
    off_last_modified: Mapped[int | None] = mapped_column(BigInteger, default=None)
    # When it was asked for, or when the export it came from was made
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # From Open Food Facts' data export (app/off_import.py), not from a lookup
    from_export: Mapped[bool] = mapped_column(default=False, server_default=false())


# Tables that belong to no account: left out of the export and of the
# deletion (Erasure names users and EmailSend holds hashes of addresses, but
# both must outlive the account; OffProduct names no one)
SYSTEM_TABLES = {"email_sends", "erasures", "off_products"}


class BodyWeight(Base):
    """One weigh-in: at most one per user and day. Health data (GDPR Art. 9):
    never logged, never in a metric label."""

    __tablename__ = "body_weights"
    __table_args__ = (
        # Its leading user_id column also serves lookups by user
        UniqueConstraint(
            "user_id", "measured_on", name="uq_body_weights_user_id_measured_on"
        ),
        CheckConstraint(
            "weight_kg BETWEEN 20 AND 400", name="ck_body_weights_weight_kg"
        ),
        CheckConstraint(
            "measured_on >= '2000-01-01'", name="ck_body_weights_measured_on"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    measured_on: Mapped[date]
    # Exact to 10 g; read as a float, so JSON never gets a string
    weight_kg: Mapped[float] = mapped_column(Numeric(5, 2, asdecimal=False))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class TdeeEstimate(Base):
    """A user's estimated daily energy use for one week (app/adaptive.py).

    Written once, at the first read of the week, and never changed: each
    estimate is smoothed against the one before, so the history must stay
    as it was computed. The target is not stored: it follows from the TDEE
    and the goal the user has when it is read.
    """

    __tablename__ = "tdee_estimates"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "week_start", name="uq_tdee_estimates_user_id_week_start"
        ),
        CheckConstraint(
            "status IN ('collecting', 'adaptive')", name="ck_tdee_estimates_status"
        ),
        CheckConstraint(
            "(status = 'collecting') = (tdee_kcal IS NULL)",
            name="ck_tdee_estimates_tdee_when_adaptive",
        ),
        CheckConstraint(
            "tdee_kcal BETWEEN 1200 AND 5000", name="ck_tdee_estimates_tdee_kcal"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # The Monday of the week it is for; it looks at the 21 days before
    week_start: Mapped[date]
    status: Mapped[str] = mapped_column(String(20))
    tdee_kcal: Mapped[int | None]
    slope_kg_per_week: Mapped[float | None]
    trend_weight_kg: Mapped[float | None]
    # The user's goal when it was computed, for the history only
    goal_kg_per_week: Mapped[float | None] = mapped_column(
        Numeric(3, 2, asdecimal=False)
    )
    weigh_ins: Mapped[int]
    logged_days: Mapped[int]
    # What was still missing while collecting, comma-separated; "" otherwise
    reasons: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class TrainingGoal(Base):
    """How many workouts a week the user aims for, from one week on until the
    next row; null means no goal. Kept as history, one row per change, so a
    past week is always read against the goal it had (app/training.py)."""

    __tablename__ = "training_goals"
    __table_args__ = (
        # Its leading user_id column also serves lookups by user
        UniqueConstraint(
            "user_id", "from_week", name="uq_training_goals_user_id_from_week"
        ),
        CheckConstraint(
            "weekly_goal BETWEEN 1 AND 7", name="ck_training_goals_weekly_goal"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # The Monday of the first week it is for
    from_week: Mapped[date]
    weekly_goal: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class TrainingPause(Base):
    """Days on which the user's streak of weeks is frozen (app/training.py).

    Only the days, never the reason: "ill" would be health data (GDPR
    Art. 9), and nothing needs it."""

    __tablename__ = "training_pauses"
    __table_args__ = (
        # Its leading user_id column also serves lookups by user
        UniqueConstraint(
            "user_id", "starts_on", name="uq_training_pauses_user_id_starts_on"
        ),
        CheckConstraint("ends_on >= starts_on", name="ck_training_pauses_ends_on"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    starts_on: Mapped[date]
    # The last day paused; null while the pause goes on
    ends_on: Mapped[date | None] = mapped_column(default=None)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class CatalogSource(Base):
    """Where catalog rows come from, under which licence, credited how.

    Shared by everyone and written only by the catalog import, never by a
    request: catalog tables hold no user data and no user_id.
    """

    __tablename__ = "catalog_sources"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Stable name the import finds its source by, e.g. "usda-fdc-sr-legacy"
    key: Mapped[str] = mapped_column(String(50), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    url: Mapped[str] = mapped_column(String(500))
    # SPDX identifier, e.g. "CC0-1.0", "Unlicense", "ODbL-1.0"
    license: Mapped[str] = mapped_column(String(50))
    # The credit line shown to users, in the source's requested form
    attribution: Mapped[str] = mapped_column(String(1000))
    # Whether the licence requires that credit on screen (ODbL, CC-BY-SA),
    # rather than it being a courtesy (CC0, Unlicense)
    attribution_required: Mapped[bool]
    # Whether a database derived from it must keep the same licence
    share_alike: Mapped[bool]
    # Whether its values are Haki's own estimates (haki-ro-staples: recipes
    # of USDA ingredients) rather than measured or published by the source.
    # The server default fills existing rows and the previous version's
    # import, whose sources are all measured data.
    estimated: Mapped[bool] = mapped_column(default=False, server_default=false())
    # The dataset's own version: a release date or a commit SHA
    version: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class CatalogFood(Base):
    """A food of the shared catalog, with nutrients per 100 g."""

    __tablename__ = "catalog_foods"
    __table_args__ = (
        # What makes the import idempotent: one row per item of a source
        UniqueConstraint(
            "source_id", "source_ref", name="uq_catalog_foods_source_id_source_ref"
        ),
        CheckConstraint(
            "calories_per_100g >= 0 AND protein_per_100g >= 0 "
            "AND carbs_per_100g >= 0 AND fat_per_100g >= 0",
            name="ck_catalog_foods_non_negative_nutrients",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("catalog_sources.id"))
    # The item's id at its source, e.g. a USDA FDC id
    source_ref: Mapped[str] = mapped_column(String(100))
    # English, the app's first language; name_ro when the data has one
    name: Mapped[str] = mapped_column(String(100))
    name_ro: Mapped[str | None] = mapped_column(String(100), default=None)
    # app.schemas.FoodGroup, checked by the import; null until it next runs
    food_group: Mapped[str | None] = mapped_column(String(20), default=None)
    # Both names, lower case, without diacritics (app.catalog_search)
    search_text: Mapped[str] = mapped_column(String(250))
    calories_per_100g: Mapped[float]
    protein_per_100g: Mapped[float]
    carbs_per_100g: Mapped[float]
    fat_per_100g: Mapped[float]
    # Named amounts, e.g. 1 slice = 29 g, the usual one first; the shape is
    # app.schemas.PortionResponse. In the row, not a table of their own: they
    # are only ever read and imported with their food. The server default
    # fills existing rows and the previous version's import.
    portions: Mapped[list[dict[str, Any]]] = mapped_column(
        JsonList, default=list, server_default="[]"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Always loaded in the same query as the food: whoever shows its values
    # must know whether they are estimates (app.foods.is_estimated)
    source: Mapped[CatalogSource] = relationship(lazy="joined")


class CatalogExercise(Base):
    """An exercise of the shared catalog."""

    __tablename__ = "catalog_exercises"
    __table_args__ = (
        UniqueConstraint(
            "source_id",
            "source_ref",
            name="uq_catalog_exercises_source_id_source_ref",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("catalog_sources.id"))
    source_ref: Mapped[str] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(100))
    name_ro: Mapped[str | None] = mapped_column(String(100), default=None)
    search_text: Mapped[str] = mapped_column(String(250))
    # The source's own vocabulary, in English, e.g. "strength", "barbell";
    # the frontend translates it
    category: Mapped[str | None] = mapped_column(String(30), default=None)
    equipment: Mapped[str | None] = mapped_column(String(30), default=None)
    level: Mapped[str | None] = mapped_column(String(30), default=None)
    force: Mapped[str | None] = mapped_column(String(30), default=None)
    mechanic: Mapped[str | None] = mapped_column(String(30), default=None)
    primary_muscles: Mapped[list[str]] = mapped_column(StringList)
    secondary_muscles: Mapped[list[str]] = mapped_column(StringList)
    # Paths of the images inside the source, kept as a reference only: they
    # are not served until their origin and hosting are decided
    image_refs: Mapped[list[str]] = mapped_column(StringList)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    source: Mapped[CatalogSource] = relationship()


# Search reads search_text with LIKE '%word%', which a B-tree cannot serve.
# A trigram GIN index (pg_trgm) can, for words of 3 letters or more; the
# extension is created by the migration. PostgreSQL only: elsewhere these
# are plain indexes.
Index(
    "ix_catalog_foods_search_text_trgm",
    CatalogFood.search_text,
    postgresql_using="gin",
    postgresql_ops={"search_text": "gin_trgm_ops"},
)
Index(
    "ix_catalog_exercises_search_text_trgm",
    CatalogExercise.search_text,
    postgresql_using="gin",
    postgresql_ops={"search_text": "gin_trgm_ops"},
)
# Filtering by muscle: primary_muscles @> '["chest"]'. jsonb_path_ops is
# smaller than the default and serves exactly @>.
Index(
    "ix_catalog_exercises_primary_muscles",
    CatalogExercise.primary_muscles,
    postgresql_using="gin",
    postgresql_ops={"primary_muscles": "jsonb_path_ops"},
)


class Food(Base):
    """A food in a user's personal list, with nutrients per 100 g."""

    __tablename__ = "foods"
    __table_args__ = (
        UniqueConstraint("user_id", "name", name="uq_foods_user_id_name"),
        CheckConstraint(
            "calories_per_100g >= 0 AND protein_per_100g >= 0 "
            "AND carbs_per_100g >= 0 AND fat_per_100g >= 0",
            name="ck_foods_non_negative_nutrients",
        ),
        # One copy of a catalog food per user. NULLs never conflict, so
        # foods typed in by hand are not limited.
        UniqueConstraint(
            "user_id", "catalog_food_id", name="uq_foods_user_id_catalog_food_id"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    calories_per_100g: Mapped[float]
    protein_per_100g: Mapped[float]
    carbs_per_100g: Mapped[float]
    fat_per_100g: Mapped[float]
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # The catalog food this one was copied from, if any. A copy, not a
    # reference: a later import never changes what the user logged, and
    # the user may edit it. Nullable, so the previous version of the app,
    # which does not know the column, still inserts foods.
    catalog_food_id: Mapped[int | None] = mapped_column(
        ForeignKey("catalog_foods.id", name="fk_foods_catalog_food_id"), default=None
    )
    # When the user marked it as a favourite; null when it is not one.
    # Nullable without a default, so the previous version still inserts;
    # a time rather than a nullable flag, which would have three states.
    favourited_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )

    # The barcode (GTIN-14) of the Open Food Facts product this food was made
    # from, if any: the ODbL asks for a credit wherever its data shows
    # (app.foods.credit_for). No foreign key: off_products is a cache, and
    # the credit is still owed once a product leaves it. Nullable, so the
    # previous version still inserts.
    off_gtin: Mapped[str | None] = mapped_column(String(14), default=None)

    # Read-only: for the catalog's names next to the user's own one
    catalog_food: Mapped[CatalogFood | None] = relationship()

    @property
    def favourite(self) -> bool:
        """Whether the user marked this food as a favourite."""
        return self.favourited_at is not None


def client_key_index(table: str) -> Index:
    """One row per user and Idempotency-Key; rows without a key (null) are
    not indexed at all."""
    return Index(
        f"uq_{table}_user_id_client_key",
        "user_id",
        "client_key",
        unique=True,
        postgresql_where=text("client_key IS NOT NULL"),
        sqlite_where=text("client_key IS NOT NULL"),
    )


class FoodPortion(Base):
    """A portion a user named on one of their own foods, e.g. 1 slice = 32 g.

    It belongs to its food, and through it to the user. The catalog's own
    portions are not here but on CatalogFood. No entry refers to it: an entry
    keeps a copy of the name (MealEntry.portion).
    """

    __tablename__ = "food_portions"
    __table_args__ = (
        UniqueConstraint("food_id", "name", name="uq_food_portions_food_id_name"),
        CheckConstraint("grams > 0", name="ck_food_portions_grams_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # The unique constraint's index, which starts with food_id, serves the
    # lookups and the cascade
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(50))
    grams: Mapped[float]


class MealEntry(Base):
    """An amount of a food eaten by a user on a given day and meal."""

    __tablename__ = "meal_entries"
    __table_args__ = (
        CheckConstraint("grams > 0", name="ck_meal_entries_positive_grams"),
        CheckConstraint(
            "meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')",
            name="ck_meal_entries_meal_type",
        ),
        Index("ix_meal_entries_user_id_eaten_on", "user_id", "eaten_on"),
        client_key_index("meal_entries"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    food_id: Mapped[int] = mapped_column(
        ForeignKey("foods.id", ondelete="RESTRICT"), index=True
    )
    eaten_on: Mapped[date]
    meal_type: Mapped[str] = mapped_column(String(20))
    grams: Mapped[float]
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # The client's Idempotency-Key, so a request sent again (an offline
    # queue whose answer got lost) returns this entry instead of a second
    # one; null when the client sent none (app/entries.py)
    client_key: Mapped[uuid.UUID | None] = mapped_column(Uuid, default=None)
    # How the user counted the grams, e.g. 2 x "egg" (app.schemas.EntryPortion);
    # null when they typed grams. A copy of the portion's names, not a
    # reference, so changing or deleting a portion never changes an entry.
    # `grams` stays the amount eaten: nothing is computed from this.
    portion: Mapped[dict[str, Any] | None] = mapped_column(JsonObject, default=None)

    food: Mapped[Food] = relationship()


class QuickEntry(Base):
    """A one-off amount of calories (and maybe macros) logged without a food.

    A table of its own, not a meal_entries row with a null food_id: the
    previous version reads entry.food on every meal entry, so after a
    rollback a null food would turn a whole day into a 500. This table it
    simply never reads.
    """

    __tablename__ = "quick_entries"
    __table_args__ = (
        CheckConstraint(
            "calories >= 0 AND protein >= 0 AND carbs >= 0 AND fat >= 0",
            name="ck_quick_entries_non_negative_nutrients",
        ),
        CheckConstraint(
            "meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')",
            name="ck_quick_entries_meal_type",
        ),
        Index("ix_quick_entries_user_id_eaten_on", "user_id", "eaten_on"),
        client_key_index("quick_entries"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    eaten_on: Mapped[date]
    meal_type: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(100))
    # The amounts themselves, not per 100 g: there is no food to scale
    calories: Mapped[float]
    protein: Mapped[float]
    carbs: Mapped[float]
    fat: Mapped[float]
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # As on MealEntry: the client's Idempotency-Key, or null
    client_key: Mapped[uuid.UUID | None] = mapped_column(Uuid, default=None)


class SavedMeal(Base):
    """A named group of foods and quick items ("My breakfast"), logged
    together. Logging copies it into the diary: no entry points back here,
    so changing or deleting it never changes a logged day."""

    __tablename__ = "saved_meals"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    # In the order they were added, as in a workout
    foods: Mapped[list[SavedMealFood]] = relationship(
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="SavedMealFood.id",
    )
    quick_items: Mapped[list[SavedMealQuickItem]] = relationship(
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="SavedMealQuickItem.id",
    )


# Unique per user whatever the case, as program names are. Its leading
# user_id column also serves lookups by user.
Index(
    "uq_saved_meals_user_id_lower_name",
    SavedMeal.user_id,
    func.lower(SavedMeal.name),
    unique=True,
)


class SavedMealFood(Base):
    """An amount of one of the user's foods in a saved meal."""

    __tablename__ = "saved_meal_foods"
    __table_args__ = (
        CheckConstraint("grams > 0", name="ck_saved_meal_foods_positive_grams"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    saved_meal_id: Mapped[int] = mapped_column(
        ForeignKey("saved_meals.id", ondelete="CASCADE"), index=True
    )
    # Deferred, as WorkoutExercise.exercise_id is, and for the same reason:
    # deleting a user reaches these rows only through saved_meals. Deleting
    # a food still in a saved meal fails at commit, in this version and in
    # the previous one alike: a 409, nothing deleted.
    food_id: Mapped[int] = mapped_column(
        ForeignKey("foods.id", deferrable=True, initially="DEFERRED"), index=True
    )
    grams: Mapped[float]
    # As MealEntry.portion, which it is copied from and to
    portion: Mapped[dict[str, Any] | None] = mapped_column(JsonObject, default=None)

    # One-way on purpose, as WorkoutExercise.exercise
    food: Mapped[Food] = relationship()


class SavedMealQuickItem(Base):
    """Calories (and maybe macros) without a food in a saved meal: what a
    quick entry is in the diary."""

    __tablename__ = "saved_meal_quick_items"
    __table_args__ = (
        CheckConstraint(
            "calories >= 0 AND protein >= 0 AND carbs >= 0 AND fat >= 0",
            name="ck_saved_meal_quick_items_non_negative_nutrients",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    saved_meal_id: Mapped[int] = mapped_column(
        ForeignKey("saved_meals.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    calories: Mapped[float]
    protein: Mapped[float]
    carbs: Mapped[float]
    fat: Mapped[float]


class SavedMealLog(Base):
    """One logging of a saved meal under an Idempotency-Key: what was asked
    and which entries it made, so the same request sent again returns them
    instead of logging the meal twice (app/saved_meals.py). One row for all
    the entries: a key on each of them could not be unique."""

    __tablename__ = "saved_meal_logs"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "client_key", name="uq_saved_meal_logs_user_id_client_key"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    client_key: Mapped[uuid.UUID] = mapped_column(Uuid)
    # Plain ids, not foreign keys: a request sent again must still be
    # recognized after the saved meal or some of the entries are deleted
    saved_meal_id: Mapped[int]
    eaten_on: Mapped[date]
    meal_type: Mapped[str] = mapped_column(String(20))
    entry_ids: Mapped[list[int]] = mapped_column(IdList)
    quick_entry_ids: Mapped[list[int]] = mapped_column(IdList)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Exercise(Base):
    """An exercise in a user's personal catalog, e.g. "Bench press"."""

    __tablename__ = "exercises"
    __table_args__ = (
        # One copy of a catalog exercise per user, as for foods
        UniqueConstraint(
            "user_id",
            "catalog_exercise_id",
            name="uq_exercises_user_id_catalog_exercise_id",
        ),
        CheckConstraint("rest_seconds > 0", name="ck_exercises_positive_rest"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # The catalog exercise this one was copied from, if any (see
    # Food.catalog_food_id)
    catalog_exercise_id: Mapped[int | None] = mapped_column(
        ForeignKey("catalog_exercises.id", name="fk_exercises_catalog_exercise_id"),
        default=None,
    )
    # How long the user rests between its sets; null: as long as the last rest
    rest_seconds: Mapped[int | None] = mapped_column(default=None)
    # What it is done with, as the catalog says; read with the exercise, not kept
    equipment: Mapped[str | None] = column_property(
        select(CatalogExercise.equipment)
        .where(CatalogExercise.id == catalog_exercise_id)
        .correlate_except(CatalogExercise)
        .scalar_subquery()
    )


# Unique per user whatever the case: "Squat" and "squat" are one exercise.
# Its leading user_id column also serves lookups by user.
Index(
    "uq_exercises_user_id_lower_name",
    Exercise.user_id,
    func.lower(Exercise.name),
    unique=True,
)


class Workout(Base):
    """A training session of a user on a given day."""

    __tablename__ = "workouts"
    __table_args__ = (
        Index("ix_workouts_user_id_performed_on", "user_id", "performed_on"),
        client_key_index("workouts"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    performed_on: Mapped[date]
    note: Mapped[str | None] = mapped_column(String(500), default=None)
    # The program day it was started from, so the editor can show the plan
    # next to what was done; null for a workout logged by hand. SET NULL:
    # deleting or replacing the day leaves the workout whole, only unlinked.
    # Nullable, so the previous version, which does not know it, still inserts.
    program_day_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "program_days.id",
            ondelete="SET NULL",
            name="fk_workouts_program_day_id",
        ),
        default=None,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # As on MealEntry: the client's Idempotency-Key, or null. With it, the
    # SHA-256 of the request that made the workout: everything in a workout
    # can be edited, so its rows cannot tell whether a request sent again is
    # the same one (app/workouts.py)
    client_key: Mapped[uuid.UUID | None] = mapped_column(Uuid, default=None)
    client_digest: Mapped[str | None] = mapped_column(String(64), default=None)

    # Read-only: the day's program_id, for the client to read the plan
    program_day: Mapped[ProgramDay | None] = relationship()

    # In the order they were added. Replacing the list deletes the old rows
    # (delete-orphan); deleting the workout leaves that to the database's
    # ON DELETE CASCADE (passive_deletes) instead of loading every row first.
    exercises: Mapped[list[WorkoutExercise]] = relationship(
        back_populates="workout",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="WorkoutExercise.id",
    )

    @property
    def program_id(self) -> int | None:
        """The program of the day it was started from, if that day still exists.

        Reads program_day: load it with the workouts, or each one costs a query.
        """
        return self.program_day.program_id if self.program_day else None


class WorkoutExercise(Base):
    """One exercise as done in one workout; its sets hang off this row."""

    __tablename__ = "workout_exercises"

    id: Mapped[int] = mapped_column(primary_key=True)
    workout_id: Mapped[int] = mapped_column(
        ForeignKey("workouts.id", ondelete="CASCADE"), index=True
    )
    # Deferred: checked at COMMIT, not after each statement. Deleting a user
    # cascades to their exercises directly, but to these rows only two levels
    # down, through workouts; PostgreSQL checks the exercises' cascade before
    # it reaches them, so an immediate check (RESTRICT or NO ACTION alike)
    # would make deleting a user fail. Deleting a used exercise still fails,
    # at commit, which commit_or_conflict turns into a 409.
    exercise_id: Mapped[int] = mapped_column(
        ForeignKey("exercises.id", deferrable=True, initially="DEFERRED"),
        index=True,
    )

    workout: Mapped[Workout] = relationship(back_populates="exercises")
    # One-way on purpose: with a list on Exercise, the ORM would try to null
    # exercise_id here when an exercise is deleted, instead of letting the
    # database refuse
    exercise: Mapped[Exercise] = relationship()
    sets: Mapped[list[WorkoutSet]] = relationship(
        back_populates="workout_exercise",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="WorkoutSet.id",
    )


class WorkoutSet(Base):
    """One set of an exercise in a workout: repetitions at a weight."""

    __tablename__ = "workout_sets"
    __table_args__ = (
        CheckConstraint("reps > 0", name="ck_workout_sets_positive_reps"),
        CheckConstraint("weight_kg >= 0", name="ck_workout_sets_non_negative_weight"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    workout_exercise_id: Mapped[int] = mapped_column(
        ForeignKey("workout_exercises.id", ondelete="CASCADE"), index=True
    )
    reps: Mapped[int]
    # 0 for bodyweight exercises
    weight_kg: Mapped[float]
    # Done to get ready: kept and shown, but in no record, total or level
    warmup: Mapped[bool] = mapped_column(default=False, server_default=false())

    workout_exercise: Mapped[WorkoutExercise] = relationship(back_populates="sets")


class Program(Base):
    """A user's weekly training plan, e.g. "Push/Pull/Legs"."""

    __tablename__ = "programs"
    __table_args__ = (
        CheckConstraint("weeks BETWEEN 1 AND 52", name="ck_programs_weeks"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    # How long it is meant to be followed; null for one with no end
    weeks: Mapped[int | None] = mapped_column(default=None)

    # Deleting the program leaves its days to ON DELETE CASCADE (passive_deletes)
    days: Mapped[list[ProgramDay]] = relationship(
        back_populates="program",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ProgramDay.position",
    )


# Unique per user whatever the case, as exercise names are. Its leading
# user_id column also serves lookups by user.
Index(
    "uq_programs_user_id_lower_name",
    Program.user_id,
    func.lower(Program.name),
    unique=True,
)


class ProgramDay(Base):
    """One training day of a program, e.g. day 1, "Push"."""

    __tablename__ = "program_days"
    __table_args__ = (
        # Its leading program_id column also serves lookups by program
        UniqueConstraint(
            "program_id", "position", name="uq_program_days_program_id_position"
        ),
        CheckConstraint("position BETWEEN 1 AND 7", name="ck_program_days_position"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    program_id: Mapped[int] = mapped_column(
        ForeignKey("programs.id", ondelete="CASCADE")
    )
    # The day's place in the week, 1 to 7
    position: Mapped[int]
    name: Mapped[str] = mapped_column(String(100))

    program: Mapped[Program] = relationship(back_populates="days")
    # In the order they were added, as in a workout
    exercises: Mapped[list[ProgramExercise]] = relationship(
        back_populates="day",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ProgramExercise.id",
    )


class ProgramExercise(Base):
    """One planned exercise of a program day: sets of reps at a weight."""

    __tablename__ = "program_exercises"
    __table_args__ = (
        CheckConstraint("sets > 0", name="ck_program_exercises_positive_sets"),
        CheckConstraint("reps > 0", name="ck_program_exercises_positive_reps"),
        CheckConstraint(
            "weight_kg >= 0", name="ck_program_exercises_non_negative_weight"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    program_day_id: Mapped[int] = mapped_column(
        ForeignKey("program_days.id", ondelete="CASCADE"), index=True
    )
    # Deferred, as WorkoutExercise.exercise_id is, and for the same reason,
    # one level further down: deleting a user reaches these rows only through
    # programs and program_days. NO ACTION, not RESTRICT: PostgreSQL never
    # defers RESTRICT. Deleting an exercise still in a plan fails at commit,
    # in this version and in the previous one alike: a 409, nothing deleted.
    exercise_id: Mapped[int] = mapped_column(
        ForeignKey("exercises.id", deferrable=True, initially="DEFERRED"),
        index=True,
    )
    sets: Mapped[int]
    reps: Mapped[int]
    # 0 for bodyweight exercises
    weight_kg: Mapped[float]

    day: Mapped[ProgramDay] = relationship(back_populates="exercises")
    # One-way on purpose, as WorkoutExercise.exercise
    exercise: Mapped[Exercise] = relationship()
