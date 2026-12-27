"""Password hashing, JWT issuance/verification, and Bearer auth dependency."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_db_session
from app.models.user import User
from app.schemas.errors import AppError, ErrorCode

_password_hasher = PasswordHash.recommended()
_bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2."""
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against its Argon2 hash."""
    return _password_hasher.verify(password, password_hash)


def create_access_token(user_id: uuid.UUID, *, is_eval: bool = False) -> str:
    """Mint a signed JWT bound to a specific user ID."""
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "is_eval": is_eval,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_expire_minutes)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> uuid.UUID:
    """Decode and validate a JWT bearer token, returning the user UUID."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp"]},
        )
        return uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise AppError(
            ErrorCode.UNAUTHORIZED,
            "Invalid or expired authentication token.",
        ) from exc


async def resolve_user_from_token(token: str, session: AsyncSession) -> User:
    """Resolve an authenticated User row from a raw JWT bearer token."""
    user_id = decode_access_token(token)
    user = await session.scalar(select(User).where(User.id == user_id))
    if user is None:
        raise AppError(ErrorCode.UNAUTHORIZED, "Authenticated user does not exist.")
    return user


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> User:
    """FastAPI dependency extracting and verifying the Bearer JWT token."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise AppError(ErrorCode.UNAUTHORIZED, "Missing Bearer authentication token.")
    user = await resolve_user_from_token(credentials.credentials, session)
    request.state.user_id = str(user.id)
    return user
