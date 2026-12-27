"""Authentication and profile endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.auth.service import (
    authenticate_user,
    register_user,
    to_user_profile,
    update_user_profile,
)
from app.db import get_db_session
from app.models.user import User
from app.schemas.auth import (
    AuthTokenResponse,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    UserProfileResponse,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=AuthTokenResponse, status_code=201)
async def register(
    payload: RegisterRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> AuthTokenResponse:
    """Register a new user account."""
    return await register_user(payload, session)


@router.post("/login", response_model=AuthTokenResponse)
async def login(
    payload: LoginRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> AuthTokenResponse:
    """Authenticate with email and password."""
    return await authenticate_user(payload, session)


@router.get("/me", response_model=UserProfileResponse)
async def get_me(
    current_user: Annotated[User, Depends(get_current_user)],
) -> UserProfileResponse:
    """Return the authenticated user's profile."""
    return to_user_profile(current_user)


@router.patch("/profile", response_model=UserProfileResponse)
async def patch_profile(
    payload: ProfileUpdateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> UserProfileResponse:
    """Update city, address, diet, allergens, or default budget."""
    return await update_user_profile(current_user, payload, session)
