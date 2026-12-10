"""Secure ZIP intake and execution of the existing batch wrangling engine.

The current Data Science pipeline requires a complete source bundle (master
files plus sales, stock and opname files). This service intentionally accepts
that bundle as a ZIP instead of pretending that a single marketplace workbook
can be processed independently with the existing all-in-one engine.
"""

from __future__ import annotations

import json
import logging
import re
import shutil
import stat
import tempfile
import uuid
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path, PurePosixPath
from typing import BinaryIO

from app.data_processing.core.exceptions import DataProcessingError
from app.data_processing.core.settings import Settings
from app.data_processing.pipelines.wrangling_pipeline import PipelineResult, run_wrangling_pipeline

logger = logging.getLogger(__name__)


class ProcessingServiceError(Exception):
    """Expected service-level error with a stable API code and HTTP status."""

    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class ArchiveProcessingService:
    REQUIRED_FILES = (
        "master_produk/master_kategori.csv",
        "master_produk/master_induk_konversi.csv",
        "master_produk/penetapan_harga_dasar.xlsx",
        "master_produk/master_paket_komposisi.csv",
        "master_produk/master_supplier.csv",
        "stok/stok_masuk_keluar.xlsx",
        "stok/stok_pemecahan.xlsx",
        "stok/stok_rakit_paket.xlsx",
    )
    TABLE_NAMES = (
        "channels",
        "products",
        "bundle_components",
        "suppliers",
        "transactions",
        "transaction_items",
        "online_item_financials",
        "stock_movements",
        "stock_opname",
        "marketplace_metrics",
        "product_price_history",
        "data_status",
        "penjualan_ambigu",
        "product_mapping",
        "laporan_ditolak",
        "duplikat_per_berkas",
        "change_log",
    )
    ALLOWED_RAW_SUFFIXES = {".csv", ".xlsx"}

    def __init__(self, config: Settings) -> None:
        self.config = config
        self.config.ensure_work_dir()

    def execute(self, upload_stream: BinaryIO, source_filename: str) -> dict:
        """Save, validate, extract and process one full raw-data ZIP bundle."""
        self.cleanup_expired_runs()
        run_id = str(uuid.uuid4())
        run_dir = self.config.runs_dir / run_id
        run_dir.mkdir(parents=True, exist_ok=False)
        archive_path = run_dir / "source_bundle.zip"

        safe_filename = self._safe_filename(source_filename)
        try:
            uploaded_bytes = self._save_upload(upload_stream, archive_path)
            if not zipfile.is_zipfile(archive_path):
                raise ProcessingServiceError(
                    "INVALID_ARCHIVE", "Berkas yang diunggah bukan arsip ZIP yang valid.", 400
                )

            data_root = run_dir / "data"
            raw_root = data_root / "raw"
            interim_root = data_root / "interim"
            output_root = data_root / "processed_candidate"
            raw_root.mkdir(parents=True, exist_ok=True)
            interim_root.mkdir(parents=True, exist_ok=True)

            source_file_count = self._extract_source_bundle(archive_path, raw_root, interim_root)
            self._validate_source_layout(raw_root)

            mapping_path = interim_root / "product_mapping_manual.csv"
            result = run_wrangling_pipeline(
                data_root,
                output_dir=output_root,
                interim_dir=interim_root,
                baseline_dir=data_root / "processed",  # Intentionally absent: no client baseline is uploaded.
                saved_mapping_path=mapping_path if mapping_path.is_file() else None,
                allow_overwrite_baseline=False,
                verbose=False,
            )

            created_at = datetime.now(UTC)
            expires_at = created_at + timedelta(hours=self.config.run_retention_hours)
            metadata = self._build_metadata(
                run_id=run_id,
                source_filename=safe_filename,
                source_file_count=source_file_count,
                uploaded_bytes=uploaded_bytes,
                created_at=created_at,
                expires_at=expires_at,
                result=result,
            )
            self._build_artifact_archive(result.output_dir, run_dir / "artifacts.zip")
            (run_dir / "run.json").write_text(
                json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            # Source files and the uploaded ZIP are no longer needed after the
            # pipeline has materialized its outputs. Keep only downloadable outputs.
            shutil.rmtree(raw_root, ignore_errors=True)
            shutil.rmtree(interim_root, ignore_errors=True)
            archive_path.unlink(missing_ok=True)
            logger.info(
                "Processing run completed run_id=%s status=%s tables=%s",
                run_id,
                metadata["status"],
                len(metadata["tables"]),
            )
            return metadata
        except ProcessingServiceError:
            shutil.rmtree(run_dir, ignore_errors=True)
            raise
        except zipfile.BadZipFile as exc:
            shutil.rmtree(run_dir, ignore_errors=True)
            logger.warning("Malformed ZIP archive: %s", exc)
            raise ProcessingServiceError("INVALID_ARCHIVE", "Arsip ZIP rusak atau tidak dapat dibaca.", 400) from exc
        except (DataProcessingError, ValueError) as exc:
            shutil.rmtree(run_dir, ignore_errors=True)
            logger.warning("Invalid source data: %s", exc)
            raise ProcessingServiceError("SOURCE_DATA_INVALID", str(exc), 422) from exc
        except AssertionError as exc:
            shutil.rmtree(run_dir, ignore_errors=True)
            logger.error("Business validation failed run_id=%s: %s", run_id, exc)
            raise ProcessingServiceError("BUSINESS_VALIDATION_FAILED", str(exc), 422) from exc
        except Exception as exc:  # noqa: BLE001 - service boundary logs and sanitizes unexpected failures.
            shutil.rmtree(run_dir, ignore_errors=True)
            logger.exception("Processing run failed run_id=%s", run_id)
            raise ProcessingServiceError(
                "PROCESSING_INTERNAL_ERROR",
                "Terjadi kesalahan internal saat menjalankan pipeline.",
                500,
            ) from exc

    def get_run(self, run_id: str) -> dict:
        run_dir = self._resolve_run_dir(run_id)
        metadata_path = run_dir / "run.json"
        if not metadata_path.is_file():
            raise ProcessingServiceError("RUN_NOT_FOUND", "Processing run tidak ditemukan.", 404)
        try:
            metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ProcessingServiceError("RUN_METADATA_UNAVAILABLE", "Metadata run tidak dapat dibaca.", 500) from exc
        if datetime.fromisoformat(metadata["expires_at"]) <= datetime.now(UTC):
            shutil.rmtree(run_dir, ignore_errors=True)
            raise ProcessingServiceError("RUN_EXPIRED", "Hasil processing sudah kedaluwarsa.", 410)
        return metadata

    def get_artifact_path(self, run_id: str) -> Path:
        self.get_run(run_id)
        path = self._resolve_run_dir(run_id) / "artifacts.zip"
        if not path.is_file():
            raise ProcessingServiceError("ARTIFACT_NOT_FOUND", "Arsip hasil processing tidak ditemukan.", 404)
        return path

    def get_table_path(self, run_id: str, table_name: str) -> Path:
        metadata = self.get_run(run_id)
        if table_name not in metadata.get("tables", {}):
            raise ProcessingServiceError("TABLE_NOT_FOUND", "Nama tabel tidak tersedia pada hasil run.", 404)
        path = self._resolve_run_dir(run_id) / "data" / "processed_candidate" / f"{table_name}.csv"
        if not path.is_file():
            raise ProcessingServiceError("TABLE_ARTIFACT_NOT_FOUND", "File tabel tidak ditemukan.", 404)
        return path

    def readiness_checks(self) -> dict[str, bool]:
        checks = {
            "api_key_configured": bool(self.config.data_processing_api_key.strip()),
            "work_directory_writable": False,
            "pipeline_imported": callable(run_wrangling_pipeline),
        }
        try:
            self.config.ensure_work_dir()
            with tempfile.NamedTemporaryFile(dir=self.config.runs_dir, prefix="ready-", delete=True):
                checks["work_directory_writable"] = True
        except OSError:
            checks["work_directory_writable"] = False
        return checks

    def cleanup_expired_runs(self) -> None:
        """Remove only expired run directories created by this service."""
        runs_dir = self.config.runs_dir
        if not runs_dir.exists():
            return
        now = datetime.now(UTC)
        for child in runs_dir.iterdir():
            if not child.is_dir() or child.is_symlink():
                continue
            metadata_path = child / "run.json"
            if not metadata_path.is_file():
                continue
            try:
                metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
                expires_at = datetime.fromisoformat(metadata["expires_at"])
            except (OSError, KeyError, ValueError, json.JSONDecodeError):
                continue
            if expires_at <= now:
                shutil.rmtree(child, ignore_errors=True)

    def _save_upload(self, stream: BinaryIO, destination: Path) -> int:
        total = 0
        with destination.open("wb") as target:
            while True:
                chunk = stream.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > self.config.upload_max_bytes:
                    raise ProcessingServiceError(
                        "UPLOAD_TOO_LARGE",
                        f"Ukuran ZIP melebihi batas {self.config.upload_max_bytes} byte.",
                        413,
                    )
                target.write(chunk)
        if total == 0:
            raise ProcessingServiceError("EMPTY_UPLOAD", "Berkas ZIP kosong.", 400)
        return total

    def _extract_source_bundle(self, archive_path: Path, raw_root: Path, interim_root: Path) -> int:
        extracted_files = 0
        total_uncompressed = 0
        written_targets: set[str] = set()

        with zipfile.ZipFile(archive_path) as archive:
            infos = [info for info in archive.infolist() if not info.is_dir()]
            if len(infos) > self.config.archive_max_files:
                raise ProcessingServiceError(
                    "ARCHIVE_TOO_MANY_FILES",
                    f"Arsip berisi lebih dari {self.config.archive_max_files} file.",
                    413,
                )

            for info in infos:
                relative = self._normalize_archive_member(info.filename)
                if relative is None:
                    continue
                if info.flag_bits & 0x1:
                    raise ProcessingServiceError(
                        "ENCRYPTED_ARCHIVE", "ZIP terenkripsi tidak didukung.", 400
                    )
                unix_mode = (info.external_attr >> 16) & 0xFFFF
                if stat.S_ISLNK(unix_mode):
                    raise ProcessingServiceError(
                        "ARCHIVE_SYMLINK_NOT_ALLOWED", "Arsip tidak boleh berisi symbolic link.", 400
                    )

                parts = relative.parts
                target_root: Path
                target_relative: Path
                if parts[0] == "__interim__":
                    if parts[1:] != ("product_mapping_manual.csv",):
                        raise ProcessingServiceError(
                            "UNSUPPORTED_ARCHIVE_PATH",
                            "Folder interim hanya boleh memuat product_mapping_manual.csv.",
                            400,
                        )
                    target_root = interim_root
                    target_relative = Path("product_mapping_manual.csv")
                else:
                    target_root = raw_root
                    target_relative = Path(*parts)
                    if target_relative.suffix.lower() not in self.ALLOWED_RAW_SUFFIXES:
                        raise ProcessingServiceError(
                            "UNSUPPORTED_SOURCE_FILE",
                            f"Tipe file sumber tidak didukung: {target_relative.name}",
                            400,
                        )

                target = (target_root / target_relative).resolve()
                if target_root.resolve() not in target.parents:
                    raise ProcessingServiceError(
                        "UNSAFE_ARCHIVE_PATH", "Arsip berisi path yang tidak aman.", 400
                    )
                target_key = str(target).casefold()
                if target_key in written_targets:
                    raise ProcessingServiceError(
                        "DUPLICATE_ARCHIVE_PATH", "Arsip memiliki path file duplikat.", 400
                    )
                written_targets.add(target_key)

                total_uncompressed += info.file_size
                if total_uncompressed > self.config.archive_max_uncompressed_bytes:
                    raise ProcessingServiceError(
                        "ARCHIVE_TOO_LARGE_UNCOMPRESSED",
                        "Ukuran hasil ekstraksi ZIP melewati batas yang diizinkan.",
                        413,
                    )

                target.parent.mkdir(parents=True, exist_ok=True)
                actual_written = 0
                with archive.open(info, "r") as source, target.open("wb") as destination:
                    while chunk := source.read(1024 * 1024):
                        actual_written += len(chunk)
                        if actual_written > info.file_size:
                            raise ProcessingServiceError(
                                "INVALID_ARCHIVE_ENTRY", "Ukuran file dalam ZIP tidak konsisten.", 400
                            )
                        destination.write(chunk)
                if actual_written != info.file_size:
                    raise ProcessingServiceError(
                        "INVALID_ARCHIVE_ENTRY", "Isi file ZIP tidak lengkap.", 400
                    )
                if target_root == raw_root:
                    extracted_files += 1

        if extracted_files == 0:
            raise ProcessingServiceError("EMPTY_SOURCE_ARCHIVE", "ZIP tidak berisi file sumber yang didukung.", 400)
        return extracted_files

    @staticmethod
    def _normalize_archive_member(filename: str) -> PurePosixPath | None:
        if not filename or "\\" in filename or "\x00" in filename:
            raise ProcessingServiceError("UNSAFE_ARCHIVE_PATH", "Nama file ZIP tidak valid.", 400)
        path = PurePosixPath(filename)
        if path.is_absolute() or any(part in {"..", "."} for part in path.parts):
            raise ProcessingServiceError("UNSAFE_ARCHIVE_PATH", "Arsip mengandung path traversal.", 400)
        if path.parts and (any(":" in part for part in path.parts) or path.parts[0].startswith("~")):
            raise ProcessingServiceError("UNSAFE_ARCHIVE_PATH", "Arsip mengandung path absolut.", 400)
        parts = path.parts
        if (
            not parts
            or "__MACOSX" in parts
            or path.name == ".DS_Store"
            or path.name == ".gitkeep"
            or path.name.startswith("~$")
            or any(part.startswith(".") for part in parts)
        ):
            return None

        if "raw" in parts:
            raw_index = parts.index("raw")
            remaining = parts[raw_index + 1 :]
            if not remaining:
                return None
            return PurePosixPath(*remaining)
        if parts[0] == "master_produk" or parts[0] in {"rekap_offline", "rekap_online", "stok"}:
            return path
        if "interim" in parts and path.name == "product_mapping_manual.csv":
            return PurePosixPath("__interim__", "product_mapping_manual.csv")
        return None

    def _validate_source_layout(self, raw_root: Path) -> None:
        missing = [relative for relative in self.REQUIRED_FILES if not (raw_root / relative).is_file()]
        if not list((raw_root / "rekap_offline").glob("*.xlsx")):
            missing.append("rekap_offline/*.xlsx (minimal satu file)")
        if not list((raw_root / "rekap_online").glob("rekap_online_*.xlsx")):
            missing.append("rekap_online/rekap_online_*.xlsx (minimal satu file)")
        if not list((raw_root / "stok").glob("stok_opname_*.xlsx")):
            missing.append("stok/stok_opname_*.xlsx (minimal satu file)")
        if missing:
            raise ProcessingServiceError(
                "SOURCE_LAYOUT_INCOMPLETE",
                "Arsip sumber belum lengkap. File/folder wajib yang belum ditemukan: " + ", ".join(missing),
                422,
            )

    def _build_metadata(
        self,
        *,
        run_id: str,
        source_filename: str,
        source_file_count: int,
        uploaded_bytes: int,
        created_at: datetime,
        expires_at: datetime,
        result: PipelineResult,
    ) -> dict:
        validation_total = int(len(result.validations))
        validation_passed = int(result.validations["lolos"].sum()) if validation_total else 0
        validation_failed = validation_total - validation_passed

        stage = result.stage_summary
        source_rows = int(stage["baris_masuk"].sum()) if not stage.empty else 0
        clean_rows = int(stage["baris_bersih"].sum()) if not stage.empty else 0
        rejected_rows = int(stage["baris_ditolak"].sum()) if not stage.empty else 0
        dropped_rows = int(stage["baris_dibuang"].sum()) if not stage.empty else 0
        modified_rows = int(stage["baris_diperbaiki"].sum()) if not stage.empty else 0

        tables: dict[str, dict] = {}
        for table_name in self.TABLE_NAMES:
            frame = result.tables[table_name]
            tables[table_name] = {
                "rows": int(len(frame)),
                "columns": [str(column) for column in frame.columns],
                "download_url": f"/api/v1/processing/runs/{run_id}/tables/{table_name}",
            }

        status = "needs_review" if rejected_rows > 0 else "completed"
        message = (
            f"Pipeline selesai. {rejected_rows} baris perlu ditinjau melalui laporan_ditolak.csv."
            if rejected_rows
            else "Pipeline selesai tanpa baris yang ditolak."
        )
        return {
            "run_id": run_id,
            "status": status,
            "source_filename": source_filename,
            "source_files": source_file_count,
            "uploaded_bytes": uploaded_bytes,
            "created_at": created_at.isoformat(),
            "expires_at": expires_at.isoformat(),
            "summary": {
                "source_files": source_file_count,
                "source_rows": source_rows,
                "clean_rows": clean_rows,
                "rejected_rows": rejected_rows,
                "dropped_rows": dropped_rows,
                "modified_rows": modified_rows,
                "validation": {
                    "total": validation_total,
                    "passed": validation_passed,
                    "failed": validation_failed,
                },
            },
            "tables": tables,
            "artifacts": {"archive": f"/api/v1/processing/runs/{run_id}/artifacts"},
            "message": message,
        }

    @staticmethod
    def _build_artifact_archive(output_dir: Path, archive_path: Path) -> None:
        with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            for path in sorted(output_dir.iterdir()):
                if path.is_file():
                    archive.write(path, arcname=path.name)

    def _resolve_run_dir(self, run_id: str) -> Path:
        try:
            normalized = str(uuid.UUID(run_id))
        except (ValueError, AttributeError) as exc:
            raise ProcessingServiceError("INVALID_RUN_ID", "Format run_id tidak valid.", 400) from exc
        run_dir = (self.config.runs_dir / normalized).resolve()
        if self.config.runs_dir.resolve() not in run_dir.parents:
            raise ProcessingServiceError("INVALID_RUN_ID", "Format run_id tidak valid.", 400)
        if not run_dir.is_dir() or run_dir.is_symlink():
            raise ProcessingServiceError("RUN_NOT_FOUND", "Processing run tidak ditemukan.", 404)
        return run_dir

    @staticmethod
    def _safe_filename(filename: str) -> str:
        name = Path(filename or "source_bundle.zip").name
        name = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("._")
        if not name:
            return "source_bundle.zip"
        return name[:120]
