"""A machine-readable code on every error response.

Every error body is {"detail": ..., "code": ...}. `detail` is unchanged: the
English message, or for a 422 FastAPI's list of problems. `code` is a stable
snake_case name that clients translate and branch on, instead of matching
English text. Codes are part of the API: add new ones, never rename or
reuse one.
"""

from enum import StrEnum
from http import HTTPStatus
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.utils import is_body_allowed_for_status_code
from starlette.exceptions import HTTPException as StarletteHTTPException


class ErrorCode(StrEnum):
    # Raised by our own code (see ERRORS)
    NOT_AUTHENTICATED = "not_authenticated"
    INVALID_TOKEN = "invalid_token"
    INVALID_CREDENTIALS = "invalid_credentials"
    WRONG_PASSWORD = "wrong_password"
    INVALID_RESET_TOKEN = "invalid_reset_token"
    INVALID_VERIFICATION_TOKEN = "invalid_verification_token"
    VERIFICATION_LIMIT = "verification_limit"
    EMAIL_TAKEN = "email_taken"
    INVITATION_REQUIRED = "invitation_required"
    INVALID_INVITATION = "invalid_invitation"
    INVITATION_LIMIT = "invitation_limit"
    INVITATION_NOT_ALLOWED = "invitation_not_allowed"
    INVITATION_NOT_FOUND = "invitation_not_found"
    FOOD_NOT_FOUND = "food_not_found"
    FOOD_NAME_TAKEN = "food_name_taken"
    FOOD_IN_USE = "food_in_use"
    PORTION_NOT_FOUND = "portion_not_found"
    PORTION_NAME_TAKEN = "portion_name_taken"
    TOO_MANY_PORTIONS = "too_many_portions"
    FOOD_IN_SAVED_MEAL = "food_in_saved_meal"
    CATALOG_FOOD_NOT_FOUND = "catalog_food_not_found"
    ENTRY_NOT_FOUND = "entry_not_found"
    MEAL_FULL = "meal_full"
    MEAL_EMPTY = "meal_empty"
    SAVED_MEAL_NOT_FOUND = "saved_meal_not_found"
    SAVED_MEAL_NAME_TAKEN = "saved_meal_name_taken"
    TOO_MANY_SAVED_MEALS = "too_many_saved_meals"
    EXERCISE_NOT_FOUND = "exercise_not_found"
    EXERCISE_NAME_TAKEN = "exercise_name_taken"
    EXERCISE_IN_USE = "exercise_in_use"
    CATALOG_EXERCISE_NOT_FOUND = "catalog_exercise_not_found"
    WORKOUT_NOT_FOUND = "workout_not_found"
    PROGRAM_NOT_FOUND = "program_not_found"
    PROGRAM_DAY_NOT_FOUND = "program_day_not_found"
    PROGRAM_CONFLICT = "program_conflict"
    WEIGHT_NOT_FOUND = "weight_not_found"
    DATE_OUT_OF_RANGE = "date_out_of_range"
    CONSENT_REQUIRED = "consent_required"
    CONSENT_VERSION_OUTDATED = "consent_version_outdated"
    INVALID_IDEMPOTENCY_KEY = "invalid_idempotency_key"
    IDEMPOTENCY_KEY_REUSED = "idempotency_key_reused"
    INVALID_BARCODE = "invalid_barcode"
    PRODUCT_NOT_FOUND = "product_not_found"
    BARCODE_RATE_LIMITED = "barcode_rate_limited"
    BARCODE_UNAVAILABLE = "barcode_unavailable"
    VALIDATION_ERROR = "validation_error"
    DATABASE_UNAVAILABLE = "database_unavailable"
    SERVER_BUSY = "server_busy"
    # Errors FastAPI or Starlette raise themselves (an unknown path, a wrong
    # method) carry no code: they get one from their status (see FALLBACK)
    BAD_REQUEST = "bad_request"
    FORBIDDEN = "forbidden"
    NOT_FOUND = "not_found"
    METHOD_NOT_ALLOWED = "method_not_allowed"
    CONFLICT = "conflict"
    HTTP_ERROR = "http_error"


# The status and English message of each code our own code raises
ERRORS: dict[ErrorCode, tuple[HTTPStatus, str]] = {
    ErrorCode.NOT_AUTHENTICATED: (HTTPStatus.UNAUTHORIZED, "Not authenticated"),
    ErrorCode.INVALID_TOKEN: (HTTPStatus.UNAUTHORIZED, "Invalid or expired token"),
    ErrorCode.INVALID_CREDENTIALS: (
        HTTPStatus.UNAUTHORIZED,
        "Invalid email or password",
    ),
    # 403, not 401: the token is valid, and clients sign out on a 401
    ErrorCode.WRONG_PASSWORD: (HTTPStatus.FORBIDDEN, "Current password is wrong"),
    # Expired, used up (the password changed since), or not a reset token
    ErrorCode.INVALID_RESET_TOKEN: (
        HTTPStatus.BAD_REQUEST,
        "This reset link is invalid or has expired",
    ),
    # Unknown, expired, used, or replaced by a newer link
    ErrorCode.INVALID_VERIFICATION_TOKEN: (
        HTTPStatus.BAD_REQUEST,
        "This confirmation link is invalid or has expired",
    ),
    ErrorCode.VERIFICATION_LIMIT: (
        HTTPStatus.TOO_MANY_REQUESTS,
        "Too many confirmation links, try again in an hour",
    ),
    ErrorCode.EMAIL_TAKEN: (HTTPStatus.CONFLICT, "Email already registered"),
    ErrorCode.INVITATION_REQUIRED: (
        HTTPStatus.FORBIDDEN,
        "Signing up needs an invitation",
    ),
    # Unknown, expired, withdrawn or used: which one is not said
    ErrorCode.INVALID_INVITATION: (
        HTTPStatus.BAD_REQUEST,
        "This invitation is invalid or has expired",
    ),
    ErrorCode.INVITATION_LIMIT: (HTTPStatus.CONFLICT, "Too many open invitations"),
    ErrorCode.INVITATION_NOT_ALLOWED: (
        HTTPStatus.FORBIDDEN,
        "This account cannot invite",
    ),
    ErrorCode.INVITATION_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Invitation not found"),
    ErrorCode.FOOD_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Food not found"),
    ErrorCode.FOOD_NAME_TAKEN: (
        HTTPStatus.CONFLICT,
        "A food with this name already exists",
    ),
    ErrorCode.FOOD_IN_USE: (HTTPStatus.CONFLICT, "Food is used by meal entries"),
    ErrorCode.PORTION_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Portion not found"),
    ErrorCode.PORTION_NAME_TAKEN: (
        HTTPStatus.CONFLICT,
        "This food already has a portion with this name",
    ),
    # app.portions passes the message with the limit in it
    ErrorCode.TOO_MANY_PORTIONS: (
        HTTPStatus.CONFLICT,
        "This food has too many portions",
    ),
    ErrorCode.FOOD_IN_SAVED_MEAL: (HTTPStatus.CONFLICT, "Food is used by saved meals"),
    ErrorCode.CATALOG_FOOD_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Catalog food not found"),
    ErrorCode.ENTRY_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Entry not found"),
    # app.entries passes the message with the limit in it
    ErrorCode.MEAL_FULL: (HTTPStatus.CONFLICT, "The meal is full"),
    ErrorCode.MEAL_EMPTY: (HTTPStatus.CONFLICT, "The meal has no entries to save"),
    ErrorCode.SAVED_MEAL_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Saved meal not found"),
    ErrorCode.SAVED_MEAL_NAME_TAKEN: (
        HTTPStatus.CONFLICT,
        "A saved meal with this name already exists",
    ),
    # app.saved_meals passes the message with the limit in it
    ErrorCode.TOO_MANY_SAVED_MEALS: (HTTPStatus.CONFLICT, "Too many saved meals"),
    ErrorCode.EXERCISE_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Exercise not found"),
    ErrorCode.EXERCISE_NAME_TAKEN: (
        HTTPStatus.CONFLICT,
        "An exercise with this name already exists",
    ),
    ErrorCode.EXERCISE_IN_USE: (
        HTTPStatus.CONFLICT,
        "Exercise is used by workouts or programs",
    ),
    ErrorCode.CATALOG_EXERCISE_NOT_FOUND: (
        HTTPStatus.NOT_FOUND,
        "Catalog exercise not found",
    ),
    ErrorCode.WORKOUT_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Workout not found"),
    ErrorCode.PROGRAM_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Program not found"),
    ErrorCode.PROGRAM_DAY_NOT_FOUND: (HTTPStatus.NOT_FOUND, "Program day not found"),
    ErrorCode.PROGRAM_CONFLICT: (
        HTTPStatus.CONFLICT,
        "A program with this name already exists, "
        "or two of its days have the same position",
    ),
    ErrorCode.WEIGHT_NOT_FOUND: (HTTPStatus.NOT_FOUND, "No weigh-in on that day"),
    # A date too far from the server's today (app/body.py says how far)
    ErrorCode.DATE_OUT_OF_RANGE: (
        HTTPStatus.UNPROCESSABLE_ENTITY,
        "The date is out of the allowed range",
    ),
    # 403, not 401: the session is fine, and clients sign out on a 401
    ErrorCode.CONSENT_REQUIRED: (
        HTTPStatus.FORBIDDEN,
        "This needs your consent to health data",
    ),
    ErrorCode.CONSENT_VERSION_OUTDATED: (
        HTTPStatus.CONFLICT,
        "The consent text has changed; show the current one",
    ),
    ErrorCode.INVALID_IDEMPOTENCY_KEY: (
        HTTPStatus.UNPROCESSABLE_ENTITY,
        "Idempotency-Key must be a UUID",
    ),
    ErrorCode.IDEMPOTENCY_KEY_REUSED: (
        HTTPStatus.CONFLICT,
        "This Idempotency-Key was used for another request",
    ),
    ErrorCode.INVALID_BARCODE: (
        HTTPStatus.UNPROCESSABLE_ENTITY,
        "Not a valid EAN-8, UPC-A, EAN-13 or GTIN-14 barcode",
    ),
    ErrorCode.PRODUCT_NOT_FOUND: (
        HTTPStatus.NOT_FOUND,
        "Open Food Facts has no product with this barcode",
    ),
    ErrorCode.BARCODE_RATE_LIMITED: (
        HTTPStatus.TOO_MANY_REQUESTS,
        "Too many barcode lookups; try again in a minute",
    ),
    ErrorCode.BARCODE_UNAVAILABLE: (
        HTTPStatus.SERVICE_UNAVAILABLE,
        "Open Food Facts cannot be reached; try again later",
    ),
    ErrorCode.DATABASE_UNAVAILABLE: (
        HTTPStatus.SERVICE_UNAVAILABLE,
        "Service temporarily unavailable, try again shortly",
    ),
    ErrorCode.SERVER_BUSY: (
        HTTPStatus.SERVICE_UNAVAILABLE,
        "Server busy, try again shortly",
    ),
}

FALLBACK: dict[int, ErrorCode] = {
    HTTPStatus.BAD_REQUEST: ErrorCode.BAD_REQUEST,
    HTTPStatus.UNAUTHORIZED: ErrorCode.NOT_AUTHENTICATED,
    HTTPStatus.FORBIDDEN: ErrorCode.FORBIDDEN,
    HTTPStatus.NOT_FOUND: ErrorCode.NOT_FOUND,
    HTTPStatus.METHOD_NOT_ALLOWED: ErrorCode.METHOD_NOT_ALLOWED,
    HTTPStatus.CONFLICT: ErrorCode.CONFLICT,
}


class ApiError(HTTPException):
    """An HTTPException with a code; its status and message come from ERRORS."""

    def __init__(
        self,
        code: ErrorCode,
        detail: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        status_code, message = ERRORS[code]
        super().__init__(status_code, detail=detail or message, headers=headers)
        self.code = code


def error_response(
    code: ErrorCode, headers: dict[str, str] | None = None
) -> JSONResponse:
    """The response for `code`, for exception handlers that build their own."""
    status_code, message = ERRORS[code]
    return JSONResponse(
        {"detail": message, "code": code}, status_code=status_code, headers=headers
    )


def code_for(exc: StarletteHTTPException) -> ErrorCode:
    """The exception's own code, or one that follows from its status."""
    if isinstance(exc, ApiError):
        return exc.code
    return FALLBACK.get(exc.status_code, ErrorCode.HTTP_ERROR)


def http_error(request: Request, exc: Exception) -> Response:
    """FastAPI's HTTPException handler, with the code added to the body."""
    assert isinstance(exc, StarletteHTTPException)
    if not is_body_allowed_for_status_code(exc.status_code):
        return Response(status_code=exc.status_code, headers=exc.headers)
    return JSONResponse(
        {"detail": exc.detail, "code": code_for(exc)},
        status_code=exc.status_code,
        headers=exc.headers,
    )


def problem_message(problem: dict[str, Any]) -> str:
    """The problem in English. An e-mail address's own message ends with a
    reason that quotes characters of the address: that part is left out."""
    reason = problem.get("ctx", {}).get("reason")
    message: str = problem["msg"]
    return message.removesuffix(f": {reason}") if reason else message


def validation_error(request: Request, exc: Exception) -> JSONResponse:
    """FastAPI's 422 handler, with the code added to the body.

    Each problem says where it is and what is wrong, never what was sent
    (`input`, `ctx`): that may be a password, or not fit in an answer.
    """
    assert isinstance(exc, RequestValidationError)
    problems = [
        {"type": each["type"], "loc": each["loc"], "msg": problem_message(each)}
        for each in exc.errors()
    ]
    return JSONResponse(
        {"detail": problems, "code": ErrorCode.VALIDATION_ERROR},
        status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
    )


def install_error_handlers(app: FastAPI) -> None:
    """Answer every HTTPException and every 422 with a code."""
    app.add_exception_handler(StarletteHTTPException, http_error)
    app.add_exception_handler(RequestValidationError, validation_error)
