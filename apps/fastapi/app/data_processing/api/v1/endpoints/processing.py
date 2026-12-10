"""Batch data-processing endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse

from app.data_processing.api.dependencies import require_internal_api_key
from app.data_processing.schemas.processing import ProcessingRunResponse
from app.data_processing.services.archive_processing import ProcessingServiceError

router = APIRouter(
    prefix="/api/v1/processing",
    tags=["processing"],
    dependencies=[Depends(require_internal_api_key)],
)


@router.post(
    "/runs",
    response_model=ProcessingRunResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Process one complete raw-data ZIP bundle",
)
def create_processing_run(request: Request, file: UploadFile = File(...)):
    """Run the current full wrangling pipeline against a complete raw bundle."""
    try:
        metadata = request.app.state.processing_service.execute(file.file, file.filename or "source_bundle.zip")
        return metadata
    except ProcessingServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    finally:
        file.file.close()


@router.get("/runs/{run_id}", response_model=ProcessingRunResponse, summary="Get processing run summary")
def get_processing_run(request: Request, run_id: str):
    try:
        return request.app.state.processing_service.get_run(run_id)
    except ProcessingServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc


@router.get("/runs/{run_id}/artifacts", summary="Download all processed CSVs and reports")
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


@router.get("/runs/{run_id}/tables/{table_name}", summary="Download one processed CSV table")
def download_processing_table(request: Request, run_id: str, table_name: str):
    try:
        path = request.app.state.processing_service.get_table_path(run_id, table_name)
    except ProcessingServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    return FileResponse(path, media_type="text/csv; charset=utf-8", filename=f"{table_name}.csv")
