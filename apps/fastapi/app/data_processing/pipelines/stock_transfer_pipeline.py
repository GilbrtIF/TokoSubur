"""Pipeline untuk sheet Pemecahan dan Rakit Paket pada template import stok.

Kedua sheet ini tidak menambah atau mengurangi stok toko secara keseluruhan,
tetapi memindahkan stok dari satu SKU ke SKU lain:
- Pemecahan: barang induk (misalnya karung UREA50KG) dibuka lalu dikemas ulang
  menjadi kemasan kecil (UREA). Stok induk berkurang, stok kemasan bertambah.
- Rakit Paket: beberapa produk digabung menjadi paket. Stok setiap komponen
  berkurang, stok paket bertambah.

Aturan pengecekannya mengikuti tahap pemecahan dan rakit paket di notebook data
wrangling. Fungsi di sini tidak membaca atau menulis database: data produk dan
komponen paket diberikan oleh service, dan hasilnya berupa rencana mutasi stok
yang nanti diperiksa saldonya lalu disimpan oleh Express.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
from typing import Any

import pandas as pd

from app.data_processing.core.parsing import (
    is_empty,
    normalize_text,
    parse_date,
    parse_excel_serial_date,
    parse_quantity,
)
from app.data_processing.services.sku_mapping import adjacent_transposition, similarity_score

SPLIT_SHEET = "Pemecahan"
ASSEMBLY_SHEET = "Rakit Paket"

SPLIT_COLUMNS = {
    "tanggal": ("tanggal",),
    "barang_induk": ("barang_induk",),
    "bahan_dipakai": ("bahan_dipakai_(kg)", "bahan_dipakai"),
    "sku_hasil": ("sku_hasil",),
    "jumlah_kemasan": ("jumlah_kemasan",),
    "catatan": ("catatan", "keterangan"),
}
SPLIT_REQUIRED = ("tanggal", "barang_induk", "sku_hasil", "jumlah_kemasan")

ASSEMBLY_COLUMNS = {
    "tanggal": ("tanggal",),
    "sku_paket": ("sku_paket",),
    "jumlah_paket": ("jumlah_paket_jadi", "jumlah_paket"),
    "catatan": ("catatan", "keterangan"),
}
ASSEMBLY_REQUIRED = ("tanggal", "sku_paket", "jumlah_paket")


class StockTransferPipelineError(Exception):
    """Kesalahan yang membuat sheet Pemecahan atau Rakit Paket tidak bisa diproses."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class TransferReferences:
    """Data master yang dibutuhkan untuk menyusun mutasi pemecahan dan rakit paket."""

    products: pd.DataFrame           # sku, nama, sku_induk, faktor_ke_induk, nama_induk, is_induk_pemecahan, is_bundle, isi_per_pembelian
    bundle_components: pd.DataFrame  # sku_paket, sku_komponen, qty_komponen_per_paket


# ---------- bantuan umum ----------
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
    if _text(value) == "":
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
    return re.sub(r"\s+", "_", _text(value).lstrip("﻿").lower())


def _key(value: Any) -> str:
    """Kunci pencocokan nama: huruf kecil, tanda baca jadi spasi."""
    return re.sub(r"[^a-z0-9]+", " ", normalize_text(value)).strip()


def _code(value: Any) -> str:
    """Kunci pencocokan kode SKU: huruf besar tanpa spasi."""
    return re.sub(r"\s+", "", _text(value)).upper()


def _number(value: Any) -> float:
    return round(float(value), 2)


def _clean_number(value: float) -> int | float:
    return int(value) if float(value).is_integer() else value


def _normalize_date(value: Any) -> str | None:
    if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value.strip()):
        try:
            return datetime.strptime(value.strip(), "%Y-%m-%d").strftime("%Y-%m-%d")
        except ValueError:
            return None
    serial = parse_excel_serial_date(value)
    if not pd.isna(serial):
        return serial.strftime("%Y-%m-%d")
    parsed = parse_date(value)
    if parsed is None or pd.isna(parsed):
        return None
    return pd.Timestamp(parsed).strftime("%Y-%m-%d")


def _parse_amount(value: Any) -> tuple[float | None, str]:
    """Angka dan satuannya, misalnya '2 bks' -> (2.0, 'bks') dan '1,5 kg' -> (1.5, 'kg')."""
    if isinstance(value, str):
        value = value.replace(",", ".")
    number, unit = parse_quantity(value)
    if number is None or (isinstance(number, float) and math.isnan(number)):
        return None, ""
    return float(number), unit


def _issue(field: str, code: str, message: str) -> dict[str, str]:
    return {"field": field, "code": code, "message": message}


def _narrow_candidate(text: Any, candidates: list[str]) -> tuple[str | None, str | None]:
    """Memilih kode dari daftar kandidat sempit untuk kode yang salah ketik.

    Diterima jika hanya beda tukar dua huruf bersebelahan dengan tepat satu kandidat,
    atau skor kemiripan kandidat terbaik >= 0,5 dan unggul >= 0,1 dari kandidat kedua
    (atau hanya ada satu kandidat).
    """
    teks = _key(text).replace(" ", "")
    if not teks or not candidates:
        return None, None
    tukar = [k for k in candidates if adjacent_transposition(teks, k.lower())]
    if len(tukar) == 1:
        return tukar[0], "kandidat sempit (huruf tertukar)"
    skor = sorted(((similarity_score(teks, k.lower()), k) for k in candidates), reverse=True)
    kedua = skor[1][0] if len(skor) > 1 else 0
    if skor[0][0] >= 0.5 and skor[0][0] - kedua >= 0.1:
        return skor[0][1], f"kandidat sempit (skor {skor[0][0]:.2f})"
    return None, None


# ---------- membaca sheet ----------
def read_transfer_sheets(content: bytes, filename: str) -> dict[str, pd.DataFrame]:
    """Mengambil sheet Pemecahan dan Rakit Paket yang berisi data.

    File CSV, file yang tidak bisa dibaca, dan sheet yang hanya berisi judul kolom
    menghasilkan kamus kosong, sehingga import Masuk Keluar tetap berjalan seperti biasa.
    """
    extension = Path(filename or "").suffix.lower()
    if extension not in {".xlsx", ".xls"}:
        return {}
    engine = "openpyxl" if extension == ".xlsx" else "calamine"
    try:
        sheets = pd.read_excel(BytesIO(content), sheet_name=None, header=None, dtype=object, engine=engine)
    except (OSError, ValueError, ImportError):
        return {}
    wanted = {_key(SPLIT_SHEET): SPLIT_SHEET, _key(ASSEMBLY_SHEET): ASSEMBLY_SHEET}
    found: dict[str, pd.DataFrame] = {}
    for name, frame in sheets.items():
        canonical = wanted.get(_key(name))
        if canonical is None or frame.shape[0] < 2:
            continue
        body = frame.iloc[1:]
        if body.map(lambda v: _text(v) != "").to_numpy().any():
            found[canonical] = frame
    return found


def _rows(frame: pd.DataFrame, sheet: str, columns: dict, required: tuple, filename: str) -> list[dict]:
    headers = [_normalize_header(v) for v in frame.iloc[0].tolist()]
    indexes = {}
    for canonical, aliases in columns.items():
        for alias in aliases:
            if alias in headers:
                indexes[canonical] = headers.index(alias)
                break
    missing = [c for c in required if c not in indexes]
    if missing:
        raise StockTransferPipelineError(
            "MISSING_REQUIRED_COLUMNS",
            f"Kolom wajib tidak ditemukan di sheet {sheet}: {', '.join(missing)}",
        )
    rows = []
    for position, raw_row in enumerate(frame.iloc[1:].itertuples(index=False, name=None), start=2):
        raw = {c: (raw_row[indexes[c]] if c in indexes else "") for c in columns}
        if all(_text(v) == "" for v in raw.values()):
            continue
        rows.append({"sheet": sheet, "rowNumber": position, "berkas": f"{filename}[{sheet}]"[:200], "raw": raw})
    return rows


# ---------- sheet Pemecahan ----------
def _process_split(rows: list[dict], refs: TransferReferences, log: list[dict]) -> list[dict]:
    products = refs.products
    info = products.set_index("sku")
    induk = products[products["is_induk_pemecahan"].astype(bool)]

    # Barang Induk dikenali dari nama induk, nama produk, atau kode SKU induk.
    induk_by_key: dict[str, str] = {}
    for row in induk.itertuples(index=False):
        for text in (row.nama_induk, row.nama, row.sku):
            if _text(text):
                induk_by_key.setdefault(_key(text), row.sku)
    kemasan_by_induk = {
        sku_induk: group["sku"].tolist()
        for sku_induk, group in products[products["sku_induk"].notna()].groupby("sku_induk")
    }
    saran_induk = [{"sku": r.sku, "nama": _text(r.nama_induk) or r.nama} for r in induk.itertuples(index=False)]

    for row in rows:
        raw, errors, warnings = row["raw"], [], []
        tanggal = _normalize_date(raw["tanggal"])
        if tanggal is None:
            errors.append(_issue("tanggal", "INVALID_DATE", "Tanggal kosong atau tidak dapat dikenali."))

        # 1. Barang induk
        sku_induk = induk_by_key.get(_key(raw["barang_induk"]))
        suggestions: list[dict] = []
        if sku_induk is None:
            errors.append(_issue("barang_induk", "UNKNOWN_PARENT",
                                 "Barang induk tidak dikenali. Tulis nama induk seperti di daftar saran."))
            suggestions = saran_induk

        # 2. SKU hasil: kode persis, nama kemasan, lalu kandidat sempit dari kemasan milik induk itu.
        teks_hasil = raw["sku_hasil"]
        sku_hasil, aturan = None, None
        kode = _code(teks_hasil)
        if not kode:
            errors.append(_issue("sku_hasil", "EMPTY_PRODUCT", "SKU hasil kosong."))
        elif kode in info.index:
            sku_hasil, aturan = kode, "kode"
        else:
            kandidat = kemasan_by_induk.get(sku_induk, []) if sku_induk else []
            nama_cocok = [k for k in kandidat if _key(info.at[k, "nama"]) == _key(teks_hasil)]
            if len(nama_cocok) == 1:
                sku_hasil, aturan = nama_cocok[0], "nama"
            else:
                sku_hasil, aturan = _narrow_candidate(teks_hasil, kandidat)
            if sku_hasil is None:
                errors.append(_issue("sku_hasil", "UNKNOWN_PRODUCT", "SKU hasil tidak ditemukan di katalog."))
                if sku_induk:
                    suggestions = [{"sku": k, "nama": info.at[k, "nama"]} for k in kandidat]

        # 3. SKU hasil harus kemasan dari barang induk di baris yang sama.
        faktor = None
        if sku_hasil is not None and sku_induk is not None:
            induk_hasil = info.at[sku_hasil, "sku_induk"]
            if _text(induk_hasil) != sku_induk:
                errors.append(_issue("sku_hasil", "PARENT_MISMATCH",
                                     f"{sku_hasil} bukan kemasan dari {sku_induk}."))
                suggestions = [{"sku": k, "nama": info.at[k, "nama"]} for k in kemasan_by_induk.get(sku_induk, [])]
            else:
                faktor = float(info.at[sku_hasil, "faktor_ke_induk"])

        # 4. Jumlah kemasan
        jumlah, satuan = _parse_amount(raw["jumlah_kemasan"])
        if jumlah is None or jumlah <= 0:
            errors.append(_issue("jumlah_kemasan", "INVALID_NUMBER", "Jumlah kemasan wajib angka lebih dari 0."))
            jumlah = None
        elif satuan:
            log.append(_log(row, "jumlah_kemasan", "jumlah kemasan berisi satuan", "diambil angkanya",
                            raw["jumlah_kemasan"], _clean_number(jumlah)))

        # 5. Bahan dipakai: yang dipercaya adalah jumlah kemasan x faktor (tanpa susut).
        qty_induk = _number(jumlah * faktor) if (jumlah is not None and faktor) else None
        bahan, satuan_bahan = _parse_amount(raw["bahan_dipakai"])
        if bahan is not None and satuan_bahan == "karung" and sku_induk:
            isi = info.at[sku_induk, "isi_per_pembelian"]
            if _text(isi):
                bahan = bahan * float(isi)
        if qty_induk is not None:
            if bahan is None:
                log.append(_log(row, "bahan_dipakai", "bahan dipakai kosong",
                                "dihitung dari jumlah kemasan x faktor", "", _clean_number(qty_induk)))
            elif abs(bahan - qty_induk) > 1e-6:
                warnings.append(_issue("bahan_dipakai", "MATERIAL_MISMATCH",
                                       f"Bahan dipakai {_clean_number(_number(bahan))} tidak sama dengan "
                                       f"{_clean_number(jumlah)} kemasan x {_clean_number(faktor)} = {_clean_number(qty_induk)}. "
                                       "Stok induk dikurangi sesuai jumlah kemasan."))
                log.append(_log(row, "bahan_dipakai", "bahan dipakai tidak sama dengan kemasan x faktor",
                                "mengikuti jumlah kemasan (tanpa susut)", raw["bahan_dipakai"], _clean_number(qty_induk)))

        row.update(
            tanggal=tanggal, errors=errors, warnings=warnings, suggestions=suggestions,
            values={
                "tanggal": tanggal or _text(raw["tanggal"]),
                "barang_induk": _text(raw["barang_induk"]),
                "sku_induk": sku_induk,
                "sku_hasil": sku_hasil,
                "jumlah_kemasan": _clean_number(jumlah) if jumlah is not None else None,
                "bahan_dipakai": _clean_number(_number(bahan)) if bahan is not None else None,
                "qty_induk_keluar": _clean_number(qty_induk) if qty_induk is not None else None,
                "catatan": _text(raw["catatan"]),
                "aturan_sku": aturan,
            },
        )
        if aturan and aturan.startswith("kandidat"):
            log.append(_log(row, "sku_hasil", "kode SKU hasil salah ketik", aturan, teks_hasil, sku_hasil))

    # 6. Memecah barang yang sama dua kali sehari itu wajar, jadi baris kembar tetap
    #    disimpan, tetapi diberi peringatan supaya pengguna bisa memastikan.
    kunci = {}
    for row in rows:
        if row["errors"]:
            continue
        v = row["values"]
        kunci.setdefault((v["tanggal"], v["sku_induk"], v["sku_hasil"], v["jumlah_kemasan"], v["catatan"]), []).append(row)
    for group in kunci.values():
        if len(group) > 1:
            lokasi = ", ".join(f"baris {r['rowNumber']}" for r in group)
            for row in group:
                row["warnings"].append(_issue("jumlah_kemasan", "POSSIBLE_DUPLICATE",
                                              f"Kemungkinan duplikat ({lokasi}). Tetap disimpan; hapus jika memang tercatat dua kali."))

    for row in rows:
        v = row["values"]
        row["movements"] = [] if row["errors"] else [
            {"tanggal": v["tanggal"], "sku": v["sku_induk"], "jenis": "SPLIT_OUT", "qty": -v["qty_induk_keluar"]},
            {"tanggal": v["tanggal"], "sku": v["sku_hasil"], "jenis": "SPLIT_IN", "qty": v["jumlah_kemasan"]},
        ]
    return rows


# ---------- sheet Rakit Paket ----------
def _process_assembly(rows: list[dict], refs: TransferReferences, log: list[dict]) -> list[dict]:
    products = refs.products
    info = products.set_index("sku")
    paket = products[products["is_bundle"].astype(bool)]
    sku_paket_list = paket["sku"].tolist()
    paket_by_name = {_key(r.nama): r.sku for r in paket.itertuples(index=False)}
    komponen = {
        sku: group[["sku_komponen", "qty_komponen_per_paket"]].itertuples(index=False, name=None)
        for sku, group in refs.bundle_components.groupby("sku_paket")
    }
    komponen = {sku: list(items) for sku, items in komponen.items()}

    seen: dict[tuple, dict] = {}
    for row in rows:
        raw, errors, warnings = row["raw"], [], []
        signature = tuple(_text(raw[c]) for c in ASSEMBLY_COLUMNS)
        if signature in seen:
            row["exactDuplicateOf"] = seen[signature]["rowNumber"]
        else:
            seen[signature] = row

        tanggal = _normalize_date(raw["tanggal"])
        if tanggal is None:
            errors.append(_issue("tanggal", "INVALID_DATE", "Tanggal kosong atau tidak dapat dikenali."))

        teks = raw["sku_paket"]
        kode = _code(teks)
        sku, aturan, suggestions = None, None, []
        if not kode:
            errors.append(_issue("sku_paket", "EMPTY_PRODUCT", "SKU paket kosong."))
        elif kode in info.index:
            sku, aturan = kode, "kode"
        elif _key(teks) in paket_by_name:
            sku, aturan = paket_by_name[_key(teks)], "nama"
        else:
            sku, aturan = _narrow_candidate(teks, sku_paket_list)
            if sku is None:
                errors.append(_issue("sku_paket", "UNKNOWN_PRODUCT", "SKU paket tidak ditemukan di katalog."))
                suggestions = [{"sku": k, "nama": info.at[k, "nama"]} for k in sku_paket_list]
        if sku is not None and not bool(info.at[sku, "is_bundle"]):
            errors.append(_issue("sku_paket", "NOT_BUNDLE", f"{sku} bukan produk paket."))
            suggestions = [{"sku": k, "nama": info.at[k, "nama"]} for k in sku_paket_list]
        elif sku is not None and sku not in komponen:
            errors.append(_issue("sku_paket", "NO_COMPONENTS", f"Komponen untuk paket {sku} belum dikonfigurasi."))
        if aturan and aturan.startswith("kandidat"):
            log.append(_log(row, "sku_paket", "kode SKU paket salah ketik", aturan, teks, sku))

        jumlah, satuan = _parse_amount(raw["jumlah_paket"])
        if jumlah is None or jumlah <= 0:
            errors.append(_issue("jumlah_paket", "INVALID_NUMBER", "Jumlah paket jadi wajib angka lebih dari 0."))
            jumlah = None
        elif satuan:
            log.append(_log(row, "jumlah_paket", "jumlah paket berisi satuan", "diambil angkanya",
                            raw["jumlah_paket"], _clean_number(jumlah)))

        row.update(
            tanggal=tanggal, errors=errors, warnings=warnings, suggestions=suggestions,
            values={
                "tanggal": tanggal or _text(raw["tanggal"]),
                "sku_paket": sku,
                "jumlah_paket": _clean_number(jumlah) if jumlah is not None else None,
                "catatan": _text(raw["catatan"]),
                "aturan_sku": aturan,
            },
        )
        row["movements"] = [] if errors or row.get("exactDuplicateOf") else [
            *[{"tanggal": tanggal, "sku": sku_komponen, "jenis": "ASSEMBLE_OUT",
               "qty": -_clean_number(_number(jumlah * float(qty_per_paket)))}
              for sku_komponen, qty_per_paket in komponen[sku]],
            {"tanggal": tanggal, "sku": sku, "jenis": "ASSEMBLE_IN", "qty": _clean_number(jumlah)},
        ]
    return rows


# ---------- pipeline utama ----------
def run_stock_transfer_pipeline(
    sheets: dict[str, pd.DataFrame],
    filename: str,
    references: TransferReferences,
) -> dict[str, Any]:
    """Memproses sheet Pemecahan dan Rakit Paket yang sudah dibaca oleh ``read_transfer_sheets``."""
    log: list[dict] = []
    split_rows, assembly_rows = [], []
    if SPLIT_SHEET in sheets:
        split_rows = _process_split(
            _rows(sheets[SPLIT_SHEET], SPLIT_SHEET, SPLIT_COLUMNS, SPLIT_REQUIRED, filename), references, log)
    if ASSEMBLY_SHEET in sheets:
        assembly_rows = _process_assembly(
            _rows(sheets[ASSEMBLY_SHEET], ASSEMBLY_SHEET, ASSEMBLY_COLUMNS, ASSEMBLY_REQUIRED, filename), references, log)

    def finish(rows: list[dict]) -> list[dict]:
        out = []
        for row in rows:
            if row.get("exactDuplicateOf"):
                status, reason = "duplicate", f"Sama persis dengan baris {row['exactDuplicateOf']}; baris ini dilewati."
            elif row["errors"]:
                status, reason = "invalid", row["errors"][0]["message"]
            else:
                status, reason = "valid", None
            out.append({
                "sheet": row["sheet"],
                "rowNumber": row["rowNumber"],
                "status": status,
                "reason": reason,
                "values": row["values"],
                "rawValues": {k: _json_value(v) for k, v in row["raw"].items()},
                "movements": row["movements"] if status == "valid" else [],
                "errors": row["errors"],
                "warnings": row["warnings"],
                "suggestions": row["suggestions"],
            })
        return out

    def summary(rows: list[dict]) -> dict[str, int]:
        return {
            "totalRows": len(rows),
            "valid": sum(r["status"] == "valid" for r in rows),
            "invalid": sum(r["status"] == "invalid" for r in rows),
            "duplicate": sum(r["status"] == "duplicate" for r in rows),
            "rowsWithWarnings": sum(bool(r["warnings"]) for r in rows),
            "movements": sum(len(r["movements"]) for r in rows),
        }

    split_out, assembly_out = finish(split_rows), finish(assembly_rows)
    return {
        "splitRows": split_out,
        "assemblyRows": assembly_out,
        "transferSummary": {"pemecahan": summary(split_out), "rakitPaket": summary(assembly_out)},
        "transferChangeLog": log,
    }


def _log(row: dict, column: str, problem: str, action: str, old: Any, new: Any) -> dict[str, Any]:
    tahap = "stock_import_pemecahan" if row["sheet"] == SPLIT_SHEET else "stock_import_rakit_paket"
    return {
        "tahap": tahap,
        "berkas": row["berkas"],
        "baris_excel": row["rowNumber"],
        "kolom": column,
        "masalah": problem,
        "tindakan": action,
        "nilai_lama": _json_value(old),
        "nilai_baru": _json_value(new),
    }
