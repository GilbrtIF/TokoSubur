"""Pydantic schemas terpadu untuk fitur Data Processing, Import Stok, & Import Metrik Marketplace."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------------------
# 1. Health, Readiness & Archive Wrangling Run Schemas
# ---------------------------------------------------------------------------


class HealthResponse(BaseModel):
    status: Literal["ok", "ready"]
    service: str
    version: str


class ValidationSummary(BaseModel):
    total: int
    passed: int
    failed: int


class ProcessingSummary(BaseModel):
    source_files: int
    source_rows: int
    clean_rows: int
    rejected_rows: int
    dropped_rows: int
    modified_rows: int
    validation: ValidationSummary


class TableArtifact(BaseModel):
    rows: int
    columns: list[str]
    download_url: str


class ArtifactLinks(BaseModel):
    archive: str


class ProcessingRunResponse(BaseModel):
    run_id: str
    status: Literal["completed", "needs_review"]
    source_filename: str
    created_at: datetime
    expires_at: datetime
    summary: ProcessingSummary
    tables: dict[str, TableArtifact]
    artifacts: ArtifactLinks
    message: str


class ProcessingRunDetail(ProcessingRunResponse):
    model_config = ConfigDict(from_attributes=True)


class ErrorDetail(BaseModel):
    code: str
    message: str
    request_id: str | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail


class ReadinessResponse(BaseModel):
    status: Literal["ready", "not_ready"]
    service: str
    checks: dict[str, bool]


# ---------------------------------------------------------------------------
# 2. Operational Stock Import & Transfer Preview Schemas
# ---------------------------------------------------------------------------


class StockImportSummary(BaseModel):
    """Summary of one stock import processing operation."""

    totalRows: int = Field(ge=0)
    rowsWithChanges: int = Field(ge=0)
    rowsWithErrors: int = Field(ge=0)
    changeCount: int = Field(ge=0)


class StockImportRowError(BaseModel):
    """Parsing error associated with one source row."""

    field: str
    code: str
    message: str


class StockImportValues(BaseModel):
    """Normalized values prepared for Express business validation."""

    tanggal: str
    sku: str
    jenis: str
    qty: int | float | str
    catatan: str


class StockImportRow(BaseModel):
    """One normalized source row with its original values."""

    rowNumber: int = Field(ge=1)
    values: StockImportValues
    rawValues: dict[str, Any]
    errors: list[StockImportRowError]
    hasChanges: bool


class StockImportChangeLogEntry(BaseModel):
    """One auditable normalization change."""

    tahap: str
    berkas: str
    baris_excel: int = Field(ge=1)
    kolom: str | None = None
    masalah: str
    tindakan: str
    nilai_lama: Any = None
    nilai_baru: Any = None


class StockMovementPlan(BaseModel):
    """Satu mutasi stok yang akan dibuat dari baris pemecahan atau rakit paket."""

    tanggal: str
    sku: str
    jenis: str
    qty: int | float


class StockTransferSuggestion(BaseModel):
    sku: str
    nama: str | None = None


class StockTransferRow(BaseModel):
    """Satu baris sheet Pemecahan atau Rakit Paket beserta rencana mutasinya."""

    sheet: str
    rowNumber: int = Field(ge=1)
    status: Literal["valid", "invalid", "duplicate"]
    reason: str | None
    values: dict[str, Any]
    rawValues: dict[str, Any]
    movements: list[StockMovementPlan]
    errors: list[StockImportRowError]
    warnings: list[StockImportRowError]
    suggestions: list[StockTransferSuggestion]


class StockTransferSheetSummary(BaseModel):
    totalRows: int = Field(default=0, ge=0)
    valid: int = Field(default=0, ge=0)
    invalid: int = Field(default=0, ge=0)
    duplicate: int = Field(default=0, ge=0)
    rowsWithWarnings: int = Field(default=0, ge=0)
    movements: int = Field(default=0, ge=0)


class StockTransferSummary(BaseModel):
    pemecahan: StockTransferSheetSummary = Field(default_factory=StockTransferSheetSummary)
    rakitPaket: StockTransferSheetSummary = Field(default_factory=StockTransferSheetSummary)


class StockImportPreviewResponse(BaseModel):
    """Complete response returned by the stock import preview endpoint."""

    fileName: str
    headerMapping: dict[str, str]
    summary: StockImportSummary
    rows: list[StockImportRow]
    changeLog: list[StockImportChangeLogEntry]
    splitRows: list[StockTransferRow] = Field(default_factory=list)
    assemblyRows: list[StockTransferRow] = Field(default_factory=list)
    transferSummary: StockTransferSummary = Field(default_factory=StockTransferSummary)
    transferChangeLog: list[StockImportChangeLogEntry] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# 3. Marketplace Metrics Import Preview Schemas
# ---------------------------------------------------------------------------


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
