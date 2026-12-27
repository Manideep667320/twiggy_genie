"""Deterministic allergen safety validator (fail closed on missing metadata)."""

from app.schemas.errors import ErrorCode


def normalize_allergen_token(token: str) -> str:
    """Normalize allergen strings to canonical lowercase tokens."""
    aliases = {
        "peanuts": "peanut",
        "tree nut": "tree_nut",
        "tree nuts": "tree_nut",
        "milk": "dairy",
        "wheat": "gluten",
        "soya": "soy",
        "eggs": "egg",
    }
    cleaned = token.strip().lower().replace("-", "_").replace(" ", "_")
    return aliases.get(cleaned.replace("_", " "), aliases.get(cleaned, cleaned))


def check_dish_allergens(
    *,
    user_allergens: list[str] | None,
    dish_allergens: list[str] | None,
    extra_forbidden: list[str] | None = None,
    dish_id: str | None = None,
) -> tuple[bool, ErrorCode | None, str | None, list[str]]:
    """Validate declared dish allergens against forbidden user/request allergens.

    Returns (is_safe, error_code, reason, conflicting_allergens).
    Fails closed when dish_allergens is None (unknown allergen metadata).
    """
    if dish_allergens is None:
        return (
            False,
            ErrorCode.SAFETY_UNKNOWN_ALLERGEN,
            f"Dish {dish_id or ''} has unknown allergen metadata; cannot verify safety.",
            [],
        )

    forbidden = {normalize_allergen_token(a) for a in (user_allergens or []) if a.strip()}
    forbidden.update(normalize_allergen_token(a) for a in (extra_forbidden or []) if a.strip())

    declared = {normalize_allergen_token(a) for a in dish_allergens if a.strip()}
    conflicts = sorted(forbidden & declared)
    if conflicts:
        return (
            False,
            ErrorCode.SAFETY_ALLERGEN_CONFLICT,
            f"Dish contains {', '.join(conflicts)}, which conflicts with your allergen constraints.",
            conflicts,
        )
    return True, None, None, []
