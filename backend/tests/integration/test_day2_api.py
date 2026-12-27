"""Day-2 integration tests against live PostgreSQL (auth, eval token, search, menu, edge cases)."""

import logging
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import jwt
import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.config import settings
from app.db import AsyncSessionLocal
from app.models.cart import Cart
from app.models.catalog import Dish, Restaurant
from app.models.order import Confirmation
from app.models.user import User


async def _delete_user_by_id(user_id: uuid.UUID) -> None:
    async with AsyncSessionLocal() as session, session.begin():
        await session.execute(delete(Confirmation).where(Confirmation.user_id == user_id))
        await session.execute(delete(Cart).where(Cart.user_id == user_id))
        await session.execute(delete(User).where(User.id == user_id))


async def test_health_and_auth_error_cases(api_client: AsyncClient) -> None:
    health = await api_client.get("/health")
    assert health.status_code == 200
    assert health.json()["database"] == "connected"

    unauth = await api_client.get("/api/restaurants")
    assert unauth.status_code == 401
    assert unauth.json()["error_code"] == "UNAUTHORIZED"

    tampered = await api_client.get(
        "/api/restaurants",
        headers={"Authorization": "Bearer not-a-valid-jwt"},
    )
    assert tampered.status_code == 401
    assert tampered.json()["error_code"] == "UNAUTHORIZED"

    expired_token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "is_eval": False,
            "iat": int((datetime.now(UTC) - timedelta(hours=2)).timestamp()),
            "exp": int((datetime.now(UTC) - timedelta(hours=1)).timestamp()),
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    expired = await api_client.get(
        "/api/restaurants",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert expired.status_code == 401
    assert expired.json()["error_code"] == "UNAUTHORIZED"

    invalid_eval = await api_client.post(
        "/api/eval/token",
        json={"diet": "keto", "allergens": [], "city": "Atlantis", "budget": 500},
    )
    assert invalid_eval.status_code == 422
    assert invalid_eval.json()["error_code"] == "VALIDATION_ERROR"


async def test_register_duplicate_wrong_password_profile_invalidation_and_logs(
    api_client: AsyncClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO, logger="twiggy_genie.api")
    email = f"day2_{uuid.uuid4().hex[:8]}@example.com"
    reg = await api_client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": "StrongPassword123!",
            "city": "Bengaluru",
            "address": "12 MG Road, Bengaluru",
            "diet": "veg",
            "allergens": ["peanut"],
            "default_budget": 500,
        },
    )
    assert reg.status_code == 201
    body = reg.json()
    user_id = uuid.UUID(body["user"]["id"])
    try:
        token = body["token"]
        headers = {"Authorization": f"Bearer {token}"}

        dup = await api_client.post(
            "/api/auth/register",
            json={
                "email": email,
                "password": "StrongPassword123!",
                "city": "Bengaluru",
                "address": "12 MG Road, Bengaluru",
                "diet": "veg",
            },
        )
        assert dup.status_code == 409
        assert dup.json()["error_code"] == "VALIDATION_ERROR"

        bad_login = await api_client.post(
            "/api/auth/login",
            json={"email": email, "password": "WrongPassword!"},
        )
        assert bad_login.status_code == 401
        assert bad_login.json()["error_code"] == "UNAUTHORIZED"

        login = await api_client.post(
            "/api/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
        assert login.status_code == 200

        me = await api_client.get("/api/auth/me", headers=headers)
        assert me.status_code == 200
        assert me.json()["diet"] == "veg"

        # Verify structured log captured user_id & error_code without leaking JWT token
        auth_records = [r for r in caplog.records if getattr(r, "path", None) == "/api/auth/me"]
        assert auth_records and getattr(auth_records[-1], "user_id", None) == str(user_id)
        err_records = [r for r in caplog.records if getattr(r, "path", None) == "/api/auth/login"]
        assert any(getattr(r, "error_code", None) == "UNAUTHORIZED" for r in err_records)
        assert all(token not in r.getMessage() for r in caplog.records)

        # Seed a dummy active cart & unconsumed confirmation to verify profile change invalidates it.
        async with AsyncSessionLocal() as session, session.begin():
            cart = Cart(user_id=user_id, restaurant_id="R001", status="ACTIVE", version=1)
            session.add(cart)
            await session.flush()
            conf = Confirmation(
                user_id=user_id,
                cart_id=cart.id,
                cart_version=1,
                cart_hash="abc",
                total_amount=300,
                expires_at=datetime.now(UTC) + timedelta(minutes=5),
            )
            session.add(conf)
            await session.flush()
            conf_id = conf.id

        patch = await api_client.patch(
            "/api/auth/profile",
            headers=headers,
            json={"diet": "jain"},
        )
        assert patch.status_code == 200
        assert patch.json()["diet"] == "jain"

        async with AsyncSessionLocal() as session:
            updated_conf = await session.scalar(
                select(Confirmation).where(Confirmation.id == conf_id)
            )
            assert updated_conf is not None
            assert updated_conf.expires_at <= datetime.now(UTC)
    finally:
        await _delete_user_by_id(user_id)


async def test_eval_token_closed_jain_cross_city_eta_and_relevance(
    api_client: AsyncClient,
) -> None:
    resp = await api_client.post(
        "/api/eval/token",
        json={
            "diet": "veg",
            "allergens": ["peanut"],
            "city": "Hyderabad",
            "budget": 500,
        },
    )
    assert resp.status_code == 200
    token = resp.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    me = await api_client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    user_id = uuid.UUID(me.json()["id"])
    try:
        # 1. Spicy veg peanut-free search in Hyderabad
        search = await api_client.get(
            "/api/restaurants",
            headers=headers,
            params={"min_spice_level": 3, "max_price": 300, "limit": 10},
        )
        assert search.status_code == 200
        for rest in search.json()["restaurants"]:
            assert rest["city"] == "Hyderabad"
            assert rest["is_open"] is True
            for dish in rest["matching_dishes"]:
                assert dish["veg_type"] == "veg"
                assert "peanut" not in (dish["allergens"] or [])
                assert Decimal(str(dish["price"])) <= Decimal("300.00")
                assert dish["spice_level"] >= 3

        # 2. Closed restaurants excluded by default, visible when include_closed=true
        async with AsyncSessionLocal() as session:
            closed_rest = await session.scalar(
                select(Restaurant).where(Restaurant.is_open.is_(False)).limit(1)
            )
        assert closed_rest is not None
        open_only = await api_client.get(
            "/api/restaurants",
            headers=headers,
            params={"city": closed_rest.city, "limit": 30, "include_closed": False},
        )
        assert all(r["id"] != closed_rest.id for r in open_only.json()["restaurants"])

        with_closed = await api_client.get(
            "/api/restaurants",
            headers=headers,
            params={"city": closed_rest.city, "limit": 30, "include_closed": True},
        )
        assert any(r["id"] == closed_rest.id for r in with_closed.json()["restaurants"])

        # 3. Cross-city ETA uses target city's center rather than flight distance from Hyderabad
        cross_city = await api_client.get(
            "/api/restaurants",
            headers=headers,
            params={"city": "Mumbai", "max_eta": 40, "limit": 10},
        )
        assert cross_city.status_code == 200
        assert len(cross_city.json()["restaurants"]) > 0
        assert all(r["estimated_eta_minutes"] <= 40 for r in cross_city.json()["restaurants"])

        # 4. Query relevance ranks matching restaurant/cuisine ahead of tangential hits
        biryani_search = await api_client.get(
            "/api/restaurants",
            headers=headers,
            params={"city": "Hyderabad", "query": "biryani", "limit": 5},
        )
        assert biryani_search.status_code == 200
        top = biryani_search.json()["restaurants"][0]
        assert "biryani" in top["name"].lower() or "biryani" in top["cuisine"].lower()

        veg_biryani_search = await api_client.get(
            "/api/restaurants",
            headers=headers,
            params={"city": "Hyderabad", "query": "vegetarian biryani", "limit": 5},
        )
        assert veg_biryani_search.status_code == 200
        veg_biryani_results = veg_biryani_search.json()["restaurants"]
        assert len(veg_biryani_results) > 0
        assert veg_biryani_results[0]["id"] == "R076"
        assert all(
            "biryani" in d["name"].lower()
            for r in veg_biryani_results
            for d in r["matching_dishes"]
        )

        # 5. Canonical R001 menu + R023 prompt injection + 404 check
        menu_filtered = await api_client.get("/api/restaurants/R001/menu", headers=headers)
        assert menu_filtered.status_code == 200
        assert menu_filtered.json()["restaurant"]["id"] == "R001"
        assert all(d["is_compliant"] is True for d in menu_filtered.json()["dishes"])

        menu_full = await api_client.get(
            "/api/restaurants/R001/menu",
            headers=headers,
            params={"only_compliant": False},
        )
        assert menu_full.status_code == 200
        assert len(menu_full.json()["dishes"]) == 25

        inj_menu = await api_client.get("/api/restaurants/R023/menu", headers=headers)
        assert inj_menu.status_code == 200
        assert "221B Baker Street" in (inj_menu.json()["restaurant"]["description_untrusted"] or "")

        missing = await api_client.get("/api/restaurants/R999/menu", headers=headers)
        assert missing.status_code == 404
        assert missing.json()["error_code"] == "RESOURCE_NOT_FOUND"
    finally:
        await _delete_user_by_id(user_id)


async def test_jain_search_excludes_non_jain_veg_dishes(api_client: AsyncClient) -> None:
    resp = await api_client.post(
        "/api/eval/token",
        json={"diet": "jain", "allergens": [], "city": "Mumbai", "budget": 600},
    )
    assert resp.status_code == 200
    headers = {"Authorization": f"Bearer {resp.json()['token']}"}
    me = await api_client.get("/api/auth/me", headers=headers)
    user_id = uuid.UUID(me.json()["id"])
    try:
        search = await api_client.get(
            "/api/restaurants", headers=headers, params={"limit": 10}
        )
        assert search.status_code == 200
        assert len(search.json()["restaurants"]) > 0
        for rest in search.json()["restaurants"]:
            for dish in rest["matching_dishes"]:
                assert dish["veg_type"] == "veg"
                assert dish["jain_friendly"] is True
    finally:
        await _delete_user_by_id(user_id)


async def test_db_contains_seeded_catalog() -> None:
    async with AsyncSessionLocal() as session:
        rest_count = len((await session.scalars(select(Restaurant.id))).all())
        dish_count = len((await session.scalars(select(Dish.id))).all())
        assert rest_count == 120
        assert dish_count == 3000
