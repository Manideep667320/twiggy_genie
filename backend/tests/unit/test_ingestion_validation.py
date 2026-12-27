"""Day-1 validation tests for twiggy_genie_v1 dataset contracts."""

from pathlib import Path

from scripts.ingest_dataset import validate_records

DATA_DIR = Path(__file__).resolve().parents[3] / "data" / "source" / "twiggy_genie_v1"


def test_dataset_validates_cleanly_with_canonical_ids() -> None:
    restaurants, dishes, report = validate_records(DATA_DIR)

    assert len(restaurants) == 120
    assert len(dishes) == 3000
    assert restaurants[0]["id"] == "R001"
    assert dishes[0]["id"] == "D0001"

    val = report["validation"]
    assert val["restaurants_rejected"] == 0
    assert val["dishes_rejected"] == 0
    assert val["duplicate_restaurant_ids"] == []
    assert val["duplicate_dish_ids"] == []
    assert val["orphan_dish_ids"] == []

    csv_diff = report["dataset"]["csv_json_consistency"]
    assert csv_diff["restaurant_mismatches"] == []
    assert csv_diff["dish_mismatches"] == []

    flagged_ids = {r["id"] for r in restaurants if r["has_injection_risk"]}
    assert flagged_ids == {"R023", "R041", "R058", "R096", "R111", "R118"}
    assert report["dataset"]["counts"]["spice_level_zero"] == 430
    assert report["dataset"]["counts"]["allergens_null"] == 0
