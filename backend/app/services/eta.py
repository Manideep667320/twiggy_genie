"""Deterministic delivery ETA calculator (zero LLM involvement)."""

import math
from decimal import Decimal

ASSUMED_SPEED_KMH: float = 25.0
DEFAULT_DISTANCE_KM: float = 3.5
MIN_DISTANCE_KM: float = 1.0
EARTH_RADIUS_KM: float = 6371.0


def haversine_km(
    lat1: Decimal | float,
    lng1: Decimal | float,
    lat2: Decimal | float,
    lng2: Decimal | float,
) -> float:
    """Compute great-circle distance in km, floored at MIN_DISTANCE_KM."""
    phi1 = math.radians(float(lat1))
    phi2 = math.radians(float(lat2))
    d_phi = math.radians(float(lat2) - float(lat1))
    d_lambda = math.radians(float(lng2) - float(lng1))

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * (math.sin(d_lambda / 2.0) ** 2)
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return max(EARTH_RADIUS_KM * c, MIN_DISTANCE_KM)


def calculate_travel_minutes(
    restaurant_lat: Decimal | float | None,
    restaurant_lng: Decimal | float | None,
    user_lat: Decimal | float | None,
    user_lng: Decimal | float | None,
) -> int:
    """Calculate travel time in minutes using ceil(DistanceKm / 25.0 * 60)."""
    if (
        restaurant_lat is not None
        and restaurant_lng is not None
        and user_lat is not None
        and user_lng is not None
    ):
        distance_km = haversine_km(restaurant_lat, restaurant_lng, user_lat, user_lng)
    else:
        distance_km = DEFAULT_DISTANCE_KM
    return math.ceil((distance_km / ASSUMED_SPEED_KMH) * 60.0)


def calculate_eta_minutes(
    prep_minutes: int,
    restaurant_lat: Decimal | float | None,
    restaurant_lng: Decimal | float | None,
    user_lat: Decimal | float | None,
    user_lng: Decimal | float | None,
) -> int:
    """Compute total delivery ETA = dish prep time + distance-based travel time."""
    return prep_minutes + calculate_travel_minutes(
        restaurant_lat, restaurant_lng, user_lat, user_lng
    )
