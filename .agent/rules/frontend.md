# Frontend Rules (Genie — Vite + React + TypeScript + Tailwind CSS)

Canonical sources: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md), [docs/API_CONTRACTS.md](../../docs/API_CONTRACTS.md), [docs/PRD.md](../../docs/PRD.md)

1. **Authoritative Backend State:** Never derive cart items, prices, totals, ETA, confirmation IDs, or order placement status from assistant chat prose. Always render Cart, Preview, and Order Tracker from authoritative SSE events (`cart_sync`, `confirmation_required`, `tool_result`) and REST responses (`/api/cart`, `/api/orders/{id}`).
2. **Required Core Views:**
   - Streaming chat pane (`POST /api/genie/chat` SSE).
   - Visible tool-call trace panel (`tool_call` / `tool_result` with status & arguments).
   - Restaurant & menu cards (displaying open/closed state, dietary badges, declared allergens, spice level `0–5`).
   - Live cart + explicit preview/confirmation panel (with extra explicit high-value warning when `total_amount > ₹2,000.00`).
   - Live order status tracker + cancel button (enabled only in `PLACED` / `ACCEPTED`).
3. **Auth & Isolation:** Store bearer JWT cleanly on the client and attach `Authorization: Bearer <token>` on all API/SSE requests.
4. **Scope Discipline:** Do not build frontend UI until backend M1–M3 (`commerce` + `safety` + `/mcp`) pass tests. Keep styling clean and functional with Tailwind CSS—avoid heavy animation libraries or dashboard bloat.
