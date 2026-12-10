
"""Operational stock import endpoints."""

from __future__ import annotations

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Request,
    UploadFile,
    status,
)

from app.data_processing.api.dependencies import require_internal_api_key
from app.data_processing.schemas.stock_import import StockImportPreviewResponse
from app.data_processing.services.stock_import import StockImportServiceError


router = APIRouter(
    prefix="/api/v1/stock-imports",
    tags=["stock-imports"],
    dependencies=[Depends(require_internal_api_key)],
)


@router.post(
    "/preview",
    response_model=StockImportPreviewResponse,
    status_code=status.HTTP_200_OK,
    summary="Normalize one operational stock import file",
)
def preview_stock_import(
    request: Request,
    file: UploadFile = File(...),
):
    """
    Parse and normalize one stock import file.

    This endpoint does not access the operational database.
    Business validation and stock commits remain the responsibility of Express.
    """
    try:
        return request.app.state.stock_import_service.execute(
            upload_stream=file.file,
            source_filename=file.filename,
        )

    except StockImportServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "code": exc.code,
                "message": exc.message,
            },
        ) from exc

    finally:
        file.file.close()
