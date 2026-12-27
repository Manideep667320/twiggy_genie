"""Integration & security tests for self-hosted OAuth 2.1 Authorization Server (Option B)."""

import base64
import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import delete

from app.config import settings
from app.db import AsyncSessionLocal
from app.main import create_app
from app.mcp.oauth_provider import hash_secret
from app.models.oauth import (
    OAuthAuthorizationCode,
    OAuthClient,
    OAuthPendingRequest,
    OAuthToken,
)
from app.models.user import User


def _pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


async def _cleanup_oauth(*, client_ids: list[str], user_ids: list[uuid.UUID]) -> None:
    async with AsyncSessionLocal() as session, session.begin():
        if client_ids:
            await session.execute(delete(OAuthToken).where(OAuthToken.client_id.in_(client_ids)))
            await session.execute(
                delete(OAuthAuthorizationCode).where(
                    OAuthAuthorizationCode.client_id.in_(client_ids)
                )
            )
            await session.execute(
                delete(OAuthPendingRequest).where(OAuthPendingRequest.client_id.in_(client_ids))
            )
            await session.execute(delete(OAuthClient).where(OAuthClient.client_id.in_(client_ids)))
        if user_ids:
            await session.execute(delete(User).where(User.id.in_(user_ids)))


async def _register_test_user(client: httpx2.AsyncClient) -> tuple[str, uuid.UUID]:
    email = f"oauth-test-{uuid.uuid4().hex[:10]}@example.com"
    resp = await client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": "StrongPassword!123",
            "city": "Bengaluru",
            "address": "12th Main, Indiranagar, Bengaluru",
            "diet": "veg",
            "allergens": ["peanut"],
            "default_budget": 800,
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["token"], uuid.UUID(data["user"]["id"])


async def test_oauth21_discovery_and_www_authenticate_headers() -> None:
    app = create_app(start_simulator=False)
    async with (
        app.router.lifespan_context(app),
        httpx2.AsyncClient(
            transport=httpx2.ASGITransport(app=app),
            base_url="http://localhost:8000",
        ) as client,
    ):
        # 1. Protected resource metadata (both root alias and canonical /mcp path)
        root_meta = await client.get("/.well-known/oauth-protected-resource")
        assert root_meta.status_code == 200
        assert root_meta.json()["resource"] == settings.mcp_resource_url

        mcp_meta = await client.get("/.well-known/oauth-protected-resource/mcp")
        assert mcp_meta.status_code == 200
        mcp_meta_json = mcp_meta.json()
        assert mcp_meta_json["resource"] == settings.mcp_resource_url
        assert "authorization_servers" in mcp_meta_json

        # 2. Authorization server metadata (RFC 8414)
        as_meta = await client.get("/.well-known/oauth-authorization-server")
        assert as_meta.status_code == 200
        as_json = as_meta.json()
        assert as_json["authorization_endpoint"].endswith("/authorize")
        assert as_json["token_endpoint"].endswith("/token")
        assert as_json["registration_endpoint"].endswith("/register")
        assert as_json["revocation_endpoint"].endswith("/revoke")
        assert "S256" in as_json["code_challenge_methods_supported"]

        # 3. Unauthenticated /mcp returns 401 + WWW-Authenticate pointing to resource_metadata
        unauth = await client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        assert unauth.status_code == 401
        www_auth = unauth.headers.get("www-authenticate", "")
        assert "Bearer" in www_auth
        assert "resource_metadata=" in www_auth


async def test_oauth21_full_pkce_flow_rotation_reuse_detection_and_revocation() -> None:
    app = create_app(start_simulator=False)
    created_clients: list[str] = []
    created_users: list[uuid.UUID] = []

    try:
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(
                transport=httpx2.ASGITransport(app=app),
                base_url="http://localhost:8000",
                follow_redirects=False,
            ) as client,
        ):
            user_jwt, user_id = await _register_test_user(client)
            created_users.append(user_id)

            # Reject dangerous redirect URIs during DCR
            for bad_uri in (
                "javascript:alert(1)",
                "http://evil.example.com/callback",
                "https://good.example.com/callback#frag",
            ):
                bad_reg = await client.post(
                    "/register",
                    json={
                        "client_name": "Evil App",
                        "redirect_uris": [bad_uri],
                        "token_endpoint_auth_method": "none",
                    },
                )
                assert bad_reg.status_code == 400, f"Expected 400 for {bad_uri}, got {bad_reg.text}"

            # Register valid public PKCE client (like Claude Code / Codex / Cursor)
            reg_resp = await client.post(
                "/register",
                json={
                    "client_name": "Claude Code Test",
                    "redirect_uris": ["http://127.0.0.1:43123/oauth/callback"],
                    "grant_types": ["authorization_code", "refresh_token"],
                    "response_types": ["code"],
                    "token_endpoint_auth_method": "none",
                    "scope": "mcp:tools",
                },
            )
            assert reg_resp.status_code == 201, reg_resp.text
            client_data = reg_resp.json()
            client_id = client_data["client_id"]
            created_clients.append(client_id)

            verifier, challenge = _pkce_pair()
            state = secrets.token_urlsafe(16)

            # Wrong RFC 8707 resource must be rejected
            bad_res_auth = await client.get(
                "/authorize",
                params={
                    "response_type": "code",
                    "client_id": client_id,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                    "state": state,
                    "resource": "https://other-api.example.com/mcp",
                },
            )
            assert bad_res_auth.status_code == 302
            assert "error=invalid_target" in bad_res_auth.headers["location"]

            # Valid /authorize redirects to React consent page with request_id
            auth_resp = await client.get(
                "/authorize",
                params={
                    "response_type": "code",
                    "client_id": client_id,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                    "state": state,
                    "scope": "mcp:tools",
                    "resource": settings.mcp_resource_url,
                },
            )
            assert auth_resp.status_code == 302, auth_resp.text
            consent_url = urlparse(auth_resp.headers["location"])
            assert consent_url.path == "/oauth/consent"
            request_id = parse_qs(consent_url.query)["request_id"][0]

            # Consent metadata loads cleanly for UI
            meta_resp = await client.get(f"/api/oauth/requests/{request_id}")
            assert meta_resp.status_code == 200
            meta_json = meta_resp.json()
            assert meta_json["client_name"] == "Claude Code Test"
            assert meta_json["redirect_host"] == "http://127.0.0.1:43123"
            assert meta_json["scopes"] == ["mcp:tools"]

            # Unauthenticated decision MUST be blocked
            unauth_dec = await client.post(
                f"/api/oauth/requests/{request_id}/decision",
                json={"decision": "approve"},
            )
            assert unauth_dec.status_code == 401

            # Authenticated approval returns redirect with auth code & state
            approve_resp = await client.post(
                f"/api/oauth/requests/{request_id}/decision",
                headers={"Authorization": f"Bearer {user_jwt}"},
                json={"decision": "approve"},
            )
            assert approve_resp.status_code == 200, approve_resp.text
            cb_url = urlparse(approve_resp.json()["redirect_to"])
            assert cb_url.netloc == "127.0.0.1:43123"
            cb_params = parse_qs(cb_url.query)
            assert cb_params["state"][0] == state
            raw_code = cb_params["code"][0]

            # Replaying same pending request_id fails (single-use)
            replay_req = await client.post(
                f"/api/oauth/requests/{request_id}/decision",
                headers={"Authorization": f"Bearer {user_jwt}"},
                json={"decision": "approve"},
            )
            assert replay_req.status_code == 410

            # Raw auth code must NOT be stored plaintext
            async with AsyncSessionLocal() as session:
                code_row = await session.get(OAuthAuthorizationCode, hash_secret(raw_code))
                assert code_row is not None
                assert code_row.code_hash != raw_code

            # Wrong PKCE code_verifier rejected
            wrong_pkce = await client.post(
                "/token",
                data={
                    "grant_type": "authorization_code",
                    "code": raw_code,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "client_id": client_id,
                    "code_verifier": "wrong-verifier-" + "x" * 40,
                },
            )
            assert wrong_pkce.status_code == 400
            assert wrong_pkce.json()["error"] == "invalid_grant"

            # Valid PKCE exchange returns opaque access + refresh tokens
            tok_resp = await client.post(
                "/token",
                data={
                    "grant_type": "authorization_code",
                    "code": raw_code,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "client_id": client_id,
                    "code_verifier": verifier,
                    "resource": settings.mcp_resource_url,
                },
            )
            assert tok_resp.status_code == 200, tok_resp.text
            tokens = tok_resp.json()
            access_token_1 = tokens["access_token"]
            refresh_token_1 = tokens["refresh_token"]
            assert tokens["token_type"].lower() == "bearer"

            # Authorization code replay must fail
            code_replay = await client.post(
                "/token",
                data={
                    "grant_type": "authorization_code",
                    "code": raw_code,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "client_id": client_id,
                    "code_verifier": verifier,
                },
            )
            assert code_replay.status_code == 400
            assert code_replay.json()["error"] == "invalid_grant"

            # Verify raw tokens are hashed in DB
            async with AsyncSessionLocal() as session:
                at_row = await session.get(OAuthToken, hash_secret(access_token_1))
                assert at_row is not None
                assert at_row.token_hash != access_token_1

            # Use real MCP Streamable HTTP ClientSession with the OAuth access token
            async with (
                httpx2.AsyncClient(
                    transport=httpx2.ASGITransport(app=app),
                    base_url="http://localhost:8000",
                    headers={"Authorization": f"Bearer {access_token_1}"},
                ) as mcp_http,
                streamable_http_client("http://localhost:8000/mcp", http_client=mcp_http) as (
                    read_s,
                    write_s,
                ),
                ClientSession(read_s, write_s) as mcp_session,
            ):
                await mcp_session.initialize()
                tools_res = await mcp_session.list_tools()
                assert len(tools_res.tools) == 8
                menu_res = await mcp_session.call_tool("get_menu", {"restaurant_id": "R001"})
                assert not menu_res.is_error

            # Connected apps API lists this agent
            conns = await client.get(
                "/api/oauth/connections",
                headers={"Authorization": f"Bearer {user_jwt}"},
            )
            assert conns.status_code == 200
            assert any(c["client_id"] == client_id for c in conns.json())

            # Refresh token rotation
            ref_resp = await client.post(
                "/token",
                data={
                    "grant_type": "refresh_token",
                    "refresh_token": refresh_token_1,
                    "client_id": client_id,
                },
            )
            assert ref_resp.status_code == 200, ref_resp.text
            tokens_2 = ref_resp.json()
            access_token_2 = tokens_2["access_token"]
            refresh_token_2 = tokens_2["refresh_token"]
            assert refresh_token_2 != refresh_token_1

            # Reuse detection: replaying revoked refresh_token_1 revokes whole family
            reuse_resp = await client.post(
                "/token",
                data={
                    "grant_type": "refresh_token",
                    "refresh_token": refresh_token_1,
                    "client_id": client_id,
                },
            )
            assert reuse_resp.status_code == 400
            assert reuse_resp.json()["error"] == "invalid_grant"

            # Both access_token_1 and access_token_2 must now be rejected on /mcp
            for dead_tok in (access_token_1, access_token_2):
                blocked = await client.post(
                    "/mcp",
                    headers={"Authorization": f"Bearer {dead_tok}"},
                    json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
                )
                assert blocked.status_code == 401

            # Fresh authorization -> user-initiated revoke endpoint clears active tokens
            verifier_r, challenge_r = _pkce_pair()
            rev_auth = await client.get(
                "/authorize",
                params={
                    "response_type": "code",
                    "client_id": client_id,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "code_challenge": challenge_r,
                    "code_challenge_method": "S256",
                    "state": "revoke-state",
                },
            )
            rev_req_id = parse_qs(urlparse(rev_auth.headers["location"]).query)["request_id"][0]
            rev_app = await client.post(
                f"/api/oauth/requests/{rev_req_id}/decision",
                headers={"Authorization": f"Bearer {user_jwt}"},
                json={"decision": "approve"},
            )
            rev_code = parse_qs(urlparse(rev_app.json()["redirect_to"]).query)["code"][0]
            rev_tok_resp = await client.post(
                "/token",
                data={
                    "grant_type": "authorization_code",
                    "code": rev_code,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "client_id": client_id,
                    "code_verifier": verifier_r,
                },
            )
            assert rev_tok_resp.status_code == 200
            rev_access_tok = rev_tok_resp.json()["access_token"]

            revoke_resp = await client.delete(
                f"/api/oauth/connections/{client_id}",
                headers={"Authorization": f"Bearer {user_jwt}"},
            )
            assert revoke_resp.status_code == 200
            assert revoke_resp.json()["revoked_tokens"] >= 2

            blocked_after_revoke = await client.post(
                "/mcp",
                headers={"Authorization": f"Bearer {rev_access_tok}"},
                json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
            )
            assert blocked_after_revoke.status_code == 401

            # Deny flow test
            _, challenge2 = _pkce_pair()
            deny_auth = await client.get(
                "/authorize",
                params={
                    "response_type": "code",
                    "client_id": client_id,
                    "redirect_uri": "http://127.0.0.1:43123/oauth/callback",
                    "code_challenge": challenge2,
                    "code_challenge_method": "S256",
                    "state": "deny-state-xyz",
                },
            )
            deny_req_id = parse_qs(urlparse(deny_auth.headers["location"]).query)["request_id"][0]
            deny_res = await client.post(
                f"/api/oauth/requests/{deny_req_id}/decision",
                headers={"Authorization": f"Bearer {user_jwt}"},
                json={"decision": "deny"},
            )
            assert deny_res.status_code == 200
            deny_cb = parse_qs(urlparse(deny_res.json()["redirect_to"]).query)
            assert deny_cb["error"][0] == "access_denied"
            assert deny_cb["state"][0] == "deny-state-xyz"

            # Confidential client secret must be encrypted at rest
            conf_reg = await client.post(
                "/register",
                json={
                    "client_name": "Confidential Test",
                    "redirect_uris": ["https://client.example.com/oauth/callback"],
                    "token_endpoint_auth_method": "client_secret_post",
                },
            )
            assert conf_reg.status_code == 201, conf_reg.text
            conf_data = conf_reg.json()
            conf_id = conf_data["client_id"]
            conf_secret = conf_data["client_secret"]
            created_clients.append(conf_id)

            async with AsyncSessionLocal() as session:
                stored_client = await session.get(OAuthClient, conf_id)
                assert stored_client is not None
                assert stored_client.client_secret_encrypted is not None
                assert conf_secret not in stored_client.client_secret_encrypted

            # Resource mismatch on an existing token must fail with 401
            bad_tok = secrets.token_urlsafe(32)
            async with AsyncSessionLocal() as session, session.begin():
                session.add(
                    OAuthToken(
                        token_hash=hash_secret(bad_tok),
                        token_type="access",
                        client_id=client_id,
                        user_id=user_id,
                        scopes=["mcp:tools"],
                        resource="https://different-resource.example/mcp",
                        expires_at=datetime.now(UTC) + timedelta(minutes=10),
                    )
                )
            bad_res_mcp = await client.post(
                "/mcp",
                headers={"Authorization": f"Bearer {bad_tok}"},
                json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
            )
            assert bad_res_mcp.status_code == 401
    finally:
        await _cleanup_oauth(client_ids=created_clients, user_ids=created_users)


async def test_oauth_dcr_rate_limit(monkeypatch) -> None:
    monkeypatch.setattr(settings, "oauth_register_rate_limit_per_minute", 2)
    app = create_app(start_simulator=False)
    created_clients: list[str] = []
    try:
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(
                transport=httpx2.ASGITransport(app=app),
                base_url="http://localhost:8000",
            ) as client,
        ):
            payload = {
                "client_name": "RateLimit Client",
                "redirect_uris": ["http://127.0.0.1:9999/cb"],
                "token_endpoint_auth_method": "none",
            }
            r1 = await client.post("/register", json=payload)
            r2 = await client.post("/register", json=payload)
            r3 = await client.post("/register", json=payload)
            assert r1.status_code == 201
            assert r2.status_code == 201
            created_clients.extend([r1.json()["client_id"], r2.json()["client_id"]])
            assert r3.status_code == 429
            assert r3.json()["error"] == "rate_limit_exceeded"
    finally:
        await _cleanup_oauth(client_ids=created_clients, user_ids=[])
