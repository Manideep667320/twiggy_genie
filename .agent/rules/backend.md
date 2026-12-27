# Backend Rules (Python 3.12+ / FastAPI / PostgreSQL)

Canonical sources: [docs/DATABASE_SCHEMA.md](../../docs/DATABASE_SCHEMA.md), [docs/API_CONTRACTS.md](../../docs/API_CONTRACTS.md), [docs/MCP_TOOLS.md](../../docs/MCP_TOOLS.md)

1. **Exact Money Arithmetic:** Use `Decimal` (quantized to `0.01`) in Python/Pydantic and `NUMERIC(10, 2)` in PostgreSQL. **Never use `float`** for prices, fees, totals, or budgets.
2. **Async Stack:** Use FastAPI, SQLAlchemy 2.0 async (`asyncpg`), Alembic migrations, and Pydantic v2.
3. **Unified Error Taxonomy:** Return structured errors with `error_code`, `message`, and `details` matching [docs/API_CONTRACTS.md](../../docs/API_CONTRACTS.md) across both REST and MCP.
4. **Atomic Transactions:**
   - Increment `carts.version` on every cart mutation (`add`, `set`, `remove`, `replace_cart`).
   - Consume `confirmations` atomically in `place_order` using a conditional `UPDATE ... WHERE consumed_at IS NULL AND expires_at > NOW() AND cart_version = :ver AND cart_hash = :hash RETURNING *` inside a DB transaction.
5. **Eval Token Provisioning:** `POST /api/eval/token` must mint a fresh isolated user with deterministic city-default `address` and `(latitude, longitude)` so `place_order` and ETA math never fail on `NULL`.
6. **LLM Client Config:** Genie uses the Gemini API (Flash-class model configured via `LLM_MODEL` and `LLM_API_KEY` env vars) with a bounded native tool-calling loop.
