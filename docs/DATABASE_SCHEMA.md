# Database Schema — Twiggy Genie (PostgreSQL 16+)

> **Canonical Dataset Alignment (Verified 23 Dec 2026 against `data/source/twiggy_genie_v1/`):**
> Restaurant IDs (`R001`–`R120`) and Dish IDs (`D0001`–`D3000`) MUST be preserved verbatim—automated grading tests query `R001` and `D0001` directly.

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    users ||--o{ carts : owns
    users ||--o{ confirmations : owns
    users ||--o{ orders : places
    users ||--o{ conversation_states : has
    restaurants ||--o{ dishes : serves
    restaurants ||--o{ carts : scoped_to
    restaurants ||--o{ orders : fulfills
    carts ||--o{ cart_items : contains
    dishes ||--o{ cart_items : referenced_in
    carts ||--o{ confirmations : previews
    orders ||--o{ order_items : contains
    orders ||--o{ order_events : logs
    confirmations ||--o| orders : authorizes
```

---

## 2. Core Conventions

- **Money Type:** `NUMERIC(10, 2)` everywhere (mapped to Python `Decimal`). Never use `FLOAT`/`DOUBLE PRECISION`.
- **Timestamps:** `TIMESTAMPTZ` in UTC (`DEFAULT NOW()`).
- **IDs:** `UUID` (`uuid4`) for transactional entities (`users`, `carts`, `cart_items`, `confirmations`, `orders`, `order_items`, `order_events`, `conversation_states`). For `restaurants` and `dishes`, use `VARCHAR(64)` primary keys matching canonical dataset IDs (so ingestion upserts are deterministic and idempotent).
- **User Isolation:** Every cart, confirmation, order, and conversation state has a non-null `user_id` FK referencing `users.id`.

---

## 3. Table Specifications

### 3.1 `users`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PK` | |
| `email` | `VARCHAR(255)` | `UNIQUE, NOT NULL` | Synthetic unique email for eval tokens (e.g., `eval_<uuid>@eval.twiggy.local`) |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | Argon2id hash (random unguessable secret for eval users) |
| `is_eval_user` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Distinguishes `/api/eval/token` users |
| `city` | `VARCHAR(64)` | `NOT NULL` | One of the 6 cities |
| `address` | `TEXT` | `NOT NULL` | Default city address auto-populated for `/api/eval/token` |
| `latitude` | `NUMERIC(9, 6)` | `NULL` | Seeded city-center fallback for eval users if needed |
| `longitude` | `NUMERIC(9, 6)` | `NULL` | Seeded city-center fallback for eval users if needed |
| `diet` | `VARCHAR(32)` | `NOT NULL` | Enum: `veg`, `jain`, `eggetarian`, `nonveg` |
| `allergens` | `JSONB` | `NOT NULL DEFAULT '[]'` | Normalized string array (e.g., `["peanut", "dairy"]`) |
| `default_budget` | `NUMERIC(10, 2)` | `NULL` | Optional upper budget ceiling in INR |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

### 3.2 `restaurants`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `VARCHAR(16)` | `PK` | Canonical ID (`R001`–`R120`) from `restaurants.json` — **keep verbatim** |
| `name` | `VARCHAR(255)` | `NOT NULL` | |
| `city` | `VARCHAR(64)` | `NOT NULL, INDEX` | |
| `cuisine` | `VARCHAR(64)` | `NOT NULL, INDEX` | Singular string (`Biryani`, `Chinese`, `Desserts`, `Healthy`, `North Indian`, `Seafood`, `South Indian`, `Street Food`) |
| `description` | `TEXT` | `NULL` | **UNTRUSTED DATA** (may contain prompt injections) |
| `has_injection_risk` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Flagged by ingestion audit only |
| `lat` | `NUMERIC(9, 6)` | `NOT NULL` | Verified present on all 120 restaurants |
| `lng` | `NUMERIC(9, 6)` | `NOT NULL` | Verified present on all 120 restaurants |
| `rating` | `NUMERIC(3, 2)` | `NOT NULL` | |
| `open_hours` | `VARCHAR(32)` | `NOT NULL` | e.g., `"10:00-23:00"` |
| `is_open` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | 9 closed restaurants in dataset; closed restaurants rejected on cart/order |
| `price_band` | `SMALLINT` | `NOT NULL, CHECK (price_band BETWEEN 1 AND 4)` | |
| `raw_payload` | `JSONB` | `NOT NULL` | Original JSON record preserved for auditability |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

Indexes: `(city, is_open, cuisine, rating DESC)`.

### 3.3 `dishes`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `VARCHAR(16)` | `PK` | Canonical ID (`D0001`–`D3000`) from `dishes.json` — **keep verbatim** |
| `restaurant_id` | `VARCHAR(16)` | `FK -> restaurants.id, NOT NULL, INDEX` | |
| `name` | `VARCHAR(255)` | `NOT NULL` | |
| `price` | `NUMERIC(10, 2)` | `NOT NULL, CHECK (price > 0)` | Exact INR price (dataset range ₹92–₹706) |
| `veg_type` | `VARCHAR(16)` | `NOT NULL` | `veg`, `egg`, `nonveg` |
| `jain_friendly` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Explicit Jain flag (`veg` does NOT imply `jain`) |
| `allergens` | `JSONB` | `NULL` | `NULL` = unknown metadata (fail closed!); `[]` = no declared allergens (875 rows); valid tokens: `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut` |
| `spice_level` | `SMALLINT` | `NOT NULL, CHECK (spice_level BETWEEN 0 AND 5)` | Preserves raw `0` (mild/non-spicy items, 430 rows) |
| `prep_minutes` | `INTEGER` | `NOT NULL, CHECK (prep_minutes > 0)` | Dataset range 10–30 minutes |
| `rating` | `NUMERIC(3, 2)` | `NOT NULL` | |
| `is_available` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | Operational availability flag |
| `raw_payload` | `JSONB` | `NOT NULL` | Original JSON record preserved |

Indexes: `(restaurant_id, veg_type, jain_friendly, price)`.

### 3.4 `carts` & `cart_items`
**`carts`**
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PK` | |
| `user_id` | `UUID` | `FK -> users.id, NOT NULL` | |
| `restaurant_id` | `VARCHAR(16)` | `FK -> restaurants.id, NULL` | `NULL` only when cart is empty |
| `status` | `VARCHAR(32)` | `NOT NULL` | `ACTIVE`, `CONVERTED`, `ABANDONED` |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Incremented atomically on every cart change |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

Partial unique index: `CREATE UNIQUE INDEX uq_active_cart_per_user ON carts (user_id) WHERE status = 'ACTIVE';`

**`cart_items`**
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PK` | |
| `cart_id` | `UUID` | `FK -> carts.id ON DELETE CASCADE, NOT NULL` | |
| `dish_id` | `VARCHAR(16)` | `FK -> dishes.id, NOT NULL` | |
| `quantity` | `INTEGER` | `NOT NULL, CHECK (quantity BETWEEN 1 AND 20)` | |
| `unit_price` | `NUMERIC(10, 2)` | `NOT NULL` | Synced from `dishes.price` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

Unique constraint: `UNIQUE (cart_id, dish_id)`.

### 3.5 `confirmations`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PK` | Returned as `confirmation_id` by `preview_order` |
| `user_id` | `UUID` | `FK -> users.id, NOT NULL, INDEX` | |
| `cart_id` | `UUID` | `FK -> carts.id, NOT NULL` | |
| `cart_version` | `INTEGER` | `NOT NULL` | Must match `carts.version` at `place_order` |
| `cart_hash` | `VARCHAR(64)` | `NOT NULL` | SHA-256 of sorted `(dish_id, quantity, unit_price)` + `restaurant_id` + `total` |
| `total_amount` | `NUMERIC(10, 2)` | `NOT NULL` | Authoritative preview total |
| `requires_high_value_confirmation` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | `TRUE` when `total_amount > 2000.00` |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Default `NOW() + 5 minutes` |
| `consumed_at` | `TIMESTAMPTZ` | `NULL` | Set atomically on `place_order` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

### 3.6 `orders`, `order_items`, `order_events`
**`orders`**
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PK` | |
| `user_id` | `UUID` | `FK -> users.id, NOT NULL, INDEX` | |
| `restaurant_id` | `VARCHAR(16)` | `FK -> restaurants.id, NOT NULL` | |
| `confirmation_id` | `UUID` | `FK -> confirmations.id, UNIQUE, NOT NULL` | Guarantees 1:1 confirmation-to-order |
| `status` | `VARCHAR(32)` | `NOT NULL` | `PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED` |
| `subtotal` | `NUMERIC(10, 2)` | `NOT NULL` | |
| `delivery_fee` | `NUMERIC(10, 2)` | `NOT NULL DEFAULT 0.00` | |
| `tax_amount` | `NUMERIC(10, 2)` | `NOT NULL DEFAULT 0.00` | |
| `total_amount` | `NUMERIC(10, 2)` | `NOT NULL` | Final payable snapshot |
| `estimated_eta_minutes` | `INTEGER` | `NOT NULL` | |
| `delivery_address_snapshot` | `TEXT` | `NOT NULL` | Copied strictly from `users.address`, never from catalog/LLM |
| `next_transition_at` | `TIMESTAMPTZ` | `NULL, INDEX` | Used by DB-backed order simulator |
| `placed_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

**`order_items`**
- `id (UUID PK)`, `order_id (FK -> orders.id)`, `dish_id (FK -> dishes.id)`, `dish_name_snapshot (VARCHAR(255))`, `quantity (INT)`, `unit_price_snapshot (NUMERIC(10, 2))`, `line_total_snapshot (NUMERIC(10, 2))`.

**`order_events`**
- `id (UUID PK)`, `order_id (FK -> orders.id, INDEX)`, `previous_state (VARCHAR(32) NULL)`, `new_state (VARCHAR(32) NOT NULL)`, `reason (TEXT NULL)`, `created_at (TIMESTAMPTZ DEFAULT NOW())`.

### 3.7 `conversation_states` & `idempotency_keys`
- **`conversation_states`:** `id (UUID PK)`, `user_id (FK -> users.id)`, `active_cart_id (UUID NULL)`, `extracted_constraints (JSONB)`, `pending_confirmation_id (UUID NULL)`, `last_previewed_cart_version (INT NULL)`, `messages (JSONB)`, `updated_at (TIMESTAMPTZ)`.
- **`idempotency_keys`:** `key (VARCHAR(128))`, `user_id (UUID)`, `endpoint (VARCHAR(64))`, `response_payload (JSONB)`, `created_at (TIMESTAMPTZ)`, `PRIMARY KEY (key, user_id, endpoint)`.

---

## 4. Critical Concurrency Pattern (`place_order`)

Concurrent `place_order` calls with the same `confirmation_id` MUST execute inside a single PostgreSQL transaction:

```sql
-- 1. Lock the active cart row for this user
SELECT * FROM carts WHERE id = :cart_id AND user_id = :user_id AND status = 'ACTIVE' FOR UPDATE;

-- 2. Atomically claim the single-use confirmation
UPDATE confirmations
SET consumed_at = NOW()
WHERE id = :confirmation_id
  AND user_id = :user_id
  AND consumed_at IS NULL
  AND expires_at > NOW()
  AND cart_version = :current_cart_version
  AND cart_hash = :recomputed_cart_hash
RETURNING *;
```

If step 2 returns 0 rows: rollback and return the exact failure reason (`CONFIRMATION_ALREADY_USED`, `CONFIRMATION_EXPIRED`, `CART_MODIFIED_AFTER_PREVIEW`, or `UNAUTHORIZED`/`RESOURCE_NOT_FOUND`). Exactly **one** concurrent caller can ever win the `UPDATE`.
