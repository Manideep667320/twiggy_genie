"""Deterministic restaurant and dish availability validators."""

from app.schemas.errors import AppError, ErrorCode


def check_restaurant_open(*, is_open: bool, restaurant_id: str) -> None:
    """Reject mutations against closed restaurants."""
    if not is_open:
        raise AppError(
            ErrorCode.RESTAURANT_CLOSED,
            f"Restaurant '{restaurant_id}' is currently closed and cannot accept orders.",
            details={"restaurant_id": restaurant_id},
        )


def check_dish_available(*, is_available: bool, dish_id: str) -> None:
    """Reject unavailable dishes."""
    if not is_available:
        raise AppError(
            ErrorCode.DISH_UNAVAILABLE,
            f"Dish '{dish_id}' is currently unavailable.",
            details={"dish_id": dish_id},
        )
