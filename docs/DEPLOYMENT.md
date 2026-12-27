# Deployment Guide — Twiggy Genie (Neon + Render + Vercel)

## 1. Production Topology

| Layer | Host | Notes |
|---|---|---|
| **Database** | **Neon** (PostgreSQL 16+) | Managed serverless Postgres; use pooled or standard SSL `postgresql+asyncpg://...` connection string |
| **Backend + `/mcp` + Simulator** | **Render** (Docker Web Service) | Persistent container required so Streamable HTTP `/mcp` and the async order simulator stay alive (never deploy `/mcp` to short-lived serverless functions) |
| **Genie Web App** | **Vercel** | Static Vite + React + TypeScript + Tailwind SPA (`frontend/`) |

---

## 2. Database Setup (Neon)

1. Create a Neon project (PostgreSQL 16+) and copy the connection URI (`sslmode=require`).
2. From `backend/` with `DATABASE_URL` pointing to Neon (`postgresql+asyncpg://...`):
   ```bash
   alembic upgrade head
   python scripts/ingest_dataset.py --input ../data/source/twiggy_genie_v1 --validate --upsert
   ```
3. Verify `120` restaurants and `3000` dishes exist in Neon.

---

## 3. Backend + MCP Service (Render)

1. Deploy `backend/` as a **Docker Web Service** on Render (listening on `0.0.0.0:$PORT`).
2. Configure **Health Check Path:** `/health`.
3. Set Environment Variables in Render (never commit secrets):
   ```env
   DATABASE_URL=postgresql+asyncpg://<user>:<password>@<neon-host>/<db>?ssl=require
   JWT_SECRET=<generate-64-char-random-secret>
   JWT_ALGORITHM=HS256
   JWT_EXPIRE_MINUTES=1440
   LLM_PROVIDER=gemini
   LLM_API_KEY=<your-gemini-api-key>
   LLM_MODEL=gemini-2.5-flash
   HIGH_VALUE_ORDER_THRESHOLD_INR=2000.00
   CONFIRMATION_TTL_SECONDS=300
   ORDER_SIMULATOR_ENABLED=true
   ORDER_STEP_DELAY_SECONDS=20
   ALLOWED_ORIGINS=https://<your-vercel-app>.vercel.app
   ENVIRONMENT=production
   ```
4. **Render Single-Instance Note:** Run 1 backend instance during demo/evaluation so the async order simulator runs cleanly without duplicate transition attempts (transactions also guard against concurrent updates via `WHERE status = :prev`).

---

## 4. Frontend App (Vercel)

1. Set Root Directory in Vercel to `frontend/`.
2. Build Command: `npm run build` · Output Directory: `dist`.
3. Environment Variable:
   ```env
   VITE_API_BASE_URL=https://<your-render-service>.onrender.com
   ```

---

## 5. Post-Deploy Smoke & External MCP Verification

Run these checks against the live Render + Neon + Vercel URLs before submission:

1. **Health Check:**
   `curl https://<render-url>/health` → `{"status":"ok","database":"connected","simulator":"running"}`
2. **Eval Token Mint:**
   ```bash
   curl -X POST https://<render-url>/api/eval/token \
     -H "Content-Type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Hyderabad","budget":500}'
   ```
3. **MCP Inspector (Live HTTPS):**
   - Connect to `https://<render-url>/mcp` using Streamable HTTP transport and header `Authorization: Bearer <token>`.
   - Verify `tools/list` returns all 8 tools and run `get_menu("R001")` + `add_to_cart("D0001")`.
4. **Real External Client Test:**
   - Connect Claude Desktop or Cursor to `https://<render-url>/mcp` with the bearer token and place + track an order.
5. **Vercel Frontend Test:**
   - Open `https://<vercel-url>`, run a multi-turn order + high-value confirmation (`> ₹2,000`), and verify cart sync + order tracking.
