# Deployment Guide — Twiggy Genie (Neon + Render + Vercel)

## 1. Production Topology

| Layer | Host | Notes |
|---|---|---|
| **Database** | **Neon** (PostgreSQL 16+, `us-west-2`) | Managed serverless Postgres; `app/config.py` auto-normalizes `postgresql://` → `postgresql+asyncpg://`, `sslmode` → `ssl`, and strips `channel_binding` |
| **Backend + `/mcp` + OAuth 2.1 + Simulator** | **Render** (Docker Web Service, `oregon`) | Live URL: `https://twiggy-genie-xo8q.onrender.com` — single instance/worker so Streamable HTTP `/mcp` sessions and the async order simulator run cleanly |
| **Genie Web App** | **Vercel** | Static Vite + React + TypeScript + Tailwind SPA (`frontend/`) with `frontend/vercel.json` SPA rewrite so `/oauth/consent?request_id=...` resolves cleanly |

---

## 2. Database Setup (Neon)

1. Create a Neon project (PostgreSQL 16+) and copy the connection URI (`sslmode=require`).
2. From `backend/` with `DATABASE_URL` pointing to Neon:
   ```bash
   alembic upgrade head
   python scripts/ingest_dataset.py --input ../data/source/twiggy_genie_v1 --validate --upsert
   ```
3. Verify `120` restaurants, `3,000` dishes, `6` injection-flagged records, `alembic_version = 0002_oauth_provider`, and the 4 `oauth_*` tables (`oauth_clients`, `oauth_pending_requests`, `oauth_authorization_codes`, `oauth_tokens`).

---

## 3. Backend + MCP + OAuth 2.1 Service (Render)

Repo includes [render.yaml](../render.yaml), [backend/Dockerfile](../backend/Dockerfile), and [backend/.dockerignore](../backend/.dockerignore) (`mcp>=2.4.0,<3` pinned in `backend/pyproject.toml`).

- **Root Directory:** `backend`
- **Runtime:** Docker (`region: oregon` co-located with Neon `us-west-2`)
- **Instance Count:** `1` (single Uvicorn worker with `--proxy-headers --forwarded-allow-ips='*'`)
- **Health Check Path:** `/health`

### Required & Core Environment Variables
```env
ENVIRONMENT=production
DATABASE_URL=postgresql://<user>:<password>@<neon-host>/<db>?sslmode=require
JWT_SECRET=<random string, >= 32 chars>
JWT_ALGORITHM=HS256
JWT_EXPIRE_MINUTES=1440
OAUTH_ENCRYPTION_KEY=<dedicated random secret for Fernet DCR secrets>
LLM_PROVIDER=gemini
LLM_API_KEY=<your-gemini-api-key>
LLM_MODEL=gemini-2.5-flash
HIGH_VALUE_ORDER_THRESHOLD_INR=2000.00
CONFIRMATION_TTL_SECONDS=300
ORDER_SIMULATOR_ENABLED=true
ORDER_STEP_DELAY_SECONDS=20
MCP_PUBLIC_URL=https://twiggy-genie-xo8q.onrender.com
MCP_ALLOWED_HOSTS=twiggy-genie-xo8q.onrender.com
FRONTEND_PUBLIC_URL=https://<your-vercel-app>.vercel.app
ALLOWED_ORIGINS=https://<your-vercel-app>.vercel.app
OAUTH_REGISTER_RATE_LIMIT_PER_MINUTE=20
```

- **Do not** append `/mcp` to `MCP_PUBLIC_URL` (`config.py` appends it automatically).
- **Do not** leave `MCP_ALLOWED_HOSTS` at localhost in production (DNS-rebinding protection will return `421 Misdirected Request`).
- For backend-only testing with a local Vite frontend, set `FRONTEND_PUBLIC_URL=http://localhost:5173` and `ALLOWED_ORIGINS=http://localhost:5173`.
- **Optional grader flags** (both default to `false` when `ENVIRONMENT=production`):
  ```env
  ENABLE_EVAL_TOKEN_ENDPOINT=true   # Only if automated graders call POST /api/eval/token
  OAUTH_ALLOW_LEGACY_JWT=true       # Only if automated graders pass raw JWTs to /mcp
  ```
  *(Note: first-party `/api/genie/chat` web login JWTs always work via `MCPToolBridge(allow_first_party_jwt=True)` even when `OAUTH_ALLOW_LEGACY_JWT=false`.)*

---

## 4. Frontend App (Vercel)

1. Set Root Directory in Vercel to `frontend/`.
2. Build Command: `npm run build` · Output Directory: `dist`.
3. `frontend/vercel.json` is included so deep-links to `/oauth/consent?request_id=...` rewrite to `index.html`.
4. Environment Variable:
   ```env
   VITE_API_BASE_URL=https://twiggy-genie-xo8q.onrender.com
   ```
5. After Vercel assigns your production URL, update `FRONTEND_PUBLIC_URL` and `ALLOWED_ORIGINS` on Render to match.

---

## 5. Post-Deploy Smoke Checks

1. **Health Check:**
   `curl https://twiggy-genie-xo8q.onrender.com/health` → `{"status":"ok","database":"connected","simulator":"running"}`
2. **OAuth 2.1 Discovery:**
   - `curl https://twiggy-genie-xo8q.onrender.com/.well-known/oauth-protected-resource/mcp`
   - `curl https://twiggy-genie-xo8q.onrender.com/.well-known/oauth-authorization-server`
3. **Unauthenticated `/mcp` Challenge:**
   `curl -i -X POST https://twiggy-genie-xo8q.onrender.com/mcp -H "Content-Type: application/json" -d "{}"` → `401` with `WWW-Authenticate: Bearer resource_metadata="https://twiggy-genie-xo8q.onrender.com/.well-known/oauth-protected-resource/mcp", scope="mcp:tools"`
4. **Live Eval Suite (Over HTTPS):**
   ```bash
   backend/.venv/Scripts/python.exe -u evals/remote_runner.py \
     --base-url https://twiggy-genie-xo8q.onrender.com \
     --output evals/reports/day8_eval_run2_remote.json
   ```
5. **External MCP Client:**
   - Claude Code: `claude mcp add --transport http twiggy https://twiggy-genie-xo8q.onrender.com/mcp`
   - MCP Inspector: `npx @modelcontextprotocol/inspector` (Streamable HTTP → `https://twiggy-genie-xo8q.onrender.com/mcp`)
