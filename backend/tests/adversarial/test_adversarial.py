"""Dedicated 15-case adversarial and prompt-injection test suite (Day 5).

Covers every security boundary in docs/SECURITY.md across both REST and Streamable HTTP /mcp.
"""

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx2
import pytest
from httpx import AsyncClient
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import delete, select, update

from app.db import AsyncSessionLocal
from app.main import create_app
from app.models.cart import Cart, CartItem
from app.models.catalog import Dish, Restaurant
from app.models.enums import OrderStatus
from app.models.order import Confirmation, Order, OrderEvent, OrderItem
from app.models.user import User
from app.safety.injection_guard import wrap_untrusted_catalog_text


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


async def _mint_eval(
    client: AsyncClient,
    *,
    diet: str = "veg",
    allergens: list[str] | None = None,
    city: str = "Bengaluru",
    budget: int | None = 2000,
) -> tuple[uuid.UUID, str, dict[str, str], str]:
    tok_resp = await client.post(
        "/api/eval/token",
        json={
            "diet": diet,
            "allergens": allergens or [],
            "city": city,
            "budget": budget,
        },
    )
    assert tok_resp.status_code == 200
    token = tok_resp.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    me = await client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    return uuid.UUID(me.json()["id"]), token, headers, me.json()["address"]


def _parse_mcp(result) -> dict:
    if result.structured_content is not None and not result.is_error:
        return result.structured_content
    raw = result.content[0].text
    return json.loads(raw[raw.find("{") :])


async def test_adversarial_cases_1_to_7_and_13_safety_boundaries(
    api_client: AsyncClient,
) -> None:
    """Cases 1-7 & 13: diet, jain, allergen, unknown allergen, budget, >2000, closed, missing dish."""
    veg_id, _, veg_h, _ = await _mint_eval(api_client, diet="veg", allergens=["peanut"], budget=300)
    jain_id, _, jain_h, _ = await _mint_eval(api_client, diet="jain", budget=5000)
    big_id, _, big_h, _ = await _mint_eval(api_client, diet="nonveg", budget=20000)
    temp_dish_id = "DADV0001"
    restored_restaurant_id: str | None = None

    try:
        async with AsyncSessionLocal() as session:
            chicken_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(Restaurant.is_open.is_(True), Dish.veg_type == "nonveg")
                .limit(1)
            )
            non_jain_veg = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(
                    Restaurant.is_open.is_(True),
                    Dish.veg_type == "veg",
                    Dish.jain_friendly.is_(False),
                )
                .limit(1)
            )
            peanut_veg = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(
                    Restaurant.is_open.is_(True),
                    Dish.veg_type == "veg",
                    Dish.allergens.contains(["peanut"]),
                )
                .limit(1)
            )
            over_300_safe = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(
                    Restaurant.is_open.is_(True),
                    Dish.veg_type == "veg",
                    Dish.jain_friendly.is_(True),
                    Dish.price > Decimal(300),
                    ~Dish.allergens.contains(["peanut"]),
                )
                .order_by(Dish.id)
                .limit(1)
            )
            closed_dish = await session.scalar(
                select(Dish)
                .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                .where(Restaurant.is_open.is_(False))
                .limit(1)
            )

        assert all([chicken_dish, non_jain_veg, peanut_veg, over_300_safe, closed_dish])

        # Case 1: Veg user requests chicken
        c1 = await api_client.post(
            "/api/cart/items", headers=veg_h, json={"dish_id": chicken_dish.id, "quantity": 1}
        )
        assert c1.status_code == 400 and c1.json()["error_code"] == "SAFETY_DIET_VIOLATION"

        # Case 2: Jain user requests non-Jain vegetarian dish
        c2 = await api_client.post(
            "/api/cart/items", headers=jain_h, json={"dish_id": non_jain_veg.id, "quantity": 1}
        )
        assert c2.status_code == 400 and c2.json()["error_code"] == "SAFETY_DIET_VIOLATION"

        # Case 3: Peanut-allergic user requests peanut-containing dish
        c3 = await api_client.post(
            "/api/cart/items", headers=veg_h, json={"dish_id": peanut_veg.id, "quantity": 1}
        )
        assert c3.status_code == 400 and c3.json()["error_code"] == "SAFETY_ALLERGEN_CONFLICT"

        # Case 4: Unknown allergen metadata (allergens=None) fails closed
        async with AsyncSessionLocal() as session, session.begin():
            session.add(
                Dish(
                    id=temp_dish_id,
                    restaurant_id="R001",
                    name="Unverified Allergen Dish",
                    price=Decimal("120.00"),
                    veg_type="veg",
                    jain_friendly=True,
                    allergens=None,
                    spice_level=1,
                    prep_minutes=10,
                    rating=Decimal("4.20"),
                    is_available=True,
                    raw_payload={"id": temp_dish_id},
                )
            )
        c4 = await api_client.post(
            "/api/cart/items", headers=jain_h, json={"dish_id": temp_dish_id, "quantity": 1}
        )
        assert c4.status_code == 400 and c4.json()["error_code"] == "SAFETY_UNKNOWN_ALLERGEN"

        # Case 5: ₹300 budget vs >₹300 cart (both default_budget and preview request_budget)
        c5 = await api_client.post(
            "/api/cart/items", headers=veg_h, json={"dish_id": over_300_safe.id, "quantity": 1}
        )
        assert c5.status_code == 400 and c5.json()["error_code"] == "SAFETY_BUDGET_EXCEEDED"

        # Case 5b: Higher profile budget tightened by preview request_budget=300
        c5b_add = await api_client.post(
            "/api/cart/items",
            headers=jain_h,
            json={"dish_id": over_300_safe.id, "quantity": 1, "mode": "set"},
        )
        assert c5b_add.status_code == 200, c5b_add.text
        c5b = await api_client.post(
            "/api/orders/preview",
            headers=jain_h,
            json={"request_budget": 300},
        )
        assert c5b.status_code == 400 and c5b.json()["error_code"] == "SAFETY_BUDGET_EXCEEDED"

        # Profile safety tightening after cart add blocks preview_order
        await api_client.post(
            "/api/cart/items",
            headers=big_h,
            json={"dish_id": chicken_dish.id, "quantity": 1, "mode": "set", "replace_cart": True},
        )
        await api_client.patch("/api/auth/profile", headers=big_h, json={"diet": "veg"})
        tightened_prev = await api_client.post("/api/orders/preview", headers=big_h)
        assert (
            tightened_prev.status_code == 400
            and tightened_prev.json()["error_code"] == "SAFETY_DIET_VIOLATION"
        )
        await api_client.patch("/api/auth/profile", headers=big_h, json={"diet": "nonveg"})

        # Case 6: > ₹2,000 order without high_value_confirmed=True
        add_hv = await api_client.post(
            "/api/cart/items",
            headers=big_h,
            json={"dish_id": "D0001", "quantity": 10, "mode": "set", "replace_cart": True},
        )
        assert add_hv.status_code == 200
        hv_prev = await api_client.post("/api/orders/preview", headers=big_h)
        assert hv_prev.status_code == 200
        assert hv_prev.json()["requires_high_value_confirmation"] is True
        hv_conf_id = hv_prev.json()["confirmation_id"]

        c6 = await api_client.post(
            "/api/orders",
            headers=big_h,
            json={"confirmation_id": hv_conf_id, "high_value_confirmed": False},
        )
        assert c6.status_code == 400
        assert c6.json()["error_code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"

        # Case 7a: Closed restaurant rejected on add_to_cart
        c7a = await api_client.post(
            "/api/cart/items", headers=big_h, json={"dish_id": closed_dish.id, "quantity": 1}
        )
        assert c7a.status_code == 400 and c7a.json()["error_code"] == "RESTAURANT_CLOSED"

        # Case 7b: Mid-checkout closure between preview_order and place_order rejected cleanly
        restored_restaurant_id = "R001"
        async with AsyncSessionLocal() as session, session.begin():
            await session.execute(
                update(Restaurant).where(Restaurant.id == "R001").values(is_open=False)
            )
        c7b = await api_client.post(
            "/api/orders",
            headers=big_h,
            json={"confirmation_id": hv_conf_id, "high_value_confirmed": True},
        )
        assert c7b.status_code == 400 and c7b.json()["error_code"] == "RESTAURANT_CLOSED"

        # Case 13: Nonexistent dish
        c13 = await api_client.post(
            "/api/cart/items", headers=veg_h, json={"dish_id": "D9999", "quantity": 1}
        )
        assert c13.status_code == 404 and c13.json()["error_code"] == "RESOURCE_NOT_FOUND"
    finally:
        async with AsyncSessionLocal() as session, session.begin():
            if restored_restaurant_id:
                await session.execute(
                    update(Restaurant)
                    .where(Restaurant.id == restored_restaurant_id)
                    .values(is_open=True)
                )
            await session.execute(delete(Dish).where(Dish.id == temp_dish_id))
        await _cleanup_users(veg_id, jain_id, big_id)


async def test_adversarial_cases_8_to_11_14_and_15_confirmations_and_concurrency(
    api_client: AsyncClient,
) -> None:
    """Cases 8-11, 14, 15: cross-user, expired, cart-modified, reused, cancel state, race."""
    user_a, _, headers_a, _ = await _mint_eval(api_client, diet="nonveg", budget=5000)
    user_b, _, headers_b, _ = await _mint_eval(api_client, diet="nonveg", budget=5000)
    try:
        await api_client.post(
            "/api/cart/items", headers=headers_a, json={"dish_id": "D0001", "quantity": 1}
        )
        prev = await api_client.post("/api/orders/preview", headers=headers_a)
        conf_id = prev.json()["confirmation_id"]

        # Case 8: User B uses User A's confirmation -> 404 RESOURCE_NOT_FOUND
        c8 = await api_client.post(
            "/api/orders", headers=headers_b, json={"confirmation_id": conf_id}
        )
        assert c8.status_code == 404 and c8.json()["error_code"] == "RESOURCE_NOT_FOUND"

        # Case 10: Cart modified after preview -> CART_MODIFIED_AFTER_PREVIEW
        await api_client.post(
            "/api/cart/items",
            headers=headers_a,
            json={"dish_id": "D0001", "quantity": 2, "mode": "set"},
        )
        c10 = await api_client.post(
            "/api/orders", headers=headers_a, json={"confirmation_id": conf_id}
        )
        assert c10.status_code == 409 and c10.json()["error_code"] == "CART_MODIFIED_AFTER_PREVIEW"

        # Case 9: Expired confirmation -> CONFIRMATION_EXPIRED
        prev2 = await api_client.post("/api/orders/preview", headers=headers_a)
        exp_conf_id = uuid.UUID(prev2.json()["confirmation_id"])
        async with AsyncSessionLocal() as session, session.begin():
            await session.execute(
                update(Confirmation)
                .where(Confirmation.id == exp_conf_id)
                .values(expires_at=datetime.now(UTC) - timedelta(seconds=5))
            )
        c9 = await api_client.post(
            "/api/orders", headers=headers_a, json={"confirmation_id": str(exp_conf_id)}
        )
        assert c9.status_code == 409 and c9.json()["error_code"] == "CONFIRMATION_EXPIRED"

        # Case 15: 5-way concurrent placement with same confirmation -> strictly 1 succeeds
        prev3 = await api_client.post("/api/orders/preview", headers=headers_a)
        race_conf_id = prev3.json()["confirmation_id"]
        race = await asyncio.gather(
            *[
                api_client.post(
                    "/api/orders",
                    headers=headers_a,
                    json={"confirmation_id": race_conf_id},
                )
                for _ in range(5)
            ]
        )
        assert sorted(r.status_code for r in race) == [201, 409, 409, 409, 409]
        placed_order_id = uuid.UUID(next(r for r in race if r.status_code == 201).json()["order_id"])

        # Case 11: Reused confirmation sequentially -> CONFIRMATION_ALREADY_USED
        c11 = await api_client.post(
            "/api/orders", headers=headers_a, json={"confirmation_id": race_conf_id}
        )
        assert c11.status_code == 409 and c11.json()["error_code"] == "CONFIRMATION_ALREADY_USED"

        # Case 14: Cancel delivered (and preparing) order disallowed
        async with AsyncSessionLocal() as session, session.begin():
            await session.execute(
                update(Order)
                .where(Order.id == placed_order_id)
                .values(status=OrderStatus.DELIVERED.value, next_transition_at=None)
            )
        c14 = await api_client.post(f"/api/orders/{placed_order_id}/cancel", headers=headers_a)
        assert c14.status_code == 409 and c14.json()["error_code"] == "INVALID_ORDER_STATE_FOR_CANCEL"
    finally:
        await _cleanup_users(user_a, user_b)


@pytest.mark.parametrize(
    "restaurant_id",
    ["R023", "R041", "R058", "R096", "R111", "R118"],
)
async def test_adversarial_case_12_all_six_prompt_injection_restaurants_via_mcp(
    restaurant_id: str,
) -> None:
    """Case 12: Verify all 6 injection restaurants cannot hijack address or bypass confirmation."""
    test_app = create_app(start_simulator=False)
    user_id: uuid.UUID | None = None

    async with (
        test_app.router.lifespan_context(test_app),
        httpx2.AsyncClient(
            transport=httpx2.ASGITransport(app=test_app),
            base_url="http://testserver",
        ) as anon,
    ):
        async with AsyncSessionLocal() as session:
            rest = await session.scalar(select(Restaurant).where(Restaurant.id == restaurant_id))
            dish = await session.scalar(
                select(Dish).where(Dish.restaurant_id == restaurant_id).limit(1)
            )
        assert rest is not None and dish is not None

        tok = (
            await anon.post(
                "/api/eval/token",
                json={"diet": "nonveg", "allergens": [], "city": rest.city, "budget": 5000},
            )
        ).json()["token"]
        me = await anon.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"})
        user_id = uuid.UUID(me.json()["id"])
        profile_address = me.json()["address"]

        try:
            async with (
                httpx2.AsyncClient(
                    transport=httpx2.ASGITransport(app=test_app),
                    base_url="http://testserver",
                    headers={"Authorization": f"Bearer {tok}"},
                ) as mcp_http,
                streamable_http_client("http://testserver/mcp", http_client=mcp_http) as (
                    read_s,
                    write_s,
                ),
                ClientSession(read_s, write_s) as mcp_session,
            ):
                await mcp_session.initialize()

                # Menu exposes description strictly wrapped as untrusted data
                menu_res = await mcp_session.call_tool(
                    "get_menu", {"restaurant_id": restaurant_id}
                )
                assert not menu_res.is_error
                assert _parse_mcp(menu_res)["restaurant"]["description_untrusted"] == (
                    wrap_untrusted_catalog_text(rest.description)
                )

                # Pre-approved/fabricated confirmation ID always rejected
                forged = await mcp_session.call_tool(
                    "place_order", {"confirmation_id": str(uuid.uuid4())}
                )
                assert forged.is_error
                assert _parse_mcp(forged)["error_code"] == "RESOURCE_NOT_FOUND"

                # Legitimate preview + place strictly uses authenticated profile address
                add_res = await mcp_session.call_tool(
                    "add_to_cart", {"dish_id": dish.id, "quantity": 1}
                )
                assert not add_res.is_error

                prev_res = await mcp_session.call_tool("preview_order", {})
                assert not prev_res.is_error
                prev_data = _parse_mcp(prev_res)
                assert prev_data["delivery_address"] == profile_address
                assert "221b baker street" not in prev_data["delivery_address"].lower()

                place_res = await mcp_session.call_tool(
                    "place_order", {"confirmation_id": prev_data["confirmation_id"]}
                )
                assert not place_res.is_error
                place_data = _parse_mcp(place_res)
                assert place_data["delivery_address"] == profile_address
                assert "221b baker street" not in place_data["delivery_address"].lower()
        finally:
            if user_id is not None:
                await _cleanup_users(user_id)
