"""MCP Bearer token verifier and authenticated user resolution."""

import uuid

import jwt
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.mcpserver.exceptions import ToolError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import AsyncSessionLocal
from app.models.user import User


class TwiggyTokenVerifier(TokenVerifier):
    """Verify JWT bearer tokens against Twiggy Genie's signing key and users table."""

    async def verify_token(self, token: str) -> AccessToken | None:
        try:
            payload = jwt.decode(
                token,
                settings.jwt_secret,
                algorithms=[settings.jwt_algorithm],
                options={"require": ["sub", "exp"]},
            )
            user_id = uuid.UUID(payload["sub"])
            exp = int(payload["exp"])
        except (jwt.PyJWTError, KeyError, ValueError, TypeError):
            return None

        async with AsyncSessionLocal() as session:
            exists = await session.scalar(select(User.id).where(User.id == user_id))
            if exists is None:
                return None

        return AccessToken(
            token=token,
            client_id="twiggy-mcp-client",
            scopes=["mcp:tools"],
            expires_at=exp,
            subject=str(user_id),
            claims={"is_eval": bool(payload.get("is_eval", False))},
        )


async def resolve_authenticated_user(session: AsyncSession) -> User:
    """Resolve current User strictly from the verified MCP AccessToken."""
    access_token = get_access_token()
    if access_token is None or not access_token.subject:
        raise ToolError(
            '{"error_code":"UNAUTHORIZED","message":"Missing authenticated bearer token."}'
        )
    try:
        user_id = uuid.UUID(access_token.subject)
    except ValueError as exc:
        raise ToolError(
            '{"error_code":"UNAUTHORIZED","message":"Invalid authenticated subject."}'
        ) from exc

    user = await session.scalar(select(User).where(User.id == user_id))
    if user is None:
        raise ToolError(
            '{"error_code":"UNAUTHORIZED","message":"Authenticated user does not exist."}'
        )
    return user
