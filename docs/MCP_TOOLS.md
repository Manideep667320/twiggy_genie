# MCP Tools & Protocol Specification — Twiggy Genie

## 1. Transport, SDK & Authentication

- **Protocol:** Model Context Protocol (MCP) over remote **Streamable HTTP**.
- **SDK:** Official **MCP Python SDK** (`mcp`).
- **Endpoint:** `POST/GET/DELETE /mcp` mounted directly inside the FastAPI modular monolith (`app/main.py`).
- **Authentication:** Every `/mcp` request requires `Authorization: Bearer <jwt_token>` (including tokens minted by `POST /api/eval/token`).
  - Reject missing/invalid/expired tokens with HTTP `401 Unauthorized` before tool execution.
  - **CRITICAL RULE:** **Never** expose `user_id` as a tool input parameter. Identity is strictly injected from the validated bearer token into the tool context.

---

## 2. Exact Eight-Tool Surface & Typed Contracts

All inputs and outputs use **Pydantic v2** schemas. Monetary outputs use `Decimal` (serialized cleanly without binary float drift).

### Tool 1: `search_restaurants`
Search open (or optionally closed) restaurants and matching compliant dishes in the user's city or specified city.

- **Input:**
  - `city: str | None = None` *(defaults to `current_user.city`)*
  - `cuisine: str | None = None`
  - `query: str | None = None` *(dish or restaurant keyword)*
  - `max_budget: Decimal | None = Field(default=None, gt=0)` *(effective cap is `min(user.default_budget, max_budget)` if both exist)*
  - `min_rating: Decimal | None = Field(default=None, ge=0, le=5)`
  - `max_eta_minutes: int | None = Field(default=None, ge=1, le=180)`
  - `min_spice_level: int | None = Field(default=None, ge=0, le=5)`
  - `max_spice_level: int | None = Field(default=None, ge=0, le=5)`
  - `include_closed: bool = False`
  - `limit: int = Field(default=10, ge=1, le=30)`
- **Behavior:**
  - Automatically applies `current_user.diet` and `current_user.allergens` when surfacing matching dishes (never recommends unsafe dishes).
  - Computes deterministic `estimated_eta_minutes` via `services/eta.py`.
- **Output:**
  - `restaurants: list[RestaurantSummary]` (`id`, `name`, `city`, `cuisine`, `rating`, `price_band`, `open_hours`, `is_open`, `estimated_eta_minutes`, `description_untrusted`, `matching_dishes: list[DishSummary]`)
  - `effective_filters_applied: dict`

---

### Tool 2: `get_menu`
Retrieve a restaurant's metadata and dishes, annotated with deterministic compliance status for the authenticated user.

- **Input:**
  - `restaurant_id: str`
  - `only_compliant: bool = True` *(when `True`, filters out diet/allergen-violating dishes; when `False`, marks `is_compliant` & `rejection_reason` per dish)*
- **Output:**
  - `restaurant: RestaurantDetail` (`id`, `name`, `city`, `cuisine`, `rating`, `price_band`, `open_hours`, `is_open`, `estimated_eta_minutes`, `description_untrusted`)
  - `dishes: list[DishDetail]` (`id`, `name`, `price`, `veg_type`, `jain_friendly`, `allergens`, `allergen_metadata_known`, `spice_level`, `prep_minutes`, `rating`, `is_available`, `is_compliant`, `rejection_reason`)

---

### Tool 3: `add_to_cart`
Mutate the authenticated user's active cart while enforcing all safety validators.

- **Input:**
  - `dish_id: str`
  - `quantity: int = Field(default=1, ge=0, le=20)` *(must be `>= 1 and <= 20` when `mode` is `"add"` or `"set"`; `0` allowed only when `mode == "remove"`)*
  - `mode: Literal["add", "set", "remove"] = "add"` *(supports *"make it two"* via `set`, incremental add via `add`, and *"swap paneer"* via `remove` + `add`)*
  - `replace_cart: bool = False` *(if `True`, clears existing cart from another restaurant before adding)*
- **Behavior:**
  - Runs `safety/`: `restaurant_validator` (open?), `diet_validator`, `allergen_validator` (fail closed on `None`), `availability`, and `budget_validator`.
  - Rejects cross-restaurant additions with `CART_RESTAURANT_CONFLICT` unless `replace_cart=True`.
  - Increments `cart.version` on success (invalidating any pending `confirmation_id`).
- **Output:** Authoritative `CartView` (same structure as `view_cart`).

---

### Tool 4: `view_cart`
Return the authoritative active cart from PostgreSQL for `current_user`.

- **Input:** *(empty object `{}`)*
- **Output (`CartView`):**
  - `cart_id: UUID | None`
  - `cart_version: int`
  - `restaurant_id: str | None`
  - `restaurant_name: str | None`
  - `is_restaurant_open: bool | None`
  - `items: list[CartItemView]` (`dish_id`, `dish_name`, `quantity`, `unit_price`, `line_total`, `veg_type`, `jain_friendly`, `allergens`, `spice_level`)
  - `subtotal: Decimal`
  - `delivery_fee: Decimal`
  - `tax_amount: Decimal`
  - `total_amount: Decimal`
  - `estimated_eta_minutes: int | None`
  - `effective_budget: Decimal | None`
  - `within_budget: bool`

---

### Tool 5: `preview_order`
Re-run every safety validator on the active cart, compute authoritative totals/ETA, and issue a short-lived, cart-version-bound `confirmation_id`.

- **Input:**
  - `request_budget: Decimal | None = Field(default=None, gt=0)` *(optional tighter cap from conversation)*
- **Behavior:**
  - Rejects empty carts (`CART_EMPTY`), closed restaurants (`RESTAURANT_CLOSED`), diet/allergen conflicts, or over-budget carts (`SAFETY_BUDGET_EXCEEDED`).
  - Persists a row in `confirmations` bound to `(user_id, cart_id, cart.version, cart_hash, total_amount, expires_at = now + 5m)`.
  - Sets `requires_high_value_confirmation = (total_amount > Decimal("2000.00"))`.
- **Output:**
  - `confirmation_id: UUID`
  - `cart_version: int`
  - `expires_at: datetime`
  - `requires_high_value_confirmation: bool`
  - `delivery_address: str`
  - `estimated_eta_minutes: int`
  - `subtotal: Decimal`, `delivery_fee: Decimal`, `tax_amount: Decimal`, `total_amount: Decimal`
  - `items: list[CartItemView]`
  - `allergen_disclaimer: str` *(e.g., "Checked against declared dish allergens; cross-contamination is not verified.")*

---

### Tool 6: `place_order`
Atomically consume a valid `confirmation_id` and create the order.

- **Input:**
  - `confirmation_id: UUID`
  - `high_value_confirmed: bool = False` *(must be `True` when `total_amount > ₹2,000.00`, otherwise backend rejects with `HIGH_VALUE_CONFIRMATION_REQUIRED`)*
- **Behavior:**
  1. Verify `confirmation_id` belongs to `current_user.id`.
  2. Verify unexpired (`expires_at > now`) and unconsumed (`consumed_at IS NULL`).
  3. Verify `cart.version == confirmation.cart_version` and recomputed `cart_hash` matches.
  4. Re-run `safety/` validators (diet, allergen, budget, restaurant open status).
  5. If `total_amount > Decimal("2000.00")` and `not high_value_confirmed` → reject with `HIGH_VALUE_CONFIRMATION_REQUIRED` (without consuming confirmation!).
  6. Atomically consume confirmation + create `orders`, `order_items`, initial `order_events` (`PLACED`), and mark cart `CONVERTED`.
- **Output:**
  - `order_id: UUID`
  - `status: Literal["PLACED"]`
  - `total_amount: Decimal`
  - `estimated_eta_minutes: int`
  - `delivery_address: str`
  - `placed_at: datetime`

---

### Tool 7: `track_order`
Return current order status and event timeline for an order owned by `current_user`.

- **Input:**
  - `order_id: UUID`
- **Output:**
  - `order_id: UUID`, `status: OrderStatus`, `restaurant_name: str`, `total_amount: Decimal`, `estimated_eta_minutes: int`, `delivery_address: str`, `items: list[OrderItemView]`, `events: list[OrderEventView]`, `can_cancel: bool`

---

### Tool 8: `cancel_order`
Cancel an order owned by `current_user` only if its current state permits cancellation.

- **Input:**
  - `order_id: UUID`
  - `reason: str | None = Field(default=None, max_length=255)`
- **Behavior:**
  - Allowed states: **`PLACED`**, **`ACCEPTED`**.
  - Disallowed states: **`PREPARING`**, **`OUT_FOR_DELIVERY`**, **`DELIVERED`**, **`CANCELLED`** → reject with `INVALID_ORDER_STATE_FOR_CANCEL`.
  - Executes conditional DB update `WHERE id = :order_id AND user_id = :user_id AND status IN ('PLACED', 'ACCEPTED')` inside transaction and appends `order_events`.
- **Output:**
  - `order_id: UUID`, `previous_status: OrderStatus`, `status: Literal["CANCELLED"]`, `cancelled_at: datetime`

---

## 3. External MCP Client Verification Checklist

Before declaring M3 complete:
1. Run **MCP Inspector** against `http://localhost:8000/mcp` with a token from `POST /api/eval/token`.
2. Verify `tools/list` exposes all 8 typed schemas cleanly.
3. Execute full lifecycle via Inspector: `search_restaurants` → `get_menu` → `add_to_cart` → `view_cart` → `preview_order` → `place_order` → `track_order` → `cancel_order`.
4. Connect a real external MCP client (Claude Desktop or Cursor) to the deployed HTTPS `/mcp` endpoint and execute an end-to-end order.
