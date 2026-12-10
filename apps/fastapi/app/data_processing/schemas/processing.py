"""Pydantic response schemas for the processing API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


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
