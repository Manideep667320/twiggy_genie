"""Authentication, profile, and evaluation token Pydantic schemas."""

import uuid
from decimal import Decimal

from pydantic import BaseModel, Field, field_validator

from app.auth.city_defaults import SUPPORTED_CITIES, normalize_city
from app.models.enums import DietType


def _normalize_allergens(value: list[str]) -> list[str]:
    normalized: list[str] = []
    aliases = {
        "peanuts": "peanut",
        "tree nut": "tree_nut",
        "tree nuts": "tree_nut",
        "milk": "dairy",
        "wheat": "gluten",
        "soya": "soy",
        "eggs": "egg",
    }
    for item in value:
        cleaned = item.strip().lower().replace("-", "_").replace(" ", "_")
        canonical = aliases.get(cleaned.replace("_", " "), aliases.get(cleaned, cleaned))
        if canonical and canonical not in normalized:
            normalized.append(canonical)
    return normalized


def _validate_city(value: str) -> str:
    city = normalize_city(value)
    if city not in SUPPORTED_CITIES:
        supported = ", ".join(sorted(SUPPORTED_CITIES))
        raise ValueError(f"Unsupported city '{value}'. Must be one of: {supported}")
    return city


class EvalTokenRequest(BaseModel):
    """Contract for POST /api/eval/token."""

    diet: DietType
    allergens: list[str] = Field(default_factory=list)
    city: str
    budget: Decimal | None = Field(default=None, gt=Decimal(0))

    @field_validator("city")
    @classmethod
    def check_city(cls, value: str) -> str:
        return _validate_city(value)

    @field_validator("allergens")
    @classmethod
    def check_allergens(cls, value: list[str]) -> list[str]:
        return _normalize_allergens(value)


class EvalTokenResponse(BaseModel):
    """Response for POST /api/eval/token."""

    token: str


class RegisterRequest(BaseModel):
    """User signup request."""

    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    city: str
    address: str = Field(min_length=5, max_length=500)
    diet: DietType = DietType.VEG
    allergens: list[str] = Field(default_factory=list)
    default_budget: Decimal | None = Field(default=None, gt=Decimal(0))

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned or "." not in cleaned.split("@")[-1]:
            raise ValueError("Invalid email address")
        return cleaned

    @field_validator("city")
    @classmethod
    def check_city(cls, value: str) -> str:
        return _validate_city(value)

    @field_validator("allergens")
    @classmethod
    def check_allergens(cls, value: list[str]) -> list[str]:
        return _normalize_allergens(value)


class LoginRequest(BaseModel):
    """User login request."""

    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class ProfileUpdateRequest(BaseModel):
    """Partial user profile update."""

    city: str | None = None
    address: str | None = Field(default=None, min_length=5, max_length=500)
    diet: DietType | None = None
    allergens: list[str] | None = None
    default_budget: Decimal | None = Field(default=None, gt=Decimal(0))

    @field_validator("city")
    @classmethod
    def check_city(cls, value: str | None) -> str | None:
        return _validate_city(value) if value is not None else None

    @field_validator("allergens")
    @classmethod
    def check_allergens(cls, value: list[str] | None) -> list[str] | None:
        return _normalize_allergens(value) if value is not None else None


class UserProfileResponse(BaseModel):
    """Public representation of an authenticated user."""

    id: uuid.UUID
    email: str
    is_eval_user: bool
    city: str
    address: str
    diet: DietType
    allergens: list[str]
    default_budget: Decimal | None


class AuthTokenResponse(BaseModel):
    """Response for register and login."""

    token: str
    user: UserProfileResponse
