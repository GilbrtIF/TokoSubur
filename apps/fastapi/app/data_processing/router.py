"""Router terpadu untuk fitur Data Processing, Import Stok, & Import Metrik Marketplace."""

from __future__ import annotations

import secrets

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Request,
    Security,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import APIKeyHeader

from app.data_processing.schemas import (
    MetricImportPreviewResponse,
    ProcessingRunResponse,
    ReadinessResponse,
    StockImportPreviewResponse,
)
from app.data_processing.services.archive_processing import ProcessingServiceError
from app.data_processing.services.marketplace_metrics import MarketplaceMetricsServiceError
from app.data_processing.services.stock_import import StockImportServiceError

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


health_router = APIRouter(tags=["Health & Readiness"])
processing_router = APIRouter(
    prefix="/api/v1/processing",
    tags=["processing"],
    dependencies=[Depends(require_internal_api_key)],
)
stock_import_router = APIRouter(
    prefix="/api/v1/stock-imports",
    tags=["stock-imports"],
    dependencies=[Depends(require_internal_api_key)],
)
marketplace_metrics_router = APIRouter(
    prefix="/api/v1/marketplace-metrics",
    tags=["marketplace-metrics"],
    dependencies=[Depends(require_internal_api_key)],
)


@health_router.get(
    "/ready",
    response_model=ReadinessResponse,
    summary="Readiness check Data Processing",
)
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


@processing_router.post(
    "/runs",
    response_model=ProcessingRunResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Process one complete raw-data ZIP bundle",
)
def create_processing_run(request: Request, file: UploadFile = File(...)):
    """Run the current full wrangling pipeline against a complete raw bundle."""
    try:
        return request.app.state.processing_service.execute(
            file.file, file.filename or "source_bundle.zip"
        )
    except ProcessingServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    finally:
        file.file.close()


@processing_router.get(
    "/runs/{run_id}",
    response_model=ProcessingRunResponse,
    summary="Get processing run summary",
)
def get_processing_run(request: Request, run_id: str):
    try:
        return request.app.state.processing_service.get_run(run_id)
    except ProcessingServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc


@processing_router.get(
    "/runs/{run_id}/artifacts",
    summary="Download all processed CSVs and reports",
)
def download_processing_artifacts(request: Request, run_id: str):
    try:
        path = request.app.state.processing_service.get_artifact_path(run_id)
    except ProcessingServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    return FileResponse(
        path,
        media_type="application/zip",
        filename=f"tokosubur-processing-{run_id}.zip",
    )


@processing_router.get(
    "/runs/{run_id}/tables/{table_name}",
    summary="Download one processed CSV table",
)
def download_processing_table(request: Request, run_id: str, table_name: str):
    try:
        path = request.app.state.processing_service.get_table_path(run_id, table_name)
    except ProcessingServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    return FileResponse(
        path, media_type="text/csv; charset=utf-8", filename=f"{table_name}.csv"
    )


@stock_import_router.post(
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


@marketplace_metrics_router.post(
    "/preview",
    response_model=MetricImportPreviewResponse,
    status_code=status.HTTP_200_OK,
    summary="Baca dan rapikan satu file metrik marketplace bulanan",
)
def preview_marketplace_metrics(
    request: Request,
    file: UploadFile = File(...),
    kanal: str | None = Form(
        None,
        description="Kanal yang dipilih di dropdown import: Shopee, Tokopedia, atau TikTok Shop. "
        "Jika diisi, kolom Kanal di file tidak wajib.",
    ),
):
    """
    Membaca file template metrik marketplace (XLSX, XLS, atau CSV), merapikan nilainya,
    dan memetakan teks produk ke SKU. Setiap baris diberi status valid, invalid, atau duplicate.
    """
    try:
        return request.app.state.marketplace_metrics_service.execute(
            upload_stream=file.file,
            source_filename=file.filename,
            channel=kanal,
        )
    except MarketplaceMetricsServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    finally:
        file.file.close()


router = APIRouter()
router.include_router(health_router)
router.include_router(processing_router)
router.include_router(stock_import_router)
router.include_router(marketplace_metrics_router)
