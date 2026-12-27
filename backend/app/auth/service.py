"""Authentication and user profile service functions."""

import secrets
import uuid
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.city_defaults import get_city_default
from app.auth.security import create_access_token, hash_password, verify_password
from app.models.order import Confirmation
from app.models.user import User
from app.schemas.auth import (
    AuthTokenResponse,
    EvalTokenRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    UserProfileResponse,
)
from app.schemas.errors import AppError, ErrorCode


def to_user_profile(user: User) -> UserProfileResponse:
    """Map User ORM model to public response schema."""
    return UserProfileResponse(
        id=user.id,
        email=user.email,
        is_eval_user=user.is_eval_user,
        city=user.city,
        address=user.address,
        diet=user.diet,
        allergens=list(user.allergens or []),
        default_budget=user.default_budget,
    )


async def register_user(payload: RegisterRequest, session: AsyncSession) -> AuthTokenResponse:
    """Create a new user account and return an access token."""
    existing = await session.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        raise AppError(
            ErrorCode.VALIDATION_ERROR,
            "An account with this email already exists.",
            details={"email": payload.email},
            status_code=409,
        )

    city_default = get_city_default(payload.city)
    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        is_eval_user=False,
        city=payload.city,
        address=payload.address,
        latitude=city_default.latitude,
        longitude=city_default.longitude,
        diet=payload.diet.value,
        allergens=payload.allergens,
        default_budget=payload.default_budget,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)

    token = create_access_token(user.id, is_eval=False)
    return AuthTokenResponse(token=token, user=to_user_profile(user))


async def authenticate_user(payload: LoginRequest, session: AsyncSession) -> AuthTokenResponse:
    """Authenticate an existing email/password user."""
    user = await session.scalar(select(User).where(User.email == payload.email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError(ErrorCode.UNAUTHORIZED, "Invalid email or password.")

    token = create_access_token(user.id, is_eval=user.is_eval_user)
    return AuthTokenResponse(token=token, user=to_user_profile(user))


async def create_eval_user_and_token(payload: EvalTokenRequest, session: AsyncSession) -> str:
    """Provision an isolated evaluation user with city defaults and mint a bearer token."""
    user_id = uuid.uuid4()
    city_default = get_city_default(payload.city)
    user = User(
        id=user_id,
        email=f"eval_{user_id}@eval.twiggy.local",
        password_hash=hash_password(secrets.token_urlsafe(32)),
        is_eval_user=True,
        city=payload.city,
        address=city_default.address,
        latitude=city_default.latitude,
        longitude=city_default.longitude,
        diet=payload.diet.value,
        allergens=payload.allergens,
        default_budget=payload.budget,
    )
    session.add(user)
    await session.commit()
    return create_access_token(user.id, is_eval=True)


async def update_user_profile(
    user: User, payload: ProfileUpdateRequest, session: AsyncSession
) -> UserProfileResponse:
    """Update profile constraints and invalidate pending unconsumed confirmations if safety changed."""
    safety_or_budget_changed = False

    if payload.city is not None and payload.city != user.city:
        user.city = payload.city
        city_default = get_city_default(payload.city)
        user.latitude = city_default.latitude
        user.longitude = city_default.longitude
    if payload.address is not None:
        user.address = payload.address
    if payload.diet is not None and payload.diet.value != user.diet:
        user.diet = payload.diet.value
        safety_or_budget_changed = True
    if payload.allergens is not None and payload.allergens != list(user.allergens or []):
        user.allergens = payload.allergens
        safety_or_budget_changed = True
    if "default_budget" in payload.model_fields_set and payload.default_budget != user.default_budget:
        user.default_budget = payload.default_budget
        safety_or_budget_changed = True

    user.updated_at = datetime.now(UTC)

    if safety_or_budget_changed:
        # Expire unconsumed confirmations immediately so stale previews cannot bypass updated safety rules.
        await session.execute(
            update(Confirmation)
            .where(Confirmation.user_id == user.id, Confirmation.consumed_at.is_(None))
            .values(expires_at=datetime.now(UTC))
        )

    await session.commit()
    await session.refresh(user)
    return to_user_profile(user)
