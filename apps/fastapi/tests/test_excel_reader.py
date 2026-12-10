from pathlib import Path

import pandas as pd
import pytest

from app.data_processing.core.exceptions import HeaderNotFoundError
from app.data_processing.readers.excel import read_excel_by_header


def test_reader_finds_header_and_preserves_excel_row_number(tmp_path: Path):
    path = tmp_path / "sample.xlsx"
    pd.DataFrame(
        [
            ["Judul laporan", None],
            ["Tanggal", "Nota"],
            ["2026-10-01", "N-001"],
        ]
    ).to_excel(path, header=False, index=False)
    result = read_excel_by_header(path, "nota")
    assert result.columns.tolist() == ["Tanggal", "Nota", "baris_excel", "baris_header"]
    assert result.iloc[0]["baris_excel"] == 3
    assert result.iloc[0]["baris_header"] == 2


def test_reader_raises_clear_error_when_header_missing(tmp_path: Path):
    path = tmp_path / "sample.xlsx"
    pd.DataFrame([["Judul", None], ["Tanggal", "Nomor"]]).to_excel(path, header=False, index=False)
    with pytest.raises(HeaderNotFoundError):
        read_excel_by_header(path, "nota")
