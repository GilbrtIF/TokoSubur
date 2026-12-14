"""Pydantic schemas untuk preview import metrik marketplace."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class MetricImportSummary(BaseModel):
    totalRows: int = Field(ge=0)
    valid: int = Field(ge=0)
    invalid: int = Field(ge=0)
    duplicate: int = Field(ge=0)
    rowsWithWarnings: int = Field(ge=0)
    periods: list[str]
    channels: list[str]


class MetricImportIssue(BaseModel):
    field: str
    code: str
    message: str


class MetricProductSuggestion(BaseModel):
    sku: str
    nama: str | None = None
    skor: float | None = None


class MetricImportValues(BaseModel):
    """Nilai yang sudah dirapikan; untuk baris valid, kolomnya sama dengan tabel marketplace_metrics."""

    periode: str | None
    periode_mulai: str | None
    periode_akhir: str | None
    kanal: str | None
    produk: str
    sku: str | None
    nama_produk: str | None
    impresi: int | None
    klik: int | None
    pesanan: int | None
    rating: float | None
    jumlah_ulasan: int | None
    harga_tayang: float | None
    aturan_sku: str | None
    sku_inferred: bool
    berkas: str
    baris_excel: int


class MetricImportRow(BaseModel):
    sheet: str | None
    rowNumber: int = Field(ge=1)
    status: Literal["valid", "invalid", "duplicate"]
    reason: str | None
    values: MetricImportValues
    rawValues: dict[str, Any]
    errors: list[MetricImportIssue]
    warnings: list[MetricImportIssue]
    suggestions: list[MetricProductSuggestion]


class MetricImportChangeLogEntry(BaseModel):
    tahap: str
    berkas: str
    baris_excel: int = Field(ge=1)
    kolom: str | None = None
    masalah: str
    tindakan: str
    nilai_lama: Any = None
    nilai_baru: Any = None


class MetricImportPreviewResponse(BaseModel):
    fileName: str
    channel: str | None
    sheets: list[str]
    skippedSheets: list[str]
    summary: MetricImportSummary
    rows: list[MetricImportRow]
    changeLog: list[MetricImportChangeLogEntry]
