"""Genie conversation orchestrator driving Gemini Flash + authenticated MCP tools."""

import logging
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.gemini_client import LLMClientProtocol
from app.agent.mcp_bridge import MCPToolBridge
from app.agent.prompt import build_system_instruction
from app.db import AsyncSessionLocal, transactional
from app.models.order import ConversationState
from app.models.user import User
from app.schemas.errors import AppError, ErrorCode

logger = logging.getLogger("twiggy_genie.agent")

MAX_TOOL_ITERATIONS = 8
MAX_STORED_MESSAGES = 40


def _truncate_history(
    history: list[dict[str, Any]], max_messages: int = MAX_STORED_MESSAGES
) -> list[dict[str, Any]]:
    """Keep at most max_messages while snapping to a clean user text-turn boundary."""
    if len(history) <= max_messages:
        return history
    start = len(history) - max_messages
    while start < len(history):
        msg = history[start]
        parts = msg.get("parts", [])
        if msg.get("role") == "user" and parts and parts[0].get("type") == "text":
            return history[start:]
        start += 1
    return []


def _update_extracted_constraints(
    state: ConversationState,
    tool_name: str,
    arguments: dict[str, Any],
    result_data: dict[str, Any],
) -> None:
    """Persist structured search/order constraints so long chats never lose user preferences."""
    constraints = dict(state.extracted_constraints or {})
    if tool_name == "search_restaurants":
        for key in (
            "city",
            "cuisine",
            "query",
            "max_budget",
            "min_rating",
            "max_eta_minutes",
            "min_spice_level",
            "max_spice_level",
        ):
            val = arguments.get(key)
            if val is not None:
                constraints[key] = val
    elif tool_name == "preview_order" and arguments.get("request_budget") is not None:
        constraints["max_budget"] = arguments["request_budget"]
    elif tool_name in {"add_to_cart", "view_cart"} and result_data.get("restaurant_id"):
        constraints["active_restaurant_id"] = result_data["restaurant_id"]
    elif tool_name == "place_order" and result_data.get("order_id"):
        constraints["last_order_id"] = str(result_data["order_id"])
    state.extracted_constraints = constraints


def _compact_tool_result_for_llm(tool_name: str, data: dict[str, Any]) -> dict[str, Any]:
    """Trim redundant catalog lists in LLM context to control token bloat without altering UI/MCP payloads."""
    if tool_name != "search_restaurants":
        return data
    restaurants = data.get("restaurants")
    if not isinstance(restaurants, list):
        return data
    compacted_restaurants: list[dict[str, Any]] = []
    for rest in restaurants[:6]:
        if not isinstance(rest, dict):
            compacted_restaurants.append(rest)
            continue
        dishes = rest.get("matching_dishes")
        if isinstance(dishes, list) and len(dishes) > 5:
            item = dict(rest)
            item["matching_dishes"] = dishes[:5]
            item["matching_dishes_total"] = len(dishes)
            compacted_restaurants.append(item)
        else:
            compacted_restaurants.append(rest)
    compacted = dict(data)
    compacted["restaurants"] = compacted_restaurants
    if len(restaurants) > 6:
        compacted["restaurants_total"] = len(restaurants)
    return compacted


def _chunk_text(text: str, chunk_size: int = 36) -> list[str]:
    """Split final text into natural streaming deltas for SSE."""
    if not text:
        return []
    words = text.split(" ")
    chunks: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}" if current else word
        if len(candidate) >= chunk_size:
            chunks.append(candidate + " ")
            current = ""
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks


async def get_or_create_conversation(
    session: AsyncSession,
    user: User,
    conversation_id: uuid.UUID | None,
) -> ConversationState:
    """Load a user-owned ConversationState or initialize a new one."""
    if conversation_id is not None:
        state = await session.scalar(
            select(ConversationState).where(
                ConversationState.id == conversation_id,
                ConversationState.user_id == user.id,
            )
        )
        if state is None:
            raise AppError(
                ErrorCode.RESOURCE_NOT_FOUND,
                f"Conversation '{conversation_id}' not found.",
                details={"conversation_id": str(conversation_id)},
            )
        return state

    async with transactional(session):
        state = ConversationState(
            user_id=user.id,
            extracted_constraints={},
            messages=[],
            updated_at=datetime.now(UTC),
        )
        session.add(state)
        await session.flush()
    return state


async def stream_genie_turn(
    *,
    conversation_id: uuid.UUID,
    user_id: uuid.UUID,
    bearer_token: str,
    user_message: str,
    llm_client: LLMClientProtocol,
    mcp_bridge: MCPToolBridge | None = None,
) -> AsyncGenerator[tuple[str, dict[str, Any]], None]:
    """Execute one multi-step Genie turn and yield (event_name, json_payload) pairs."""
    bridge = mcp_bridge or MCPToolBridge()
    tool_schemas = await bridge.list_tool_schemas()

    yield ("session", {"conversation_id": str(conversation_id)})

    async with AsyncSessionLocal() as session:
        user = await session.scalar(select(User).where(User.id == user_id))
        state = await session.scalar(
            select(ConversationState).where(
                ConversationState.id == conversation_id,
                ConversationState.user_id == user_id,
            )
        )
        if user is None or state is None:
            yield (
                "error",
                {
                    "error_code": ErrorCode.RESOURCE_NOT_FOUND.value,
                    "message": "Conversation or user could not be loaded.",
                },
            )
            return

        history: list[dict[str, Any]] = list(state.messages or [])
        history.append({"role": "user", "parts": [{"type": "text", "text": user_message}]})

        total_input_tokens = 0
        total_output_tokens = 0
        tool_call_count = 0
        final_text = ""
        finish_reason = "stop"

        try:
            for _step in range(MAX_TOOL_ITERATIONS):
                system_instruction = build_system_instruction(user, state)
                turn = await llm_client.generate_turn(
                    system_instruction=system_instruction,
                    messages=history,
                    tool_schemas=tool_schemas,
                )
                total_input_tokens += turn.input_tokens
                total_output_tokens += turn.output_tokens

                if not turn.tool_calls:
                    final_text = turn.text or (
                        "I'm ready to help—please share what dish or cuisine you'd like to order."
                    )
                    history.append(
                        {"role": "model", "parts": [{"type": "text", "text": final_text}]}
                    )
                    finish_reason = "stop"
                    break

                model_parts: list[dict[str, Any]] = []
                if turn.text:
                    model_parts.append({"type": "text", "text": turn.text})
                for call in turn.tool_calls:
                    fc_part: dict[str, Any] = {
                        "type": "function_call",
                        "call_id": call.call_id,
                        "name": call.name,
                        "arguments": call.arguments,
                    }
                    if call.thought_signature:
                        fc_part["thought_signature"] = call.thought_signature
                    model_parts.append(fc_part)
                history.append({"role": "model", "parts": model_parts})

                response_parts: list[dict[str, Any]] = []
                for call in turn.tool_calls:
                    tool_call_count += 1
                    yield (
                        "tool_call",
                        {
                            "call_id": call.call_id,
                            "tool": call.name,
                            "arguments": call.arguments,
                        },
                    )
                    tool_out = await bridge.call_tool(bearer_token, call.name, call.arguments)
                    ok = bool(tool_out["ok"])
                    data = tool_out["data"]
                    yield (
                        "tool_result",
                        {
                            "call_id": call.call_id,
                            "tool": call.name,
                            "ok": ok,
                            "data": data,
                        },
                    )

                    # Sync authoritative backend state & emit specialized UI sync events
                    if ok:
                        _update_extracted_constraints(state, call.name, call.arguments, data)
                        if call.name in {"add_to_cart", "view_cart"}:
                            cart_id_raw = data.get("cart_id")
                            state.active_cart_id = (
                                uuid.UUID(str(cart_id_raw)) if cart_id_raw else None
                            )
                            if call.name == "add_to_cart":
                                state.pending_confirmation_id = None
                                state.last_previewed_cart_version = None
                            yield ("cart_sync", data)
                        elif call.name == "preview_order":
                            conf_raw = data.get("confirmation_id")
                            state.pending_confirmation_id = (
                                uuid.UUID(str(conf_raw)) if conf_raw else None
                            )
                            state.last_previewed_cart_version = data.get("cart_version")
                            yield ("confirmation_required", data)
                        elif call.name == "place_order":
                            state.pending_confirmation_id = None
                            state.last_previewed_cart_version = None
                            refreshed_cart = await bridge.call_tool(bearer_token, "view_cart", {})
                            if refreshed_cart["ok"]:
                                yield ("cart_sync", refreshed_cart["data"])

                    response_parts.append(
                        {
                            "type": "function_response",
                            "call_id": call.call_id,
                            "name": call.name,
                            "response": {
                                "ok": ok,
                                "result": _compact_tool_result_for_llm(call.name, data) if ok else data,
                            },
                        }
                    )

                history.append({"role": "user", "parts": response_parts})
            else:
                finish_reason = "max_iterations"
                final_text = (
                    "I reached the tool-step limit while processing your request. "
                    "Please clarify or let me know how you would like to proceed."
                )
                history.append(
                    {"role": "model", "parts": [{"type": "text", "text": final_text}]}
                )

            async with transactional(session):
                state.messages = _truncate_history(history, MAX_STORED_MESSAGES)
                state.updated_at = datetime.now(UTC)

            for chunk in _chunk_text(final_text):
                yield ("token", {"delta": chunk})

            yield (
                "done",
                {
                    "conversation_id": str(conversation_id),
                    "finish_reason": finish_reason,
                    "tool_calls": tool_call_count,
                    "usage": {
                        "input_tokens": total_input_tokens,
                        "output_tokens": total_output_tokens,
                    },
                },
            )
        except AppError as exc:
            logger.warning(
                "genie_turn_app_error",
                extra={
                    "user_id": str(user_id),
                    "error_code": exc.error_code.value,
                },
            )
            yield (
                "error",
                {
                    "error_code": exc.error_code.value,
                    "message": exc.message,
                    "details": exc.details,
                },
            )
        except Exception as exc:
            logger.exception("genie_turn_unhandled_error", exc_info=exc)
            yield (
                "error",
                {
                    "error_code": ErrorCode.INTERNAL_ERROR.value,
                    "message": "An unexpected error occurred while running Genie.",
                },
            )
