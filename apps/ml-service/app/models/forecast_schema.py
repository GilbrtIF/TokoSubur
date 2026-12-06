from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class DailySalesRecord(BaseModel):
    sku: str = Field(..., description="Kode SKU produk sesuai katalog (contoh: ABACEL, UREA1KG)", examples=["ABACEL"])
    tanggal: str = Field(..., description="Tanggal penjualan format YYYY-MM-DD", examples=["2026-10-31"])
    qty: float = Field(..., ge=0, description="Jumlah unit terjual pada tanggal tersebut", examples=[3.0])
    kanal: str | None = Field(default=None, description="Opsional nama kanal penjualan", examples=["Offline"])


class ModelEvaluationMetrics(BaseModel):
    wape: float | None = Field(default=None, description="Weighted Absolute Percentage Error (%)")
    mape: float | None = Field(default=None, description="Mean Absolute Percentage Error (%)")
    rmse: float | None = Field(default=None, description="Root Mean Squared Error")
    mae: float | None = Field(default=None, description="Mean Absolute Error")
    estimasi_akurasi_persen: float | None = Field(default=None, description="100 - WAPE (%)")
    train_mulai: str | None = None
    train_selesai: str | None = None
    test_mulai: str | None = None
    test_selesai: str | None = None


class ModelInfoResponse(BaseModel):
    loaded: bool
    runtime: str
    nama_model: str
    versi_model: str
    model_file: str
    sha256_verified: bool
    input_size_days: int
    horizon_days: int
    sku_count: int
    calendar_columns: list[str]
    default_safety_buffer_pct: float
    final_fit_end: str | None = None
    metrics: ModelEvaluationMetrics
    backend_api_url: str
    service_key_configured: bool


class VerifyModelResponse(BaseModel):
    passed: bool
    cutoff: str
    forecast_month: str
    sku_count: int
    max_calendar_diff: float
    max_daily_diff: float
    max_monthly_diff: float
    message: str


class ActualDailyPoint(BaseModel):
    date: str
    actual: float


class ForecastDailyPoint(BaseModel):
    date: str
    predicted: float
    lower: float
    upper: float


class InventoryRecommendation(BaseModel):
    safety_buffer_pct: float
    safety_stock_units: int
    recommended_target_stock: int
    current_stock_units: float
    recommended_restock_units: int
    priority: Literal["TINGGI", "SEDANG", "AMAN"]


class SkuForecastItem(BaseModel):
    sku: str
    product_name: str
    target_months: list[str]
    predicted_units_first_month: float
    predicted_units_total: float
    previous_month_units: float
    days_forecasted: int
    negative_days_clipped: int
    history_status: Literal[
        "tersedia",
        "riwayat_penjualan_jarang",
        "tanpa_penjualan_tercatat",
    ]
    inventory_recommendation: InventoryRecommendation
    narrative: str
    chart_series: dict[str, list[Any]]


class PredictJsonRequest(BaseModel):
    records: list[DailySalesRecord] = Field(
        ...,
        min_length=1,
        description="Daftar catatan penjualan harian minimal mencakup window historis sebelum cutoff",
    )
    cutoff: str | None = Field(
        default=None,
        description="Tanggal akhir bulan cutoff format YYYY-MM-DD (kosong = otomatis akhir bulan dari tanggal data terakhir)",
        examples=["2026-10-31"],
    )
    rolling_months: int = Field(
        default=1,
        ge=1,
        le=6,
        description="Jumlah bulan ke depan yang diprediksi secara berantai (autoregressive end-of-month)",
    )
    skus: list[str] | None = Field(
        default=None,
        description="Filter hanya SKU tertentu pada respons (kosong = seluruh 186 SKU)",
    )
    safety_buffer_pct: float | None = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Persentase buffer safety stock & interval bawah/atas (default 0.15)",
    )
    current_stock: dict[str, float] = Field(
        default_factory=dict,
        description="Peta stok saat ini per SKU untuk simulasi rekomendasi restok",
    )
    include_daily_series: bool = Field(
        default=True,
        description="Sertakan deret harian aktual 56 hari & prediksi harian pada respons",
    )


class PredictResponse(BaseModel):
    schema_version: int = 1
    runtime: str = "python-onnxruntime"
    nama_model: str
    versi_model: str
    history_cutoff: str
    forecast_start: str
    forecast_end: str
    forecast_months: list[str]
    sku_count: int
    total_daily_rows: int
    ignored_unknown_skus: list[str] = Field(default_factory=list)
    forecasts: list[SkuForecastItem]


class BackendForecastPayloadItem(BaseModel):
    sku: str
    kanal: str | None = None
    periode: str
    granularitas: Literal["harian", "mingguan", "bulanan"] = "harian"
    qtyPrediksi: float
    qtyBawah: float | None = None
    qtyAtas: float | None = None


class SyncForecastRequest(BaseModel):
    dataset_from: str | None = Field(
        default=None,
        description="Opsional filter awal pengambilan CSV training-dataset (YYYY-MM-DD)",
    )
    dataset_to: str | None = Field(
        default=None,
        description="Opsional filter akhir pengambilan CSV training-dataset (YYYY-MM-DD)",
    )
    cutoff: str | None = Field(
        default=None,
        description="Opsional paksa tanggal cutoff akhir bulan (YYYY-MM-DD). Kosong = otomatis dari data terakhir.",
    )
    ensure_horizon_days_from_today: int = Field(
        default=35,
        ge=0,
        le=120,
        description=(
            "Pastikan rolling forecast mencakup minimal N hari ke depan sejak hari ini (WIB) "
            "agar view v_rekomendasi_restok dan v_perubahan_permintaan sama-sama terisi."
        ),
    )
    safety_buffer_pct: float = Field(
        default=0.15,
        ge=0.0,
        le=1.0,
        description="Lebar pita bawah/atas (qtyBawah & qtyAtas) relatif terhadap qtyPrediksi",
    )
    aktifkan: bool = Field(
        default=True,
        description="Aktifkan run model ini di Backend setelah seluruh batch prediksi berhasil dikirim",
    )
    only_skus_in_dataset: bool = Field(
        default=False,
        description="Jika true, hanya kirim SKU yang muncul di CSV dataset latih Backend",
    )
    admin_username: str | None = Field(
        default=None,
        description=(
            "Opsional username akun admin Backend (fallback otomatis jika SERVICE_API_KEY "
            "belum dikonfigurasi di server Backend)"
        ),
        examples=["admin"],
    )
    admin_password: str | None = Field(
        default=None,
        description="Opsional password akun admin Backend untuk fallback autentikasi JWT",
    )
    dry_run: bool = Field(
        default=False,
        description="Jika true, hanya tarik dataset & jalankan ONNX tanpa menulis ke database Backend",
    )


class SyncForecastResponse(BaseModel):
    status: str = "success"
    dry_run: bool
    dataset_rows_fetched: int
    dataset_min_date: str | None
    dataset_max_date: str | None
    history_cutoff: str
    forecast_start: str
    forecast_end: str
    forecast_months: list[str]
    sku_forecasted_count: int
    total_forecast_items: int
    batches_sent: int
    backend_run_id: int | None = None
    activated: bool = False
    auth_mode_used: str = "service_key"
    skipped_unregistered_skus: list[str] = Field(
        default_factory=list,
        description="Daftar SKU model yang dilewati otomatis jika belum terdaftar di tabel products Backend",
    )
    model_metadata: dict[str, Any]
    preview_items: list[BackendForecastPayloadItem] = Field(
        default_factory=list,
        description="5 baris pertama payload prediksi untuk inspeksi cepat",
    )
