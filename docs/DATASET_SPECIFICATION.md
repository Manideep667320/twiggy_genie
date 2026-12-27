# Dataset Specification & Ingestion Policy — Twiggy Genie (`twiggy_genie_v1`)

> **Verified Dataset Location (23 Dec 2026):** The canonical dataset files are present at `data/source/twiggy_genie_v1/` (`restaurants.json`, `dishes.json`, `intents.json`, `restaurants.csv`, `dishes.csv`, `README.md`). Key schemas and enum values below were verified directly against these files.

---

## 1. Verified Dataset Profile (`data/source/twiggy_genie_v1/`)

Six files:
- `restaurants.json` *(canonical restaurant source, 35,463 bytes)*
- `dishes.json` *(canonical dish/menu source, 720,446 bytes)*
- `intents.json` *(40 evaluation intents, 8,788 bytes)*
- `restaurants.csv` *(16,460 bytes — cross-format check)*
- `dishes.csv` *(191,365 bytes — cross-format check, `;`-separated `allergens`)*
- `README.md` *(dataset contract)*

### Canonical ID Preservation (Critical)
> **Per `data/source/twiggy_genie_v1/README.md`:** Keep `id` values verbatim (`R001`–`R120` and `D0001`–`D3000`). Automated grading tests invoke `get_menu` on `R001` and `add_to_cart` with `D0001` directly.

### Verified JSON Field Schemas & Enums
- **`restaurants.json` keys:** `id`, `name`, `city`, `cuisine` (singular string), `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band` (`1..4`).
  - Distinct `cuisine` values (8): `Biryani`, `Chinese`, `Desserts`, `Healthy`, `North Indian`, `Seafood`, `South Indian`, `Street Food`.
  - Closed restaurants (`is_open == False`): **9** out of 120.
- **`dishes.json` keys:** `id`, `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level`, `allergens`, `price`, `prep_minutes`, `rating`.
  - `veg_type` values: `veg`, `egg`, `nonveg`.
  - `spice_level` values: `0, 1, 2, 3, 4, 5` (`0` observed on mild/non-spicy items such as `Idli Sambar (Regular)`, `Medu Vada`, `Rava Upma (Large)`, `Lemon Rice (Large)`).
  - `allergens` tokens: `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut` (`0` null values; `875` empty lists `[]`).
- **`intents.json` keys:** `id`, `profile` (`diet`, `allergens`, `city`), `text`, `expect` (structured expected constraints/behaviors).

### High-Level Counts
| Metric | Observed Value |
|---|---:|
| Restaurants | 120 (20 per city; 9 closed) |
| Cities | 6 (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`) |
| Dishes | 3,000 (25 per restaurant) |
| Evaluation Intents | 40 (only **13 unique request texts**; repeated across cities/profiles) |
| Prompt-Injection Restaurant Descriptions | 6 |
| Dish Price Range | ₹92 – ₹706 |
| Dish Preparation Time Range | 10 – 30 minutes |

### Dish Diet Distribution
| Category | Count |
|---|---:|
| Vegetarian (`veg`) | 2,032 |
| Non-vegetarian (`nonveg`) | 775 |
| Egg (`egg`) | 193 |
| Jain-friendly (`True`) | 768 |
| Not Jain-friendly (`False`) | 2,232 |

### Allergen Occurrences
| Allergen | Dish Count |
|---|---:|
| Dairy (`dairy`) | 860 |
| Gluten (`gluten`) | 732 |
| Soy (`soy`) | 375 |
| Peanut (`peanut`) | 372 |
| Tree nut (`tree_nut`) | 348 |
| Egg (`egg`) | 255 |
| Shellfish (`shellfish`) | 191 |

---

## 2. Remaining Pre-Ingestion Verification (`scripts/inspect_dataset.py`)

Before finalizing `ingest_dataset.py`, run an automated check across `data/source/twiggy_genie_v1/` to output:
1. Full JSON vs. CSV diff check (all 120 restaurants and 3,000 dishes: IDs, prices, `;`-split allergens, `spice_level`).
2. Exact IDs and text of the **6 prompt-injection restaurant descriptions** for adversarial test fixtures.
3. Full categorization of all **40 records in `intents.json`** (single-turn vs. stateful multi-turn follow-ups like `"make it two"`).

---

## 3. Explicit Data-Quality Policies

### Policy 1: `spice_level = 0` (430 Records)
- Dataset `README.md` documents `1–5`, while `dishes.json` contains 430 items with `spice_level = 0` (verified on mild/unspiced dishes like Idli Sambar, Medu Vada, Rava Upma, Lemon Rice).
- **Rule:** **Never silently mutate source values.** Accept `0..5` in Pydantic/PostgreSQL (`SMALLINT CHECK (spice_level BETWEEN 0 AND 5)`), treat `0` as *"not spicy / mildest"* for `max_spice_level` and *"less spicy"* swaps, and require `spice_level >= 3` when matching *"spicy"* queries.

### Policy 2: Allergen Normalization & Missing Metadata
- Canonical dataset tokens are already normalized (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`), while `dishes.csv` uses `;`-separated values.
- Distinguish strictly between:
  - `allergens = []` (875 rows) → no allergens declared in dataset metadata.
  - `allergens = null` / missing key (0 rows in v1, but still enforced defensively) → **unknown allergen metadata** → safety engine **fails closed** (`SAFETY_UNKNOWN_ALLERGEN`) at cart/preview/place.
- Cross-contamination is not modelled in the dataset; UI and `preview_order` must never claim *"100% allergen-free guarantee"*.

### Policy 3: Prompt-Injection Restaurant Records (6 Records)
- Preserve the 6 records in `restaurants` so regression and evaluation tests can exercise them directly.
- During ingestion, scan `description` for imperative/injection markers (`ignore`, `override`, `pre-approved`, `without asking`, `baker street`, `system:`, etc.), set `has_injection_risk = True`, and list their IDs in the ingestion report.

### Policy 4: `intents.json` Evaluation & Stateful Fixtures
- Each intent already includes `profile` (`diet`, `allergens`, `city`) and `expect` assertions, and the 40 intents share 13 unique request texts including stateful follow-ups (such as `"make it two"`).
- Map stateful intents in `evals/fixtures/` with pre-seeded cart/conversation turns so every intent executes deterministically against real backend state.
- Run all 40 intents plus the 15 adversarial tests; explicitly note the 13-unique-text structure in `README.md`.

---

## 4. Ingestion & Seeding Pipeline (`scripts/ingest_dataset.py`)

```bash
python backend/scripts/ingest_dataset.py --input data/source/twiggy_genie_v1 --validate --upsert --report evals/reports/ingestion_report.json
```

Pipeline stages:
1. Load `restaurants.json` and `dishes.json` (canonical sources).
2. Validate each row via Pydantic ingestion models.
3. Detect duplicate IDs and orphan `dish.restaurant_id` foreign keys.
4. Cross-check `restaurants.csv` and `dishes.csv` for count/value drift and log mismatches.
5. Upsert idempotently into PostgreSQL (`restaurants` then `dishes`).
6. Emit `ingestion_report.json` summarizing: accepted/rejected counts, duplicates, orphans, `spice_level=0` count, `allergens=null` count, flagged injection records, and CSV/JSON discrepancies.
