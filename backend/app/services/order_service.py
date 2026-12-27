"""Order preview, atomic confirmation placement, tracking, and cancellation service."""

import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.city_defaults import get_city_default
from app.config import settings
from app.db import transactional
from app.models.cart import Cart, CartItem
from app.models.catalog import Dish, Restaurant
from app.models.enums import CANCELLABLE_ORDER_STATES, CartStatus, OrderStatus
from app.models.order import Confirmation, Order, OrderEvent, OrderItem
from app.models.user import User
from app.safety.allergen_validator import check_dish_allergens
from app.safety.budget_validator import (
    TotalsBreakdown,
    calculate_totals,
    check_budget,
    is_high_value_order,
    quantize_money,
)
from app.safety.diet_validator import check_dish_diet
from app.safety.restaurant_validator import check_dish_available, check_restaurant_open
from app.schemas.cart_order import (
    CancelOrderResponse,
    CartItemView,
    OrderDetailResponse,
    OrderEventView,
    OrderItemView,
    PlaceOrderRequest,
    PlaceOrderResponse,
    PreviewOrderResponse,
)
from app.schemas.errors import AppError, ErrorCode
from app.services.eta import calculate_eta_minutes

ALLERGEN_DISCLAIMER = (
    "Checked against declared dish allergens in dataset metadata; "
    "kitchen cross-contamination is not independently verified."
)


def compute_cart_hash(
    restaurant_id: str,
    items: list[tuple[str, int, Decimal]],
    total_amount: Decimal,
) -> str:
    """Compute a deterministic SHA-256 fingerprint of cart contents and total."""
    canonical = {
        "restaurant_id": restaurant_id,
        "items": [
            [dish_id, qty, str(quantize_money(price))]
            for dish_id, qty, price in sorted(items, key=lambda row: row[0])
        ],
        "total_amount": str(quantize_money(total_amount)),
    }
    encoded = json.dumps(canonical, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _reference_coords(user: User, rest: Restaurant) -> tuple[Decimal | None, Decimal | None]:
    if rest.city == user.city:
        return user.latitude, user.longitude
    city_default = get_city_default(rest.city)
    return city_default.latitude, city_default.longitude


async def _load_and_validate_cart_snapshot(
    session: AsyncSession,
    user: User,
    cart: Cart | None,
    *,
    request_budget: Decimal | None = None,
) -> tuple[Restaurant, list[tuple[CartItem, Dish]], list[CartItemView], TotalsBreakdown, int, str]:
    if cart is None or cart.status != CartStatus.ACTIVE.value or cart.restaurant_id is None:
        raise AppError(ErrorCode.CART_EMPTY, "Your cart is empty.")

    rows = list(
        (
            await session.execute(
                select(CartItem, Dish)
                .join(Dish, Dish.id == CartItem.dish_id)
                .where(CartItem.cart_id == cart.id)
                .order_by(CartItem.dish_id.asc())
            )
        ).all()
    )
    if not rows:
        raise AppError(ErrorCode.CART_EMPTY, "Your cart is empty.")

    restaurant = await session.scalar(
        select(Restaurant).where(Restaurant.id == cart.restaurant_id)
    )
    if restaurant is None:
        raise AppError(ErrorCode.RESOURCE_NOT_FOUND, "Cart restaurant no longer exists.")

    check_restaurant_open(is_open=restaurant.is_open, restaurant_id=restaurant.id)

    item_views: list[CartItemView] = []
    totals_input: list[tuple[Decimal, int]] = []
    hash_input: list[tuple[str, int, Decimal]] = []
    max_prep = 0

    for cart_item, dish in rows:
        check_dish_available(is_available=dish.is_available, dish_id=dish.id)
        diet_ok, diet_code, diet_reason = check_dish_diet(
            user_diet=user.diet,
            dish_veg_type=dish.veg_type,
            dish_jain_friendly=dish.jain_friendly,
            dish_id=dish.id,
        )
        if not diet_ok and diet_code is not None:
            raise AppError(
                diet_code,
                diet_reason or "Dish violates dietary constraint.",
                details={"dish_id": dish.id},
            )

        allergen_ok, allergen_code, allergen_reason, conflicts = check_dish_allergens(
            user_allergens=user.allergens,
            dish_allergens=dish.allergens,
            dish_id=dish.id,
        )
        if not allergen_ok and allergen_code is not None:
            raise AppError(
                allergen_code,
                allergen_reason or "Dish violates allergen constraint.",
                details={"dish_id": dish.id, "conflicting_allergens": conflicts},
            )

        unit_price = quantize_money(dish.price)
        line_total = quantize_money(unit_price * cart_item.quantity)
        totals_input.append((unit_price, cart_item.quantity))
        hash_input.append((dish.id, cart_item.quantity, unit_price))
        max_prep = max(max_prep, dish.prep_minutes)
        item_views.append(
            CartItemView(
                dish_id=dish.id,
                dish_name=dish.name,
                quantity=cart_item.quantity,
                unit_price=unit_price,
                line_total=line_total,
                veg_type=dish.veg_type,
                jain_friendly=dish.jain_friendly,
                allergens=dish.allergens,
                spice_level=dish.spice_level,
            )
        )

    totals = calculate_totals(totals_input)
    check_budget(
        total_amount=totals.total_amount,
        user_default_budget=user.default_budget,
        request_budget=request_budget,
    )
    ref_lat, ref_lng = _reference_coords(user, restaurant)
    eta = calculate_eta_minutes(max_prep, restaurant.lat, restaurant.lng, ref_lat, ref_lng)
    cart_hash = compute_cart_hash(restaurant.id, hash_input, totals.total_amount)
    return restaurant, rows, item_views, totals, eta, cart_hash


async def preview_order(
    session: AsyncSession,
    user: User,
    *,
    request_budget: Decimal | None = None,
) -> PreviewOrderResponse:
    """Validate active cart and generate a cart-bound, single-use confirmation ID."""
    async with transactional(session):
        cart = await session.scalar(
            select(Cart)
            .where(Cart.user_id == user.id, Cart.status == CartStatus.ACTIVE.value)
            .with_for_update()
        )
        _rest, _rows, item_views, totals, eta, cart_hash = await _load_and_validate_cart_snapshot(
            session, user, cart, request_budget=request_budget
        )
        assert cart is not None

        now = datetime.now(UTC)
        expires_at = now + timedelta(seconds=settings.confirmation_ttl_seconds)
        requires_high_value = is_high_value_order(totals.total_amount)

        confirmation = Confirmation(
            user_id=user.id,
            cart_id=cart.id,
            cart_version=cart.version,
            cart_hash=cart_hash,
            total_amount=totals.total_amount,
            requires_high_value_confirmation=requires_high_value,
            expires_at=expires_at,
        )
        session.add(confirmation)
        await session.flush()

        return PreviewOrderResponse(
            confirmation_id=confirmation.id,
            cart_version=cart.version,
            expires_at=expires_at,
            requires_high_value_confirmation=requires_high_value,
            delivery_address=user.address,
            estimated_eta_minutes=eta,
            subtotal=totals.subtotal,
            delivery_fee=totals.delivery_fee,
            tax_amount=totals.tax_amount,
            total_amount=totals.total_amount,
            items=item_views,
            allergen_disclaimer=ALLERGEN_DISCLAIMER,
        )


async def place_order(
    session: AsyncSession,
    user: User,
    payload: PlaceOrderRequest,
) -> PlaceOrderResponse:
    """Atomically verify, consume confirmation_id, and create an immutable Order."""
    async with transactional(session):
        conf = await session.scalar(
            select(Confirmation).where(
                Confirmation.id == payload.confirmation_id,
                Confirmation.user_id == user.id,
            )
        )
        if conf is None:
            raise AppError(
                ErrorCode.RESOURCE_NOT_FOUND,
                "Confirmation ID not found.",
                details={"confirmation_id": str(payload.confirmation_id)},
            )

        # Lock the referenced cart row first to serialize concurrent placement attempts.
        cart = await session.scalar(
            select(Cart)
            .where(Cart.id == conf.cart_id, Cart.user_id == user.id)
            .with_for_update()
        )
        # Re-read confirmation inside the lock in case a concurrent caller just consumed it.
        await session.refresh(conf)

        now = datetime.now(UTC)
        if conf.consumed_at is not None:
            raise AppError(
                ErrorCode.CONFIRMATION_ALREADY_USED,
                "This confirmation ID has already been used to place an order.",
                details={"confirmation_id": str(conf.id)},
            )
        if conf.expires_at <= now:
            raise AppError(
                ErrorCode.CONFIRMATION_EXPIRED,
                "This confirmation ID has expired. Please preview your order again.",
                details={"confirmation_id": str(conf.id)},
            )
        if cart is None or cart.status != CartStatus.ACTIVE.value:
            raise AppError(
                ErrorCode.CART_MODIFIED_AFTER_PREVIEW,
                "The cart associated with this preview is no longer active.",
            )
        if cart.version != conf.cart_version:
            raise AppError(
                ErrorCode.CART_MODIFIED_AFTER_PREVIEW,
                "Cart was modified after preview. Please run preview_order again.",
                details={
                    "previewed_version": conf.cart_version,
                    "current_version": cart.version,
                },
            )

        restaurant, rows, _item_views, totals, eta, cart_hash = (
            await _load_and_validate_cart_snapshot(session, user, cart)
        )
        if cart_hash != conf.cart_hash:
            raise AppError(
                ErrorCode.CART_MODIFIED_AFTER_PREVIEW,
                "Cart contents or prices changed after preview. Please preview again.",
            )

        if is_high_value_order(totals.total_amount) and not payload.high_value_confirmed:
            raise AppError(
                ErrorCode.HIGH_VALUE_CONFIRMATION_REQUIRED,
                (
                    f"Order total ₹{totals.total_amount} exceeds ₹{settings.high_value_order_threshold_inr}. "
                    "Explicit high-value confirmation is required before placing this order."
                ),
                details={
                    "confirmation_id": str(conf.id),
                    "total_amount": str(totals.total_amount),
                    "threshold": str(settings.high_value_order_threshold_inr),
                },
            )

        # Atomic conditional consumption gate guaranteeing strictly one winner under race conditions.
        consumed_id = await session.scalar(
            update(Confirmation)
            .where(
                Confirmation.id == conf.id,
                Confirmation.user_id == user.id,
                Confirmation.consumed_at.is_(None),
                Confirmation.expires_at > now,
                Confirmation.cart_version == cart.version,
                Confirmation.cart_hash == cart_hash,
            )
            .values(consumed_at=now)
            .returning(Confirmation.id)
        )
        if consumed_id is None:
            raise AppError(
                ErrorCode.CONFIRMATION_ALREADY_USED,
                "Confirmation could not be consumed because it was already used or invalidated.",
            )

        next_transition_at = now + timedelta(seconds=settings.order_step_delay_seconds)
        order = Order(
            user_id=user.id,
            restaurant_id=restaurant.id,
            confirmation_id=conf.id,
            status=OrderStatus.PLACED.value,
            subtotal=totals.subtotal,
            delivery_fee=totals.delivery_fee,
            tax_amount=totals.tax_amount,
            total_amount=totals.total_amount,
            estimated_eta_minutes=eta,
            delivery_address_snapshot=user.address,
            next_transition_at=next_transition_at,
            placed_at=now,
            updated_at=now,
        )
        session.add(order)
        await session.flush()

        for cart_item, dish in rows:
            unit_price = quantize_money(dish.price)
            session.add(
                OrderItem(
                    order_id=order.id,
                    dish_id=dish.id,
                    dish_name_snapshot=dish.name,
                    quantity=cart_item.quantity,
                    unit_price_snapshot=unit_price,
                    line_total_snapshot=quantize_money(unit_price * cart_item.quantity),
                )
            )

        session.add(
            OrderEvent(
                order_id=order.id,
                previous_state=None,
                new_state=OrderStatus.PLACED.value,
                reason="Order placed via validated confirmation.",
                created_at=now,
            )
        )

        cart.status = CartStatus.CONVERTED.value
        cart.version += 1
        cart.updated_at = now
        await session.flush()

        return PlaceOrderResponse(
            order_id=order.id,
            status=OrderStatus.PLACED,
            total_amount=order.total_amount,
            estimated_eta_minutes=order.estimated_eta_minutes,
            delivery_address=order.delivery_address_snapshot,
            placed_at=order.placed_at,
        )


def _to_order_detail(
    order: Order,
    restaurant_name: str,
    items: list[OrderItem],
    events: list[OrderEvent],
) -> OrderDetailResponse:
    status_enum = OrderStatus(order.status)
    return OrderDetailResponse(
        order_id=order.id,
        status=status_enum,
        restaurant_id=order.restaurant_id,
        restaurant_name=restaurant_name,
        subtotal=order.subtotal,
        delivery_fee=order.delivery_fee,
        tax_amount=order.tax_amount,
        total_amount=order.total_amount,
        estimated_eta_minutes=order.estimated_eta_minutes,
        delivery_address=order.delivery_address_snapshot,
        can_cancel=status_enum in CANCELLABLE_ORDER_STATES,
        placed_at=order.placed_at,
        items=[
            OrderItemView(
                dish_id=i.dish_id,
                dish_name=i.dish_name_snapshot,
                quantity=i.quantity,
                unit_price=i.unit_price_snapshot,
                line_total=i.line_total_snapshot,
            )
            for i in items
        ],
        events=[
            OrderEventView(
                previous_state=e.previous_state,
                new_state=e.new_state,
                reason=e.reason,
                created_at=e.created_at,
            )
            for e in events
        ],
    )


async def list_orders(session: AsyncSession, user: User) -> list[OrderDetailResponse]:
    """List orders owned strictly by the authenticated user without N+1 queries."""
    rows = list(
        (
            await session.execute(
                select(Order, Restaurant.name)
                .join(Restaurant, Restaurant.id == Order.restaurant_id)
                .options(selectinload(Order.items), selectinload(Order.events))
                .where(Order.user_id == user.id)
                .order_by(Order.placed_at.desc())
            )
        ).all()
    )
    results: list[OrderDetailResponse] = []
    for order, restaurant_name in rows:
        items = sorted(order.items, key=lambda i: i.dish_id)
        events = sorted(order.events, key=lambda e: e.created_at)
        results.append(_to_order_detail(order, restaurant_name, items, events))
    return results


async def track_order(
    session: AsyncSession,
    user: User,
    order_id: uuid.UUID,
) -> OrderDetailResponse:
    """Return authoritative order status and event timeline for current user."""
    row = (
        await session.execute(
            select(Order, Restaurant.name)
            .join(Restaurant, Restaurant.id == Order.restaurant_id)
            .where(Order.id == order_id, Order.user_id == user.id)
        )
    ).first()
    if row is None:
        raise AppError(
            ErrorCode.RESOURCE_NOT_FOUND,
            f"Order '{order_id}' not found.",
            details={"order_id": str(order_id)},
        )
    order, restaurant_name = row

    items = list(
        (
            await session.scalars(
                select(OrderItem)
                .where(OrderItem.order_id == order.id)
                .order_by(OrderItem.dish_id.asc())
            )
        ).all()
    )
    events = list(
        (
            await session.scalars(
                select(OrderEvent)
                .where(OrderEvent.order_id == order.id)
                .order_by(OrderEvent.created_at.asc())
            )
        ).all()
    )
    return _to_order_detail(order, restaurant_name, items, events)


async def cancel_order(
    session: AsyncSession,
    user: User,
    order_id: uuid.UUID,
    *,
    reason: str | None = None,
) -> CancelOrderResponse:
    """Atomically cancel an order only if its current status permits cancellation."""
    async with transactional(session):
        order = await session.scalar(
            select(Order)
            .where(Order.id == order_id, Order.user_id == user.id)
            .with_for_update()
        )
        if order is None:
            raise AppError(
                ErrorCode.RESOURCE_NOT_FOUND,
                f"Order '{order_id}' not found.",
                details={"order_id": str(order_id)},
            )

        current_status = OrderStatus(order.status)
        if current_status not in CANCELLABLE_ORDER_STATES:
            raise AppError(
                ErrorCode.INVALID_ORDER_STATE_FOR_CANCEL,
                f"Order in state '{current_status.value}' cannot be cancelled.",
                details={"order_id": str(order.id), "status": current_status.value},
            )

        now = datetime.now(UTC)
        allowed_values = [s.value for s in CANCELLABLE_ORDER_STATES]
        updated_id = await session.scalar(
            update(Order)
            .where(
                Order.id == order.id,
                Order.user_id == user.id,
                Order.status.in_(allowed_values),
            )
            .values(
                status=OrderStatus.CANCELLED.value,
                next_transition_at=None,
                updated_at=now,
            )
            .returning(Order.id)
        )
        if updated_id is None:
            raise AppError(
                ErrorCode.INVALID_ORDER_STATE_FOR_CANCEL,
                "Order state changed before cancellation could complete.",
            )

        session.add(
            OrderEvent(
                order_id=order.id,
                previous_state=current_status.value,
                new_state=OrderStatus.CANCELLED.value,
                reason=reason or "Cancelled by customer.",
                created_at=now,
            )
        )
        await session.flush()

        return CancelOrderResponse(
            order_id=order.id,
            previous_status=current_status,
            status=OrderStatus.CANCELLED,
            cancelled_at=now,
        )
