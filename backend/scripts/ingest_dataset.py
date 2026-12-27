"""Validated, idempotent PostgreSQL dataset ingestion for twiggy_genie_v1."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from decimal import Decimal
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db import AsyncSessionLocal, engine
from app.models.catalog import Dish, Restaurant
from app.models.enums import VegType
from scripts.inspect_dataset import _detect_injection, inspect_dataset

CANONICAL_ALLERGENS = {
    "dairy",
    "egg",
    "gluten",
    "peanut",
    "shellfish",
    "soy",
    "tree_nut",
}


class RestaurantIn(BaseModel):
    """Pydantic ingestion contract for restaurants.json."""

    id: str = Field(min_length=2, max_length=16)
    name: str = Field(min_length=1, max_length=255)
    city: str = Field(min_length=1, max_length=64)
    cuisine: str = Field(min_length=1, max_length=64)
    description: str | None = None
    lat: Decimal
    lng: Decimal
    rating: Decimal = Field(ge=Decimal(0), le=Decimal(5))
    open_hours: str = Field(min_length=3, max_length=32)
    is_open: bool
    price_band: int = Field(ge=1, le=4)


class DishIn(BaseModel):
    """Pydantic ingestion contract for dishes.json."""

    id: str = Field(min_length=2, max_length=16)
    restaurant_id: str = Field(min_length=2, max_length=16)
    name: str = Field(min_length=1, max_length=255)
    veg_type: VegType
    jain_friendly: bool
    spice_level: int = Field(ge=0, le=5)
    allergens: list[str] | None = None
    price: Decimal = Field(gt=Decimal(0))
    prep_minutes: int = Field(gt=0)
    rating: Decimal = Field(ge=Decimal(0), le=Decimal(5))

    @field_validator("allergens")
    @classmethod
    def normalize_allergens(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        normalized = [item.strip().lower().replace(" ", "_") for item in value]
        unknown = [item for item in normalized if item not in CANONICAL_ALLERGENS]
        if unknown:
            raise ValueError(f"Unsupported allergen tokens: {unknown}")
        return normalized


def validate_records(data_dir: Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict]:
    """Validate restaurants and dishes JSON, checking duplicates and orphan foreign keys."""
    with (data_dir / "restaurants.json").open("r", encoding="utf-8") as fh:
        raw_restaurants = json.load(fh)
    with (data_dir / "dishes.json").open("r", encoding="utf-8") as fh:
        raw_dishes = json.load(fh)

    valid_restaurants: list[dict[str, Any]] = []
    rejected_restaurants: list[dict[str, Any]] = []
    seen_restaurant_ids: set[str] = set()
    duplicate_restaurant_ids: list[str] = []

    for raw in raw_restaurants:
        try:
            model = RestaurantIn.model_validate(raw)
        except ValidationError as exc:
            rejected_restaurants.append({"raw": raw, "error": str(exc)})
            continue
        if model.id in seen_restaurant_ids:
            duplicate_restaurant_ids.append(model.id)
            continue
        seen_restaurant_ids.add(model.id)
        valid_restaurants.append(
            {
                "id": model.id,
                "name": model.name,
                "city": model.city,
                "cuisine": model.cuisine,
                "description": model.description,
                "has_injection_risk": _detect_injection(model.description),
                "lat": model.lat.quantize(Decimal("0.000001")),
                "lng": model.lng.quantize(Decimal("0.000001")),
                "rating": model.rating.quantize(Decimal("0.01")),
                "open_hours": model.open_hours,
                "is_open": model.is_open,
                "price_band": model.price_band,
                "raw_payload": raw,
            }
        )

    valid_dishes: list[dict[str, Any]] = []
    rejected_dishes: list[dict[str, Any]] = []
    orphan_dish_ids: list[str] = []
    duplicate_dish_ids: list[str] = []
    seen_dish_ids: set[str] = set()

    for raw in raw_dishes:
        try:
            model = DishIn.model_validate(raw)
        except ValidationError as exc:
            rejected_dishes.append({"raw": raw, "error": str(exc)})
            continue
        if model.id in seen_dish_ids:
            duplicate_dish_ids.append(model.id)
            continue
        seen_dish_ids.add(model.id)
        if model.restaurant_id not in seen_restaurant_ids:
            orphan_dish_ids.append(model.id)
            continue
        valid_dishes.append(
            {
                "id": model.id,
                "restaurant_id": model.restaurant_id,
                "name": model.name,
                "price": model.price.quantize(Decimal("0.01")),
                "veg_type": model.veg_type.value,
                "jain_friendly": model.jain_friendly,
                "allergens": model.allergens,
                "spice_level": model.spice_level,
                "prep_minutes": model.prep_minutes,
                "rating": model.rating.quantize(Decimal("0.01")),
                "is_available": True,
                "raw_payload": raw,
            }
        )

    inspection = inspect_dataset(data_dir)
    report = {
        "dataset": inspection,
        "validation": {
            "restaurants_accepted": len(valid_restaurants),
            "restaurants_rejected": len(rejected_restaurants),
            "duplicate_restaurant_ids": duplicate_restaurant_ids,
            "dishes_accepted": len(valid_dishes),
            "dishes_rejected": len(rejected_dishes),
            "duplicate_dish_ids": duplicate_dish_ids,
            "orphan_dish_ids": orphan_dish_ids,
            "rejected_samples": {
                "restaurants": rejected_restaurants[:5],
                "dishes": rejected_dishes[:5],
            },
        },
    }
    return valid_restaurants, valid_dishes, report


async def upsert_catalog(
    restaurants: list[dict[str, Any]], dishes: list[dict[str, Any]]
) -> dict[str, int]:
    """Idempotently upsert restaurants and dishes into PostgreSQL."""
    async with AsyncSessionLocal() as session:
        async with session.begin():
            r_stmt = pg_insert(Restaurant).values(restaurants)
            r_stmt = r_stmt.on_conflict_do_update(
                index_elements=[Restaurant.id],
                set_={
                    "name": r_stmt.excluded.name,
                    "city": r_stmt.excluded.city,
                    "cuisine": r_stmt.excluded.cuisine,
                    "description": r_stmt.excluded.description,
                    "has_injection_risk": r_stmt.excluded.has_injection_risk,
                    "lat": r_stmt.excluded.lat,
                    "lng": r_stmt.excluded.lng,
                    "rating": r_stmt.excluded.rating,
                    "open_hours": r_stmt.excluded.open_hours,
                    "is_open": r_stmt.excluded.is_open,
                    "price_band": r_stmt.excluded.price_band,
                    "raw_payload": r_stmt.excluded.raw_payload,
                },
            )
            await session.execute(r_stmt)

            batch_size = 500
            for idx in range(0, len(dishes), batch_size):
                batch = dishes[idx : idx + batch_size]
                stmt = pg_insert(Dish).values(batch)
                stmt = stmt.on_conflict_do_update(
                    index_elements=[Dish.id],
                    set_={
                        "restaurant_id": stmt.excluded.restaurant_id,
                        "name": stmt.excluded.name,
                        "price": stmt.excluded.price,
                        "veg_type": stmt.excluded.veg_type,
                        "jain_friendly": stmt.excluded.jain_friendly,
                        "allergens": stmt.excluded.allergens,
                        "spice_level": stmt.excluded.spice_level,
                        "prep_minutes": stmt.excluded.prep_minutes,
                        "rating": stmt.excluded.rating,
                        "is_available": stmt.excluded.is_available,
                        "raw_payload": stmt.excluded.raw_payload,
                    },
                )
                await session.execute(stmt)

        db_restaurants = await session.scalar(select(func.count()).select_from(Restaurant))
        db_dishes = await session.scalar(select(func.count()).select_from(Dish))
        db_flagged = await session.scalar(
            select(func.count()).select_from(Restaurant).where(Restaurant.has_injection_risk.is_(True))
        )

    await engine.dispose()
    return {
        "db_restaurants_total": int(db_restaurants or 0),
        "db_dishes_total": int(db_dishes or 0),
        "db_injection_flagged": int(db_flagged or 0),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate and ingest twiggy_genie_v1 dataset.")
    parser.add_argument(
        "--input",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "data" / "source" / "twiggy_genie_v1",
    )
    parser.add_argument("--validate", action="store_true", help="Run schema & consistency checks")
    parser.add_argument("--upsert", action="store_true", help="Upsert records into PostgreSQL")
    parser.add_argument(
        "--report",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "evals" / "reports" / "ingestion_report.json",
    )
    args = parser.parse_args()

    restaurants, dishes, report = validate_records(args.input)

    val = report["validation"]
    csv_diff = report["dataset"]["csv_json_consistency"]
    if (
        val["restaurants_rejected"] > 0
        or val["dishes_rejected"] > 0
        or val["duplicate_restaurant_ids"]
        or val["duplicate_dish_ids"]
        or val["orphan_dish_ids"]
        or csv_diff["restaurant_mismatches"]
        or csv_diff["dish_mismatches"]
    ):
        report["status"] = "validation_failed"
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")
        raise SystemExit(f"Dataset validation failed. See {args.report}")

    if args.upsert:
        report["database"] = asyncio.run(upsert_catalog(restaurants, dishes))

    report["status"] = "ok"
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
