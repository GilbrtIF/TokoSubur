"""Pipeline untuk membaca dan merapikan file import metrik marketplace bulanan.

Satu file berisi metrik per produk per kanal untuk satu bulan: impresi, klik,
pesanan, rating, jumlah ulasan, dan harga tayang. Aturannya mengikuti tahap
metrik marketplace di notebook data wrangling:
- baris kosong dibuang, baris yang sama persis hanya disimpan sekali
- kanal biasanya dipilih saat import, jadi kolom Kanal di file boleh tidak ada;
  jika kolomnya ada, isinya harus sama dengan kanal yang dipilih
- nama kanal dibakukan; hanya Shopee, Tokopedia, dan TikTok Shop yang diterima
- teks produk dipetakan ke SKU dengan urutan kode, nama, nama terpotong, lalu
  mapping tersimpan; nama yang dipakai beberapa ukuran dipilih dari harga tayang
- SKU yang muncul lebih dari sekali di periode dan kanal yang sama ditolak semua
- rating kosong dibiarkan kosong

Fungsi di sini tidak membaca atau menulis database. Data pendukung (produk,
mapping, riwayat harga, metrik yang sudah tersimpan) diberikan oleh service.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
from typing import Any, Mapping

import pandas as pd

from app.analytics.pencarian import IndeksProduk
from app.data_processing.core.parsing import is_empty, normalize_text, parse_date
from app.data_processing.services.sku_mapping import SkuMapper

REQUIRED_COLUMNS = ("periode_mulai", "periode_akhir", "kanal", "produk", "impresi", "klik", "pesanan")
OPTIONAL_COLUMNS = ("rating", "jumlah_ulasan", "harga_tayang")
ALL_COLUMNS = (*REQUIRED_COLUMNS, *OPTIONAL_COLUMNS)

# Nama kolom di template ("SKU / Nama Produk", "Klik / Pengunjung", ...) setelah dinormalisasi.
ALIASES = {
    "produk": ("sku_/_nama_produk", "sku", "nama_produk"),
    "klik": ("klik_/_pengunjung",),
    "rating": ("rating_(1-5)",),
    "harga_tayang": ("harga_tayang_(rp)",),
}

KAMUS_KANAL = {
    "shopee": "Shopee",
    "tokopedia": "Tokopedia",
    "tiktokshop": "TikTok Shop",
    "tiktok": "TikTok Shop",
}

SUPPORTED_EXTENSIONS = {".csv", ".xls", ".xlsx"}
INT_MAX = 2_147_483_647


class MarketplaceMetricsPipelineError(Exception):
    """Kesalahan yang membuat seluruh file tidak bisa diproses."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class MetricReferences:
    """Data pendukung untuk memetakan produk dan mengecek metrik yang sudah ada."""

    products: pd.DataFrame                                   # kolom: sku, nama, is_sellable, harga_jual_online
    saved_mapping: Mapping[str, str] = field(default_factory=dict)   # teks salah ketik -> teks/SKU benar
    price_reference: Mapping[str, pd.Series] = field(default_factory=dict)
    existing_keys: set[tuple[str, str, str]] = field(default_factory=set)  # (periode, kanal, sku)


# ---------- bantuan baca file ----------
def _text(value: Any) -> str:
    if is_empty(value):
        return ""
    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass
    return str(value).strip()


def _json_value(value: Any) -> Any:
    if is_empty(value):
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
    return re.sub(r"\s+", "_", _text(value).lstrip("\ufeff").lower())


def _read_sheets(content: bytes, extension: str) -> dict[str | None, pd.DataFrame]:
    buffer = BytesIO(content)
    if extension == ".csv":
        frame = pd.read_csv(buffer, header=None, dtype=object, encoding="utf-8-sig",
                            keep_default_na=False, na_filter=False, skip_blank_lines=False)
        return {None: frame}
    engine = "openpyxl" if extension == ".xlsx" else "calamine"
    return pd.read_excel(buffer, sheet_name=None, header=None, dtype=object, engine=engine)


def _resolve_columns(headers: list[str], required: tuple[str, ...]) -> tuple[dict[str, int], list[str]]:
    indexes: dict[str, int] = {}
    for column in ALL_COLUMNS:
        for candidate in (column, *ALIASES.get(column, ())):
            if candidate in headers:
                indexes[column] = headers.index(candidate)
                break
    missing = [column for column in required if column not in indexes]
    return indexes, missing


def baku_kanal(value: Any) -> str | None:
    """Nama kanal baku dari teks bebas, misalnya 'tiktok shop' -> 'TikTok Shop'."""
    return KAMUS_KANAL.get(re.sub(r"\s+", "", _text(value).lower()))


# ---------- bantuan parsing nilai ----------
def _parse_period_date(value: Any) -> pd.Timestamp | None:
    if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value.strip()):
        try:
            return pd.Timestamp(datetime.strptime(value.strip(), "%Y-%m-%d"))
        except ValueError:
            return None
    parsed = parse_date(value)
    return None if pd.isna(parsed) else pd.Timestamp(parsed)


def _parse_decimal(value: Any) -> float | None:
    """Angka dengan format Indonesia: 1.234 (ribuan), 4,6 (desimal), Rp20.261."""
    if is_empty(value):
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)) or hasattr(value, "item"):
        number = float(value)
        return number if math.isfinite(number) else None
    text = str(value).strip()
    if text.lower().startswith("rp"):
        text = text[2:].strip()
    if re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?", text):
        text = text.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d{1,3}(,\d{3})+", text):
        text = text.replace(",", "")
    elif re.fullmatch(r"\d+,\d+", text):
        text = text.replace(",", ".")
    if not re.fullmatch(r"\d+(\.\d+)?", text):
        return None
    return float(text)


def _parse_count(value: Any) -> int | None:
    number = _parse_decimal(value)
    if number is None or not number.is_integer() or number > INT_MAX:
        return None
    return int(number)


def _error(field_name: str, code: str, message: str) -> dict[str, str]:
    return {"field": field_name, "code": code, "message": message}


def _parse_row(raw: dict[str, Any], chosen_channel: str | None) -> tuple[dict[str, Any], list[dict], list[dict]]:
    """Merapikan satu baris; mengembalikan nilai, error, dan peringatan."""
    errors: list[dict] = []
    warnings: list[dict] = []

    mulai = _parse_period_date(raw["periode_mulai"])
    akhir = _parse_period_date(raw["periode_akhir"])
    if mulai is None:
        errors.append(_error("periode_mulai", "INVALID_DATE", "Periode mulai kosong atau bukan tanggal."))
    if akhir is None:
        errors.append(_error("periode_akhir", "INVALID_DATE", "Periode akhir kosong atau bukan tanggal."))
    if mulai is not None and akhir is not None:
        if akhir < mulai or akhir.to_period("M") != mulai.to_period("M"):
            errors.append(_error("periode_akhir", "INVALID_PERIOD",
                                 "Periode mulai dan akhir harus di bulan yang sama, dan akhir tidak boleh sebelum mulai."))

    kunci_kanal = re.sub(r"\s+", "", _text(raw["kanal"]).lower())
    kanal = KAMUS_KANAL.get(kunci_kanal)
    if chosen_channel is not None:
        if kunci_kanal == "":
            kanal = chosen_channel
        elif kanal != chosen_channel:
            errors.append(_error("kanal", "CHANNEL_MISMATCH",
                                 f"Kanal di baris ini ({_text(raw['kanal'])}) berbeda dengan kanal yang dipilih ({chosen_channel})."))
            kanal = None
    elif kanal is None:
        if kunci_kanal == "offline":
            errors.append(_error("kanal", "NOT_MARKETPLACE", "Kanal Offline tidak punya metrik marketplace."))
        else:
            errors.append(_error("kanal", "UNKNOWN_CHANNEL", "Kanal harus Shopee, Tokopedia, atau TikTok Shop."))

    produk = _text(raw["produk"])
    if not produk:
        errors.append(_error("produk", "EMPTY_PRODUCT", "SKU / nama produk kosong."))

    angka = {}
    for kolom, label in (("impresi", "Impresi"), ("klik", "Klik"), ("pesanan", "Pesanan")):
        angka[kolom] = _parse_count(raw[kolom])
        if angka[kolom] is None:
            errors.append(_error(kolom, "INVALID_NUMBER", f"{label} wajib diisi bilangan bulat 0 atau lebih."))

    jumlah_ulasan = None
    if not is_empty(raw["jumlah_ulasan"]) and _text(raw["jumlah_ulasan"]):
        jumlah_ulasan = _parse_count(raw["jumlah_ulasan"])
        if jumlah_ulasan is None:
            errors.append(_error("jumlah_ulasan", "INVALID_NUMBER", "Jumlah ulasan harus bilangan bulat 0 atau lebih."))

    rating = None
    if _text(raw["rating"]):
        rating = _parse_decimal(raw["rating"])
        if rating is None or not 1 <= rating <= 5:
            errors.append(_error("rating", "INVALID_RATING", "Rating harus angka 1 sampai 5, atau dikosongkan."))
            rating = None
        else:
            rating = round(rating, 2)

    harga_tayang = None
    if _text(raw["harga_tayang"]):
        harga_tayang = _parse_decimal(raw["harga_tayang"])
        if harga_tayang is None:
            errors.append(_error("harga_tayang", "INVALID_NUMBER", "Harga tayang harus angka rupiah, atau dikosongkan."))

    impresi, klik, pesanan = angka["impresi"], angka["klik"], angka["pesanan"]
    if impresi is not None and klik is not None and klik > impresi:
        warnings.append(_error("klik", "CLICKS_ABOVE_IMPRESSIONS", "Klik lebih besar dari impresi; cek lagi angkanya."))
    if klik is not None and pesanan is not None and pesanan > klik:
        warnings.append(_error("pesanan", "ORDERS_ABOVE_CLICKS", "Pesanan lebih besar dari klik; cek lagi angkanya."))

    values = {
        "periode": mulai.strftime("%Y-%m") if mulai is not None else None,
        "periode_mulai": mulai.strftime("%Y-%m-%d") if mulai is not None else None,
        "periode_akhir": akhir.strftime("%Y-%m-%d") if akhir is not None else None,
        "kanal": kanal,
        "produk": produk,
        "impresi": impresi,
        "klik": klik,
        "pesanan": pesanan,
        "rating": rating,
        "jumlah_ulasan": jumlah_ulasan,
        "harga_tayang": harga_tayang,
    }
    return values, errors, warnings


# ---------- pipeline utama ----------
def run_marketplace_metrics_pipeline(
    content: bytes,
    filename: str,
    references: MetricReferences,
    channel: str | None = None,
) -> dict[str, Any]:
    """Memproses satu file metrik.

    ``channel`` = kanal yang dipilih saat import (Shopee, Tokopedia, atau TikTok Shop).
    Jika diisi, kolom Kanal di file tidak wajib, dan sheet yang namanya kanal lain dilewati.
    Jika kosong, kolom Kanal wajib ada di file.
    """
    chosen_channel = None
    if channel is not None and _text(channel):
        chosen_channel = baku_kanal(channel)
        if chosen_channel is None:
            raise MarketplaceMetricsPipelineError(
                "INVALID_CHANNEL", "Kanal import harus Shopee, Tokopedia, atau TikTok Shop.")
    required = tuple(c for c in REQUIRED_COLUMNS if not (chosen_channel and c == "kanal"))

    if not content:
        raise MarketplaceMetricsPipelineError("EMPTY_FILE", "Berkas yang diunggah kosong.")

    extension = Path(filename or "").suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise MarketplaceMetricsPipelineError("UNSUPPORTED_FILE_TYPE", "Format file harus CSV, XLS, atau XLSX.")

    try:
        sheets = _read_sheets(content, extension)
    except (OSError, ValueError, ImportError, UnicodeError,
            pd.errors.ParserError, pd.errors.EmptyDataError) as exc:
        raise MarketplaceMetricsPipelineError("UNREADABLE_FILE", f"Berkas tidak dapat dibaca: {exc}") from exc

    # 1. Kumpulkan baris dari setiap sheet yang punya kolom metrik (sheet Petunjuk dilewati).
    rows: list[dict[str, Any]] = []
    skipped_sheets: list[str | None] = []
    for sheet_name, frame in sheets.items():
        if frame.empty or frame.shape[0] < 1:
            continue
        if chosen_channel and sheet_name is not None:
            kanal_sheet = baku_kanal(sheet_name)
            if kanal_sheet is not None and kanal_sheet != chosen_channel:
                # File lama berisi sheet per kanal: hanya sheet kanal yang dipilih yang diproses.
                skipped_sheets.append(sheet_name)
                continue
        headers = [_normalize_header(value) for value in frame.iloc[0].tolist()]
        indexes, missing = _resolve_columns(headers, required)
        if len(missing) == len(required):
            # Sheet tanpa satu pun kolom metrik, misalnya sheet Petunjuk.
            skipped_sheets.append(sheet_name)
            continue
        if missing:
            lokasi = f" di sheet {sheet_name}" if sheet_name is not None else ""
            pesan = f"Kolom wajib tidak ditemukan{lokasi}: {', '.join(missing)}."
            if missing == ["kanal"]:
                pesan += " Pilih kanal saat import, atau tambahkan kolom Kanal di file."
            raise MarketplaceMetricsPipelineError("MISSING_REQUIRED_COLUMNS", pesan)
        berkas = f"{filename}[{sheet_name}]" if sheet_name is not None else filename
        for position, raw_row in enumerate(frame.iloc[1:].itertuples(index=False, name=None), start=2):
            raw = {column: (raw_row[indexes[column]] if column in indexes else "") for column in ALL_COLUMNS}
            if all(_text(value) == "" for value in raw.values()):
                continue
            rows.append({"sheet": sheet_name, "rowNumber": position, "berkas": berkas[:200], "raw": raw})

    if not rows:
        if not any(sheet not in skipped_sheets for sheet, frame in sheets.items() if not frame.empty):
            raise MarketplaceMetricsPipelineError(
                "MISSING_REQUIRED_COLUMNS", f"Kolom wajib tidak ditemukan: {', '.join(required)}")
        raise MarketplaceMetricsPipelineError("EMPTY_DATA", "Berkas tidak memiliki baris metrik yang dapat diproses.")

    # 2. Baris yang sama persis (semua kolom identik) hanya disimpan sekali.
    first_seen: dict[tuple, dict] = {}
    for row in rows:
        signature = tuple(_text(row["raw"][column]) for column in ALL_COLUMNS)
        if signature in first_seen:
            first = first_seen[signature]
            row["exactDuplicateOf"] = f"{first['sheet'] or 'CSV'} baris {first['rowNumber']}"
        else:
            first_seen[signature] = row

    # 3. Rapikan nilai setiap baris.
    for row in rows:
        row["values"], row["errors"], row["warnings"] = _parse_row(row["raw"], chosen_channel)

    # 4. Petakan teks produk ke SKU dengan aturan yang sama seperti di notebook wrangling.
    mapper = SkuMapper(references.products[["sku", "nama"]], saved_mapping=dict(references.saved_mapping))
    frame = pd.DataFrame({
        "produk": [row["values"]["produk"] for row in rows],
        "harga_tayang": [row["values"]["harga_tayang"] for row in rows],
        "periode_mulai": pd.to_datetime([row["values"]["periode_mulai"] for row in rows]),
    })
    frame["harga_tayang"] = pd.to_numeric(frame["harga_tayang"], errors="coerce")
    frame["alasan_ditolak"] = None
    frame = mapper.map_dataframe(frame, "produk")
    harga_master = dict(zip(references.products["sku"], pd.to_numeric(references.products["harga_jual_online"], errors="coerce")))
    frame = mapper.determine_variants(frame, price_column="harga_tayang", date_column="periode_mulai",
                                      price_reference=references.price_reference, master_prices=harga_master)

    nama_produk = references.products.set_index("sku")["nama"]
    indeks_saran: IndeksProduk | None = None
    for row, hasil in zip(rows, frame.itertuples(index=False)):
        row["suggestions"] = []
        if not row["values"]["produk"]:
            row["values"].update(sku=None, nama_produk=None, aturan_sku=None, sku_inferred=False)
            continue
        if hasil.sku is not None and pd.isna(hasil.alasan_ditolak):
            row["values"].update(sku=hasil.sku, nama_produk=nama_produk.get(hasil.sku),
                                 aturan_sku=hasil.aturan_sku, sku_inferred=bool(hasil.sku_inferred))
            continue
        row["values"].update(sku=None, nama_produk=None, aturan_sku=hasil.aturan_sku, sku_inferred=False)
        if hasil.status_cocok == "ganda":
            kandidat = ", ".join(hasil.kandidat)
            row["errors"].append(_error("produk", "AMBIGUOUS_PRODUCT",
                                        f"Nama dipakai beberapa SKU ({kandidat}) dan harga tayang tidak menentukan satu ukuran. "
                                        "Tulis kode SKU-nya langsung."))
            row["suggestions"] = [{"sku": sku, "nama": nama_produk.get(sku), "skor": None} for sku in hasil.kandidat]
        else:
            if indeks_saran is None:
                products = references.products
                indeks_saran = IndeksProduk(products[products["is_sellable"].astype(bool)])
            row["errors"].append(_error("produk", "UNKNOWN_PRODUCT",
                                        "SKU / nama produk tidak ditemukan di katalog maupun mapping tersimpan."))
            row["suggestions"] = indeks_saran.saran(row["values"]["produk"])

    # 5. SKU yang muncul lebih dari sekali di periode dan kanal yang sama ditolak semua,
    #    karena tidak jelas angka mana yang benar.
    keys: dict[tuple, list[dict]] = {}
    for row in rows:
        values = row["values"]
        if row.get("exactDuplicateOf") or row["errors"] or not values["sku"]:
            continue
        keys.setdefault((values["periode"], values["kanal"], values["sku"]), []).append(row)
    for group in keys.values():
        if len(group) < 2:
            continue
        lokasi = ", ".join(f"{r['sheet'] or 'CSV'} baris {r['rowNumber']}" for r in group)
        for row in group:
            row["errors"].append(_error("produk", "DUPLICATE_IN_FILE",
                                        f"SKU muncul lebih dari sekali di periode dan kanal yang sama ({lokasi})."))

    # 6. Tentukan status akhir setiap baris.
    result_rows = []
    change_log = []
    for row in rows:
        values = row["values"]
        key = (values["periode"], values["kanal"], values["sku"])
        if row.get("exactDuplicateOf"):
            status, reason = "duplicate", f"Sama persis dengan {row['exactDuplicateOf']}; baris ini dilewati."
        elif row["errors"]:
            status, reason = "invalid", row["errors"][0]["message"]
        elif key in references.existing_keys:
            status, reason = "duplicate", "Metrik periode, kanal, dan SKU ini sudah tersimpan."
        else:
            status, reason = "valid", None

        values["berkas"] = row["berkas"]
        values["baris_excel"] = row["rowNumber"]

        if status == "valid":
            kanal_asli = _text(row["raw"]["kanal"])
            if kanal_asli and kanal_asli != values["kanal"]:
                change_log.append(_log(row, "kanal", "nama kanal tidak baku", "dibakukan", kanal_asli, values["kanal"]))
            if values["aturan_sku"] != "kode":
                change_log.append(_log(row, "sku", f"pemetaan SKU ({values['aturan_sku']})",
                                       "dipetakan dari harga" if values["sku_inferred"] else "dipetakan otomatis",
                                       values["produk"], values["sku"]))

        result_rows.append({
            "sheet": row["sheet"],
            "rowNumber": row["rowNumber"],
            "status": status,
            "reason": reason,
            "values": values,
            "rawValues": {column: _json_value(value) for column, value in row["raw"].items()},
            "errors": row["errors"],
            "warnings": row["warnings"],
            "suggestions": row["suggestions"],
        })

    valid_rows = [row for row in result_rows if row["status"] == "valid"]
    return {
        "fileName": filename,
        "channel": chosen_channel,
        "sheets": sorted({str(row["sheet"]) for row in result_rows if row["sheet"] is not None}),
        "skippedSheets": [str(sheet) for sheet in skipped_sheets],
        "summary": {
            "totalRows": len(result_rows),
            "valid": len(valid_rows),
            "invalid": sum(row["status"] == "invalid" for row in result_rows),
            "duplicate": sum(row["status"] == "duplicate" for row in result_rows),
            "rowsWithWarnings": sum(bool(row["warnings"]) for row in result_rows),
            "periods": sorted({row["values"]["periode"] for row in valid_rows}),
            "channels": sorted({row["values"]["kanal"] for row in valid_rows}),
        },
        "rows": result_rows,
        "changeLog": change_log,
    }


def _log(row: dict, column: str, problem: str, action: str, old: Any, new: Any) -> dict[str, Any]:
    return {
        "tahap": "metrik_marketplace",
        "berkas": row["berkas"],
        "baris_excel": row["rowNumber"],
        "kolom": column,
        "masalah": problem,
        "tindakan": action,
        "nilai_lama": old,
        "nilai_baru": new,
    }
