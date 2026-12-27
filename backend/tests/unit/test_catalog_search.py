"""Unit tests for substring and tokenized catalog search query matching."""

from app.models.enums import VegType
from app.services.catalog_service import evaluate_query_match, tokenize_search_query


def _match(
    query: str,
    *,
    rest_name: str = "Tiffin Express 76",
    rest_cuisine: str = "Biryani",
    rest_city: str = "Hyderabad",
    dish_name: str = "Veg Dum Biryani",
    dish_veg_type: str = VegType.VEG,
    dish_jain_friendly: bool = False,
) -> tuple[bool, bool, bool]:
    q_lower = query.strip().lower()
    tokens = tokenize_search_query(q_lower)
    return evaluate_query_match(
        query_lower=q_lower,
        tokens=tokens,
        rest_name=rest_name,
        rest_cuisine=rest_cuisine,
        rest_city=rest_city,
        dish_name=dish_name,
        dish_veg_type=dish_veg_type,
        dish_jain_friendly=dish_jain_friendly,
    )


def test_single_and_partial_substring_queries_still_match() -> None:
    assert _match("biryani")[0] is True
    assert _match("bir")[0] is True
    assert _match("dum")[0] is True
    assert _match("Veg Dum Biryani") == (True, True, True)
    assert _match("Tiffin Express") == (True, False, True)
    assert _match("xyznotfound")[0] is False


def test_multi_word_veg_and_vegetarian_biryani_queries_match_veg_dishes() -> None:
    # "veg biryani" -> Veg Dum Biryani & Paneer Biryani match; Chicken Biryani does not
    assert _match("veg biryani", dish_name="Veg Dum Biryani", dish_veg_type=VegType.VEG)[0] is True
    assert _match("veg biryani", dish_name="Paneer Biryani", dish_veg_type=VegType.VEG)[0] is True
    assert (
        _match("vegetarian biryani", dish_name="Paneer Biryani", dish_veg_type=VegType.VEG)[0]
        is True
    )
    assert (
        _match(
            "veg biryani",
            dish_name="Hyderabadi Chicken Biryani",
            dish_veg_type=VegType.NONVEG,
        )[0]
        is False
    )
    assert _match("veg biryani", dish_name="Egg Biryani", dish_veg_type=VegType.EGG)[0] is False


def test_chatgpt_style_queries_with_city_and_filler_words() -> None:
    assert _match("Hyderabad biryani restaurants")[0] is True
    assert _match("best vegetarian biryani in Hyderabad")[0] is True
    assert _match("non-veg biryani", dish_name="Hyderabadi Chicken Biryani", dish_veg_type=VegType.NONVEG)[0] is True
    assert _match("non-veg biryani", dish_name="Veg Dum Biryani", dish_veg_type=VegType.VEG)[0] is False
    assert _match("jain paneer", dish_name="Paneer Tikka", dish_jain_friendly=True)[0] is True
    assert _match("jain paneer", dish_name="Paneer Tikka", dish_jain_friendly=False)[0] is False


def test_unrelated_restaurant_name_not_matched_for_diet_food_query() -> None:
    # R070 ("Biryani Hub 70", cuisine="Healthy") serving Quinoa Salad must NOT match "veg biryani"
    matched, _, _ = _match(
        "veg biryani",
        rest_name="Biryani Hub 70",
        rest_cuisine="Healthy",
        dish_name="Quinoa Salad",
        dish_veg_type=VegType.VEG,
    )
    assert matched is False


def test_punctuation_only_query_does_not_match_everything() -> None:
    assert _match("???")[0] is False
    assert _match("---")[0] is False


def test_street_food_preserves_food_token_and_drops_generic_food_word() -> None:
    assert (
        _match(
            "street food",
            rest_name="Chaat Point 23",
            rest_cuisine="Street Food",
            dish_name="Pani Puri",
        )[0]
        is True
    )
    assert _match("veg food", dish_name="Veg Dum Biryani", dish_veg_type=VegType.VEG)[0] is True
    assert _match("veg food", dish_name="Chicken Biryani", dish_veg_type=VegType.NONVEG)[0] is False
    assert (
        _match(
            "healthy food",
            rest_name="Biryani Hub 70",
            rest_cuisine="Healthy",
            dish_name="Quinoa Salad",
        )[0]
        is True
    )


def test_plural_queries_match_singular_dishes_and_cuisines() -> None:
    assert _match("veg biryanis", dish_name="Veg Dum Biryani", dish_veg_type=VegType.VEG)[0] is True
    assert _match("dosas", rest_name="Dosa House", rest_cuisine="South Indian", dish_name="Masala Dosa")[0] is True
    assert _match("curries", rest_name="Coastal Kitchen", rest_cuisine="Seafood", dish_name="Prawn Curry", dish_veg_type=VegType.NONVEG)[0] is True
    assert _match("desserts", rest_name="Sweet Co 111", rest_cuisine="Desserts", dish_name="Chocolate Brownie")[0] is True
