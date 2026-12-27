"""Gemini Flash API adapter and protocol for Genie tool calling."""

import asyncio
import base64
import binascii
from dataclasses import dataclass, field
from typing import Any, Protocol

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from app.config import settings
from app.schemas.errors import AppError, ErrorCode

_UNSUPPORTED_SCHEMA_KEYS = frozenset({"$defs", "$schema", "default", "title", "additionalProperties"})
_TRANSIENT_STATUS_CODES = frozenset({429, 503, 504})
_RETRY_BACKOFF_SECONDS: tuple[float, ...] = (1.0, 2.5)


@dataclass(slots=True)
class LLMToolCall:
    """Normalized tool call requested by the LLM."""

    call_id: str
    name: str
    arguments: dict[str, Any]
    thought_signature: str | None = None


@dataclass(slots=True)
class LLMTurnResult:
    """Normalized result of one LLM generation step."""

    text: str = ""
    tool_calls: list[LLMToolCall] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    finish_reason: str = "stop"


class LLMClientProtocol(Protocol):
    """Protocol enabling deterministic test doubles alongside GeminiFlashClient."""

    async def generate_turn(
        self,
        *,
        system_instruction: str,
        messages: list[dict[str, Any]],
        tool_schemas: list[dict[str, Any]],
    ) -> LLMTurnResult:
        """Produce either tool calls or a final assistant response."""


def _sanitize_schema_node(node: Any, defs: dict[str, Any]) -> Any:
    """Convert Pydantic/MCP JSON Schema into Gemini-compatible OpenAPI schema."""
    if isinstance(node, list):
        return [_sanitize_schema_node(item, defs) for item in node]
    if not isinstance(node, dict):
        return node

    if "$ref" in node:
        ref_name = str(node["$ref"]).split("/")[-1]
        if ref_name in defs:
            return _sanitize_schema_node(defs[ref_name], defs)

    working = dict(node)
    if "anyOf" in working:
        variants = [v for v in working["anyOf"] if isinstance(v, dict) and v.get("type") != "null"]
        chosen = next((v for v in variants if v.get("type") != "string"), None) or (
            variants[0] if variants else {"type": "string"}
        )
        merged = {**chosen}
        for k, v in working.items():
            if k not in {"anyOf"} and k not in merged:
                merged[k] = v
        working = merged

    cleaned: dict[str, Any] = {}
    for key, val in working.items():
        if key in _UNSUPPORTED_SCHEMA_KEYS:
            continue
        if key == "exclusiveMinimum":
            if "minimum" not in working:
                cleaned["minimum"] = val
            continue
        if key == "exclusiveMaximum":
            if "maximum" not in working:
                cleaned["maximum"] = val
            continue
        if key == "properties" and isinstance(val, dict):
            cleaned["properties"] = {
                prop_name: _sanitize_schema_node(prop_schema, defs)
                for prop_name, prop_schema in val.items()
            }
        elif key == "items":
            cleaned["items"] = _sanitize_schema_node(val, defs)
        else:
            cleaned[key] = _sanitize_schema_node(val, defs)

    if "type" not in cleaned and "properties" in cleaned:
        cleaned["type"] = "object"
    return cleaned


def sanitize_schema_for_gemini(schema: dict[str, Any]) -> dict[str, Any]:
    """Strip anyOf/null/$defs/exclusiveMinimum from an MCP JSON Schema for Gemini."""
    defs = schema.get("$defs", {}) if isinstance(schema, dict) else {}
    sanitized = _sanitize_schema_node(schema, defs)
    if not isinstance(sanitized, dict):
        return {"type": "object", "properties": {}}
    return sanitized


def _decode_thought_signature(raw: Any) -> bytes | None:
    if isinstance(raw, bytes) and raw:
        return raw
    if isinstance(raw, str) and raw:
        try:
            return base64.b64decode(raw.encode("ascii"), validate=True)
        except (binascii.Error, UnicodeEncodeError, ValueError):
            return None
    return None


def _to_genai_contents(messages: list[dict[str, Any]]) -> list[types.Content]:
    """Convert stored conversation turns into Gemini Content objects."""
    contents: list[types.Content] = []
    for msg in messages:
        role = msg["role"]
        parts: list[types.Part] = []
        for part in msg.get("parts", []):
            kind = part["type"]
            if kind == "text":
                parts.append(types.Part.from_text(text=part["text"]))
            elif kind == "function_call":
                part_kwargs: dict[str, Any] = {
                    "function_call": types.FunctionCall(
                        id=part.get("call_id"),
                        name=part["name"],
                        args=part.get("arguments", {}),
                    )
                }
                sig_bytes = _decode_thought_signature(part.get("thought_signature"))
                if sig_bytes is not None:
                    part_kwargs["thought_signature"] = sig_bytes
                parts.append(types.Part(**part_kwargs))
            elif kind == "function_response":
                parts.append(
                    types.Part.from_function_response(
                        name=part["name"],
                        response=part.get("response", {}),
                        id=part.get("call_id"),
                    )
                )
        if parts:
            contents.append(types.Content(role=role, parts=parts))
    return contents


class GeminiFlashClient:
    """Google Gemini Flash tool-calling client via google-genai SDK."""

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self._api_key = api_key if api_key is not None else settings.llm_api_key
        self._model = model or settings.llm_model
        self._client: genai.Client | None = None

    def _get_client(self) -> genai.Client:
        if not self._api_key:
            raise AppError(
                ErrorCode.INTERNAL_ERROR,
                "LLM_API_KEY is not configured. Set LLM_API_KEY in .env to use Genie.",
                status_code=503,
            )
        if self._client is None:
            self._client = genai.Client(api_key=self._api_key)
        return self._client

    async def generate_turn(
        self,
        *,
        system_instruction: str,
        messages: list[dict[str, Any]],
        tool_schemas: list[dict[str, Any]],
    ) -> LLMTurnResult:
        client = self._get_client()
        declarations = [
            types.FunctionDeclaration(
                name=t["name"],
                description=t.get("description", ""),
                parameters_json_schema=sanitize_schema_for_gemini(
                    t.get("input_schema", {"type": "object", "properties": {}})
                ),
            )
            for t in tool_schemas
        ]
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            tools=[types.Tool(function_declarations=declarations)],
            temperature=0.2,
        )
        max_attempts = len(_RETRY_BACKOFF_SECONDS) + 1
        response = None
        for attempt in range(max_attempts):
            try:
                response = await client.aio.models.generate_content(
                    model=self._model,
                    contents=_to_genai_contents(messages),
                    config=config,
                )
                break
            except genai_errors.APIError as exc:
                code = getattr(exc, "code", None)
                msg = getattr(exc, "message", None) or str(exc)
                if code in _TRANSIENT_STATUS_CODES and attempt < len(_RETRY_BACKOFF_SECONDS):
                    await asyncio.sleep(_RETRY_BACKOFF_SECONDS[attempt])
                    continue
                raise AppError(
                    ErrorCode.INTERNAL_ERROR,
                    f"Genie LLM request failed ({code or 'API_ERROR'}): {msg}",
                    status_code=503 if code in {429, 500, 502, 503, 504} else 502,
                ) from exc

        text_parts: list[str] = []
        calls: list[LLMToolCall] = []

        candidates = getattr(response, "candidates", None) or []
        finish_reason = "stop"
        if candidates:
            cand = candidates[0]
            finish_reason = str(getattr(cand, "finish_reason", "stop"))
            content = getattr(cand, "content", None)
            for idx, part in enumerate(getattr(content, "parts", None) or []):
                fc = getattr(part, "function_call", None)
                if fc is not None:
                    raw_sig = getattr(part, "thought_signature", None)
                    sig_b64 = (
                        base64.b64encode(raw_sig).decode("ascii")
                        if isinstance(raw_sig, bytes) and raw_sig
                        else (raw_sig if isinstance(raw_sig, str) and raw_sig else None)
                    )
                    calls.append(
                        LLMToolCall(
                            call_id=getattr(fc, "id", None) or f"call_{idx}",
                            name=fc.name,
                            arguments=dict(fc.args or {}),
                            thought_signature=sig_b64,
                        )
                    )
                elif getattr(part, "text", None) and not getattr(part, "thought", False):
                    text_parts.append(part.text)

        usage = getattr(response, "usage_metadata", None)
        input_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
        output_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)

        return LLMTurnResult(
            text="".join(text_parts).strip(),
            tool_calls=calls,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            finish_reason=finish_reason,
        )
