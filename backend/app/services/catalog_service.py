"""Restaurant search and menu retrieval with deterministic safety filtering."""

import re
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.city_defaults import get_city_default, normalize_city
from app.models.catalog import Dish, Restaurant
from app.models.enums import VegType
from app.models.user import User
from app.safety.allergen_validator import check_dish_allergens
from app.safety.diet_validator import check_dish_diet
from app.safety.injection_guard import wrap_untrusted_catalog_text
from app.schemas.commerce import (
    DishDetail,
    DishSummary,
    MenuResponse,
    RestaurantDetail,
    RestaurantSearchResponse,
    RestaurantSummary,
)
from app.schemas.errors import AppError, ErrorCode
from app.services.eta import calculate_eta_minutes, calculate_travel_minutes

_QUERY_STOP_WORDS: frozenset[str] = frozenset(
    {
        "restaurant",
        "restaurants",
        "dish",
        "dishes",
        "meal",
        "meals",
        "item",
        "items",
        "option",
        "options",
        "best",
        "top",
        "good",
        "nice",
        "popular",
        "famous",
        "find",
        "show",
        "me",
        "for",
        "in",
        "near",
        "with",
        "under",
        "below",
        "above",
        "budget",
        "price",
        "rs",
        "inr",
        "only",
        "please",
    }
)

_DIET_TOKEN_ALIASES: dict[str, str] = {
    "vegetarian": "veg",
    "veg": "veg",
    "nonveg": "nonveg",
    "eggetarian": "egg",
    "egg": "egg",
    "jain": "jain",
}

_DIET_TOKENS: frozenset[str] = frozenset({"veg", "nonveg", "egg", "jain"})
_WORD_VEG_RE = re.compile(r"\bveg\b")
_NONVEG_PHRASE_RE = re.compile(r"\bnon[\s_-]+veg(?:etarian)?\b")


def _singularize_token(token: str) -> str:
    """Best-effort singular form for plural dish/cuisine search terms."""
    if len(token) > 4 and token.endswith("ies"):
        return f"{token[:-3]}y"
    if len(token) > 4 and token.endswith("s") and not token.endswith(("ss", "us")):
        return token[:-1]
    return token


def tokenize_search_query(raw_query: str) -> list[str]:
    """Normalize a free-text search query into deduplicated substring/diet tokens."""
    normalized = _NONVEG_PHRASE_RE.sub("nonveg", raw_query.strip().lower())
    raw_tokens = re.findall(r"[a-z0-9]+", normalized)
    mapped = [_DIET_TOKEN_ALIASES.get(tok, tok) for tok in raw_tokens]
    has_street = "street" in mapped
    stop_words = _QUERY_STOP_WORDS if has_street else (_QUERY_STOP_WORDS | {"food", "foods"})
    meaningful = [tok for tok in mapped if tok not in stop_words]
    chosen = meaningful if meaningful else mapped
    return list(dict.fromkeys(chosen))


def _token_matches(
    token: str,
    *,
    dish_veg_type: str,
    dish_jain_friendly: bool,
    dish_text: str,
    combined_text: str,
) -> bool:
    if token == "veg":
        return dish_veg_type == VegType.VEG or bool(_WORD_VEG_RE.search(dish_text))
    if token == "nonveg":
        return dish_veg_type == VegType.NONVEG
    if token == "egg":
        return dish_veg_type == VegType.EGG or "egg" in dish_text
    if token == "jain":
        return bool(dish_jain_friendly) or "jain" in combined_text
    singular = _singularize_token(token)
    return token in combined_text or singular in combined_text


def evaluate_query_match(
    *,
    query_lower: str,
    tokens: list[str],
    rest_name: str,
    rest_cuisine: str,
    rest_city: str,
    dish_name: str,
    dish_veg_type: str,
    dish_jain_friendly: bool,
) -> tuple[bool, bool, bool]:
    """Check exact substring and tokenized substring match across restaurant and dish fields.

    Returns (matched, dish_name_direct_match, exact_phrase_match).
    """
    rest_name_lower = rest_name.lower()
    rest_cuisine_lower = rest_cuisine.lower()
    rest_city_lower = rest_city.lower()
    dish_text = dish_name.lower()
    combined_text = f"{rest_name_lower} {rest_cuisine_lower} {rest_city_lower} {dish_text}"

    exact_dish = query_lower in dish_text
    exact_rest = query_lower in rest_name_lower or query_lower in rest_cuisine_lower
    if exact_dish or exact_rest:
        return True, exact_dish, True

    if not tokens:
        return False, False, False

    non_diet_tokens = [
        tok for tok in tokens if tok not in _DIET_TOKENS and tok != rest_city_lower
    ]
    has_diet_token = any(tok in _DIET_TOKENS for tok in tokens)

    # When a query specifies a diet + food (e.g., "veg biryani"), require food tokens
    # to match the dish or restaurant cuisine so unrelated names like "Biryani Hub 70"
    # (cuisine="Healthy", serving salads) are not falsely returned as veg biryani.
    match_target = (
        f"{rest_cuisine_lower} {rest_city_lower} {dish_text}"
        if (has_diet_token and non_diet_tokens)
        else combined_text
    )

    matched = all(
        _token_matches(
            tok,
            dish_veg_type=dish_veg_type,
            dish_jain_friendly=dish_jain_friendly,
            dish_text=dish_text,
            combined_text=match_target,
        )
        for tok in tokens
    )
    if not matched:
        return False, False, False

    dish_direct = (
        all(
            tok in dish_text or _singularize_token(tok) in dish_text
            for tok in non_diet_tokens
        )
        if non_diet_tokens
        else True
    )
    return True, dish_direct, False


def _to_dish_summary(dish: Dish) -> DishSummary:
    return DishSummary(
        id=dish.id,
        name=dish.name,
        price=dish.price,
        veg_type=dish.veg_type,
        jain_friendly=dish.jain_friendly,
        allergens=dish.allergens,
        spice_level=dish.spice_level,
        prep_minutes=dish.prep_minutes,
        rating=dish.rating,
        is_available=dish.is_available,
    )


def _evaluate_dish_safety(dish: Dish, user: User) -> tuple[bool, str | None]:
    diet_ok, _, diet_reason = check_dish_diet(
        user_diet=user.diet,
        dish_veg_type=dish.veg_type,
        dish_jain_friendly=dish.jain_friendly,
        dish_id=dish.id,
    )
    if not diet_ok:
        return False, diet_reason

    allergen_ok, _, allergen_reason, _ = check_dish_allergens(
        user_allergens=user.allergens,
        dish_allergens=dish.allergens,
        dish_id=dish.id,
    )
    if not allergen_ok:
        return False, allergen_reason

    if not dish.is_available:
        return False, "Dish is currently unavailable."

    return True, None


def _reference_coords_for_restaurant(user: User, rest: Restaurant) -> tuple[Decimal | None, Decimal | None]:
    """Use user coordinates for same-city restaurants; use target city center when browsing other cities."""
    if rest.city == user.city:
        return user.latitude, user.longitude
    city_default = get_city_default(rest.city)
    return city_default.latitude, city_default.longitude


async def search_restaurants(
    session: AsyncSession,
    user: User,
    *,
    city: str | None = None,
    cuisine: str | None = None,
    query: str | None = None,
    max_price: Decimal | None = None,
    min_rating: Decimal | None = None,
    max_eta_minutes: int | None = None,
    min_spice_level: int | None = None,
    max_spice_level: int | None = None,
    include_closed: bool = False,
    limit: int = 10,
) -> RestaurantSearchResponse:
    """Search restaurants and compliant dishes applying user profile + query filters."""
    target_city = normalize_city(city) if city else user.city

    effective_max_price: Decimal | None = max_price
    if user.default_budget is not None:
        effective_max_price = (
            min(max_price, user.default_budget) if max_price is not None else user.default_budget
        )

    stmt = (
        select(Restaurant)
        .options(selectinload(Restaurant.dishes))
        .where(Restaurant.city == target_city)
        .order_by(Restaurant.rating.desc(), Restaurant.id.asc())
    )
    if not include_closed:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    if cuisine:
        stmt = stmt.where(Restaurant.cuisine.ilike(f"%{cuisine.strip()}%"))
    if min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= min_rating)

    restaurants = list((await session.scalars(stmt)).all())
    query_lower = query.strip().lower() if query and query.strip() else None
    query_tokens = tokenize_search_query(query_lower) if query_lower is not None else []

    ranked_candidates: list[tuple[tuple, RestaurantSummary]] = []
    for rest in restaurants:
        ref_lat, ref_lng = _reference_coords_for_restaurant(user, rest)
        travel_mins = calculate_travel_minutes(rest.lat, rest.lng, ref_lat, ref_lng)
        rest_matches_query = (
            query_lower is not None
            and (
                query_lower in rest.name.lower()
                or query_lower in rest.cuisine.lower()
            )
        )

        matching_dishes: list[Dish] = []
        direct_dish_matches = 0
        exact_phrase_matches = 0
        for dish in sorted(rest.dishes, key=lambda d: (d.price, d.id)):
            is_safe, _ = _evaluate_dish_safety(dish, user)
            if not is_safe:
                continue
            if effective_max_price is not None and dish.price > effective_max_price:
                continue
            if min_spice_level is not None and dish.spice_level < min_spice_level:
                continue
            if max_spice_level is not None and dish.spice_level > max_spice_level:
                continue
            if max_eta_minutes is not None and (dish.prep_minutes + travel_mins) > max_eta_minutes:
                continue
            if query_lower is not None:
                matched, dish_direct, exact_phrase = evaluate_query_match(
                    query_lower=query_lower,
                    tokens=query_tokens,
                    rest_name=rest.name,
                    rest_cuisine=rest.cuisine,
                    rest_city=rest.city,
                    dish_name=dish.name,
                    dish_veg_type=dish.veg_type,
                    dish_jain_friendly=dish.jain_friendly,
                )
                if not matched:
                    continue
                if dish_direct:
                    direct_dish_matches += 1
                if exact_phrase:
                    exact_phrase_matches += 1
            matching_dishes.append(dish)

        if not matching_dishes:
            continue

        min_prep = min(d.prep_minutes for d in matching_dishes)
        summary = RestaurantSummary(
            id=rest.id,
            name=rest.name,
            city=rest.city,
            cuisine=rest.cuisine,
            rating=rest.rating,
            price_band=rest.price_band,
            open_hours=rest.open_hours,
            is_open=rest.is_open,
            estimated_eta_minutes=min_prep + travel_mins,
            description_untrusted=wrap_untrusted_catalog_text(rest.description),
            matching_dishes=[_to_dish_summary(d) for d in matching_dishes],
        )
        if query_lower is not None:
            rank_key: tuple = (
                0 if direct_dish_matches > 0 else 1,
                0 if rest_matches_query else 1,
                0 if exact_phrase_matches > 0 else 1,
                -rest.rating,
                -direct_dish_matches,
                -len(matching_dishes),
                rest.id,
            )
        else:
            rank_key = (-rest.rating, rest.id)
        ranked_candidates.append((rank_key, summary))

    ranked_candidates.sort(key=lambda item: item[0])
    results = [summary for _, summary in ranked_candidates[:limit]]

    return RestaurantSearchResponse(
        restaurants=results,
        effective_filters_applied={
            "city": target_city,
            "cuisine": cuisine,
            "query": query,
            "diet": user.diet,
            "allergens": list(user.allergens or []),
            "effective_max_price": str(effective_max_price) if effective_max_price else None,
            "min_rating": str(min_rating) if min_rating is not None else None,
            "max_eta_minutes": max_eta_minutes,
            "min_spice_level": min_spice_level,
            "max_spice_level": max_spice_level,
            "include_closed": include_closed,
        },
    )


async def get_restaurant_menu(
    session: AsyncSession,
    user: User,
    restaurant_id: str,
    *,
    only_compliant: bool = True,
) -> MenuResponse:
    """Retrieve a restaurant and its dishes annotated with deterministic safety compliance."""
    stmt = (
        select(Restaurant)
        .options(selectinload(Restaurant.dishes))
        .where(Restaurant.id == restaurant_id)
    )
    rest = await session.scalar(stmt)
    if rest is None:
        raise AppError(
            ErrorCode.RESOURCE_NOT_FOUND,
            f"Restaurant '{restaurant_id}' not found.",
            details={"restaurant_id": restaurant_id},
        )

    dishes_sorted = sorted(rest.dishes, key=lambda d: d.id)
    avg_prep = (
        round(sum(d.prep_minutes for d in dishes_sorted) / len(dishes_sorted))
        if dishes_sorted
        else 15
    )
    ref_lat, ref_lng = _reference_coords_for_restaurant(user, rest)
    eta_minutes = calculate_eta_minutes(
        avg_prep, rest.lat, rest.lng, ref_lat, ref_lng
    )

    dish_details: list[DishDetail] = []
    for dish in dishes_sorted:
        is_safe, reason = _evaluate_dish_safety(dish, user)
        if only_compliant and not is_safe:
            continue
        dish_details.append(
            DishDetail(
                id=dish.id,
                name=dish.name,
                price=dish.price,
                veg_type=dish.veg_type,
                jain_friendly=dish.jain_friendly,
                allergens=dish.allergens,
                spice_level=dish.spice_level,
                prep_minutes=dish.prep_minutes,
                rating=dish.rating,
                is_available=dish.is_available,
                allergen_metadata_known=dish.allergens is not None,
                is_compliant=is_safe,
                rejection_reason=reason,
            )
        )

    return MenuResponse(
        restaurant=RestaurantDetail(
            id=rest.id,
            name=rest.name,
            city=rest.city,
            cuisine=rest.cuisine,
            rating=rest.rating,
            price_band=rest.price_band,
            open_hours=rest.open_hours,
            is_open=rest.is_open,
            estimated_eta_minutes=eta_minutes,
            description_untrusted=wrap_untrusted_catalog_text(rest.description),
        ),
        dishes=dish_details,
    )
