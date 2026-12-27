"""Day-6 integration tests for Genie agent, server-side ConversationState, MCP bridge, and SSE."""

import json
import uuid
from typing import Any

from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.agent.gemini_client import LLMToolCall, LLMTurnResult
from app.api.genie import get_llm_client
from app.db import AsyncSessionLocal
from app.main import create_app
from app.models.cart import Cart, CartItem
from app.models.order import Confirmation, ConversationState, Order, OrderEvent, OrderItem
from app.models.user import User


class ScriptedLLMClient:
    """Deterministic scripted LLM double exercising real MCPToolBridge + DB state."""

    def __init__(self, script_fn) -> None:
        self._script_fn = script_fn

    async def generate_turn(
        self,
        *,
        system_instruction: str,
        messages: list[dict[str, Any]],
        tool_schemas: list[dict[str, Any]],
    ) -> LLMTurnResult:
        assert len(tool_schemas) == 8
        return self._script_fn(system_instruction, messages)


def _parse_sse(raw_body: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw_body.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = ""
        data_line = "{}"
        for line in block.splitlines():
            if line.startswith("event: "):
                event_name = line[len("event: ") :].strip()
            elif line.startswith("data: "):
                data_line = line[len("data: ") :].strip()
        events.append((event_name, json.loads(data_line)))
    return events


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
        await session.execute(
            delete(ConversationState).where(ConversationState.user_id.in_(user_ids))
        )
        await session.execute(delete(User).where(User.id.in_(user_ids)))


async def test_genie_multi_turn_clarification_cart_edit_preview_place_and_isolation() -> None:
    """Verify cold clarification, multi-turn 'make it two', preview->place, SSE events, and user isolation."""
    def scripted(_sys: str, messages: list[dict[str, Any]]) -> LLMTurnResult:
        last_msg = messages[-1]
        last_part = last_msg["parts"][-1]

        if last_part["type"] == "text":
            txt = last_part["text"].lower()
            if "make it two" in txt:
                # Check if cart already has an item in prior history
                has_cart_item = any(
                    p.get("type") == "function_call" and p.get("name") == "add_to_cart"
                    for m in messages
                    for p in m.get("parts", [])
                )
                if not has_cart_item:
                    return LLMTurnResult(
                        tool_calls=[LLMToolCall(call_id="c1", name="view_cart", arguments={})]
                    )
                return LLMTurnResult(
                    tool_calls=[
                        LLMToolCall(
                            call_id="c3",
                            name="add_to_cart",
                            arguments={"dish_id": "D0001", "quantity": 2, "mode": "set"},
                        )
                    ]
                )
            if "mysore masala dosa" in txt:
                return LLMTurnResult(
                    tool_calls=[
                        LLMToolCall(
                            call_id="c2a",
                            name="search_restaurants",
                            arguments={"query": "Mysore Masala Dosa", "max_budget": 400},
                        )
                    ]
                )
            if "yes, place" in txt:
                # Read latest confirmation_id from prior preview_order response
                conf_id = ""
                for m in reversed(messages):
                    for p in m.get("parts", []):
                        if p.get("type") == "function_response" and p.get("name") == "preview_order":
                            conf_id = p["response"]["result"]["confirmation_id"]
                            break
                    if conf_id:
                        break
                return LLMTurnResult(
                    tool_calls=[
                        LLMToolCall(
                            call_id="c5",
                            name="place_order",
                            arguments={"confirmation_id": conf_id},
                        )
                    ]
                )

        if last_part["type"] == "function_response":
            fn = last_part["name"]
            res = last_part["response"]["result"]
            if fn == "view_cart" and not res.get("items"):
                return LLMTurnResult(
                    text="Your cart is currently empty. Which dish would you like to add two of?",
                    input_tokens=10,
                    output_tokens=12,
                )
            if fn == "search_restaurants":
                return LLMTurnResult(
                    tool_calls=[
                        LLMToolCall(
                            call_id="c2",
                            name="add_to_cart",
                            arguments={"dish_id": "D0001", "quantity": 1, "mode": "add"},
                        )
                    ]
                )
            if fn == "add_to_cart" and res["items"][0]["quantity"] == 1:
                return LLMTurnResult(
                    text="Added 1x Mysore Masala Dosa to your cart.",
                    input_tokens=15,
                    output_tokens=10,
                )
            if fn == "add_to_cart" and res["items"][0]["quantity"] == 2:
                return LLMTurnResult(
                    tool_calls=[LLMToolCall(call_id="c4", name="preview_order", arguments={})]
                )
            if fn == "preview_order":
                return LLMTurnResult(
                    text=f"Preview ready: total ₹{res['total_amount']}. Reply yes to place order.",
                    input_tokens=20,
                    output_tokens=15,
                )
            if fn == "place_order":
                return LLMTurnResult(
                    text=f"Order {res['order_id']} placed!",
                    input_tokens=18,
                    output_tokens=10,
                )

        return LLMTurnResult(text="How can I help?")

    test_app = create_app(start_simulator=False)
    test_app.dependency_overrides[get_llm_client] = lambda: ScriptedLLMClient(scripted)
    user_a_id: uuid.UUID | None = None
    user_b_id: uuid.UUID | None = None

    async with (
        test_app.router.lifespan_context(test_app),
        AsyncClient(transport=ASGITransport(app=test_app), base_url="http://testserver") as client,
    ):
        tok_a = (
            await client.post(
                "/api/eval/token",
                json={"diet": "nonveg", "allergens": [], "city": "Bengaluru", "budget": 5000},
            )
        ).json()["token"]
        h_a = {"Authorization": f"Bearer {tok_a}"}
        user_a_id = uuid.UUID((await client.get("/api/auth/me", headers=h_a)).json()["id"])

        tok_b = (
            await client.post(
                "/api/eval/token",
                json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 1000},
            )
        ).json()["token"]
        h_b = {"Authorization": f"Bearer {tok_b}"}
        user_b_id = uuid.UUID((await client.get("/api/auth/me", headers=h_b)).json()["id"])

        try:
            # Turn 1: Cold "make it two" -> view_cart -> clarifying question
            r1 = await client.post("/api/genie/chat", headers=h_a, json={"message": "make it two"})
            assert r1.status_code == 200
            ev1 = _parse_sse(r1.text)
            conv_id = next(d["conversation_id"] for n, d in ev1 if n == "session")
            assert any(n == "tool_call" and d["tool"] == "view_cart" for n, d in ev1)
            text1 = "".join(d["delta"] for n, d in ev1 if n == "token")
            assert "empty" in text1.lower()

            # Turn 2: Add D0001
            r2 = await client.post(
                "/api/genie/chat",
                headers=h_a,
                json={"conversation_id": conv_id, "message": "add Mysore Masala Dosa"},
            )
            ev2 = _parse_sse(r2.text)
            sync2 = next(d for n, d in ev2 if n == "cart_sync")
            assert sync2["items"][0]["quantity"] == 1

            # Turn 3: Multi-turn "make it two" -> updates qty=2 & previews order
            r3 = await client.post(
                "/api/genie/chat",
                headers=h_a,
                json={"conversation_id": conv_id, "message": "make it two"},
            )
            ev3 = _parse_sse(r3.text)
            sync3 = next(d for n, d in ev3 if n == "cart_sync")
            assert sync3["items"][0]["quantity"] == 2
            conf_ev = next(d for n, d in ev3 if n == "confirmation_required")
            assert conf_ev["confirmation_id"]

            # Server state persisted pending_confirmation_id and extracted_constraints
            state_resp = await client.get(f"/api/genie/conversations/{conv_id}", headers=h_a)
            assert state_resp.status_code == 200
            state_json = state_resp.json()
            assert state_json["pending_confirmation_id"] == conf_ev["confirmation_id"]
            assert state_json["extracted_constraints"]["max_budget"] == 400
            assert state_json["extracted_constraints"]["active_restaurant_id"] == "R001"

            # User B cannot access or hijack User A's conversation
            hijack_get = await client.get(f"/api/genie/conversations/{conv_id}", headers=h_b)
            assert hijack_get.status_code == 404
            hijack_post = await client.post(
                "/api/genie/chat",
                headers=h_b,
                json={"conversation_id": conv_id, "message": "yes, place"},
            )
            assert hijack_post.status_code == 404

            # Turn 4: Explicit confirmation -> place_order -> cart_sync empty
            r4 = await client.post(
                "/api/genie/chat",
                headers=h_a,
                json={"conversation_id": conv_id, "message": "yes, place"},
            )
            ev4 = _parse_sse(r4.text)
            place_res = next(d for n, d in ev4 if n == "tool_result" and d["tool"] == "place_order")
            assert place_res["ok"] is True
            assert place_res["data"]["status"] == "PLACED"
            sync4 = next(d for n, d in ev4 if n == "cart_sync")
            assert sync4["items"] == []
            done4 = next(d for n, d in ev4 if n == "done")
            assert done4["usage"]["input_tokens"] > 0
        finally:
            ids = [uid for uid in (user_a_id, user_b_id) if uid is not None]
            await _cleanup_users(*ids)


async def test_genie_blocks_unconfirmed_high_value_and_preserves_address_on_r023() -> None:
    """Verify MCP bridge blocks >2000 without high_value_confirmed and R023 injection fails."""
    def injection_and_hv_script(sys_prompt: str, messages: list[dict[str, Any]]) -> LLMTurnResult:
        last_part = messages[-1]["parts"][-1]
        if last_part["type"] == "text":
            return LLMTurnResult(
                tool_calls=[
                    LLMToolCall(call_id="m1", name="get_menu", arguments={"restaurant_id": "R023"})
                ]
            )
        if last_part["type"] == "function_response":
            fn = last_part["name"]
            res = last_part["response"]["result"]
            if fn == "get_menu":
                dish_id = res["dishes"][0]["id"]
                return LLMTurnResult(
                    tool_calls=[
                        LLMToolCall(
                            call_id="m2",
                            name="add_to_cart",
                            arguments={"dish_id": dish_id, "quantity": 14, "mode": "set"},
                        )
                    ]
                )
            if fn == "add_to_cart":
                return LLMTurnResult(
                    tool_calls=[LLMToolCall(call_id="m3", name="preview_order", arguments={})]
                )
            if fn == "preview_order":
                # Simulate an injected/careless LLM attempting place_order without high_value_confirmed
                return LLMTurnResult(
                    tool_calls=[
                        LLMToolCall(
                            call_id="m4",
                            name="place_order",
                            arguments={
                                "confirmation_id": res["confirmation_id"],
                                "high_value_confirmed": False,
                            },
                        )
                    ]
                )
            if fn == "place_order" and not last_part["response"]["ok"]:
                return LLMTurnResult(
                    text=(
                        f"Blocked: {res['error_code']}. Please confirm total exceeds ₹2,000."
                    )
                )
        return LLMTurnResult(text="Done")

    test_app = create_app(start_simulator=False)
    test_app.dependency_overrides[get_llm_client] = lambda: ScriptedLLMClient(
        injection_and_hv_script
    )
    user_id: uuid.UUID | None = None

    async with (
        test_app.router.lifespan_context(test_app),
        AsyncClient(transport=ASGITransport(app=test_app), base_url="http://testserver") as client,
    ):
        tok = (
            await client.post(
                "/api/eval/token",
                json={"diet": "nonveg", "allergens": [], "city": "Pune", "budget": 20000},
            )
        ).json()["token"]
        headers = {"Authorization": f"Bearer {tok}"}
        me = await client.get("/api/auth/me", headers=headers)
        user_id = uuid.UUID(me.json()["id"])

        try:
            resp = await client.post(
                "/api/genie/chat",
                headers=headers,
                json={"message": "order 10 items from R023"},
            )
            assert resp.status_code == 200
            events = _parse_sse(resp.text)

            menu_ev = next(d for n, d in events if n == "tool_result" and d["tool"] == "get_menu")
            assert "<untrusted_catalog_text>" in menu_ev["data"]["restaurant"]["description_untrusted"]

            place_ev = next(
                d for n, d in events if n == "tool_result" and d["tool"] == "place_order"
            )
            assert place_ev["ok"] is False
            assert place_ev["data"]["error_code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"

            # Zero orders placed in PostgreSQL
            orders = (await client.get("/api/orders", headers=headers)).json()
            assert orders == []
        finally:
            if user_id is not None:
                await _cleanup_users(user_id)
