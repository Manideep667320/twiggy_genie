# Testing & Evaluation Rules

Canonical sources: [docs/EVALUATION_PLAN.md](../../docs/EVALUATION_PLAN.md), [docs/SECURITY.md](../../docs/SECURITY.md), [docs/DATASET_SPECIFICATION.md](../../docs/DATASET_SPECIFICATION.md)

1. **Exit-Criteria Driven:** A component is complete only when its automated `pytest` tests pass—never because "it compiles" or "looks right."
2. **Test Before LLM & UI:** Run and pass all unit (`safety/`, `eta`, `confirmation`) and integration/adversarial tests (`pytest` + `httpx`) on the commerce backend and `/mcp` before wiring the Gemini agent or React UI.
3. **Mandatory Adversarial Coverage:** All 15 adversarial cases in [docs/SECURITY.md](../../docs/SECURITY.md)—including parallel duplicate `place_order` concurrency and all 6 prompt-injection restaurants (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`)—must have automated assertions.
4. **No Fabricated Metrics:** Publish only real measured outputs from `evals/runner.py` in `evals/reports/` and [README.md](../../README.md). Never cite hypothetical failures as observed.
5. **Real MCP Client Gate:** Validate `/mcp` using MCP Inspector and an external MCP client (Claude Desktop or Cursor) over HTTPS before final submission.
