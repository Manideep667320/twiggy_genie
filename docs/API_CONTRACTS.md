# API Contracts & Error Taxonomy — Twiggy Genie

All monetary values in JSON responses are represented as decimal strings or numbers with 2 decimal places derived from Python `Decimal` (no binary float rounding drift). All timestamps are ISO-8601 UTC.

---

## 1. Authentication & Evaluation Token Endpoints

### `GET /health`
- **Auth:** Public
- **Response (`200 OK`):**
```json
{
  "status": "ok",
  "database": "connected",
  "simulator": "running"
}
```

### `POST /api/eval/token` *(Mandatory Challenge Contract)*
Creates a fresh isolated evaluation user, persists their profile (with deterministic default city address & coordinates), and returns a bearer token valid for `/mcp` and `/api/*`.

- **Auth:** Public
- **Request:**
```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Hyderabad",
  "budget": 500
}
```
  - `diet`: enum `veg | jain | eggetarian | nonveg` (required)
  - `allergens`: `list[str]` (default `[]`)
  - `city`: one of the 6 supported cities (required)
  - `budget`: `Decimal | int | null` (`> 0` if provided; stored as `users.default_budget`)
- **Backend Provisioning Behavior:**
  - Generates unique user (`eval_<uuid>@eval.twiggy.local`) and unguessable password hash.
  - Populates `users.address` with deterministic city fallback (e.g., `"Default Eval Address, Madhapur, Hyderabad"`) and default city coordinates so `place_order` and ETA calculation never fail on `NULL`.
- **Response (`200 OK` or `201 Created` — return `200` for broadest client compatibility):**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs..."
}
```

### `POST /api/auth/register` & `POST /api/auth/login`
- **Register Request:** `{ "email", "password", "city", "address", "diet", "allergens": [], "default_budget": 500 }` → `{ "token", "user": {...} }`
- **Login Request:** `{ "email", "password" }` → `{ "token", "user": {...} }`

### `GET /api/auth/me` & `PATCH /api/auth/profile`
- **Auth:** `Authorization: Bearer <token>`
- Allows updating `city`, `address`, `diet`, `allergens`, `default_budget`.
- **Side effect:** Updating `diet`, `allergens`, or `default_budget` invalidates any unconsumed `confirmations` for that user so stale previews cannot bypass updated safety constraints.

---

## 2. Commerce REST Endpoints (Backed by Same `services/` as MCP)

All endpoints below require `Authorization: Bearer <token>`.

| Method & Path | Purpose | Notes |
|---|---|---|
| `GET /api/restaurants` | Search restaurants/dishes | Query params: `city`, `cuisine`, `query`, `max_price`, `min_rating`, `max_eta`, `max_spice_level`, `include_closed=false` |
| `GET /api/restaurants/{restaurant_id}/menu` | Get restaurant & compliant menu | Applies user's safety filters or flags unsafe dishes clearly |
| `GET /api/cart` | View authoritative active cart | Includes computed `subtotal`, `delivery_fee`, `tax_amount`, `total_amount`, `version`, `eta_minutes` |
| `POST /api/cart/items` | Add/set/remove dish in cart | Body: `{ "dish_id", "quantity", "mode": "add|set|remove", "replace_cart": false }` |
| `DELETE /api/cart` | Clear active cart | Increments/resets cart safely |
| `POST /api/orders/preview` | Validate cart & issue confirmation | Returns `{ "confirmation_id", "cart_version", "total_amount", "expires_at", "requires_high_value_confirmation", "items", "eta_minutes" }` |
| `POST /api/orders` | Atomically place order | Body: `{ "confirmation_id", "high_value_confirmed": false }` |
| `GET /api/orders` | List user's orders | Filtered strictly by `current_user.id` |
| `GET /api/orders/{order_id}` | Track specific order | Returns status, ETA, items, `order_events` timeline (404 if not owned by user) |
| `POST /api/orders/{order_id}/cancel` | Cancel eligible order | Allowed only in `PLACED` or `ACCEPTED` |

---

## 3. Genie Chat Streaming Endpoint (SSE)

### `POST /api/genie/chat`
- **Auth:** `Authorization: Bearer <token>`
- **Request:**
```json
{
  "conversation_id": "uuid-or-null",
  "message": "Order something spicy under 300 in 30 mins"
}
```
- **Response:** `Content-Type: text/event-stream`

Standardized SSE event types:
1. `event: session` → `{ "conversation_id": "..." }`
2. `event: token` → `{ "delta": "..." }` (streamed assistant text)
3. `event: tool_call` → `{ "call_id": "...", "tool": "search_restaurants", "arguments": {...} }`
4. `event: tool_result` → `{ "call_id": "...", "tool": "search_restaurants", "ok": true, "data": {...} }`
5. `event: cart_sync` → authoritative `view_cart` payload whenever a cart-mutating or order-placing tool runs
6. `event: confirmation_required` → authoritative `preview_order` payload (`confirmation_id`, `total_amount`, `requires_high_value_confirmation`, `expires_at`)
7. `event: done` → `{ "conversation_id": "...", "finish_reason": "stop" }`
8. `event: error` → `{ "error_code": "...", "message": "..." }`

---

## 4. Unified Error Taxonomy

Both REST (`HTTPException` JSON) and MCP tool error responses MUST return structured errors using this exact taxonomy:

```json
{
  "error_code": "SAFETY_ALLERGEN_CONFLICT",
  "message": "Dish contains peanut, which conflicts with your allergen profile.",
  "details": {
    "dish_id": "d_1042",
    "conflicting_allergens": ["peanut"]
  }
}
```

| `error_code` | HTTP Status | Trigger |
|---|---|---|
| `UNAUTHORIZED` | `401` | Missing, invalid, or expired bearer token |
| `FORBIDDEN` | `403` | Token valid, action disallowed |
| `RESOURCE_NOT_FOUND` | `404` | Restaurant, dish, cart, confirmation, or order not found (or owned by another user—never leak existence) |
| `VALIDATION_ERROR` | `422` | Pydantic schema violation (e.g., `quantity > 20`, invalid city/diet enum) |
| `SAFETY_DIET_VIOLATION` | `400` | Dish violates user's `veg` / `jain` / `eggetarian` profile |
| `SAFETY_ALLERGEN_CONFLICT` | `400` | Dish declared allergens intersect user's forbidden allergens |
| `SAFETY_UNKNOWN_ALLERGEN` | `400` | Dish has `allergens = null` (fail closed) |
| `SAFETY_BUDGET_EXCEEDED` | `400` | Payable total exceeds `effective_budget` |
| `HIGH_VALUE_CONFIRMATION_REQUIRED` | `400` | Order total `> ₹2,000.00` and `high_value_confirmed` is not `true` |
| `RESTAURANT_CLOSED` | `400` | Target restaurant `is_open == false` |
| `DISH_UNAVAILABLE` | `400` | Dish `is_available == false` |
| `CART_EMPTY` | `400` | `preview_order` called on empty cart |
| `CART_RESTAURANT_CONFLICT` | `409` | Attempting to add dish from a different restaurant without `replace_cart=true` |
| `CONFIRMATION_EXPIRED` | `409` | `expires_at <= now()` |
| `CONFIRMATION_ALREADY_USED` | `409` | `consumed_at IS NOT NULL` |
| `CART_MODIFIED_AFTER_PREVIEW` | `409` | `cart.version != confirmation.cart_version` or hash mismatch |
| `INVALID_ORDER_STATE_FOR_CANCEL` | `409` | Order is in `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or already `CANCELLED` |
| `INTERNAL_ERROR` | `500` | Unexpected server failure (no stack trace or secret leaked) |
