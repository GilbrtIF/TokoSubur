"""Runtime configuration for the Data Processing module inside unified FastAPI."""

from __future__ import annotations

import tempfile
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Environment-driven settings; secrets are never hard-coded."""

    model_config = SettingsConfigDict(
        env_file=(SERVICE_ROOT / ".env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    service_name: str = "tokosubur-fastapi"
    environment: str = "development"
    host: str = "0.0.0.0"
    port: int = 8000
    log_level: str = "INFO"

    data_processing_api_key: str = Field(default="", repr=False)
    data_processing_work_dir: Path = Field(
        default_factory=lambda: Path(tempfile.gettempdir()) / "tokosubur-data-processing"
    )

    upload_max_bytes: int = 50 * 1024 * 1024
    archive_max_uncompressed_bytes: int = 300 * 1024 * 1024
    archive_max_files: int = 500
    run_retention_hours: int = 12

    @property
    def runs_dir(self) -> Path:
        expanded = self.data_processing_work_dir.expanduser()
        base_work_dir = (
            expanded.resolve()
            if expanded.is_absolute()
            else (SERVICE_ROOT / expanded).resolve()
        )
        return base_work_dir / "runs"

    def ensure_work_dir(self) -> None:
        self.runs_dir.mkdir(parents=True, exist_ok=True)


settings = Settings()
