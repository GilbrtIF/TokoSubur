from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import chat_router, forecast_router
from app.config import get_settings
from app.services.forecast_service import ModelNotReadyError, forecast_service
from app.services.llm_service import llm_service

settings = get_settings()
logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("tokosubur.ml_service")


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        forecast_service.load()
        info = forecast_service.get_model_info()
        logger.info(
            "Model %s (%s) berhasil dimuat: %d SKU, sha256_verified=%s",
            info.nama_model,
            info.versi_model,
            info.sku_count,
            info.sha256_verified,
        )
    except ModelNotReadyError as exc:
        logger.warning(
            "Model ONNX belum siap saat startup (%s). Endpoint chat tetap aktif.",
            exc,
        )
    yield


app = FastAPI(
    title="Toko Subur - AI & ML Service",
    description=(
        "Layanan Machine Learning Forecasting (N-HiTS ONNX Runtime) dan AI Business Assistant "
        "untuk sistem rekomendasi stok Toko Pertanian Subur (SuburOnline)."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", tags=["Health"])
def read_root() -> dict[str, Any]:
    """
    Health check utama. Dipanggil juga oleh Backend Express (`mlServiceClient.health()`).
    """
    return {
        "status": "ok",
        "message": "ML Service Tokosubu berjalan dengan baik!",
        "model_loaded": forecast_service.is_loaded,
        "ai_configured": llm_service.is_configured,
    }


@app.get("/health", tags=["Health"])
def detailed_health() -> dict[str, Any]:
    ai_status = llm_service.get_health()
    return {
        "status": "ok",
        "forecast_model": {
            "loaded": forecast_service.is_loaded,
            "model_path": str(settings.onnx_model_path),
            "backend_api_url": settings.backend_api_url,
            "service_key_configured": bool(settings.service_api_key),
        },
        "ai_agent": ai_status.model_dump(),
    }


app.include_router(forecast_router)
app.include_router(chat_router)
