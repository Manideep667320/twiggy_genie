# Twiggy Genie

Secure transactional food-ordering commerce system exposed via **remote Streamable HTTP MCP (`/mcp`)** and the **Genie** streaming web application (Vite + React + TypeScript + Tailwind CSS + Gemini Flash).

> **Core Architecture:** The LLM interprets natural language and selects MCP tools. **Deterministic Python/PostgreSQL backend code owns identity, dietary/allergen safety, budget enforcement, pricing, ETA, confirmation IDs, and order state.**

---

## Architecture Overview

- **Backend & MCP Monolith (`backend/`):** FastAPI (Python 3.12+), Official MCP Python SDK (`/mcp` Streamable HTTP), SQLAlchemy 2.0 async, Alembic, PostgreSQL 16+, PyJWT, Argon2, Gemini Flash tool-calling agent (`/api/genie/chat` SSE).
- **Frontend (`frontend/`):** Vite + React + TypeScript + Tailwind CSS. Renders streaming chat, live tool-call trace, authoritative backend cart, explicit confirmation panel (with >₹2,000 double-confirmation guard), and live order tracker.
- **Dataset (`data/source/twiggy_genie_v1/`):** 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), 6 Indian cities, 40 evaluation intents, and 6 prompt-injection test records.

See [AGENTS.md](AGENTS.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full engineering specs.

---

## Local Development Setup

### Prerequisites
- Docker Desktop (for PostgreSQL 16)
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
cp ../.env.example .env   # Fill in LLM_API_KEY and JWT_SECRET
alembic upgrade head
python scripts/ingest_dataset.py --input ../data/source/twiggy_genie_v1 --validate --upsert
uvicorn app.main:app --reload --port 8000
```

### 3. Run Backend & Adversarial Tests
```bash
cd backend
pytest
```

### 4. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```

---

## MCP Endpoint & Tools (`/mcp`)

- **Transport:** Remote Streamable HTTP (`POST/GET/DELETE /mcp`)
- **Auth:** `Authorization: Bearer <token>` (mint evaluation users via `POST /api/eval/token`)
- **Tools (8):** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`

Full typed schemas in [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md).

---

## Evaluation Results

> **Status:** `[PENDING EXECUTION]` — Populate only after running `evals/runner.py` and `pytest` against the implemented system. Never publish estimated metrics.

| Metric | Measured Result |
|---|---|
| Intents Executed | `PENDING (target: 40/40)` |
| Task Success Rate | `PENDING` |
| Constraint Violation Rate | `PENDING (target: 0%)` |
| Adversarial Suite (15 cases) | `PENDING` |
| Avg Tool Calls / Task | `PENDING` |
| P50 / P95 Latency | `PENDING` |
| Total LLM Cost | `PENDING` |

### Observed Evaluation Failure & Fix
- `[PENDING REAL RUN]` — Document the exact intent ID, root cause, code fix, and regression test observed during M6 evaluation.

---

## Documentation Index

| Document | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | AI coding agent rules & build sequence |
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Challenge brief, rubric, and current state |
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
