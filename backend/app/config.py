"""Application configuration loaded from environment variables."""

from decimal import Decimal
from pathlib import Path

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
_BACKEND_ENV = Path(__file__).resolve().parents[1] / ".env"
_INSECURE_JWT_SECRET = "dev-insecure-secret-change-before-production"


class Settings(BaseSettings):
    """Typed runtime settings for Twiggy Genie backend."""

    model_config = SettingsConfigDict(
        env_file=[str(_ROOT_ENV), str(_BACKEND_ENV)],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/twiggy_genie"
    jwt_secret: str = _INSECURE_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440

    llm_provider: str = "gemini"
    llm_api_key: str = ""
    llm_model: str = "gemini-2.5-flash"

    high_value_order_threshold_inr: Decimal = Decimal("2000.00")
    confirmation_ttl_seconds: int = 300

    order_simulator_enabled: bool = True
    order_step_delay_seconds: int = 20

    mcp_public_url: str = "http://localhost:8000"
    mcp_allowed_hosts: str = "127.0.0.1:*,localhost:*"
    frontend_public_url: str = "http://localhost:5173"
    allowed_origins: str = "http://localhost:5173"
    environment: str = "development"

    oauth_encryption_key: str = ""
    oauth_access_token_ttl_seconds: int = 3600
    oauth_refresh_token_ttl_seconds: int = 2592000
    oauth_auth_code_ttl_seconds: int = 300
    oauth_pending_ttl_seconds: int = 600
    oauth_allow_legacy_jwt: bool | None = None
    enable_eval_token_endpoint: bool | None = None
    oauth_register_rate_limit_per_minute: int = 20

    @property
    def mcp_resource_url(self) -> str:
        """Canonical RFC 8707 / RFC 9728 protected resource identifier for /mcp."""
        return f"{self.mcp_public_url.rstrip('/')}/mcp"

    @property
    def legacy_jwt_allowed_on_mcp(self) -> bool:
        """Allow HS256 JWT bearer tokens on /mcp in dev unless explicitly configured."""
        if self.oauth_allow_legacy_jwt is not None:
            return self.oauth_allow_legacy_jwt
        return self.environment.lower() != "production"

    @property
    def eval_token_endpoint_enabled(self) -> bool:
        """Disable unauthenticated eval token provisioning in prod unless explicitly enabled."""
        if self.enable_eval_token_endpoint is not None:
            return self.enable_eval_token_endpoint
        return self.environment.lower() != "production"

    @model_validator(mode="after")
    def normalize_database_url(self) -> "Settings":
        """Normalize common PostgreSQL URLs for the async SQLAlchemy driver."""
        url = make_url(self.database_url)
        if url.drivername == "postgresql":
            url = url.set(drivername="postgresql+asyncpg")
        if url.drivername == "postgresql+asyncpg":
            query = dict(url.query)
            if "sslmode" in query:
                query.setdefault("ssl", query["sslmode"])
                query.pop("sslmode", None)
            query.pop("channel_binding", None)
            url = url.set(query=query)
        self.database_url = url.render_as_string(hide_password=False)
        return self

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        """Fail fast if production runs with default or missing critical secrets."""
        if self.environment.lower() == "production":
            if (
                not self.jwt_secret
                or self.jwt_secret == _INSECURE_JWT_SECRET
                or len(self.jwt_secret) < 32
            ):
                raise ValueError("JWT_SECRET must be set to a strong >=32 char secret in production")
            if not self.llm_api_key:
                raise ValueError("LLM_API_KEY must be set in production")
        return self


settings = Settings()
