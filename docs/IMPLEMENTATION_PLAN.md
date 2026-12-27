# 10-Day Implementation Plan — Twiggy Genie

**Stack Locked:** Python 3.12+ (FastAPI, Official MCP SDK, SQLAlchemy 2.0 async, Alembic, Pydantic v2, PyJWT, Argon2) · PostgreSQL 16 (Docker Compose locally, Neon in production) · Gemini API (Flash-class model) · Vite + React + TypeScript + Tailwind CSS (Vercel) · Backend + `/mcp` container (Render).

> **Rule:** Never move to the next day's phase because "it compiles." Move only when that phase's **Exit Gate** passes.

---

## Day 1 — Environment, Dataset Audit & Database Schema
**Build:**
- `docker-compose.yml` (PostgreSQL 16 service + persistent volume) & `.env.example`.
- `backend/pyproject.toml`, `backend/app/config.py`, `backend/app/db.py`.
- `backend/scripts/inspect_dataset.py` (CSV vs. JSON diff check across `data/source/twiggy_genie_v1/`).
- `backend/app/models/*` & initial Alembic migration matching [docs/DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
- `backend/scripts/ingest_dataset.py` (idempotent upsert keeping `R001`–`R120` and `D0001`–`D3000` verbatim + JSON report).

**Exit Gate:**
- `docker compose up -d` starts Postgres cleanly; `alembic upgrade head` succeeds from empty DB.
- `ingest_dataset.py` loads 120 restaurants + 3,000 dishes idempotently and outputs `ingestion_report.json` flagging `R023, R041, R058, R096, R111, R118` and `430` `spice_level=0` records.

---

## Day 2 — Auth, Eval Token & Search/Menu Commerce API
**Build:**
- `backend/app/auth/` (Argon2 hashing, JWT creation/verification, Bearer dependency, deterministic city fallback address/coords).
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/profile`, `POST /api/eval/token`.
- `backend/app/services/eta.py` (Haversine + `prep_minutes` + `25 km/h` speed).
- `GET /api/restaurants` & `GET /api/restaurants/{id}/menu` (`R001` check).

**Exit Gate:**
- `POST /api/eval/token` mints isolated user + valid JWT with default city address/coords.
- Search filters (`city`, `cuisine`, `max_price`, `min_rating`, `max_eta`, `spice_level`, `include_closed`) return accurate results via `pytest`.

---

## Day 3 — Deterministic Safety Engine, Cart & Order Lifecycle
**Build:**
- `backend/app/safety/` (`diet_validator.py`, `allergen_validator.py`, `budget_validator.py`, `restaurant_validator.py`).
- `backend/app/services/cart_service.py` (`add`, `set`, `remove`, `replace_cart`, monotonic `carts.version`).
- `backend/app/services/order_service.py` (`preview_order`, atomic `place_order`, `track_order`, `cancel_order` allowed only in `PLACED`/`ACCEPTED`).
- `backend/app/services/simulator.py` (DB-persisted `next_transition_at` async loop in FastAPI `lifespan`).

**Exit Gate:**
- End-to-end order lifecycle passes via HTTP REST tests with zero LLM involved.
- Concurrent `place_order` test (5 parallel requests with same `confirmation_id`) yields strictly 1 success + 4 failures.

---

## Day 4 — Remote Streamable HTTP MCP Server (`/mcp`)
**Build:**
- `backend/app/mcp/server.py` & `backend/app/mcp/tools.py` using the Official MCP Python SDK mounted at `/mcp`.
- Bearer-token auth middleware for `/mcp` binding `current_user` (never accepting `user_id` as tool arg).
- All 8 typed MCP tools matching [docs/MCP_TOOLS.md](MCP_TOOLS.md).

**Exit Gate:**
- `pytest` MCP integration suite passes all 8 tools.
- **MCP Inspector** connects to `http://localhost:8000/mcp` with an eval token and completes `search_restaurants` → `get_menu("R001")` → `add_to_cart("D0001")` → `view_cart` → `preview_order` → `place_order` → `track_order` → `cancel_order`.

---

## Day 5 — Hardening & Adversarial Suite
**Build:**
- `backend/tests/unit/test_safety.py` & `backend/tests/adversarial/test_adversarial.py` covering all **15 adversarial cases** in [docs/SECURITY.md](SECURITY.md) (including all 6 injection restaurants `R023`, `R041`, `R058`, `R096`, `R111`, `R118`, `allergens=None`, `veg != jain`, `>₹2,000` confirmation, expired/reused/stale confirmations, cross-user isolation, and concurrent placement).

**Exit Gate:**
- 100% pass rate on unit + integration + all 15 adversarial tests.

---

## Day 6 — Genie Agent (Gemini Flash + Server-Side State)
**Build:**
- `backend/app/agent/gemini_client.py` (Gemini Flash tool-calling adapter).
- `backend/app/agent/prompt.py` (ask-vs-act instructions + `<untrusted_catalog_text>` framing).
- `backend/app/agent/orchestrator.py` (bounded loop calling `/mcp` tool handlers, updating `conversation_states` in PostgreSQL).
- `POST /api/genie/chat` SSE endpoint emitting `session`, `token`, `tool_call`, `tool_result`, `cart_sync`, `confirmation_required`, `done`, `error`.

**Exit Gate:**
- Multi-turn flows (*"make it two"*, *"swap paneer for less spicy"*, *"order 10 paneer biryanis"*, cold *"make it two"* clarification) pass via SSE tests.

---

## Day 7 — Genie Web App (`frontend/` — Vite + React + TS + Tailwind)
**Build:**
- Scaffold `frontend/` with Vite + React + TypeScript + Tailwind CSS.
- Auth / Eval-profile switcher (signup/login + quick eval profile launcher).
- Streaming chat pane + collapsible tool-call trace (`tool_call` / `tool_result`).
- Restaurant/menu cards + live authoritative Cart panel + Preview & Explicit Confirmation modal (with >₹2,000 warning) + Order Tracker with Cancel button.

**Exit Gate:**
- Complete UI flow works locally against `http://localhost:8000`: search → multi-turn cart edit → preview → explicit UI/chat confirmation → order placed → live status updates → cancel.

---

## Day 8 — Full Evaluation Harness (`evals/`)
**Build:**
- `evals/fixtures/` (covering all 40 `intents.json` cases + multi-turn cart-edit fixtures).
- `evals/runner.py` & `evals/evaluator.py` computing task success, constraint violation rate, tool calls, P50/P95 latency, token counts, and estimated Gemini cost, plus deterministic baseline comparison.

**Exit Gate:**
- All 40 intents + 15 adversarial tests executed; real outputs saved to `evals/reports/`.
- At least one **real observed failure** from the run documented with root cause, fix, and regression test (for Walkthrough Q3).

---

## Day 9 — Cloud Deployment & External MCP Client Verification
**Build:**
- `backend/Dockerfile` & Render service config (`render.yaml` or dashboard settings).
- Neon PostgreSQL database migrated (`alembic upgrade head`) and seeded (`ingest_dataset.py`).
- Vercel deployment for `frontend/` with production `VITE_API_BASE_URL`.

**Exit Gate:**
- Public `/health` and `POST /api/eval/token` pass on Render.
- Real external MCP client (Claude Desktop or Cursor) connects to `https://<render-url>/mcp` with bearer token and places an order end-to-end.
- Vercel frontend completes a live order against Render + Neon.

---

## Day 10 — Submission Audit, Hardening & Demo Prep
**Build:**
- Clean clone verification (`git status`, no `.env` or secrets committed, fresh setup test).
- Finalize `README.md` with **actual measured evaluation numbers** from Day 8/9 and verified Walkthrough Q&A notes.
- Rehearse live 3-minute demo (including prompt-injection resistance + >₹2,000 confirmation + multi-turn edit).

**Exit Gate:**
- Every item in Stage 5 audit checklist passes; repo and deployed URLs verified end-to-end.
