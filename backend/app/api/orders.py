"""Authenticated order preview, placement, tracking, and cancellation REST endpoints."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.db import get_db_session
from app.models.user import User
from app.schemas.cart_order import (
    CancelOrderRequest,
    CancelOrderResponse,
    OrderDetailResponse,
    PlaceOrderRequest,
    PlaceOrderResponse,
    PreviewOrderRequest,
    PreviewOrderResponse,
)
from app.services.order_service import (
    cancel_order,
    list_orders,
    place_order,
    preview_order,
    track_order,
)

router = APIRouter(prefix="/api/orders", tags=["orders"])


@router.post("/preview", response_model=PreviewOrderResponse)
async def preview(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
    payload: PreviewOrderRequest | None = None,
) -> PreviewOrderResponse:
    """Validate active cart and generate a cart-bound confirmation ID."""
    request_budget = payload.request_budget if payload else None
    return await preview_order(session, current_user, request_budget=request_budget)


@router.post("", response_model=PlaceOrderResponse, status_code=201)
async def place(
    payload: PlaceOrderRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> PlaceOrderResponse:
    """Atomically consume a valid confirmation ID and place an order."""
    return await place_order(session, current_user, payload)


@router.get("", response_model=list[OrderDetailResponse])
async def get_orders(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> list[OrderDetailResponse]:
    """List orders belonging to the authenticated user."""
    return await list_orders(session, current_user)


@router.get("/{order_id}", response_model=OrderDetailResponse)
async def get_order(
    order_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> OrderDetailResponse:
    """Track a specific order belonging to the authenticated user."""
    return await track_order(session, current_user, order_id)


@router.post("/{order_id}/cancel", response_model=CancelOrderResponse)
async def cancel(
    order_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
    payload: CancelOrderRequest | None = None,
) -> CancelOrderResponse:
    """Cancel an order when in PLACED or ACCEPTED state."""
    reason = payload.reason if payload else None
    return await cancel_order(session, current_user, order_id, reason=reason)
