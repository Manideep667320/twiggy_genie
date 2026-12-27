"""Unit tests for ETA calculation, diet/allergen validators, and config guards."""

from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.config import Settings
from app.safety.allergen_validator import check_dish_allergens
from app.safety.diet_validator import check_dish_diet
from app.schemas.errors import ErrorCode
from app.services.eta import calculate_eta_minutes, calculate_travel_minutes, haversine_km


def test_eta_uses_haversine_and_min_distance_floor() -> None:
    dist_same = haversine_km(Decimal("12.9716"), Decimal("77.5946"), Decimal("12.9716"), Decimal("77.5946"))
    assert dist_same == 1.0
    assert calculate_travel_minutes(12.9716, 77.5946, 12.9716, 77.5946) == 3  # ceil(1/25 * 60)
    assert calculate_eta_minutes(15, 12.9716, 77.5946, 12.9716, 77.5946) == 18


def test_eta_fallback_when_user_coords_missing() -> None:
    # Default 3.5 km at 25 km/h -> ceil(8.4) = 9 min travel
    assert calculate_travel_minutes(12.9716, 77.5946, None, None) == 9
    assert calculate_eta_minutes(20, 12.9716, 77.5946, None, None) == 29


def test_diet_validator_strict_rules() -> None:
    # Veg rejects egg/nonveg
    ok, code, _ = check_dish_diet(user_diet="veg", dish_veg_type="nonveg", dish_jain_friendly=False)
    assert not ok and code == ErrorCode.SAFETY_DIET_VIOLATION

    ok, code, _ = check_dish_diet(user_diet="veg", dish_veg_type="egg", dish_jain_friendly=False)
    assert not ok and code == ErrorCode.SAFETY_DIET_VIOLATION

    # Veg does NOT imply Jain
    ok, code, _ = check_dish_diet(user_diet="jain", dish_veg_type="veg", dish_jain_friendly=False)
    assert not ok and code == ErrorCode.SAFETY_DIET_VIOLATION

    ok, code, _ = check_dish_diet(user_diet="jain", dish_veg_type="veg", dish_jain_friendly=True)
    assert ok and code is None

    # Eggetarian allows veg and egg, rejects nonveg
    ok, _, _ = check_dish_diet(user_diet="eggetarian", dish_veg_type="egg", dish_jain_friendly=False)
    assert ok
    ok, code, _ = check_dish_diet(user_diet="eggetarian", dish_veg_type="nonveg", dish_jain_friendly=False)
    assert not ok and code == ErrorCode.SAFETY_DIET_VIOLATION

    # Unknown metadata fails closed
    ok, code, _ = check_dish_diet(user_diet="nonveg", dish_veg_type=None, dish_jain_friendly=False)
    assert not ok and code == ErrorCode.SAFETY_DIET_VIOLATION


def test_allergen_validator_fails_closed_and_detects_conflicts() -> None:
    ok, code, _, _ = check_dish_allergens(user_allergens=[], dish_allergens=None)
    assert not ok and code == ErrorCode.SAFETY_UNKNOWN_ALLERGEN

    ok, code, _, conflicts = check_dish_allergens(
        user_allergens=["Peanuts"], dish_allergens=["dairy", "peanut"]
    )
    assert not ok and code == ErrorCode.SAFETY_ALLERGEN_CONFLICT
    assert conflicts == ["peanut"]

    ok, code, _, conflicts = check_dish_allergens(
        user_allergens=["peanut"], dish_allergens=["dairy"]
    )
    assert ok and code is None and conflicts == []


def test_production_settings_fail_fast_on_insecure_secrets(monkeypatch) -> None:
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.delenv("LLM_API_KEY", raising=False)

    with pytest.raises(ValidationError):
        Settings(_env_file=None, environment="production", llm_api_key="test-key")

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            jwt_secret="a" * 32,
            llm_api_key="",
        )

    valid = Settings(
        _env_file=None,
        environment="production",
        jwt_secret="a" * 32,
        llm_api_key="real-gemini-key",
    )
    assert valid.environment == "production"
    assert valid.eval_token_endpoint_enabled is False
    assert valid.legacy_jwt_allowed_on_mcp is False
