"""Parser functions ported from notebooks/01_data_wrangling.ipynb.

The functions intentionally preserve the notebook's Indonesian date and number
formats. Percent parsing is opt-in because the notebook used different parsing
rules for offline and online sources.
"""

from __future__ import annotations

import math
import re
from datetime import date, datetime
from typing import Any

import numpy as np
import pandas as pd

BULAN_ID: dict[str, int] = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "mei": 5,
    "jun": 6,
    "jul": 7,
    "agu": 8,
    "sep": 9,
    "okt": 10,
    "nov": 11,
    "des": 12,
}


def is_empty(value: Any) -> bool:
    """Match the notebook's empty-cell rule: None, NaN, NaT, or blank text."""
    if value is None or value is pd.NaT:
        return True
    if isinstance(value, (float, np.floating)) and np.isnan(value):
        return True
    return isinstance(value, str) and value.strip() == ""


def normalize_text(value: Any) -> str:
    """Lowercase and collapse whitespace, preserving punctuation and tokens."""
    if is_empty(value):
        return ""
    return re.sub(r"\s+", " ", str(value).strip().lower())


def parse_date(value: Any) -> pd.Timestamp | pd.NaT:
    """Parse known source date formats without guessing unknown formats.

    Supported formats mirror the notebook: Excel/date objects, ``12 Jan 2025``,
    ``2024/12/05``, ``05/11/2023`` and ``1-11-23`` (day-first for slash/dash).
    Invalid calendar dates return ``NaT`` rather than interrupting a batch.
    """
    if is_empty(value):
        return pd.NaT

    if isinstance(value, (pd.Timestamp, datetime, date)) or hasattr(value, "year"):
        try:
            return pd.Timestamp(value).normalize()
        except (TypeError, ValueError, OverflowError):
            return pd.NaT

    text = str(value).strip()
    match = re.fullmatch(r"(\d{1,2}) ([A-Za-z]{3}) (\d{4})", text)
    if match and match[2].lower() in BULAN_ID:
        try:
            return pd.Timestamp(int(match[3]), BULAN_ID[match[2].lower()], int(match[1]))
        except ValueError:
            return pd.NaT

    match = re.fullmatch(r"(\d{4})/(\d{1,2})/(\d{1,2})", text)
    if match:
        try:
            return pd.Timestamp(int(match[1]), int(match[2]), int(match[3]))
        except ValueError:
            return pd.NaT

    match = re.fullmatch(r"(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})", text)
    if match:
        year = int(match[3]) + 2000 if len(match[3]) == 2 else int(match[3])
        try:
            return pd.Timestamp(year, int(match[2]), int(match[1]))
        except ValueError:
            return pd.NaT

    return pd.NaT


def parse_number(value: Any, *, allow_percent: bool = False) -> float:
    """Parse numeric values used in source files.

    ``allow_percent=False`` mirrors the offline parser. Set it to ``True`` for
    online marketplace fields such as ``12%``; this mirrors the later online
    parser in the notebook.
    """
    if is_empty(value):
        return np.nan
    if isinstance(value, (int, float, np.integer, np.floating)):
        return float(value)

    text = str(value).strip()
    if allow_percent and text.endswith("%"):
        try:
            return float(text[:-1].replace(",", ".")) / 100
        except ValueError:
            return np.nan
    if text.lower().startswith("rp"):
        digits = re.sub(r"[^\d]", "", text)
        return float(digits) if digits else np.nan
    if re.fullmatch(r"-?\d{1,3}(,\d{3})+", text):
        return float(text.replace(",", ""))
    try:
        return float(text)
    except ValueError:
        return np.nan


EXCEL_EPOCH = pd.Timestamp("1899-12-30")
EXCEL_SERIAL_MIN = 20_000   # 4 Okt 1954
EXCEL_SERIAL_MAX = 80_000   # 2 Jan 2119


def parse_excel_serial_date(value: Any) -> pd.Timestamp | pd.NaT:
    """Tanggal Excel yang tersimpan sebagai nomor seri, misalnya 46327 -> 2026-11-01.

    Nomor seri muncul ketika file Excel dibaca ulang lalu ditulis lagi oleh alat lain
    tanpa format tanggal. Hanya angka di rentang 20000-80000 (tahun 1954-2119) yang
    dianggap tanggal, supaya angka biasa tidak salah terbaca.
    """
    if isinstance(value, bool) or is_empty(value):
        return pd.NaT
    if isinstance(value, str):
        text = value.strip()
        if not re.fullmatch(r"\d{5}(\.0+)?", text):
            return pd.NaT
        value = float(text)
    if not isinstance(value, (int, float, np.integer, np.floating)):
        return pd.NaT
    number = float(value)
    if not math.isfinite(number) or not number.is_integer():
        return pd.NaT
    if not EXCEL_SERIAL_MIN <= number <= EXCEL_SERIAL_MAX:
        return pd.NaT
    return EXCEL_EPOCH + pd.Timedelta(days=int(number))


def parse_quantity(value: Any) -> tuple[float, str]:
    """Parse a numeric quantity and optional alphabetic unit.

    Examples: ``'20 pcs' -> (20.0, 'pcs')`` and ``'50.0 kg' -> (50.0, 'kg')``.
    """
    if is_empty(value):
        return np.nan, ""
    if isinstance(value, (int, float, np.integer, np.floating)):
        return float(value), ""
    match = re.fullmatch(r"\s*(-?\d+(?:\.\d+)?)\s*([A-Za-z]*)\s*", str(value))
    if not match:
        return np.nan, ""
    return float(match[1]), match[2].lower()


def strip_listing_suffix(value: Any, suffixes: tuple[str, ...] | list[str]) -> str:
    """Remove known marketplace listing suffixes after text normalization."""
    text = normalize_text(value)
    for suffix in suffixes:
        text = text.removesuffix(suffix).strip()
    return text
