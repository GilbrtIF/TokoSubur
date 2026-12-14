"""
Konfigurasi Terpadu Unified FastAPI Service — Toko Subur (SuburOnline).

Menyatukan seluruh pengaturan runtime untuk 4 fitur utama:
1. Forecasting Stok (`app/forecast/`)
2. AI Business Assistant & RAG Restok (`app/ai_chat/`)
3. Sales Analytics (`app/analytics/`)
4. Data Processing, Import Stok & Import Metrik (`app/data_processing/`)
"""

from __future__ import annotations

import logging
import os
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BASE_DIR.parent.parent
load_dotenv(BASE_DIR / ".env")


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _resolve_model_dir(raw_dir: str) -> Path:
    candidate = Path(raw_dir)
    if candidate.is_absolute():
        return candidate
    return (BASE_DIR / candidate).resolve()


def _default_work_dir() -> Path:
    raw = os.getenv("DATA_PROCESSING_WORK_DIR", "").strip()
    if raw:
        return Path(raw)
    return Path(tempfile.gettempdir()) / "tokosubur-data-processing"


def configure_logging(level: str = "INFO") -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )


@dataclass(frozen=True, slots=True)
class DataPaths:
    """Konfigurasi direktori batch lokal untuk CLI wrangling pipeline."""

    repository_root: Path
    data_root: Path

    @property
    def raw(self) -> Path:
        return self.data_root / "raw"

    @property
    def interim(self) -> Path:
        return self.data_root / "interim"

    @property
    def processed(self) -> Path:
        return self.data_root / "processed"

    @classmethod
    def from_environment(cls) -> "DataPaths":
        repository_root = Path(os.getenv("TOKOSUBUR_REPO_ROOT", REPO_ROOT)).resolve()
        data_root = Path(
            os.getenv("DATA_PROCESSING_DATA_DIR", repository_root / "data")
        ).resolve()
        return cls(repository_root=repository_root, data_root=data_root)

    def ensure_output_directories(self) -> None:
        self.interim.mkdir(parents=True, exist_ok=True)
        self.processed.mkdir(parents=True, exist_ok=True)


@dataclass(frozen=True)
class Settings:
    """Pengaturan terpadu layanan FastAPI (berbasis environment variables)."""

    # Server & Common
    service_name: str = field(
        default_factory=lambda: os.getenv("SERVICE_NAME", "tokosubur-fastapi").strip()
    )
    environment: str = field(
        default_factory=lambda: os.getenv("ENVIRONMENT", "development").strip()
    )
    host: str = field(default_factory=lambda: os.getenv("HOST", "0.0.0.0").strip())
    port: int = field(default_factory=lambda: int(os.getenv("PORT", "8000")))
    log_level: str = field(
        default_factory=lambda: os.getenv("LOG_LEVEL", "info").strip().lower()
    )

    # 1. Forecasting (N-HiTS ONNX)
    model_dir: Path = field(
        default_factory=lambda: _resolve_model_dir(os.getenv("MODEL_DIR", "artifacts"))
    )
    onnx_model_path: Path = field(default=None)  # type: ignore[assignment]
    onnx_config_path: Path = field(default=None)  # type: ignore[assignment]
    onnx_fixture_path: Path = field(default=None)  # type: ignore[assignment]
    model_manifest_path: Path = field(default=None)  # type: ignore[assignment]
    metrics_csv_path: Path = field(default=None)  # type: ignore[assignment]
    split_json_path: Path = field(default=None)  # type: ignore[assignment]
    backend_api_url: str = field(
        default_factory=lambda: os.getenv(
            "BACKEND_API_URL", "http://localhost:3000"
        ).rstrip("/")
    )
    backend_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("BACKEND_TIMEOUT_SECONDS", "30"))
    )
    service_api_key: str = field(
        default_factory=lambda: os.getenv("SERVICE_API_KEY", "").strip(),
        repr=False,
    )
    forecast_batch_size: int = field(
        default_factory=lambda: max(
            100, min(int(os.getenv("FORECAST_BATCH_SIZE", "3500")), 4500)
        )
    )

    # 2. AI Chat & RAG Restok
    gemini_api_key: str = field(
        default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip(),
        repr=False,
    )
    gemini_model: str = field(
        default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    )
    openrouter_api_key: str = field(
        default_factory=lambda: os.getenv("OPENROUTER_API_KEY", "").strip(),
        repr=False,
    )
    openrouter_model: str = field(
        default_factory=lambda: os.getenv(
            "OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free"
        ).strip()
    )
    ai_fallback_when_no_key: bool = field(
        default_factory=lambda: _parse_bool(
            os.getenv("AI_FALLBACK_WHEN_NO_KEY"), default=True
        )
    )
    rag_snapshot_path: Path = field(default=None)  # type: ignore[assignment]
    rag_cache_ttl_seconds: int = field(
        default_factory=lambda: max(10, int(os.getenv("RAG_CACHE_TTL_SECONDS", "60")))
    )

    # 3. Data Processing, Stock Import & Marketplace Metrics
    data_processing_api_key: str = field(
        default_factory=lambda: os.getenv("DATA_PROCESSING_API_KEY", "").strip(),
        repr=False,
    )
    data_processing_work_dir: Path = field(default_factory=_default_work_dir)
    upload_max_bytes: int = field(
        default_factory=lambda: int(
            os.getenv("UPLOAD_MAX_BYTES", str(50 * 1024 * 1024))
        )
    )
    archive_max_uncompressed_bytes: int = field(
        default_factory=lambda: int(
            os.getenv("ARCHIVE_MAX_UNCOMPRESSED_BYTES", str(300 * 1024 * 1024))
        )
    )
    archive_max_files: int = field(
        default_factory=lambda: int(os.getenv("ARCHIVE_MAX_FILES", "500"))
    )
    run_retention_hours: int = field(
        default_factory=lambda: int(os.getenv("RUN_RETENTION_HOURS", "12"))
    )

    # 4. Sales Analytics
    database_url: str = field(
        default_factory=lambda: os.getenv("DATABASE_URL", "").strip(),
        repr=False,
    )
    data_dir: str = field(default_factory=lambda: os.getenv("DATA_DIR", "").strip())
    analytics_require_key: bool = field(
        default_factory=lambda: _parse_bool(
            os.getenv("ANALYTICS_REQUIRE_KEY"), default=False
        )
    )

    def __post_init__(self) -> None:
        resolved_model_dir = (
            self.model_dir
            if isinstance(self.model_dir, Path)
            else _resolve_model_dir(str(self.model_dir))
        )
        object.__setattr__(self, "model_dir", resolved_model_dir)

        defaults = {
            "onnx_model_path": resolved_model_dir / "nhits.onnx",
            "onnx_config_path": resolved_model_dir / "onnx_model_config.json",
            "onnx_fixture_path": resolved_model_dir / "onnx_test_fixture.json",
            "model_manifest_path": resolved_model_dir / "MODEL_MANIFEST.json",
            "metrics_csv_path": resolved_model_dir / "metrik_test_bulanan.csv",
            "split_json_path": resolved_model_dir / "split_evaluasi.json",
            "rag_snapshot_path": resolved_model_dir / "rag_forecast_snapshot.json",
        }
        for attr_name, default_path in defaults.items():
            if getattr(self, attr_name) is None:
                object.__setattr__(self, attr_name, default_path)

        if not isinstance(self.data_processing_work_dir, Path):
            object.__setattr__(
                self, "data_processing_work_dir", Path(self.data_processing_work_dir)
            )

    @property
    def runs_dir(self) -> Path:
        expanded = self.data_processing_work_dir.expanduser()
        base_work_dir = (
            expanded.resolve()
            if expanded.is_absolute()
            else (BASE_DIR / expanded).resolve()
        )
        return base_work_dir / "runs"

    def ensure_work_dir(self) -> None:
        self.runs_dir.mkdir(parents=True, exist_ok=True)


def get_settings() -> Settings:
    return Settings()


settings = get_settings()
