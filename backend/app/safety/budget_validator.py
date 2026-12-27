"""Deterministic pricing, budget cap, and high-value confirmation validators."""

from decimal import ROUND_HALF_UP, Decimal
from typing import NamedTuple

from app.config import settings
from app.schemas.errors import AppError, ErrorCode

_CENT = Decimal("0.01")
ZERO_MONEY = Decimal("0.00")


class TotalsBreakdown(NamedTuple):
    """Exact Decimal monetary breakdown for a cart or order."""

    subtotal: Decimal
    delivery_fee: Decimal
    tax_amount: Decimal
    total_amount: Decimal


def quantize_money(amount: Decimal) -> Decimal:
    """Round a Decimal strictly to 2 decimal places using ROUND_HALF_UP."""
    return amount.quantize(_CENT, rounding=ROUND_HALF_UP)


def calculate_totals(items: list[tuple[Decimal, int]]) -> TotalsBreakdown:
    """Compute subtotal, fees, taxes, and final payable total identically for preview and place."""
    subtotal = ZERO_MONEY
    for unit_price, quantity in items:
        subtotal += quantize_money(unit_price) * quantity
    subtotal = quantize_money(subtotal)
    delivery_fee = ZERO_MONEY
    tax_amount = ZERO_MONEY
    total_amount = quantize_money(subtotal + delivery_fee + tax_amount)
    return TotalsBreakdown(
        subtotal=subtotal,
        delivery_fee=delivery_fee,
        tax_amount=tax_amount,
        total_amount=total_amount,
    )


def resolve_effective_budget(
    user_default_budget: Decimal | None,
    request_budget: Decimal | None = None,
) -> Decimal | None:
    """Compute effective budget ceiling; profile budget acts as hard upper cap."""
    if user_default_budget is not None and request_budget is not None:
        return quantize_money(min(user_default_budget, request_budget))
    if user_default_budget is not None:
        return quantize_money(user_default_budget)
    if request_budget is not None:
        return quantize_money(request_budget)
    return None


def check_budget(
    *,
    total_amount: Decimal,
    user_default_budget: Decimal | None,
    request_budget: Decimal | None = None,
) -> Decimal | None:
    """Enforce effective budget against final payable total; returns effective_budget."""
    effective = resolve_effective_budget(user_default_budget, request_budget)
    if effective is not None and total_amount > effective:
        raise AppError(
            ErrorCode.SAFETY_BUDGET_EXCEEDED,
            f"Payable total ₹{total_amount} exceeds your effective budget of ₹{effective}.",
            details={
                "total_amount": str(total_amount),
                "effective_budget": str(effective),
            },
        )
    return effective


def is_high_value_order(total_amount: Decimal) -> bool:
    """Return True when payable total exceeds high-value confirmation threshold (> ₹2,000.00)."""
    return total_amount > settings.high_value_order_threshold_inr
