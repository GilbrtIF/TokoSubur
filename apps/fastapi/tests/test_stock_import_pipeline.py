
from __future__ import annotations

from datetime import date
from io import BytesIO

import pandas as pd
import pytest

from app.data_processing.pipelines.stock_import_pipeline import (
    StockImportPipelineError,
    run_stock_import_pipeline,
)


def test_csv_normalizes_rows_and_preserves_invalid_data():
    content = b"""tanggal,sku,jenis,qty,keterangan
2026-12-01, UREA50KG , restok ,10, Restok gudang
32/99/2026,UREA50KG,retur,5, Tanggal tidak valid
2026-12-02,ABC001,rusak,abc,Qty tidak valid
"""

    result = run_stock_import_pipeline(
        content=content,
        filename="test_import_stok.csv",
    )

    assert result["summary"] == {
        "totalRows": 3,
        "rowsWithChanges": 2,
        "rowsWithErrors": 2,
        "changeCount": 4,
    }

    first, second, third = result["rows"]

    assert first["rowNumber"] == 2
    assert first["values"]["tanggal"] == "2026-12-01"
    assert first["values"]["sku"] == "UREA50KG"
    assert first["values"]["qty"] == 10
    assert first["errors"] == []

    assert second["rowNumber"] == 3
    assert second["errors"][0]["code"] == "INVALID_DATE"

    assert third["rowNumber"] == 4
    assert third["errors"][0]["code"] == "INVALID_NUMBER"

    # Nilai sumber harus tetap dipertahankan.
    assert first["rawValues"]["sku"] == " UREA50KG "


def test_xlsx_reads_first_sheet_and_normalizes_excel_dates():
    rows = [
        {
            "tanggal": date(2026, 12, 1),
            "sku": " UREA50KG ",
            "jenis": " restok ",
            "qty": 10,
            "keterangan": " Restok gudang ",
        },
        {
            "tanggal": "32/99/2026",
            "sku": "UREA50KG",
            "jenis": "retur",
            "qty": 5,
            "keterangan": " Tanggal tidak valid ",
        },
        {
            "tanggal": date(2026, 12, 2),
            "sku": "ABC001",
            "jenis": "rusak",
            "qty": "abc",
            "keterangan": "Qty tidak valid",
        },
    ]

    buffer = BytesIO()

    with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
        pd.DataFrame(rows).to_excel(
            writer,
            sheet_name="Import Stok",
            index=False,
        )

        pd.DataFrame(
            [
                {
                    "tanggal": "2026-12-04",
                    "sku": "SHEETKEDUA",
                    "jenis": "restok",
                    "qty": 100,
                }
            ]
        ).to_excel(
            writer,
            sheet_name="Sheet Kedua",
            index=False,
        )

    result = run_stock_import_pipeline(
        content=buffer.getvalue(),
        filename="test_import_stok.xlsx",
    )

    assert result["summary"]["totalRows"] == 3
    assert result["summary"]["rowsWithErrors"] == 2
    assert result["rows"][0]["values"]["tanggal"] == "2026-12-01"

    assert "SHEETKEDUA" not in [
        row["values"]["sku"] for row in result["rows"]
    ]


def test_header_alias_is_recognized():
    content = (
        b"Tanggal,SKU,Jenis,Qty,Ref\n"
        b"2026-12-01,UREA50KG,restok,10,Referensi\n"
    )

    result = run_stock_import_pipeline(
        content=content,
        filename="alias.csv",
    )

    assert result["headerMapping"]["catatan"] == "Ref"
    assert result["rows"][0]["values"]["catatan"] == "Referensi"


def test_missing_required_columns_raise_error():
    content = b"tanggal,sku,qty\n2026-12-01,UREA50KG,10\n"

    with pytest.raises(StockImportPipelineError) as exc:
        run_stock_import_pipeline(content, "incomplete.csv")

    assert exc.value.code == "MISSING_REQUIRED_COLUMNS"


def test_empty_file_is_rejected():
    with pytest.raises(StockImportPipelineError) as exc:
        run_stock_import_pipeline(b"", "empty.csv")

    assert exc.value.code == "EMPTY_FILE"


def test_header_without_data_is_rejected():
    with pytest.raises(StockImportPipelineError) as exc:
        run_stock_import_pipeline(
            b"tanggal,sku,jenis,qty\n",
            "no_data.csv",
        )

    assert exc.value.code == "EMPTY_DATA"


def test_unsupported_file_extension_is_rejected():
    with pytest.raises(StockImportPipelineError) as exc:
        run_stock_import_pipeline(
            b"some data",
            "import.txt",
        )

    assert exc.value.code == "UNSUPPORTED_FILE_TYPE"
