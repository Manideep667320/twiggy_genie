"""Commerce search and menu response schemas."""

from decimal import Decimal

from pydantic import BaseModel

from app.models.enums import VegType


class DishSummary(BaseModel):
    """Dish record returned in restaurant search results."""

    id: str
    name: str
    price: Decimal
    veg_type: VegType
    jain_friendly: bool
    allergens: list[str] | None
    spice_level: int
    prep_minutes: int
    rating: Decimal
    is_available: bool


class DishDetail(DishSummary):
    """Dish record returned in restaurant menus with safety annotation."""

    allergen_metadata_known: bool
    is_compliant: bool
    rejection_reason: str | None = None


class RestaurantDetail(BaseModel):
    """Restaurant metadata returned in menu and detail views."""

    id: str
    name: str
    city: str
    cuisine: str
    rating: Decimal
    price_band: int
    open_hours: str
    is_open: bool
    estimated_eta_minutes: int
    description_untrusted: str | None = None


class RestaurantSummary(RestaurantDetail):
    """Restaurant summary paired with matching compliant dishes."""

    matching_dishes: list[DishSummary]


class RestaurantSearchResponse(BaseModel):
    """Search response wrapper."""

    restaurants: list[RestaurantSummary]
    effective_filters_applied: dict


class MenuResponse(BaseModel):
    """Restaurant menu response."""

    restaurant: RestaurantDetail
    dishes: list[DishDetail]
