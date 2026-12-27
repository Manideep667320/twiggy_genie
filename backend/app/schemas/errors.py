"""Unified error taxonomy and domain exception types."""

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class ErrorCode(StrEnum):
    """Canonical error codes shared across REST and MCP."""

    UNAUTHORIZED = "UNAUTHORIZED"
    FORBIDDEN = "FORBIDDEN"
    RESOURCE_NOT_FOUND = "RESOURCE_NOT_FOUND"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    SAFETY_DIET_VIOLATION = "SAFETY_DIET_VIOLATION"
    SAFETY_ALLERGEN_CONFLICT = "SAFETY_ALLERGEN_CONFLICT"
    SAFETY_UNKNOWN_ALLERGEN = "SAFETY_UNKNOWN_ALLERGEN"
    SAFETY_BUDGET_EXCEEDED = "SAFETY_BUDGET_EXCEEDED"
    HIGH_VALUE_CONFIRMATION_REQUIRED = "HIGH_VALUE_CONFIRMATION_REQUIRED"
    RESTAURANT_CLOSED = "RESTAURANT_CLOSED"
    DISH_UNAVAILABLE = "DISH_UNAVAILABLE"
    CART_EMPTY = "CART_EMPTY"
    CART_RESTAURANT_CONFLICT = "CART_RESTAURANT_CONFLICT"
    CONFIRMATION_EXPIRED = "CONFIRMATION_EXPIRED"
    CONFIRMATION_ALREADY_USED = "CONFIRMATION_ALREADY_USED"
    CART_MODIFIED_AFTER_PREVIEW = "CART_MODIFIED_AFTER_PREVIEW"
    INVALID_ORDER_STATE_FOR_CANCEL = "INVALID_ORDER_STATE_FOR_CANCEL"
    INTERNAL_ERROR = "INTERNAL_ERROR"


ERROR_HTTP_STATUS: dict[ErrorCode, int] = {
    ErrorCode.UNAUTHORIZED: 401,
    ErrorCode.FORBIDDEN: 403,
    ErrorCode.RESOURCE_NOT_FOUND: 404,
    ErrorCode.VALIDATION_ERROR: 422,
    ErrorCode.SAFETY_DIET_VIOLATION: 400,
    ErrorCode.SAFETY_ALLERGEN_CONFLICT: 400,
    ErrorCode.SAFETY_UNKNOWN_ALLERGEN: 400,
    ErrorCode.SAFETY_BUDGET_EXCEEDED: 400,
    ErrorCode.HIGH_VALUE_CONFIRMATION_REQUIRED: 400,
    ErrorCode.RESTAURANT_CLOSED: 400,
    ErrorCode.DISH_UNAVAILABLE: 400,
    ErrorCode.CART_EMPTY: 400,
    ErrorCode.CART_RESTAURANT_CONFLICT: 409,
    ErrorCode.CONFIRMATION_EXPIRED: 409,
    ErrorCode.CONFIRMATION_ALREADY_USED: 409,
    ErrorCode.CART_MODIFIED_AFTER_PREVIEW: 409,
    ErrorCode.INVALID_ORDER_STATE_FOR_CANCEL: 409,
    ErrorCode.INTERNAL_ERROR: 500,
}


class ErrorResponse(BaseModel):
    """Structured API error response."""

    error_code: ErrorCode
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class AppError(Exception):
    """Application exception carrying a canonical ErrorCode and HTTP status."""

    def __init__(
        self,
        error_code: ErrorCode,
        message: str,
        details: dict[str, Any] | None = None,
        status_code: int | None = None,
    ) -> None:
        super().__init__(message)
        self.error_code = error_code
        self.message = message
        self.details = details or {}
        self.status_code = status_code or ERROR_HTTP_STATUS.get(error_code, 400)
