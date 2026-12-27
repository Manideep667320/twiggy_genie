# System Architecture — Twiggy Genie

## 1. Architectural Pattern: Modular Monolith

We resolve the earlier tension between separate `commerce-api`/`mcp-server` directories and a modular monolith by deploying **one FastAPI backend process** with strict internal module boundaries:

- **Why:** Eliminates internal HTTP hops, removes service-to-service token-forwarding drift, halves deployment complexity on Render/Railway, and guarantees zero logic duplication between REST and MCP.
- **Strict Layering Rules:**
  - `app/safety/` and `app/services/` have **zero imports** from `app/agent/`, LLM SDKs, or MCP transport.
  - `app/mcp/` and `app/api/` are thin authenticated adapters calling `app/services/`.
  - `app/agent/` (Genie LLM loop) calls `app/mcp/` tool handlers directly as an authenticated MCP client/executor—**never bypassing MCP** to call `repositories/` or `services/` directly.

---

## 2. System Context & Request Flow

```mermaid
flowchart LR
    subgraph Clients
        EXT["External MCP Clients<br/>(Claude / Cursor / Inspector)"]
        WEB["Genie Web App<br/>(React + Vite + TS)"]
    end

    subgraph Monolith["FastAPI Modular Monolith (Render / Railway / Docker)"]
        AUTH["Auth & Eval Token<br/>(/api/auth/*, /api/eval/token)"]
        MCP["Streamable HTTP MCP<br/>(/mcp, 8 Typed Tools)"]
        AGENT["Genie Agent Loop<br/>(/api/genie/chat SSE + LLM)"]
        SAFETY["Deterministic Safety Engine<br/>(Diet, Allergen, Budget, Availability)"]
        COMMERCE["Commerce & Confirmation Services<br/>(Search, Cart, Preview, Place, Cancel)"]
        SIM["Order Lifecycle Simulator<br/>(DB-backed Async Worker)"]
    end

    DB[("PostgreSQL 16+<br/>(Users, Catalog, Carts,<br/>Confirmations, Orders)")]

    EXT -->|"Bearer JWT + Streamable HTTP"| MCP
    WEB -->|"Bearer JWT + REST / SSE"| AUTH
    WEB -->|"Bearer JWT + SSE"| AGENT
    AGENT -->|"Authenticated MCP Tool Calls"| MCP
    MCP --> SAFETY
    MCP --> COMMERCE
    AUTH --> DB
    COMMERCE --> SAFETY
    COMMERCE --> DB
    SIM -->|"Atomic State Transitions"| DB
```

---

## 3. Repository Structure

```text
twiggy_genie/
├── AGENTS.md                         # AI agent operating rules
├── twiggy_genie_complete_context_updated.md
├── docs/
│   ├── PROJECT_CONTEXT.md
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DECISION_ENGINE.md
│   ├── DATABASE_SCHEMA.md
│   ├── API_CONTRACTS.md
│   ├── MCP_TOOLS.md
│   ├── SECURITY.md
│   └── DATASET_SPECIFICATION.md
├── data/
│   └── source/
│       └── twiggy_genie_v1/          # Raw JSON, CSV, README.md (R001..R120, D0001..D3000)
├── backend/
│   ├── pyproject.toml
│   ├── alembic.ini
│   ├── alembic/versions/
│   ├── app/
│   │   ├── main.py                   # FastAPI entrypoint: mounts /api/* and /mcp
│   │   ├── config.py                 # Pydantic Settings (.env)
│   │   ├── db.py                     # Async SQLAlchemy engine & session factory
│   │   ├── models/                   # ORM models (User, Restaurant, Dish, Cart, Order, Confirmation)
│   │   ├── schemas/                  # Shared Pydantic v2 contracts & Error taxonomy
│   │   ├── repositories/             # Pure DB queries & atomic confirmation SQL
│   │   ├── safety/                   # Deterministic validators (diet, allergen, budget, availability, confirmation)
│   │   ├── services/                 # Commerce business logic (search, cart, preview, order, eta, simulator)
│   │   ├── auth/                     # JWT, Argon2, Bearer dependency, /api/eval/token
│   │   ├── api/                      # REST routes (/health, /api/auth/*, /api/eval/token, /api/genie/*)
│   │   ├── mcp/                      # Official MCP SDK Streamable HTTP server & 8 tool definitions
│   │   └── agent/                    # Genie LLM tool-calling loop, prompt builder, conversation state
│   ├── scripts/
│   │   ├── inspect_dataset.py        # Step-0 schema/quality profiler
│   │   ├── ingest_dataset.py         # Validated ingestion + audit report
│   │   └── seed_database.py
│   └── tests/
│       ├── unit/                     # Safety, ETA, confirmation, schemas
│       ├── integration/              # Full API + MCP + concurrency tests
│       └── adversarial/              # 14 adversarial + 6 prompt-injection tests
├── frontend/                         # Genie React + Vite + TypeScript app
│   ├── package.json
│   └── src/
│       ├── api/
│       ├── components/               # ChatPane, ToolTrace, RestaurantList, MenuView, CartPanel, ConfirmModal, OrderTracker
│       ├── hooks/
│       └── types/
├── evals/
│   ├── fixtures/                     # Multi-turn conversation fixtures for stateful intents
│   ├── runner.py
│   ├── evaluator.py
│   └── reports/
├── docker-compose.yml
├── .env.example
└── README.md
```

---

## 4. Key Component Decisions

### 4.1 MCP Transport & Session Behavior (`/mcp`)
- Implemented with the **official MCP Python SDK** using **Streamable HTTP**.
- Mounted on FastAPI at `/mcp`.
- Every HTTP request to `/mcp` resolves `Authorization: Bearer <token>` via ASGI middleware / dependency before invoking any tool, injecting `AuthenticatedUser` into request context.
- **Hosting Warning:** Do **not** deploy `/mcp` on short-lived serverless functions (e.g., AWS Lambda / Vercel Functions) where Streamable HTTP connections or background tasks get terminated. Deploy the backend container on a long-lived container host (**Render, Railway, Fly.io, or Docker VM**).

### 4.2 Genie Agent ↔ MCP Execution Boundary
- When a user sends a chat turn to `POST /api/genie/chat`:
  1. Load `conversation_state` from PostgreSQL (never rely only on client chat history).
  2. Run the native tool-calling loop (max 6–8 tool iterations per turn to prevent runaway loops).
  3. Each tool call emitted by the LLM is executed **through the MCP tool dispatcher** bound to the user's bearer token—so Genie experiences the exact same Pydantic validation, safety rejections, and confirmation requirements as Claude/Cursor.
  4. Stream SSE events to React (`token`, `tool_call`, `tool_result`, `cart_sync`, `confirmation_required`, `done`, `error`).
  5. React refreshes Cart and Order widgets **only from authoritative `tool_result` / `/api/cart` payloads**, never from natural-language assistant text.

### 4.3 Order Lifecycle Simulator
- Driven by a lightweight async background loop started in FastAPI `lifespan` (with DB-persisted `next_transition_at` timestamps on `orders` so restarts never strand active orders).
- **Documented Default Dwell Times** (configurable via env vars for fast testing vs. realistic demo):
  - `PLACED` → `ACCEPTED`: **20 seconds** (gives user/tests an explicit cancellation window)
  - `ACCEPTED` → `PREPARING`: **20 seconds** (cancellation still permitted in `ACCEPTED`, disallowed once `PREPARING` begins)
  - `PREPARING` → `OUT_FOR_DELIVERY`: **30 seconds**
  - `OUT_FOR_DELIVERY` → `DELIVERED`: **30 seconds**
- Every transition writes an immutable audit row to `order_events` inside a DB transaction using optimistic state checks (`WHERE status = :expected_prev_status`).

---

## 5. Deployment & Environment Variables

- **Frontend:** Vercel (`frontend/`, static SPA pointing to backend URL).
- **Backend + MCP + Simulator:** Render or Railway (single Dockerized FastAPI container).
- **Database:** Managed PostgreSQL (Neon or Supabase PostgreSQL; local `docker-compose.yml` for dev/tests).

Required `.env` keys (commit `.env.example` only, never `.env`):
```env
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/twiggy_genie
JWT_SECRET=change-me-in-production
JWT_ALGORITHM=HS256
JWT_EXPIRE_MINUTES=1440
LLM_PROVIDER=gemini
LLM_API_KEY=
LLM_MODEL=gemini-2.5-flash
HIGH_VALUE_ORDER_THRESHOLD_INR=2000.00
CONFIRMATION_TTL_SECONDS=300
ORDER_SIMULATOR_ENABLED=true
ORDER_STEP_DELAY_SECONDS=20
ALLOWED_ORIGINS=http://localhost:5173
ENVIRONMENT=development
```
