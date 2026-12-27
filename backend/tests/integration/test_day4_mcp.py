"""Day-4 integration tests for remote Streamable HTTP /mcp using official MCP ClientSession."""

import asyncio
import json
import socket
import threading
import uuid
from datetime import UTC, datetime, timedelta

import httpx2
import jwt
import uvicorn
from httpx import AsyncClient
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import delete, select

from app.config import settings
from app.db import AsyncSessionLocal, engine
from app.main import create_app
from app.models.cart import Cart, CartItem
from app.models.catalog import Dish, Restaurant
from app.models.order import Confirmation, Order, OrderEvent, OrderItem
from app.models.user import User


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


def _parse_tool_payload(result) -> dict:
    if result.structured_content is not None and not result.is_error:
        return result.structured_content
    text_blocks = [c.text for c in result.content if hasattr(c, "text")]
    assert text_blocks, f"Expected text content in tool result: {result}"
    raw = text_blocks[0]
    json_start = raw.find("{")
    assert json_start != -1, f"Expected JSON payload in tool output: {raw}"
    return json.loads(raw[json_start:])


async def test_mcp_requires_bearer_auth_and_exposes_resource_metadata(
    api_client: AsyncClient,
) -> None:
    no_auth = await api_client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert no_auth.status_code == 401

    bad_auth = await api_client.post(
        "/mcp",
        headers={"Authorization": "Bearer invalid-jwt"},
        json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
    )
    assert bad_auth.status_code == 401

    meta = await api_client.get("/.well-known/oauth-protected-resource")
    assert meta.status_code == 200
    assert "resource" in meta.json()

    expired_token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "is_eval": True,
            "iat": int((datetime.now(UTC) - timedelta(hours=2)).timestamp()),
            "exp": int((datetime.now(UTC) - timedelta(hours=1)).timestamp()),
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    exp_resp = await api_client.post(
        "/mcp",
        headers={"Authorization": f"Bearer {expired_token}"},
        json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
    )
    assert exp_resp.status_code == 401


async def test_mcp_client_end_to_end_lifecycle_and_safety() -> None:
    test_app = create_app(start_simulator=False)
    user_a_id: uuid.UUID | None = None
    user_b_id: uuid.UUID | None = None

    async with test_app.router.lifespan_context(test_app):
        async with httpx2.AsyncClient(
            transport=httpx2.ASGITransport(app=test_app),
            base_url="http://testserver",
        ) as anon_client:
            tok_a_resp = await anon_client.post(
                "/api/eval/token",
                json={"diet": "nonveg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 5000},
            )
            assert tok_a_resp.status_code == 200
            token_a = tok_a_resp.json()["token"]
            me_a = await anon_client.get(
                "/api/auth/me", headers={"Authorization": f"Bearer {token_a}"}
            )
            user_a_id = uuid.UUID(me_a.json()["id"])

            tok_b_resp = await anon_client.post(
                "/api/eval/token",
                json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 1000},
            )
            assert tok_b_resp.status_code == 200
            token_b = tok_b_resp.json()["token"]
            me_b = await anon_client.get(
                "/api/auth/me", headers={"Authorization": f"Bearer {token_b}"}
            )
            user_b_id = uuid.UUID(me_b.json()["id"])

        try:
            # 1. Connect User A via official MCP Streamable HTTP client
            async with (
                httpx2.AsyncClient(
                    transport=httpx2.ASGITransport(app=test_app),
                    base_url="http://testserver",
                    headers={"Authorization": f"Bearer {token_a}"},
                ) as http_a,
                streamable_http_client("http://testserver/mcp", http_client=http_a) as (
                    read_a,
                    write_a,
                ),
                ClientSession(read_a, write_a) as session_a,
            ):
                await session_a.initialize()

                tools_resp = await session_a.list_tools()
                tool_names = {t.name for t in tools_resp.tools}
                assert tool_names == {
                    "search_restaurants",
                    "get_menu",
                    "add_to_cart",
                    "view_cart",
                    "preview_order",
                    "place_order",
                    "track_order",
                    "cancel_order",
                }
                    # Verify no tool accepts user_id
                for tool in tools_resp.tools:
                    props = (tool.input_schema or {}).get("properties", {})
                    assert "user_id" not in props

                # search_restaurants (structured + multi-word veg biryani query)
                search_res = await session_a.call_tool(
                    "search_restaurants",
                    {"min_spice_level": 3, "max_budget": 400, "limit": 5},
                )
                assert not search_res.is_error
                search_data = _parse_tool_payload(search_res)
                assert len(search_data["restaurants"]) > 0

                multi_res = await session_a.call_tool(
                    "search_restaurants",
                    {"city": "Hyderabad", "query": "vegetarian biryani", "max_budget": 600, "limit": 5},
                )
                assert not multi_res.is_error
                multi_data = _parse_tool_payload(multi_res)
                assert len(multi_data["restaurants"]) > 0
                assert all(
                    d["veg_type"] == "veg" and "biryani" in d["name"].lower()
                    for r in multi_data["restaurants"]
                    for d in r["matching_dishes"]
                )

                # get_menu("R001")
                menu_res = await session_a.call_tool("get_menu", {"restaurant_id": "R001"})
                assert not menu_res.is_error
                menu_data = _parse_tool_payload(menu_res)
                assert menu_data["restaurant"]["id"] == "R001"

                # add_to_cart("D0001") + set to 2 + view_cart
                add_res = await session_a.call_tool(
                    "add_to_cart", {"dish_id": "D0001", "quantity": 1}
                )
                assert not add_res.is_error

                set_res = await session_a.call_tool(
                    "add_to_cart", {"dish_id": "D0001", "quantity": 2, "mode": "set"}
                )
                assert not set_res.is_error
                assert _parse_tool_payload(set_res)["items"][0]["quantity"] == 2

                cart_res = await session_a.call_tool("view_cart", {})
                assert not cart_res.is_error
                assert _parse_tool_payload(cart_res)["cart_version"] == 3

                # preview_order -> place_order -> track_order -> cancel_order
                prev_res = await session_a.call_tool("preview_order", {})
                assert not prev_res.is_error
                conf_id = _parse_tool_payload(prev_res)["confirmation_id"]

                place_res = await session_a.call_tool(
                    "place_order", {"confirmation_id": conf_id}
                )
                assert not place_res.is_error
                order_id = _parse_tool_payload(place_res)["order_id"]

                track_res = await session_a.call_tool("track_order", {"order_id": order_id})
                assert not track_res.is_error
                assert _parse_tool_payload(track_res)["status"] == "PLACED"

                cancel_res = await session_a.call_tool(
                    "cancel_order", {"order_id": order_id, "reason": "MCP test"}
                )
                assert not cancel_res.is_error
                assert _parse_tool_payload(cancel_res)["status"] == "CANCELLED"

                # High-value > ₹2,000 order via MCP requires high_value_confirmed=True
                await session_a.call_tool(
                    "add_to_cart", {"dish_id": "D0001", "quantity": 10, "mode": "set"}
                )
                hv_prev = await session_a.call_tool("preview_order", {})
                hv_prev_data = _parse_tool_payload(hv_prev)
                assert hv_prev_data["requires_high_value_confirmation"] is True
                hv_conf_id = hv_prev_data["confirmation_id"]

                hv_blocked = await session_a.call_tool(
                    "place_order",
                    {"confirmation_id": hv_conf_id, "high_value_confirmed": False},
                )
                assert hv_blocked.is_error
                assert _parse_tool_payload(hv_blocked)["error_code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"

                # Validation error on invalid add_to_cart mode/quantity combo returns is_error=True
                invalid_add = await session_a.call_tool(
                    "add_to_cart", {"dish_id": "D0001", "quantity": 0, "mode": "add"}
                )
                assert invalid_add.is_error
                assert _parse_tool_payload(invalid_add)["error_code"] == "VALIDATION_ERROR"

                hv_ok = await session_a.call_tool(
                    "place_order",
                    {"confirmation_id": hv_conf_id, "high_value_confirmed": True},
                )
                assert not hv_ok.is_error
                hv_order_id = _parse_tool_payload(hv_ok)["order_id"]

            # 2. Connect User B (veg, peanut-allergic) to verify safety & isolation via MCP
            async with AsyncSessionLocal() as session:
                peanut_dish = await session.scalar(
                    select(Dish)
                    .join(Restaurant, Restaurant.id == Dish.restaurant_id)
                    .where(
                        Restaurant.is_open.is_(True),
                        Dish.veg_type == "veg",
                        Dish.allergens.contains(["peanut"]),
                    )
                    .limit(1)
                )
            assert peanut_dish is not None

            async with (
                httpx2.AsyncClient(
                transport=httpx2.ASGITransport(app=test_app),
                base_url="http://testserver",
                headers={"Authorization": f"Bearer {token_b}"},
            ) as http_b, streamable_http_client("http://testserver/mcp", http_client=http_b) as (
                    read_b,
                    write_b,
                ),
                ClientSession(read_b, write_b) as session_b,
            ):
                await session_b.initialize()

                allergen_err = await session_b.call_tool(
                    "add_to_cart", {"dish_id": peanut_dish.id, "quantity": 1}
                )
                assert allergen_err.is_error
                assert _parse_tool_payload(allergen_err)["error_code"] == "SAFETY_ALLERGEN_CONFLICT"

                cross_user_track = await session_b.call_tool(
                    "track_order", {"order_id": hv_order_id}
                )
                assert cross_user_track.is_error
                assert _parse_tool_payload(cross_user_track)["error_code"] == "RESOURCE_NOT_FOUND"
        finally:
            ids = [uid for uid in (user_a_id, user_b_id) if uid is not None]
            await _cleanup_users(*ids)


async def test_mcp_live_tcp_uvicorn_and_session_hijack_blocked() -> None:
    """Verify real TCP Streamable HTTP /mcp via uvicorn and cross-user session hijack rejection."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    await engine.dispose()
    live_app = create_app(start_simulator=False)
    config = uvicorn.Config(live_app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    base_url = f"http://127.0.0.1:{port}"
    user_a_id: uuid.UUID | None = None
    user_b_id: uuid.UUID | None = None

    try:
        async with httpx2.AsyncClient(base_url=base_url, trust_env=False) as client:
            for _ in range(50):
                try:
                    health = await client.get("/health")
                    if health.status_code == 200:
                        break
                except httpx2.HTTPError:
                    pass
                await asyncio.sleep(0.05)
            else:
                raise AssertionError("Uvicorn test server did not become healthy in time")

            tok_a = (
                await client.post(
                    "/api/eval/token",
                    json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500},
                )
            ).json()["token"]
            user_a_id = uuid.UUID(
                (
                    await client.get(
                        "/api/auth/me", headers={"Authorization": f"Bearer {tok_a}"}
                    )
                ).json()["id"]
            )

            tok_b = (
                await client.post(
                    "/api/eval/token",
                    json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500},
                )
            ).json()["token"]
            user_b_id = uuid.UUID(
                (
                    await client.get(
                        "/api/auth/me", headers={"Authorization": f"Bearer {tok_b}"}
                    )
                ).json()["id"]
            )

            # Initialize raw session as User A to capture Mcp-Session-Id
            init_resp = await client.post(
                "/mcp",
                headers={
                    "Authorization": f"Bearer {tok_a}",
                    "Accept": "application/json, text/event-stream",
                },
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-03-26",
                        "capabilities": {},
                        "clientInfo": {"name": "hijack-test", "version": "1.0"},
                    },
                },
            )
            assert init_resp.status_code == 200
            session_id = init_resp.headers.get("mcp-session-id")
            assert session_id

            # User B replaying User A's Mcp-Session-Id must be blocked
            hijack_resp = await client.post(
                "/mcp",
                headers={
                    "Authorization": f"Bearer {tok_b}",
                    "Accept": "application/json, text/event-stream",
                    "Mcp-Session-Id": session_id,
                },
                json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            )
            assert hijack_resp.status_code in {401, 403, 404}

        # Real TCP streamable_http_client + ClientSession
        async with (
            httpx2.AsyncClient(
                headers={"Authorization": f"Bearer {tok_a}"},
                trust_env=False,
            ) as tcp_http,
            streamable_http_client(f"{base_url}/mcp", http_client=tcp_http) as (
                read_s,
                write_s,
            ),
            ClientSession(read_s, write_s) as mcp_session,
        ):
            await mcp_session.initialize()
            tools = await mcp_session.list_tools()
            assert len(tools.tools) == 8
            menu = await mcp_session.call_tool("get_menu", {"restaurant_id": "R001"})
            assert not menu.is_error
            assert _parse_tool_payload(menu)["restaurant"]["id"] == "R001"
    finally:
        server.should_exit = True
        thread.join(timeout=5.0)
        await engine.dispose()
        ids = [uid for uid in (user_a_id, user_b_id) if uid is not None]
        await _cleanup_users(*ids)
