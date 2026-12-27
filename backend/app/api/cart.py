"""Authenticated shopping cart REST endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.db import get_db_session
from app.models.user import User
from app.schemas.cart_order import CartMutateRequest, CartView
from app.services.cart_service import clear_cart, mutate_cart, view_cart

router = APIRouter(prefix="/api/cart", tags=["cart"])


@router.get("", response_model=CartView)
async def get_cart(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> CartView:
    """Return the authenticated user's active cart."""
    return await view_cart(session, current_user)


@router.post("/items", response_model=CartView)
async def add_or_update_cart_item(
    payload: CartMutateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> CartView:
    """Add, set quantity, or remove a dish with deterministic safety validation."""
    return await mutate_cart(session, current_user, payload)


@router.delete("", response_model=CartView)
async def delete_cart(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> CartView:
    """Clear the authenticated user's active cart."""
    return await clear_cart(session, current_user)
