"""Excel readers extracted from the Gathering section of the wrangling notebook."""

from __future__ import annotations

from pathlib import Path
from typing import Mapping

import pandas as pd

from app.data_processing.core.exceptions import HeaderNotFoundError
from app.data_processing.core.parsing import is_empty


def read_excel_by_header(
    path: str | Path,
    keyword: str,
    *,
    sheet: int | str = 0,
) -> pd.DataFrame:
    """Read a sheet as object values and locate the header row by a marker.

    Source row numbers are retained in ``baris_excel`` and the detected header
    row is retained in ``baris_header`` as in the original notebook.
    """
    file_path = Path(path)
    try:
        raw = pd.read_excel(file_path, sheet_name=sheet, header=None, dtype=object)
    except (OSError, ValueError, ImportError) as exc:
        raise ValueError(f"Gagal membaca file Excel '{file_path}': {exc}") from exc

    marker = keyword.strip().lower()
    header_index: int | None = None
    for index in range(len(raw)):
        row_text = " ".join(str(value) for value in raw.iloc[index] if not is_empty(value)).lower()
        if marker in row_text:
            header_index = index
            break

    if header_index is None:
        raise HeaderNotFoundError(
            f"Header marker '{keyword}' tidak ditemukan pada file '{file_path.name}', sheet '{sheet}'."
        )

    header_values = [str(value).strip() for value in raw.iloc[header_index]]
    frame = raw.iloc[header_index + 1 :].copy()
    frame.columns = header_values
    frame["baris_excel"] = frame.index + 1
    frame["baris_header"] = header_index + 1
    return frame.reset_index(drop=True)


def read_all_sheets(
    path: str | Path,
    keyword: str,
    column_mapping: Mapping[str, str],
) -> tuple[pd.DataFrame, dict[str, list[str]]]:
    """Read all workbook sheets, normalize headers, and retain source metadata."""
    file_path = Path(path)
    try:
        workbook = pd.ExcelFile(file_path)
    except (OSError, ValueError, ImportError) as exc:
        raise ValueError(f"Gagal membuka workbook '{file_path}': {exc}") from exc

    parts: list[pd.DataFrame] = []
    original_columns: dict[str, list[str]] = {}
    for sheet_name in workbook.sheet_names:
        frame = read_excel_by_header(file_path, keyword, sheet=sheet_name)
        original_columns[sheet_name] = [
            column for column in frame.columns if column not in ("baris_excel", "baris_header")
        ]
        frame = frame.rename(
            columns=lambda column: column_mapping.get(
                str(column).lower(), column_mapping.get(str(column), column)
            )
        )
        frame["sheet"] = sheet_name
        frame["berkas"] = f"{file_path.name}[{sheet_name}]"
        parts.append(frame)

    if not parts:
        return pd.DataFrame(), original_columns
    return pd.concat(parts, ignore_index=True), original_columns
