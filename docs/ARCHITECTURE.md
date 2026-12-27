# System Architecture — Twiggy Genie

## 1. Architectural Pattern: Modular Monolith

Twiggy Genie runs as **one FastAPI backend process** with strict internal module boundaries:

- **Why:** Eliminates internal HTTP hops, removes service-to-service token-forwarding drift, halves deployment complexity on Render, and guarantees zero logic duplication between REST, SSE chat, and `/mcp`.
- **Strict Layering Rules:**
  - `app/safety/` and `app/services/` have **zero imports** from `app/agent/`, LLM SDKs, or MCP transport.
  - `app/mcp/` and `app/api/` are thin authenticated adapters calling `app/services/`.
  - `app/agent/` (Genie LLM loop) calls `app/mcp/` tool handlers via `MCPToolBridge`—**never bypassing MCP** to call `repositories/` or `services/` directly.
  - In production (`ENVIRONMENT=production`), public `/mcp` strictly requires **OAuth 2.1 opaque access tokens** (`OAUTH_ALLOW_LEGACY_JWT=false`), while `/api/genie/chat` uses `MCPToolBridge(allow_first_party_jwt=True)` after `Depends(get_current_user)` verifies the web session JWT.

---

## 2. System Context & Request Flow

```mermaid
flowchart LR
    subgraph Clients
        EXT["External MCP Agents<br/>(Claude Code / Codex / Inspector)"]
        WEB["Twiggy Web App<br/>(React + Vite + TS + Vercel)"]
    end

    subgraph Monolith["FastAPI Modular Monolith (Render · Docker · Single Worker)"]
        OAUTH["OAuth 2.1 Auth Server<br/>(/.well-known/*, /register,<br/>/authorize, /token, /revoke)"]
        AUTH["Web Auth & Eval Token<br/>(/api/auth/*, /api/oauth/*,<br/>/api/eval/token [dev])"]
        MCP["Streamable HTTP MCP<br/>(/mcp, 8 Typed Tools)"]
        AGENT["Genie Agent Loop<br/>(/api/genie/chat SSE + Gemini Flash)"]
        SAFETY["Deterministic Safety Engine<br/>(Diet, Allergen, Budget, Availability)"]
        COMMERCE["Commerce & Confirmation Services<br/>(Search, Cart, Preview, Place, Cancel)"]
        SIM["Order Lifecycle Simulator<br/>(DB-backed Async Worker)"]
    end

    DB[("Neon PostgreSQL 16+<br/>(Users, Catalog, Carts,<br/>Confirmations, Orders, OAuth)")]

    EXT -->|"OAuth 2.1 PKCE Discovery"| OAUTH
    EXT -->|"Bearer OAuth Token + Streamable HTTP"| MCP
    WEB -->|"Bearer JWT + REST / Consent"| AUTH
    WEB -->|"Bearer JWT + SSE"| AGENT
    AGENT -->|"Authenticated MCPToolBridge"| MCP
    OAUTH --> DB
    AUTH --> DB
    MCP --> SAFETY
    MCP --> COMMERCE
    COMMERCE --> SAFETY
    COMMERCE --> DB
    SIM -->|"Atomic State Transitions"| DB
```

---

## 3. Data Model Overview

Full column specs, constraints, and atomic SQL live in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) and Alembic migrations `0001_initial_schema` & `0002_oauth_provider`.

```mermaid
erDiagram
    users ||--o{ carts : owns
    users ||--o{ confirmations : requests
    users ||--o{ orders : places
    users ||--o{ conversation_states : maintains
    users ||--o{ oauth_authorization_codes : authorizes
    users ||--o{ oauth_tokens : holds

    restaurants ||--o{ dishes : serves
    restaurants ||--o{ carts : targets
    restaurants ||--o{ orders : fulfills

    carts ||--o{ cart_items : contains
    dishes ||--o{ cart_items : references
    carts ||--o{ confirmations : binds_version

    confirmations ||--o| orders : consumed_by
    orders ||--o{ order_items : snapshots
    orders ||--o{ order_events : logs
    dishes ||--o{ order_items : references

    oauth_clients ||--o{ oauth_pending_requests : initiates
    oauth_clients ||--o{ oauth_authorization_codes : receives
    oauth_clients ||--o{ oauth_tokens : issued_to
```

**Core Integrity Invariants:**
- **Money:** `NUMERIC(10, 2)` in PostgreSQL, `Decimal` quantized to `0.01` in Python (zero `float` drift).
- **Single-restaurant active cart:** Partial unique index `uq_active_cart_per_user` on `carts(user_id) WHERE status = 'ACTIVE'`; monotonic `carts.version` invalidates stale confirmations on any mutation.
- **Single-use confirmations:** `place_order` runs `UPDATE confirmations SET consumed_at = now() WHERE id = :id AND user_id = :uid AND consumed_at IS NULL AND expires_at > now() ... RETURNING *` inside a transaction.
- **OAuth token hygiene:** Auth codes, access tokens, and refresh tokens are stored strictly as SHA-256 hex digests; confidential DCR `client_secret` values are Fernet-encrypted at rest; refresh token replay revokes the entire `family_id`.

---

## 4. Required Endpoints & MCP Tool Contracts

### 4.1 REST / SSE Endpoints (exact implemented routes)

| Group | Method & Path | Purpose |
|---|---|---|
| Health | `GET /health` | DB connectivity & simulator status |
| Eval | `POST /api/eval/token` | Mint isolated eval user JWT (disabled by default when `ENVIRONMENT=production`) |
| Web Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/profile` | Argon2 signup/login, profile read & safety-constraint updates |
| Catalog | `GET /api/restaurants`, `GET /api/restaurants/{restaurant_id}/menu` | Safety-filtered search & menu retrieval |
| Cart | `GET /api/cart`, `POST /api/cart/items`, `DELETE /api/cart` | Authoritative cart read, `add`/`set`/`remove`/`replace_cart`, clear |
| Orders | `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/{order_id}`, `POST /api/orders/{order_id}/cancel` | Preview confirmation, atomic placement, list/track, eligible cancel |
| Genie | `POST /api/genie/chat`, `GET /api/genie/conversations/{conversation_id}` | SSE streaming agent turn & server-side state fetch |
| OAuth UI | `GET /api/oauth/requests/{request_id}`, `POST /api/oauth/requests/{request_id}/decision`, `GET /api/oauth/connections`, `DELETE /api/oauth/connections/{client_id}` | Consent screen metadata, approve/deny, list & revoke connected agents |

### 4.2 Remote MCP & OAuth 2.1 Protocol Routes

- `POST` / `GET` / `DELETE` **`/mcp`** (Streamable HTTP transport)
- `GET /.well-known/oauth-protected-resource/mcp` (+ root alias `/.well-known/oauth-protected-resource`)
- `GET /.well-known/oauth-authorization-server`
- `GET` / `POST /authorize`, `POST /token`, `POST /register`, `POST /revoke`

### 4.3 Exact Eight MCP Tools (zero `user_id` parameters)

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Full typed Pydantic schemas in [MCP_TOOLS.md](MCP_TOOLS.md) and [API_CONTRACTS.md](API_CONTRACTS.md).

---

## 5. Architecture Trade-offs

| Decision | Chosen Approach | Trade-off / Alternative Rejected |
|---|---|---|
| **Service topology** | Single FastAPI modular monolith (`/api/*` + `/mcp` + simulator) | Rejected separate `commerce-api` / `mcp-server` microservices to avoid extra network hops, auth drift, and duplicate deployment ops. |
| **External MCP Auth** | Self-hosted OAuth 2.1 Authorization Server inside FastAPI + React `/oauth/consent` (Option B) | Zero extra SaaS dependency and full control over `users` mapping; trades off maintaining DCR/PKCE/refresh code instead of outsourcing to Auth0/WorkOS/Clerk. |
| **First-party chat vs. public `/mcp`** | `MCPToolBridge(allow_first_party_jwt=True)` only inside `/api/genie/chat` | Keeps public `/mcp` strictly OAuth 2.1-only in production while allowing web login JWTs to reuse the exact same MCP tool handlers. |
| **Catalog search** | Indexed PostgreSQL queries + deterministic Python safety filters | Rejected FAISS/Chroma/vector RAG — exact diet, allergen, price, ETA, and spice filters are relational and fail-closed, not semantic approximations. |
| **LLM token efficiency** | Compact `search_restaurants` to top 6 restaurants / 5 dishes *only in LLM `function_response`* | Keeps REST/MCP/UI payloads untouched while cutting Run 2 input tokens by `-55.5%` vs. Run 1. |
| **Order simulator & MCP sessions** | Single Uvicorn worker + DB-persisted `next_transition_at` | Simple and avoids duplicate simulator loops / session fragmentation; horizontal scaling would require Redis/shared session store and distributed rate limiting. |
| **DCR rate limiter** | Bounded in-memory per-IP sliding window (`register_buckets`) | Zero infra overhead for a single container; does not share state across multiple replicas (add Redis/edge limiting before autoscaling). |
| **Frontend routing** | Pathname check in `App.tsx` (`/oauth/consent`) + `frontend/vercel.json` rewrite | Avoided pulling `react-router` for a single secondary route; sufficient for a two-route SPA. |

---

## 6. Repository Structure

```text
twiggy_genie/
├── AGENTS.md                         # AI agent operating rules
├── render.yaml                       # Render Docker Web Service Blueprint (Oregon)
├── docker-compose.yml                # Local PostgreSQL 16
├── .env.example                      # Backend env var template
├── docs/                             # Engineering specs (PRD, API, MCP, Security, DB, Deployment, etc.)
├── data/source/twiggy_genie_v1/      # Canonical JSON/CSV dataset (R001..R120, D0001..D3000, intents.json)
├── backend/
│   ├── Dockerfile & .dockerignore    # Python 3.12-slim single-worker container
│   ├── pyproject.toml                # Deps (mcp>=2.4.0,<3 pinned)
│   ├── alembic/versions/             # 0001_initial_schema, 0002_oauth_provider
│   ├── app/
│   │   ├── main.py                   # FastAPI entrypoint: /api/*, /mcp, DCR rate limit
│   │   ├── config.py                 # Pydantic Settings + production fail-fast checks
│   │   ├── db.py                     # Async SQLAlchemy engine & session factory
│   │   ├── models/                   # User, Restaurant, Dish, Cart, Order, Confirmation, OAuth*
│   │   ├── schemas/                  # Pydantic v2 contracts & unified ErrorCode taxonomy
│   │   ├── safety/                   # Pure diet, allergen, budget, restaurant, injection validators
│   │   ├── services/                 # Search, cart, order, ETA, simulator
│   │   ├── auth/                     # Argon2, JWT, Bearer dependency, city defaults
│   │   ├── api/                      # REST/SSE routers (health, auth, eval, restaurants, cart, orders, genie, oauth)
│   │   ├── mcp/                      # Streamable HTTP /mcp, 8 tools, TwiggyOAuthProvider
│   │   └── agent/                    # GeminiFlashClient (w/ retry), prompt, orchestrator, MCPToolBridge
│   ├── scripts/                      # inspect_dataset.py, ingest_dataset.py
│   └── tests/                        # unit/, integration/ (incl. OAuth 2.1 + MCP), adversarial/ (15 cases)
├── frontend/                         # Vite + React + TypeScript + Tailwind + R3F
│   ├── .env.example                  # VITE_API_BASE_URL template
│   ├── vercel.json                   # SPA rewrite for /oauth/consent
│   └── src/
│       ├── api/client.ts             # Typed REST, SSE, and OAuth helpers
│       ├── store/appStore.ts         # Zustand auth/cart/UI store
│       └── components/
│           ├── commerce/             # AiOrderingSection, FormattedGenieText, ConnectMcpSection, AuthModal, OAuthConsentPage, CartDrawer, CheckoutConfirmModal, OrderTrackerModal, MenuModal
│           ├── sections/             # Navbar, HeroSection, CategoriesSection, WhyTwiggySection, ExperienceSection, TestimonialsSection, RestaurantsSection, FeaturedDishesSection, FinalCtaFooter
│           └── three/                # HeroPlateScene, Experience3DScene, TiltCard
├── evals/
│   ├── fixtures/                     # multi_turn.json, injection_probes.json
│   ├── intents/provided_intents.json # Synced 40 intents
│   ├── metrics.py, evaluator.py      # Pure metrics & DB-state evaluator
│   ├── runner.py, remote_runner.py   # Local & live-HTTPS evaluation runners
│   └── reports/                      # Measured JSON outputs (ingestion, baseline, Run 1, Run 2)
└── README.md
```

---

## 7. Order Lifecycle Simulator

- Async background loop started in FastAPI `lifespan`, reading DB-persisted `next_transition_at` on `orders` so restarts never strand active orders.
- Default dwell times (`ORDER_STEP_DELAY_SECONDS=20`):
  - `PLACED` → `ACCEPTED`: **20s** (cancellable)
  - `ACCEPTED` → `PREPARING`: **20s** (cancellable until `PREPARING`)
  - `PREPARING` → `OUT_FOR_DELIVERY`: **30s**
  - `OUT_FOR_DELIVERY` → `DELIVERED`: **30s**
- Transitions write immutable `order_events` audit rows atomically using `WHERE status = :expected_prev_status`.
