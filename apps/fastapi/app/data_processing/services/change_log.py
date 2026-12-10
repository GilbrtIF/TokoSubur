"""Instance-based change logging; replaces notebook-level global daftar_log."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pandas as pd

LOG_COLUMNS = [
    "tahap",
    "berkas",
    "baris_excel",
    "kolom",
    "masalah",
    "tindakan",
    "nilai_lama",
    "nilai_baru",
]


@dataclass
class ChangeLogger:
    """Collect auditable row-level decisions for one processing request."""

    _entries: list[pd.DataFrame] = field(default_factory=list)

    def record(
        self,
        stage: str,
        rows: pd.DataFrame,
        problem: str,
        action: str,
        *,
        column: str | None = None,
        old_value_column: str | None = None,
        new_value_column: str | None = None,
    ) -> None:
        if rows.empty:
            return
        required = {"berkas", "baris_excel"}
        missing = required.difference(rows.columns)
        if missing:
            raise KeyError(f"Kolom metadata log tidak tersedia: {sorted(missing)}")
        for value_column in (old_value_column, new_value_column):
            if value_column and value_column not in rows.columns:
                raise KeyError(f"Kolom log '{value_column}' tidak tersedia.")

        self._entries.append(
            pd.DataFrame(
                {
                    "tahap": stage,
                    "berkas": rows["berkas"].to_numpy(),
                    "baris_excel": rows["baris_excel"].to_numpy(),
                    "kolom": column,
                    "masalah": problem,
                    "tindakan": action,
                    "nilai_lama": (
                        rows[old_value_column].astype(str).where(rows[old_value_column].notna(), "").to_numpy()
                        if old_value_column
                        else None
                    ),
                    "nilai_baru": (
                        rows[new_value_column].astype(str).where(rows[new_value_column].notna(), "").to_numpy()
                        if new_value_column
                        else None
                    ),
                }
            )
        )

    @staticmethod
    def reject_rows(frame: pd.DataFrame, condition: pd.Series, reason: str) -> pd.Series:
        """Mark rejected rows without overwriting the first recorded rejection reason."""
        if "alasan_ditolak" not in frame.columns:
            frame["alasan_ditolak"] = pd.NA
        newly_rejected = condition & frame["alasan_ditolak"].isna()
        frame.loc[newly_rejected, "alasan_ditolak"] = reason
        return newly_rejected

    def to_frame(self) -> pd.DataFrame:
        if not self._entries:
            return pd.DataFrame(columns=LOG_COLUMNS)
        return pd.concat(self._entries, ignore_index=True).reindex(columns=LOG_COLUMNS)

    def for_stage(self, stage: str) -> pd.DataFrame:
        frame = self.to_frame()
        return frame.loc[frame["tahap"] == stage].reset_index(drop=True)

    def summarize_stage(
        self,
        stage: str,
        rows_received: int,
        clean_rows: pd.DataFrame,
        rejected_rows: pd.DataFrame,
    ) -> dict[str, Any]:
        log = self.for_stage(stage)
        dropped = int(log["tindakan"].fillna("").str.startswith("dibuang").sum())
        balanced = rows_received == len(clean_rows) + len(rejected_rows) + dropped
        grouped = (
            log.groupby(["masalah", "tindakan"], dropna=False)
            .size()
            .rename("jumlah_baris")
            .reset_index()
            .sort_values("jumlah_baris", ascending=False)
            .reset_index(drop=True)
        )
        return {
            "tahap": stage,
            "baris_masuk": rows_received,
            "baris_bersih": len(clean_rows),
            "baris_ditolak": len(rejected_rows),
            "baris_dibuang": dropped,
            "seimbang": balanced,
            "rincian": grouped,
        }
