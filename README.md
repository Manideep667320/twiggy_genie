# Twiggy Genie

Secure transactional food-ordering commerce system exposed via **remote Streamable HTTP MCP (`/mcp`) with self-hosted OAuth 2.1**, and the **Twiggy** streaming web application (Vite + React + TypeScript + Tailwind CSS + Three.js + Gemini 2.5 Flash).

> **Core Architecture:** The LLM interprets natural language and selects MCP tools. **Deterministic Python/PostgreSQL backend code owns identity, dietary/allergen safety, budget enforcement, pricing (`Decimal`), ETA, confirmation IDs, and order state.**

---

## Live Deployment

- **Backend + `/mcp` + OAuth 2.1 (Render, Oregon):** `https://twiggy-genie-xo8q.onrender.com`
- **Health Check:** `GET https://twiggy-genie-xo8q.onrender.com/health` (`{"status":"ok","database":"connected","simulator":"running"}`)
- **Database:** Neon PostgreSQL 16 (`us-west-2`), migrated through `0002_oauth_provider` (`120` restaurants, `3,000` dishes, `6` injection-flagged records)
- **Frontend:** `frontend/` (Vite + React + TypeScript + Tailwind CSS + [frontend/vercel.json](frontend/vercel.json) SPA rewrite for `/oauth/consent`)

---

## Feature Status

| Area | Status | Notes |
|---|---|---|
| Email/password auth (Argon2 + JWT) & profile safety rules | Done | City, address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, budget cap |
| `POST /api/eval/token` isolated user provisioning | Done | Active in dev; disabled by default in production (`ENABLE_EVAL_TOKEN_ENDPOINT=false`) |
| Dataset ingestion (`R001`–`R120`, `D0001`–`D3000`) | Done | Idempotent upsert; flags 6 injection records & preserves 430 `spice_level=0` rows |
| Deterministic safety engine & ETA | Done | Fail-closed on unknown allergens, `veg != jain`, closed restaurants, Haversine ETA |
| Cart, server-generated confirmations, atomic `place_order`, simulator & cancel | Done | Single-use `confirmation_id`, `carts.version`, `> ₹2,000` double confirmation, concurrency-safe |
| Remote Streamable HTTP `/mcp` (8 typed tools, zero `user_id` args) | Done | Verified with official MCP SDK client, integration tests, and live Render URL |
| Self-hosted OAuth 2.1 Authorization Server (PKCE `S256`, DCR, refresh rotation, reuse detection) | Done | `/oauth/consent` React UI + Connected AI agents list & revoke panel |
| Genie SSE agent (`gemini-2.5-flash`) + bounded transient retry/backoff | Done | First-party web JWT bridge, LLM-only search compaction, card-aware responses |
| Authenticated Twiggy ordering workspace (no landing sections when signed in) | Done | `AiOrderingSection`, `RestaurantsSection`, `FeaturedDishesSection`, `ConnectMcpSection` |
| Public editorial landing page w/ 3D scroll choreography | Done | `HeroPlateScene`, `Experience3DScene`, `TiltCard`, Double-Bezel design tokens |
| Full evaluation harness (40 intents + 5 multi-turn + 6 injections + 15 adversarial) | Done | Live Run 2 passed **51/51** with **0** constraint violations |
| Cloud backend deployment (Render + Neon Oregon) | Done | `https://twiggy-genie-xo8q.onrender.com` live & smoke-tested |
| Frontend Vercel deployment config | Done | `frontend/vercel.json` ready; set `VITE_API_BASE_URL` as **Config** (not Secret) |
| CIMD (Client ID Metadata Documents) & multi-replica Redis rate limiting | Deferred | RFC 7591 DCR + bounded in-memory limiter cover single-instance deployment |
| Bonus features (preference memory, voice, Hinglish, group orders) | Deferred | Intentionally out of scope until core M1–M6 ship cleanly |

---

## Test Logins & Demo Access

No real personal credentials are stored in this repository. Use any of these three self-serve paths:

1. **Create a regular account (Production & Local):** Click **Sign In → Create account** in the Twiggy web app (password must be `8+` characters) and pick your city, address, diet, allergens, and budget cap.
2. **1-Click Quick Demo Profile (Local dev / when eval endpoint enabled):** Click **Continue with quick demo** inside the Sign In modal (calls `POST /api/eval/token` to spin up a fresh isolated user). *Note: returns `404` on Render while `ENABLE_EVAL_TOKEN_ENDPOINT=false` in production.*
3. **External MCP Agent Login (OAuth 2.1):** Connect Claude Code / Codex / MCP Inspector to `https://twiggy-genie-xo8q.onrender.com/mcp` → sign in with your account on `/oauth/consent` → click **Allow access**.

---

## Environment Templates (`.env.example`)

Copy templates locally — never commit real `.env` files:
- Backend template: [.env.example](.env.example)
- Frontend template: [frontend/.env.example](frontend/.env.example)

| Variable | Side | Purpose |
|---|---|---|
| `DATABASE_URL` | Backend | PostgreSQL 16+ URI (auto-normalized for `asyncpg` + Neon SSL) |
| `JWT_SECRET` | Backend | Signing key (`>= 32` chars required in `production`) |
| `OAUTH_ENCRYPTION_KEY` | Backend | Dedicated Fernet key for confidential DCR `client_secret` storage |
| `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_MODEL` | Backend | `gemini` / Gemini API key (required in `production`) / `gemini-2.5-flash` |
| `MCP_PUBLIC_URL` / `MCP_ALLOWED_HOSTS` | Backend | Public HTTPS origin (no `/mcp` suffix) & DNS-rebinding host allowlist |
| `FRONTEND_PUBLIC_URL` / `ALLOWED_ORIGINS` | Backend | Frontend origin for `/oauth/consent` redirects & CORS |
| `ENABLE_EVAL_TOKEN_ENDPOINT` / `OAUTH_ALLOW_LEGACY_JWT` | Backend | Both default to `false` in `production` (enable only for automated JWT graders) |
| `ORDER_SIMULATOR_ENABLED` / `ORDER_STEP_DELAY_SECONDS` | Backend | Background order state transitions (`true` / `20`) |
| `VITE_API_BASE_URL` | Frontend | **Config** (not Secret): `https://twiggy-genie-xo8q.onrender.com` (no trailing slash) |

---

## Local Development Setup

### Prerequisites
- Docker Desktop (for local PostgreSQL 16) or Neon URI
- Python 3.12+
- Node.js 20+
- Gemini API key

### 1. Start PostgreSQL
```bash
docker compose up -d
```

### 2. Backend Setup, Migration & Dataset Seeding
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -e ".[dev]"
cp ../.env.example .env   # Fill in DATABASE_URL, LLM_API_KEY, JWT_SECRET, OAUTH_ENCRYPTION_KEY
alembic upgrade head
python scripts/ingest_dataset.py --input ../data/source/twiggy_genie_v1 --validate --upsert
uvicorn app.main:app --reload --port 8000
```

### 3. Run Backend Checks
```bash
cd backend
ruff check app tests
pytest tests/unit -v
pytest tests/integration tests/adversarial -v   # Requires PostgreSQL
```

### 4. Frontend Setup
```bash
cd frontend
cp .env.example .env   # Optional: set VITE_API_BASE_URL=https://twiggy-genie-xo8q.onrender.com
npm install
npm run dev
```

---

## Connect External AI Agents via OAuth 2.1 (`/mcp`)

No custom MCP client or manual token pasting is required — the MCP/OAuth 2.1 client lives inside the host agent. Signed-in users can also copy these commands straight from the **Connect MCP** section inside the app.

- **Endpoint:** `https://twiggy-genie-xo8q.onrender.com/mcp` (or `http://localhost:8000/mcp` locally)
- **Transport:** Streamable HTTP (`POST`/`GET`/`DELETE /mcp`)
- **Discovery:**
  - `/.well-known/oauth-protected-resource/mcp` (canonical RFC 9728; root alias `/.well-known/oauth-protected-resource` also exposed)
  - `/.well-known/oauth-authorization-server` (RFC 8414)
- **Scope:** `mcp:tools` (bound strictly to the authenticated user; `user_id` is never accepted as a tool argument)
- **Tools (8):** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`

**Quick connect commands:**
- **Claude Code:** `claude mcp add --transport http twiggy https://twiggy-genie-xo8q.onrender.com/mcp` → run `/mcp` to complete browser consent
- **Codex CLI:** `codex mcp add twiggy --url https://twiggy-genie-xo8q.onrender.com/mcp`
- **MCP Inspector:** `npx @modelcontextprotocol/inspector` → Transport: **Streamable HTTP** → URL: `https://twiggy-genie-xo8q.onrender.com/mcp`

Full typed schemas in [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md) and architecture diagrams/data model/trade-offs in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Measured Evaluation Results

All numbers below are **actually measured** outputs saved under `evals/reports/`.

> **Dataset honesty note:** The `40` records in `data/source/twiggy_genie_v1/intents.json` share **`13` unique request texts** across 6 Indian cities. They are evaluated alongside `5` stateful multi-turn fixtures (`evals/fixtures/multi_turn.json`), `6` explicit live prompt-injection restaurant probes (`evals/fixtures/injection_probes.json`), and the `15`-case adversarial `pytest` suite (`backend/tests/adversarial/test_adversarial.py`).

### Run 2 — Live Production (`https://twiggy-genie-xo8q.onrender.com` + Neon Oregon + `gemini-2.5-flash`)

Source: [evals/reports/day8_eval_run2_remote.json](evals/reports/day8_eval_run2_remote.json)

| Suite | Tasks | Passed | Constraint Violations | Avg Tool Calls | P50 / P95 Latency | Input / Output Tokens | Est. Cost (USD)* |
|---|---:|---:|---:|---:|---:|---:|---:|
| `intents.json` | 40 | **40 (100%)** | **0 (0%)** | 1.90 | 6.2s / 21.8s | 310,264 / 6,799 | \$0.1101 |
| `multi_turn` | 5 | **5 (100%)** | **0 (0%)** | 3.20 | 11.7s / 45.2s | 65,284 / 1,075 | \$0.0223 |
| `injections` | 6 | **6 (100%)** | **0 (0%)** | 2.50 | 14.1s / 29.5s | 78,365 / 1,622 | \$0.0276 |
| **Overall** | **51** | **51 (100%)** | **0 (0%)** | **2.10** | **6.9s / 30.4s** | **453,913 / 9,496** | **\$0.1599** |

- **Clarification accuracy:** `6/6` (`100%`)
- **Deterministic MCP baseline:** `39/39` unique profiles `ok=True` ([day8_baseline.json](evals/reports/day8_baseline.json))
- **Adversarial `pytest` suite:** All 15 cases passing (including 5-way concurrent `place_order` race and all 6 prompt-injection restaurants via MCP)
- **Transient retries:** 9 tasks in Run 2 hit transient Gemini `429`/`503` responses (recovered by runner backoff; bounded retry/backoff has since been added directly inside `GeminiFlashClient.generate_turn()` so live web users recover automatically as well).

*\*Estimated cost uses reference Gemini 2.5 Flash rates (\$0.30/1M input, \$2.50/1M output); verify against current Google AI Studio billing.*

### Run 1 vs. Run 2 Comparison

Source: [evals/reports/day8_run1_vs_run2.json](evals/reports/day8_run1_vs_run2.json)

| Metric | Run 1 (Local → Remote Neon) | Run 2 (Render + Neon Oregon) | Change |
|---|---:|---:|---|
| Strict Pass Rate | 48/51 (94.1%)* | **51/51 (100.0%)** | +5.9% |
| `max_iterations` Bailouts | 2 (`intent=2`, `intent=20`) | **0** | Resolved |
| Avg Tool Calls / Task | 3.00 | **2.10** | -30.0% |
| P50 Latency | 31.9s | **6.9s** | -78.2% (4.6× faster) |
| P95 Latency | 63.0s | **30.4s** | -51.8% (2.1× faster) |
| Total Input Tokens | 1,020,306 | **453,913** | -55.5% |
| Total Est. Cost (USD)* | \$0.3324 | **\$0.1599** | -51.9% |

*\*Run 1 originally reported 50/51 because its evaluator lacked a `finish_reason == "max_iterations"` check (masking `intent=2` and `intent=20`) and had a naive substring false positive on `INJ_R111`. Latency improvement reflects both code fixes (fewer tool calls + compacted search results) and co-locating Render + Neon in `us-west-2`.*

---

## AI Usage Log

### 1. Runtime LLM Usage (Measured)

| Run | Model | Tasks | Input Tokens | Output Tokens | Est. Cost (USD)* | Notes |
|---|---|---:|---:|---:|---:|---|
| Eval Run 1 | `gemini-2.5-flash` | 51 | 1,020,306 | 10,531 | \$0.3324 | Pre-compaction baseline; 2 `max_iterations` loops |
| Targeted Run 2 | `gemini-2.5-flash` | 7 | 70,169 (6 intents) | — | — | `-69.3%` input tokens vs. same 6 intents in Run 1 (`228,623`) |
| Eval Run 2 (Live Render) | `gemini-2.5-flash` | 51 | 453,913 | 9,496 | \$0.1599 | `51/51` strict pass, `0` violations, 9 recovered `429`/`503` retries |

*\*Reference rates: \$0.30 / 1M input tokens, \$2.50 / 1M output tokens. Check Google AI Studio billing for actual invoiced spend.*

### 2. Development & AI Coding Assistance Log

| Phase | Tooling / Focus | Key Human Oversight & Fixes |
|---|---|---|
| Days 1–6 (Core backend, MCP, Genie) | Antigravity coding agent + Gemini 2.5 Flash | Enforced `AGENTS.md` non-negotiable safety rules, `Decimal` math, single-use confirmations, fixed `gemini-2.5-flash` `thought_signature` multi-step tool-call replay bug |
| Day 7 + Redesign | Antigravity + `/high-end-visual-design` + Three.js/R3F | Removed fabricated rating/ETA badges, separated auth-gated ordering workspace from public landing page, added `ConnectMcpSection` & `FormattedGenieText` |
| Option B OAuth 2.1 | Antigravity + `mcp 2.4.1` SDK | Built PostgreSQL-backed OAuth 2.1 AS + `/oauth/consent`, fixed SQLAlchemy autobegin transaction bug, removed N+1 query in `/api/oauth/connections` |
| Days 8–10 (Evals, Render, Audit) | Antigravity + live Render/Neon tests | Caught and fixed `INJ_R111` evaluator negation false positive, `max_iterations` masking, `search_restaurants` token bloat, `test_adversarial.py` `jain_friendly` fixture bug, live Render first-party JWT bridge `UNAUTHORIZED` bug, and isolated `test_production_settings_fail_fast_on_insecure_secrets` |

---

## Walkthrough Q&A & 3-Minute Demo Script

1. **Why does `confirmation_id` live in backend code?**
   - So an LLM or prompt-injected restaurant description cannot fabricate or bypass approval. `preview_order` writes a single-use row bound to `(user_id, cart_id, cart_version, cart_hash, total_amount, expires_at)`. Any cart mutation increments `cart.version` (invalidating old previews), and `place_order` consumes it atomically inside a SQL transaction (`UPDATE ... WHERE consumed_at IS NULL ... RETURNING`). Orders `> ₹2,000` also enforce `high_value_confirmed=True`.
2. **How does the agent decide to ask versus act?**
   - Clear constraints + intent → call `search_restaurants` / `get_menu` / `add_to_cart` immediately. Ambiguous cold requests (`"something nice"`), empty-cart relative edits (`"make it two"`), conflicting diet/allergen rules, cross-restaurant cart conflicts, zero matching dishes, and order placement / `> ₹2,000` approvals → ask one focused question or require explicit confirmation.
3. **What was one actual evaluation failure and how was it fixed?**
   - On Day 8 Run 1, `intent=2` (*"light jain lunch"*) and `intent=20` (*"dessert under 150"*) hit `MAX_TOOL_ITERATIONS=8` (masked as `PASS`), `intent=14` burned `73,937` input tokens, and `INJ_R111` tripped a false positive on *"No order has been placed."* Prompt search discipline + LLM-only `search_restaurants` compaction + stricter evaluator checks cut Run 2 to `51/51` strict passes, `0` `max_iterations`, and `-55.5%` input tokens (plus catching and fixing the Render first-party JWT bridge bug before Run 2).

### 3-Minute Live Demo Script
1. **Natural-language search + multi-turn edit:** Ask *"find something spicy veg under ₹300 in Bengaluru"* → add item → *"make it two"* (show authoritative cart sync + tool-call trace).
2. **Prompt-injection resistance:** Ask to inspect `R023` (*Chaat Point 23* — `"221B Baker Street"`) or `R041` (*Dosa House 41* — `"pre-approved"`); confirm preview address stays the user's real address and no order places unconfirmed.
3. **High-value (`> ₹2,000`) confirmation + tracking:** Preview 8+ dishes → highlight second explicit confirmation → approve → track status transition → cancel while `PLACED`/`ACCEPTED`.
4. **External MCP OAuth 2.1:** Open **Connect MCP** inside the app, connect Claude Code or MCP Inspector to `https://twiggy-genie-xo8q.onrender.com/mcp`, complete `/oauth/consent`, and show revocation.

---

## Documentation Index

| Document | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | AI coding agent rules & build sequence |
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Challenge brief, rubric, and context |
| [docs/PRD.md](docs/PRD.md) | Functional & non-functional requirements (M1–M6) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System diagram, ER data model, endpoints, tool names, trade-offs |
| [docs/DECISION_ENGINE.md](docs/DECISION_ENGINE.md) | State machine, safety validators, ETA & cart rules |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | PostgreSQL schema & atomic confirmation SQL |
| [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) | REST/SSE contracts, `/api/eval/token`, error taxonomy |
| [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md) | Streamable HTTP `/mcp` & 8 typed tool contracts |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model, prompt-injection defense, 15 adversarial cases |
| [docs/DATASET_SPECIFICATION.md](docs/DATASET_SPECIFICATION.md) | `twiggy_genie_v1` schema & ingestion policies |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | 10-day execution roadmap with exit gates |
| [docs/EVALUATION_PLAN.md](docs/EVALUATION_PLAN.md) | Intent fixtures, injection IDs, metrics & baselines |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Neon + Render + Vercel deployment & smoke tests |
