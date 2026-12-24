from datetime import date, datetime, timedelta
from typing import Annotated, Literal, get_args

from fastapi import Path
from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    computed_field,
    field_serializer,
    field_validator,
    model_validator,
)

# Every text a client sends is one of these, never a bare str: PostgreSQL
# cannot store a NUL character, so it answers 422 here instead of failing
# there. Input only: a response never re-checks a stored text.
PlainText = Annotated[str, StringConstraints(pattern=r"^[^\x00]*$")]
FoodName = Annotated[
    PlainText, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
ExerciseName = Annotated[
    PlainText, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
WorkoutNote = Annotated[
    PlainText, StringConstraints(strip_whitespace=True, max_length=500)
]
ProgramName = Annotated[
    PlainText, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
# Must match MEAL_TYPES in app/models.py
MealType = Literal["breakfast", "lunch", "dinner", "snack"]
# What a catalog food is on a plate, for the drawing beside its name
FoodGroup = Literal[
    "bread",
    "dairy",
    "drink",
    "egg",
    "fish",
    "fruit",
    "grain",
    "legume",
    "meal",
    "meat",
    "nut",
    "oil",
    "poultry",
    "sauce",
    "sausage",
    "snack",
    "soup",
    "spice",
    "sweet",
    "vegetable",
]


def known_group(value: str | None) -> str | None:
    """None for a group this version does not know: after a rollback the
    table may hold one that a newer import wrote."""
    return value if value in get_args(FoodGroup) else None


ShownFoodGroup = Annotated[FoodGroup | None, BeforeValidator(known_group)]

# Ids are PostgreSQL "integer" columns. A larger number cannot be an id, and
# sending it to the database raises an error (a 500) instead of "not found".
MAX_DB_ID = 2_147_483_647
DbId = Annotated[int, Field(ge=1, le=MAX_DB_ID)]  # in request bodies
IdPath = Annotated[int, Path(ge=1, le=MAX_DB_ID)]  # in URL paths
# Same limit as signup, so login never hashes an arbitrarily large input
PASSWORD_MAX_LENGTH = 128


# Passwords are hashed, never stored, so any character may be in one: a rule
# here would lock out an account whose password already breaks it
NewPassword = Annotated[str, Field(min_length=8, max_length=PASSWORD_MAX_LENGTH)]
# Any length up to the cap: an old password may predate today's rules
CurrentPassword = Annotated[str, Field(max_length=PASSWORD_MAX_LENGTH)]


class SignupRequest(BaseModel):
    email: EmailStr
    password: NewPassword
    # The code from an invitation link (43 characters); read only while
    # INVITATIONS_ENABLED is on
    invitation: PlainText | None = Field(default=None, max_length=200)


class InvitationResponse(BaseModel):
    """An open invitation. Never its link: only a hash of the code is kept."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    expires_at: datetime


class NewInvitationResponse(InvitationResponse):
    """The only answer that holds the link."""

    link: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: CurrentPassword


class PasswordChangeIn(BaseModel):
    current_password: CurrentPassword
    new_password: NewPassword


class PasswordResetIn(BaseModel):
    email: EmailStr


class PasswordResetConfirmIn(BaseModel):
    # A JWT from the reset link: a few hundred characters
    token: PlainText = Field(min_length=1, max_length=2000)
    new_password: NewPassword


class AcceptedResponse(BaseModel):
    detail: str


class EmailVerificationConfirmIn(BaseModel):
    # 32 random bytes, base64url: 43 characters
    token: PlainText = Field(min_length=1, max_length=200)


class EmailVerificationResponse(BaseModel):
    verified: bool
    # Whether to remind the user; false for accounts older than the feature
    reminder: bool


class AccountDeleteIn(BaseModel):
    """The current password, so a stolen session alone cannot delete it."""

    password: CurrentPassword


class LogoutOthersIn(BaseModel):
    """The current password, so a stolen session alone cannot end the owner's."""

    password: CurrentPassword


class UserResponse(BaseModel):
    """Public view of a user. Never includes the password hash."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    daily_calorie_target: int | None
    # A plain string, not the Literal of the input: a response must not fail
    # on a language that another version of the app accepted
    language: str | None = None
    # Plain types, as language above; floats, never Decimal (a JSON string)
    target_mode: str = "manual"
    goal_kg_per_week: float | None = None
    created_at: datetime

    @computed_field
    @property
    def can_invite(self) -> bool:
        """Whether the app shows this account the invitations."""
        # Not at the top: the catalog import reads this module without the
        # JWT secret that the settings require
        from app.config import settings

        return settings.invitations_enabled and self.id in settings.invitation_user_ids


# The app's languages; null means "follow the browser"
AppLanguage = Literal["en", "ro"]


class AccountSettingsIn(BaseModel):
    """Required field: clients send null explicitly to follow the browser."""

    language: AppLanguage | None


class CalorieTargetIn(BaseModel):
    """Required field: clients send null explicitly to clear the target."""

    daily_calorie_target: int | None = Field(ge=500, le=10000)


# Body weight and the adaptive target (app/body.py)


class GoalIn(BaseModel):
    """Both fields required: clients send null explicitly for no goal."""

    target_mode: Literal["manual", "adaptive"]
    # Kg a week: negative to lose, positive to gain; stored to 10 g
    goal_kg_per_week: float | None = Field(ge=-1, le=0.5)


class WeightIn(BaseModel):
    weight_kg: float = Field(ge=20, le=400)


class WeightResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    measured_on: date
    weight_kg: float


class WeightPoint(WeightResponse):
    """A weigh-in with the trend line at that day, for the chart."""

    trend_kg: float
    # Far from the trend (2%): kept, but the chart may mark it
    outlier: bool


class TargetResponse(BaseModel):
    """The target for one day, and how it was reached.

    status "manual": the user's own daily_calorie_target. "collecting": the
    same, while the adaptive estimate waits for data (`reasons` says what is
    missing). "adaptive": the estimated TDEE plus the goal.
    """

    target_mode: str
    status: Literal["manual", "collecting", "adaptive"]
    target_kcal: int | None
    tdee_kcal: int | None = None
    week_start: date | None = None
    weigh_ins: int | None = None
    logged_days: int | None = None
    reasons: list[str] = []
    trend_kg_per_week: float | None = None
    goal_kg_per_week: float | None = None
    # The floor (1200, or 1000 under the TDEE) set the number, not the goal
    floor_applied: bool = False


# The weekly training goal and its streak (app/training.py)


class TrainingGoalIn(BaseModel):
    """Required field: clients send null explicitly for no goal."""

    weekly_goal: int | None = Field(ge=1, le=7)


class TrainingWeek(BaseModel):
    """The week that holds the client's today, Monday to Sunday."""

    start: date
    # What this week asks for; a raised goal starts only next Monday
    goal: int | None
    workouts: int
    met: bool
    # A pause covers a day of it, so missing the goal does not end the streak
    paused: bool


class TrainingGoalResponse(BaseModel):
    # The goal the user chose last; null for none
    weekly_goal: int | None
    # Weeks in a row that met their goal, this one included once it does
    streak_weeks: int
    # The first day of the pause that is going on; null when there is none
    paused_since: date | None
    week: TrainingWeek


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


# Pure fat is about 900 kcal per 100 g, but USDA rounds its energy factors
# per food: lard (171401) is 902. The margin admits such values and still
# rejects a typo like 1500.
MAX_CALORIES_PER_100G = 950


class SourceCredit(BaseModel):
    """The credit a source's licence asks for wherever its data shows."""

    key: str
    license: str
    attribution: str
    # The product's own page at the source
    url: str


class FoodIn(BaseModel):
    """Nutrients per 100 g. Upper bounds reject impossible values."""

    name: FoodName
    calories_per_100g: float = Field(ge=0, le=MAX_CALORIES_PER_100G)
    protein_per_100g: float = Field(ge=0, le=100)
    carbs_per_100g: float = Field(ge=0, le=100)
    fat_per_100g: float = Field(ge=0, le=100)
    # The scanned product this food is made from, as GET /barcode answered it.
    # On an update, null removes it ("this is not that product"); left out,
    # the food keeps the one it has: a client that does not know the field
    # must not lose the credit (app.foods.gtin_to_keep)
    barcode: PlainText | None = None


# Response models repeat the fields with plain types instead of inheriting
# from the input models: input bounds belong to input. A response that
# re-checked them would fail with a 500 on a row an older or newer version
# accepted, e.g. a 902 kcal food after a rollback to a version that capped
# calories at 900.


class PortionNames(BaseModel):
    """What a portion is called, for one and for several.

    Catalog portions have all four names; the client picks one by language
    and number, and adds what grammar needs, e.g. "20 de ouă".
    """

    name: str
    name_plural: str | None = None
    name_ro: str | None = None
    name_plural_ro: str | None = None


class PortionResponse(PortionNames):
    """A named amount of a food, e.g. 1 slice = 29 g."""

    model_config = ConfigDict(from_attributes=True)

    # The user's own portion, which they can change and delete by this id;
    # null for one of the catalog's
    id: int | None = None
    grams: float
    # The weight is Haki's own estimate, not USDA's. On the portion, because
    # a food copied from an estimate stops being one once it is edited, and
    # its portions do not
    estimated: bool = False


class EntryPortion(PortionNames):
    """How an entry's grams were counted, e.g. 2 x "egg"."""

    count: float


class LastLogged(BaseModel):
    """How the user last logged a food: enough to log it again in one tap."""

    grams: float
    # Null when it was logged in grams
    portion: EntryPortion | None = None
    meal_type: str
    eaten_on: date


class FoodResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    calories_per_100g: float
    protein_per_100g: float
    carbs_per_100g: float
    fat_per_100g: float
    id: int
    # The catalog food this one was copied from; null when typed in by hand
    catalog_food_id: int | None = None
    favourite: bool = False
    # The user's newest entry of this food (by id, as in recents); null
    # when they never logged it
    last_logged: LastLogged | None = None
    # The names of the catalog food this one was copied from, both of them,
    # so the client shows the one in its language. Null for a food typed in
    # by hand. If the user renamed the copy, `name` differs from both and wins.
    catalog_name: str | None = None
    catalog_name_ro: str | None = None
    # That catalog food's group; null for a food typed in by hand
    food_group: ShownFoodGroup = None
    # The values are Haki's own estimates (app.foods.is_estimated)
    estimated: bool = False
    # The Open Food Facts product this food was made from, and the credit to
    # show with it, also once edited (app.foods.credit_for); null for others
    barcode: str | None = None
    source: SourceCredit | None = None
    # The user's own first, then the catalog's, the usual one first; empty
    # for a food without any
    portions: list[PortionResponse] = []


class RecentFoodResponse(FoodResponse):
    """A food in GET /foods/recent."""

    # The meal it is usually logged at (app.foods.usual_meals); a plain
    # string, as every meal in a response
    usual_meal: str | None = None


class OwnFoodResult(BaseModel):
    """A search result from the user's own foods."""

    origin: Literal["own"] = "own"
    id: int
    name: str
    calories_per_100g: float
    protein_per_100g: float
    carbs_per_100g: float
    fat_per_100g: float
    favourite: bool
    last_logged: LastLogged | None
    catalog_food_id: int | None
    # The names of the catalog food this one was copied from, both of them,
    # so the client shows the one in its language. Null for a food typed in
    # by hand. If the user renamed the copy, `name` differs from both and wins.
    catalog_name: str | None = None
    catalog_name_ro: str | None = None
    food_group: ShownFoodGroup = None
    # As on FoodResponse
    estimated: bool = False
    source: SourceCredit | None = None
    portions: list[PortionResponse] = []


class CatalogFoodResult(BaseModel):
    """A search result from the catalog; copied with POST /foods/from-catalog."""

    origin: Literal["catalog"] = "catalog"
    # The catalog food's id, not a food of the user's
    id: int
    # In the language asked for, English where there is no Romanian name
    name: str
    calories_per_100g: float
    protein_per_100g: float
    carbs_per_100g: float
    fat_per_100g: float
    food_group: ShownFoodGroup = None
    # The source's key, as GET /catalog/sources lists it, for the credit line
    source_key: str
    # The source's values are Haki's own estimates. Here too, so the tag never
    # depends on a second request
    estimated: bool = False
    # The usual portion first; empty for a food without any
    portions: list[PortionResponse] = []


FoodSearchResult = Annotated[
    OwnFoodResult | CatalogFoodResult, Field(discriminator="origin")
]


class ExerciseIn(BaseModel):
    name: ExerciseName


class ExerciseRestIn(BaseModel):
    """The rest between sets of one exercise; null goes back to the usual one."""

    rest_seconds: int | None = Field(ge=15, le=900)


class ExerciseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    id: int
    # The catalog exercise this one was copied from; null when typed in by hand
    catalog_exercise_id: int | None = None
    # The user's own rest between its sets; null when they set none
    rest_seconds: int | None = None
    # "barbell", "dumbbell"...: the catalog's word; null when it has none
    equipment: str | None = None


# The catalog's two languages: English names always, Romanian ones mostly
CatalogLanguage = Literal["en", "ro"]


class CatalogSourceResponse(BaseModel):
    """Where catalog items come from, and how to credit them."""

    model_config = ConfigDict(from_attributes=True)

    key: str
    name: str
    url: str
    license: str
    attribution: str
    # Credit required on screen by the licence, not only a courtesy
    attribution_required: bool
    share_alike: bool
    version: str
    # Haki's own estimates: the UI says "estimated" next to their values
    estimated: bool = False


class CatalogFoodResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    name_ro: str | None
    food_group: ShownFoodGroup
    calories_per_100g: float
    protein_per_100g: float
    carbs_per_100g: float
    fat_per_100g: float
    portions: list[PortionResponse] = []
    source: CatalogSourceResponse


class CatalogExerciseResponse(BaseModel):
    """A catalog exercise. Image references are kept in the database but not
    returned: images are not served until their origin and hosting are
    decided."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    name_ro: str | None
    category: str | None
    equipment: str | None
    level: str | None
    force: str | None
    mechanic: str | None
    primary_muscles: list[str]
    secondary_muscles: list[str]
    source: CatalogSourceResponse


class CatalogFoodCopyIn(BaseModel):
    """Add a catalog food to the user's own foods, named in `language`."""

    catalog_food_id: DbId
    # Without it, the account's language, then English
    language: CatalogLanguage | None = None


class CatalogExerciseCopyIn(BaseModel):
    """Add a catalog exercise to the user's own exercises."""

    catalog_exercise_id: DbId
    # Without it, the account's language, then English
    language: CatalogLanguage | None = None


# Upper bounds on what one request may write: at most 50 x 50 sets
MAX_EXERCISES_PER_WORKOUT = 50
MAX_SETS_PER_EXERCISE = 50
EARLIEST_WORKOUT_DATE = date(2000, 1, 1)
# Shared by logged sets and planned ones
Reps = Annotated[int, Field(ge=1, le=1000)]
# 0 for bodyweight exercises
WeightKg = Annotated[float, Field(ge=0, le=1000)]


class WorkoutSetIn(BaseModel):
    reps: Reps
    weight_kg: WeightKg
    # Left out by an older client
    warmup: bool = False


class WorkoutExerciseIn(BaseModel):
    exercise_id: DbId
    sets: list[WorkoutSetIn] = Field(min_length=1, max_length=MAX_SETS_PER_EXERCISE)


def performed_on_is_plausible(value: date) -> date:
    """From 2000-01-01 to tomorrow.

    Tomorrow because the client sends its own local day, which can be a
    day ahead of the server's.
    """
    latest = date.today() + timedelta(days=1)
    if not EARLIEST_WORKOUT_DATE <= value <= latest:
        raise ValueError(f"must be between {EARLIEST_WORKOUT_DATE} and {latest}")
    return value


# The day of a workout, logged or started from a program
PerformedOn = Annotated[date, AfterValidator(performed_on_is_plausible)]


class WorkoutIn(BaseModel):
    """A whole workout: POST creates it, PUT replaces everything in it."""

    performed_on: PerformedOn
    note: WorkoutNote | None = None
    exercises: list[WorkoutExerciseIn] = Field(max_length=MAX_EXERCISES_PER_WORKOUT)

    @field_validator("note")
    @classmethod
    def blank_note_is_no_note(cls, value: str | None) -> str | None:
        return value or None


class WorkoutSetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    reps: int
    weight_kg: float
    warmup: bool = False


class LastSession(BaseModel):
    """An exercise's sets in the user's latest earlier workout with it, without
    the warm-ups."""

    workout_id: int
    performed_on: date
    # Every block of the exercise in that workout, in the order logged
    sets: list[WorkoutSetResponse]


class BestSet(BaseModel):
    """The user's best set of an exercise, and where it was first done."""

    reps: int
    weight_kg: float
    performed_on: date
    workout_id: int


class WorkoutExerciseResponse(BaseModel):
    exercise_id: int
    exercise_name: str
    sets: list[WorkoutSetResponse]


class WorkoutResponse(BaseModel):
    id: int
    performed_on: date
    note: str | None
    exercises: list[WorkoutExerciseResponse]
    # The program day it was started from, and that day's program, whose
    # plan GET /programs/{program_id} returns; both null when logged by
    # hand, or when that day was deleted or replaced
    program_day_id: int | None = None
    program_id: int | None = None


class WorkoutSummary(BaseModel):
    """One row of the workout list: counts instead of the full contents."""

    id: int
    performed_on: date
    note: str | None
    exercise_count: int
    # Without the warm-ups
    set_count: int
    # As in WorkoutResponse
    program_day_id: int | None = None
    program_id: int | None = None


# A week has 7 days; 20 exercises a day is well past any real plan
MAX_DAYS_PER_PROGRAM = 7
MAX_EXERCISES_PER_PROGRAM_DAY = 20


class ProgramExerciseIn(BaseModel):
    """One planned exercise: `sets` sets of `reps` at `weight_kg`."""

    exercise_id: DbId
    sets: int = Field(ge=1, le=MAX_SETS_PER_EXERCISE)
    reps: Reps
    weight_kg: WeightKg


class ProgramDayIn(BaseModel):
    # PUT only: the id of a day the program already has, which is then kept
    # and changed in place, so workouts started from it stay linked to it.
    # No id means a new day. POST ignores it.
    id: DbId | None = None
    position: int = Field(ge=1, le=MAX_DAYS_PER_PROGRAM)
    name: ProgramName
    exercises: list[ProgramExerciseIn] = Field(
        min_length=1, max_length=MAX_EXERCISES_PER_PROGRAM_DAY
    )


class ProgramIn(BaseModel):
    """A whole program, created in one request."""

    name: ProgramName
    # Left out of a PUT, it stays as it was (the previous client does not know it)
    weeks: int | None = Field(default=None, ge=1, le=52)
    # Two days with the same position are a 409, from the database
    days: list[ProgramDayIn] = Field(min_length=1, max_length=MAX_DAYS_PER_PROGRAM)

    @model_validator(mode="after")
    def no_day_twice(self) -> ProgramIn:
        """One day sent twice would be changed twice: refuse it instead."""
        ids = [day.id for day in self.days if day.id is not None]
        if len(ids) != len(set(ids)):
            raise ValueError("The same day id is sent twice")
        return self


class ProgramExerciseResponse(BaseModel):
    exercise_id: int
    exercise_name: str
    sets: int
    reps: int
    weight_kg: float


class ProgramDayResponse(BaseModel):
    id: int
    position: int
    name: str
    exercises: list[ProgramExerciseResponse]


class ProgramResponse(BaseModel):
    id: int
    name: str
    weeks: int | None = None
    # Workouts started from its days: they say which week it is in
    sessions_done: int = 0
    days: list[ProgramDayResponse]


class ProgramSummary(BaseModel):
    """One row of the program list: a count instead of the days."""

    id: int
    name: str
    day_count: int
    weeks: int | None = None
    created_at: datetime


class WorkoutStartIn(BaseModel):
    """Start a workout from a program day: only its date; the rest is the plan."""

    performed_on: PerformedOn


# Grams of a food in one entry, when it is logged and when it is edited
MAX_ENTRY_GRAMS = 5000
EntryGrams = Annotated[float, Field(gt=0, le=MAX_ENTRY_GRAMS)]
PORTION_NAME_MAX = 50
PortionName = Annotated[
    PlainText,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=PORTION_NAME_MAX),
]


class PortionIn(BaseModel):
    """A portion the user names on one of their foods, in their own words."""

    name: PortionName
    grams: EntryGrams


class EntryPortionIn(BaseModel):
    """How the grams were counted: the number, and the portion's names as the
    API gave them. Only shown back: the grams are sent too, and nutrition is
    computed from them alone. So an entry queued offline is never refused
    because its portion was changed or deleted meanwhile."""

    count: float = Field(gt=0, le=1000)
    name: PortionName
    name_plural: PortionName | None = None
    name_ro: PortionName | None = None
    name_plural_ro: PortionName | None = None


class MealEntryIn(BaseModel):
    food_id: DbId
    eaten_on: date
    meal_type: MealType
    grams: EntryGrams
    portion: EntryPortionIn | None = None


class MealEntryUpdateIn(BaseModel):
    """A logged food's new amount and meal. Its food and day stay as they
    are: other fields in the body are ignored. Without a portion the entry
    is in grams from now on, so "2 eggs" never stays next to other grams."""

    grams: EntryGrams
    meal_type: MealType
    portion: EntryPortionIn | None = None


QuickName = Annotated[
    PlainText, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
# Grams of one macronutrient in one quick entry
QuickMacro = Annotated[float, Field(ge=0, le=500)]


class QuickEntryIn(BaseModel):
    """Calories (and maybe macros) eaten, without a food: the amounts
    themselves, not per 100 g."""

    eaten_on: date
    meal_type: MealType
    calories: float = Field(ge=0, le=5000)
    name: QuickName = "Quick add"
    protein: QuickMacro = 0
    carbs: QuickMacro = 0
    fat: QuickMacro = 0


class MealCopyIn(BaseModel):
    """Copy every entry of one meal on one day to another meal or day."""

    from_day: date
    from_meal: MealType
    to_day: date
    to_meal: MealType

    @model_validator(mode="after")
    def different_meal(self) -> MealCopyIn:
        if (self.from_day, self.from_meal) == (self.to_day, self.to_meal):
            raise ValueError("The meal would be copied onto itself")
        return self


SavedMealName = Annotated[
    PlainText, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
# As many as one meal of the diary holds (app.entries.MAX_ENTRIES_PER_MEAL):
# any meal can be saved, and any saved meal logged into an empty one
MAX_ITEMS_PER_SAVED_MEAL = 100


class SavedMealFoodIn(BaseModel):
    food_id: DbId
    grams: EntryGrams
    # As on MealEntryIn
    portion: EntryPortionIn | None = None


class SavedMealQuickItemIn(BaseModel):
    """As a quick entry, without a day and meal. The name is required: an
    item sent back without it would silently become "Quick add"."""

    name: QuickName
    calories: float = Field(ge=0, le=5000)
    protein: QuickMacro = 0
    carbs: QuickMacro = 0
    fat: QuickMacro = 0


class SavedMealIn(BaseModel):
    """A whole saved meal: POST creates it, PUT replaces everything in it."""

    name: SavedMealName
    foods: list[SavedMealFoodIn] = Field(
        default=[], max_length=MAX_ITEMS_PER_SAVED_MEAL
    )
    quick_items: list[SavedMealQuickItemIn] = Field(
        default=[], max_length=MAX_ITEMS_PER_SAVED_MEAL
    )

    @model_validator(mode="after")
    def between_one_and_the_limit(self) -> SavedMealIn:
        count = len(self.foods) + len(self.quick_items)
        if not 1 <= count <= MAX_ITEMS_PER_SAVED_MEAL:
            raise ValueError(
                f"A saved meal holds 1 to {MAX_ITEMS_PER_SAVED_MEAL} items"
            )
        return self


class SavedMealFromMealIn(BaseModel):
    """Save what one meal of one day holds, under a name."""

    name: SavedMealName
    from_day: date
    from_meal: MealType


class SavedMealLogIn(BaseModel):
    """The day and meal to log a saved meal into."""

    eaten_on: date
    meal_type: MealType


class Nutrients(BaseModel):
    """Nutrients computed on the fly, never stored.

    Values stay exact while summing and are rounded only on output,
    so totals don't accumulate rounding errors.
    """

    calories: float = 0
    protein: float = 0
    carbs: float = 0
    fat: float = 0

    @field_serializer("calories", "protein", "carbs", "fat")
    def round_to_one_decimal(self, value: float) -> float:
        return round(value, 1)

    def __add__(self, other: Nutrients) -> Nutrients:
        return Nutrients(
            calories=self.calories + other.calories,
            protein=self.protein + other.protein,
            carbs=self.carbs + other.carbs,
            fat=self.fat + other.fat,
        )


class MealEntryResponse(Nutrients):
    """A logged food, or a quick entry (quick: true). Quick entries have
    their own ids, which may equal a food entry's: a client tells them
    apart by `quick`, and deletes one at /entries/quick/{id}."""

    id: int
    food_id: int | None
    food_name: str
    eaten_on: date
    meal_type: MealType
    grams: float | None
    # How the grams were counted, e.g. 2 x "egg"; null when typed in grams,
    # and for a quick entry
    portion: EntryPortion | None = None
    quick: bool = False
    # As on a food: the catalog's names of the entry's food, null for a food
    # typed in by hand and for a quick entry
    catalog_name: str | None = None
    catalog_name_ro: str | None = None
    # As on the entry's food; a quick entry's numbers are the user's own
    estimated: bool = False
    source: SourceCredit | None = None


class SavedMealItemResponse(Nutrients):
    """One food or quick item (quick: true) of a saved meal, with the same
    fields as the entry that logging it makes. A food's name and nutrients
    are read from the food, so they follow its edits."""

    food_id: int | None
    food_name: str
    grams: float | None
    quick: bool = False
    # As on MealEntryResponse
    portion: EntryPortion | None = None
    catalog_name: str | None = None
    catalog_name_ro: str | None = None
    estimated: bool = False
    source: SourceCredit | None = None

    @field_serializer("calories", "protein", "carbs", "fat")
    def round_to_one_decimal(self, value: float) -> float:
        """A quick item's values are what the user typed, and a client sends
        them back to change the meal: rounded, each change would lose some."""
        return value if self.quick else round(value, 1)


class SavedMealResponse(BaseModel):
    id: int
    name: str
    # Foods first, then quick items, as the diary lists them once logged
    items: list[SavedMealItemResponse]
    totals: Nutrients


class DailySummary(BaseModel):
    eaten_on: date
    totals: Nutrients
    meals: dict[MealType, Nutrients]
    daily_calorie_target: int | None
    calories_remaining: float | None
