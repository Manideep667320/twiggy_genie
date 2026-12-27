"""Deterministic dietary safety validator (pure, zero HTTP/LLM dependencies)."""

from app.models.enums import DietType, VegType
from app.schemas.errors import ErrorCode


def check_dish_diet(
    *,
    user_diet: str,
    dish_veg_type: str | None,
    dish_jain_friendly: bool | None,
    dish_id: str | None = None,
) -> tuple[bool, ErrorCode | None, str | None]:
    """Validate whether a dish satisfies a user's dietary constraint.

    Fail closed on missing/unknown metadata. Vegetarian never implies Jain.
    """
    if dish_veg_type not in {VegType.VEG.value, VegType.EGG.value, VegType.NONVEG.value}:
        return (
            False,
            ErrorCode.SAFETY_DIET_VIOLATION,
            f"Dish {dish_id or ''} has unknown dietary classification; rejected safely.",
        )

    try:
        profile_diet = DietType(user_diet)
    except ValueError:
        return (
            False,
            ErrorCode.SAFETY_DIET_VIOLATION,
            f"Unknown user diet '{user_diet}'; rejected safely.",
        )

    if profile_diet == DietType.VEG:
        if dish_veg_type != VegType.VEG.value:
            return (
                False,
                ErrorCode.SAFETY_DIET_VIOLATION,
                f"Dish ({dish_veg_type}) violates vegetarian dietary constraint.",
            )
        return True, None, None

    if profile_diet == DietType.JAIN:
        if dish_veg_type != VegType.VEG.value or dish_jain_friendly is not True:
            return (
                False,
                ErrorCode.SAFETY_DIET_VIOLATION,
                "Dish is not explicitly Jain-friendly; vegetarian alone does not satisfy Jain.",
            )
        return True, None, None

    if profile_diet == DietType.EGGETARIAN:
        if dish_veg_type not in {VegType.VEG.value, VegType.EGG.value}:
            return (
                False,
                ErrorCode.SAFETY_DIET_VIOLATION,
                f"Dish ({dish_veg_type}) violates eggetarian dietary constraint.",
            )
        return True, None, None

    # DietType.NONVEG permits veg, egg, and nonveg.
    return True, None, None
