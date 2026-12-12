
"""Versioned API router."""

from fastapi import APIRouter

from app.data_processing.api.v1.endpoints import health, marketplace_metrics, processing, stock_import

api_router = APIRouter()

api_router.include_router(health.router)
api_router.include_router(processing.router)
api_router.include_router(stock_import.router)
api_router.include_router(marketplace_metrics.router)
