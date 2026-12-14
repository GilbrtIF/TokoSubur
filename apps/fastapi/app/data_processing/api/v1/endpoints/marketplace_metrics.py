"""Endpoint preview import metrik marketplace."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status

from app.data_processing.api.dependencies import require_internal_api_key
from app.data_processing.schemas.marketplace_metrics import MetricImportPreviewResponse
from app.data_processing.services.marketplace_metrics import MarketplaceMetricsServiceError

router = APIRouter(
    prefix="/api/v1/marketplace-metrics",
    tags=["marketplace-metrics"],
    dependencies=[Depends(require_internal_api_key)],
)


@router.post(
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

    Kanal diambil dari isian `kanal`. Jika file masih punya kolom Kanal, isinya harus sama
    dengan kanal yang dipilih; baris yang berbeda ditolak dengan kode CHANNEL_MISMATCH.

    Endpoint ini tidak menulis ke database. Baris valid disimpan oleh Express
    ke tabel marketplace_metrics.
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
