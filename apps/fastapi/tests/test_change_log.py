import pandas as pd

from app.data_processing.services.change_log import ChangeLogger


def test_change_logger_empty_and_stage_summary():
    logger = ChangeLogger()
    assert logger.to_frame().empty
    rows = pd.DataFrame(
        {
            "berkas": ["source.xlsx", "source.xlsx"],
            "baris_excel": [2, 3],
            "old": ["x", "y"],
            "new": ["X", "Y"],
        }
    )
    logger.record(
        "offline",
        rows.iloc[[0]],
        "format teks",
        "diperbaiki",
        column="sku",
        old_value_column="old",
        new_value_column="new",
    )
    logger.record("offline", rows.iloc[[1]], "baris duplikat", "dibuang")
    clean = pd.DataFrame({"sku": ["A"]})
    rejected = pd.DataFrame(columns=["sku"])
    summary = logger.summarize_stage("offline", 2, clean, rejected)
    assert summary["baris_dibuang"] == 1
    assert summary["seimbang"] is True
    assert len(logger.for_stage("offline")) == 2


def test_reject_rows_does_not_overwrite_first_reason():
    frame = pd.DataFrame({"sku": [None, "A"], "alasan_ditolak": [None, "sudah ditolak"]})
    condition = pd.Series([True, True])
    newly_rejected = ChangeLogger.reject_rows(frame, condition, "SKU tidak dikenal")
    assert newly_rejected.tolist() == [True, False]
    assert frame.loc[0, "alasan_ditolak"] == "SKU tidak dikenal"
    assert frame.loc[1, "alasan_ditolak"] == "sudah ditolak"
