"""Evaluation token provisioning endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.service import create_eval_user_and_token
from app.config import settings
from app.db import get_db_session
from app.schemas.auth import EvalTokenRequest, EvalTokenResponse
from app.schemas.errors import AppError, ErrorCode

router = APIRouter(prefix="/api/eval", tags=["evaluation"])


@router.post("/token", response_model=EvalTokenResponse)
async def mint_eval_token(
    payload: EvalTokenRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> EvalTokenResponse:
    """Create a fresh isolated evaluation user and return an MCP/API bearer token."""
    if not settings.eval_token_endpoint_enabled:
        raise AppError(
            ErrorCode.RESOURCE_NOT_FOUND,
            "Evaluation token endpoint is disabled in this environment.",
            status_code=404,
        )
    token = await create_eval_user_and_token(payload, session)
    return EvalTokenResponse(token=token)
