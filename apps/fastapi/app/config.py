from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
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


@dataclass(frozen=True)
class Settings:
    model_dir: Path
    onnx_model_path: Path
    onnx_config_path: Path
    onnx_fixture_path: Path
    model_manifest_path: Path
    metrics_csv_path: Path
    split_json_path: Path
    backend_api_url: str
    backend_timeout_seconds: float
    service_api_key: str
    forecast_batch_size: int
    gemini_api_key: str
    gemini_model: str
    openrouter_api_key: str
    openrouter_model: str
    ai_fallback_when_no_key: bool
    rag_snapshot_path: Path
    rag_cache_ttl_seconds: int
    log_level: str


def get_settings() -> Settings:
    model_dir = _resolve_model_dir(os.getenv("MODEL_DIR", "artifacts"))
    batch_size = int(os.getenv("FORECAST_BATCH_SIZE", "3500"))
    safe_batch_size = max(100, min(batch_size, 4500))

    return Settings(
        model_dir=model_dir,
        onnx_model_path=model_dir / "nhits.onnx",
        onnx_config_path=model_dir / "onnx_model_config.json",
        onnx_fixture_path=model_dir / "onnx_test_fixture.json",
        model_manifest_path=model_dir / "MODEL_MANIFEST.json",
        metrics_csv_path=model_dir / "metrik_test_bulanan.csv",
        split_json_path=model_dir / "split_evaluasi.json",
        backend_api_url=os.getenv("BACKEND_API_URL", "http://localhost:3000").rstrip("/"),
        backend_timeout_seconds=float(os.getenv("BACKEND_TIMEOUT_SECONDS", "30")),
        service_api_key=os.getenv("SERVICE_API_KEY", "").strip(),
        forecast_batch_size=safe_batch_size,
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
        openrouter_api_key=os.getenv("OPENROUTER_API_KEY", "").strip(),
        openrouter_model=os.getenv(
            "OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free"
        ).strip(),
        ai_fallback_when_no_key=_parse_bool(os.getenv("AI_FALLBACK_WHEN_NO_KEY"), default=True),
        rag_snapshot_path=model_dir / "rag_forecast_snapshot.json",
        rag_cache_ttl_seconds=max(10, int(os.getenv("RAG_CACHE_TTL_SECONDS", "60"))),
        log_level=os.getenv("LOG_LEVEL", "info").strip().lower(),
    )
