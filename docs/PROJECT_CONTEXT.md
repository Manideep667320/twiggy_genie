# Project Context — Twiggy Genie

## 1. Challenge Summary

**Twiggy** is a food-delivery platform operating across six Indian cities: **Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune**.

**Twiggy Genie** enables users to order food through:
1. **Any external MCP-compatible AI assistant** (e.g., Claude Desktop, Cursor, ChatGPT, Gemini, MCP Inspector) connecting over authenticated remote Streamable HTTP (`/mcp`).
2. **Twiggy's own Genie web application** (React + TypeScript chat interface with streaming responses, visible tool-call trace, live cart, explicit confirmation, and order tracking).

Example user request:
> *"Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."*

This is **not a toy food chatbot**. It is a **transactional commerce system** where an LLM operates standard MCP tools while deterministic backend rules enforce identity isolation, dietary/allergen safety, budget limits, restaurant availability, and explicit transaction confirmation.

---

## 2. Scoring & Evaluation Criteria

| Area | Weight | Key Focus |
|---|---:|---|
| Authentication / Data | 10 | User isolation, profile constraints, `POST /api/eval/token`, dataset ingestion |
| Commerce API | 15 | Search filters, menu retrieval, cart, order lifecycle, closed-restaurant enforcement, ETA |
| MCP | 20 | Remote Streamable HTTP `/mcp`, bearer auth, 8 typed tools, real client compatibility |
| Agent | 20 | NL constraint extraction, multi-turn edits, ask-vs-act, preview + explicit approval |
| Guardrails | 15 | Diet, allergen, unknown metadata, >₹2,000 confirmation, prompt-injection defense |
| Evaluation | 10 | ≥25 intents (target all 40), metrics, adversarial tests, real failure + fix |
| Engineering | 10 | Clean modular codebase, tests, docs, reproducible setup, deployment |
| **Total Core** | **100** | |
| Bonus | +30 | Preference memory, voice, Hinglish, group orders, live SSE tracking (strictly post-core) |

### Hidden Grading Reality
Hidden evaluators will:
- Call `POST /api/eval/token` to mint isolated test users with specific `diet`, `allergens`, `city`, and `budget`.
- Connect directly to `/mcp` with that bearer token and execute ~15 ordering tasks—including **allergen traps, budget violations, stale/reused confirmations, closed restaurants, and prompt-injection descriptions**.

### Mandatory Walkthrough Questions
The team must be prepared to answer with concrete code and real measured data:
1. *Why does the confirmation ID live in backend code?*
2. *How does the agent decide to ask versus act?*
3. *What was one actual evaluation failure and how was it fixed?* (Must be observed from a real test run—never fabricated.)

---

## 3. Current Project State (Honest Audit as of 23 Dec 2026)

| Stage | Status | Notes |
|---|---|---|
| 1. Understand Challenge & Dataset | ~90% | Requirements mapped; raw dataset verified at `data/source/twiggy_genie_v1/` (`restaurants.json`, `dishes.json`, `intents.json`, CSVs, `README.md`) |
| 2. Design Decision System & Contracts | In Progress | Architecture and specs consolidated into `docs/`; exact raw JSON field verification still required before DB migration |
| 3. Build Incremental Implementation | **0%** | Only documentation exists in workspace; no Python/TS source code yet |
| 4. Evaluate Aggressively | **0%** | Evaluation plan & 14 adversarial cases defined; no executable runner or measured metrics yet |
| 5. Audit & Package Submission | **0%** | No deployed endpoints or README evidence yet |

---

## 4. Prioritized Execution Strategy

### What We Are Building Now (Critical Path)
1. **Cross-check full CSV/JSON consistency** and inspect all 40 `intents.json` expectations in `data/source/twiggy_genie_v1/`.
2. **Backend Commerce + Safety + DB (Zero LLM)** passing unit + integration + adversarial `pytest`.
3. **Streamable HTTP `/mcp` mount** inside the same FastAPI modular monolith, validated with MCP Inspector and a real client.
4. **Genie LLM Agent + React UI** consuming the exact same MCP layer.
5. **Full 40-intent + 14-adversarial evaluation run** with real metrics published in `README.md`.

### Explicit Cut-List (Do Not Build Early)
- Microservice split between `commerce-api` and `mcp-server` (use a single FastAPI modular monolith).
- LangGraph or multi-agent swarms (use one clean tool-calling loop).
- FAISS / Chroma / vector RAG for restaurants/dishes (use indexed PostgreSQL queries).
- OpenTelemetry collector setup (use structured JSON logging first).
- Bonus features (voice, Hinglish, group orders, weather suggestions) until M1–M6 pass cleanly.
