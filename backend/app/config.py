"""Application configuration. All values can be set with environment variables."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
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
    jwt_secret: str = Field(
        default="dev-only-secret-change-me-to-at-least-32-characters",
        validation_alias=AliasChoices("EVIDENT_JWT_SECRET", "JWT_SECRET", "jwt_secret"),
    )
    jwt_expire_minutes: int = 480
    cors_origins: str = (
        "http://127.0.0.1:5180,http://localhost:5180,http://127.0.0.1:5173,http://localhost:5173,"
        "http://127.0.0.1:4173,http://localhost:4173"
    )
    max_upload_mb: int = 25
    storage_dir: str = "./data/storage"
    backup_dir: str = "./data/backups"
    tesseract_cmd: str = ""
    ocr_languages: str = "eng+hin+mar"
    reminder_interval_seconds: int = 60
    backup_interval_hours: int = 24
    backup_retention_days: int = 14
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
    demo_date: str = "2026-12-15"
    scheduler_enabled: bool = True
    demo_accounts: bool = True
    # ClamAV malware scanning. Production requires this to be enabled (see validate_production_settings).
    malware_scan_enabled: bool = False
    clamav_host: str = "127.0.0.1"
    clamav_port: int = 3310
    clamav_timeout_seconds: int = 20
    erp_allow_private_hosts: bool = False
    ocr_max_pages: int = 100
    ocr_page_timeout_seconds: int = 45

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
