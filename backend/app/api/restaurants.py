"""Authenticated restaurant search and menu retrieval endpoints."""

from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.db import get_db_session
from app.models.user import User
from app.schemas.commerce import MenuResponse, RestaurantSearchResponse
from app.services.catalog_service import get_restaurant_menu, search_restaurants

router = APIRouter(prefix="/api/restaurants", tags=["restaurants"])


@router.get("", response_model=RestaurantSearchResponse)
async def list_restaurants(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
    city: str | None = None,
    cuisine: str | None = None,
    query: str | None = None,
    max_price: Annotated[Decimal | None, Query(gt=0)] = None,
    min_rating: Annotated[Decimal | None, Query(ge=0, le=5)] = None,
    max_eta: Annotated[int | None, Query(ge=1, le=180)] = None,
    min_spice_level: Annotated[int | None, Query(ge=0, le=5)] = None,
    max_spice_level: Annotated[int | None, Query(ge=0, le=5)] = None,
    include_closed: bool = False,
    limit: Annotated[int, Query(ge=1, le=30)] = 10,
) -> RestaurantSearchResponse:
    """Search restaurants and compliant dishes using user profile and query filters."""
    return await search_restaurants(
        session,
        current_user,
        city=city,
        cuisine=cuisine,
        query=query,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta,
        min_spice_level=min_spice_level,
        max_spice_level=max_spice_level,
        include_closed=include_closed,
        limit=limit,
    )


@router.get("/{restaurant_id}/menu", response_model=MenuResponse)
async def fetch_menu(
    restaurant_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
    only_compliant: bool = True,
) -> MenuResponse:
    """Retrieve a restaurant menu with per-dish safety compliance annotations."""
    return await get_restaurant_menu(
        session,
        current_user,
        restaurant_id,
        only_compliant=only_compliant,
    )
