"""Genie conversational agent SSE and state inspection endpoints."""

import json
import uuid
from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.gemini_client import GeminiFlashClient, LLMClientProtocol
from app.agent.mcp_bridge import MCPToolBridge
from app.agent.orchestrator import get_or_create_conversation, stream_genie_turn
from app.auth.security import get_current_user
from app.db import get_db_session
from app.models.order import ConversationState
from app.models.user import User
from app.schemas.errors import AppError, ErrorCode
from app.schemas.genie import ConversationStateResponse, GenieChatRequest

router = APIRouter(prefix="/api/genie", tags=["genie"])
_bearer_scheme = HTTPBearer(auto_error=False)


def get_llm_client() -> LLMClientProtocol:
    """Dependency returning the configured LLM client (overridable in tests)."""
    return GeminiFlashClient()


def _format_sse(event: str, payload: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, default=str)}\n\n"


@router.post("/chat")
async def genie_chat(
    payload: GenieChatRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
    llm_client: Annotated[LLMClientProtocol, Depends(get_llm_client)],
) -> StreamingResponse:
    """Stream Genie agent thinking, MCP tool calls, authoritative cart sync, and final text."""
    if credentials is None or not credentials.credentials:
        raise AppError(ErrorCode.UNAUTHORIZED, "Missing Bearer authentication token.")

    state = await get_or_create_conversation(session, current_user, payload.conversation_id)
    conv_id = state.id
    user_id = current_user.id
    raw_token = credentials.credentials

    bridge = MCPToolBridge(allow_first_party_jwt=True)

    async def event_stream() -> AsyncGenerator[str, None]:
        async for event_name, event_data in stream_genie_turn(
            conversation_id=conv_id,
            user_id=user_id,
            bearer_token=raw_token,
            user_message=payload.message,
            llm_client=llm_client,
            mcp_bridge=bridge,
        ):
            yield _format_sse(event_name, event_data)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/conversations/{conversation_id}", response_model=ConversationStateResponse)
async def get_conversation(
    conversation_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> ConversationStateResponse:
    """Retrieve persisted server-side conversation state for the authenticated user."""
    state = await session.scalar(
        select(ConversationState).where(
            ConversationState.id == conversation_id,
            ConversationState.user_id == current_user.id,
        )
    )
    if state is None:
        raise AppError(
            ErrorCode.RESOURCE_NOT_FOUND,
            f"Conversation '{conversation_id}' not found.",
            details={"conversation_id": str(conversation_id)},
        )
    return ConversationStateResponse(
        conversation_id=state.id,
        active_cart_id=state.active_cart_id,
        pending_confirmation_id=state.pending_confirmation_id,
        last_previewed_cart_version=state.last_previewed_cart_version,
        extracted_constraints=dict(state.extracted_constraints or {}),
        messages=list(state.messages or []),
        updated_at=state.updated_at,
    )
