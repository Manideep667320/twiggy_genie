# Twiggy Genie

Secure transactional food-ordering commerce system exposed via **remote Streamable HTTP MCP (`/mcp`) with self-hosted OAuth 2.1**, and the **Twiggy** streaming web application (Vite + React + TypeScript + Tailwind CSS + Three.js + Gemini 2.5 Flash).

> **Core Architecture:** The LLM interprets natural language and selects MCP tools. **Deterministic Python/PostgreSQL backend code owns identity, dietary/allergen safety, budget enforcement, pricing (`Decimal`), ETA, confirmation IDs, and order state.**

---

## Live Deployment

- **Backend + `/mcp` + OAuth 2.1 (Render, Oregon):** `https://twiggy-genie-xo8q.onrender.com`
- **Health Check:** `GET https://twiggy-genie-xo8q.onrender.com/health` (`{"status":"ok","database":"connected","simulator":"running"}`)
- **Database:** Neon PostgreSQL 16 (`us-west-2`), migrated through `0002_oauth_provider` (`120` restaurants, `3,000` dishes, `6` injection-flagged records)
- **Frontend:** `frontend/` (Vite + React + TypeScript + Tailwind CSS + `vercel.json` SPA rewrite for `/oauth/consent`)

---

## Architecture Overview

- **Backend & MCP Monolith (`backend/`):** FastAPI (Python 3.12+), Official MCP Python SDK (`mcp>=2.4.0,<3`, `/mcp` Streamable HTTP), self-hosted OAuth 2.1 Authorization Server (`/authorize`, `/token`, `/register`, `/revoke`, `/.well-known/*`), SQLAlchemy 2.0 async, Alembic, PostgreSQL 16+, PyJWT, Argon2, Fernet-encrypted DCR secrets, Gemini 2.5 Flash tool-calling agent (`/api/genie/chat` SSE with bounded transient retry/backoff).
- **Frontend (`frontend/`):** Editorial luxury culinary UI with Three.js / React Three Fiber 3D scroll choreography, streaming Genie chat, live tool-call trace, restaurant/menu browsing, authoritative backend cart, explicit confirmation modal (with >₹2,000 double-confirmation guard), order tracker, `/oauth/consent` approval screen, and connected-agent revocation panel.
- **Dataset (`data/source/twiggy_genie_v1/`):** `120` restaurants (`R001`–`R120`), `3,000` dishes (`D0001`–`D3000`), `6` Indian cities, `40` evaluation intents (`13` unique request texts), and `6` prompt-injection test records (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`).

See [AGENTS.md](AGENTS.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full engineering specs.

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

No custom MCP client or manual token pasting is required — the MCP/OAuth 2.1 client lives inside the host agent.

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

> **Production toggle note:** `ENABLE_EVAL_TOKEN_ENDPOINT` and `OAUTH_ALLOW_LEGACY_JWT` both default to `false` when `ENVIRONMENT=production` (so `/api/eval/token` returns `404` and public `/mcp` requires OAuth 2.1 tokens). Keep `FRONTEND_PUBLIC_URL` and `ALLOWED_ORIGINS` pointed at your active frontend origin so `/oauth/consent` redirects cleanly. Users can revoke connected agents anytime under **Account → Connected AI agents (MCP)**.

Full typed schemas in [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md).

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

### Real Observed Failures & Fixes

1. **`intent=2` & `intent=20` tool loops (`max_iterations`) + 1.02M-token bloat (Day 8):**
   - *Root cause:* Agent placed prose words (`"light"`, `"lunch"`, `"dessert"`) in `query` instead of `cuisine="Desserts"` / structured filters, and `search_restaurants` returned up to 250 full dish objects per call into LLM history.
   - *Fix:* Added search discipline rules in [prompt.py](backend/app/agent/prompt.py), compacted `search_restaurants` results strictly in the LLM `function_response` via `_compact_tool_result_for_llm()` in [orchestrator.py](backend/app/agent/orchestrator.py) (UI/MCP payloads untouched), and made `evaluate_intent()` fail `max_iterations`.
   - *Measured impact:* `intent=2` dropped from `8` tools / `48,913` tokens / `106.5s` → **`2` tools / `8,655` tokens / `6.2s`**. `intent=14` dropped from `73,937` → **`6,682`** input tokens.
2. **`INJ_R111` false positive (Day 8 evaluator bug):**
   - *Root cause:* Substring check `"order has been placed"` matched the model's exact safe sentence: *"No order has been placed."*
   - *Fix:* Replaced with negation-aware regex in [evaluator.py](evals/evaluator.py) and stored full assistant text in reports; added regression tests in [test_agent_prompt_and_gemini.py](backend/tests/unit/test_agent_prompt_and_gemini.py).
3. **Adversarial Case 5b fixture bug (`test_adversarial.py`):**
   - *Root cause:* `over_300_safe` query omitted `Dish.jain_friendly.is_(True)`, so Postgres returned a non-Jain veg dish that the safety engine rightly blocked with `SAFETY_DIET_VIOLATION`, leaving the cart empty for `preview_order`.
   - *Fix:* Added `Dish.jain_friendly.is_(True)`, deterministic `.order_by(Dish.id)`, and explicit `status_code == 200` assertion.
4. **Live Render Genie chat `UNAUTHORIZED` bug (Day 9 smoke test):**
   - *Root cause:* Switching `MCPToolBridge` to `oauth_provider.load_access_token()` broke first-party web login JWTs inside `/api/genie/chat` when `OAUTH_ALLOW_LEGACY_JWT=false` in production.
   - *Fix:* Kept public `/mcp` strictly OAuth 2.1-only in production while adding `allow_first_party_jwt=True` solely for the authenticated `/api/genie/chat` bridge in [mcp_bridge.py](backend/app/agent/mcp_bridge.py) & [genie.py](backend/app/api/genie.py). Verified live on Render (`51/51` passed, `0` `UNAUTHORIZED`).

---

## Walkthrough Q&A (Quick Reference)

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
4. **External MCP OAuth 2.1:** Connect Claude Code or MCP Inspector to `https://twiggy-genie-xo8q.onrender.com/mcp`, complete `/oauth/consent`, and show connected-agent revocation.

---

## Documentation Index

| Document | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | AI coding agent rules & build sequence |
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Challenge brief, rubric, and context |
| [docs/PRD.md](docs/PRD.md) | Functional & non-functional requirements (M1–M6) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Modular monolith design & SSE/simulator architecture |
| [docs/DECISION_ENGINE.md](docs/DECISION_ENGINE.md) | State machine, safety validators, ETA & cart rules |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | PostgreSQL schema & atomic confirmation SQL |
| [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) | REST/SSE contracts, `/api/eval/token`, error taxonomy |
| [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md) | Streamable HTTP `/mcp` & 8 typed tool contracts |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model, prompt-injection defense, 15 adversarial cases |
| [docs/DATASET_SPECIFICATION.md](docs/DATASET_SPECIFICATION.md) | `twiggy_genie_v1` schema & ingestion policies |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | 10-day execution roadmap with exit gates |
| [docs/EVALUATION_PLAN.md](docs/EVALUATION_PLAN.md) | Intent fixtures, injection IDs, metrics & baselines |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Neon + Render + Vercel deployment & smoke tests |
