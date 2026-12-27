"""Genie chat request and conversation state schemas."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class GenieChatRequest(BaseModel):
    """Input payload for POST /api/genie/chat."""

    conversation_id: uuid.UUID | None = None
    message: str = Field(min_length=1, max_length=2000)


class ConversationStateResponse(BaseModel):
    """Persisted server-side conversation state summary."""

    conversation_id: uuid.UUID
    active_cart_id: uuid.UUID | None
    pending_confirmation_id: uuid.UUID | None
    last_previewed_cart_version: int | None
    extracted_constraints: dict[str, Any]
    messages: list[dict[str, Any]]
    updated_at: datetime
