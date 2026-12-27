"""Restaurant and Dish ORM models aligned with twiggy_genie_v1."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class Restaurant(Base):
    """Canonical restaurant entity preserving IDs R001-R120."""

    __tablename__ = "restaurants"
    __table_args__ = (
        CheckConstraint("price_band BETWEEN 1 AND 4", name="ck_restaurants_price_band"),
        Index("ix_restaurants_city_open_cuisine_rating", "city", "is_open", "cuisine", "rating"),
    )

    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    city: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    cuisine: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    has_injection_risk: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    lat: Mapped[Decimal] = mapped_column(Numeric(9, 6), nullable=False)
    lng: Mapped[Decimal] = mapped_column(Numeric(9, 6), nullable=False)
    rating: Mapped[Decimal] = mapped_column(Numeric(3, 2), nullable=False)
    open_hours: Mapped[str] = mapped_column(String(32), nullable=False)
    is_open: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    price_band: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    raw_payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    dishes: Mapped[list["Dish"]] = relationship(back_populates="restaurant")


class Dish(Base):
    """Canonical dish entity preserving IDs D0001-D3000."""

    __tablename__ = "dishes"
    __table_args__ = (
        CheckConstraint("price > 0", name="ck_dishes_price_positive"),
        CheckConstraint("spice_level BETWEEN 0 AND 5", name="ck_dishes_spice_level"),
        CheckConstraint("prep_minutes > 0", name="ck_dishes_prep_minutes_positive"),
        Index("ix_dishes_rest_diet_jain_price", "restaurant_id", "veg_type", "jain_friendly", "price"),
    )

    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    restaurant_id: Mapped[str] = mapped_column(
        String(16), ForeignKey("restaurants.id"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    price: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    veg_type: Mapped[str] = mapped_column(String(16), nullable=False)
    jain_friendly: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    allergens: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)
    spice_level: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    prep_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    rating: Mapped[Decimal] = mapped_column(Numeric(3, 2), nullable=False)
    is_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    raw_payload: Mapped[dict] = mapped_column(JSONB, nullable=False)

    restaurant: Mapped[Restaurant] = relationship(back_populates="dishes")
