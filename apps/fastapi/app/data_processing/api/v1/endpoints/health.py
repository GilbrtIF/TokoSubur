"""Readiness endpoint for Data Processing module."""

from fastapi import APIRouter, Request, status
from fastapi.responses import JSONResponse

from app.data_processing.schemas.processing import ReadinessResponse

router = APIRouter(tags=["Health & Readiness"])


@router.get("/ready", response_model=ReadinessResponse, summary="Readiness check Data Processing")
def readiness(request: Request):
    checks = request.app.state.processing_service.readiness_checks()
    ready = all(checks.values())
    response = ReadinessResponse(
        status="ready" if ready else "not_ready",
        service=request.app.state.settings.service_name,
        checks=checks,
    )
    if not ready:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=response.model_dump(),
        )
    return response
