"""Application configuration. All values can be set with environment variables."""
from __future__ import annotations

from functools import lru_cache
from typing import Literal
from pathlib import Path
import re

from pydantic import AliasChoices, Field, field_validator
from sqlalchemy.engine import make_url
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(BASE_DIR / ".env"), env_prefix="EVIDENT_", extra="ignore")

    app_name: str = "Evident API"
    environment: str = "development"
    database_url: str = Field(
        default="sqlite:///./data/evident.db",
        validation_alias=AliasChoices("EVIDENT_DATABASE_URL", "DATABASE_URL", "database_url"),
    )
    postgres_schema: str = ""
    jwt_secret: str = Field(
        default="dev-only-secret-change-me-to-at-least-32-characters",
        validation_alias=AliasChoices("EVIDENT_JWT_SECRET", "JWT_SECRET", "jwt_secret"),
    )
    jwt_expire_minutes: int = 480
    bootstrap_key: str = ""
    cors_origins: str = (
        "http://127.0.0.1:5180,http://localhost:5180,http://127.0.0.1:5173,http://localhost:5173,"
        "http://127.0.0.1:4173,http://localhost:4173"
    )
    max_upload_mb: int = 25
    storage_dir: str = "./data/storage"
    supabase_url: str = ""
    supabase_storage_key: str = ""
    hosted_smoke_test: bool = False
    supabase_storage_bucket: str = "evident-private"
    backup_dir: str = "./data/backups"
    tesseract_cmd: str = ""
    ocr_languages: str = "eng+hin+mar"
    reminder_interval_seconds: int = 60
    backup_interval_hours: int = 24
    backup_retention_days: int = 14
    backup_auto_enabled: bool = True
    email_enabled: bool = False
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_starttls: bool = True
    smtp_ssl: bool = False
    smtp_timeout_seconds: int = 15
    model_dir: str = "./data/models"
    pg_dump_path: str = ""
    psql_path: str = ""
    demo_date: str = ""
    scheduler_enabled: bool = True
    recover_jobs_on_start: bool = False
    demo_accounts: bool = False
    # Local Compose uses clamd. The hosted image includes a bounded YARA scanner.
    malware_scan_enabled: bool = False
    malware_engine: Literal["clamav", "yara"] = "clamav"
    clamav_host: str = "127.0.0.1"
    clamav_port: int = 3310
    clamav_timeout_seconds: int = 20
    scan_api_url: str = ""
    scan_api_token: str = ""
    erp_allow_private_hosts: bool = False
    ocr_max_pages: int = 100
    ocr_page_timeout_seconds: int = 45

    @field_validator("database_url")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        if value.startswith("postgres://"):
            value = value.replace("postgres://", "postgresql://", 1)
        url = make_url(value)
        if url.drivername == "postgresql":
            url = url.set(drivername="postgresql+psycopg")
        host = url.host or ""
        if host.endswith((".supabase.co", ".pooler.supabase.com")):
            if url.port == 6543:
                raise ValueError("Use the Supabase direct or Session pooler connection on port 5432.")
            if url.query.get("sslmode") not in ("require", "verify-ca", "verify-full"):
                url = url.update_query_dict({"sslmode": "require"})
        return url.render_as_string(hide_password=False)

    @field_validator("postgres_schema")
    @classmethod
    def validate_app_schema(cls, value: str) -> str:
        if value and not re.fullmatch(r"evident(?:_[a-z0-9_]+)?", value, flags=re.ASCII):
            raise ValueError("Use an app-owned schema named evident or evident_<suffix>.")
        if len(value) > 63:
            raise ValueError("PostgreSQL schema names must be at most 63 characters.")
        return value

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    def resolve(self, value: str) -> Path:
        p = Path(value)
        return p if p.is_absolute() else (BASE_DIR / p).resolve()

    @property
    def storage_path(self) -> Path:
        return self.resolve(self.storage_dir)

    @property
    def backup_path(self) -> Path:
        return self.resolve(self.backup_dir)

    @property
    def model_path(self) -> Path:
        return self.resolve(self.model_dir)

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
