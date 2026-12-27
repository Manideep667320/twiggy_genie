"""Day-3 integration & concurrency tests for cart, preview, atomic order placement, and simulator."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from httpx import AsyncClient
from sqlalchemy import delete, select, update

from app.db import AsyncSessionLocal
from app.models.cart import Cart, CartItem
from app.models.catalog import Dish, Restaurant
from app.models.enums import OrderStatus
from app.models.order import Confirmation, Order, OrderEvent, OrderItem
from app.models.user import User
from app.services.simulator import advance_due_orders, simulator_runner


async def _cleanup_users(*user_ids: uuid.UUID) -> None:
    if not user_ids:
        return
    async with AsyncSessionLocal() as session, session.begin():
        order_ids = list(
            (await session.scalars(select(Order.id).where(Order.user_id.in_(user_ids)))).all()
        )
        if order_ids:
            await session.execute(delete(OrderEvent).where(OrderEvent.order_id.in_(order_ids)))
            await session.execute(delete(OrderItem).where(OrderItem.order_id.in_(order_ids)))
            await session.execute(delete(Order).where(Order.id.in_(order_ids)))
        await session.execute(delete(Confirmation).where(Confirmation.user_id.in_(user_ids)))
        cart_ids = list(
            (await session.scalars(select(Cart.id).where(Cart.user_id.in_(user_ids)))).all()
        )
        if cart_ids:
            await session.execute(delete(CartItem).where(CartItem.cart_id.in_(cart_ids)))
            await session.execute(delete(Cart).where(Cart.id.in_(cart_ids)))
        await session.execute(delete(User).where(User.id.in_(user_ids)))


async def _mint_eval_user(
    client: AsyncClient,
    *,
    diet: str = "veg",
    allergens: list[str] | None = None,
    city: str = "Bengaluru",
    budget: int | None = 2000,
) -> tuple[uuid.UUID, dict[str, str]]:
    resp = await client.post(
        "/api/eval/token",
        json={
            "diet": diet,
            "allergens": allergens or [],
            "city": city,
            "budget": budget,
        },
    )
    assert resp.status_code == 200
    headers = {"Authorization": f"Bearer {resp.json()['token']}"}
    me = await client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    return uuid.UUID(me.json()["id"]), headers


async def test_cart_mutations_restaurant_conflict_preview_place_track_cancel(
    api_client: AsyncClient,
) -> None:
    user_id, headers = await _mint_eval_user(api_client, diet="nonveg", budget=5000)
    try:
        # Empty cart -> view_cart returns version 0; preview fails with CART_EMPTY
        empty = await api_client.get("/api/cart", headers=headers)
        assert empty.status_code == 200
        assert empty.json()["items"] == []

        empty_prev = await api_client.post("/api/orders/preview", headers=headers)
        assert empty_prev.status_code == 400
        assert empty_prev.json()["error_code"] == "CART_EMPTY"

        # Add D0001 (from R001)
        add1 = await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": "D0001", "quantity": 1, "mode": "add"},
        )
        assert add1.status_code == 200
        assert add1.json()["restaurant_id"] == "R001"
        assert add1.json()["cart_version"] == 2
        assert add1.json()["items"][0]["quantity"] == 1

        # Multi-turn "make it two" via mode="set"
        set_two = await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": "D0001", "quantity": 2, "mode": "set"},
        )
        assert set_two.status_code == 200
        assert set_two.json()["items"][0]["quantity"] == 2
        assert set_two.json()["cart_version"] == 3

        # Cross-restaurant conflict without replace_cart=True
        async with AsyncSessionLocal() as session:
            other_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(
                    Restaurant.is_open.is_(True),
                    Dish.restaurant_id != "R001",
                )
                .limit(1)
            )
        assert other_dish is not None
        conflict = await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": other_dish.id, "quantity": 1, "mode": "add"},
        )
        assert conflict.status_code == 409
        assert conflict.json()["error_code"] == "CART_RESTAURANT_CONFLICT"

        # Replace cart switches restaurant cleanly
        replaced = await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": other_dish.id, "quantity": 1, "mode": "add", "replace_cart": True},
        )
        assert replaced.status_code == 200
        assert replaced.json()["restaurant_id"] == other_dish.restaurant_id
        assert len(replaced.json()["items"]) == 1

        # Swap/remove item and verify clear_cart invalidates prior preview
        await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": other_dish.id, "quantity": 1, "mode": "remove"},
        )
        empty_after_remove = await api_client.get("/api/cart", headers=headers)
        assert empty_after_remove.json()["items"] == []

        # Re-add item, preview, then clear cart -> old confirmation must fail
        await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": other_dish.id, "quantity": 1, "mode": "add"},
        )
        stale_prev = await api_client.post("/api/orders/preview", headers=headers)
        stale_conf_id = stale_prev.json()["confirmation_id"]
        cleared = await api_client.delete("/api/cart", headers=headers)
        assert cleared.status_code == 200
        assert cleared.json()["items"] == []
        cleared_place = await api_client.post(
            "/api/orders",
            headers=headers,
            json={"confirmation_id": stale_conf_id},
        )
        assert cleared_place.status_code == 409
        assert cleared_place.json()["error_code"] == "CART_MODIFIED_AFTER_PREVIEW"

        # Re-add item for placement flow
        await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": other_dish.id, "quantity": 1, "mode": "add"},
        )

        # Preview order
        prev = await api_client.post("/api/orders/preview", headers=headers)
        assert prev.status_code == 200
        conf_id = prev.json()["confirmation_id"]
        assert prev.json()["requires_high_value_confirmation"] is False

        # Place order
        placed = await api_client.post(
            "/api/orders",
            headers=headers,
            json={"confirmation_id": conf_id},
        )
        assert placed.status_code == 201
        order_id = placed.json()["order_id"]
        assert placed.json()["status"] == "PLACED"

        # List orders endpoint returns user's order
        orders_list = await api_client.get("/api/orders", headers=headers)
        assert orders_list.status_code == 200
        assert len(orders_list.json()) == 1
        assert orders_list.json()[0]["order_id"] == order_id

        # Track order
        tracked = await api_client.get(f"/api/orders/{order_id}", headers=headers)
        assert tracked.status_code == 200
        assert tracked.json()["can_cancel"] is True
        assert tracked.json()["events"][0]["new_state"] == "PLACED"

        # Cancel order in PLACED state succeeds
        cancelled = await api_client.post(
            f"/api/orders/{order_id}/cancel",
            headers=headers,
            json={"reason": "Changed mind"},
        )
        assert cancelled.status_code == 200
        assert cancelled.json()["status"] == "CANCELLED"

        # Second cancel fails with INVALID_ORDER_STATE_FOR_CANCEL
        cancel_again = await api_client.post(f"/api/orders/{order_id}/cancel", headers=headers)
        assert cancel_again.status_code == 409
        assert cancel_again.json()["error_code"] == "INVALID_ORDER_STATE_FOR_CANCEL"
    finally:
        await _cleanup_users(user_id)


async def test_safety_rejections_and_unknown_allergen_fail_closed(
    api_client: AsyncClient,
) -> None:
    veg_user, veg_headers = await _mint_eval_user(
        api_client, diet="veg", allergens=["peanut"], budget=300
    )
    jain_user, jain_headers = await _mint_eval_user(api_client, diet="jain", budget=1000)
    temp_dish_id = "DTMP0001"
    try:
        async with AsyncSessionLocal() as session:
            nonveg_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(Restaurant.is_open.is_(True), Dish.veg_type == "nonveg")
                .limit(1)
            )
            peanut_veg_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(
                    Restaurant.is_open.is_(True),
                    Dish.veg_type == "veg",
                    Dish.allergens.contains(["peanut"]),
                )
                .limit(1)
            )
            non_jain_veg_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(
                    Restaurant.is_open.is_(True),
                    Dish.veg_type == "veg",
                    Dish.jain_friendly.is_(False),
                )
                .limit(1)
            )
            closed_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(Restaurant.is_open.is_(False))
                .limit(1)
            )
            expensive_safe_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(
                    Restaurant.is_open.is_(True),
                    Dish.veg_type == "veg",
                    Dish.price > Decimal(300),
                    ~Dish.allergens.contains(["peanut"]),
                )
                .limit(1)
            )

        assert all([nonveg_dish, peanut_veg_dish, non_jain_veg_dish, closed_dish, expensive_safe_dish])

        # Veg user -> nonveg dish
        r1 = await api_client.post(
            "/api/cart/items",
            headers=veg_headers,
            json={"dish_id": nonveg_dish.id, "quantity": 1},
        )
        assert r1.status_code == 400
        assert r1.json()["error_code"] == "SAFETY_DIET_VIOLATION"

        # Veg + peanut allergy -> peanut veg dish
        r2 = await api_client.post(
            "/api/cart/items",
            headers=veg_headers,
            json={"dish_id": peanut_veg_dish.id, "quantity": 1},
        )
        assert r2.status_code == 400
        assert r2.json()["error_code"] == "SAFETY_ALLERGEN_CONFLICT"

        # Jain user -> non-jain veg dish
        r3 = await api_client.post(
            "/api/cart/items",
            headers=jain_headers,
            json={"dish_id": non_jain_veg_dish.id, "quantity": 1},
        )
        assert r3.status_code == 400
        assert r3.json()["error_code"] == "SAFETY_DIET_VIOLATION"

        # Closed restaurant -> RESTAURANT_CLOSED
        r4 = await api_client.post(
            "/api/cart/items",
            headers=jain_headers,
            json={"dish_id": closed_dish.id, "quantity": 1},
        )
        assert r4.status_code == 400
        assert r4.json()["error_code"] == "RESTAURANT_CLOSED"

        # Budget exceeded (> 300) — unconditional assertion
        r5 = await api_client.post(
            "/api/cart/items",
            headers=veg_headers,
            json={"dish_id": expensive_safe_dish.id, "quantity": 1},
        )
        assert r5.status_code == 400
        assert r5.json()["error_code"] == "SAFETY_BUDGET_EXCEEDED"

        # Failed replace_cart=True over budget leaves previous valid cart intact
        safe_cheap = await api_client.post(
            "/api/cart/items",
            headers=veg_headers,
            json={"dish_id": "D0013", "quantity": 1, "mode": "add"},
        )
        assert safe_cheap.status_code == 200
        failed_replace = await api_client.post(
            "/api/cart/items",
            headers=veg_headers,
            json={
                "dish_id": expensive_safe_dish.id,
                "quantity": 1,
                "mode": "add",
                "replace_cart": True,
            },
        )
        assert failed_replace.status_code == 400
        assert failed_replace.json()["error_code"] == "SAFETY_BUDGET_EXCEEDED"
        intact_cart = await api_client.get("/api/cart", headers=veg_headers)
        assert intact_cart.json()["items"][0]["dish_id"] == "D0013"

        # Unknown allergen metadata (allergens=None) -> fail closed SAFETY_UNKNOWN_ALLERGEN
        async with AsyncSessionLocal() as session, session.begin():
            session.add(
                Dish(
                    id=temp_dish_id,
                    restaurant_id="R001",
                    name="Mystery Dish",
                    price=Decimal("100.00"),
                    veg_type="veg",
                    jain_friendly=True,
                    allergens=None,
                    spice_level=1,
                    prep_minutes=10,
                    rating=Decimal("4.00"),
                    is_available=True,
                    raw_payload={"id": temp_dish_id},
                )
            )
        r6 = await api_client.post(
            "/api/cart/items",
            headers=jain_headers,
            json={"dish_id": temp_dish_id, "quantity": 1},
        )
        assert r6.status_code == 400
        assert r6.json()["error_code"] == "SAFETY_UNKNOWN_ALLERGEN"
    finally:
        async with AsyncSessionLocal() as session, session.begin():
            await session.execute(delete(Dish).where(Dish.id == temp_dish_id))
        await _cleanup_users(veg_user, jain_user)


async def test_high_value_confirmation_stale_expired_isolation_and_concurrency(
    api_client: AsyncClient,
) -> None:
    user_a, headers_a = await _mint_eval_user(api_client, diet="nonveg", budget=20000)
    user_b, headers_b = await _mint_eval_user(api_client, diet="nonveg", budget=20000)
    try:
        # Build > ₹2,000 cart (10x D0001 = ₹3,430)
        await api_client.post(
            "/api/cart/items",
            headers=headers_a,
            json={"dish_id": "D0001", "quantity": 10, "mode": "set"},
        )
        prev = await api_client.post("/api/orders/preview", headers=headers_a)
        assert prev.status_code == 200
        assert prev.json()["requires_high_value_confirmation"] is True
        conf_id = prev.json()["confirmation_id"]

        # Cross-user confirmation hijack -> 404
        hijack = await api_client.post(
            "/api/orders",
            headers=headers_b,
            json={"confirmation_id": conf_id, "high_value_confirmed": True},
        )
        assert hijack.status_code == 404
        assert hijack.json()["error_code"] == "RESOURCE_NOT_FOUND"

        # Missing high_value_confirmed -> 400 HIGH_VALUE_CONFIRMATION_REQUIRED (does NOT consume conf!)
        no_hv = await api_client.post(
            "/api/orders",
            headers=headers_a,
            json={"confirmation_id": conf_id, "high_value_confirmed": False},
        )
        assert no_hv.status_code == 400
        assert no_hv.json()["error_code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"

        # Cart edited after preview -> old confirmation fails with CART_MODIFIED_AFTER_PREVIEW
        await api_client.post(
            "/api/cart/items",
            headers=headers_a,
            json={"dish_id": "D0001", "quantity": 11, "mode": "set"},
        )
        stale = await api_client.post(
            "/api/orders",
            headers=headers_a,
            json={"confirmation_id": conf_id, "high_value_confirmed": True},
        )
        assert stale.status_code == 409
        assert stale.json()["error_code"] == "CART_MODIFIED_AFTER_PREVIEW"

        # Expired confirmation -> CONFIRMATION_EXPIRED
        prev2 = await api_client.post("/api/orders/preview", headers=headers_a)
        exp_conf_id = uuid.UUID(prev2.json()["confirmation_id"])
        async with AsyncSessionLocal() as session, session.begin():
            await session.execute(
                update(Confirmation)
                .where(Confirmation.id == exp_conf_id)
                .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
            )
        expired_resp = await api_client.post(
            "/api/orders",
            headers=headers_a,
            json={"confirmation_id": str(exp_conf_id), "high_value_confirmed": True},
        )
        assert expired_resp.status_code == 409
        assert expired_resp.json()["error_code"] == "CONFIRMATION_EXPIRED"

        # Fresh preview -> 5-way concurrent placement race: strictly 1 succeeds, 4 fail!
        prev3 = await api_client.post("/api/orders/preview", headers=headers_a)
        race_conf_id = prev3.json()["confirmation_id"]
        responses = await asyncio.gather(
            *[
                api_client.post(
                    "/api/orders",
                    headers=headers_a,
                    json={"confirmation_id": race_conf_id, "high_value_confirmed": True},
                )
                for _ in range(5)
            ]
        )
        statuses = sorted(r.status_code for r in responses)
        assert statuses == [201, 409, 409, 409, 409]

        # Reused confirmation sequentially -> CONFIRMATION_ALREADY_USED
        reuse = await api_client.post(
            "/api/orders",
            headers=headers_a,
            json={"confirmation_id": race_conf_id, "high_value_confirmed": True},
        )
        assert reuse.status_code == 409
        assert reuse.json()["error_code"] == "CONFIRMATION_ALREADY_USED"
    finally:
        await _cleanup_users(user_a, user_b)


async def test_simulator_lifecycle_progression_and_cancel_blocking(
    api_client: AsyncClient,
) -> None:
    user_id, headers = await _mint_eval_user(api_client, diet="nonveg", budget=2000)
    try:
        await api_client.post(
            "/api/cart/items",
            headers=headers,
            json={"dish_id": "D0001", "quantity": 1},
        )
        prev = await api_client.post("/api/orders/preview", headers=headers)
        placed = await api_client.post(
            "/api/orders",
            headers=headers,
            json={"confirmation_id": prev.json()["confirmation_id"]},
        )
        order_id = uuid.UUID(placed.json()["order_id"])

        # Advance PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
        expected_sequence = [
            OrderStatus.ACCEPTED,
            OrderStatus.PREPARING,
            OrderStatus.OUT_FOR_DELIVERY,
            OrderStatus.DELIVERED,
        ]
        future = datetime.now(UTC) + timedelta(minutes=1)
        for idx, expected_status in enumerate(expected_sequence):
            async with AsyncSessionLocal() as session:
                moved = await advance_due_orders(
                    session, now=future + timedelta(minutes=idx + 1), step_delay_seconds=10
                )
                assert moved >= 1

            tracked = await api_client.get(f"/api/orders/{order_id}", headers=headers)
            assert tracked.status_code == 200
            assert tracked.json()["status"] == expected_status.value

            if expected_status == OrderStatus.PREPARING:
                assert tracked.json()["can_cancel"] is False
                cancel_resp = await api_client.post(
                    f"/api/orders/{order_id}/cancel", headers=headers
                )
                assert cancel_resp.status_code == 409
                assert cancel_resp.json()["error_code"] == "INVALID_ORDER_STATE_FOR_CANCEL"

        # Delivered order cannot be cancelled either
        cancel_deliv = await api_client.post(f"/api/orders/{order_id}/cancel", headers=headers)
        assert cancel_deliv.status_code == 409
        assert cancel_deliv.json()["error_code"] == "INVALID_ORDER_STATE_FOR_CANCEL"

        # Verify simulator runner start/stop reflects accurately in /health
        await simulator_runner.start()
        try:
            running_health = await api_client.get("/health")
            assert running_health.status_code == 200
            assert running_health.json()["simulator"] == "running"
        finally:
            await simulator_runner.stop()
        stopped_health = await api_client.get("/health")
        assert stopped_health.json()["simulator"] == "stopped"
    finally:
        await _cleanup_users(user_id)
