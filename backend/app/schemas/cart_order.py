"""Cart, preview, order, and cancellation Pydantic schemas."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.models.enums import OrderStatus, VegType


class CartMutateRequest(BaseModel):
    """Input for adding, setting, or removing a dish in the active cart."""

    dish_id: str = Field(min_length=2, max_length=16)
    quantity: int = Field(default=1, ge=0, le=20)
    mode: Literal["add", "set", "remove"] = "add"
    replace_cart: bool = False

    @model_validator(mode="after")
    def validate_quantity_for_mode(self) -> "CartMutateRequest":
        if self.mode in {"add", "set"} and self.quantity < 1:
            raise ValueError("quantity must be between 1 and 20 for 'add' or 'set' mode")
        return self


class CartItemView(BaseModel):
    """Authoritative line item inside a cart or preview."""

    dish_id: str
    dish_name: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal
    veg_type: VegType
    jain_friendly: bool
    allergens: list[str] | None
    spice_level: int


class CartView(BaseModel):
    """Authoritative cart representation returned by API and MCP."""

    cart_id: uuid.UUID | None
    cart_version: int
    restaurant_id: str | None
    restaurant_name: str | None
    is_restaurant_open: bool | None
    items: list[CartItemView]
    subtotal: Decimal
    delivery_fee: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    estimated_eta_minutes: int | None
    effective_budget: Decimal | None
    within_budget: bool


class PreviewOrderRequest(BaseModel):
    """Optional request-level budget tightening on order preview."""

    request_budget: Decimal | None = Field(default=None, gt=Decimal(0))


class PreviewOrderResponse(BaseModel):
    """Server-generated confirmation and validated preview summary."""

    confirmation_id: uuid.UUID
    cart_version: int
    expires_at: datetime
    requires_high_value_confirmation: bool
    delivery_address: str
    estimated_eta_minutes: int
    subtotal: Decimal
    delivery_fee: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    items: list[CartItemView]
    allergen_disclaimer: str


class PlaceOrderRequest(BaseModel):
    """Order placement request consuming a preview confirmation ID."""

    confirmation_id: uuid.UUID
    high_value_confirmed: bool = False


class PlaceOrderResponse(BaseModel):
    """Confirmed order placement output."""

    order_id: uuid.UUID
    status: Literal[OrderStatus.PLACED]
    total_amount: Decimal
    estimated_eta_minutes: int
    delivery_address: str
    placed_at: datetime


class OrderItemView(BaseModel):
    """Immutable snapshot line item on a placed order."""

    dish_id: str
    dish_name: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal


class OrderEventView(BaseModel):
    """State transition log entry on an order."""

    previous_state: str | None
    new_state: str
    reason: str | None
    created_at: datetime


class OrderDetailResponse(BaseModel):
    """Full order tracking payload."""

    order_id: uuid.UUID
    status: OrderStatus
    restaurant_id: str
    restaurant_name: str
    subtotal: Decimal
    delivery_fee: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    estimated_eta_minutes: int
    delivery_address: str
    can_cancel: bool
    placed_at: datetime
    items: list[OrderItemView]
    events: list[OrderEventView]


class CancelOrderRequest(BaseModel):
    """Optional cancellation reason."""

    reason: str | None = Field(default=None, max_length=255)


class CancelOrderResponse(BaseModel):
    """Order cancellation response."""

    order_id: uuid.UUID
    previous_status: OrderStatus
    status: Literal[OrderStatus.CANCELLED]
    cancelled_at: datetime
