
"""Pipeline untuk parsing dan normalisasi file import stok operasional."""

from __future__ import annotations

import math
import re
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
from typing import Any

import pandas as pd

from app.data_processing.core.parsing import (
    is_empty,
    parse_date,
    parse_excel_serial_date,
    parse_number,
)
from app.data_processing.services.change_log import ChangeLogger


REQUIRED_COLUMNS = ("tanggal", "sku", "jenis", "qty")

OPTIONAL_ALIASES = {
    "catatan": ("keterangan", "ref"),
}

ALL_COLUMNS = (*REQUIRED_COLUMNS, *OPTIONAL_ALIASES.keys())

SUPPORTED_EXTENSIONS = {".csv", ".xls", ".xlsx"}


class StockImportPipelineError(Exception):
    """Kesalahan yang terjadi saat parsing file import stok."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _is_missing(value: Any) -> bool:
    """Memeriksa nilai kosong atau nilai NaN."""
    if is_empty(value):
        return True

    try:
        return bool(pd.isna(value))
    except (TypeError, ValueError):
        return False


def _as_text(value: Any) -> str:
    """Mengubah nilai menjadi teks dan memangkas spasi."""
    if _is_missing(value):
        return ""

    return str(value).strip()


def _to_json_value(value: Any) -> Any:
    """Mengubah nilai pandas/numpy/date menjadi nilai yang aman untuk JSON."""
    if _is_missing(value):
        return ""

    if isinstance(value, (pd.Timestamp, datetime, date)):
        return value.isoformat()

    if hasattr(value, "item"):
        value = value.item()

    if isinstance(value, float) and not math.isfinite(value):
        return ""

    if isinstance(value, (str, int, float, bool)):
        return value

    return str(value)


def _normalize_header(value: Any) -> str:
    """Menormalisasi nama kolom mengikuti perilaku parser Express."""
    text = _as_text(value).lstrip("\ufeff").lower()
    return re.sub(r"\s+", "_", text)


def _read_tabular_file(content: bytes, extension: str) -> pd.DataFrame:
    """Membaca file tanpa menghilangkan posisi baris sumber."""
    buffer = BytesIO(content)

    if extension == ".csv":
        return pd.read_csv(
            buffer,
            header=None,
            dtype=object,
            encoding="utf-8-sig",
            keep_default_na=False,
            na_filter=False,
            skip_blank_lines=False,
        )

    engine = "openpyxl" if extension == ".xlsx" else "calamine"

    return pd.read_excel(
        buffer,
        sheet_name=0,
        header=None,
        dtype=object,
        engine=engine,
        keep_default_na=False,
    )


def _resolve_columns(
    headers: list[str],
    original_headers: list[Any],
) -> tuple[dict[str, int], dict[str, str]]:
    """Menentukan posisi kolom kanonik dan mempertahankan nama header sumber."""
    column_indexes: dict[str, int] = {}
    header_mapping: dict[str, str] = {}

    for canonical in ALL_COLUMNS:
        candidates = [
            canonical,
            *OPTIONAL_ALIASES.get(canonical, ()),
        ]

        source_header = next(
            (candidate for candidate in candidates if candidate in headers),
            None,
        )

        if source_header is None:
            continue

        source_index = headers.index(source_header)
        column_indexes[canonical] = source_index
        header_mapping[canonical] = _as_text(original_headers[source_index])

    missing = [
        column
        for column in REQUIRED_COLUMNS
        if column not in column_indexes
    ]

    if missing:
        raise StockImportPipelineError(
            "MISSING_REQUIRED_COLUMNS",
            f"Kolom wajib tidak ditemukan: {', '.join(missing)}",
        )

    return column_indexes, header_mapping


def _normalize_date(value: Any) -> str | None:
    """Mengubah tanggal valid menjadi YYYY-MM-DD."""
    if _is_missing(value):
        return None

    # Tangani format ISO secara eksplisit.
    # Format dan tanggal kalender harus benar-benar valid.
    if isinstance(value, str):
        text = value.strip()

        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
            try:
                parsed_iso = datetime.strptime(text, "%Y-%m-%d")
                return parsed_iso.strftime("%Y-%m-%d")
            except ValueError:
                return None

    # Tanggal Excel yang tersimpan sebagai nomor seri, misalnya 46327.
    serial = parse_excel_serial_date(value)
    if not _is_missing(serial):
        return serial.strftime("%Y-%m-%d")

    # Gunakan helper bersama untuk format tanggal lainnya.
    parsed = parse_date(value)

    if _is_missing(parsed):
        return None

    if hasattr(parsed, "strftime"):
        return parsed.strftime("%Y-%m-%d")

    return pd.Timestamp(parsed).strftime("%Y-%m-%d")


def _split_quantity(value: Any) -> tuple[Any, str]:
    """Memisahkan angka dan satuan, misalnya '20 pcs' -> (20.0, 'pcs').

    Aturannya sama dengan parse_quantity di notebook wrangling: titik adalah
    pemisah desimal ('50.0 kg' -> 50.0). Koma juga diterima sebagai desimal.
    Nilai tanpa satuan dikembalikan apa adanya dengan satuan kosong.
    """
    if isinstance(value, str):
        match = re.fullmatch(r"\s*(\d+(?:[.,]\d+)?)\s*([A-Za-z]+)\s*", value)
        if match:
            return float(match.group(1).replace(",", ".")), match.group(2).lower()
    return value, ""


def _normalize_quantity(value: Any) -> int | float | None:
    """Mengubah kuantitas menjadi angka tanpa memaksakan nilai default.

    Kuantitas boleh ditulis dengan satuan, misalnya "20 pcs", "2 bks", atau
    "1 karung". Angkanya saja yang diambil. Teks aslinya tetap ada di
    rawValues, dan Express membaca teks asli itu untuk mengalikan karung
    dengan isi per karung.
    """
    value, _ = _split_quantity(value)
    parsed = parse_number(value)

    if _is_missing(parsed):
        return None

    try:
        number = float(parsed)
    except (TypeError, ValueError, OverflowError):
        return None

    if not math.isfinite(number):
        return None

    if number.is_integer():
        return int(number)

    return number


def _record_change(
    logger: ChangeLogger,
    filename: str,
    row_number: int,
    column: str,
    old_value: Any,
    new_value: Any,
    problem: str,
) -> bool:
    """Mencatat perubahan nilai yang benar-benar terjadi."""
    old_json = _to_json_value(old_value)
    new_json = _to_json_value(new_value)

    if old_json == new_json:
        return False

    # Perbedaan tipe string dan angka tidak dianggap perubahan
    # apabila nilai numeriknya sama dan tidak ada satuan yang dibuang.
    if column == "qty" and not _split_quantity(old_value)[1]:
        old_number = _normalize_quantity(old_value)
        new_number = _normalize_quantity(new_value)

        if (
            old_number is not None
            and new_number is not None
            and math.isclose(
                float(old_number),
                float(new_number),
                rel_tol=0.0,
                abs_tol=1e-12,
            )
        ):
            return False

    frame = pd.DataFrame(
        [
            {
                "berkas": filename,
                "baris_excel": row_number,
                "_nilai_lama": old_json,
                "_nilai_baru": new_json,
            }
        ]
    )

    logger.record(
        "stock_import",
        frame,
        problem,
        "dinormalisasi",
        column=column,
        old_value_column="_nilai_lama",
        new_value_column="_nilai_baru",
    )

    return True


def run_stock_import_pipeline(
    content: bytes,
    filename: str,
    allow_empty_rows: bool = False,
) -> dict[str, Any]:
    """
    Membaca dan menormalisasi satu file import stok.

    Fungsi ini hanya melakukan parsing dan normalisasi.
    Tidak mengakses database maupun menerapkan aturan bisnis stok.

    ``allow_empty_rows`` dipakai saat file berisi data di sheet Pemecahan atau
    Rakit Paket: sheet pertama (Masuk Keluar) boleh kosong.
    """
    if not content:
        raise StockImportPipelineError(
            "EMPTY_FILE",
            "Berkas yang diunggah kosong.",
        )

    extension = Path(filename or "").suffix.lower()

    if extension not in SUPPORTED_EXTENSIONS:
        raise StockImportPipelineError(
            "UNSUPPORTED_FILE_TYPE",
            "Format file harus CSV, XLS, atau XLSX.",
        )

    try:
        source = _read_tabular_file(content, extension)
    except (
        OSError,
        ValueError,
        ImportError,
        UnicodeError,
        pd.errors.ParserError,
        pd.errors.EmptyDataError,
    ) as exc:
        raise StockImportPipelineError(
            "UNREADABLE_FILE",
            f"Berkas tidak dapat dibaca: {exc}",
        ) from exc

    if source.empty or source.shape[0] < 2:
        if allow_empty_rows:
            return _empty_result(filename)

        raise StockImportPipelineError(
            "EMPTY_DATA",
            "Berkas tidak memiliki baris data.",
        )

    original_headers = source.iloc[0].tolist()
    normalized_headers = [
        _normalize_header(header)
        for header in original_headers
    ]

    column_indexes, header_mapping = _resolve_columns(
        normalized_headers,
        original_headers,
    )

    logger = ChangeLogger()
    result_rows: list[dict[str, Any]] = []

    for row_index, raw_row in enumerate(
        source.iloc[1:].itertuples(index=False, name=None),
        start=2,
    ):
        raw_values = {
            column: (
                raw_row[column_indexes[column]]
                if column in column_indexes
                else ""
            )
            for column in ALL_COLUMNS
        }

        # Abaikan baris yang benar-benar kosong.
        if all(
            _is_missing(value) or _as_text(value) == ""
            for value in raw_values.values()
        ):
            continue

        row_number = row_index

        raw_date = raw_values["tanggal"]
        raw_sku = raw_values["sku"]
        raw_type = raw_values["jenis"]
        raw_quantity = raw_values["qty"]
        raw_note = raw_values["catatan"]

        errors: list[dict[str, str]] = []

        # Normalisasi tanggal.
        normalized_date = _normalize_date(raw_date)

        if normalized_date is None:
            normalized_date = _as_text(raw_date)

            errors.append(
                {
                    "field": "tanggal",
                    "code": "INVALID_DATE",
                    "message": "Tanggal kosong atau tidak dapat dikenali.",
                }
            )

        # Normalisasi kuantitas.
        normalized_quantity = _normalize_quantity(raw_quantity)

        if normalized_quantity is None:
            normalized_quantity = _as_text(raw_quantity)

            errors.append(
                {
                    "field": "qty",
                    "code": "INVALID_NUMBER",
                    "message": "Kuantitas kosong atau bukan angka yang valid.",
                }
            )

        # Normalisasi teks.
        normalized_sku = _as_text(raw_sku)
        normalized_type = _as_text(raw_type)
        normalized_note = _as_text(raw_note)

        values = {
            "tanggal": normalized_date,
            "sku": normalized_sku,
            "jenis": normalized_type,
            "qty": normalized_quantity,
            "catatan": normalized_note,
        }

        # Hitung perubahan secara lokal per baris.
        # Tidak perlu menggabungkan seluruh ChangeLogger berulang kali.
        row_change_count = 0

        row_change_count += _record_change(
            logger,
            filename,
            row_number,
            "tanggal",
            raw_date,
            normalized_date,
            "format tanggal",
        )

        row_change_count += _record_change(
            logger,
            filename,
            row_number,
            "sku",
            raw_sku,
            normalized_sku,
            "spasi teks SKU",
        )

        row_change_count += _record_change(
            logger,
            filename,
            row_number,
            "jenis",
            raw_type,
            normalized_type,
            "spasi teks jenis mutasi",
        )

        row_change_count += _record_change(
            logger,
            filename,
            row_number,
            "qty",
            raw_quantity,
            normalized_quantity,
            "format angka kuantitas",
        )

        row_change_count += _record_change(
            logger,
            filename,
            row_number,
            "catatan",
            raw_note,
            normalized_note,
            "spasi teks catatan",
        )

        result_rows.append(
            {
                "rowNumber": row_number,
                "values": values,
                "rawValues": {
                    key: _to_json_value(value)
                    for key, value in raw_values.items()
                },
                "errors": errors,
                "hasChanges": row_change_count > 0,
            }
        )

    if not result_rows and allow_empty_rows:
        return _empty_result(filename, header_mapping)

    if not result_rows:
        raise StockImportPipelineError(
            "EMPTY_DATA",
            "Berkas tidak memiliki baris data yang dapat diproses.",
        )

    # Gabungkan catatan perubahan hanya sekali setelah seluruh baris selesai.
    change_log = logger.to_frame()

    return {
        "fileName": filename,
        "headerMapping": header_mapping,
        "summary": {
            "totalRows": len(result_rows),
            "rowsWithChanges": sum(
                row["hasChanges"] for row in result_rows
            ),
            "rowsWithErrors": sum(
                bool(row["errors"]) for row in result_rows
            ),
            "changeCount": len(change_log),
        },
        "rows": result_rows,
        "changeLog": change_log.to_dict(orient="records"),
    }


def _empty_result(filename: str, header_mapping: dict[str, str] | None = None) -> dict[str, Any]:
    """Hasil tanpa baris Masuk Keluar, untuk file yang hanya berisi pemecahan atau rakit paket."""
    return {
        "fileName": filename,
        "headerMapping": header_mapping or {},
        "summary": {
            "totalRows": 0,
            "rowsWithChanges": 0,
            "rowsWithErrors": 0,
            "changeCount": 0,
        },
        "rows": [],
        "changeLog": [],
    }
