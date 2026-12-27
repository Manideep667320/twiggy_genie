"""PostgreSQL-backed OAuth 2.1 Authorization Server provider for MCP."""

import base64
import hashlib
import logging
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import urlparse

import jwt
from cryptography.fernet import Fernet, InvalidToken
from mcp.server.auth.provider import (
    AccessToken,
    AuthorizationCode,
    AuthorizationParams,
    AuthorizeError,
    OAuthAuthorizationServerProvider,
    RefreshToken,
    RegistrationError,
    TokenError,
)
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken
from pydantic import AnyHttpUrl, AnyUrl, ValidationError
from sqlalchemy import select, update

from app.config import settings
from app.db import AsyncSessionLocal
from app.models.oauth import (
    OAuthAuthorizationCode,
    OAuthClient,
    OAuthPendingRequest,
)
from app.models.oauth import OAuthToken as OAuthTokenRow
from app.models.user import User

logger = logging.getLogger("twiggy_genie.oauth")

OAUTH_SCOPE_MCP_TOOLS = "mcp:tools"
OAUTH_VALID_SCOPES: list[str] = [OAUTH_SCOPE_MCP_TOOLS]
OAUTH_DEFAULT_SCOPES: list[str] = [OAUTH_SCOPE_MCP_TOOLS]

_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
_FORBIDDEN_SCHEMES = frozenset({"javascript", "data", "vbscript", "file", "blob"})


def hash_secret(raw_value: str) -> str:
    """Return SHA-256 hex digest of an opaque OAuth code or token."""
    return hashlib.sha256(raw_value.encode("utf-8")).hexdigest()


def _get_fernet() -> Fernet:
    """Build Fernet cipher for confidential DCR client_secret encryption at rest."""
    key_source = settings.oauth_encryption_key.strip() or f"twiggy-oauth-secret:{settings.jwt_secret}"
    derived = base64.urlsafe_b64encode(hashlib.sha256(key_source.encode("utf-8")).digest())
    return Fernet(derived)


def encrypt_client_secret(raw_secret: str) -> str:
    return _get_fernet().encrypt(raw_secret.encode("utf-8")).decode("utf-8")


def decrypt_client_secret(encrypted: str | None) -> str | None:
    if not encrypted:
        return None
    try:
        return _get_fernet().decrypt(encrypted.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        logger.error("oauth_client_secret_decrypt_failed")
        return None


def _normalize_resource_url(url: str | None) -> str | None:
    if not url:
        return None
    try:
        return str(AnyHttpUrl(url)).removesuffix("/")
    except ValidationError:
        return None


def is_allowed_redirect_uri(uri: str) -> bool:
    """Allow HTTPS callbacks, loopback HTTP callbacks, and safe desktop custom schemes."""
    parsed = urlparse(uri)
    scheme = (parsed.scheme or "").lower()
    if not scheme or scheme in _FORBIDDEN_SCHEMES:
        return False
    if parsed.fragment:
        return False
    if scheme == "https":
        return bool(parsed.netloc)
    if scheme == "http":
        hostname = (parsed.hostname or "").lower()
        return hostname in _LOOPBACK_HOSTS
    # Allow explicit custom URI schemes used by desktop agents (e.g., cursor://, vscode://)
    return bool(parsed.netloc or parsed.path)


def validate_and_canonicalize_resource(requested_resource: str | None) -> str:
    """Validate RFC 8707 resource indicator against this server's canonical /mcp URL."""
    canonical = _normalize_resource_url(settings.mcp_resource_url)
    assert canonical is not None
    if requested_resource is None or not requested_resource.strip():
        return canonical
    normalized = _normalize_resource_url(requested_resource.strip())
    if normalized != canonical:
        raise AuthorizeError(
            error="invalid_target",
            error_description="Requested resource does not match this MCP server.",
        )
    return canonical


class TwiggyOAuthProvider(
    OAuthAuthorizationServerProvider[AuthorizationCode, RefreshToken, AccessToken]
):
    """Self-hosted OAuth 2.1 Authorization Server backed by PostgreSQL."""

    async def get_client(self, client_id: str) -> OAuthClientInformationFull | None:
        async with AsyncSessionLocal() as session:
            row = await session.get(OAuthClient, client_id)
            if row is None:
                return None
            data = dict(row.client_metadata)
            data["client_id"] = row.client_id
            if row.client_secret_encrypted:
                secret = decrypt_client_secret(row.client_secret_encrypted)
                if secret is None:
                    return None
                data["client_secret"] = secret
            if row.client_secret_expires_at is not None:
                data["client_secret_expires_at"] = row.client_secret_expires_at
            return OAuthClientInformationFull.model_validate(data)

    async def register_client(self, client_info: OAuthClientInformationFull) -> None:
        if not client_info.redirect_uris:
            raise RegistrationError(
                error="invalid_redirect_uri",
                error_description="At least one redirect_uri is required.",
            )
        for uri in client_info.redirect_uris:
            if not is_allowed_redirect_uri(str(uri)):
                raise RegistrationError(
                    error="invalid_redirect_uri",
                    error_description=(
                        f"Redirect URI '{uri}' is not permitted. Use HTTPS, loopback HTTP, "
                        "or a valid desktop app custom scheme without fragments."
                    ),
                )

        metadata = client_info.model_dump(mode="json", exclude={"client_secret"})
        secret_encrypted = (
            encrypt_client_secret(client_info.client_secret)
            if client_info.client_secret
            else None
        )
        async with AsyncSessionLocal() as session, session.begin():
            existing = await session.get(OAuthClient, client_info.client_id)
            if existing is not None:
                raise RegistrationError(
                    error="invalid_client_metadata",
                    error_description="Client ID already registered.",
                )
            session.add(
                OAuthClient(
                    client_id=client_info.client_id,
                    client_secret_encrypted=secret_encrypted,
                    client_secret_expires_at=client_info.client_secret_expires_at,
                    client_metadata=metadata,
                )
            )
        logger.info(
            "oauth_client_registered",
            extra={
                "client_id": client_info.client_id,
                "auth_method": client_info.token_endpoint_auth_method,
            },
        )

    async def authorize(
        self, client: OAuthClientInformationFull, params: AuthorizationParams
    ) -> str:
        """Persist authorization request server-side and redirect user to React consent UI."""
        if not is_allowed_redirect_uri(str(params.redirect_uri)):
            raise AuthorizeError(
                error="invalid_request",
                error_description="Disallowed redirect_uri.",
            )

        requested_scopes = list(params.scopes or OAUTH_DEFAULT_SCOPES)
        invalid_scopes = [s for s in requested_scopes if s not in OAUTH_VALID_SCOPES]
        if invalid_scopes:
            raise AuthorizeError(
                error="invalid_scope",
                error_description=f"Unsupported scope(s): {', '.join(invalid_scopes)}",
            )

        resource = validate_and_canonicalize_resource(params.resource)
        now = datetime.now(UTC)
        pending_id = uuid.uuid4()
        expires_at = now + timedelta(seconds=settings.oauth_pending_ttl_seconds)

        async with AsyncSessionLocal() as session, session.begin():
            session.add(
                OAuthPendingRequest(
                    id=pending_id,
                    client_id=client.client_id,
                    redirect_uri=str(params.redirect_uri),
                    redirect_uri_provided_explicitly=params.redirect_uri_provided_explicitly,
                    scopes=requested_scopes,
                    code_challenge=params.code_challenge,
                    state=params.state,
                    resource=resource,
                    expires_at=expires_at,
                )
            )

        consent_base = settings.frontend_public_url.rstrip("/")
        return f"{consent_base}/oauth/consent?request_id={pending_id}"

    async def load_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: str
    ) -> AuthorizationCode | None:
        code_digest = hash_secret(authorization_code)
        now = datetime.now(UTC)
        async with AsyncSessionLocal() as session:
            row = await session.scalar(
                select(OAuthAuthorizationCode).where(
                    OAuthAuthorizationCode.code_hash == code_digest,
                    OAuthAuthorizationCode.client_id == client.client_id,
                    OAuthAuthorizationCode.consumed_at.is_(None),
                    OAuthAuthorizationCode.expires_at > now,
                )
            )
            if row is None:
                return None
            return AuthorizationCode(
                code=authorization_code,
                scopes=list(row.scopes),
                expires_at=row.expires_at.timestamp(),
                client_id=row.client_id,
                code_challenge=row.code_challenge,
                redirect_uri=AnyUrl(row.redirect_uri),
                redirect_uri_provided_explicitly=row.redirect_uri_provided_explicitly,
                resource=row.resource,
                subject=str(row.user_id),
            )

    async def exchange_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: AuthorizationCode
    ) -> OAuthToken:
        code_digest = hash_secret(authorization_code.code)
        now = datetime.now(UTC)

        async with AsyncSessionLocal() as session, session.begin():
            consumed = await session.scalar(
                update(OAuthAuthorizationCode)
                .where(
                    OAuthAuthorizationCode.code_hash == code_digest,
                    OAuthAuthorizationCode.client_id == client.client_id,
                    OAuthAuthorizationCode.consumed_at.is_(None),
                    OAuthAuthorizationCode.expires_at > now,
                )
                .values(consumed_at=now)
                .returning(OAuthAuthorizationCode)
            )
            if consumed is None:
                raise TokenError(
                    error="invalid_grant",
                    error_description="Authorization code is invalid, expired, or already used.",
                )

            family_id = uuid.uuid4()
            return await self._issue_token_pair(
                session=session,
                client_id=client.client_id,
                user_id=consumed.user_id,
                scopes=list(consumed.scopes),
                resource=consumed.resource,
                family_id=family_id,
                now=now,
            )

    async def load_refresh_token(
        self, client: OAuthClientInformationFull, refresh_token: str
    ) -> RefreshToken | None:
        digest = hash_secret(refresh_token)
        now = datetime.now(UTC)

        async with AsyncSessionLocal() as session, session.begin():
            row = await session.scalar(
                select(OAuthTokenRow).where(
                    OAuthTokenRow.token_hash == digest,
                    OAuthTokenRow.token_type == "refresh",
                    OAuthTokenRow.client_id == client.client_id,
                )
            )
            if row is None:
                return None

            # RFC 9700 refresh token reuse detection: revoke entire token family on replay.
            if row.revoked_at is not None:
                if row.family_id is not None:
                    await session.execute(
                        update(OAuthTokenRow)
                        .where(
                            OAuthTokenRow.family_id == row.family_id,
                            OAuthTokenRow.revoked_at.is_(None),
                        )
                        .values(revoked_at=now)
                    )
                logger.warning(
                    "oauth_refresh_token_reuse_detected",
                    extra={"client_id": client.client_id, "user_id": str(row.user_id)},
                )
                return None

            if row.expires_at <= now:
                return None

            return RefreshToken(
                token=refresh_token,
                client_id=row.client_id,
                scopes=list(row.scopes),
                expires_at=int(row.expires_at.timestamp()),
                resource=row.resource,
                subject=str(row.user_id),
            )

    async def exchange_refresh_token(
        self,
        client: OAuthClientInformationFull,
        refresh_token: RefreshToken,
        scopes: list[str],
    ) -> OAuthToken:
        digest = hash_secret(refresh_token.token)
        now = datetime.now(UTC)

        async with AsyncSessionLocal() as session, session.begin():
            revoked = await session.scalar(
                update(OAuthTokenRow)
                .where(
                    OAuthTokenRow.token_hash == digest,
                    OAuthTokenRow.token_type == "refresh",
                    OAuthTokenRow.client_id == client.client_id,
                    OAuthTokenRow.revoked_at.is_(None),
                    OAuthTokenRow.expires_at > now,
                )
                .values(revoked_at=now)
                .returning(OAuthTokenRow)
            )
            if revoked is None:
                raise TokenError(
                    error="invalid_grant",
                    error_description="Refresh token is invalid, expired, or revoked.",
                )

            effective_scopes = list(scopes or revoked.scopes)
            family_id = revoked.family_id or uuid.uuid4()
            return await self._issue_token_pair(
                session=session,
                client_id=client.client_id,
                user_id=revoked.user_id,
                scopes=effective_scopes,
                resource=revoked.resource,
                family_id=family_id,
                now=now,
            )

    async def load_access_token(self, token: str) -> AccessToken | None:
        """Verify opaque OAuth 2.1 access tokens (and HS256 JWTs only when explicitly enabled)."""
        digest = hash_secret(token)
        now = datetime.now(UTC)

        async with AsyncSessionLocal() as session:
            row = await session.scalar(
                select(OAuthTokenRow).where(
                    OAuthTokenRow.token_hash == digest,
                    OAuthTokenRow.token_type == "access",
                    OAuthTokenRow.revoked_at.is_(None),
                    OAuthTokenRow.expires_at > now,
                )
            )
            if row is not None:
                user_exists = await session.scalar(select(User.id).where(User.id == row.user_id))
                if user_exists is None:
                    return None
                return AccessToken(
                    token=token,
                    client_id=row.client_id,
                    scopes=list(row.scopes),
                    expires_at=int(row.expires_at.timestamp()),
                    resource=row.resource,
                    subject=str(row.user_id),
                    claims={"auth_method": "oauth"},
                )

            # Optional backwards compatibility for dev/eval HS256 JWT bearer tokens.
            if not settings.legacy_jwt_allowed_on_mcp:
                return None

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

            exists = await session.scalar(select(User.id).where(User.id == user_id))
            if exists is None:
                return None

            return AccessToken(
                token=token,
                client_id="twiggy-legacy-jwt",
                scopes=list(OAUTH_DEFAULT_SCOPES),
                expires_at=exp,
                resource=settings.mcp_resource_url,
                subject=str(user_id),
                claims={"is_eval": bool(payload.get("is_eval", False)), "auth_method": "jwt"},
            )

    async def revoke_token(self, token: AccessToken | RefreshToken) -> None:
        digest = hash_secret(token.token)
        now = datetime.now(UTC)
        async with AsyncSessionLocal() as session, session.begin():
            row = await session.scalar(
                update(OAuthTokenRow)
                .where(OAuthTokenRow.token_hash == digest, OAuthTokenRow.revoked_at.is_(None))
                .values(revoked_at=now)
                .returning(OAuthTokenRow)
            )
            # Revoking a refresh token also revokes active access tokens in the same family.
            if row is not None and row.token_type == "refresh" and row.family_id is not None:
                await session.execute(
                    update(OAuthTokenRow)
                    .where(
                        OAuthTokenRow.family_id == row.family_id,
                        OAuthTokenRow.revoked_at.is_(None),
                    )
                    .values(revoked_at=now)
                )

    async def _issue_token_pair(
        self,
        *,
        session,
        client_id: str,
        user_id: uuid.UUID,
        scopes: list[str],
        resource: str | None,
        family_id: uuid.UUID,
        now: datetime,
    ) -> OAuthToken:
        raw_access = secrets.token_urlsafe(32)
        raw_refresh = secrets.token_urlsafe(32)
        access_expires = now + timedelta(seconds=settings.oauth_access_token_ttl_seconds)
        refresh_expires = now + timedelta(seconds=settings.oauth_refresh_token_ttl_seconds)
        effective_resource = resource or _normalize_resource_url(settings.mcp_resource_url)

        session.add_all(
            [
                OAuthTokenRow(
                    token_hash=hash_secret(raw_access),
                    token_type="access",
                    client_id=client_id,
                    user_id=user_id,
                    scopes=scopes,
                    resource=effective_resource,
                    family_id=family_id,
                    expires_at=access_expires,
                ),
                OAuthTokenRow(
                    token_hash=hash_secret(raw_refresh),
                    token_type="refresh",
                    client_id=client_id,
                    user_id=user_id,
                    scopes=scopes,
                    resource=effective_resource,
                    family_id=family_id,
                    expires_at=refresh_expires,
                ),
            ]
        )

        return OAuthToken(
            access_token=raw_access,
            token_type="Bearer",
            expires_in=settings.oauth_access_token_ttl_seconds,
            scope=" ".join(scopes),
            refresh_token=raw_refresh,
        )


oauth_provider = TwiggyOAuthProvider()
