
"""Service for processing individual operational stock import files."""

from __future__ import annotations

import logging
from typing import BinaryIO

from app.data_processing.core.settings import Settings
from app.data_processing.pipelines.stock_import_pipeline import (
    StockImportPipelineError,
    run_stock_import_pipeline,
)

logger = logging.getLogger(__name__)

UPLOAD_CHUNK_SIZE = 1024 * 1024

PIPELINE_ERROR_STATUS = {
    "EMPTY_FILE": 400,
    "UNSUPPORTED_FILE_TYPE": 415,
    "UNREADABLE_FILE": 400,
    "MISSING_REQUIRED_COLUMNS": 422,
    "EMPTY_DATA": 422,
}


class StockImportServiceError(Exception):
    """Expected service-level error with a stable API code and HTTP status."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class StockImportService:
    """Coordinate file intake and execution of the stock import pipeline."""

    def __init__(self, config: Settings) -> None:
        self.config = config

    @staticmethod
    def _safe_filename(filename: str | None) -> str:
        """Remove directory components from the uploaded filename."""
        name = (filename or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
        return name or "import_stok"

    def _read_upload(self, stream: BinaryIO) -> bytes:
        """Read an upload in chunks while enforcing the configured size limit."""
        chunks: list[bytes] = []
        total_bytes = 0

        try:
            while True:
                chunk = stream.read(UPLOAD_CHUNK_SIZE)

                if not chunk:
                    break

                total_bytes += len(chunk)

                if total_bytes > self.config.upload_max_bytes:
                    raise StockImportServiceError(
                        "UPLOAD_TOO_LARGE",
                        (
                            "Ukuran file melebihi batas "
                            f"{self.config.upload_max_bytes} byte."
                        ),
                        413,
                    )

                chunks.append(chunk)

        except StockImportServiceError:
            raise
        except OSError as exc:
            logger.warning("Failed to read stock import upload: %s", exc)
            raise StockImportServiceError(
                "UPLOAD_READ_FAILED",
                "Berkas yang diunggah tidak dapat dibaca.",
                400,
            ) from exc

        if total_bytes == 0:
            raise StockImportServiceError(
                "EMPTY_FILE",
                "Berkas yang diunggah kosong.",
                400,
            )

        return b"".join(chunks)

    def execute(
        self,
        upload_stream: BinaryIO,
        source_filename: str | None,
    ) -> dict:
        """
        Process one uploaded stock file.

        This service does not access PostgreSQL, resolve product SKUs,
        or execute stock movement transactions.
        """
        filename = self._safe_filename(source_filename)
        content = self._read_upload(upload_stream)

        try:
            result = run_stock_import_pipeline(
                content=content,
                filename=filename,
            )

        except StockImportPipelineError as exc:
            status_code = PIPELINE_ERROR_STATUS.get(exc.code, 400)

            raise StockImportServiceError(
                exc.code,
                exc.message,
                status_code,
            ) from exc

        logger.info(
            "Stock import file processed filename=%s rows=%s errors=%s changes=%s",
            filename,
            result["summary"]["totalRows"],
            result["summary"]["rowsWithErrors"],
            result["summary"]["changeCount"],
        )

        return result
