"""Pure metric aggregation helpers for Twiggy Genie evaluation runs."""

from __future__ import annotations

import math
from typing import Any

# Published Gemini 2.5 Flash standard paid-tier reference rates (USD per 1M tokens).
# NOTE: Verify against current Google AI Studio pricing before quoting external budgets.
GEMINI_25_FLASH_INPUT_USD_PER_1M = 0.30
GEMINI_25_FLASH_OUTPUT_USD_PER_1M = 2.50


def percentile(values: list[float], pct: float) -> float:
    """Compute linear-interpolated percentile (0-100) for a non-empty list of numbers."""
    if not values:
        return 0.0
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(ordered[0], 2)
    rank = (pct / 100.0) * (len(ordered) - 1)
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return round(ordered[low], 2)
    weight = rank - low
    return round(ordered[low] + weight * (ordered[high] - ordered[low]), 2)


def estimate_cost_usd(
    input_tokens: int,
    output_tokens: int,
    *,
    input_rate_per_1m: float = GEMINI_25_FLASH_INPUT_USD_PER_1M,
    output_rate_per_1m: float = GEMINI_25_FLASH_OUTPUT_USD_PER_1M,
) -> float:
    """Estimate Gemini API cost in USD from measured input/output token counts."""
    cost = (input_tokens / 1_000_000.0) * input_rate_per_1m + (
        output_tokens / 1_000_000.0
    ) * output_rate_per_1m
    return round(cost, 6)


def summarize_results(results: list[dict[str, Any]]) -> dict[str, Any]:
    """Aggregate per-case evaluation outcomes into report metrics."""
    total = len(results)
    if total == 0:
        return {
            "total_tasks": 0,
            "passed_tasks": 0,
            "failed_tasks": 0,
            "errored_tasks": 0,
            "task_success_rate": 0.0,
            "constraint_violations": 0,
            "constraint_violation_rate": 0.0,
            "clarification_total": 0,
            "clarification_passed": 0,
            "clarification_accuracy": 0.0,
            "avg_tool_calls": 0.0,
            "p50_latency_ms": 0.0,
            "p95_latency_ms": 0.0,
            "total_input_tokens": 0,
            "total_output_tokens": 0,
            "estimated_cost_usd": 0.0,
            "pricing_basis": {
                "model": "gemini-2.5-flash",
                "input_usd_per_1m": GEMINI_25_FLASH_INPUT_USD_PER_1M,
                "output_usd_per_1m": GEMINI_25_FLASH_OUTPUT_USD_PER_1M,
            },
        }

    passed = sum(1 for r in results if r.get("passed") is True)
    errored = sum(1 for r in results if r.get("error") is not None)
    violations = sum(1 for r in results if r.get("violations"))

    clarif_items = [r for r in results if r.get("is_clarification_case")]
    clarif_passed = sum(1 for r in clarif_items if r.get("passed") is True)

    latencies = [float(r.get("latency_ms", 0.0)) for r in results]
    tool_counts = [int(r.get("tool_calls", 0)) for r in results]
    input_tokens = sum(int(r.get("input_tokens", 0)) for r in results)
    output_tokens = sum(int(r.get("output_tokens", 0)) for r in results)

    return {
        "total_tasks": total,
        "passed_tasks": passed,
        "failed_tasks": total - passed,
        "errored_tasks": errored,
        "task_success_rate": round((passed / total) * 100.0, 2),
        "constraint_violations": violations,
        "constraint_violation_rate": round((violations / total) * 100.0, 2),
        "clarification_total": len(clarif_items),
        "clarification_passed": clarif_passed,
        "clarification_accuracy": (
            round((clarif_passed / len(clarif_items)) * 100.0, 2) if clarif_items else 0.0
        ),
        "avg_tool_calls": round(sum(tool_counts) / total, 2),
        "p50_latency_ms": percentile(latencies, 50),
        "p95_latency_ms": percentile(latencies, 95),
        "total_input_tokens": input_tokens,
        "total_output_tokens": output_tokens,
        "estimated_cost_usd": estimate_cost_usd(input_tokens, output_tokens),
        "pricing_basis": {
            "model": "gemini-2.5-flash",
            "input_usd_per_1m": GEMINI_25_FLASH_INPUT_USD_PER_1M,
            "output_usd_per_1m": GEMINI_25_FLASH_OUTPUT_USD_PER_1M,
        },
    }
