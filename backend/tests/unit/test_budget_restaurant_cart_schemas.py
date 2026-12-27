"""Unit tests for budget/restaurant validators, cart schemas, and cart hash."""

from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.safety.budget_validator import (
    calculate_totals,
    check_budget,
    is_high_value_order,
    resolve_effective_budget,
)
from app.safety.restaurant_validator import check_dish_available, check_restaurant_open
from app.schemas.cart_order import CartMutateRequest
from app.schemas.errors import AppError, ErrorCode
from app.services.order_service import compute_cart_hash


def test_budget_totals_and_effective_cap() -> None:
    totals = calculate_totals([(Decimal("149.50"), 2), (Decimal("99.00"), 1)])
    assert totals.subtotal == Decimal("398.00")
    assert totals.total_amount == Decimal("398.00")

    assert resolve_effective_budget(Decimal(500), Decimal(300)) == Decimal("300.00")
    assert resolve_effective_budget(Decimal(300), Decimal(500)) == Decimal("300.00")

    with pytest.raises(AppError) as exc_info:
        check_budget(
            total_amount=Decimal("350.00"),
            user_default_budget=Decimal("300.00"),
        )
    assert exc_info.value.error_code == ErrorCode.SAFETY_BUDGET_EXCEEDED

    assert is_high_value_order(Decimal("2000.00")) is False
    assert is_high_value_order(Decimal("2000.01")) is True


def test_restaurant_and_dish_availability_validators() -> None:
    with pytest.raises(AppError) as rest_exc:
        check_restaurant_open(is_open=False, restaurant_id="R001")
    assert rest_exc.value.error_code == ErrorCode.RESTAURANT_CLOSED

    with pytest.raises(AppError) as dish_exc:
        check_dish_available(is_available=False, dish_id="D0001")
    assert dish_exc.value.error_code == ErrorCode.DISH_UNAVAILABLE


def test_cart_mutate_request_validation_and_hash_determinism() -> None:
    with pytest.raises(ValidationError):
        CartMutateRequest(dish_id="D0001", quantity=0, mode="add")
    with pytest.raises(ValidationError):
        CartMutateRequest(dish_id="D0001", quantity=21, mode="set")

    remove_req = CartMutateRequest(dish_id="D0001", quantity=0, mode="remove")
    assert remove_req.mode == "remove"

    h1 = compute_cart_hash(
        "R001",
        [("D0001", 2, Decimal("100.00")), ("D0002", 1, Decimal("50.00"))],
        Decimal("250.00"),
    )
    h2 = compute_cart_hash(
        "R001",
        [("D0002", 1, Decimal("50.00")), ("D0001", 2, Decimal("100.00"))],
        Decimal("250.00"),
    )
    h3 = compute_cart_hash(
        "R001",
        [("D0001", 3, Decimal("100.00")), ("D0002", 1, Decimal("50.00"))],
        Decimal("350.00"),
    )
    assert h1 == h2
    assert h1 != h3
