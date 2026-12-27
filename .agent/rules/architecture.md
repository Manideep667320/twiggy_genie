# Architecture Rules (`twiggy_genie`)

Canonical source: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)

1. **Modular Monolith Only:** Build one FastAPI service (`backend/app/main.py`) exposing `/api/*` and Streamable HTTP `/mcp`. Do NOT split into separate `commerce-api` and `mcp-server` microservices.
2. **Strict Layer Boundaries:**
   - `app/safety/` and `app/services/` MUST have zero imports from `app/agent/`, LLM SDKs, or MCP transport.
   - `app/api/` and `app/mcp/` are thin authenticated adapters over `app/services/`.
   - `app/agent/` (Genie) MUST invoke `app/mcp/` tool handlers—never bypass MCP to mutate carts/orders directly in `repositories/`.
3. **No Premature Complexity:** Do NOT introduce LangGraph, multi-agent swarms, FAISS/Chroma/vector RAG, or Celery/Kafka.
4. **Canonical Dataset IDs:** Preserve `R001`–`R120` and `D0001`–`D3000` verbatim as string primary keys.
5. **Simulator Durability:** Order status transitions (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) must persist `next_transition_at` in PostgreSQL, not ephemeral in-memory timers only.
