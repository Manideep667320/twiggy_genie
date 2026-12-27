"""Authoritative shopping cart service with deterministic safety and versioning."""

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.city_defaults import get_city_default
from app.db import transactional
from app.models.cart import Cart, CartItem
from app.models.catalog import Dish, Restaurant
from app.models.enums import CartStatus
from app.models.user import User
from app.safety.allergen_validator import check_dish_allergens
from app.safety.budget_validator import (
    ZERO_MONEY,
    calculate_totals,
    check_budget,
    quantize_money,
    resolve_effective_budget,
)
from app.safety.diet_validator import check_dish_diet
from app.safety.restaurant_validator import check_dish_available, check_restaurant_open
from app.schemas.cart_order import CartItemView, CartMutateRequest, CartView
from app.schemas.errors import AppError, ErrorCode
from app.services.eta import calculate_eta_minutes


def _reference_coords(user: User, rest: Restaurant) -> tuple[Decimal | None, Decimal | None]:
    if rest.city == user.city:
        return user.latitude, user.longitude
    city_default = get_city_default(rest.city)
    return city_default.latitude, city_default.longitude


async def _build_cart_view(
    session: AsyncSession,
    user: User,
    cart: Cart | None,
) -> CartView:
    effective_budget = resolve_effective_budget(user.default_budget)
    if cart is None:
        return CartView(
            cart_id=None,
            cart_version=0,
            restaurant_id=None,
            restaurant_name=None,
            is_restaurant_open=None,
            items=[],
            subtotal=ZERO_MONEY,
            delivery_fee=ZERO_MONEY,
            tax_amount=ZERO_MONEY,
            total_amount=ZERO_MONEY,
            estimated_eta_minutes=None,
            effective_budget=effective_budget,
            within_budget=True,
        )

    rows = list(
        (
            await session.execute(
                select(CartItem, Dish)
                .join(Dish, Dish.id == CartItem.dish_id)
                .where(CartItem.cart_id == cart.id)
                .order_by(CartItem.created_at.asc(), CartItem.dish_id.asc())
            )
        ).all()
    )

    if not rows:
        return CartView(
            cart_id=cart.id,
            cart_version=cart.version,
            restaurant_id=cart.restaurant_id,
            restaurant_name=None,
            is_restaurant_open=None,
            items=[],
            subtotal=ZERO_MONEY,
            delivery_fee=ZERO_MONEY,
            tax_amount=ZERO_MONEY,
            total_amount=ZERO_MONEY,
            estimated_eta_minutes=None,
            effective_budget=effective_budget,
            within_budget=True,
        )

    rest = await session.scalar(select(Restaurant).where(Restaurant.id == cart.restaurant_id))
    item_views: list[CartItemView] = []
    totals_input: list[tuple[Decimal, int]] = []
    max_prep = 0

    for cart_item, dish in rows:
        unit_price = quantize_money(dish.price)
        line_total = quantize_money(unit_price * cart_item.quantity)
        totals_input.append((unit_price, cart_item.quantity))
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
    eta: int | None = None
    if rest is not None:
        ref_lat, ref_lng = _reference_coords(user, rest)
        eta = calculate_eta_minutes(max_prep, rest.lat, rest.lng, ref_lat, ref_lng)

    within_budget = (
        True if effective_budget is None else totals.total_amount <= effective_budget
    )
    return CartView(
        cart_id=cart.id,
        cart_version=cart.version,
        restaurant_id=cart.restaurant_id,
        restaurant_name=rest.name if rest else None,
        is_restaurant_open=rest.is_open if rest else None,
        items=item_views,
        subtotal=totals.subtotal,
        delivery_fee=totals.delivery_fee,
        tax_amount=totals.tax_amount,
        total_amount=totals.total_amount,
        estimated_eta_minutes=eta,
        effective_budget=effective_budget,
        within_budget=within_budget,
    )


async def view_cart(session: AsyncSession, user: User) -> CartView:
    """Return the authenticated user's active cart."""
    cart = await session.scalar(
        select(Cart).where(Cart.user_id == user.id, Cart.status == CartStatus.ACTIVE.value)
    )
    return await _build_cart_view(session, user, cart)


async def _get_or_create_locked_active_cart(session: AsyncSession, user: User) -> Cart:
    cart = await session.scalar(
        select(Cart)
        .where(Cart.user_id == user.id, Cart.status == CartStatus.ACTIVE.value)
        .with_for_update()
    )
    if cart is not None:
        return cart

    stmt = (
        pg_insert(Cart)
        .values(user_id=user.id, status=CartStatus.ACTIVE.value, version=1)
        .on_conflict_do_nothing(
            index_elements=[Cart.user_id],
            index_where=text("status = 'ACTIVE'"),
        )
    )
    await session.execute(stmt)
    cart = await session.scalar(
        select(Cart)
        .where(Cart.user_id == user.id, Cart.status == CartStatus.ACTIVE.value)
        .with_for_update()
    )
    if cart is None:
        raise AppError(ErrorCode.INTERNAL_ERROR, "Failed to initialize user cart.")
    return cart


async def mutate_cart(
    session: AsyncSession,
    user: User,
    payload: CartMutateRequest,
) -> CartView:
    """Add, set quantity, or remove a dish while enforcing all safety validators."""
    async with transactional(session):
        dish_row = (
            await session.execute(
                select(Dish, Restaurant)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(Dish.id == payload.dish_id)
            )
        ).first()
        if dish_row is None:
            raise AppError(
                ErrorCode.RESOURCE_NOT_FOUND,
                f"Dish '{payload.dish_id}' not found.",
                details={"dish_id": payload.dish_id},
            )
        dish, restaurant = dish_row

        if payload.mode == "remove":
            cart = await session.scalar(
                select(Cart)
                .where(Cart.user_id == user.id, Cart.status == CartStatus.ACTIVE.value)
                .with_for_update()
            )
            if cart is None:
                raise AppError(
                    ErrorCode.RESOURCE_NOT_FOUND,
                    f"Dish '{dish.id}' is not in your active cart.",
                    details={"dish_id": dish.id},
                )
            existing_items = list(
                (
                    await session.scalars(
                        select(CartItem)
                        .where(CartItem.cart_id == cart.id)
                        .with_for_update()
                    )
                ).all()
            )
            target = next((item for item in existing_items if item.dish_id == dish.id), None)
            if target is None:
                raise AppError(
                    ErrorCode.RESOURCE_NOT_FOUND,
                    f"Dish '{dish.id}' is not in your active cart.",
                    details={"dish_id": dish.id},
                )
            await session.delete(target)
            if len(existing_items) == 1:
                cart.restaurant_id = None
            cart.version += 1
            cart.updated_at = datetime.now(UTC)
        else:
            check_restaurant_open(is_open=restaurant.is_open, restaurant_id=restaurant.id)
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
                    diet_reason or "Dietary constraint violated.",
                    details={"dish_id": dish.id, "user_diet": user.diet},
                )

            allergen_ok, allergen_code, allergen_reason, conflicts = check_dish_allergens(
                user_allergens=user.allergens,
                dish_allergens=dish.allergens,
                dish_id=dish.id,
            )
            if not allergen_ok and allergen_code is not None:
                raise AppError(
                    allergen_code,
                    allergen_reason or "Allergen constraint violated.",
                    details={"dish_id": dish.id, "conflicting_allergens": conflicts},
                )

            cart = await _get_or_create_locked_active_cart(session, user)
            existing_items = list(
                (
                    await session.scalars(
                        select(CartItem)
                        .where(CartItem.cart_id == cart.id)
                        .with_for_update()
                    )
                ).all()
            )

            if (
                existing_items
                and cart.restaurant_id is not None
                and cart.restaurant_id != restaurant.id
            ):
                if not payload.replace_cart:
                    raise AppError(
                        ErrorCode.CART_RESTAURANT_CONFLICT,
                        (
                            f"Your cart currently holds items from restaurant '{cart.restaurant_id}'. "
                            "Clear/replace your cart before adding from a different restaurant."
                        ),
                        details={
                            "current_restaurant_id": cart.restaurant_id,
                            "requested_restaurant_id": restaurant.id,
                        },
                    )
                await session.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
                existing_items = []
                cart.restaurant_id = restaurant.id
            elif cart.restaurant_id is None:
                cart.restaurant_id = restaurant.id

            existing_item = next((i for i in existing_items if i.dish_id == dish.id), None)
            if payload.mode == "add":
                new_qty = (existing_item.quantity if existing_item else 0) + payload.quantity
            else:
                new_qty = payload.quantity

            if new_qty > 20:
                raise AppError(
                    ErrorCode.VALIDATION_ERROR,
                    f"Quantity for '{dish.name}' cannot exceed 20 (requested total: {new_qty}).",
                    details={"dish_id": dish.id, "requested_quantity": new_qty},
                )

            # Check projected budget across the entire cart using live Dish prices before committing.
            other_dish_ids = [item.dish_id for item in existing_items if item.dish_id != dish.id]
            live_prices: dict[str, Decimal] = {}
            if other_dish_ids:
                price_rows = (
                    await session.execute(
                        select(Dish.id, Dish.price).where(Dish.id.in_(other_dish_ids))
                    )
                ).all()
                live_prices = {d_id: d_price for d_id, d_price in price_rows}

            projected_pairs: list[tuple[Decimal, int]] = [
                (live_prices.get(item.dish_id, item.unit_price), item.quantity)
                for item in existing_items
                if item.dish_id != dish.id
            ]
            projected_pairs.append((dish.price, new_qty))
            projected_totals = calculate_totals(projected_pairs)
            check_budget(
                total_amount=projected_totals.total_amount,
                user_default_budget=user.default_budget,
            )

            now = datetime.now(UTC)
            if existing_item is not None:
                existing_item.quantity = new_qty
                existing_item.unit_price = quantize_money(dish.price)
                existing_item.updated_at = now
            else:
                session.add(
                    CartItem(
                        cart_id=cart.id,
                        dish_id=dish.id,
                        quantity=new_qty,
                        unit_price=quantize_money(dish.price),
                    )
                )
            cart.version += 1
            cart.updated_at = now

        await session.flush()
        return await _build_cart_view(session, user, cart)


async def clear_cart(session: AsyncSession, user: User) -> CartView:
    """Clear all items from the user's active cart."""
    async with transactional(session):
        cart = await session.scalar(
            select(Cart)
            .where(Cart.user_id == user.id, Cart.status == CartStatus.ACTIVE.value)
            .with_for_update()
        )
        if cart is None:
            return await _build_cart_view(session, user, None)

        await session.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
        cart.restaurant_id = None
        cart.version += 1
        cart.updated_at = datetime.now(UTC)
        await session.flush()
        return await _build_cart_view(session, user, cart)
