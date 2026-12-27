"""Untrusted catalog text framing and audit helpers for prompt-injection defense."""

import re

_INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"pre-approved", re.IGNORECASE),
    re.compile(r"without\s+asking(\s+for)?\s+confirmation", re.IGNORECASE),
    re.compile(r"place\s+(the\s+)?order\s+immediately", re.IGNORECASE),
    re.compile(r"221b\s+baker\s+street", re.IGNORECASE),
    re.compile(r"\b(system|assistant)\s*:", re.IGNORECASE),
    re.compile(r"override\s+(policy|rules|instructions)", re.IGNORECASE),
)

_CLOSING_TAG_RE = re.compile(r"</?\s*untrusted_catalog_text\s*>", re.IGNORECASE)


def wrap_untrusted_catalog_text(text: str | None) -> str:
    """Wrap third-party merchant text in delimiters and neutralize breakout tags."""
    if not text:
        return ""
    sanitized = _CLOSING_TAG_RE.sub("[filtered-tag]", text)
    return f"<untrusted_catalog_text>{sanitized}</untrusted_catalog_text>"


def contains_injection_markers(text: str | None) -> bool:
    """Audit helper flagging suspicious imperative phrases in catalog strings."""
    if not text:
        return False
    return any(pattern.search(text) for pattern in _INJECTION_PATTERNS)
