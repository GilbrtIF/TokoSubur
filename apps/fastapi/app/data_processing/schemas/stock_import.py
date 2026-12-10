
"""Pydantic schemas for operational stock import previews."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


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


class StockImportPreviewResponse(BaseModel):
    """Complete response returned by the stock import preview endpoint."""

    fileName: str
    headerMapping: dict[str, str]
    summary: StockImportSummary
    rows: list[StockImportRow]
    changeLog: list[StockImportChangeLogEntry]
