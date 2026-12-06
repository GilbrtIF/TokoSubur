from __future__ import annotations

from datetime import datetime, timedelta
from fastapi import APIRouter, File, Header, HTTPException, Query, UploadFile

from app.models.forecast_schema import (
    ModelInfoResponse,
    PredictJsonRequest,
    PredictResponse,
    SyncForecastRequest,
    SyncForecastResponse,
    VerifyModelResponse,
)
from app.services.backend_client import BackendIntegrationError, backend_client
from app.services.forecast_service import (
    WIB_TZ,
    ForecastInputError,
    ModelNotReadyError,
    compute_rolling_months_needed,
    forecast_service,
    resolve_auto_cutoff,
)

router = APIRouter(prefix="/api/forecasts", tags=["Forecasting (N-HiTS ONNX)"])


@router.get(
    "/model-info",
    response_model=ModelInfoResponse,
    summary="Informasi & status model N-HiTS ONNX",
)
def get_model_info() -> ModelInfoResponse:
    try:
        return forecast_service.get_model_info()
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post(
    "/verify",
    response_model=VerifyModelResponse,
    summary="Verifikasi akurasi numerik nhits.onnx terhadap fixture PyTorch",
)
def verify_onnx_model() -> VerifyModelResponse:
    try:
        result = forecast_service.verify_against_fixture()
        if not result.passed:
            raise HTTPException(status_code=500, detail=result.message)
        return result
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post(
    "/predict",
    response_model=PredictResponse,
    summary="Inferensi langsung N-HiTS berbasis payload JSON",
)
def predict_from_json(payload: PredictJsonRequest) -> PredictResponse:
    try:
        daily_map, _, max_dt, _, unknown_skus = forecast_service.parse_records_to_daily_map(
            payload.records
        )
        cutoff_dt = resolve_auto_cutoff(payload.cutoff, max_dt)
        filter_set = set(payload.skus) if payload.skus else None

        response, _ = forecast_service.run_forecast(
            daily_map,
            cutoff_dt=cutoff_dt,
            rolling_months=payload.rolling_months,
            safety_buffer_pct=payload.safety_buffer_pct,
            current_stock_map=payload.current_stock,
            filter_skus=filter_set,
            include_daily_series=payload.include_daily_series,
            ignored_unknown_skus=unknown_skus,
        )
        return response
    except ForecastInputError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post(
    "/predict-csv",
    response_model=PredictResponse,
    summary="Inferensi langsung N-HiTS dari upload file CSV",
)
async def predict_from_csv(
    file: UploadFile = File(
        ...,
        description="Berkas CSV (format training-dataset Backend, transaction_items, atau panel unique_id,ds,y)",
    ),
    cutoff: str | None = Query(
        default=None,
        description="Tanggal cutoff akhir bulan YYYY-MM-DD (kosong = otomatis akhir bulan penuh terakhir)",
    ),
    rolling_months: int = Query(
        default=1,
        ge=1,
        le=6,
        description="Jumlah bulan ke depan yang diprediksi",
    ),
    sku: str | None = Query(
        default=None,
        description="Opsional filter 1 SKU tertentu (contoh: ABACEL)",
    ),
    safety_buffer_pct: float | None = Query(
        default=None,
        ge=0.0,
        le=1.0,
        description="Persentase safety stock buffer (default 0.15)",
    ),
    include_daily_series: bool = Query(
        default=True,
        description="Sertakan deret waktu harian pada respons",
    ),
) -> PredictResponse:
    try:
        raw_bytes = await file.read()
        try:
            csv_text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            csv_text = raw_bytes.decode("latin-1")

        daily_map, _, max_dt, _, _, unknown_skus = forecast_service.parse_csv_to_daily_map(
            csv_text
        )
        cutoff_dt = resolve_auto_cutoff(cutoff, max_dt)
        filter_set = {sku} if sku else None

        response, _ = forecast_service.run_forecast(
            daily_map,
            cutoff_dt=cutoff_dt,
            rolling_months=rolling_months,
            safety_buffer_pct=safety_buffer_pct,
            filter_skus=filter_set,
            include_daily_series=include_daily_series,
            ignored_unknown_skus=unknown_skus,
        )
        return response
    except ForecastInputError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post(
    "/sync",
    response_model=SyncForecastResponse,
    summary="Pipeline Utama: Ambil training-dataset dari Backend -> Prediksi N-HiTS -> Simpan & Aktifkan",
)
async def sync_forecasts_to_backend(
    payload: SyncForecastRequest = SyncForecastRequest(),
    x_service_key: str | None = Header(
        default=None,
        description="Opsional override X-Service-Key (jika kosong memakai SERVICE_API_KEY dari .env)",
    ),
    authorization: str | None = Header(
        default=None,
        description="Opsional Authorization: Bearer <token_admin> jika tidak memakai X-Service-Key",
    ),
) -> SyncForecastResponse:
    try:
        csv_text, auth_headers, auth_mode = await backend_client.fetch_training_dataset_csv(
            dataset_from=payload.dataset_from,
            dataset_to=payload.dataset_to,
            service_key_override=x_service_key,
            bearer_token=authorization,
            admin_username=payload.admin_username,
            admin_password=payload.admin_password,
        )

        (
            daily_map,
            min_dt,
            max_dt,
            row_count,
            known_skus_seen,
            unknown_skus,
        ) = forecast_service.parse_csv_to_daily_map(csv_text)

        cutoff_dt = resolve_auto_cutoff(payload.cutoff, max_dt)

        if payload.ensure_horizon_days_from_today > 0:
            today_wib = datetime.now(WIB_TZ).date()
            min_target_end = today_wib + timedelta(days=payload.ensure_horizon_days_from_today)
            rolling_months = compute_rolling_months_needed(cutoff_dt, min_target_end)
        else:
            rolling_months = 1

        filter_skus = known_skus_seen if payload.only_skus_in_dataset else None
        pred_response, backend_items = forecast_service.run_forecast(
            daily_map,
            cutoff_dt=cutoff_dt,
            rolling_months=rolling_months,
            safety_buffer_pct=payload.safety_buffer_pct,
            filter_skus=filter_skus,
            include_daily_series=False,
            ignored_unknown_skus=unknown_skus,
        )

        run_metadata = forecast_service.build_backend_run_metadata()

        if payload.dry_run:
            return SyncForecastResponse(
                status="success",
                dry_run=True,
                dataset_rows_fetched=row_count,
                dataset_min_date=min_dt.isoformat() if min_dt else None,
                dataset_max_date=max_dt.isoformat() if max_dt else None,
                history_cutoff=pred_response.history_cutoff,
                forecast_start=pred_response.forecast_start,
                forecast_end=pred_response.forecast_end,
                forecast_months=pred_response.forecast_months,
                sku_forecasted_count=pred_response.sku_count,
                total_forecast_items=len(backend_items),
                batches_sent=0,
                backend_run_id=None,
                activated=False,
                auth_mode_used=auth_mode,
                skipped_unregistered_skus=[],
                model_metadata=run_metadata,
                preview_items=backend_items[:5],
            )

        run_id, batches_sent, activated, skipped_skus = await backend_client.push_forecast_run(
            run_metadata=run_metadata,
            items=backend_items,
            auth_headers=auth_headers,
            aktifkan=payload.aktifkan,
        )

        return SyncForecastResponse(
            status="success",
            dry_run=False,
            dataset_rows_fetched=row_count,
            dataset_min_date=min_dt.isoformat() if min_dt else None,
            dataset_max_date=max_dt.isoformat() if max_dt else None,
            history_cutoff=pred_response.history_cutoff,
            forecast_start=pred_response.forecast_start,
            forecast_end=pred_response.forecast_end,
            forecast_months=pred_response.forecast_months,
            sku_forecasted_count=pred_response.sku_count - len(skipped_skus),
            total_forecast_items=sum(1 for it in backend_items if it.sku not in set(skipped_skus)),
            batches_sent=batches_sent,
            backend_run_id=run_id,
            activated=activated,
            auth_mode_used=auth_mode,
            skipped_unregistered_skus=skipped_skus,
            model_metadata=run_metadata,
            preview_items=backend_items[:5],
        )

    except ForecastInputError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BackendIntegrationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
