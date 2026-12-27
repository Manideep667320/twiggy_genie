"""Domain enumerations shared across models and services."""

from enum import StrEnum


class DietType(StrEnum):
    """Supported user profile dietary preferences."""

    VEG = "veg"
    JAIN = "jain"
    EGGETARIAN = "eggetarian"
    NONVEG = "nonveg"


class VegType(StrEnum):
    """Canonical dish dietary classifications in twiggy_genie_v1."""

    VEG = "veg"
    EGG = "egg"
    NONVEG = "nonveg"


class CartStatus(StrEnum):
    """Lifecycle states of a shopping cart."""

    ACTIVE = "ACTIVE"
    CONVERTED = "CONVERTED"
    ABANDONED = "ABANDONED"


class OrderStatus(StrEnum):
    """Order fulfillment and cancellation lifecycle states."""

    PLACED = "PLACED"
    ACCEPTED = "ACCEPTED"
    PREPARING = "PREPARING"
    OUT_FOR_DELIVERY = "OUT_FOR_DELIVERY"
    DELIVERED = "DELIVERED"
    CANCELLED = "CANCELLED"


CANCELLABLE_ORDER_STATES: frozenset[OrderStatus] = frozenset(
    {OrderStatus.PLACED, OrderStatus.ACCEPTED}
)
