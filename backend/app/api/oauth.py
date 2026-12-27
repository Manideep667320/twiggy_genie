"""REST endpoints backing the Twiggy OAuth 2.1 consent screen and connected apps."""

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Depends
from mcp.server.auth.provider import construct_redirect_uri
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.config import settings
from app.db import get_db_session
from app.mcp.oauth_provider import hash_secret
from app.models.oauth import (
    OAuthAuthorizationCode,
    OAuthClient,
    OAuthPendingRequest,
    OAuthToken,
)
from app.models.user import User
from app.schemas.errors import AppError, ErrorCode

router = APIRouter(prefix="/api/oauth", tags=["oauth"])


class OAuthConsentRequestView(BaseModel):
    """Non-sensitive authorization request details shown on the consent UI."""

    request_id: uuid.UUID
    client_id: str
    client_name: str
    redirect_host: str
    scopes: list[str]
    resource: str | None
    expires_at: datetime


class OAuthDecisionPayload(BaseModel):
    """Explicit user decision submitted from the consent UI."""

    decision: Literal["approve", "deny"]


class OAuthDecisionResponse(BaseModel):
    """Redirect URL returning control to the requesting MCP agent."""

    redirect_to: str


class OAuthConnectionSummary(BaseModel):
    """Active OAuth client connection for the authenticated user."""

    client_id: str
    client_name: str
    scopes: list[str]
    connected_at: datetime
    active_tokens: int


class OAuthRevokeResponse(BaseModel):
    """Confirmation after revoking an agent's access."""

    client_id: str
    revoked_tokens: int


def _client_display_name(metadata: dict, client_id: str) -> str:
    name = metadata.get("client_name")
    if isinstance(name, str) and name.strip():
        return name.strip()
    return f"MCP Client ({client_id[:8]})"


def _redirect_display_host(redirect_uri: str) -> str:
    parsed = urlparse(redirect_uri)
    if parsed.scheme in {"http", "https"}:
        return f"{parsed.scheme}://{parsed.netloc}"
    return f"{parsed.scheme}://{parsed.netloc}{parsed.path}"


@router.get("/requests/{request_id}", response_model=OAuthConsentRequestView)
async def get_pending_oauth_request(
    request_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> OAuthConsentRequestView:
    """Fetch pending OAuth consent details for display before/after sign-in."""
    now = datetime.now(UTC)
    row = await session.get(OAuthPendingRequest, request_id)
    if row is None:
        raise AppError(
            ErrorCode.RESOURCE_NOT_FOUND,
            "Authorization request was not found.",
            status_code=404,
        )
    if row.consumed_at is not None or row.expires_at <= now:
        raise AppError(
            ErrorCode.CONFIRMATION_EXPIRED,
            "This authorization request has expired or has already been used.",
            status_code=410,
        )
    client = await session.get(OAuthClient, row.client_id)
    metadata = client.client_metadata if client else {}
    return OAuthConsentRequestView(
        request_id=row.id,
        client_id=row.client_id,
        client_name=_client_display_name(metadata, row.client_id),
        redirect_host=_redirect_display_host(row.redirect_uri),
        scopes=list(row.scopes),
        resource=row.resource,
        expires_at=row.expires_at,
    )


@router.post("/requests/{request_id}/decision", response_model=OAuthDecisionResponse)
async def submit_oauth_decision(
    request_id: uuid.UUID,
    payload: OAuthDecisionPayload,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> OAuthDecisionResponse:
    """Atomically approve or deny a pending OAuth request for the signed-in user."""
    now = datetime.now(UTC)

    pending = await session.scalar(
        update(OAuthPendingRequest)
        .where(
            OAuthPendingRequest.id == request_id,
            OAuthPendingRequest.consumed_at.is_(None),
            OAuthPendingRequest.expires_at > now,
        )
        .values(consumed_at=now)
        .returning(OAuthPendingRequest)
    )
    if pending is None:
        await session.rollback()
        raise AppError(
            ErrorCode.CONFIRMATION_EXPIRED,
            "This authorization request is invalid, expired, or already handled.",
            status_code=410,
        )

    if payload.decision == "deny":
        await session.commit()
        params: dict[str, str] = {
            "error": "access_denied",
            "error_description": "The user denied the authorization request.",
        }
        if pending.state:
            params["state"] = pending.state
        return OAuthDecisionResponse(
            redirect_to=construct_redirect_uri(pending.redirect_uri, **params)
        )

    raw_code = secrets.token_urlsafe(32)
    code_expires = now + timedelta(seconds=settings.oauth_auth_code_ttl_seconds)
    session.add(
        OAuthAuthorizationCode(
            code_hash=hash_secret(raw_code),
            client_id=pending.client_id,
            user_id=current_user.id,
            redirect_uri=pending.redirect_uri,
            redirect_uri_provided_explicitly=pending.redirect_uri_provided_explicitly,
            scopes=list(pending.scopes),
            code_challenge=pending.code_challenge,
            resource=pending.resource,
            expires_at=code_expires,
        )
    )
    await session.commit()

    redirect_params: dict[str, str] = {"code": raw_code}
    if pending.state:
        redirect_params["state"] = pending.state
    return OAuthDecisionResponse(
        redirect_to=construct_redirect_uri(pending.redirect_uri, **redirect_params)
    )


@router.get("/connections", response_model=list[OAuthConnectionSummary])
async def list_connected_apps(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> list[OAuthConnectionSummary]:
    """List MCP agents currently holding active OAuth tokens for this user."""
    now = datetime.now(UTC)
    stmt = (
        select(
            OAuthToken.client_id,
            OAuthClient.client_metadata,
            OAuthToken.scopes,
            OAuthToken.created_at,
        )
        .join(OAuthClient, OAuthClient.client_id == OAuthToken.client_id)
        .where(
            OAuthToken.user_id == current_user.id,
            OAuthToken.revoked_at.is_(None),
            OAuthToken.expires_at > now,
        )
        .order_by(OAuthToken.created_at.desc())
    )
    rows = (await session.execute(stmt)).all()
    grouped: dict[str, OAuthConnectionSummary] = {}
    for client_id, metadata, scopes, created_at in rows:
        if client_id not in grouped:
            grouped[client_id] = OAuthConnectionSummary(
                client_id=client_id,
                client_name=_client_display_name(metadata or {}, client_id),
                scopes=list(scopes or ["mcp:tools"]),
                connected_at=created_at,
                active_tokens=1,
            )
        else:
            existing = grouped[client_id]
            existing.active_tokens += 1
            existing.connected_at = min(existing.connected_at, created_at)
    return list(grouped.values())


@router.delete("/connections/{client_id}", response_model=OAuthRevokeResponse)
async def revoke_connected_app(
    client_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> OAuthRevokeResponse:
    """Revoke all active OAuth access and refresh tokens for a connected agent."""
    now = datetime.now(UTC)
    result = await session.execute(
        update(OAuthToken)
        .where(
            OAuthToken.user_id == current_user.id,
            OAuthToken.client_id == client_id,
            OAuthToken.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    await session.commit()
    return OAuthRevokeResponse(client_id=client_id, revoked_tokens=result.rowcount or 0)
