"""Shared pytest fixtures for Twiggy Genie backend tests."""

from collections.abc import AsyncGenerator

import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.db import engine
from app.main import app


@pytest_asyncio.fixture(autouse=True)
async def dispose_engine_per_test() -> AsyncGenerator[None, None]:
    """Dispose pooled asyncpg connections after each test to match function-scoped event loops."""
    yield
    await engine.dispose()


@pytest_asyncio.fixture
async def api_client() -> AsyncGenerator[AsyncClient, None]:
    """Async HTTP client bound directly to the FastAPI app."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
