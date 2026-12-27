# Decision Engine & Agent Policy — Twiggy Genie

This document defines the deterministic rules, state machine, agent decision boundaries, and failure recovery contracts so AI coding agents never invent ad-hoc business logic.

---

## 1. Responsibility Split

| Concern | Owner | Notes |
|---|---|---|
| Natural-language parsing & constraint extraction | **LLM** | Extracts cuisine, dish intent, spice preference, budget, ETA, quantity, edits |
| Tool selection & conversational clarification | **LLM** | Chooses MCP tools; asks **one** focused question when blocked |
| User identity & address lookup | **Backend** | Always derived from validated bearer token & `users` row |
| Diet, allergen, budget, availability checks | **Backend (`safety/`)** | Deterministic Python validators; fail closed on missing critical metadata |
| Pricing, totals, ETA calculation | **Backend (`services/`)** | Exact `Decimal` math; deterministic ETA formula |
| Confirmation ID generation & consumption | **Backend (`repositories/`)** | Bound to user + cart version/hash + expiry; atomic single-use |

---

## 2. Agent Decision-State Machine

```mermaid
flowchart TD
    A[User Message] --> B[Load Server Conversation State + User Profile]
    B --> C[Extract Request Constraints & Intent]
    C --> D{Required info clear & unambiguous?}
    D -->|No: missing dish/city/ambiguous edit| E[Ask ONE Focused Question]
    E --> Z[Wait for Next User Turn]
    D -->|Yes| F[Call search_restaurants / get_menu]
    F --> G{Eligible options exist?}
    G -->|No| H[Explain Reason + Propose Closest Compliant Alternative]
    H --> Z
    G -->|Yes| I[Mutate Cart via add_to_cart]
    I --> J{Safety or Restaurant Conflict?}
    J -->|Yes| K[Handle Error: Explain Violation / Ask Restaurant Switch Confirmation]
    K --> Z
    J -->|No| L[Call preview_order -> Get confirmation_id]
    L --> M[Display Itemized Summary, Total, ETA & Warnings]
    M --> N{Explicit User Approval?}
    N -->|User edits cart| I
    N -->|No / Pending| Z
    N -->|Yes + High-Value Check if > ₹2,000| O[Call place_order with confirmation_id]
    O --> P{Placement Succeeded?}
    P -->|Confirmation Expired / Cart Stale| L
    P -->|Closed / Unavailable| H
    P -->|Success| Q[Return Order ID + Live Status]
```

### Mandatory Failure-Transition Contract

| Failure Condition | Backend Error Code | Agent / System Action |
|---|---|---|
| `confirmation_id` expired (`expires_at <= now`) | `CONFIRMATION_EXPIRED` | Automatically re-run `preview_order` if cart is unchanged, present new summary, and ask user to re-confirm |
| Cart mutated after preview (`cart.version != confirmation.cart_version`) | `CART_MODIFIED_AFTER_PREVIEW` | Never retry `place_order` with old ID; call `preview_order` and require fresh explicit approval |
| Confirmation already consumed (`consumed_at IS NOT NULL`) | `CONFIRMATION_ALREADY_USED` | Call `track_order` or inspect recent orders to confirm whether order was already placed; never fabricate duplicate placement |
| Restaurant closed during preview/place | `RESTAURANT_CLOSED` | Inform user restaurant is currently closed and offer to search open alternatives |
| Cart exceeds `effective_budget` | `SAFETY_BUDGET_EXCEEDED` | State exact payable total vs. budget cap; propose removing/swapping items or searching cheaper compliant dishes |
| Total `> ₹2,000.00` without high-value confirmation | `HIGH_VALUE_CONFIRMATION_REQUIRED` | Explicitly state total exceeds ₹2,000 and ask user to confirm high-value placement before retrying with `high_value_confirmed=true` |
| Diet or allergen violation | `SAFETY_DIET_VIOLATION` / `SAFETY_ALLERGEN_CONFLICT` / `SAFETY_UNKNOWN_ALLERGEN` | Do not add to cart; explain exact conflict and suggest compliant options |
| Cross-restaurant add attempt | `CART_RESTAURANT_CONFLICT` | Ask user whether to replace existing cart with the new restaurant's dish (`replace_cart=true`) |
| MCP tool timeout / transient DB error | `INTERNAL_ERROR` / timeout | Retry read-only tools (`search_restaurants`, `get_menu`, `view_cart`, `track_order`) at most once; **never auto-retry `place_order` without checking `track_order` / idempotency** |

---

## 3. "Ask vs. Act" Policy

1. **Act immediately** when:
   - The user's request + authenticated profile (`city`, `diet`, `allergens`, `default_budget`) supply enough constraints to search or act safely (e.g., *"Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"* → search immediately).
   - The user issues an unambiguous cart edit on an active cart (e.g., *"make it two"* → update quantity of the active/most-recently-added cart item to `2`; *"swap paneer for something less spicy"* → check menu/search for a lower-spice compliant dish, replace paneer).
2. **Ask ONE focused question** when:
   - Request is underspecified with no active context (e.g., *"Order something"* → ask cuisine/dish preference or confirm whether to pick top-rated compliant option in their city/budget).
   - Multiple distinct restaurants/dishes match ambiguously when the user asked to pick one specific type without choosing.
   - Request conflicts with user's stored profile (e.g., `veg` profile asks for *"butter chicken"* → explain dietary profile blocks non-veg and ask if they want a vegetarian alternative like paneer).
   - Zero eligible dishes meet all constraints → explain which constraint filtered everything out (e.g., `max_eta=20` or `budget=150`) and ask which constraint to relax (never silently relax safety constraints).

---

## 4. Cart Mutation & Multi-Turn Semantics

To prevent ambiguity across Genie and external MCP clients:
- **Single-Restaurant Cart Rule:** A cart holds dishes from at most **one** restaurant at a time. Adding a dish from Restaurant B while Restaurant A's items are in the cart returns `CART_RESTAURANT_CONFLICT` unless `replace_cart=True` is explicitly passed.
- **Quantity Modes on `add_to_cart`:**
  - `mode="add"` (default): adds `quantity` (`1..20`) to existing line quantity (capped at `20` total per line).
  - `mode="set"`: sets exact line quantity (`1..20`). Used for *"make it two"*.
  - `mode="remove"`: removes the dish from cart (used for swaps/removals; `quantity` may be `0` or ignored).
- **Swapping Dishes (*"swap paneer for less spicy"*):**
  1. Inspect current cart (`view_cart`) to identify the target dish (`dish_id`, `spice_level`, `restaurant_id`).
  2. Call `get_menu(restaurant_id)` (or `search_restaurants` if none compliant in same restaurant) to find a compliant dish with strictly lower `spice_level`.
  3. Remove old dish (`mode="remove"`) and add new dish (`mode="add"`).
  4. Re-run `preview_order` before asking for confirmation.
- **Every mutation increments `carts.version` by `+1`**, automatically invalidating any unconsumed `confirmations` tied to an older version.

---

## 5. Deterministic Safety Engine Rules (`app/safety/`)

### 5.1 Diet Policy (`diet_validator.py`)
Allowed profile diets: `veg`, `jain`, `eggetarian`, `nonveg`.

| User Profile Diet | Allowed Dish Categories |
|---|---|
| `veg` | `veg` only (reject `egg` and `nonveg`) |
| `jain` | Only dishes with `jain_friendly == True` AND `veg_type == 'veg'` (**never assume `veg` implies `jain`**) |
| `eggetarian` | `veg` and `egg` (reject `nonveg`) |
| `nonveg` | `veg`, `egg`, and `nonveg` |
| Missing/unknown dish diet | **Fail closed (Reject)** |

*Rule:* Conversational requests **cannot** override stored profile `diet` or `allergens` silently.

### 5.2 Allergen Policy (`allergen_validator.py`)
- Normalize all allergen tokens to lowercase canonical values (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`; mapping variants like `peanuts` → `peanut`, `tree nut` → `tree_nut`).
- Effective forbidden allergens = `set(user.allergens) | set(request_allergens)`.
- **Fail-closed rule:**
  - If `dish.allergens is None` (missing/unknown metadata) → **REJECT** (`SAFETY_UNKNOWN_ALLERGEN`) at cart-add, preview, and placement; only explicit non-null `[]` means no declared allergens.
  - If `set(dish.allergens) & effective_forbidden_allergens` is non-empty → **REJECT** (`SAFETY_ALLERGEN_CONFLICT`).
- **Disclosure requirement:** Always distinguish *"no declared allergens in dataset metadata"* from *"certified cross-contamination-free"* in user-facing summaries.

### 5.3 Budget & High-Value Policy (`budget_validator.py`)
- **Payable Total:** `subtotal + delivery_fee + taxes` (if delivery fee/tax are `0.00` in this dataset model, compute explicitly through one shared `calculate_totals()` helper so preview and placement never diverge).
- **Effective Budget Cap:**
  - If both `user.default_budget` and explicit `request_budget` exist: `effective_budget = min(user.default_budget, request_budget)`.
  - Profile budget acts as a hard ceiling; request budget can tighten it (e.g., profile ₹500, request *"under ₹300"* → cap is ₹300).
  - If `payable_total > effective_budget`: **REJECT** (`SAFETY_BUDGET_EXCEEDED`).
- **High-Value Threshold (`> ₹2,000.00`):**
  - If `payable_total > Decimal("2000.00")`:
    - `preview_order` sets `requires_high_value_confirmation = True`.
    - `place_order` rejects with `HIGH_VALUE_CONFIRMATION_REQUIRED` unless `high_value_confirmed == True`.

### 5.4 Restaurant Availability (`restaurant_validator.py`)
- If `restaurant.is_open == False`: reject `add_to_cart`, `preview_order`, and `place_order` with `RESTAURANT_CLOSED`.
- `search_restaurants` filters to open restaurants by default (`include_closed=False`).

---

## 6. Deterministic ETA Calculation (`services/eta.py`)

```text
TravelTimeMinutes = ceil(DistanceKm / AssumedSpeedKmH * 60)
EstimatedEtaMinutes = DishPrepTimeMinutes + TravelTimeMinutes
```

- **Cart Dish Prep Time:** `max(dish.prep_minutes for dish in cart_items)` (parallel kitchen prep).
- **Assumed Speed:** `25.0 km/h` (documented urban Indian two-wheeler delivery average).
- **Distance:**
  - All 120 restaurants in `restaurants.json` carry verified `lat` and `lng`.
  - When user coordinates `(latitude, longitude)` are present (including seeded city-center coordinates for `/api/eval/token` users), compute Haversine distance in km (with a `1.0 km` minimum floor to avoid 0-minute travel).
  - If user coordinates are omitted (`NULL`), use deterministic fallback `DefaultDistanceKm = 3.5 km` (`ceil(3.5 / 25 * 60) = 9 minutes` travel time).

---

## 7. Server-Side Conversation State

Store in PostgreSQL `conversation_states` keyed by `(conversation_id, user_id)`:
- `active_cart_id`
- `active_restaurant_id`
- `extracted_constraints` (JSONB: `city`, `diet`, `allergens`, `max_budget`, `max_eta`, `cuisine`, `spice_preference`)
- `last_previewed_cart_version`
- `pending_confirmation_id`
- `last_order_id`

Never depend solely on the LLM message history to recall the active `confirmation_id` or `cart_version`.
