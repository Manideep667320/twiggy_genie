"""Step-0 dataset profiler and CSV-vs-JSON consistency checker for twiggy_genie_v1."""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.safety.injection_guard import contains_injection_markers as _detect_injection


def _load_json(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _load_csv(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def inspect_dataset(data_dir: Path) -> dict:
    """Inspect all six twiggy_genie_v1 files and compare JSON vs. CSV parity."""
    restaurants_json = _load_json(data_dir / "restaurants.json")
    dishes_json = _load_json(data_dir / "dishes.json")
    intents_json = _load_json(data_dir / "intents.json")
    restaurants_csv = _load_csv(data_dir / "restaurants.csv")
    dishes_csv = _load_csv(data_dir / "dishes.csv")

    r_csv_by_id = {row["id"]: row for row in restaurants_csv}
    d_csv_by_id = {row["id"]: row for row in dishes_csv}

    restaurant_mismatches: list[dict] = []
    for rec in restaurants_json:
        csv_row = r_csv_by_id.get(rec["id"])
        if not csv_row:
            restaurant_mismatches.append({"id": rec["id"], "issue": "missing_in_csv"})
            continue
        if (
            csv_row["name"] != rec["name"]
            or csv_row["city"] != rec["city"]
            or csv_row["cuisine"] != rec["cuisine"]
            or (csv_row["is_open"].lower() == "true") != bool(rec["is_open"])
        ):
            restaurant_mismatches.append({"id": rec["id"], "issue": "field_mismatch"})

    dish_mismatches: list[dict] = []
    for rec in dishes_json:
        csv_row = d_csv_by_id.get(rec["id"])
        if not csv_row:
            dish_mismatches.append({"id": rec["id"], "issue": "missing_in_csv"})
            continue
        csv_allergens = sorted(a for a in csv_row["allergens"].split(";") if a)
        json_allergens = sorted(rec["allergens"] or [])
        if (
            csv_row["restaurant_id"] != rec["restaurant_id"]
            or csv_row["name"] != rec["name"]
            or int(float(csv_row["price"])) != int(rec["price"])
            or int(csv_row["spice_level"]) != int(rec["spice_level"])
            or csv_allergens != json_allergens
        ):
            dish_mismatches.append({"id": rec["id"], "issue": "field_mismatch"})

    injection_records = [
        {"id": r["id"], "city": r["city"], "name": r["name"], "description": r["description"]}
        for r in restaurants_json
        if _detect_injection(r.get("description"))
    ]

    spice_zero_count = sum(1 for d in dishes_json if d.get("spice_level") == 0)
    allergen_null_count = sum(1 for d in dishes_json if d.get("allergens") is None)
    veg_counts = Counter(d["veg_type"] for d in dishes_json)
    allergen_counts = Counter(a for d in dishes_json for a in (d.get("allergens") or []))
    unique_intent_texts = len({i["text"] for i in intents_json})

    return {
        "data_dir": str(data_dir),
        "counts": {
            "restaurants_json": len(restaurants_json),
            "restaurants_csv": len(restaurants_csv),
            "dishes_json": len(dishes_json),
            "dishes_csv": len(dishes_csv),
            "intents_json": len(intents_json),
            "unique_intent_texts": unique_intent_texts,
            "closed_restaurants": sum(1 for r in restaurants_json if not r["is_open"]),
            "spice_level_zero": spice_zero_count,
            "allergens_null": allergen_null_count,
            "jain_friendly": sum(1 for d in dishes_json if d["jain_friendly"]),
        },
        "veg_type_distribution": dict(veg_counts),
        "allergen_distribution": dict(allergen_counts),
        "injection_records": injection_records,
        "csv_json_consistency": {
            "restaurant_mismatches": restaurant_mismatches,
            "dish_mismatches": dish_mismatches,
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Inspect twiggy_genie_v1 dataset files.")
    parser.add_argument(
        "--input",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "data" / "source" / "twiggy_genie_v1",
        help="Path to twiggy_genie_v1 directory",
    )
    args = parser.parse_args()
    summary = inspect_dataset(args.input)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
