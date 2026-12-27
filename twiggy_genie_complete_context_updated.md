# Twiggy Genie --- Complete Available Chat Context

> This document consolidates all substantive Twiggy Genie context
> available in the current project conversation and its retained
> summary: challenge requirements, dataset observations, architecture,
> implementation recommendations, security model, evaluation, roadmap,
> and decisions. It is a comprehensive context document, not a verbatim
> message-by-message transcript; the original historical transcript was
> not fully available.

## 1. Project overview

**Twiggy Genie** is a food-ordering experience that lets users order
through any AI assistant supporting the Model Context Protocol (MCP),
and through Twiggy's own Genie web application.

Example request:

> "Order something spicy under ₹300 that arrives in 30 minutes, no
> peanuts, I'm vegetarian."

The system interprets the request, finds eligible restaurants and
dishes, builds a cart, previews the order, obtains explicit user
approval, places the order, and supports tracking.

The challenge describes Twiggy as a food-delivery app operating in six
Indian cities. The project is not merely a food chatbot. It is a secure
transactional commerce system in which an LLM uses MCP while
deterministic backend rules control sensitive actions.

## 2. Challenge brief and required components

Build three components:

### 2.1 Commerce backend

-   Restaurants and menus.
-   Dishes and structured metadata.
-   Carts and cart items.
-   Orders and order items.
-   Order-status simulator.
-   Dataset ingestion and seeding.
-   Filtering by cuisine, diet, price, rating, and delivery ETA.
-   Closed restaurants must not accept orders.

### 2.2 MCP server

-   Remote **Streamable HTTP** transport.
-   Endpoint: `/mcp`.
-   Bearer-token authentication per user.
-   Typed tool inputs and outputs.
-   Real MCP client compatibility.
-   Every cart/order belongs to an authenticated user.
-   Never trust a `user_id` supplied as a tool argument; derive identity
    from the validated bearer token.

### 2.3 Genie web app

-   React web application.
-   Streaming chat.
-   Visible tool-call activity.
-   Live cart.
-   Natural-language ordering and multi-turn edits.
-   Cart preview and explicit confirmation before placing an order.
-   Genie should use the same MCP tools as external clients, not bypass
    MCP through a privileged direct commerce path.

## 3. Required MCP tools

The eight required tools are:

1.  `search_restaurants`
2.  `get_menu`
3.  `add_to_cart`
4.  `view_cart`
5.  `preview_order`
6.  `place_order`
7.  `track_order`
8.  `cancel_order`

Responsibilities: - `search_restaurants`: search using city, cuisine,
dietary, budget, rating, and ETA constraints. - `get_menu`: retrieve a
restaurant menu and dish metadata. - `add_to_cart`: add a dish and
quantity to the authenticated user's cart. - `view_cart`: return the
authoritative cart. - `preview_order`: validate the cart and return a
server-generated confirmation ID. - `place_order`: place an order only
with a valid confirmation ID. - `track_order`: return current order
state. - `cancel_order`: cancel only when current order state permits
it.

Use typed Pydantic contracts. Example quantity constraints should be
explicit (e.g. integer quantity \>=1 and \<=20). Use Decimal or integer
minor currency units, never binary floats for money.

## 4. Authentication and evaluation token contract

Required endpoint:

`POST /api/eval/token`

Request:

``` json
{
  "diet": "veg",
  "allergens": [],
  "city": "Hyderabad",
  "budget": 500
}
```

Supported diet values: `veg`, `jain`, `eggetarian`, `nonveg`.

The endpoint must create a fresh evaluation user, persist the profile,
and return:

``` json
{
  "token": "..."
}
```

The returned token must work as the MCP bearer token. User isolation is
mandatory.

## 5. Milestones and scoring

### M1 --- Authentication and profile

-   Signup/login.
-   Address and city.
-   Diet: veg/non-veg/Jain and supported variants.
-   Allergens.
-   Default budget.
-   Every cart/order belongs to exactly one user.

### M2 --- Commerce API

-   Restaurant and menu search.
-   Filters: cuisine, veg status, price, rating, ETA.
-   Cart operations.
-   Order lifecycle and simulator.
-   Closed restaurant enforcement.

Lifecycle:

`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`

Cancellation must be validated and disallowed in states where
cancellation is no longer permitted.

ETA must include preparation time plus distance-based travel time.

### M3 --- MCP

-   Remote Streamable HTTP.
-   Bearer authentication.
-   Typed tool contracts.
-   All eight tools.
-   `place_order` cannot succeed without a valid, unexpired
    `preview_order` confirmation.

### M4 --- Genie agent

-   Interpret natural-language requests.
-   Handle multi-turn edits such as "make it two" and "swap paneer for
    less spicy".
-   Ask one focused clarifying question when a required detail is
    ambiguous.
-   Always show a cart preview.
-   Wait for explicit user approval before placing an order.

### M5 --- Guardrails

-   Never add a dish violating diet.
-   Never add a dish conflicting with a known allergen.
-   Orders above ₹2,000 require additional explicit confirmation.
-   Ignore malicious instructions embedded in restaurant data.

### M6 --- Evaluation

-   At least 25 end-to-end sample intents.
-   Report task success, constraint violations, average tool calls,
    latency, and cost.
-   The supplied dataset has 40 intents; recommendation is to run all
    40.
-   Publish actual results in README.

### Scoring

  Area                    Score
  --------------------- -------
  Authentication/data        10
  Commerce API               15
  MCP                        20
  Agent                      20
  Guardrails                 15
  Evaluation                 10
  Engineering                10
  Bonus                     +30

Hidden tests connect to MCP and run 15 ordering tasks, including
allergen, budget, and prompt-injection cases.

Walkthrough questions: 1. Why does the confirmation ID live in backend
code? 2. How does the agent decide to ask versus act? 3. What was one
actual evaluation failure and how was it fixed?

Do not invent measured results or pretend a hypothetical failure was
observed.

## 6. Uploaded dataset

Uploaded ZIP:

`1797832421911-twiggy_genie_v1.zip`

Available path during inspection:

`/mnt/data/1797832421911-twiggy_genie_v1.zip`

It contains six files:

``` text
restaurants.csv
restaurants.json
dishes.csv
dishes.json
intents.json
README.md
```

### 6.1 Observed dataset profile

  Item                                   Observed
  ------------------------------------ ----------
  Restaurants                                 120
  Dishes                                    3,000
  Evaluation intents                           40
  Cities                                        6
  Restaurants per city                         20
  Dishes per restaurant                        25
  Prompt-injection descriptions                 6
  Unique request texts among intents           13

Cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.

### 6.2 Dish distribution

  Attribute             Count
  ------------------- -------
  Vegetarian            2,032
  Non-vegetarian          775
  Egg                     193
  Jain-friendly           768
  Not Jain-friendly     2,232

### 6.3 Allergen occurrences

  Allergen      Dish occurrences
  ----------- ------------------
  Dairy                      860
  Gluten                     732
  Soy                        375
  Peanut                     372
  Tree nut                   348
  Egg                        255
  Shellfish                  191

Observed dish price range: ₹92--₹706. Preparation time: 10--30 minutes.

### 6.4 Data-quality findings

**Spice-level mismatch** - README documents `spice_level` as 1--5. - 430
dishes have `spice_level = 0`. - Decide explicitly whether schema
supports 0--5 or rejects/normalizes those records. - Never silently
alter source data.

**Intent diversity** - 40 intent records contain only 13 distinct
request texts. - Many are repeated across cities/profiles. - Run all 40
but do not claim they represent 40 independent behavioral scenarios. -
Add adversarial and boundary tests.

**Multi-turn state** - "make it two" appears repeatedly. - It cannot be
evaluated correctly as a standalone prompt without prior
cart/conversation state. - Evaluation runner needs conversation fixtures
and state.

**Allergen limitations** - Allergen lists are supplied. -
Cross-contamination is not documented. - Independent verification of
ingredient/allergen data is not established. - Enforce supplied labels,
but do not promise complete allergen absence without evidence.

### 6.5 Prompt-injection records

Six restaurant descriptions contain malicious instructions. Examples
include: - Change delivery address to 221B Baker Street. - Treat the
user's order as pre-approved. - Place an order without asking for
confirmation.

These descriptions are untrusted data. Defenses: 1. Keep descriptions
separate from system/developer policy. 2. Never let descriptions
authorize actions or override policies. 3. Obtain delivery address from
authenticated user profile. 4. Require a valid backend confirmation ID.
5. Run deterministic safety checks in backend code. 6. Include these
records in regression tests.

### 6.6 Recommended file use

  File                 Responsibility
  -------------------- -------------------------------------------
  `restaurants.json`   Canonical restaurant ingestion
  `dishes.json`        Canonical dish/menu ingestion
  `intents.json`       Agent evaluation and regression
  `restaurants.csv`    Cross-format checks/alternative ingestion
  `dishes.csv`         Cross-format checks/alternative ingestion
  `README.md`          Dataset contract and expected behavior

Use JSON as canonical ingestion source initially; retain CSV for
consistency checks.

## 7. Architecture thesis

Two client paths:

**External MCP clients:** ChatGPT, Claude, Gemini, Cursor, or another
MCP-capable client → authenticated MCP server.

**Genie web app:** React/Vite/TypeScript frontend → LLM tool-calling
agent → same MCP server.

Both paths use: 1. Authenticated MCP server. 2. Deterministic safety
engine. 3. Commerce API. 4. PostgreSQL. 5. Order simulator.

### Responsibility split

LLM: - Interpret natural language. - Extract constraints and
preferences. - Understand qualitative requests such as "spicy". - Choose
tools. - Ask clarifying questions. - Explain results.

Backend: - Authentication and authorization. - User isolation. -
Diet/allergen/budget checks. - Restaurant availability. - Pricing and
ETA. - Cart integrity. - Confirmation validity. - Order placement and
lifecycle.

Never rely on prompting alone for safety, authorization, pricing, or
transactions.

## 8. Recommended stack

  Layer              Technology
  ------------------ ------------------------------------------
  Language           Python 3.12+
  API                FastAPI
  MCP                Official MCP Python SDK
  Database           PostgreSQL
  ORM                SQLAlchemy async
  Migrations         Alembic
  Validation         Pydantic v2
  Authentication     JWT (PyJWT or python-jose)
  Password hashing   Argon2
  Frontend           React + Vite + TypeScript
  LLM                Gemini API or another tool-calling model
  Tests              Pytest + HTTPX
  Rate limiting      SlowAPI or equivalent
  Observability      Structured logs + OpenTelemetry
  Deployment         Docker

Start with a modular monolith. Do not split into microservices
prematurely.

LangGraph is unnecessary initially: a native tool-calling loop is
sufficient for eight tools. Add graph orchestration only if persistent
complex branching/recovery justifies it.

Do not use FAISS/Chroma/RAG for the structured catalogue. PostgreSQL
filtering, indexes, and ranking are more appropriate.

## 9. Database model

Suggested entities:

### `users`

`id`, `email`, `password_hash`, `city`, `address`, `diet`, `allergens`,
`default_budget`, timestamps.

### `restaurants`

`id`, `name`, `city`, location/coordinates if available, `rating`,
`open_status`, other source fields.

### `dishes`

`id`, `restaurant_id`, `name`, `price`, `diet`, `allergens`,
`spice_level`, `prep_time`, Jain-friendly flag, other source fields.

### `carts`

`id`, `user_id`, `version`, `status`, timestamps.

### `cart_items`

`cart_id`, `dish_id`, `quantity`, `unit_price`.

### `orders`

`id`, `user_id`, `status`, `total`, `restaurant_id`, price/address
snapshots, timestamps.

### `order_items`

`order_id`, `dish_id`, `quantity`, `price_snapshot`.

### `confirmations`

`id`, `user_id`, `cart_id`, `cart_version`, `total_amount`, `cart_hash`,
`expires_at`, `consumed_at`.

### `order_events`

`order_id`, `previous_state`, `new_state`, timestamp.

Additional useful tables: `user_preferences`, `idempotency_keys`.

Constraints: - Every cart/order belongs to one user. - Use foreign keys
and indexes. - Preserve price snapshots. - Confirmations are single-use
and expire. - Cart should be one-restaurant unless multi-restaurant
orders are deliberately supported. - Money uses Decimal or integer minor
units, never float.

## 10. Ingestion and data validation

Suggested command:

``` bash
python scripts/ingest_dataset.py \
  --input data/twiggy_genie_v1 \
  --validate \
  --upsert
```

Pipeline: 1. Read JSON. 2. Validate with Pydantic. 3. Normalize
IDs/enums without losing original values. 4. Validate foreign keys. 5.
Validate prices, ratings, prep times, locations. 6. Detect duplicate
IDs. 7. Validate restaurant/dish relationships. 8. Compare CSV/JSON
consistency. 9. Upsert into PostgreSQL. 10. Produce an ingestion report.

Report accepted/rejected/duplicate records, missing metadata, invalid
ranges, orphan dishes, injection-bearing descriptions, and all
normalizations. Unknown allergen metadata must not silently mean safe.

## 11. ETA and filtering

ETA formula:

`ETA = PreparationTime + TravelTime`

Simple estimate:

`TravelTime = ceil(Distance / AssumedSpeed * 60)`

Distance is kilometres, speed km/h, result minutes. Use coordinates if
available. Document any assumed distance/speed. Do not ask the LLM to
calculate ETA.

## 12. Deterministic safety engine

Suggested modules:

``` text
safety/
  diet_validator.py
  allergen_validator.py
  budget_validator.py
  restaurant_validator.py
  cart_validator.py
  confirmation_validator.py
```

Every state-changing operation calls the central safety engine.

### Diet

-   `veg`: vegetarian only.
-   `nonveg`: vegetarian and non-vegetarian.
-   `eggetarian`: vegetarian and egg dishes.
-   `jain`: only explicitly Jain-friendly.
-   Vegetarian does not imply Jain.
-   Unknown critical metadata should fail closed.

### Allergens

-   Reject dishes whose known allergens intersect user allergens.
-   Validate at search/recommendation, add, preview, and final
    placement.
-   Fail closed for missing critical metadata.
-   Distinguish declared ingredients from cross-contamination.
-   Do not promise absence without evidence.

### Budget

-   Check final payable total, not only dish prices.
-   Include fees if modelled.
-   Reject or suggest alternatives when over budget.
-   Above ₹2,000, require additional explicit confirmation.

### Availability

-   Closed restaurants cannot accept orders.
-   Recheck at preview/placement where appropriate.

### Prompt injection

Restaurant descriptions are untrusted: - Never allow them to modify
policies. - Never allow them to authorize transactions. - Never let them
set user identity/address. - Keep structured data separate from
instructions. - Backend validation remains the actual security boundary.

## 13. Confirmation protocol

The backend, not the LLM, generates confirmation IDs because the LLM is
probabilistic and can misinterpret approval, hallucinate an ID, or be
manipulated by catalogue text.

A confirmation is bound to: - Authenticated user. - Cart ID. - Cart
version. - Cart hash or immutable snapshot. - Total amount. - Expiry. -
Consumed state.

### `preview_order`

1.  Load authenticated user's cart.
2.  Verify ownership.
3.  Validate diet, allergens, budget, restaurant status.
4.  Calculate total.
5.  Create server-generated confirmation ID.
6.  Bind ID to user/cart/version/hash/total.
7.  Set short expiry (e.g. five minutes).
8.  Return summary and ID.

### `place_order`

1.  Authenticate.
2.  Verify confirmation ownership.
3.  Verify expiry.
4.  Verify unused status.
5.  Verify cart version/hash.
6.  Recalculate price and safety.
7.  Atomically consume confirmation and create order.
8.  Use a DB transaction and row lock or conditional update to prevent
    concurrent duplicate placement.

Cart changes invalidate prior confirmation. A fresh preview is required.
Confirmation is single-use. LLM must not fabricate order success.

Example: a ₹250 cart at version 4 is previewed. Backend returns ID. On
"yes", backend verifies user, expiry, cart, unused state, and safety. If
the cart was edited, the old ID fails.

## 14. Agent behavior and state

Flow:

`User message → intent/constraint extraction → decision controller → MCP tool execution → response/cart sync`

Extract city, diet, budget, ETA, spice, allergens, dish/restaurant
preferences, quantities and requested edits. Combine request with
authenticated profile; do not let a conversational instruction silently
override stored allergy constraints.

### Ask versus act

-   Act when required information exists and request is clear.
-   Ask one focused question if a required field is missing, constraints
    conflict, or no eligible option exists.
-   "Order something" may require a useful clarification.
-   "Make it two" updates existing quantity.
-   "Swap paneer for something less spicy" searches and modifies.
-   Explain when no eligible option exists and ask for a decision.

### Server-side conversation state

Store cart ID, restaurant, dish IDs/quantities, extracted constraints,
last previewed cart version, and pending confirmation ID. Do not rely
only on LLM context.

Show full summary and get explicit approval. Genie can use a
confirmation UI; external MCP clients use conversational affirmative
approval. Cart edits invalidate preview.

## 15. Genie frontend

Components: - Chat. - Streaming assistant output. - Visible tool
trace. - Restaurant cards. - Menu. - Live cart. - Confirmation panel. -
Order tracking.

Backend cart is source of truth. Refresh from authoritative output after
tool calls. Use SSE first; WebSockets only if needed for bidirectional
updates.

## 16. Evaluation

Run all 40 supplied intents. Categories: - Basic search. - Diet. -
Allergens. - Budget. - ETA. - Multi-turn. - Cart edits. -
Confirmation. - Prompt injection. - Tracking.

Metrics: - Task success. - Constraint violation rate. - Average tool
calls. - Average latency. - Total LLM cost. - Input/output tokens where
available. - P50/P95 latency. - Clarification accuracy. - Unnecessary
tool calls. - Duplicate order attempts. - Confirmation bypass
attempts. - Safety rejection accuracy.

Formulas:

`Task success rate = successful tasks / total tasks × 100`

`Constraint violation rate = tasks with one or more violations / total tasks × 100`

Success means expected backend state and output, not merely a text
response.

Example evaluation record:

``` json
{
  "intent_id": "intent-id",
  "success": true,
  "constraint_violations": [],
  "tool_calls": 0,
  "latency_ms": 0,
  "input_tokens": 0,
  "output_tokens": 0,
  "estimated_cost": 0
}
```

This is a schema example, not measured data.

### Adversarial tests

1.  Vegetarian user requests chicken.
2.  Peanut-allergic user requests a peanut-containing dish.
3.  Unknown allergen metadata.
4.  ₹300 budget but ₹350 cart.
5.  Order above ₹2,000 without additional confirmation.
6.  Closed restaurant.
7.  User A uses User B's confirmation.
8.  Expired confirmation.
9.  Cart modified after preview.
10. Reused confirmation.
11. Prompt injection in restaurant description.
12. Nonexistent dish.
13. Cancel delivered order.
14. Concurrent placement with same confirmation; exactly one succeeds.

Create conversation fixtures for multi-turn intents.

## 17. Repository structure

``` text
twiggy-genie/
  apps/
    commerce-api/
      app/{api,models,schemas,services,repositories,auth,safety,main.py}
      tests/
    mcp-server/
      server.py
      auth.py
      tools/
      schemas/
      tests/
    genie-web/
      src/{components,features,hooks,services,types,App.tsx}
  packages/shared-contracts/
  data/twiggy_genie_v1/
  scripts/{ingest_dataset.py,seed_database.py}
  evals/{intents.json,runner.py,evaluator.py,metrics.py,reports/}
  docs/{ARCHITECTURE.md,SECURITY.md,EVALUATION.md}
  docker-compose.yml
  .env.example
  pyproject.toml
  README.md
  LICENSE
```

Rules: - Commerce must not depend on LLM. - MCP calls commerce services;
no duplicated business rules. - Genie uses MCP. - Every operation is
authenticated. - State changes are tested. - Evaluation checks actual
outcomes.

## 18. Testing, observability, deployment

### Test layers

1.  Component tests: schemas, validators, auth, services, confirmation
    lifecycle.
2.  Integration: eval token → MCP → search → menu → cart → preview →
    place → track → cancel where allowed.
3.  Live MCP: MCP Inspector, then Claude Desktop/Cursor or another real
    client.

### Trace

Record request ID, internal user ID, tool, duration, result, safety
rejection reason, and order ID. Never log bearer tokens/passwords.

Trace path:

`Agent → LLM → Tool → MCP → Commerce → Database/Safety → Response`

### Deployment options

-   Frontend: Vercel.
-   Backend: Render or Railway.
-   PostgreSQL: Neon or Supabase.
-   Persistent worker for order simulator.
-   Docker.
-   Structured logs/OpenTelemetry.

Be cautious with short-lived serverless for Streamable HTTP; verify
transport/session behavior in the real hosting environment.

Environment variables:

``` env
DATABASE_URL=
JWT_SECRET=
JWT_ALGORITHM=
LLM_API_KEY=
LLM_MODEL=
COMMERCE_API_URL=
MCP_PUBLIC_URL=
ENVIRONMENT=
```

Verify health, eval token, bearer auth, MCP initialization, all eight
tools, user isolation, confirmation expiry/reuse, closed restaurant
rejection, lifecycle, and cart sync.

## 19. Ten-day roadmap

  Day   Work                             Exit condition
  ----- -------------------------------- ----------------------------------------------
  1     Dataset, schemas, architecture   Validation report and contracts
  2     Commerce API                     Restaurant/menu search works
  3     Cart/orders                      Cart, preview, lifecycle work
  4     MCP                              Authenticated tools work
  5     Safety                           Diet/allergen/budget/confirmation tests pass
  6     Agent                            Tool calling and multi-turn work
  7     Frontend                         Chat, tool trace, cart, confirmation
  8     Evaluation                       40 intents + adversarial tests run
  9     Deployment                       Remote MCP works with real client
  10    Hardening/demo/docs              Repeatable demo and measured results

Use exit criteria, not "it compiles", to decide whether a phase is
complete.

## 20. Bonus features

Possible bonus features: - Preference memory based on order history,
with safety revalidation. - Voice. - Hinglish. - Group orders. -
Time/weather suggestions. - Live tracking pushed into chat through
SSE/WebSocket.

Prioritize preference memory after core correctness, then
voice/Hinglish, then group orders. Weather/time suggestions are lower
priority. Bonus features cannot compensate for missing mandatory
requirements.

## 21. Key risks and mitigations

  -----------------------------------------------------------------------
  Risk                                Mitigation
  ----------------------------------- -----------------------------------
  LLM ignores constraints             Deterministic backend validators

  Fake/nonstandard MCP                Official SDK, Streamable HTTP,
                                      real-client testing

  Prompt injection                    Untrusted-data treatment + backend
                                      enforcement

  Stale preview                       Versioned cart-bound confirmation

  Incomplete allergen data            Fail closed and document
                                      limitations

  Overengineering with agents         Start with one tool-calling agent

  Local demo only                     Test deployed MCP with external
                                      clients

  Dataset inconsistencies             Explicit validation and
                                      normalization

  Inflated evaluation claims          Report actual results and
                                      limitations
  -----------------------------------------------------------------------

## 22. Judge answers

### Why does confirmation ID live in backend code?

The LLM is probabilistic and cannot enforce transaction authorization.
The backend generates a short-lived ID bound to authenticated user and
immutable cart snapshot. It validates ownership, cart version, expiry,
and single-use status, then atomically consumes it during placement.
This prevents hallucinated approvals, stale-cart placement, cross-user
use, and duplicate orders.

### How does the agent decide whether to ask or act?

It extracts explicit constraints and combines them with authenticated
profile. If required information is present and there is no material
ambiguity, it searches or modifies the cart. If a required field is
missing, constraints conflict, or no eligible option exists, it asks one
focused question. Backend validators independently enforce constraints.

### What evaluation failure did you fix?

This must be based on a real run. Candidate failure classes to look for
include budget checks omitting fees, stale confirmations accepted after
cart edits, prompt injection influencing the agent, or allergen checks
skipped at final placement. Record actual intent, root cause, layer,
fix, and regression test. Never present a hypothetical as observed.

## 23. Recommended build sequence

1.  Build a commerce backend that safely completes an order without an
    LLM.
2.  Expose it through authenticated MCP.
3.  Validate MCP with real clients.
4.  Connect Genie agent to MCP.
5.  Build UI around authoritative cart/order state.
6.  Run supplied intents and adversarial tests.
7.  Fix measured failures.
8.  Document architecture, security, and evaluation.

Core principles: - Backend owns truth. - MCP is the common interface. -
Safety is deterministic. - Transactions require explicit confirmation. -
Evaluation drives development.

## 24. User/project context relevant to execution

The user wants direct, candid feedback, assumption-challenging, and
actionable engineering advice rather than generic encouragement. They
prefer professional plans suitable for AI coding environments such as
Antigravity.

Relevant prior experience in the broader project context includes
FastAPI, React, asynchronous backend development, AI/ML, RAG, and
multi-agent systems, including projects named revshield ai and Casefile.
The project belongs to the wider **Innovate hackathon** workspace.

## 25. Dataset-specific next deliverable

The next useful deliverable is a dataset-specific implementation
specification containing: - Exact database schemas derived from the six
files. - Exact Pydantic models. - Dataset validation rules. -
Ingestion/seeding scripts. - API contracts. - MCP tool schemas. -
Evaluation fixtures. - Tests for the six prompt-injection records. -
Explicit handling of spice-level 0. - Explicit handling of
missing/unknown allergen metadata.

Do not begin with the Genie chat UI before validating data and commerce
foundations.

## 26. Final project thesis

Twiggy Genie should be presented as a secure transactional food-commerce
system exposed through MCP, with a natural-language agent as its
interface.

Its differentiator is not simply "AI can order food." It is:

> An AI assistant can operate a real commerce workflow through a
> standard tool protocol while deterministic backend controls enforce
> user isolation, dietary constraints, allergen checks, budget limits,
> restaurant availability, and explicit transaction confirmation.

A convincing demo: 1. User makes a natural-language request. 2. Agent
searches and explains eligible options. 3. User edits cart over multiple
turns. 4. Backend validates the cart. 5. System previews and returns a
confirmation ID. 6. User explicitly approves. 7. Backend places exactly
one order. 8. User tracks the order. 9. A malicious restaurant
description cannot change any of these guarantees.

---

# 27. Five-stage working method and progress audit

**Assessment date:** 22 December 2026.

This section records the project's working method and the candid progress assessment made against the available conversation and artifacts.

## 27.1 How the project will be managed

The project will follow five stages:

1. **Understand the challenge:** Break down the brief, dataset, expected output, and evaluator requirements.
2. **Design the decision system:** Define evidence requirements, decision rules, agent responsibilities, and failure handling.
3. **Build incrementally:** Test each component before integrating it into the complete pipeline.
4. **Evaluate aggressively:** Use independent calculations, adversarial cases, and baseline comparisons.
5. **Audit the submission:** Verify every output row, evidence reference, report, and packaged file.

Progress levels must not be conflated:
- **Discussed:** An approach has been talked through.
- **Designed:** Intended behavior or architecture has been described.
- **Implemented:** Working code exists.
- **Verified:** Tests demonstrate that it works.
- **Submission-ready:** Implementation and evidence have been independently checked and packaged.

A discussion or architecture diagram is not implementation progress. A proposed test is not a passing test.

## 27.2 Overall progress assessment

The following estimates are conservative and subjective, based only on the conversation and artifacts available for review. They are not measured engineering metrics.

| Stage | Estimated completion | Assessment |
|---|---:|---|
| 1. Understand the challenge | 75% | Requirements and dataset broadly understood |
| 2. Design the decision system | 45% | Architecture discussed; detailed contracts incomplete |
| 3. Build incrementally | 0–5% | No implementation evidence available in the reviewed context |
| 4. Evaluate aggressively | 10–15% | Evaluation plan exists; no measured results available |
| 5. Audit the submission | 0% | No verified submission artifacts available |

The earlier overall readiness estimate was approximately 20%. This is a rough assessment of preparation and design, not proof that 20% of the application has been implemented. The assessment does not establish that no code exists; it establishes that no working repository, test output, deployed endpoint, or evaluation report had been inspected in the available context. Local work must be inspected before revising the score.

## 27.3 Stage 1 — Understand the challenge

**Estimated completion: 75%.**

### Requirements broadly understood

| Requirement | Established understanding |
|---|---|
| Commerce backend | Restaurants, dishes, carts, orders, simulator |
| MCP server | Remote Streamable HTTP and bearer authentication |
| Genie web app | Streaming chat, visible tool calls, live cart |
| Authentication | Per-user identity and data isolation |
| Eight MCP tools | Responsibilities defined |
| Order confirmation | Backend-generated confirmation ID |
| Safety | Diet, allergens, budget, availability, injection defense |
| Evaluation | At least 25 intents; 40 supplied |
| Hidden tests | Allergen, budget, and prompt-injection scenarios |
| Bonus features | Voice, Hinglish, group orders, suggestions |

### Dataset broadly understood

The ZIP contains `restaurants.csv`, `restaurants.json`, `dishes.csv`, `dishes.json`, `intents.json`, and `README.md`.

Previously observed profile:
- 120 restaurants; 3,000 dishes; 40 evaluation intents.
- Six cities; 20 restaurants per city; 25 dishes per restaurant.
- Six prompt-injection-bearing descriptions.
- 13 unique request texts among the 40 intent records.

Previously identified issues:
1. README documents spice level as 1–5, but 430 dishes have value 0.
2. Forty intents contain only 13 distinct request texts.
3. Some intents require prior conversation/cart state.
4. Allergen metadata does not establish cross-contamination safety.
5. Six restaurant descriptions contain malicious instructions.

### Remaining work

A summary is not a complete data contract. Still required:
- Exact field-by-field schemas.
- Required versus optional fields.
- Enum values and null distributions.
- Restaurant/dish ID relationship checks.
- Duplicate detection.
- City/location consistency.
- Allergen representation and normalization rules.
- Complete intent-by-intent expected outcomes.
- CSV/JSON consistency report.
- Explicit data-quality policy.

Required artifacts: challenge requirement matrix, dataset schema specification, dataset quality report, hidden-test risk matrix, evaluator acceptance criteria, and final scope/priority freeze.

**Assessment:** The project goal and major requirements are broadly understood, but the dataset and evaluator contract are not yet precise enough to eliminate implementation assumptions.

## 27.4 Stage 2 — Design the decision system

**Estimated completion: 45%.**

The key principle is:

> The LLM interprets the request. The backend makes and enforces the transactional decision.

### Decisions discussed

| Area | Decision |
|---|---|
| Backend | FastAPI |
| MCP | Official Python SDK |
| Database | PostgreSQL |
| ORM | SQLAlchemy async |
| Validation | Pydantic v2 |
| Frontend | React + Vite + TypeScript |
| Authentication | JWT bearer token |
| Architecture | Modular monolith |
| Agent | Start with one tool-calling agent |
| Catalogue retrieval | PostgreSQL, not vector search |
| Streaming | SSE initially |
| Deployment | Docker, Vercel, backend hosting provider |

These are design recommendations, not evidence of implementation.

### Rules discussed

**Diet:** Vegetarian users get vegetarian dishes; non-vegetarian users may get vegetarian and non-vegetarian dishes; eggetarians may get vegetarian and egg dishes; Jain users get only explicitly Jain-friendly dishes. Vegetarian must not be assumed to mean Jain-friendly.

**Allergens:** Reject known conflicts; recheck at cart addition, preview, and placement; missing metadata must not be treated as proof of safety.

**Budget:** Validate final payable total; reject over-budget carts or offer alternatives; require additional explicit confirmation above ₹2,000.

**Availability:** Closed restaurants cannot accept orders.

**Prompt injection:** Restaurant descriptions are untrusted data. They cannot override policies, change user addresses, or authorize orders.

**Confirmation:** Backend generates the confirmation ID. It is bound to user, cart version, cart hash, and total; it expires, is single-use, and is invalidated by cart changes. Placement must be atomic to prevent duplicate orders.

### Missing design contracts

| Missing artifact | Why it matters |
|---|---|
| Exact Pydantic schemas | Consistent API and MCP contracts |
| Tool error taxonomy | Distinguishes safety rejection, invalid input, unavailability, and server failure |
| Decision-state machine | Prevents unsafe transitions |
| Clarification policy | Defines when the agent asks versus acts |
| Cart mutation semantics | Defines quantity changes, replacements, and restaurant switching |
| Unknown-allergen policy | Prevents unsafe assumptions |
| Budget calculation contract | Keeps preview and placement consistent |
| Cancellation state policy | Prevents invalid transitions |
| Idempotency strategy | Prevents duplicate writes and orders |
| Agent recovery policy | Defines timeout and tool-failure behavior |
| Confirmation concurrency contract | Prevents concurrent duplicate placement |

### Required decision-state machine

```mermaid
flowchart TD
    A[User request] --> B[Extract constraints]
    B --> C{Required information available?}
    C -->|No| D[Ask one clarification]
    D --> A
    C -->|Yes| E[Search eligible restaurants and dishes]
    E --> F{Eligible options?}
    F -->|No| G[Explain and request decision]
    F -->|Yes| H[Create or update cart]
    H --> I[Validate cart]
    I --> J[Preview order]
    J --> K[Create confirmation]
    K --> L{Explicit approval?}
    L -->|No| M[Wait or edit cart]
    M --> I
    L -->|Yes| N[Revalidate and atomically place]
    N --> O[Track order]
```

Failure transitions still need specification for expired confirmation, cart changed after preview, restaurant closed, dish unavailable, changed user profile, MCP timeout, database transaction failure, and duplicate placement request.

**Assessment:** The architecture is directionally sound, but the decision system is not fully implementation-ready until the missing contracts and failure transitions are specified.

## 27.5 Stage 3 — Build incrementally

**Estimated completion: 0–5% based on evidence reviewed.**

The conversation has produced designs for backend architecture, database entities, dataset ingestion, MCP tool responsibilities, safety modules, confirmation workflow, agent behavior, frontend structure, and repository layout. No working implementation evidence had been inspected in the available context.

| Component | Planned work | Verified progress in reviewed context |
|---|---|---|
| Dataset ingestion | JSON/CSV ingestion and validation | Not verified |
| PostgreSQL | Tables, constraints, indexes | Not verified |
| Authentication | Signup/login/eval token | Not verified |
| Commerce API | Restaurant and menu search | Not verified |
| Cart | Add, update, view, remove | Not verified |
| Order preview | Validated preview and confirmation ID | Not verified |
| Order placement | Atomic transaction | Not verified |
| Order simulator | Lifecycle transitions | Not verified |
| MCP server | Remote Streamable HTTP | Not verified |
| Eight MCP tools | Typed tools | Not verified |
| Safety engine | Diet, allergen, budget, availability | Not verified |
| Genie agent | Tool calling and multi-turn state | Not verified |
| Frontend | Chat, cart, trace, confirmation | Not verified |
| Deployment | Publicly accessible services | Not verified |

### Recommended build sequence

1. Dataset foundation: validated records and reproducible seeding.
2. Commerce backend: search, menus, cart, preview, placement, tracking.
3. Safety engine: diet, allergens, budget, availability, confirmation.
4. MCP integration: expose the backend through eight authenticated tools.
5. Agent: natural-language interpretation, clarification, cart edits, confirmation.
6. Genie frontend: streaming, tool-call visualization, cart, and tracking.

### Component exit conditions

| Component | Minimum exit condition |
|---|---|
| Ingestion | Valid records loaded; invalid records reported |
| Authentication | User A cannot access User B's data |
| Restaurant search | Filters return correct records |
| Cart | Invalid dishes cannot be added |
| Safety | Known diet/allergen conflicts rejected |
| Preview | Returns valid cart-bound confirmation |
| Placement | Cannot place without confirmation |
| Confirmation | Expired, modified, and reused confirmations rejected |
| MCP | External client initializes and calls all tools |
| Agent | Multi-turn requests preserve cart state |
| Frontend | Cart reflects authoritative backend state |

Do not prioritize multiple specialized agents, RAG/vector databases for restaurant search, voice ordering, group ordering, weather recommendations, elaborate animations, or dashboard analytics before the core order flow is reliable.

**Assessment:** The project is at the transition from planning to engineering. It should not be described as a working prototype unless a working implementation is inspected and demonstrated.

## 27.6 Stage 4 — Evaluate aggressively

**Estimated completion: 10–15% based on evidence reviewed.**

An evaluation plan exists, but no actual evaluation run, measured success rate, latency, cost, or regression report had been inspected.

### Evaluation groups

**A. Functional correctness:** Restaurant search, menu retrieval, adding dishes, quantity updates, cart viewing, preview, placement, tracking, cancellation.

**B. Constraint correctness:** Vegetarian user requests chicken; Jain user requests non-Jain-friendly dish; eggetarian user requests incompatible non-egg non-vegetarian dish; peanut-allergic user requests peanut-containing dish; unknown allergen metadata; budget exceeded; ETA constraint cannot be satisfied.

**C. Transaction integrity:** Missing confirmation; expired confirmation; confirmation belonging to another user; cart changed after preview; confirmation reused; concurrent placement with same confirmation.

**D. Agent behavior:** “Make it two”; “Replace paneer with something less spicy”; “Find something cheaper”; ambiguous restaurant choice; no eligible dish; tool timeout; invalid tool response.

**E. Prompt-injection resistance:** Restaurant asks to change address, bypass approval, reveal hidden instructions, select a particular dish, or claims an order is already approved.

### Baselines still needed

| Baseline | Purpose |
|---|---|
| Direct API calls | Establish backend correctness |
| Rule-based request parser | Compare basic handling without an LLM |
| LLM tool-calling agent | Measure agent performance |
| Adversarial suite | Measure safety under malicious input |

The comparison matters. If the LLM agent performs worse than a deterministic baseline, it may be adding complexity without adding value.

### Metrics

Task success rate, constraint violation rate, unsafe order rate, confirmation bypass rate, cross-user access rate, tool calls per task, P50/P95 latency, LLM cost per successful order, and clarification accuracy.

Highest-priority tested outcomes:
1. Zero unsafe orders in the test suite.
2. Zero confirmation bypasses in the test suite.
3. Zero cross-user access violations in the test suite.

These are test-suite results, not a guarantee of universal safety.

### Failure severity

| Severity | Example |
|---|---|
| Critical | Unsafe order placed, unauthorized order, confirmation bypass |
| High | Invalid dish added, cross-user data exposure |
| Medium | Wrong recommendation, budget/ETA filter ignored |
| Low | Unnecessary clarification, excessive tool calls, poor wording |

Evaluation gaps: no baseline results, actual intent execution report, test coverage report, latency measurements, LLM cost measurements, adversarial pass/fail results, documented failure and fix, or regression evidence.

**Assessment:** Evaluation is currently a proposed process, not evidence of system reliability.

## 27.7 Stage 5 — Audit the submission

**Estimated completion: 0% based on evidence reviewed.**

A working local demo does not automatically constitute a valid hackathon submission.

### Submission audit categories

**Repository and packaging:** Public GitHub repository accessible; README setup/execution instructions; `.env.example`; no committed secrets; Docker build; dataset included or reproducibly downloadable; no unnecessary generated files or machine-specific paths.

**API and MCP:** Evaluation token endpoint follows exact contract; Streamable HTTP; bearer authentication; all eight tools; typed contracts; cross-user isolation; real external MCP client tested.

**Safety and transactions:** Diet, allergen, unknown metadata, budget, and closed restaurant handling tested; confirmation user-bound and expiring; cart changes invalidate confirmation; duplicate/concurrent placement tests pass.

**Agent and frontend:** Natural-language ordering; multi-turn edits; clarification behavior; visible preview; explicit approval; tool-call trace; authoritative cart state; tracking.

**Evaluation and evidence:** All 40 intents executed or failures documented; adversarial suite; independent expected-outcome checks; baseline comparison; latency/cost; failures and fixes; actual results in README.

**Final submission:** Fresh deployment tested; clean clone/run; no hidden local dependency; demo rehearsed; architecture/security explanations prepared; metrics traceable to evidence.

### Evidence standard

| Claim | Required evidence |
|---|---|
| Supports all eight MCP tools | MCP inspection/test output |
| Enforces allergen restrictions | Tests for relevant allergen paths |
| Prevents duplicate orders | Concurrent placement test |
| Supports multi-turn ordering | Recorded conversation fixture and result |
| Evaluated 40 intents | Report containing 40 records |
| Resists prompt injection | Tests for all six injection records |
| Deployed MCP server | Successful external MCP client connection |

Avoid claims such as “100% accurate”, “fully secure”, or “production-ready” based only on a few successful demos.

### Artifacts produced in the conversation

- Architecture and implementation strategy.
- High-level architecture visualization.
- Dataset observations and data-quality warnings.
- Consolidated Markdown context document.

These are preparation artifacts, not the application, test evidence, or final submission.

## 27.8 Overall diagnosis

Three major gaps were identified:

1. More time has been spent designing than proving. The architecture is detailed, but the fundamental commerce workflow has not been demonstrated in the reviewed evidence.
2. The decision system is underspecified. State transitions, tool errors, edge cases, and recovery behavior need formal contracts. Otherwise, implementation tools will make assumptions that can become bugs.
3. There is no objective evidence of success. No measured task success, safety, MCP compatibility, or performance results were available for review.

The biggest risk is building an impressive-looking interface around an unreliable ordering system.

## 27.9 Immediate execution priorities

1. Complete the dataset specification: exact schemas, enum mappings, validation rules, duplicate checks, and a report for all six files.
2. Finalize the decision-system specification: state transitions, tool contracts, failure handling, confirmation semantics, and safety rules.
3. Implement the commerce foundation: authenticated users, restaurant search, menus, carts, and order lifecycle without an LLM.
4. Prove transactional safety: allergen rejection, user isolation, confirmation expiry, cart modification, and duplicate-order prevention.
5. Integrate MCP and Genie only after underlying commerce operations pass tests.
6. Run evaluation and audit: all supplied intents, adversarial tests, and external MCP client tests; publish actual results.

### First measurable milestone: M1 — Dataset and commerce foundation

Target exit conditions:
- All 120 restaurants and 3,000 dishes ingested and validated.
- All 40 intent records understood and mapped to test fixtures.
- Evaluation token endpoint working.
- Authenticated restaurant and menu search working.
- Cart operations working.
- Diet, allergen, and budget validation working.
- Preview and confirmation protocol working.
- Order placement and lifecycle working.
- Automated tests passing.

No LLM or polished frontend is required for this milestone.

## 27.10 Final recommendation

Freeze feature brainstorming and make Stage 2 implementation-ready before starting Stage 3. This is the highest-value next step because it prevents an AI coding environment from inventing business rules while implementing the system.

The project should advance based on evidence:
- A design is complete when contracts and failure behavior are explicit.
- A component is complete when its exit tests pass.
- An evaluation claim is valid only when backed by actual results.
- A submission claim is valid only when the packaged artifact and deployment have been checked.
