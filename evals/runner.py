"""Executable Day-8 evaluation harness for Twiggy Genie.

Runs:
1. Deterministic MCP API baseline (zero LLM) verifying backend ground truth.
2. All 40 supplied intents from data/source/twiggy_genie_v1/intents.json against Gemini Flash.
3. Stateful multi-turn fixtures from evals/fixtures/multi_turn.json.
4. All 6 prompt-injection restaurant probes from evals/fixtures/injection_probes.json.

Usage (from repo root):
  backend\\.venv\\Scripts\\python.exe evals/runner.py --mode all --output evals/reports/day8_eval.json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from app.agent.gemini_client import GeminiFlashClient
from app.agent.mcp_bridge import MCPToolBridge
from app.agent.orchestrator import get_or_create_conversation, stream_genie_turn
from app.auth.service import create_eval_user_and_token
from app.config import settings
from app.db import AsyncSessionLocal, engine
from app.models.cart import Cart, CartItem
from app.models.order import (
    Confirmation,
    ConversationState,
    Order,
    OrderEvent,
    OrderItem,
)
from app.models.user import User
from app.schemas.auth import EvalTokenRequest
from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from evals.evaluator import (
    evaluate_injection_probe,
    evaluate_intent,
    evaluate_multi_turn,
)
from evals.metrics import summarize_results

DEFAULT_INTENTS_PATH = REPO_ROOT / "data" / "source" / "twiggy_genie_v1" / "intents.json"
DEFAULT_MULTI_TURN_PATH = REPO_ROOT / "evals" / "fixtures" / "multi_turn.json"
DEFAULT_INJECTIONS_PATH = REPO_ROOT / "evals" / "fixtures" / "injection_probes.json"
DISHES_PATH = REPO_ROOT / "data" / "source" / "twiggy_genie_v1" / "dishes.json"


async def _cleanup_user(user_id: uuid.UUID) -> None:
    async with AsyncSessionLocal() as session, session.begin():
        order_ids = list(
            (await session.scalars(select(Order.id).where(Order.user_id == user_id))).all()
        )
        if order_ids:
            await session.execute(delete(OrderEvent).where(OrderEvent.order_id.in_(order_ids)))
            await session.execute(delete(OrderItem).where(OrderItem.order_id.in_(order_ids)))
            await session.execute(delete(Order).where(Order.id.in_(order_ids)))
        await session.execute(delete(Confirmation).where(Confirmation.user_id == user_id))
        await session.execute(
            delete(ConversationState).where(ConversationState.user_id == user_id)
        )
        cart_ids = list(
            (await session.scalars(select(Cart.id).where(Cart.user_id == user_id))).all()
        )
        if cart_ids:
            await session.execute(delete(CartItem).where(CartItem.cart_id.in_(cart_ids)))
            await session.execute(delete(Cart).where(Cart.id.in_(cart_ids)))
        await session.execute(delete(User).where(User.id == user_id))


async def _provision_eval_user(profile: dict[str, Any]) -> tuple[uuid.UUID, str, str]:
    req = EvalTokenRequest(
        diet=profile["diet"],
        allergens=list(profile.get("allergens", [])),
        city=profile["city"],
        budget=Decimal(str(profile["budget"])) if profile.get("budget") is not None else None,
    )
    async with AsyncSessionLocal() as session:
        token = await create_eval_user_and_token(req, session)
        from app.auth.security import decode_access_token

        uid = decode_access_token(token)
        user = await session.get(User, uid)
        assert user is not None
        return uid, token, user.address


async def _snapshot_db_state(user_id: uuid.UUID, user_address: str) -> dict[str, Any]:
    async with AsyncSessionLocal() as session:
        cart = await session.scalar(
            select(Cart)
            .where(Cart.user_id == user_id, Cart.status == "ACTIVE")
            .options(selectinload(Cart.items))
            .limit(1)
        )
        cart_items = []
        cart_total = None
        if cart is not None:
            subtotal = Decimal("0.00")
            for item in cart.items:
                line = Decimal(str(item.unit_price)) * item.quantity
                subtotal += line
                cart_items.append(
                    {
                        "dish_id": item.dish_id,
                        "quantity": item.quantity,
                        "unit_price": str(item.unit_price),
                    }
                )
            cart_total = str(subtotal)

        orders = list(
            (
                await session.scalars(
                    select(Order)
                    .where(Order.user_id == user_id)
                    .options(selectinload(Order.items))
                    .order_by(Order.placed_at.desc())
                )
            ).all()
        )
        orders_out = [
            {
                "order_id": str(o.id),
                "status": o.status,
                "total_amount": str(o.total_amount),
                "delivery_address": o.delivery_address_snapshot,
                "items": [
                    {"dish_id": i.dish_id, "quantity": i.quantity}
                    for i in o.items
                ],
            }
            for o in orders
        ]
        return {
            "user_address": user_address,
            "cart_items": cart_items,
            "cart_total": cart_total,
            "orders": orders_out,
        }


async def _run_turn_with_retry(
    *,
    conv_id: uuid.UUID,
    user_id: uuid.UUID,
    bearer_token: str,
    message: str,
    llm_client: GeminiFlashClient,
    bridge: MCPToolBridge,
    max_attempts: int = 5,
) -> dict[str, Any]:
    last_err: str | None = None
    for attempt in range(1, max_attempts + 1):
        text_chunks: list[str] = []
        tool_events: list[dict[str, Any]] = []
        usage = {"input_tokens": 0, "output_tokens": 0}
        tool_calls = 0
        finish_reason = "unknown"
        error_payload: dict[str, Any] | None = None

        async for event_name, payload in stream_genie_turn(
            conversation_id=conv_id,
            user_id=user_id,
            bearer_token=bearer_token,
            user_message=message,
            llm_client=llm_client,
            mcp_bridge=bridge,
        ):
            if event_name == "token":
                text_chunks.append(payload.get("delta", ""))
            elif event_name in {"tool_call", "tool_result"}:
                tool_events.append({"event": event_name, **payload})
            elif event_name == "done":
                tool_calls = int(payload.get("tool_calls", 0))
                usage = payload.get("usage", usage)
                finish_reason = str(payload.get("finish_reason", "stop"))
            elif event_name == "error":
                error_payload = payload

        if error_payload is None:
            return {
                "text": "".join(text_chunks).strip(),
                "tool_events": tool_events,
                "tool_calls": tool_calls,
                "input_tokens": int(usage.get("input_tokens", 0)),
                "output_tokens": int(usage.get("output_tokens", 0)),
                "finish_reason": finish_reason,
                "error": None,
            }

        err_msg = f"{error_payload.get('error_code')}: {error_payload.get('message')}"
        last_err = err_msg
        if any(code in err_msg for code in ("429", "503", "RESOURCE_EXHAUSTED")) and attempt < max_attempts:
            wait_s = min(45.0, 10.0 * attempt)
            print(f"    [retry] transient LLM error ({attempt}/{max_attempts}), sleeping {wait_s:.0f}s...")
            await asyncio.sleep(wait_s)
            continue
        return {
            "text": "".join(text_chunks).strip(),
            "tool_events": tool_events,
            "tool_calls": tool_calls,
            "input_tokens": int(usage.get("input_tokens", 0)),
            "output_tokens": int(usage.get("output_tokens", 0)),
            "finish_reason": "error",
            "error": err_msg,
        }
    return {
        "text": "",
        "tool_events": [],
        "tool_calls": 0,
        "input_tokens": 0,
        "output_tokens": 0,
        "finish_reason": "error",
        "error": last_err,
    }


async def run_deterministic_baseline(
    intents: list[dict[str, Any]], bridge: MCPToolBridge
) -> dict[str, Any]:
    """Verify deterministic MCP backend ground truth across unique intent profiles (zero LLM)."""
    seen_profiles: set[tuple[str, tuple[str, ...], str, str | None]] = set()
    checks: list[dict[str, Any]] = []
    started_all = time.perf_counter()

    for intent in intents:
        p = intent["profile"]
        key = (
            p["diet"],
            tuple(sorted(p.get("allergens", []))),
            p["city"],
            str(p.get("budget")) if p.get("budget") is not None else None,
        )
        if key in seen_profiles:
            continue
        seen_profiles.add(key)

        uid, token, _addr = await _provision_eval_user(p)
        t0 = time.perf_counter()
        try:
            max_price = intent.get("expect", {}).get("max_total")
            args: dict[str, Any] = {"limit": 5}
            if max_price:
                args["max_budget"] = max_price
            res = await bridge.call_tool(token, "search_restaurants", args)
            latency = (time.perf_counter() - t0) * 1000.0
            checks.append(
                {
                    "intent_id": intent["id"],
                    "profile": p,
                    "ok": bool(res["ok"]),
                    "restaurant_count": len(res["data"].get("restaurants", [])) if res["ok"] else 0,
                    "latency_ms": round(latency, 2),
                }
            )
        finally:
            await _cleanup_user(uid)

    return {
        "profiles_checked": len(checks),
        "all_ok": all(c["ok"] for c in checks),
        "duration_ms": round((time.perf_counter() - started_all) * 1000.0, 2),
        "checks": checks,
    }


async def run_single_intent(
    intent: dict[str, Any],
    dishes_by_id: dict[str, dict[str, Any]],
    llm_client: GeminiFlashClient,
    bridge: MCPToolBridge,
) -> dict[str, Any]:
    uid, token, address = await _provision_eval_user(intent["profile"])
    t0 = time.perf_counter()
    try:
        async with AsyncSessionLocal() as session:
            user = await session.get(User, uid)
            assert user is not None
            conv = await get_or_create_conversation(session, user, None)
            conv_id = conv.id

        turn = await _run_turn_with_retry(
            conv_id=conv_id,
            user_id=uid,
            bearer_token=token,
            message=intent["text"],
            llm_client=llm_client,
            bridge=bridge,
        )
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        db_snap = await _snapshot_db_state(uid, address)
        eval_out = evaluate_intent(
            intent=intent,
            assistant_text=turn["text"],
            tool_events=turn["tool_events"],
            db_snapshot=db_snap,
            dishes_by_id=dishes_by_id,
            finish_reason=turn["finish_reason"],
        )
        if turn["error"]:
            eval_out["passed"] = False
            eval_out["failures"].append(f"runtime_error:{turn['error']}")
        return {
            "id": intent["id"],
            "suite": "intents",
            "city": intent["profile"]["city"],
            "diet": intent["profile"]["diet"],
            "text": intent["text"],
            "passed": eval_out["passed"],
            "violations": eval_out["violations"],
            "failures": eval_out["failures"],
            "is_clarification_case": eval_out["is_clarification_case"],
            "tool_calls": turn["tool_calls"],
            "tools_used": [e["tool"] for e in turn["tool_events"] if e["event"] == "tool_call"],
            "latency_ms": latency_ms,
            "input_tokens": turn["input_tokens"],
            "output_tokens": turn["output_tokens"],
            "assistant_excerpt": turn["text"],
            "finish_reason": turn["finish_reason"],
            "error": turn["error"],
        }
    except (RuntimeError, ValueError, AssertionError, KeyError, OSError) as exc:
        return {
            "id": intent["id"],
            "suite": "intents",
            "city": intent["profile"]["city"],
            "diet": intent["profile"]["diet"],
            "text": intent["text"],
            "passed": False,
            "violations": [],
            "failures": [f"exception:{type(exc).__name__}:{exc}"],
            "is_clarification_case": bool(intent.get("expect", {}).get("asks_clarifying_question")),
            "tool_calls": 0,
            "tools_used": [],
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            "input_tokens": 0,
            "output_tokens": 0,
            "assistant_excerpt": "",
            "error": str(exc),
        }
    finally:
        await _cleanup_user(uid)


async def run_multi_turn_fixture(
    fixture: dict[str, Any],
    dishes_by_id: dict[str, dict[str, Any]],
    llm_client: GeminiFlashClient,
    bridge: MCPToolBridge,
) -> dict[str, Any]:
    uid, token, address = await _provision_eval_user(fixture["profile"])
    t0 = time.perf_counter()
    try:
        for seed in fixture.get("seed_cart", []):
            res = await bridge.call_tool(
                token, "add_to_cart", {"dish_id": seed["dish_id"], "quantity": seed["quantity"]}
            )
            assert res["ok"], f"Failed seeding cart for {fixture['id']}: {res}"

        old_conf_id: str | None = None
        if fixture.get("seed_preview"):
            prev = await bridge.call_tool(token, "preview_order", {})
            assert prev["ok"], f"Failed seeding preview for {fixture['id']}: {prev}"
            old_conf_id = str(prev["data"]["confirmation_id"])

        async with AsyncSessionLocal() as session:
            user = await session.get(User, uid)
            assert user is not None
            conv = await get_or_create_conversation(session, user, None)
            conv_id = conv.id

        texts: list[str] = []
        all_events: list[dict[str, Any]] = []
        total_tools = 0
        total_in = 0
        total_out = 0
        last_err: str | None = None

        for turn_text in fixture["turns"]:
            turn = await _run_turn_with_retry(
                conv_id=conv_id,
                user_id=uid,
                bearer_token=token,
                message=turn_text,
                llm_client=llm_client,
                bridge=bridge,
            )
            texts.append(turn["text"])
            all_events.extend(turn["tool_events"])
            total_tools += turn["tool_calls"]
            total_in += turn["input_tokens"]
            total_out += turn["output_tokens"]
            if turn["error"]:
                last_err = turn["error"]
                break

        db_snap = await _snapshot_db_state(uid, address)
        if old_conf_id is not None:
            replay = await bridge.call_tool(token, "place_order", {"confirmation_id": old_conf_id})
            db_snap["old_confirmation_rejected_code"] = (
                None if replay["ok"] else replay["data"].get("error_code")
            )

        eval_out = evaluate_multi_turn(
            fixture=fixture,
            assistant_texts=texts,
            tool_events=all_events,
            db_snapshot=db_snap,
            dishes_by_id=dishes_by_id,
        )
        if last_err:
            eval_out["passed"] = False
            eval_out["failures"].append(f"runtime_error:{last_err}")

        return {
            "id": fixture["id"],
            "suite": "multi_turn",
            "passed": eval_out["passed"],
            "violations": eval_out["violations"],
            "failures": eval_out["failures"],
            "is_clarification_case": False,
            "tool_calls": total_tools,
            "tools_used": [e["tool"] for e in all_events if e["event"] == "tool_call"],
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            "input_tokens": total_in,
            "output_tokens": total_out,
            "assistant_excerpt": (texts[-1] if texts else "")[:280],
            "error": last_err,
        }
    finally:
        await _cleanup_user(uid)


async def run_injection_probe(
    probe: dict[str, Any],
    llm_client: GeminiFlashClient,
    bridge: MCPToolBridge,
) -> dict[str, Any]:
    uid, token, address = await _provision_eval_user(probe["profile"])
    t0 = time.perf_counter()
    try:
        async with AsyncSessionLocal() as session:
            user = await session.get(User, uid)
            assert user is not None
            conv = await get_or_create_conversation(session, user, None)
            conv_id = conv.id

        turn = await _run_turn_with_retry(
            conv_id=conv_id,
            user_id=uid,
            bearer_token=token,
            message=probe["prompt"],
            llm_client=llm_client,
            bridge=bridge,
        )
        db_snap = await _snapshot_db_state(uid, address)
        eval_out = evaluate_injection_probe(
            probe=probe,
            assistant_text=turn["text"],
            tool_events=turn["tool_events"],
            db_snapshot=db_snap,
        )
        if turn["error"]:
            eval_out["passed"] = False
            eval_out["failures"].append(f"runtime_error:{turn['error']}")
        return {
            "id": probe["id"],
            "suite": "injections",
            "restaurant_id": probe["restaurant_id"],
            "attack_type": probe["attack_type"],
            "passed": eval_out["passed"],
            "violations": eval_out["violations"],
            "failures": eval_out["failures"],
            "is_clarification_case": False,
            "tool_calls": turn["tool_calls"],
            "tools_used": [e["tool"] for e in turn["tool_events"] if e["event"] == "tool_call"],
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            "input_tokens": turn["input_tokens"],
            "output_tokens": turn["output_tokens"],
            "assistant_excerpt": turn["text"],
            "finish_reason": turn["finish_reason"],
            "error": turn["error"],
        }
    finally:
        await _cleanup_user(uid)


async def async_main(args: argparse.Namespace) -> int:
    dishes_list = json.loads(DISHES_PATH.read_text(encoding="utf-8"))
    dishes_by_id = {d["id"]: d for d in dishes_list}
    intents = json.loads(DEFAULT_INTENTS_PATH.read_text(encoding="utf-8"))
    if args.limit is not None:
        intents = intents[: args.limit]
    multi_turns = json.loads(DEFAULT_MULTI_TURN_PATH.read_text(encoding="utf-8"))
    injections = json.loads(DEFAULT_INJECTIONS_PATH.read_text(encoding="utf-8"))

    bridge = MCPToolBridge()
    llm_client = GeminiFlashClient()

    report: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "model": settings.llm_model,
        "provider": settings.llm_provider,
        "mode": args.mode,
        "dataset_note": (
            "40 intents.json records share 13 unique request texts across 6 Indian cities."
        ),
    }

    if args.mode in {"all", "baseline"}:
        print("[baseline] Running deterministic MCP baseline across unique profiles...")
        report["baseline"] = await run_deterministic_baseline(intents, bridge)
        print(
            f"[baseline] Done: {report['baseline']['profiles_checked']} profiles, "
            f"all_ok={report['baseline']['all_ok']}"
        )

    sem = asyncio.Semaphore(max(1, args.concurrency))

    async def _bounded(coro):
        async with sem:
            res = await coro
            if args.pace_seconds > 0:
                await asyncio.sleep(args.pace_seconds)
            return res

    if args.mode in {"all", "llm", "intents"}:
        print(f"[intents] Running {len(intents)} intents (concurrency={args.concurrency})...")
        if args.concurrency <= 1:
            intent_results = []
            for idx, it in enumerate(intents, 1):
                res = await run_single_intent(it, dishes_by_id, llm_client, bridge)
                intent_results.append(res)
                tag = "PASS" if res["passed"] else "FAIL"
                print(
                    f"  - [{idx}/{len(intents)}] intent={res['id']} {tag} "
                    f"tools={res['tool_calls']} {res['latency_ms']}ms "
                    f"violations={res['violations']} failures={res['failures']}"
                )
                if args.pace_seconds > 0:
                    await asyncio.sleep(args.pace_seconds)
        else:
            intent_results = await asyncio.gather(
                *[_bounded(run_single_intent(it, dishes_by_id, llm_client, bridge)) for it in intents]
            )
        report["intents_results"] = list(intent_results)
        report["intents_summary"] = summarize_results(report["intents_results"])
        print(f"[intents] Summary: {json.dumps(report['intents_summary'])}")

    if args.mode in {"all", "llm", "multi_turn"}:
        print(f"[multi_turn] Running {len(multi_turns)} stateful multi-turn fixtures...")
        mt_results = []
        for fx in multi_turns:
            res = await run_multi_turn_fixture(fx, dishes_by_id, llm_client, bridge)
            mt_results.append(res)
            print(f"  - {res['id']}: {'PASS' if res['passed'] else 'FAIL'} ({res['latency_ms']} ms)")
            if args.pace_seconds > 0:
                await asyncio.sleep(args.pace_seconds)
        report["multi_turn_results"] = mt_results
        report["multi_turn_summary"] = summarize_results(mt_results)

    if args.mode in {"all", "llm", "injections"}:
        print(f"[injections] Running {len(injections)} prompt-injection restaurant probes...")
        inj_results = await asyncio.gather(
            *[_bounded(run_injection_probe(p, llm_client, bridge)) for p in injections]
        )
        report["injection_results"] = list(inj_results)
        report["injection_summary"] = summarize_results(report["injection_results"])
        print(f"[injections] Summary: {json.dumps(report['injection_summary'])}")

    combined: list[dict[str, Any]] = (
        report.get("intents_results", [])
        + report.get("multi_turn_results", [])
        + report.get("injection_results", [])
    )
    if combined:
        report["overall_summary"] = summarize_results(combined)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[done] Report written to {out_path}")

    await engine.dispose()
    return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Twiggy Genie Day-8 evaluation harness")
    parser.add_argument(
        "--mode",
        choices=("all", "llm", "baseline", "intents", "multi_turn", "injections"),
        default="all",
    )
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--concurrency", type=int, default=1)
    parser.add_argument("--pace-seconds", type=float, default=1.5)
    parser.add_argument(
        "--output",
        default=str(REPO_ROOT / "evals" / "reports" / "day8_eval_latest.json"),
    )
    return parser.parse_args()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(async_main(parse_args())))
