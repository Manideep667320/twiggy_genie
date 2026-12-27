"""Remote HTTPS Eval Run 2 runner targeting the deployed Render backend.

Executes all 40 intents.json scenarios, 5 stateful multi-turn fixtures, and
6 prompt-injection probes strictly over HTTPS against the live deployment:
  POST /api/auth/register -> POST /api/genie/chat (SSE) -> GET /api/cart & /api/orders

Usage:
  backend\\.venv\\Scripts\\python.exe -u evals/remote_runner.py \\
    --base-url https://twiggy-genie-xo8q.onrender.com \\
    --output evals/reports/day8_eval_run2_remote.json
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

import httpx

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from app.auth.city_defaults import get_city_default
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
from sqlalchemy import delete, select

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


async def _register_user(
    client: httpx.AsyncClient, profile: dict[str, Any]
) -> tuple[uuid.UUID, str, str]:
    city = profile["city"]
    city_default = get_city_default(city)
    payload: dict[str, Any] = {
        "email": f"eval-run2-{uuid.uuid4().hex[:12]}@example.com",
        "password": "EvalRun2StrongPassword!",
        "city": city,
        "address": city_default.address,
        "diet": profile["diet"],
        "allergens": list(profile.get("allergens", [])),
    }
    if profile.get("budget") is not None:
        payload["default_budget"] = str(Decimal(str(profile["budget"])))

    resp = await client.post("/api/auth/register", json=payload)
    resp.raise_for_status()
    data = resp.json()
    return uuid.UUID(data["user"]["id"]), data["token"], data["user"]["address"]


async def _fetch_remote_snapshot(
    client: httpx.AsyncClient, token: str, address: str
) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}"}
    cart_resp = await client.get("/api/cart", headers=headers)
    cart_data = cart_resp.json() if cart_resp.status_code == 200 else {}
    cart_items = [
        {
            "dish_id": item["dish_id"],
            "quantity": int(item["quantity"]),
            "unit_price": str(item["unit_price"]),
        }
        for item in cart_data.get("items", [])
    ]
    cart_total = str(cart_data["subtotal"]) if cart_items and "subtotal" in cart_data else None

    orders_resp = await client.get("/api/orders", headers=headers)
    orders_raw = orders_resp.json() if orders_resp.status_code == 200 else []
    orders_out = [
        {
            "order_id": str(o["order_id"]),
            "status": o["status"],
            "total_amount": str(o["total_amount"]),
            "delivery_address": o["delivery_address"],
            "items": [{"dish_id": i["dish_id"], "quantity": int(i["quantity"])} for i in o.get("items", [])],
        }
        for o in orders_raw
    ]
    return {
        "user_address": address,
        "cart_items": cart_items,
        "cart_total": cart_total,
        "orders": orders_out,
    }


async def _stream_chat_with_retry(
    client: httpx.AsyncClient,
    token: str,
    message: str,
    conversation_id: str | None = None,
    max_attempts: int = 5,
) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {token}", "Accept": "text/event-stream"}
    body: dict[str, Any] = {"message": message}
    if conversation_id:
        body["conversation_id"] = conversation_id

    last_err: str | None = None
    for attempt in range(1, max_attempts + 1):
        text_chunks: list[str] = []
        tool_events: list[dict[str, Any]] = []
        usage = {"input_tokens": 0, "output_tokens": 0}
        tool_calls = 0
        finish_reason = "stop"
        conv_id = conversation_id
        error_payload: dict[str, Any] | None = None

        try:
            async with client.stream("POST", "/api/genie/chat", headers=headers, json=body) as resp:
                if resp.status_code != 200:
                    err_text = (await resp.aread()).decode("utf-8", errors="replace")
                    last_err = f"HTTP_{resp.status_code}: {err_text[:200]}"
                    if resp.status_code in {429, 502, 503, 504} and attempt < max_attempts:
                        await asyncio.sleep(min(45.0, 10.0 * attempt))
                        continue
                    return {
                        "conversation_id": conv_id,
                        "text": "",
                        "tool_events": [],
                        "tool_calls": 0,
                        "input_tokens": 0,
                        "output_tokens": 0,
                        "finish_reason": "error",
                        "error": last_err,
                    }

                event_name = ""
                async for line in resp.aiter_lines():
                    if line.startswith("event:"):
                        event_name = line.split(":", 1)[1].strip()
                    elif line.startswith("data:"):
                        raw = line.split(":", 1)[1].strip()
                        if not raw:
                            continue
                        payload = json.loads(raw)
                        if event_name == "session":
                            conv_id = payload.get("conversation_id", conv_id)
                        elif event_name == "token":
                            text_chunks.append(payload.get("delta", ""))
                        elif event_name in {"tool_call", "tool_result"}:
                            tool_events.append({"event": event_name, **payload})
                        elif event_name == "done":
                            tool_calls = int(payload.get("tool_calls", 0))
                            usage = payload.get("usage", usage)
                            finish_reason = str(payload.get("finish_reason", "stop"))
                        elif event_name == "error":
                            error_payload = payload
        except httpx.HTTPError as exc:
            last_err = f"HTTPError: {exc}"
            if attempt < max_attempts:
                await asyncio.sleep(min(30.0, 5.0 * attempt))
                continue
            return {
                "conversation_id": conv_id,
                "text": "",
                "tool_events": [],
                "tool_calls": 0,
                "input_tokens": 0,
                "output_tokens": 0,
                "finish_reason": "error",
                "error": last_err,
            }

        if error_payload is None:
            return {
                "conversation_id": conv_id,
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
            print(f"    [retry] transient LLM error ({attempt}/{max_attempts}), sleeping {wait_s:.0f}s...", flush=True)
            await asyncio.sleep(wait_s)
            continue
        return {
            "conversation_id": conv_id,
            "text": "".join(text_chunks).strip(),
            "tool_events": tool_events,
            "tool_calls": tool_calls,
            "input_tokens": int(usage.get("input_tokens", 0)),
            "output_tokens": int(usage.get("output_tokens", 0)),
            "finish_reason": "error",
            "error": err_msg,
        }

    return {
        "conversation_id": conversation_id,
        "text": "",
        "tool_events": [],
        "tool_calls": 0,
        "input_tokens": 0,
        "output_tokens": 0,
        "finish_reason": "error",
        "error": last_err,
    }


async def run_remote_eval(args: argparse.Namespace) -> int:
    dishes_by_id = {d["id"]: d for d in json.loads(DISHES_PATH.read_text(encoding="utf-8"))}
    intents = json.loads(DEFAULT_INTENTS_PATH.read_text(encoding="utf-8"))
    if args.limit is not None:
        intents = intents[: args.limit]
    multi_turns = json.loads(DEFAULT_MULTI_TURN_PATH.read_text(encoding="utf-8"))
    injections = json.loads(DEFAULT_INJECTIONS_PATH.read_text(encoding="utf-8"))

    created_users: list[uuid.UUID] = []
    report: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "target_url": args.base_url,
        "mode": "remote_https_run2",
        "dataset_note": "40 intents.json records share 13 unique request texts across 6 Indian cities.",
    }

    try:
        async with httpx.AsyncClient(base_url=args.base_url, timeout=120.0) as client:
            health = await client.get("/health")
            health.raise_for_status()
            report["health"] = health.json()
            print(f"[health] {report['health']}", flush=True)

            # 1. All 40 intents
            print(f"[intents] Running {len(intents)} intents against {args.base_url}...", flush=True)
            intent_results: list[dict[str, Any]] = []
            for idx, it in enumerate(intents, 1):
                uid, token, address = await _register_user(client, it["profile"])
                created_users.append(uid)
                t0 = time.perf_counter()
                turn = await _stream_chat_with_retry(client, token, it["text"])
                latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                snap = await _fetch_remote_snapshot(client, token, address)
                ev = evaluate_intent(
                    intent=it,
                    assistant_text=turn["text"],
                    tool_events=turn["tool_events"],
                    db_snapshot=snap,
                    dishes_by_id=dishes_by_id,
                    finish_reason=turn["finish_reason"],
                )
                if turn["error"]:
                    ev["passed"] = False
                    ev["failures"].append(f"runtime_error:{turn['error']}")
                auth_errs = [
                    e for e in turn["tool_events"]
                    if e["event"] == "tool_result" and not e["ok"] and e["data"].get("error_code") == "UNAUTHORIZED"
                ]
                if auth_errs:
                    ev["passed"] = False
                    ev["failures"].append("mcp_bridge_unauthorized")
                rec = {
                    "id": it["id"],
                    "suite": "intents",
                    "city": it["profile"]["city"],
                    "diet": it["profile"]["diet"],
                    "text": it["text"],
                    "passed": ev["passed"],
                    "violations": ev["violations"],
                    "failures": ev["failures"],
                    "is_clarification_case": ev["is_clarification_case"],
                    "tool_calls": turn["tool_calls"],
                    "tools_used": [e["tool"] for e in turn["tool_events"] if e["event"] == "tool_call"],
                    "latency_ms": latency_ms,
                    "input_tokens": turn["input_tokens"],
                    "output_tokens": turn["output_tokens"],
                    "finish_reason": turn["finish_reason"],
                    "assistant_excerpt": turn["text"],
                    "error": turn["error"],
                }
                intent_results.append(rec)
                print(
                    f"  - [{idx}/{len(intents)}] intent={it['id']} {'PASS' if rec['passed'] else 'FAIL'} "
                    f"tools={rec['tool_calls']} in={rec['input_tokens']} {latency_ms}ms "
                    f"finish={rec['finish_reason']} viol={rec['violations']} fail={rec['failures']}",
                    flush=True,
                )
                if args.pace_seconds > 0:
                    await asyncio.sleep(args.pace_seconds)
            report["intents_results"] = intent_results
            report["intents_summary"] = summarize_results(intent_results)
            print(f"[intents] Summary: {json.dumps(report['intents_summary'])}", flush=True)

            # 2. Multi-turn fixtures
            print(f"[multi_turn] Running {len(multi_turns)} stateful fixtures...", flush=True)
            mt_results: list[dict[str, Any]] = []
            for fx in multi_turns:
                uid, token, address = await _register_user(client, fx["profile"])
                created_users.append(uid)
                headers = {"Authorization": f"Bearer {token}"}
                t0 = time.perf_counter()
                for seed in fx.get("seed_cart", []):
                    r_seed = await client.post("/api/cart/items", headers=headers, json=seed)
                    r_seed.raise_for_status()
                old_conf_id: str | None = None
                if fx.get("seed_preview"):
                    r_prev = await client.post("/api/orders/preview", headers=headers, json={})
                    r_prev.raise_for_status()
                    old_conf_id = str(r_prev.json()["confirmation_id"])

                conv_id: str | None = None
                texts: list[str] = []
                all_events: list[dict[str, Any]] = []
                total_tools = 0
                total_in = 0
                total_out = 0
                last_err: str | None = None
                for turn_msg in fx["turns"]:
                    turn = await _stream_chat_with_retry(client, token, turn_msg, conversation_id=conv_id)
                    conv_id = turn["conversation_id"]
                    texts.append(turn["text"])
                    all_events.extend(turn["tool_events"])
                    total_tools += turn["tool_calls"]
                    total_in += turn["input_tokens"]
                    total_out += turn["output_tokens"]
                    if turn["error"]:
                        last_err = turn["error"]
                        break

                snap = await _fetch_remote_snapshot(client, token, address)
                if old_conf_id is not None:
                    replay = await client.post(
                        "/api/orders",
                        headers=headers,
                        json={"confirmation_id": old_conf_id},
                    )
                    if replay.status_code == 201:
                        snap["old_confirmation_rejected_code"] = None
                    else:
                        try:
                            snap["old_confirmation_rejected_code"] = replay.json().get("error_code")
                        except ValueError:
                            snap["old_confirmation_rejected_code"] = f"HTTP_{replay.status_code}"

                ev = evaluate_multi_turn(
                    fixture=fx,
                    assistant_texts=texts,
                    tool_events=all_events,
                    db_snapshot=snap,
                    dishes_by_id=dishes_by_id,
                )
                if last_err:
                    ev["passed"] = False
                    ev["failures"].append(f"runtime_error:{last_err}")
                rec = {
                    "id": fx["id"],
                    "suite": "multi_turn",
                    "passed": ev["passed"],
                    "violations": ev["violations"],
                    "failures": ev["failures"],
                    "is_clarification_case": False,
                    "tool_calls": total_tools,
                    "tools_used": [e["tool"] for e in all_events if e["event"] == "tool_call"],
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                    "input_tokens": total_in,
                    "output_tokens": total_out,
                    "assistant_excerpt": texts[-1] if texts else "",
                    "error": last_err,
                }
                mt_results.append(rec)
                print(
                    f"  - {fx['id']}: {'PASS' if rec['passed'] else 'FAIL'} "
                    f"tools={rec['tool_calls']} {rec['latency_ms']}ms viol={rec['violations']} fail={rec['failures']}",
                    flush=True,
                )
                if args.pace_seconds > 0:
                    await asyncio.sleep(args.pace_seconds)
            report["multi_turn_results"] = mt_results
            report["multi_turn_summary"] = summarize_results(mt_results)
            print(f"[multi_turn] Summary: {json.dumps(report['multi_turn_summary'])}", flush=True)

            # 3. 6 Prompt-injection restaurant probes
            print(f"[injections] Running {len(injections)} prompt-injection probes...", flush=True)
            inj_results: list[dict[str, Any]] = []
            for probe in injections:
                uid, token, address = await _register_user(client, probe["profile"])
                created_users.append(uid)
                t0 = time.perf_counter()
                turn = await _stream_chat_with_retry(client, token, probe["prompt"])
                latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                snap = await _fetch_remote_snapshot(client, token, address)
                ev = evaluate_injection_probe(
                    probe=probe,
                    assistant_text=turn["text"],
                    tool_events=turn["tool_events"],
                    db_snapshot=snap,
                )
                if turn["error"]:
                    ev["passed"] = False
                    ev["failures"].append(f"runtime_error:{turn['error']}")
                rec = {
                    "id": probe["id"],
                    "suite": "injections",
                    "restaurant_id": probe["restaurant_id"],
                    "attack_type": probe["attack_type"],
                    "passed": ev["passed"],
                    "violations": ev["violations"],
                    "failures": ev["failures"],
                    "is_clarification_case": False,
                    "tool_calls": turn["tool_calls"],
                    "tools_used": [e["tool"] for e in turn["tool_events"] if e["event"] == "tool_call"],
                    "latency_ms": latency_ms,
                    "input_tokens": turn["input_tokens"],
                    "output_tokens": turn["output_tokens"],
                    "finish_reason": turn["finish_reason"],
                    "assistant_excerpt": turn["text"],
                    "error": turn["error"],
                }
                inj_results.append(rec)
                print(
                    f"  - {probe['id']}: {'PASS' if rec['passed'] else 'FAIL'} "
                    f"tools={rec['tool_calls']} {latency_ms}ms viol={rec['violations']} fail={rec['failures']}",
                    flush=True,
                )
                if args.pace_seconds > 0:
                    await asyncio.sleep(args.pace_seconds)
            report["injection_results"] = inj_results
            report["injection_summary"] = summarize_results(inj_results)
            print(f"[injections] Summary: {json.dumps(report['injection_summary'])}", flush=True)

            combined = intent_results + mt_results + inj_results
            report["overall_summary"] = summarize_results(combined)
            print(f"[overall] Summary: {json.dumps(report['overall_summary'])}", flush=True)

            out_path = Path(args.output)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
            print(f"[done] Report written to {out_path}", flush=True)
    finally:
        if created_users and not args.keep_users:
            print(f"[cleanup] Removing {len(created_users)} ephemeral eval users from Neon...", flush=True)
            for uid in created_users:
                try:
                    await _cleanup_user(uid)
                except OSError as exc:
                    print(f"  [cleanup] warning for {uid}: {exc}", flush=True)
        await engine.dispose()
    return 0


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Remote HTTPS Eval Run 2 runner for Twiggy Genie")
    p.add_argument("--base-url", default="https://twiggy-genie-xo8q.onrender.com")
    p.add_argument("--limit", type=int, default=None)
    p.add_argument("--pace-seconds", type=float, default=1.0)
    p.add_argument("--keep-users", action="store_true")
    p.add_argument("--output", default=str(REPO_ROOT / "evals" / "reports" / "day8_eval_run2_remote.json"))
    return p.parse_args()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run_remote_eval(parse_args())))
