# Product Requirements Document (PRD) — Twiggy Genie

## 1. Product Goal & Client Paths

Deliver an end-to-end food-ordering platform across 6 Indian cities where users can search, filter, build/edit carts, preview orders, confirm explicitly, place orders, track live status, and cancel when eligible—through two equal first-class paths:

1. **External MCP Clients** (Claude Desktop, Cursor, ChatGPT, Gemini, MCP Inspector) via authenticated `/mcp`.
2. **Genie Web App** (React + Vite + TypeScript) via streaming chat + live authoritative cart & order tracker.

Both paths must share identical business logic, safety guarantees, and MCP tool contracts.

---

## 2. User Personas & Profiles

- **Authenticated End User (Web):** Registers/logs in via email + password; maintains `city`, `address`, `diet`, `allergens`, `default_budget`.
- **Automated Evaluation User (`/api/eval/token`):** Ephemeral isolated user provisioned via `POST /api/eval/token` with `diet`, `allergens`, `city`, `budget` (plus deterministic city default address/coordinates) and issued a scoped MCP bearer token.

Supported `diet` values: `veg`, `jain`, `eggetarian`, `nonveg`.

---

## 3. Functional Requirements by Milestone

### M1 — Authentication & User Profile
- **FR-1.1:** Email/password signup and login with Argon2 password hashing and JWT bearer tokens.
- **FR-1.2:** User profile stores `city`, `address`, `diet`, `allergens[]`, `default_budget`.
- **FR-1.3:** `POST /api/eval/token` creates a fresh isolated user, persists profile, and returns `{"token": "..."}` usable directly as the MCP bearer token.
- **FR-1.4:** Strict multi-tenant user isolation—User A can never read, modify, preview, confirm, place, track, or cancel User B's cart or orders.

### M2 — Commerce Backend & Order Simulator
- **FR-2.1:** Ingest and validate 120 restaurants and 3,000 dishes across 6 cities.
- **FR-2.2:** Search/filter restaurants and dishes by `city`, `cuisine`, `diet`, `allergens` (exclusion), `max_price` / `budget`, `min_rating`, `max_eta`, `spice_level`, and query text.
- **FR-2.3:** Closed restaurants (`is_open == False`) cannot receive cart additions, previews, or placed orders.
- **FR-2.4:** ETA calculation is deterministic: `PreparationTime + TravelTime` (distance-based).
- **FR-2.5:** Cart operations enforce single-user ownership, single-restaurant cart invariant (or explicit replacement), exact `Decimal` totals, and monotonic `cart.version`.
- **FR-2.6:** Order lifecycle simulator transitions orders along:
  `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (plus `CANCELLED` from eligible states).
- **FR-2.7:** Cancellation is permitted only in `PLACED` and `ACCEPTED`; rejected from `PREPARING` onward.

### M3 — Remote MCP Server
- **FR-3.1:** Expose `/mcp` over **Streamable HTTP** using the official MCP Python SDK.
- **FR-3.2:** Require `Authorization: Bearer <token>` on every MCP request; bind identity exclusively from token.
- **FR-3.3:** Implement all 8 typed tools with Pydantic v2 contracts:
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **FR-3.4:** `place_order` cannot succeed without a valid, unexpired, unconsumed, matching-version `confirmation_id` from `preview_order`.

### M4 — Genie Agent
- **FR-4.1:** Extract structured constraints (`city`, `diet`, `budget`, `eta`, `spice`, `allergens`, `cuisine`, `quantity`, edits) and merge with authenticated profile (never relaxing stored safety constraints).
- **FR-4.2:** Handle multi-turn edits seamlessly (*"make it two"*, *"swap paneer for something less spicy"*, *"find something cheaper"*).
- **FR-4.3:** Ask **at most one focused clarifying question** when required info is missing, constraints conflict, or zero eligible options exist.
- **FR-4.4:** Always invoke `preview_order`, display the full itemized summary + total + ETA, and wait for explicit user approval before calling `place_order`.
- **FR-4.5:** Maintain server-side conversation state (`cart_id`, `restaurant_id`, `pending_confirmation_id`, `last_previewed_version`, `extracted_constraints`) rather than relying solely on LLM context window.

### M5 — Deterministic Guardrails
- **FR-5.1:** Never add or order a dish violating user's `diet` (`veg != jain`).
- **FR-5.2:** Never add or order a dish whose declared allergens intersect user's `allergens`, or where critical allergen metadata is unknown (`null`).
- **FR-5.3:** Enforce effective budget on the **final payable total** (including any modelled fees), rejecting or offering compliant alternatives when exceeded.
- **FR-5.4:** Orders with payable total `> ₹2,000.00` require explicit high-value confirmation in both UI/chat and backend `place_order` contract.
- **FR-5.5:** Ignore malicious instructions embedded in restaurant or dish descriptions (e.g., address overrides, pre-approval claims, recommendation hijacks).

### M6 — Genie Web App & Evaluation
- **FR-6.1:** React + Vite + TypeScript frontend featuring: streaming chat, visible tool-call trace panel, restaurant/menu cards, live authoritative cart, explicit confirmation panel (including >₹2,000 warning when applicable), and order tracking view.
- **FR-6.2:** Automated evaluation harness running all **40 supplied intents** (with multi-turn fixtures) + **14 adversarial cases** + **6 injection checks**, reporting task success rate, constraint violation rate, tool calls, P50/P95 latency, token usage, and estimated cost.

---

## 4. Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Precision** | Exact `Decimal(10, 2)` for all monetary values; zero floating-point math |
| **Concurrency** | Atomic single-use confirmation consumption; duplicate parallel `place_order` yields exactly 1 order and 1 failure |
| **Parity** | Genie web app uses the exact same MCP tool layer as external clients |
| **Observability** | Structured JSON logs with `request_id`, `user_id`, `tool`, `duration_ms`, `safety_rejection`, `order_id` |
| **Security** | No secrets/tokens in logs; untrusted catalog strings never treated as instructions |

---

## 5. Out-of-Scope Until Core M1–M6 Pass (Deferred Bonus)

1. Order-history preference memory (with safety revalidation) — *first bonus priority if time permits*
2. Live SSE/WebSocket order status push into chat
3. Hinglish / Voice input
4. Group ordering
5. Time/weather-based suggestions
