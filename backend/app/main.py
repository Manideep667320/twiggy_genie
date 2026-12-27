"""FastAPI modular monolith entrypoint for Twiggy Genie."""

import logging
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.auth import router as auth_router
from app.api.cart import router as cart_router
from app.api.eval import router as eval_router
from app.api.genie import router as genie_router
from app.api.health import router as health_router
from app.api.oauth import router as oauth_router
from app.api.orders import router as orders_router
from app.api.restaurants import router as restaurants_router
from app.config import settings
from app.logging_config import configure_logging
from app.mcp.oauth_provider import OAUTH_VALID_SCOPES
from app.mcp.server import build_mcp_asgi_app
from app.schemas.errors import AppError, ErrorCode, ErrorResponse
from app.services.simulator import simulator_runner

configure_logging()
logger = logging.getLogger("twiggy_genie.api")


def create_app(*, start_simulator: bool = True) -> FastAPI:
    """Create a configured FastAPI application mounting REST APIs and /mcp."""
    mcp_asgi_app = build_mcp_asgi_app()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if start_simulator:
            await simulator_runner.start()
        try:
            async with mcp_asgi_app.router.lifespan_context(mcp_asgi_app):
                yield
        finally:
            if start_simulator:
                await simulator_runner.stop()

    application = FastAPI(
        title="Twiggy Genie Commerce & MCP Backend",
        version="0.1.0",
        lifespan=lifespan,
    )

    origins = [o.strip() for o in settings.allowed_origins.split(",") if o.strip()]
    application.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Lightweight in-memory sliding-window limiter for anonymous DCR (POST /register).
    register_buckets: dict[str, deque[float]] = defaultdict(deque)

    @application.middleware("http")
    async def request_logging_middleware(request: Request, call_next):
        """Attach a request_id, rate-limit DCR, and emit structured JSON logs without secrets."""
        request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        if request.method == "POST" and request.url.path == "/register":
            client_ip = request.client.host if request.client else "unknown"
            now_mono = time.monotonic()
            cutoff = now_mono - 60.0
            # Bound memory growth by pruning stale empty buckets when table grows.
            if len(register_buckets) > 1024:
                stale_ips = [ip for ip, b in register_buckets.items() if not b or b[-1] < cutoff]
                for ip in stale_ips:
                    del register_buckets[ip]
            bucket = register_buckets[client_ip]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= settings.oauth_register_rate_limit_per_minute:
                return JSONResponse(
                    status_code=429,
                    content={
                        "error": "rate_limit_exceeded",
                        "error_description": "Too many client registrations. Retry shortly.",
                    },
                    headers={"Retry-After": "60", "X-Request-ID": request_id},
                )
            bucket.append(now_mono)

        started = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        response.headers["X-Request-ID"] = request_id
        logger.info(
            "http_request",
            extra={
                "request_id": request_id,
                "user_id": getattr(request.state, "user_id", None),
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
                "error_code": getattr(request.state, "error_code", None),
            },
        )
        return response

    @application.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        request.state.error_code = exc.error_code.value
        body = ErrorResponse(
            error_code=exc.error_code,
            message=exc.message,
            details=exc.details,
        )
        return JSONResponse(status_code=exc.status_code, content=body.model_dump(mode="json"))

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        request.state.error_code = ErrorCode.VALIDATION_ERROR.value
        body = ErrorResponse(
            error_code=ErrorCode.VALIDATION_ERROR,
            message="Request validation failed.",
            details={"errors": jsonable_encoder(exc.errors())},
        )
        return JSONResponse(status_code=422, content=body.model_dump(mode="json"))

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled_server_error", exc_info=exc)
        body = ErrorResponse(
            error_code=ErrorCode.INTERNAL_ERROR,
            message="An unexpected internal server error occurred.",
        )
        return JSONResponse(status_code=500, content=body.model_dump(mode="json"))

    @application.get("/.well-known/oauth-protected-resource", include_in_schema=False)
    async def oauth_protected_resource_root_alias() -> JSONResponse:
        """Root RFC 9728 alias matching /.well-known/oauth-protected-resource/mcp."""
        return JSONResponse(
            content={
                "resource": settings.mcp_resource_url,
                "authorization_servers": [f"{settings.mcp_public_url.rstrip('/')}/"],
                "scopes_supported": OAUTH_VALID_SCOPES,
                "bearer_methods_supported": ["header"],
            },
            headers={"Access-Control-Allow-Origin": "*"},
        )

    application.include_router(health_router)
    application.include_router(auth_router)
    application.include_router(oauth_router)
    application.include_router(eval_router)
    application.include_router(restaurants_router)
    application.include_router(cart_router)
    application.include_router(orders_router)
    application.include_router(genie_router)

    # Mount Streamable HTTP MCP sub-app at root so /mcp, /authorize, /token, /register, /revoke, and /.well-known/* resolve cleanly without 307 redirects.
    application.mount("/", mcp_asgi_app)
    return application


app = create_app()
