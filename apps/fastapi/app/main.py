"""
Unified FastAPI Service — Toko Subur (SuburOnline)
Menggabungkan seluruh layanan Python / AI / Data Science dalam 1 aplikasi & 1 port (8000):
1. Forecasting Stok (N-HiTS ONNX Runtime)  -> /api/forecasts/*
2. AI Business Assistant & RAG Restok      -> /api/ai/*
3. Data Processing, Import Stok & Import Metrik Marketplace -> /api/v1/processing/*, /api/v1/stock-imports/*, /api/v1/marketplace-metrics/*
4. Sales Analytics Engine                  -> /sales/*
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.analytics import analytics_router
from app.analytics import sumber_data as analytics_sumber_data
from app.api import chat_router, forecast_router
from app.config import get_settings as get_ml_settings
from app.data_processing.api.v1.router import api_router as data_processing_router
from app.data_processing.core.logging import configure_logging
from app.data_processing.core.settings import Settings as DataProcessingSettings
from app.data_processing.core.settings import settings as default_dp_settings
from app.data_processing.services.archive_processing import ArchiveProcessingService
from app.data_processing.services.marketplace_metrics import MarketplaceMetricsImportService
from app.data_processing.services.stock_import import StockImportService
from app.services.forecast_service import ModelNotReadyError, forecast_service
from app.services.llm_service import llm_service


def create_app(config: DataProcessingSettings | None = None) -> FastAPI:
    dp_config = config or default_dp_settings
    ml_settings = get_ml_settings()
    configure_logging(dp_config.log_level)
    logger = logging.getLogger("tokosubur.fastapi")

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        dp_config.ensure_work_dir()
        application.state.processing_service.cleanup_expired_runs()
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
                "Model ONNX belum siap saat startup (%s). Modul lain tetap aktif.",
                exc,
            )
        yield

    application = FastAPI(
        title="Toko Subur - Unified AI, ML & Data FastAPI Service",
        description=(
            "Layanan FastAPI terpadu untuk Toko Pertanian Subur (SuburOnline): "
            "Forecasting Stok (N-HiTS ONNX), AI Chatbot & RAG Restok (OpenRouter/Gemini), "
            "Data Processing/Wrangling, dan Sales Analytics."
        ),
        version="1.0.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )

    application.state.settings = dp_config
    application.state.processing_service = ArchiveProcessingService(dp_config)
    application.state.stock_import_service = StockImportService(dp_config)
    application.state.marketplace_metrics_service = MarketplaceMetricsImportService(dp_config)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get("/", tags=["Health & Readiness"], summary="Status utama layanan FastAPI terpadu")
    def read_root() -> dict[str, Any]:
        """Dipanggil juga oleh Backend Express (`mlServiceClient.health()`)."""
        dp_checks = application.state.processing_service.readiness_checks()
        return {
            "status": "ok",
            "service": dp_config.service_name,
            "version": "1.0.0",
            "message": "Unified FastAPI Service Tokosubur berjalan dengan baik!",
            "model_loaded": forecast_service.is_loaded,
            "ai_configured": llm_service.is_configured,
            "data_processing_ready": all(dp_checks.values()),
            "sales_analytics_source": analytics_sumber_data.get_sumber_status(),
        }

    @application.get("/health", tags=["Health & Readiness"], summary="Detail kesehatan seluruh modul")
    def detailed_health() -> dict[str, Any]:
        ai_status = llm_service.get_health()
        dp_checks = application.state.processing_service.readiness_checks()
        return {
            "status": "ok",
            "service": dp_config.service_name,
            "version": "1.0.0",
            "forecast_model": {
                "loaded": forecast_service.is_loaded,
                "model_path": str(ml_settings.onnx_model_path),
                "backend_api_url": ml_settings.backend_api_url,
                "service_key_configured": bool(ml_settings.service_api_key),
            },
            "ai_agent": ai_status.model_dump(),
            "data_processing": {
                "ready": all(dp_checks.values()),
                "checks": dp_checks,
            },
            "sales_analytics": {
                "source": analytics_sumber_data.get_sumber_status(),
            },
        }

    @application.exception_handler(RequestValidationError)
    async def request_validation_error_handler(request: Request, exc: RequestValidationError):
        if request.url.path.startswith("/api/v1/"):
            return JSONResponse(
                status_code=422,
                content={
                    "detail": "Request tidak sesuai dengan kontrak API.",
                    "error": {
                        "code": "REQUEST_VALIDATION_ERROR",
                        "message": "Request tidak sesuai dengan kontrak API.",
                    },
                },
            )
        return JSONResponse(status_code=422, content={"detail": exc.errors()})

    @application.exception_handler(StarletteHTTPException)
    async def http_error_handler(request: Request, exc: StarletteHTTPException):
        if isinstance(exc.detail, dict):
            code = str(exc.detail.get("code", "HTTP_ERROR"))
            msg = str(exc.detail.get("message", "Request gagal."))
        else:
            code = "HTTP_ERROR"
            msg = str(exc.detail)

        return JSONResponse(
            status_code=exc.status_code,
            content={
                "detail": msg,
                "message": msg,
                "error": {
                    "code": code,
                    "message": msg,
                },
            },
            headers=exc.headers,
        )

    application.include_router(forecast_router)
    application.include_router(chat_router)
    application.include_router(data_processing_router)
    application.include_router(analytics_router)

    return application


app = create_app()
