"""Shared API dependencies for internal Data Processing endpoints."""

from __future__ import annotations

import secrets

from fastapi import Header, HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader

internal_api_key_header = APIKeyHeader(
    name="X-Internal-API-Key",
    scheme_name="InternalServiceKey",
    description="Service-to-service key configured in DATA_PROCESSING_API_KEY.",
    auto_error=False,
)


def require_internal_api_key(
    request: Request,
    x_internal_api_key: str | None = Security(internal_api_key_header),
    x_service_key: str | None = Header(default=None, include_in_schema=False),
) -> None:
    configured_key = request.app.state.settings.data_processing_api_key
    if not configured_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "SERVICE_AUTH_NOT_CONFIGURED",
                "message": "API key internal belum dikonfigurasi.",
            },
        )
    provided_key = x_internal_api_key or x_service_key
    if not provided_key or not secrets.compare_digest(provided_key, configured_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "INVALID_INTERNAL_API_KEY",
                "message": "API key internal tidak valid.",
            },
            headers={"WWW-Authenticate": "ApiKey"},
        )
