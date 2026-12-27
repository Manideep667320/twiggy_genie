"""Authenticated bridge invoking the MCP server tools (zero privileged DB bypass)."""

import json
from typing import Any

from mcp.server.auth.middleware.auth_context import auth_context_var
from mcp.server.auth.middleware.bearer_auth import AuthenticatedUser
from mcp.server.mcpserver.exceptions import ToolError

from app.mcp.auth import TwiggyTokenVerifier
from app.mcp.oauth_provider import oauth_provider
from app.mcp.server import mcp_server
from app.schemas.errors import ErrorCode


class MCPToolBridge:
    """Executes MCP tools strictly through mcp_server with bearer token authentication."""

    def __init__(self, *, allow_first_party_jwt: bool = False) -> None:
        self._allow_first_party_jwt = allow_first_party_jwt
        self._jwt_verifier = TwiggyTokenVerifier()

    async def list_tool_schemas(self) -> list[dict[str, Any]]:
        """Return tool metadata and JSON schemas directly from mcp_server."""
        tools = await mcp_server.list_tools()
        return [
            {
                "name": t.name,
                "description": t.description or "",
                "input_schema": t.input_schema or {"type": "object", "properties": {}},
            }
            for t in tools
        ]

    async def call_tool(
        self,
        bearer_token: str,
        tool_name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]:
        """Authenticate token and execute an MCP tool via mcp_server.call_tool."""
        access_token = await oauth_provider.load_access_token(bearer_token)
        # First-party /api/genie/chat sessions authenticate via web login JWTs;
        # keep public /mcp strictly OAuth-only in production unless explicitly enabled.
        if access_token is None and self._allow_first_party_jwt:
            access_token = await self._jwt_verifier.verify_token(bearer_token)
        if access_token is None:
            return {
                "ok": False,
                "data": {
                    "error_code": ErrorCode.UNAUTHORIZED.value,
                    "message": "Invalid or expired authentication token.",
                    "details": {},
                },
            }

        ctx_token = auth_context_var.set(AuthenticatedUser(access_token))
        try:
            result = await mcp_server.call_tool(tool_name, arguments)
            if result.structured_content is not None and not result.is_error:
                return {"ok": True, "data": result.structured_content}

            text_blocks = [c.text for c in result.content if hasattr(c, "text")]
            raw_text = text_blocks[0] if text_blocks else "{}"
            json_start = raw_text.find("{")
            parsed = json.loads(raw_text[json_start:]) if json_start != -1 else {"raw": raw_text}
            return {"ok": not result.is_error, "data": parsed}
        except ToolError as exc:
            raw = str(exc)
            json_start = raw.find("{")
            if json_start != -1:
                try:
                    parsed = json.loads(raw[json_start:])
                    return {"ok": False, "data": parsed}
                except json.JSONDecodeError:
                    pass
            return {
                "ok": False,
                "data": {
                    "error_code": ErrorCode.VALIDATION_ERROR.value,
                    "message": raw,
                    "details": {},
                },
            }
        finally:
            auth_context_var.reset(ctx_token)
