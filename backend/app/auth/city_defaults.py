"""Deterministic city metadata and fallback delivery coordinates."""

from decimal import Decimal
from typing import NamedTuple


class CityDefault(NamedTuple):
    """Default address and city-center coordinates for a supported city."""

    address: str
    latitude: Decimal
    longitude: Decimal


CITY_DEFAULTS: dict[str, CityDefault] = {
    "Bengaluru": CityDefault(
        address="Default Eval Address, Indiranagar, Bengaluru",
        latitude=Decimal("12.971600"),
        longitude=Decimal("77.594600"),
    ),
    "Mumbai": CityDefault(
        address="Default Eval Address, Bandra West, Mumbai",
        latitude=Decimal("19.076000"),
        longitude=Decimal("72.877700"),
    ),
    "Delhi": CityDefault(
        address="Default Eval Address, Connaught Place, Delhi",
        latitude=Decimal("28.613900"),
        longitude=Decimal("77.209000"),
    ),
    "Hyderabad": CityDefault(
        address="Default Eval Address, Madhapur, Hyderabad",
        latitude=Decimal("17.385000"),
        longitude=Decimal("78.486700"),
    ),
    "Chennai": CityDefault(
        address="Default Eval Address, T. Nagar, Chennai",
        latitude=Decimal("13.082700"),
        longitude=Decimal("80.270700"),
    ),
    "Pune": CityDefault(
        address="Default Eval Address, Koregaon Park, Pune",
        latitude=Decimal("18.520400"),
        longitude=Decimal("73.856700"),
    ),
}

SUPPORTED_CITIES: frozenset[str] = frozenset(CITY_DEFAULTS.keys())

_CITY_ALIASES: dict[str, str] = {
    "bengaluru": "Bengaluru",
    "bangalore": "Bengaluru",
    "mumbai": "Mumbai",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "hyderabad": "Hyderabad",
    "chennai": "Chennai",
    "pune": "Pune",
}


def normalize_city(raw_city: str) -> str:
    """Normalize supported city names case-insensitively."""
    cleaned = raw_city.strip()
    return _CITY_ALIASES.get(cleaned.lower(), cleaned)


def get_city_default(city: str) -> CityDefault:
    """Return deterministic default address and coordinates for a supported city."""
    canonical = normalize_city(city)
    return CITY_DEFAULTS[canonical]
