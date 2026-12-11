"""Service untuk preview import metrik marketplace.

Service ini membaca data pendukung (produk, mapping teks produk, riwayat harga
jual online, dan kunci metrik yang sudah tersimpan) dari sumber data yang sama
dengan Sales Analytics, lalu menjalankan pipeline. Tidak ada data yang ditulis:
menyimpan baris valid ke tabel marketplace_metrics tetap tugas Express.
"""

from __future__ import annotations

import logging
from typing import BinaryIO

import pandas as pd

from app.analytics import sumber_data
from app.analytics.sumber_data import SalesDataUnavailableError
from app.data_processing.core.settings import Settings
from app.data_processing.pipelines.marketplace_metrics_pipeline import (
    MarketplaceMetricsPipelineError,
    MetricReferences,
    run_marketplace_metrics_pipeline,
)
from app.data_processing.services.sku_mapping import SkuMapper

logger = logging.getLogger(__name__)

UPLOAD_CHUNK_SIZE = 1024 * 1024

PIPELINE_ERROR_STATUS = {
    "EMPTY_FILE": 400,
    "UNSUPPORTED_FILE_TYPE": 415,
    "UNREADABLE_FILE": 400,
    "MISSING_REQUIRED_COLUMNS": 422,
    "EMPTY_DATA": 422,
    "INVALID_CHANNEL": 422,
}


class MarketplaceMetricsServiceError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def load_references() -> MetricReferences:
    """Ambil data pendukung pemetaan produk dari PostgreSQL (atau CSV saat lokal)."""
    products = sumber_data.baca_referensi("products", ["sku", "nama", "is_sellable", "harga_jual_online"])
    products["is_sellable"] = products["is_sellable"].astype(bool)

    # Hanya mapping hasil koreksi salah ketik yang dipakai ulang. Pemetaan lewat kode,
    # nama, atau harga sudah dikerjakan langsung oleh SkuMapper.
    mapping = sumber_data.baca_referensi("product_mapping", ["teks", "aturan", "sku_hasil", "status"])
    mapping = mapping[
        (mapping["status"] == "masuk")
        & mapping["aturan"].fillna("").str.startswith("mapping tersimpan")
        & mapping["sku_hasil"].notna()
        & ~mapping["sku_hasil"].fillna("").str.contains(",")
    ]
    saved_mapping = dict(zip(mapping["teks"], mapping["sku_hasil"].str.lower()))

    harga = sumber_data.baca_referensi("product_price_history", ["jenis_harga", "sku", "bulan", "harga"])
    harga = harga[harga["jenis_harga"] == "jual_online"].copy()
    harga["bulan"] = pd.to_datetime(harga["bulan"]).dt.to_period("M").dt.to_timestamp()
    harga["harga"] = pd.to_numeric(harga["harga"], errors="coerce")
    price_reference = SkuMapper.build_price_reference(harga)

    tersimpan = sumber_data.baca_referensi("marketplace_metrics", ["periode", "kanal", "sku"])
    existing_keys = set(zip(tersimpan["periode"].astype(str), tersimpan["kanal"], tersimpan["sku"]))

    return MetricReferences(
        products=products,
        saved_mapping=saved_mapping,
        price_reference=price_reference,
        existing_keys=existing_keys,
    )


class MarketplaceMetricsImportService:
    def __init__(self, config: Settings) -> None:
        self.config = config

    @staticmethod
    def _safe_filename(filename: str | None) -> str:
        name = (filename or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
        return name or "metrik_marketplace"

    def _read_upload(self, stream: BinaryIO) -> bytes:
        chunks: list[bytes] = []
        total = 0
        try:
            while chunk := stream.read(UPLOAD_CHUNK_SIZE):
                total += len(chunk)
                if total > self.config.upload_max_bytes:
                    raise MarketplaceMetricsServiceError(
                        "UPLOAD_TOO_LARGE", f"Ukuran file melebihi batas {self.config.upload_max_bytes} byte.", 413)
                chunks.append(chunk)
        except OSError as exc:
            raise MarketplaceMetricsServiceError("UPLOAD_READ_FAILED", "Berkas yang diunggah tidak dapat dibaca.") from exc
        if total == 0:
            raise MarketplaceMetricsServiceError("EMPTY_FILE", "Berkas yang diunggah kosong.")
        return b"".join(chunks)

    def execute(self, upload_stream: BinaryIO, source_filename: str | None, channel: str | None = None) -> dict:
        filename = self._safe_filename(source_filename)
        content = self._read_upload(upload_stream)

        try:
            references = load_references()
        except SalesDataUnavailableError as exc:
            raise MarketplaceMetricsServiceError("REFERENCE_DATA_UNAVAILABLE", str(exc), 503) from exc
        except Exception as exc:
            logger.exception("Gagal memuat data pendukung import metrik")
            raise MarketplaceMetricsServiceError(
                "REFERENCE_DATA_UNAVAILABLE", "Data produk untuk pemetaan SKU belum bisa dimuat.", 503) from exc

        try:
            result = run_marketplace_metrics_pipeline(content, filename, references, channel)
        except MarketplaceMetricsPipelineError as exc:
            raise MarketplaceMetricsServiceError(exc.code, exc.message, PIPELINE_ERROR_STATUS.get(exc.code, 400)) from exc

        logger.info(
            "Metric import processed filename=%s channel=%s rows=%s valid=%s invalid=%s duplicate=%s",
            filename,
            result["channel"],
            result["summary"]["totalRows"],
            result["summary"]["valid"],
            result["summary"]["invalid"],
            result["summary"]["duplicate"],
        )
        return result
