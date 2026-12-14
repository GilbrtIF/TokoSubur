"""
RAG & Deterministic Restock Recommendation Engine — Toko Subur (SuburOnline).

Diekstrak dan diadaptasi ke mode stateless + live PostgreSQL dari notebook riset
`RAG_TokoSubur_Advanced_Restok (4).ipynb` agar aman dipakai secara konkuren oleh
FastAPI (`POST /api/ai/chat`) tanpa bergantung pada widget Google Colab maupun
variabel global percakapan.

Fitur inti yang dipertahankan:
1. Indeks TF-IDF character n-gram (2..4) untuk saran salah ketik SKU/produk
   dan pencocokan nama produk terpanjang + deteksi SKU ambigu.
2. Indeks TF-IDF kata/frasa (1..2) untuk panduan definisi data TokoSubur.
3. Perhitungan deterministik berbasis `Decimal`:
   - Analisis penjualan, perbandingan 2 SKU, filter status riwayat, total, hitung, peringkat.
   - Rekomendasi restok N-HiTS: target = ceil(prediksi) + ceil(15% * prediksi),
     pengurangan kiriman terjadwal, dan pemeriksaan risiko kehabisan stok harian
     selama lead time pemasok.
   - Penjelasan alert operasional dashboard (`v_rekomendasi_restok` / satuan beli).
4. Validator anti-halusinasi `cek_narasi()` yang menolak kalimat LLM apabila ada
   angka atau arah perubahan (naik/turun) yang tidak cocok dengan bukti `[E1..En]`.
5. Live Data Loader: membaca PostgreSQL (`DATABASE_URL`) secara otomatis dengan
   cache TTL dan fallback mulus ke snapshot JSON + `context` dari Backend Express.
"""

from __future__ import annotations

import calendar
import csv
import hashlib
import io
import json
import logging
import operator
import os
import re
import threading
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Literal

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sqlalchemy import create_engine, text

from app.config import Settings, get_settings

logger = logging.getLogger("tokosubur.rag")

NAMA_BULAN = (
    "Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember"
).split()

BUFFER = Decimal("0.15")
ATURAN = "forecast_service.py, aturan bulan pertama N-HiTS"
KOLOM_STOK = [
    "sku",
    "tanggal_stok",
    "stok_tersedia",
    "lead_time_hari",
    "barang_masuk",
    "eta_masuk",
]

POLA_STOK = (
    r"stok|stock|persediaan|pesan|pesanan|beli|dibeli|dipesan|prioritas|diprioritaskan|"
    r"cadangan|buffer|restok|restock|direstok|direstock|memesan|pesan ulang|pesan lagi|"
    r"perlu pesan|harus pesan|perlu dipesan|harus dipesan|perlu dibeli|harus beli|kulak|"
    r"barang masuk|kiriman|lead time|stoknya|kehabisan|pemesanan|habis|kritis|"
    r"titik pesan ulang|reorder point|berapa (?:unit|sak|dus|karton) (?:yang )?"
    r"(?:perlu )?(?:dipesan|dibeli)|pesan tambahan|rekomendasi pembelian"
)

POLA_LANJUTAN = (
    r"\b(ini|itu|tadi|hasilnya|maksudnya|artinya|"
    r"begitu|tersebut|sebelumnya|"
    r"dibanding|dibandingkan|selisih|"
    r"keduanya|turun berapa|naik berapa|"
    r"lebih tinggi|lebih rendah)\b"
    r"|kenapa|mengapa|alasan|maksud|arti|jelaskan"
    r"|lebih detail|uraikan|bagaimana hasil"
)

POLA_BANDING = r"\b(bandingkan|dibandingkan|dibanding|versus|vs)\b"


# ---------------------------------------------------------------------------
# Utilitas format & parsing
# ---------------------------------------------------------------------------


def bulan(periode: str) -> str:
    tahun, nomor = periode.split("-")
    return f"{NAMA_BULAN[int(nomor) - 1]} {tahun}"


def angka(nilai: Any) -> str:
    if nilai is None:
        return "tidak terdefinisi"
    v = Decimal(str(nilai)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return f"{v:,.2f}".translate(str.maketrans({".": ",", ",": "."}))


def normal(teks: Any) -> str:
    return " ".join(re.findall(r"[^\W_]+", str(teks).casefold()))


def bilangan(nilai: Any, nama: str, bulat: bool = False) -> Decimal | int:
    try:
        x = Decimal(str(nilai).strip())
    except (InvalidOperation, ValueError):
        raise ValueError(f"{nama} harus berupa angka nonnegatif.") from None
    if not x.is_finite() or x < 0 or (bulat and x != x.to_integral_value()):
        raise ValueError(f"{nama} tidak valid.")
    return int(x) if bulat else x


def ke_atas(x: Any) -> int:
    return int(Decimal(x).to_integral_value(rounding=ROUND_CEILING))


def cocok(pola: str, q: str) -> bool:
    return re.search(r"\b(?:" + pola + r")\b", q) is not None


def info(pesan: str, jenis: str = "klarifikasi") -> dict[str, Any]:
    return {"jenis": jenis, "pesan": pesan, "fakta": [], "baris": [], "skus": []}


def format_stok(
    jenis: str, judul: str, bukti: list[tuple[str, str]], skus: Any = ()
) -> dict[str, Any]:
    return {
        "jenis": jenis,
        "pesan": judul,
        "fakta": bukti,
        "skus": list(skus),
        "baris": [],
    }


# ---------------------------------------------------------------------------
# Pembaca sumber JSON forecast, CSV inventori, dan Alert JSON dashboard
# ---------------------------------------------------------------------------


def baca_sumber(raw: bytes, nama: str) -> dict[str, Any]:
    obj = json.loads(raw.decode("utf-8-sig"), parse_float=Decimal)
    if obj.get("target") != "unit_penjualan_tercatat" or obj.get("schema_version") != 1:
        raise ValueError(
            "Pilih JSON web_forecast berisi unit penjualan tercatat dengan schema_version 1."
        )
    periode = obj["forecast_month"]
    awal = date.fromisoformat(periode + "-01")
    cutoff = date.fromisoformat(obj["history_cutoff"])
    if cutoff != awal - timedelta(days=1):
        raise ValueError("Periksa tanggal cutoff dan bulan prediksi.")
    katalog: dict[str, dict[str, Any]] = {}
    for i, r in enumerate(obj["forecasts"]):
        sku = r["sku"].strip().upper()
        nama_produk = r["product_name"].strip()
        if (
            not sku
            or not nama_produk
            or sku in katalog
            or r["month"] != periode
            or r["days_in_target_month"]
            != calendar.monthrange(awal.year, awal.month)[1]
        ):
            raise ValueError(f"Periksa identitas, duplikasi, atau periode baris {i}.")
        p = Decimal(str(r["predicted_units"]))
        a = Decimal(str(r["previous_month_units"]))
        if not (
            p.is_finite()
            and a.is_finite()
            and p >= 0
            and a >= 0
            and a == a.to_integral_value()
        ):
            raise ValueError(f"Unit pada baris {i} tidak valid.")
        katalog[sku] = {
            "sku": sku,
            "nama": nama_produk,
            "prediksi": p,
            "aktual": a,
            "delta": p - a,
            "persen": (100 * (p - a) / a if a else None),
            "status": r["history_status"],
            "sumber": f"$.forecasts[{i}]",
        }
    if not katalog:
        raise ValueError("Data produk kosong.")
    return {
        "katalog": katalog,
        "periode": periode,
        "lalu": cutoff.strftime("%Y-%m"),
        "sumber": nama,
        "data_source": str(obj.get("data_source") or ""),
        "sha": hashlib.sha256(raw).hexdigest(),
    }


def muat_inventori(
    raw: bytes, filename: str, s: dict[str, Any]
) -> dict[str, dict[str, Any]]:
    awal = date.fromisoformat(s["periode"] + "-01")
    f = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")), skipinitialspace=True)
    if not f.fieldnames or not set(KOLOM_STOK) <= set(f.fieldnames):
        raise ValueError("Kolom wajib CSV: " + ", ".join(KOLOM_STOK))
    hasil: dict[str, dict[str, Any]] = {}
    for nomor, row in enumerate(f, 2):
        if None in row or any(row[k] is None for k in KOLOM_STOK):
            raise ValueError(f"Baris CSV {nomor} tidak lengkap.")
        sku, hari, stok, lead, masuk, eta = (row[k].strip() for k in KOLOM_STOK)
        sku = sku.upper()
        if sku not in s["katalog"] or date.fromisoformat(hari) != awal:
            raise ValueError(
                f"Baris {nomor}: periksa SKU dan tanggal stok awal ({awal})."
            )
        st = bilangan(stok, "stok_tersedia")
        lt = bilangan(lead, "lead_time_hari", True) if lead else None
        qty = bilangan(masuk, "barang_masuk") if masuk else None
        tanggal = date.fromisoformat(eta) if eta else None
        if ((qty is None or qty == 0) and tanggal) or (
            qty and (tanggal is None or tanggal < awal)
        ):
            raise ValueError(
                f"Baris {nomor}: jumlah dan ETA pemasukan tidak konsisten."
            )
        jenis = "rincian" if qty else "kosong" if qty == 0 else "belum_diisi"
        if sku not in hasil:
            hasil[sku] = {
                "stok": st,
                "lead": lt,
                "jadwal": {} if qty is not None else None,
                "jenis": jenis,
                "sumber": filename,
                "tanggal_stok": hari,
                "baris": [],
            }
        item = hasil[sku]
        if item["baris"] and (
            st != item["stok"]
            or lt != item["lead"]
            or jenis != "rincian"
            or item["jenis"] != "rincian"
            or tanggal in item["jadwal"]
        ):
            raise ValueError(
                f"Baris {nomor}: snapshot bertentangan atau ETA ganda untuk {sku}. "
                "Gabungkan kiriman pada satu tanggal."
            )
        item["baris"].append(nomor)
        if qty:
            item["jadwal"][tanggal] = qty
    if not hasil:
        raise ValueError("CSV inventori kosong.")
    return hasil


def csv_contoh(s: dict[str, Any]) -> bytes:
    awal = s["periode"] + "-01"
    contoh = [
        ("KCL", 100, 7, 30, s["periode"] + "-05"),
        ("DLMT", 350, 5, 0, ""),
        ("UREA", 12, 7, 80, s["periode"] + "-12"),
        ("ANTILA500", 1, 5, 0, ""),
    ]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(KOLOM_STOK)
    for sku, stok, lead, qty, eta in contoh:
        if sku in s["katalog"]:
            w.writerow((sku, awal, stok, lead, qty, eta))
    return buf.getvalue().encode()


def baca_alert(raw: bytes) -> dict[str, dict[str, Any]]:
    obj = json.loads(raw.decode("utf-8-sig"), parse_float=Decimal)
    daftar = obj["data"]["restock"]
    if obj.get("status") != "success" or not isinstance(daftar, list):
        raise ValueError(
            "Pilih respons sukses GET /api/stocks/alerts dengan data.restock."
        )
    return _normalize_alert_list(daftar)


def optional_number(value: Any, integer: bool = False) -> Decimal | int | None:
    """Treat missing, malformed and negative inputs as unknown. Keep real zero."""
    if value is None or isinstance(value, bool):
        return None
    try:
        result = bilangan(value, "nilai dashboard")
        if result > 10**15 or (integer and result != result.to_integral_value()):
            return None
        return int(result) if integer else result
    except (ValueError, InvalidOperation, OverflowError, TypeError):
        return None


def _records(rows: Any):
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def _normalize_alert_list(daftar, source="$.data.restock"):
    items = {}
    for i, row in enumerate(_records(daftar)):
        k = str(row.get("sku") or "").strip().upper()
        if not k or k in items:
            continue
        values = {
            key: optional_number(row.get(key), key == "leadTimeHari")
            for key in (
                "stokSaatIni",
                "stokPengaman",
                "titikPesanUlang",
                "prediksiKebutuhan30Hari",
                "selisihKebutuhanStok",
                "saranJumlahBeli",
                "leadTimeHari",
                "isiPerPembelian",
            )
        }
        items[k] = dict(
            values,
            sku=k,
            nama=str(row.get("nama") or k),
            satuanStok=str(row.get("satuanStok") or "").strip(),
            satuanBeli=str(row.get("satuanBeli") or "").strip(),
            lokasi=f"{source}[{i}]",
        )
    return items


# ---------------------------------------------------------------------------
# Indeks pencarian TF-IDF (SKU tahan typo + disambiguasi + panduan data)
# ---------------------------------------------------------------------------


def dokumen(s: dict[str, Any]) -> dict[str, tuple[str, str, str]]:
    n = len(s["katalog"])
    nol = sum(r["aktual"] == 0 for r in s["katalog"].values())
    return {
        "D1": (
            "Cakupan data, jumlah SKU, periode forecast, sumber, prediksi tersedia untuk bulan apa",
            f"{s['sumber']} memuat {n} SKU. Prediksi mencakup {bulan(s['periode'])} dan pembanding aktual berasal dari {bulan(s['lalu'])}.",
            "metadata forecast_month, history_cutoff, forecasts",
        ),
        "D2": (
            "Arti prediksi dibanding aktual, apa itu forecast, estimasi permintaan, unit penjualan tercatat",
            "Prediksi adalah perkiraan jumlah unit yang akan terjual selama bulan target. Aktual adalah jumlah yang tercatat pada bulan sebelumnya. Selisih keduanya menunjukkan perubahan yang diperkirakan. Cek stok awal dan kiriman sebelum menentukan jumlah pembelian.",
            "metadata target dan skema forecasts",
        ),
        "D3": (
            "Cara hitung selisih, persentase kenaikan, nol, pertumbuhan relatif, rumus persen",
            f"Selisih unit = prediksi dikurangi aktual sebelumnya. Perubahan persen = 100 × selisih / aktual. {nol} SKU memiliki aktual nol dan dikeluarkan dari peringkat persen. Tanda strip (—) di kolom perubahan berarti persentase tidak bisa dihitung karena pembaginya nol. Selisih unit tetap bisa dibandingkan.",
            "rumus analisis dan forecasts[*].previous_month_units",
        ),
        "D4": (
            "Arti status riwayat jarang, tanpa penjualan tercatat, histori terbatas, interpretasi kualitas",
            "Status riwayat mendeskripsikan data penjualan historis per SKU. Riwayat jarang berarti penjualan hanya tercatat pada sedikit hari aktif. Tanpa penjualan tercatat berarti riwayat tidak memuat penjualan positif. Status tersedia menunjukkan riwayat melewati ambang aktivitas model.",
            "forecasts[*].history_status dan definisi status pada pipeline N-HiTS",
        ),
        "D5": (
            "Cakupan forecast dan inventori, data terpisah untuk rekomendasi persediaan, harga, omzet, margin, laba",
            "Prediksi memperkirakan jumlah yang akan terjual. Stok menunjukkan jumlah yang tersedia di gudang. Untuk menentukan pembelian, periksa stok awal, cadangan dan kiriman yang sudah pasti. Nilai omzet memerlukan data harga atau transaksi. Prediksi unit saja belum cukup untuk menghitungnya.",
            "metadata target dan kolom forecasts",
        ),
    }


class Pencarian:
    def __init__(self, s: dict[str, Any], encoder: Any = None) -> None:
        self.s = s
        self.rows = list(s["katalog"].values())
        self.nama: dict[str, list[str]] = defaultdict(list)
        for r in self.rows:
            self.nama[normal(r["nama"])].append(r["sku"])
        self.codes = {normal(r["sku"]): r["sku"] for r in self.rows}
        # One compiled pattern per catalog, preserving compound names and SKU spaces.
        aliases = sorted(set(self.codes) | self.nama.keys(), key=lambda a: (-len(a), a))
        pattern = "|".join(
            r"[\W_]+".join(map(re.escape, a.split())) for a in aliases if a
        )
        self.alias = re.compile(r"(?<![^\W_])(?:" + pattern + r")(?![^\W_])", re.I)
        katalog_teks = [normal(r["sku"] + " " + r["nama"]) for r in self.rows]
        self.char = TfidfVectorizer(
            analyzer="char_wb", ngram_range=(2, 4), sublinear_tf=True
        )
        self.katalog = self.char.fit_transform(katalog_teks)
        self.docs = dokumen(s)
        self.ids = list(self.docs)
        isi = [" ".join(self.docs[i][:2]) for i in self.ids]
        self.word = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)
        self.matriks = self.word.fit_transform(isi)
        self.encoder = encoder
        if encoder is not None:
            self.emb = encoder.encode(isi, normalize_embeddings=True)

    def panduan(self, q: str) -> str | None:
        # Specific concepts take priority over frequent terms such as "prediksi".
        if cocok(_CHANGE, q):
            return "D3"
        if cocok(_HISTORY, q):
            return "D4"
        if cocok(_LIMITS, q):
            return "D5"
        if cocok(_PERIOD, q):
            return "D1"
        if cocok(_FORECAST + "|aktual|realisasi", q):
            return "D2"
        skor = (self.matriks @ self.word.transform([q]).T).toarray().ravel()
        if self.encoder is not None:
            dense = self.emb @ self.encoder.encode([q], normalize_embeddings=True)[0]
            skor = 0.5 * skor + 0.5 * dense
        best = int(np.argmax(skor))
        return (
            self.ids[best]
            if skor[best] >= (0.25 if self.encoder is not None else 0.08)
            else None
        )

    def nama_produk(self, q: str) -> tuple[list[str], list[str]]:
        aliases = [normal(m[0]) for m in self.alias.finditer(q)]
        codes = {self.codes[a] for a in aliases if a in self.codes}
        found, ambiguous = [], []
        for a in aliases:
            options = [self.codes[a]] if a in self.codes else self.nama.get(a, [])
            if len(options) > 1:
                specific = [k for k in options if k in codes]
                if not specific:
                    ambiguous.extend(options)
                    continue
                options = specific
            found.extend(options)
        return list(dict.fromkeys(found)), list(dict.fromkeys(ambiguous))

    def intent_text(self, text: str) -> str:
        """Keep dates and punctuation, but mask whole product names before parsing operators."""
        return self.alias.sub(" produkterpilih ", text.casefold())

    def sarankan(self, q: str) -> list[str]:
        skor = (self.katalog @ self.char.transform([q]).T).toarray().ravel()
        if len(skor) == 0 or skor.max() <= 0:
            return []
        return [
            self.rows[i]["sku"]
            for i in np.argsort(-skor, kind="stable")[:4]
            if skor[i] >= 0.23 and skor[i] >= 0.6 * skor.max()
        ]


# ---------------------------------------------------------------------------
# Analisis penjualan, perbandingan, filter, agregasi, dan peringkat
# ---------------------------------------------------------------------------


# Istilah dipakai bersama oleh pemilih dokumen dan penentu jenis pertanyaan.
_FORECAST = r"prediksi(?:nya)?|forecast(?:ing)?|proyeksi|perkiraan(?: penjualan)?|estimasi(?: permintaan)?"
_PERIOD = r"cakupan|dicakup|mencakup|periode|berapa bulan|bulan (?:apa|mana|berapa)|sampai bulan|berapa sku|kapan|rentang (?:waktu|data)"
_CHANGE = r"persen(?:tase)?|prosentase|selisih|perubahan relatif|pembagi|kolom perubahan|tanda (?:strip|minus|garis)|persentasenya|tren penjualan"
_HISTORY = r"riwayat(?:nya)?|histori(?:nya)?|hari aktif|penjualan jarang|tanpa penjualan tercatat"
_LIMITS = r"omzet|omset|harga|rupiah|margin|laba|inventori|persediaan|stok(?:nya)?|saldo gudang"
_GUIDE_WORDS = (
    r"apa (?:itu|arti|artinya|maksud|makna|beda|bedanya|fungsi)|pengertian|"
    r"arti(?:nya)?|maksud(?:nya)?|makna(?:nya)?|bedanya|perbedaan|beda apa|"
    r"(?:cara|bagaimana|gimana) (?:cara )?(?:meng)?hitung|"
    r"(?:cara|bagaimana|gimana) (?:cara )?(?:baca|membaca|mengartikan|pahami|memahami|menafsirkan|tafsirkan)|"
    r"jelaskan (?:istilah|arti|maksud|perbedaan)|rumus|definisi|maksud dari|itu apa"
)


def minta_panduan(q: str) -> bool:
    """Kenali pertanyaan konsep sebelum mengambil ringkasan toko atau data produk."""
    if cocok(
        r"rumus restok|stok pengaman|safety stock|titik pesan ulang|cara (?:meng)?hitung (?:target )?stok|cadangan stok",
        q,
    ):
        return False
    if cocok(_PERIOD, q) and (
        cocok(
            r"cakupan|dicakup|mencakup|berapa bulan|bulan (?:apa|mana)|periode (?:apa|mana)|rentang (?:waktu|data)",
            q,
        )
        or (cocok("tersedia|laporan|sampai bulan", q) and cocok("bulan|periode", q))
    ):
        return True
    if cocok(_CHANGE, q) and cocok(
        r"kenapa|mengapa|kok|strip|tanda|tidak muncul|tidak ada|kosong|tidak terdefinisi",
        q,
    ):
        return True
    if (
        cocok(_FORECAST, q)
        and cocok(_LIMITS, q)
        and cocok(
            r"dari|berdasarkan|bisa|boleh|sama|berarti|setara|bedanya|menghitung|dipakai|dijadikan|menunjukkan",
            q,
        )
    ):
        return True
    return cocok(_GUIDE_WORDS, q) and cocok(
        "|".join(
            (
                _FORECAST,
                _PERIOD,
                _CHANGE,
                _HISTORY,
                _LIMITS,
                r"data|model|penjualan|aktual(?:nya)?|realisasi|perubahan|sku|bulan",
            )
        ),
        q,
    )


def _jawab_panduan(q: str, indeks: Pencarian) -> dict[str, Any]:
    kode = indeks.panduan(q)
    if not kode:
        return info("Panduan yang cocok belum ditemukan.")
    _, isi, sumber = indeks.docs[kode]
    return dict(
        jenis="panduan",
        pesan="Panduan data",
        fakta=[(isi, f"{kode} · {sumber}")],
        baris=[],
        skus=[],
    )


# Periksa durasi sesudah menutupi alias SKU, sehingga angka ukuran kemasan
# tidak dibaca sebagai jumlah bulan. Satu snapshot hanya berisi satu bulan target.
_PLURAL_MONTH = re.compile(
    r"\b(?:0*(?:[2-9]|[1-9]\d+)|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|"
    r"sepuluh|sebelas|belas|puluh|beberapa|banyak|sejumlah)"
    r"\s*(?:bulan|bln)\b|\b(?:kuartal|triwulan|semester|setahun|satu tahun|seperempat tahun|setengah tahun)\b"
)


def lintas_bulan(teks: str) -> bool:
    # Batasi pemeriksaan pada durasi, bukan jumlah SKU di dekat nama bulan.
    q = normal(teks)
    return bool(
        _PLURAL_MONTH.search(q)
        or cocok(
            r"bulan (?:ke )?(?:1|satu) (?:sampai|hingga) (?:ke )?(?:[2-9]|dua|tiga|empat)",
            q,
        )
    )


def _batas_bulan(s: dict[str, Any]) -> dict[str, Any]:
    return info(
        f"Prediksi yang tersedia hanya mencakup satu bulan, yaitu {bulan(s['periode'])}. "
        f"Angka {bulan(s['lalu'])} adalah penjualan yang tercatat. "
        "Untuk menghitung beberapa bulan, diperlukan prediksi terpisah untuk setiap bulan.",
        "periode",
    )


def periksa_waktu(teks: str, s: dict[str, Any]) -> bool:
    if lintas_bulan(teks):
        return False
    aktif = {s["periode"], s["lalu"]}
    for periode in re.findall(r"\b\d{4}-\d{2}\b", teks):
        if periode not in aktif:
            return False
    for tahun in re.findall(r"\b(?:19|20)\d{2}\b", teks):
        if tahun not in {v[:4] for v in aktif}:
            return False
    for i, nama in enumerate(NAMA_BULAN, 1):
        alias = [nama.lower(), nama[:3].lower()]
        if i == 8:
            alias.append("ags")
        for m in re.finditer(r"\b(?:" + "|".join(alias) + r")\b(?:\s+(\d{4}))?", teks):
            if not any(
                v.endswith(f"-{i:02d}") and (not m[1] or v.startswith(m[1]))
                for v in aktif
            ):
                return False
    return True


def sebut_bulan(q: str, iso: str) -> bool:
    nama = NAMA_BULAN[int(iso[-2:]) - 1].lower()
    return cocok(nama + r"|" + nama[:3], q) or normal(iso) in q


def filter_riwayat(q: str) -> str | None:
    if cocok("tanpa penjualan tercatat|tanpa riwayat penjualan", q):
        return "tanpa_penjualan_tercatat"
    if cocok("riwayat (?:penjualan )?jarang|penjualan jarang|riwayatnya jarang", q):
        return "riwayat_penjualan_jarang"
    if cocok("riwayat tersedia|status tersedia", q):
        return "tersedia"
    return None


def batas_peringkat(q: str, standar: int) -> int:
    kata = {"satu": 1, "dua": 2, "tiga": 3, "empat": 4, "lima": 5, "sepuluh": 10}
    opsi = r"\d{1,3}|" + "|".join(kata)
    m = re.search(
        r"\b(?:top|teratas|tampilkan|sebutkan|bandingkan)\s+("
        + opsi
        + r")\b|\b("
        + opsi
        + r")\s+(?:produk|barang|sku|teratas|tertinggi|terendah)\b",
        q,
    )
    if not m:
        return standar
    token = m[1] or m[2]
    return int(token) if token.isdigit() else kata[token]


def satu_bukti(r: dict[str, Any], s: dict[str, Any]) -> str:
    p, a = bulan(s["periode"]), bulan(s["lalu"])
    persen = (
        angka(r["persen"]) + "%"
        if r["persen"] is not None
        else "tidak terdefinisi karena aktual nol"
    )
    return (
        f"{r['nama']} ({r['sku']}) — prediksi {p} {angka(r['prediksi'])} unit, "
        f"aktual {a} {angka(r['aktual'])} unit, selisih {angka(r['delta'])} unit, "
        f"perubahan {persen}. Status: {r['status'].replace('_', ' ')}."
    )


def analisis_penjualan(
    pertanyaan: str, indeks: Pencarian, sebelumnya: list[str] | tuple[str, ...] = ()
) -> dict[str, Any]:
    s = indeks.s
    skus, ambigu = indeks.nama_produk(normal(pertanyaan))
    raw = indeks.intent_text(pertanyaan.strip())
    q = normal(raw)
    if not q:
        return info("Tulis satu pertanyaan tentang data penjualan.")
    if skus and not ambigu and produk_tidak_lengkap(q):
        return info("Sebutkan kode SKU setiap produk agar perbandingan lengkap.")
    if lintas_bulan(raw):
        return _batas_bulan(s)
    if not periksa_waktu(raw, s) or cocok(
        "hari ini|bulan ini|minggu ini|tahun depan|bulan depan|kemarin", q
    ):
        return info(
            f"Sebutkan periode yang tersedia: aktual {bulan(s['lalu'])} atau prediksi {bulan(s['periode'])}.",
            "periode",
        )
    if not skus and not ambigu and minta_panduan(q):
        return _jawab_panduan(q, indeks)
    if (
        not skus
        and cocok(DEFINITION, q)
        and not cocok("prediksi|aktual|data|sku|produk|penjualan|bulan", q)
    ):
        return info("Pertanyaan ini di luar panduan data TokoSubur.", "di_luar_data")
    if cocok(
        "stok|persediaan|restok|restock|gudang|omzet|omset|harga|laba|rupiah|margin|"
        "akurasi|mae|rmse|penyebab|kenapa|mengapa|musiman|tanggal|per hari|harian|"
        "per minggu|mingguan|shopee|tokopedia|tiktok|offline|per kanal|per channel",
        q,
    ):
        return info(
            "File ini hanya mendukung analisis unit penjualan bulanan per SKU. "
            "Pertanyaan itu memerlukan sumber tambahan.",
            "di_luar_data",
        )
    if cocok("kontribusi|pangsa|persentil|median|rata rata|adalah apa|kuartal", q):
        return info(
            "Pilih analisis yang tersedia: angka per produk, total, jumlah SKU, perbandingan atau peringkat."
        )
    if ambigu:
        return info(
            "Nama ini dipakai beberapa SKU. Sebutkan kode yang dimaksud: "
            + ", ".join(ambigu)
            + ".",
            "ambigu",
        )
    rujuk = cocok(
        "yang tadi|produk tadi|sku tadi|yang barusan|produk tersebut|keduanya", q
    )
    if rujuk and not skus:
        if not sebelumnya:
            return info("Belum ada daftar SKU dari pertanyaan sebelumnya.")
        skus = list(sebelumnya)
    if skus and not rujuk:
        for frag in re.split(r"\b(?:dan|vs|versus|dengan|dibanding(?:kan)?)\b", q):
            frag = frag.strip()
            if not frag or "produkterpilih" in frag:
                continue
            if (
                sebut_bulan(frag, s["lalu"])
                or sebut_bulan(frag, s["periode"])
                or cocok(
                    "bulan|tahun|aktual|prediksi|forecast|persen|persentase|selisih|"
                    "penjualan|berapa|bagaimana|bandingkan",
                    frag,
                )
            ):
                continue
            return info(
                f"Bagian «{frag}» belum teridentifikasi. Gunakan SKU untuk kedua produk."
            )
    status = filter_riwayat(q)
    nol = (
        not re.search(
            r"(?:di atas|lebih dari|di bawah|kurang dari|minimal|setidaknya|maksimal)\s+0",
            q,
        )
        and cocok("nol|nolnya|0|kosong", q)
        and (
            sebut_bulan(q, s["lalu"])
            or cocok(
                "aktual|bulan sebelumnya|pembanding|penjualan bulan lalu|realisasi|penjualan",
                q,
            )
        )
    )
    if nol and not (
        sebut_bulan(q, s["lalu"])
        or cocok("aktual|bulan sebelumnya|pembanding|bulan lalu|realisasi", q)
    ):
        return info(
            "Untuk filter nol, sebutkan aktual bulan sebelumnya atau jelaskan periode yang dimaksud."
        )
    hitung = cocok(
        "berapa (?:banyak )?(?:jumlah )?(?:sku|produk)|ada berapa (?:sku|produk)|jumlah (?:sku|produk)",
        q,
    )
    total = cocok("total|jumlah keseluruhan|seluruhnya", q) and not hitung
    rank = cocok(
        "top|teratas|tertinggi|terbesar|terendah|terkecil|terbanyak|tersedikit|paling|"
        "peringkat|ranking|terlaris|terbawah",
        q,
    )
    turun = cocok("turun|menurun|penurunan|anjlok", q)
    naik = cocok("naik|menaik|meningkat|kenaikan|peningkatan|pertumbuhan", q)
    daftar = cocok(
        "daftar|tampilkan|sebutkan|apa saja|mana saja|produk mana|produk apa", q
    )
    if skus and not rank and not hitung and not total:
        turun = naik = False
    if (turun and naik) or (
        cocok("tertinggi|terbesar", q) and cocok("terendah|terkecil", q)
    ):
        return info(
            "Pilih satu arah untuk pertanyaan ini, tertinggi, terendah, naik, atau turun."
        )
    batas = re.search(
        r"\b(di atas|lebih dari|di bawah|kurang dari|minimal|setidaknya|maksimal)\s+(\d+(?:[,.]\d+)?)\b",
        raw,
    )
    if not skus and not (
        batas
        or rank
        or hitung
        or total
        or ((status or nol or turun or naik) and daftar)
    ):
        kandidat = [] if rujukan_jelas(q) else indeks.sarankan(q)
        if kandidat:
            return info(
                "Coba sebutkan SKU yang sesuai: "
                + "; ".join(k + " = " + s["katalog"][k]["nama"] for k in kandidat)
                + ".",
                "saran",
            )
        return info(
            "Sebutkan SKU/nama lengkap atau tanyakan peringkat, misalnya ‘3 SKU dengan prediksi tertinggi’."
        )
    if not skus and cocok(
        "merek|kategori|khusus|jenis|pupuk|pestisida|benih|fungisida|herbisida|insektisida|produk bernama",
        q,
    ):
        return info(
            "Pengelompokan kategori atau merek belum tersedia. Sebutkan SKU yang ingin dihitung."
        )
    if not skus:
        kosakata = set(
            """
            apa siapa mana saja yang paling produk barang sku unit buah penjualan terjual laku jumlah data hasil tolongkan
            berapa banyak ada bandingkan dibandingkan dibanding lebih dari ke dan dengan vs untuk semua
            seluruh seluruhnya katalog toko total keseluruhan gabungan gabungkan tampilkan sebutkan beri urutkan
            top teratas ranking peringkat prediksi diprediksi diperkirakan forecast proyeksi pada periode
            bulan bulanannya ini sebelumnya lalu aktual aktualnya realisasi tercatat pembanding memiliki
            penjualannya riwayat riwayatnya jarang tersedia status tanpa nol nolnya kosong
            tertinggi terbesar terendah terkecil terbanyak tersedikit terlaris terbawah tinggi rendah besar kecil
            pertama dalam secara berdasarkan menurut dari sisi hitung hitungkan tolong dong naik kenaikan meningkat
            minimal setidaknya maksimal lebih kurang atas bawah memiliki melebihi sebanyak totalnya prediksinya
            peningkatan pertumbuhan turun menurun penurunan anjlok selisih perubahan persen persentasenya
            persentase relatif persennya dibandingkan daftar diperkirakan akan mengalami di itu
            satu dua tiga empat lima sepuluh satuan
            """.split()
        )
        kosakata.update(b.lower() for b in NAMA_BULAN)
        kosakata.update(b[:3].lower() for b in NAMA_BULAN)
        asing = [w for w in q.split() if not w.isdigit() and w not in kosakata]
        if asing:
            kandidat = indeks.sarankan(" ".join(asing))
            pesan = (
                "Bagian «"
                + " ".join(asing)
                + "» belum dikenali. Gunakan nama/SKU yang terdaftar atau perjelas filter."
            )
            if kandidat:
                pesan += " Kandidat: " + ", ".join(kandidat) + "."
            return info(pesan)
    if (
        not batas
        and cocok(
            "minimal|maksimal|sekurangnya|setidaknya|di atas|di bawah|lebih dari|kurang dari",
            q,
        )
    ) or any(t in raw for t in "<>"):
        return info("Tulis satu ambang, misalnya «prediksi di atas 100 unit».")
    persen = cocok("persen|persentase|persentasenya|persennya|relatif", q) or "%" in raw
    lampau = sebut_bulan(q, s["lalu"]) or cocok(
        "realisasi|aktual|sebelumnya|bulan lalu", q
    )
    depan = sebut_bulan(q, s["periode"]) or cocok("prediksi|forecast|proyeksi", q)
    metric = (
        "persen"
        if persen
        else "delta"
        if turun or naik or cocok("selisih|perubahan", q)
        else "aktual"
        if lampau and not depan
        else "prediksi"
    )
    if (
        cocok("prediksi|forecast", q)
        and sebut_bulan(q, s["lalu"])
        and not (
            sebut_bulan(q, s["periode"])
            or cocok(
                "dibanding|dibandingkan|bandingkan|dengan|vs|pembanding|aktual|realisasi",
                q,
            )
        )
    ):
        return info(
            f"Prediksi hanya tersedia untuk {bulan(s['periode'])}. "
            f"{bulan(s['lalu'])} berisi penjualan tercatat.",
            "periode",
        )
    if (
        cocok("aktual|realisasi|tercatat", q)
        and sebut_bulan(q, s["periode"])
        and not (
            lampau
            and (
                sebut_bulan(q, s["lalu"])
                or cocok("dibanding|dibandingkan|bandingkan|sebelumnya", q)
            )
            or cocok("prediksi|forecast", q)
        )
    ):
        return info(
            f"Realisasi {bulan(s['periode'])} belum tersedia dalam file ini.",
            "periode",
        )
    populasi = [s["katalog"][k] for k in skus] if skus else list(s["katalog"].values())
    if status:
        populasi = [r for r in populasi if r["status"] == status]
    if nol:
        populasi = [r for r in populasi if r["aktual"] == 0]
    if naik or turun:
        populasi = (
            [r for r in populasi if r["delta"] > 0]
            if naik
            else [r for r in populasi if r["delta"] < 0]
        )
    if (
        batas
        and len(
            re.findall(
                r"\b(?:di atas|lebih dari|di bawah|kurang dari|minimal|setidaknya|maksimal)\s+\d",
                raw,
            )
        )
        > 1
    ):
        return info("Pilih satu ambang angka per pertanyaan.")
    if batas:
        op = {
            "di atas": operator.gt,
            "lebih dari": operator.gt,
            "di bawah": operator.lt,
            "kurang dari": operator.lt,
            "minimal": operator.ge,
            "setidaknya": operator.ge,
            "maksimal": operator.le,
        }[batas[1]]
        ambang = Decimal(batas[2].replace(",", "."))
        populasi = [
            r for r in populasi if r[metric] is not None and op(r[metric], ambang)
        ]
    kelompok = f"{len(populasi)} SKU setelah filter"
    if batas:
        kelompok += f", {metric} {batas[1]} {batas[2]}"
    if status:
        kelompok += ", status " + status.replace("_", " ")
    if nol:
        kelompok += ", aktual bulan sebelumnya nol"
    if naik or turun:
        kelompok += ", prediksi " + ("naik" if naik else "turun")
    area = "$.forecasts[*] · " + kelompok
    if hitung:
        return {
            "jenis": "hitung",
            "pesan": kelompok,
            "fakta": [
                (
                    f"Jumlah produk yang memenuhi permintaan adalah {len(populasi)} SKU.",
                    area,
                )
            ],
            "baris": [],
            "skus": [],
        }
    if not populasi:
        return info("Tidak ada SKU yang memenuhi filter tersebut.", "kosong")
    if total:
        p = sum((r["prediksi"] for r in populasi), Decimal(0))
        a = sum((r["aktual"] for r in populasi), Decimal(0))
        pc = angka(100 * (p - a) / a) + "%" if a else "tidak terdefinisi"
        isi = (
            f"Total {len(populasi)} SKU: prediksi {bulan(s['periode'])} {angka(p)} unit, "
            f"aktual {bulan(s['lalu'])} {angka(a)} unit, selisih {angka(p - a)} unit, perubahan {pc}."
        )
        return {
            "jenis": "total",
            "pesan": kelompok,
            "fakta": [(isi, area)],
            "baris": [],
            "skus": skus,
        }
    daftar_global = not skus
    if rank or daftar_global:
        n = batas_peringkat(
            q,
            1
            if cocok("paling", q)
            else 5
            if (daftar or cocok("ranking|peringkat|teratas|top", q))
            else 1,
        )
        if not 1 <= n <= 25:
            return info("Pilih antara 1 dan 25 produk per peringkat.")
        valid = [r for r in populasi if r[metric] is not None]
        kecil = cocok(
            "terendah|terkecil|tersedikit|terbawah|paling rendah|paling kecil|paling sedikit",
            q,
        )
        asc = not kecil if turun else kecil
        populasi = sorted(
            valid, key=lambda r: ((1 if asc else -1) * r[metric], r["sku"])
        )[:n]
        if not populasi:
            return info(
                "Tidak ada SKU dengan nilai yang terdefinisi untuk metrik ini.",
                "kosong",
            )
        label = {
            "prediksi": "prediksi unit",
            "aktual": "aktual unit",
            "delta": "perubahan unit",
            "persen": "perubahan persen",
        }[metric]
        judul = (
            f"Urutan {label} · {'terendah dahulu' if asc else 'tertinggi dahulu'} · "
            f"{len(valid)} SKU dapat dibandingkan"
        )
    else:
        judul = (
            "Perbandingan " + ", ".join(skus) if len(skus) > 1 else "Rincian " + skus[0]
        )
    fakta = [(satu_bukti(r, s), r["sumber"]) for r in populasi]
    if len(populasi) == 2 and not rank and not daftar_global:
        kiri, kanan = populasi
        gap = kiri["prediksi"] - kanan["prediksi"]
        banding = (
            f"Prediksi {kiri['nama']} ({kiri['sku']}) dan {kanan['nama']} ({kanan['sku']}) "
            f"pada {bulan(s['periode'])} sama."
            if not gap
            else f"Prediksi {kiri['nama']} ({kiri['sku']}) pada {bulan(s['periode'])} "
            f"{angka(abs(gap))} unit lebih {'tinggi' if gap > 0 else 'rendah'} daripada "
            f"{kanan['nama']} ({kanan['sku']})."
        )
        fakta.append((banding, kiri["sumber"] + " dan " + kanan["sumber"]))
    return {
        "jenis": "peringkat" if rank or daftar_global else "produk",
        "pesan": judul,
        "fakta": fakta,
        "baris": populasi,
        "skus": [r["sku"] for r in populasi],
    }


# ---------------------------------------------------------------------------
# Rekomendasi restok, target, cadangan 15%, risiko lead time, & alert dashboard
# ---------------------------------------------------------------------------


def hitung_stok(
    row: dict[str, Any], s: dict[str, Any], inv: dict[str, Any] | None = None
) -> dict[str, Any]:
    awal = date.fromisoformat(s["periode"] + "-01")
    hari = calendar.monthrange(awal.year, awal.month)[1]
    akhir = awal + timedelta(days=hari - 1)
    p = row["prediksi"]
    pengaman = ke_atas(p * BUFFER)
    target = ke_atas(p) + pengaman
    h: dict[str, Any] = {
        "sku": row["sku"],
        "nama": row["nama"],
        "prediksi": p,
        "buffer": pengaman,
        "target": target,
        "stok": None,
        "base": None,
        "prioritas": None,
        "masuk": None,
        "tunda": None,
        "pesan": None,
        "lead": None,
        "risiko": None,
        "riskqty": None,
        "sumber": row["sumber"],
        "flag": row["status"],
    }
    # Current stock is not a verified opening balance for the forecast month.
    if (
        not inv
        or inv.get("jenis") == "operasional"
        or inv.get("tanggal_stok", awal.isoformat()) != awal.isoformat()
        or optional_number(inv.get("stok")) is None
        or not inv.get("sumber")
        or not inv.get("baris")
    ):
        return h
    st = Decimal(str(inv["stok"]))
    lt = optional_number(inv.get("lead"), True)
    jadwal = inv.get("jadwal")
    if not isinstance(jadwal, dict) or any(
        type(d) is not date or d < awal or optional_number(qty) is None
        for d, qty in jadwal.items()
    ):
        jadwal = None
    else:
        jadwal = {d: Decimal(str(qty)) for d, qty in jadwal.items()}
    base = max(0, ke_atas(target - st))
    h.update(
        stok=st,
        base=base,
        prioritas=("AMAN" if not base else "TINGGI" if p >= 20 else "SEDANG"),
        lead=lt,
        sumber_angka=inv["sumber"] + " baris " + ", ".join(map(str, inv["baris"])),
    )
    if jadwal is None:
        return h
    datang = sum((v for d, v in jadwal.items() if awal <= d <= akhir), Decimal(0))
    tunda = sum((v for d, v in jadwal.items() if d > akhir), Decimal(0))
    h.update(masuk=datang, tunda=tunda, pesan=max(0, ke_atas(target - st - datang)))
    if lt is None:
        return h
    diterima = Decimal(0)
    h["risiko"] = False
    for day in range(min(lt, hari)):
        d = awal + timedelta(days=day)
        diterima += jadwal.get(d, Decimal(0))
        defisit = p * (day + 1) / hari - st - diterima
        if defisit > 0:
            h.update(
                risiko=True, riskqty=ke_atas(defisit), tanggal_risiko=d.isoformat()
            )
            break
    h["hari_dinilai"] = min(lt, hari)
    h["lintas_bulan"] = lt > hari
    return h


def fakta_stok(h: dict[str, Any], s: dict[str, Any]) -> list[tuple[str, str]]:
    sku, nama = h["sku"], h["nama"]
    periode = bulan(s["periode"])
    tag = f"{nama} ({sku})"
    bukti: list[tuple[str, str]] = [
        (
            f"{tag}, {periode}: prediksi {angka(h['prediksi'])} unit dibulatkan ke atas menjadi "
            f"{ke_atas(h['prediksi'])} unit. Cadangan 15% dari prediksi, dibulatkan ke atas, "
            f"adalah {h['buffer']} unit. Target stok {h['target']} unit.",
            s["sumber"] + " " + h["sumber"] + "; " + ATURAN,
        )
    ]
    if h["stok"] is None:
        bukti.append(
            (
                f"Kecukupan stok dan jumlah yang perlu dipesan untuk {tag} belum bisa ditentukan. Target stok adalah jumlah yang ingin tersedia saat awal bulan. "
                "Masukkan stok awal bulan serta jumlah dan tanggal kedatangan barang yang sudah pasti. "
                "Isi 0 jika sudah dipastikan tidak ada kiriman.",
                "Cakupan inventori yang dipilih",
            )
        )
    else:
        asal = h["sumber_angka"]
        prefix = "SIMULASI. " if "simulasi" in asal.casefold() else ""
        bukti.append(
            (
                prefix
                + f"{tag}: stok awal {angka(h['stok'])} unit. Kebutuhan sebelum kiriman = "
                f"maksimum dari 0 dan target {h['target']} dikurangi stok, dibulatkan ke atas: "
                f"{h['base']} unit. Prioritas N-HiTS sebelum kiriman: {h['prioritas']}.",
                asal + "; " + ATURAN,
            )
        )
        if h["masuk"] is None:
            bukti.append(
                (
                    prefix
                    + "Jadwal barang masuk belum diisi. Jumlah pesanan tambahan setelah "
                    "memperhitungkan kiriman masih terbuka.",
                    asal,
                )
            )
        else:
            bukti.append(
                (
                    prefix
                    + f"{tag}: {angka(h['masuk'])} unit dijadwalkan masuk selama {periode}. "
                    f"Pesan tambahan {h['pesan']} unit = maks(0, pembulatan ke atas dari "
                    f"{h['target']} − {angka(h['stok'])} − {angka(h['masuk'])}). "
                    + (
                        f"Kiriman {angka(h['tunda'])} unit setelah akhir bulan dikeluarkan."
                        if h["tunda"]
                        else ""
                    ),
                    asal + "; penyesuaian barang masuk",
                )
            )
        if h["lead"] is None:
            bukti.append(
                (
                    prefix
                    + "Lead time pemasok belum tersedia. Waktu terjadinya kekurangan sebelum "
                    "kiriman baru tiba belum dapat dinilai.",
                    asal,
                )
            )
        elif h["risiko"] is not None:
            pesan = (
                f"Perkiraan kekurangan pertama pada {h['tanggal_risiko']}, sekitar {h['riskqty']} unit. "
                "Coba majukan jadwal kiriman atau cek pemasok yang bisa mengirim lebih cepat."
                if h["risiko"]
                else "Perkiraan stok mencukupi hingga akhir rentang yang diperiksa."
            )
            if h["lead"] == 0:
                pesan = "Kiriman baru diasumsikan tiba di awal hari pemesanan."
            bukti.append(
                (
                    prefix
                    + f"Lead time {h['lead']} hari, dengan penjualan diasumsikan merata sepanjang bulan. {pesan} "
                    + (
                        f"Penilaian terbatas pada {h['hari_dinilai']} hari dalam bulan prediksi."
                        if h["lintas_bulan"]
                        else ""
                    ),
                    asal + "; proyeksi dari prediksi bulanan",
                )
            )
    if h["flag"] != "tersedia":
        bukti.append(
            (
                f"{tag} ditandai {h['flag'].replace('_', ' ')}. Periksa rekomendasi secara manual sebelum memesan.",
                s["sumber"] + " " + h["sumber"],
            )
        )
    return bukti


def jelaskan_alert(q, indeks, daftar, file):
    """Report the backend's purchasing unit without reconstructing missing attributes."""
    ids, ambiguous = indeks.nama_produk(q)
    if ambiguous or len(ids) > 1:
        return info("Pilih satu SKU untuk melihat saran pembelian dashboard.", "ambigu")
    if not daftar:
        return info(
            "Belum ada data alert pembelian. Kecukupan stok belum dapat disimpulkan.",
            "kosong",
        )
    if not ids:
        ids = [k for k in daftar if f" {normal(k)} " in f" {q} "]
    if len(ids) > 1:
        return info("Pilih satu SKU untuk melihat saran pembelian dashboard.", "ambigu")
    if not ids and not cocok(
        "daftar|apa saja|mana saja|produk mana|sku mana|prioritas|tampilkan|sebutkan|kritis|kulak|dulu",
        q,
    ):
        return info("Sebutkan satu SKU untuk melihat saran pembelian dashboard.")
    if ids and any(k not in daftar for k in ids):
        return info(
            f"Data dashboard untuk {', '.join(ids)} belum tersedia. Stok belum bisa dinilai.",
            "kosong",
        )
    selected = ids or list(daftar)[:8]
    facts = []
    for k in selected:
        row = daftar[k]
        unit, buy = row["satuanStok"], row["satuanBeli"]
        ref = f"{file} {row['lokasi']}"
        qty = row["saranJumlahBeli"]
        verdict = (
            f"Saran dashboard: {angka(qty)} {buy}."
            if qty is not None and buy
            else "Jumlah pembelian belum dapat dipastikan."
        )
        details = [f"{row['nama']} ({k}). {verdict}"]
        if unit:
            for key, title in (
                ("stokSaatIni", "Stok saat ini"),
                ("titikPesanUlang", "Titik pesan ulang"),
                ("prediksiKebutuhan30Hari", "Kebutuhan 30 hari"),
                ("stokPengaman", "Cadangan"),
                ("selisihKebutuhanStok", "Kekurangan"),
            ):
                if row[key] is not None:
                    details.append(f"{title} {angka(row[key])} {unit}.")
            if buy and row["isiPerPembelian"]:
                details.append(f"Isi per {buy} {angka(row['isiPerPembelian'])} {unit}.")
        if row["leadTimeHari"] is not None:
            details.append(f"Waktu pengiriman {row['leadTimeHari']} hari.")
        if (
            not unit
            or not buy
            or row["leadTimeHari"] is None
            or not row["isiPerPembelian"]
        ):
            details.append("Rincian pemasok atau satuan belum lengkap.")
        facts.append((" ".join(details), ref))
    return format_stok(
        "stok_dashboard",
        f"Alert dashboard 30 hari · {file} · hanya SKU yang tercantum",
        facts,
        selected,
    )


def jawab_stok(
    pertanyaan: str,
    indeks: Pencarian,
    sebelumnya: list[str] | tuple[str, ...],
    inv: dict[str, dict[str, Any]],
    mode: str,
    alert_data: dict[str, dict[str, Any]] | None,
    file_alert: str,
) -> dict[str, Any]:
    s = indeks.s
    q = normal(pertanyaan)
    raw = indeks.intent_text(pertanyaan)
    if produk_tidak_lengkap(normal(raw)):
        return info("Sebutkan kode SKU setiap produk agar perbandingan lengkap.")
    if cocok("omzet|omset|harga|modal|rupiah|laba|diskon|biaya", q):
        return info(
            "Perhitungan rupiah memerlukan data harga terpisah.", "di_luar_data"
        )
    if cocok(
        "stok minimum|stok kritis|titik pesan ulang|reorder point|dashboard|"
        "satuan beli|berapa sak|berapa dus|berapa karton",
        q,
    ):
        if re.search(r"\b20\d\d\b", raw) or any(
            cocok(b.lower(), q) for b in NAMA_BULAN
        ):
            return info(
                "Alert dashboard menggunakan jendela 30 hari operasional. "
                "Untuk rencana bulanan spesifik, tanyakan tanpa menyebut alert dashboard.",
                "periode",
            )
        return jelaskan_alert(q, indeks, alert_data, file_alert)
    if (
        not periksa_waktu(raw, s)
        or (sebut_bulan(q, s["lalu"]) and not sebut_bulan(q, s["periode"]))
        or cocok("hari ini|sekarang|bulan ini|kemarin|minggu ini|bulan depan", q)
    ):
        return info(
            "Rekomendasi ini untuk posisi awal "
            + bulan(s["periode"])
            + ". Gunakan data forecast dan stok awal yang sesuai untuk periode lain.",
            "periode",
        )
    ids, ambigu = indeks.nama_produk(q)
    tanpa_angka_produk = " " + normal(raw) + " "
    for k in ids + ambigu:
        for label in (s["katalog"][k]["nama"], k):
            tanpa_angka_produk = tanpa_angka_produk.replace(
                " " + normal(label) + " ", " "
            )
    tanpa_angka_produk = re.sub(
        r"\b(?:19|20)\d{2}(?:\s+(?:0[1-9]|1[0-2]))?\b", " ", tanpa_angka_produk
    )
    tanpa_angka_produk = re.sub(
        r"\b(?:top|teratas)\s+\d{1,2}\b|\b\d{1,2}\s+(?:produk|barang|sku|teratas)\b",
        " ",
        tanpa_angka_produk,
    )
    if re.search(r"\b\d+\b", tanpa_angka_produk):
        return info(
            "Angka skenario dari kalimat bebas tidak menimpa snapshot stok sistem. "
            "Gunakan pertanyaan langsung tanpa mengubah angka stok manual.",
            "skenario",
        )
    if ambigu:
        return info(
            "Nama ini dimiliki beberapa SKU. Sebutkan satu kode: "
            + ", ".join(ambigu)
            + ".",
            "ambigu",
        )
    if not ids and cocok("yang tadi|produk tadi|sku tadi|keduanya|produk tersebut", q):
        ids = list(sebelumnya)
        if not ids:
            return info("Sebutkan SKU terlebih dahulu.")
    if ids:
        for bagian in re.split(r"\b(?:dan|vs|versus)\b", normal(raw))[1:]:
            if "produkterpilih" not in bagian and not cocok(
                "mengapa|kenapa|kapan|berapa|apa|bagaimana|alasan|jelaskan|"
                "prioritas|barang masuk|lead time|risiko|sku tadi",
                bagian,
            ):
                return info(
                    "Ada bagian yang belum cocok dengan katalog: "
                    + bagian
                    + ". Sebutkan kode SKU."
                )
    umum = cocok(
        "rumus|apa itu|apa arti|cara (?:meng)?hitung|cara kerja|arti prioritas", q
    )
    if umum and not ids:
        return format_stok(
            "stok_panduan",
            "Aturan rekomendasi stok",
            [
                (
                    "Target bulanan per SKU = prediksi dibulatkan ke atas + cadangan. "
                    "Cadangan = 15% prediksi dibulatkan ke atas. Saran dasar menutup selisih target dan stok awal. "
                    "Jika ada kekurangan, prioritas TINGGI untuk prediksi minimal 20 unit dan SEDANG untuk prediksi di bawah 20 unit; selebihnya AMAN.",
                    ATURAN,
                ),
                (
                    "Untuk rencana pesanan baru, kurangi kiriman terkonfirmasi yang tiba dalam bulan target. "
                    "Risiko sebelum pemasok tiba dinilai terpisah menggunakan rata-rata unit terjual per hari dan tanggal kiriman. "
                    "Dashboard dapat memberi angka berbeda dalam kemasan beli untuk jendela 30 hari.",
                    "Perhitungan skenario dan alert backend",
                ),
            ],
        )
    ranking = cocok(
        "prioritas|prioritaskan|didahulukan|terbesar|teratas|top|produk mana|produk apa|sku mana|daftar|paling",
        q,
    )
    if (
        ranking
        and not ids
        and cocok("pupuk|pestisida|fungisida|kategori|merek|hanya|khusus", q)
    ):
        return info(
            "Peringkat restok tersedia per SKU. Sebutkan SKU untuk membatasi kelompok."
        )
    if ranking and not ids:
        kosakata = set(
            (
                "restok restock stok persediaan prioritas diprioritaskan prioritaskan didahulukan top peringkat teratas terbesar "
                "paling tinggi dahulu perlu dipesan dibeli disiapkan habis kehabisan yang untuk sku produk barang mana "
                "apa saja dulu duluan harus beli pesan pesanannya banyak jumlahnya sebaiknya saya kami kita saat pada periode "
                "bulan di dari daftar tampilkan sebutkan dan kenapa tolong rekomendasi risiko berisiko tiga lima ini seluruh "
                "sku produk semua urutan berdasarkan jumlah tambahan unit kekurangan direstok direstock direstockkan paling mendesak prioritasnya tinggi mendesak tolong tunjukkan butuh membutuhkan perlu diisi ulang mana yang rekomendasinya"
            ).split()
        )
        kosakata.update(b.lower() for b in NAMA_BULAN)
        token_asing = [w for w in q.split() if not w.isdigit() and w not in kosakata]
        if token_asing:
            return info(
                "Bagian «"
                + " ".join(token_asing)
                + "» belum dikenali. Untuk produk tertentu sebutkan kode SKU. "
                "Untuk peringkat, coba ‘3 SKU prioritas restok’."
            )
    if not ids and not ranking:
        kandidat = [] if rujukan_jelas(q) else indeks.sarankan(q)
        return info(
            "Sebutkan SKU, misalnya ‘Berapa restok KCL dan kenapa?’."
            + (" Kandidat: " + ", ".join(kandidat) if kandidat else "")
        )
    if not ids or (ranking and len(ids) > 1):
        pool = ids or list(s["katalog"])
        semua = [hitung_stok(s["katalog"][k], s, inv.get(k)) for k in pool]
        lengkap = [h for h in semua if h["pesan"] is not None]
        terpilih = sorted(
            (h for h in lengkap if h["pesan"] > 0 or h["risiko"]),
            key=lambda h: (h["risiko"] is not True, -h["pesan"], h["sku"]),
        )
        n = batas_peringkat(q, 5)
        if not 1 <= n <= 25:
            return info("Pilih 1 sampai 25 SKU untuk peringkat.")
        cakupan = f"{mode} · jumlah pesanan dapat dihitung untuk {len(lengkap)} dari {len(pool)} SKU"
        if not terpilih:
            return info(
                cakupan
                + (
                    ". Pada SKU dengan jadwal lengkap, tidak ditemukan kebutuhan tambahan atau risiko yang terdeteksi."
                    if lengkap
                    else ". Lengkapi data stok dan kiriman untuk menentukan prioritas."
                )
            )
        fakta: list[tuple[str, str]] = []
        for h in terpilih[:n]:
            risiko = (
                "ada potensi kekurangan sebelum pemasok tiba"
                if h["risiko"]
                else "risiko waktu belum dinilai"
                if h["risiko"] is None
                else "stok diperkirakan cukup selama lead time yang dinilai"
            )
            fakta.append(
                (
                    f"{mode}. {h['nama']} ({h['sku']}): target {h['target']}, stok awal {angka(h['stok'])}, "
                    f"kiriman bulan ini {angka(h['masuk'])}, pesan tambahan {h['pesan']} unit; {risiko}. "
                    f"Riwayat: {h['flag'].replace('_', ' ')}.",
                    s["sumber"] + " " + h["sumber"] + "; " + h["sumber_angka"],
                )
            )
        return format_stok(
            "stok_peringkat",
            cakupan
            + ". Urutan mendahulukan risiko sebelum pemasok tiba, kemudian jumlah pesanan terbesar.",
            fakta,
            [h["sku"] for h in terpilih[:n]],
        )
    fakta = []
    for k in ids:
        fakta.extend(fakta_stok(hitung_stok(s["katalog"][k], s, inv.get(k)), s))
    return format_stok(
        "stok_produk", f"{mode} · rencana stok bulan {bulan(s['periode'])}", fakta, ids
    )


def analisis(
    pertanyaan: str,
    indeks: Pencarian,
    sebelumnya: list[str] | tuple[str, ...] = (),
    konteks_stok: tuple[
        dict[str, dict[str, Any]], str, dict[str, dict[str, Any]] | None, str
    ]
    | None = None,
) -> dict[str, Any]:
    q = normal(pertanyaan)
    masked = indeks.intent_text(pertanyaan)
    if lintas_bulan(masked):
        return _batas_bulan(indeks.s)
    if (
        "produkterpilih" not in masked
        and minta_panduan(q)
        and periksa_waktu(masked, indeks.s)
    ):
        return _jawab_panduan(q, indeks)
    if cocok(POLA_STOK, normal(masked)) or cocok(
        "alert dashboard|alert pembelian|berapa sak|berapa dus|berapa karton", q
    ):
        data = (
            ({}, "Tanpa inventori", None, "") if konteks_stok is None else konteks_stok
        )
        return jawab_stok(pertanyaan, indeks, sebelumnya, *data)
    return analisis_penjualan(pertanyaan, indeks, sebelumnya)


# ---------------------------------------------------------------------------
# Anti-halusinasi validator (cek_narasi)
# ---------------------------------------------------------------------------


def opsi_narasi(fakta: dict[str, str]) -> dict[str, list[str]]:
    """Only allow complete statements derived on the server, per evidence ID."""
    options = {}
    for key, fact in fakta.items():
        options[key] = [fact]
        # Parse only the canonical product evidence from satu_bukti().
        row = re.match(
            r"^.*? \(([^()]+)\)(?: —|,) prediksi (\w+ \d{4}) ([\d.,]+) unit, "
            r"aktual (\w+ \d{4}) ([\d.,]+) unit, selisih (-?[\d.,]+) unit, "
            r"perubahan ([+-]?[\d.,]+%|tidak terdefinisi karena aktual nol)\.(?: Status:|$)",
            fact,
        )
        if not row:
            continue
        sku, bulan_pred, pred, bulan_akt, akt, delta, pct = row.groups()
        options[key] += [
            f"Prediksi {sku} {bulan_pred} adalah {pred} unit.",
            f"Penjualan {sku} yang tercatat pada {bulan_akt} adalah {akt} unit.",
        ]
        if delta.lstrip("-") != "0,00":
            direction = "turun" if delta.startswith("-") else "naik"
            options[key].append(
                f"{sku} diprediksi {direction} {delta.lstrip('-')} unit."
            )
            if pct.endswith("%") and pct.lstrip("-") != "0,00%":
                options[key].append(f"{sku} diprediksi {direction} {pct.lstrip('-')}.")
    return options


def cek_narasi(data: Any, fakta: dict[str, str]) -> list[str]:
    """Fail closed: bind each sentence, unit, period and SKU to its evidence."""
    rows = data.get("kalimat") if isinstance(data, dict) else None
    if not isinstance(rows, list) or not 1 <= len(rows) <= 3:
        raise ValueError("Format narasi tidak cocok.")
    options = opsi_narasi(fakta)
    lines = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Klaim tidak valid.")
        refs = row.get("bukti")
        if (
            not isinstance(refs, list)
            or len(refs) != 1
            or not isinstance(refs[0], str)
            or refs[0] not in options
        ):
            raise ValueError("Setiap klaim harus merujuk satu ID bukti yang cocok.")
        ref = refs[0]
        value = row.get("teks")
        if not isinstance(value, str) or value.strip() not in options[ref]:
            raise ValueError("Klaim di luar daftar fakta.")
        # Never render free-form provider text, even when it looks numeric.
        line = options[ref][options[ref].index(value.strip())] + f" [{ref}]"
        if line not in lines:
            lines.append(line)
    return lines


def validate_stock_highlights(data: Any, bukti: dict[str, str]) -> list[str]:
    pilihan = data.get("pilihan") if isinstance(data, dict) else None
    if (
        not isinstance(pilihan, list)
        or not 1 <= len(pilihan) <= 3
        or not all(isinstance(k, str) and k in bukti for k in pilihan)
    ):
        raise ValueError("ID bukti restok tidak valid.")
    return ["Sorotan: " + ", ".join("[" + k + "]" for k in dict.fromkeys(pilihan))]


# ---------------------------------------------------------------------------
# Stateless multi-turn state extraction (menggantikan variabel global notebook)
# ---------------------------------------------------------------------------


RESET = r"mulai (?:dari awal|ulang|topik baru)|ganti topik|topik baru|reset|lupakan (?:semua|tadi|sebelumnya)"
OTHER = r"produk lain|barang lain|sku lain|yang lain"
BULK = r"semua|seluruh|toko|peringkat|top|terlaris|laris|terjual paling banyak|daftar|katalog|omzet|omset|kanal|tertinggi|terendah|apa saja|apa aja|barang apa|produk apa|mana yang"
STOCK_SLANG = r"nyetok|nyetokin|kulakan|ngestok|nambah stok|kehabisan|abis|stokku|restokin|restocknya"
WHY = r"kenapa|mengapa|kok|sebab|penyebab|alasan"
FOLLOW = (
    r"stoknya|stok|cukup|persediaan|itu|ini|tadi|tersebut|keduanya|dua produk|dua duanya|"
    r"terus|lanjut|artinya|maksudnya|kenapa|mengapa|berapa|turun|naik|selisih|nya|gimana|jelaskan|persen"
)
DEFINITION = r"apa arti|apa itu|apa maksud|apa beda|apa bedanya|pengertian|jelaskan istilah|cara menghitung|rumus|cakupan data|arti dari"
POPULAR = r"terlaris|laris|paling laku|terbanyak terjual|terjual paling banyak|paling banyak terjual|paling banyak dibeli"


_SHORT_WORDS = {
    "brp": "berapa",
    "brapa": "berapa",
    "gmn": "bagaimana",
    "gimana": "bagaimana",
    "gimna": "bagaimana",
    "klo": "kalau",
    "yg": "yang",
    "udh": "sudah",
    "skrg": "sekarang",
    "knp": "kenapa",
    "trs": "terus",
    "trus": "terus",
    "kalo": "kalau",
    "gini": "begini",
    "msih": "masih",
    "msh": "masih",
    "sampe": "sampai",
    "kedepan": "ke depan",
    "bln": "bulan",
    "gk": "nggak",
    "ngga": "nggak",
    "stokny": "stoknya",
    "brg": "barang",
    "bkl": "bakal",
    "abis": "habis",
    "stock": "stok",
    "stocknya": "stoknya",
}
_SHORT_PATTERN = re.compile(r"\b(?:" + "|".join(_SHORT_WORDS) + r")\b", re.I)


def bersihkan_pertanyaan(text: str) -> str:
    text = re.sub(
        r"^(?:halo|hai|hi|hello|selamat (?:siang|pagi|sore|malam))\b[\s,!.:]*",
        "",
        text.strip(),
        flags=re.I,
    )
    return _SHORT_PATTERN.sub(lambda m: _SHORT_WORDS[m[0].casefold()], text)


def _stock(q: str) -> bool:
    return cocok(POLA_STOK + "|" + STOCK_SLANG, q)


# Fokus direkonstruksi dari pesan pengguna untuk tiap permintaan, tanpa memori global.
_Topic = Literal[
    "sales",
    "balance",
    "plan",
    "alert",
    "popular",
    "guide",
    "trend_up",
    "trend_down",
]


@dataclass(frozen=True)
class _Focus:
    last: str = ""
    topic: _Topic = "sales"
    products: tuple[str, ...] = ()
    pair: tuple[str, ...] = ()
    candidates: tuple[str, ...] = ()
    pending: str = ""
    issue: str = ""
    note: str | None = None


_ORDINALS = {
    "pertama": 0,
    "kesatu": 0,
    "satu": 0,
    "1": 0,
    "ke 1": 0,
    "kedua": 1,
    "dua": 1,
    "2": 1,
    "ke 2": 1,
    "ketiga": 2,
    "3": 2,
    "ke 3": 2,
}
_CHOICE_SUFFIX = r"(?: (?:saja|aja|dong|ya|yah|deh|kak|tolong|makasih)){0,5}"


def _select(text: str, idx: Pencarian, state: _Focus) -> str | None:
    """Gabungkan hanya jawaban pilihan yang sah dengan permintaan tertunda."""
    if not state.pending:
        return None
    short = re.sub(
        r"^(?:(?:saya|aku|pilih|yang|sku|kode|nomor|no|maksudku|maksudnya) ){1,5}",
        "",
        normal(text),
    )
    short = re.sub(_CHOICE_SUFFIX + r"$", "", short)
    pos = _ORDINALS.get(short)
    if pos is not None and pos < len(state.candidates):
        selected = state.candidates[pos]
    else:
        selected = next((k for k in state.candidates if normal(k) == short), None)
    if not selected:
        return None

    def replace(m):
        return selected if selected in idx.nama.get(normal(m[0]), []) else m[0]

    return idx.alias.sub(replace, state.pending)


# Periksa kata sisa sesudah menghapus penanda wacana dan rentang waktu.
# Nama asing yang tersisa harus memicu klarifikasi, termasuk setelah "kalau".
_DISCOURSE = re.compile(
    r"\b(?:(?:kalau|kalo|jika|jadi|nah|terus|lalu) (?:be)?gitu|"
    r"(?:kalau|kalo|jika) (?:demikian|seperti itu)|(?:kira ){1,2}kira|"
    r"(?:sampai|hingga|sampe|sampai dengan|buat|untuk|sampai ke) (?:di )?(?:akhir|ujung|pertengahan) bulan(?: ini)?|"
    r"akhir bulan|menurut (?:kamu|anda)|ngomong ngomong|"
    r"nih|deh|sih|dong|kak|min|nah|ya|yah|lho|loh|tuh|gitu|begitu)\b"
)
_FOLLOWUP_WORDS = frozenset(
    (
        "stok stoknya stock sisa sisanya sekarang saat ini tadi nya produknya barangnya "
        "produk tersebut yang barusan sku untuk terus lalu apakah masih kira cukup cukupkah "
        "aman ga gak ngak enggak engga nggak tidak bagaimana kalau kalo jika jadi perlu "
        "harus aku saya kita beli pesan dibeli dipesan restok restock berapa banyak unit "
        "kulak kulakan nyetok kehabisan bakal bisa akan habis abis kapan risiko gudang di "
        "ada persediaan persediaannya kenapa mengapa kok sebab penyebab penyebabnya alasan "
        "alasannya dijelaskan jelaskan lebih detail hasilnya hasil maksudnya artinya apa "
        "prediksi prediksinya penjualan penjualannya naik turun selisih beda persen "
        "dibanding dibandingkan dengan bandingkan keduanya dua kedua bulan sebelumnya aktual "
        "hari tolong berarti saja semua ulang dan sudah terkini jumlah jumlahnya buat barang "
        "dulunya stokku kemungkinan tersedia minta soal jenis lagi itu cukupnya kekurangan "
        "nggaknya belinya tambahin butuh perluin cek tersisa jadinya malah habisnya satu "
        "pertama kesatu nomor no akhir sampai nanti tahan habiskan posisi saldo aktualnya "
        "dashboard saran rekomendasi alert pengiriman pemasok mencukupi sampe hingga bakalan "
        "besok depan seminggu sebulan minggu ke dapat benar betul mesti taruh bisakah kurang "
        "bantu cekin tambahkan sekiranya banget tersebutkah demikian biar kira-kira dilihat "
        "kiranya belum sekalian sewajarnya "
    ).split()
)


def rujukan_jelas(q: str) -> bool:
    rest = _DISCOURSE.sub(" ", q)
    # Angka yang dikutip pengguna hanya menandai pertanyaan, tidak masuk perhitungan.
    if cocok("beli|kulak|pesan|dibeli|dipesan", q) and cocok(
        "berarti|harus|sama dengan|mesti|perlu", q
    ):
        rest = re.sub(r"\b\d+(?: \d+)?(?= unit\b|$)", " ", rest)
    return bool(rest.strip()) and set(rest.split()) <= _FOLLOWUP_WORDS


def produk_tidak_lengkap(q: str) -> bool:
    """Nama lengkap sudah ditandai sebelum memeriksa konjungsi."""
    if "produkterpilih" not in q:
        return False
    fragments = re.split(r"\b(?:dan|atau|vs|versus)\b", q)
    if len(fragments) < 2:
        return False
    for part in fragments:
        if "produkterpilih" in part:
            continue
        if not part.strip():
            return True
        stop = {
            "lead",
            "time",
            "risiko",
            "prioritas",
            "cadangan",
            "barang",
            "masuk",
            "aktualnya",
            "realisasi",
            "berapa",
            "persentase",
            "proyeksi",
            "stok",
            "restok",
            "saran",
            "pengaman",
            "perubahan",
            "alasannya",
            "penjelasannya",
            "perbandingan",
            "kebutuhan",
            "titik",
            "minimum",
            "prediksi",
            "pembelian",
        }
        stop.update(m.casefold() for m in NAMA_BULAN)
        if any(
            t not in _FOLLOWUP_WORDS and t not in stop and not t.isdigit()
            for t in part.split()
        ):
            return True
    return False


_ALERT_WORDS = r"stok minimum|stok kritis|titik pesan ulang|reorder point|alert|satuan beli|berapa (?:sak|dus|karton)"
_STOCK_WORDS = r"stok|stoknya|persediaan(?:nya)?|saldo|sisa|sisanya|stokku|tersisa"
_ADEQUACY = r"cukup|cukupkah|mencukupi|aman|habis|kehabisan|kekurangan|tahan|risiko"
_NOW = r"sekarang|hari ini|saat ini|terkini|real time"
_SHORT_ITEM = re.compile(
    r"(?:(?:terus|lalu|kalau|kalo|bagaimana|dengan|untuk|yang|dan|produk|sku|nah|sama|selanjutnya) ){0,6}"
    r"produkterpilih(?: (?:bagaimana|sendiri|tadi|ya|dong|nih|aja|saja)){0,4}"
)
_BOTH = r"keduanya|dua produk tadi|kedua produk|dua duanya|dua barang tadi"
_ORDINAL = re.compile(
    r"\b(?:yang|produk|barang|sku|nomor) (pertama|kesatu|kedua|1|2|ke 1|ke 2)\b"
)
_STOCK_TOPICS = {"balance", "plan", "alert"}


def _stock_topic(q: str, prior: _Topic) -> _Topic:
    if cocok(_ALERT_WORDS, q) or (cocok("dashboard", q) and _stock(q)):
        return "alert"
    stock = cocok(_STOCK_WORDS, q)
    if stock and cocok(_NOW, q):
        return "balance"
    if cocok(
        "kulak|pesan|beli|restok|restock|cadangan|target|awal bulan|akhir bulan|rencana|kehabisan|kiriman|lead time",
        q,
    ):
        return "plan"
    if (
        stock
        and not cocok(_ADEQUACY, q)
        and cocok(
            "berapa|cek|jumlah|tersisa|sisa|sisanya|ada|aktual|tercatat|tersedia|saldo",
            q,
        )
    ):
        return "balance"
    if (
        prior == "balance"
        and cocok(WHY, q)
        and not cocok(r"prediksi|penjualan|forecast|aktual|selisih", q)
    ):
        return "balance"
    if (stock or cocok(_ADEQUACY, q)) and prior == "balance":
        return "balance"
    if _stock(q) or stock or cocok(_ADEQUACY, q):
        return "plan"
    return "sales"


def _metric_reply(q: str) -> bool:
    """Jawaban atas klarifikasi peringkat boleh memuat metrik, bulan dan tahun."""
    if not cocok(
        r"aktual|realisasi|tercatat|terjual|penjualan|prediksi|forecast|omzet|omset|rupiah|unit",
        q,
    ):
        return False
    allowed = {
        "yang",
        "berdasarkan",
        "jumlah",
        "dari",
        "untuk",
        "periode",
        "bulan",
        "lalu",
        "sebelumnya",
        "pada",
        "aja",
        "saja",
        "ya",
        "dong",
        "aktual",
        "realisasi",
        "tercatat",
        "terjual",
        "penjualan",
        "prediksi",
        "forecast",
        "omzet",
        "omset",
        "rupiah",
        "unit",
        "kalau",
        "kalo",
        "pilih",
        "saya",
        "aku",
        "total",
        "nilai",
    }
    allowed.update(w for name in NAMA_BULAN for w in (name.lower(), name[:3].lower()))
    return all(t in allowed or t.isdigit() for t in q.split())


def _advance(message: str, idx: Pencarian, previous: _Focus) -> _Focus:
    """Selesaikan satu giliran sebelum memilih sumber. Tidak menyalin nilai dari riwayat."""
    raw = bersihkan_pertanyaan(message)
    choice = _select(raw, idx, previous)
    text = choice or raw
    q = normal(idx.intent_text(text))
    ids, options = idx.nama_produk(normal(text))
    if cocok(RESET, q):
        return _Focus(
            issue="Baik, kita mulai topik baru. Produk apa yang ingin dibahas?"
        )
    if not ids and not options and cocok(OTHER, q):
        return _Focus(
            issue="Produk lain yang mana? Tuliskan nama atau kode SKU yang ingin dibahas."
        )
    # Koreksi eksplisit menggantikan produk, bukan permintaan perbandingan.
    if re.match(r"^bukan\s+", text, re.I) and (len(ids) > 1 or options):
        parts = re.split(
            r"(?:,|\b(?:tapi|melainkan|maksud(?:nya|ku| (?:saya|aku))?)\b)\s*",
            text,
            flags=re.I,
        )
        correction = parts[-1].strip()
        if len(parts) > 1 and idx.nama_produk(normal(correction)) != ([], []):
            text = correction
            ids, options = idx.nama_produk(normal(text))
            q = normal(idx.intent_text(text))
    if not ids and not options and minta_panduan(q):
        return _Focus(last=text, topic="guide")
    if not options and produk_tidak_lengkap(q):
        return _Focus(
            issue="Ada nama produk yang belum dikenali. Sebutkan kode SKU setiap produk."
        )
    if (
        not ids
        and not options
        and previous.topic in ("trend_up", "trend_down")
        and _metric_reply(q)
    ):
        direction = "naik" if previous.topic == "trend_up" else "turun"
        text = f"Produk yang {direction} {text}"
        q = normal(idx.intent_text(text))
    if not ids and not options and previous.topic == "popular" and _metric_reply(q):
        text = f"{batas_peringkat(normal(previous.last), 1)} produk terlaris {text}"
        q = normal(idx.intent_text(text))
    if not ids and not options and cocok(POPULAR, q):
        return _Focus(last=text, topic="popular")
    if (
        not ids
        and not options
        and not _stock(q)
        and cocok("barang|produk|apa saja|apa aja|mana|daftar", q)
    ):
        if cocok("turun|menurun|anjlok", q):
            return _Focus(last=text, topic="trend_down")
        if cocok("naik|meningkat", q):
            return _Focus(last=text, topic="trend_up")

    if options:
        # Selesaikan satu kelompok nama sekaligus. Urutan pilihan sama dengan yang ditampilkan.
        candidates = next(
            (
                tuple(idx.nama[normal(m[0])])
                for m in idx.alias.finditer(text)
                if set(idx.nama.get(normal(m[0]), [])).intersection(options)
            ),
            tuple(options),
        )
        topic = (
            previous.topic
            if _SHORT_ITEM.fullmatch(q)
            else _stock_topic(q, previous.topic)
        )
        return _Focus(last=text, topic=topic, pending=text, candidates=candidates)
    if previous.candidates and not ids and not cocok(BULK + "|" + DEFINITION, q):
        if not cocok(
            r"omzet|transaksi|ringkasan|per kanal|total|semua|daftar|reset", q
        ):
            return previous

    note = (
        "Melanjutkan perbandingan sebelumnya."
        if choice and re.search(POLA_BANDING, q)
        else None
    )
    if (
        len(ids) == 1
        and len(previous.products) == 1
        and ids[0] != previous.products[0]
        and re.fullmatch(
            r"(?:kalau )?(?:bandingkan|dibandingkan|dibanding) (?:sama |dengan )?produkterpilih(?: bagaimana)?",
            q,
        )
    ):
        ids = [previous.products[0], ids[0]]
        text = "Bandingkan " + " dan ".join(ids)
        q = normal(idx.intent_text(text))

    topic = _stock_topic(q, previous.topic)
    if ids and _SHORT_ITEM.fullmatch(q) and previous.topic in _STOCK_TOPICS:
        topic = previous.topic
    pair = tuple(ids) if len(ids) == 2 else ()
    if (
        len(ids) == 1
        and len(previous.products) == 1
        and tuple(ids) != previous.products
    ):
        pair = previous.products + tuple(ids)

    if choice and len(ids) == 1 and len(previous.candidates) == 2:
        pair = previous.candidates

    if not ids and not cocok(BULK + "|" + DEFINITION, q):
        both = cocok(_BOTH, q)
        ordinal = _ORDINAL.search(q)
        focus = previous.products
        if both:
            if not previous.pair:
                return _Focus(issue="Sebutkan dua SKU yang ingin dibandingkan.")
            focus = previous.pair
        elif ordinal:
            if not previous.pair:
                return _Focus(
                    issue="Urutan produk belum jelas. Sebutkan kode SKU yang ingin diperiksa."
                )
            focus = (previous.pair[_ORDINALS[ordinal[1]]],)
        possible = (
            topic in _STOCK_TOPICS
            or both
            or ordinal
            or cocok(FOLLOW, q)
            or cocok(
                r"prediksi(?:nya)?|forecast|aktual(?:nya)?|penjualan(?:nya)?|bagaimana|alasan",
                q,
            )
            or re.search(POLA_LANJUTAN, q)
        )
        if focus and possible:
            allowed = rujukan_jelas(_ORDINAL.sub("yang tadi", q))
            if not allowed and topic in _STOCK_TOPICS:
                return _Focus(
                    issue="Boleh sebutkan nama atau SKU produk yang dimaksud?"
                )
            if allowed:
                if len(focus) > 1 and not both:
                    return _Focus(
                        last=text,
                        products=focus,
                        pair=previous.pair,
                        topic=topic,
                        issue="Produk mana yang dimaksud, "
                        + ", ".join(focus)
                        + " atau keduanya?",
                    )
                ids = list(focus)
                pair = previous.pair
                if (
                    previous.topic in _STOCK_TOPICS
                    and topic == "sales"
                    and (
                        both
                        or ordinal
                        or cocok(WHY, q)
                        or q in ("maksudnya", "artinya", "berapa", "kenapa bisa begitu")
                    )
                    and not cocok(
                        r"prediksi|aktual|forecast|penjualan|selisih|persen|turun|naik",
                        q,
                    )
                ):
                    topic = previous.topic
                if ordinal:
                    text = _ORDINAL.sub("yang tadi", normal(text))
                text = " dan ".join(ids) + " " + text
    return _Focus(last=text, topic=topic, products=tuple(ids), pair=pair, note=note)


def _focus(history, idx):
    state = _Focus()
    for msg in (history or [])[-20:]:
        if msg.get("role") == "user" and str(msg.get("content") or "").strip():
            state = _advance(str(msg["content"]), idx, state)
    return state


def extract_conversation_state(history, indeks):
    state = _focus(history, indeks)
    return list(state.products), list(state.candidates) or None, state.last or None


def resolve_turn(message: str, idx: Pencarian, history) -> _Focus:
    return _advance(message, idx, _focus(history, idx))


def _saldo_sekarang(ids, q, inv):
    if (
        re.search(r"\b(?:19|20)\d{2}\b", q)
        or any(cocok(m.lower() + "|" + m[:3].lower(), q) for m in NAMA_BULAN)
        or cocok(
            "bulan lalu|bulan depan|kemarin|minggu lalu|tahun lalu|awal bulan|akhir bulan",
            q,
        )
    ):
        return info(
            "Stok saat ini tidak menunjukkan saldo bulan tertentu. Sebutkan satu periode yang ingin diperiksa.",
            "periode",
        )
    if not ids:
        return info("Sebutkan satu SKU untuk memeriksa stok operasional saat ini.")
    facts = []
    for k in ids:
        it = inv.get(k)
        if not it or it.get("jenis") != "operasional" or it.get("stok") is None:
            line = f"Stok {k} saat ini belum tersedia di data yang diterima. Periksa menu inventori."
            source = "Cakupan inventori operasional"
        elif not it.get("unit"):
            line = (
                f"Data satuan stok {k} belum tersedia. Periksa rincian inventori toko."
            )
            source = it["sumber"]
        else:
            line = f"Stok operasional {k} yang tercatat adalah {angka(it['stok'])} {it['unit']}."
            if cocok(_ADEQUACY + "|restok|kulak", q):
                line += " Kecukupannya perlu dinilai dengan kebutuhan untuk periode yang sama dan jadwal kiriman."
            source = it["sumber"]
        if cocok(WHY, q) and cocok("naik|turun|berkurang|bertambah", q):
            line += (
                " Perubahan stok dan penyebabnya perlu diperiksa dari riwayat mutasi."
            )
        facts.append((line, source))
    return format_stok("stok_kini", "Stok operasional", facts, ids)


def run_stateless_rag(pertanyaan, indeks, history, konteks_stok):
    return jawab_giliran(
        resolve_turn(pertanyaan, indeks, history), indeks, konteks_stok
    )


def jawab_giliran(turn: _Focus, indeks: Pencarian, konteks_stok):
    if turn.issue:
        return info(turn.issue), None
    if turn.candidates:
        return info(
            "Nama produk memiliki beberapa SKU. Pilih kode yang dimaksud: "
            + ", ".join(turn.candidates)
            + ".",
            "ambigu",
        ), None
    text = turn.last
    raw = indeks.intent_text(text)
    q = normal(raw)
    ids = list(turn.products)
    note = turn.note
    if lintas_bulan(raw):
        return _batas_bulan(indeks.s), None
    if not periksa_waktu(raw, indeks.s):
        return analisis(text, indeks, (), konteks_stok), None
    if turn.topic == "guide":
        return _jawab_panduan(q, indeks), None
    if turn.topic in _STOCK_TOPICS and cocok(
        r"seminggu|minggu depan|besok|minggu ini|pekan depan", q
    ):
        return info(
            "Perkiraan bulanan belum cukup untuk menilai stok pada hari atau minggu tertentu. Diperlukan kebutuhan harian, stok dan tanggal kiriman.",
            "periode",
        ), None
    if turn.topic == "balance":
        return _saldo_sekarang(ids, q, konteks_stok[0]), None
    if turn.topic == "alert" and ids and not cocok(_ALERT_WORDS + "|dashboard", q):
        text = "Saran restok dashboard " + " dan ".join(ids)
    stock = turn.topic in _STOCK_TOPICS

    if not ids and not cocok(
        "pupuk|pestisida|kategori|khusus|merek|kanal|shopee|tokopedia|tiktok|offline|kemarin|hari ini|sekarang|bulan ini|bulan depan|minggu ini",
        q,
    ):
        if cocok(POPULAR, q):
            if not cocok(
                "aktual|tercatat|realisasi|prediksi|forecast|diprediksi|bulan lalu|terjual|penjualan",
                q,
            ) and not sebut_bulan(q, indeks.s["lalu"]):
                return info(
                    "Yang dimaksud paling laris berdasarkan jumlah penjualan aktual, omzet, atau prediksi? Sebutkan juga periodenya."
                ), None
            if cocok("omzet|omset|rupiah", q):
                return info("Peringkat omzet memerlukan data dashboard."), None
            predicted = cocok("prediksi|forecast|diprediksi", q)
            which = "prediksi" if predicted else "aktual"
            period = indeks.s["periode" if predicted else "lalu"]
            other = indeks.s["lalu" if predicted else "periode"]
            if sebut_bulan(q, other):
                return info(
                    f"Periode {which} yang tersedia adalah {bulan(period)}.", "periode"
                ), None
            n = batas_peringkat(q, 1)
            return analisis_penjualan(f"{n} SKU dengan {which} tertinggi", indeks), None
        if (
            not stock
            and cocok("turun|menurun|anjlok|naik|meningkat", q)
            and cocok("barang|produk|apa aja|apa saja|mana|daftar|saja", q)
            and not cocok(
                "terbesar|tertinggi|persen|persentase|total|jumlah|berapa|minimal|maksimal",
                q,
            )
        ):
            if not cocok("prediksi|diprediksi|perkiraan|forecast", q):
                return info(
                    "Ingin membandingkan prediksi dengan penjualan aktual bulan sebelumnya atau melihat tren dua bulan aktual? Data tren memerlukan dua periode penjualan."
                ), None
            direction = "penurunan" if cocok("turun|menurun|anjlok", q) else "kenaikan"
            return analisis_penjualan(
                f"{batas_peringkat(q, 5)} produk dengan {direction} terbesar", indeks
            ), None

    if (
        stock
        and not ids
        and not cocok(DEFINITION, q)
        and cocok(
            "ada barang|ada produk|mana yang|barang apa|produk apa|sku mana|prioritas|daftar|paling|apa aja|apa saja|duluan|dulu",
            q,
        )
    ):
        inv, mode, alerts, source = konteks_stok
        if cocok("kategori|pupuk|khusus|merek|pestisida|herbisida|fungisida", q):
            return info("Sebutkan SKU untuk membatasi kelompok produk."), None
        if cocok("hari ini|minggu ini|bulan ini|kemarin|bulan depan", q):
            return info(
                "Data yang tersedia hanya untuk rencana awal "
                + bulan(indeks.s["periode"])
                + ". Sebutkan SKU dan periode yang sesuai.",
                "periode",
            ), None
        if not any(row.get("jadwal") is not None for row in inv.values()):
            if alerts and not cocok("habis|abis|risiko|prediksi", q):
                return jelaskan_alert(
                    "daftar alert dashboard", indeks, alerts, source
                ), None
            return info(
                "Data stok awal dan jadwal kiriman belum lengkap. Untuk menilai risiko kehabisan dan prioritas kulak, diperlukan juga waktu pengiriman pemasok."
            ), None
        return jawab_stok(
            f"{batas_peringkat(q, 5)} SKU prioritas restok", indeks, (), *konteks_stok
        ), None

    if stock:
        if (
            ids
            and cocok("akhir bulan|ujung bulan", q)
            and not cocok("bulan ini|bulan depan", q)
        ):
            note = f"Untuk menilai kecukupan hingga akhir {bulan(indeks.s['periode'])}, periksa stok awal dan tanggal kiriman. Target bulanan saja belum memastikan stok aman setiap hari."
        if not cocok(POLA_STOK, q):
            text = "stok " + text
        if (
            ids
            and cocok("berarti|harus|sama dengan|mesti|perlu", q)
            and cocok("beli|dibeli|pesan|kulak", q)
            and re.search(r"\d", q)
        ):
            text = "Berapa restok " + " dan ".join(ids)
            note = "Prediksi memperkirakan penjualan. Jumlah pembelian bergantung pada stok awal, cadangan dan kiriman yang sudah pasti."
        result = jawab_stok(text, indeks, (), *konteks_stok)
        return result, note
    if (
        ids
        and cocok(WHY, q)
        and not cocok(
            "harga|omzet|laba|kanal|hari ini|kemarin|minggu ini|bulan depan|bulan ini",
            q,
        )
    ):
        result = analisis_penjualan("prediksi " + " dan ".join(ids), indeks)
        note = "Selisih ini membandingkan perkiraan penjualan dengan penjualan tercatat. Penyebab perubahannya belum dapat dipastikan dari angka ini saja."
        if len(ids) == 1 and result.get("baris"):
            delta = result["baris"][0]["delta"]
            if (delta <= 0 and cocok("naik|meningkat", q)) or (
                delta >= 0 and cocok("turun|menurun", q)
            ):
                direction = (
                    "lebih rendah"
                    if delta < 0
                    else "lebih tinggi"
                    if delta > 0
                    else "sama"
                )
                gap = angka(abs(delta)) + " unit " if delta else ""
                note = f"Prediksi {ids[0]} {gap}{direction} dibanding penjualan yang tercatat bulan sebelumnya. Penyebabnya belum bisa dipastikan."
        return result, note
    if ids and cocok("maksudnya|artinya|apa arti|jelaskan|apa maksud", q):
        note = "Prediksi adalah perkiraan penjualan selama bulan target. Aktual menunjukkan penjualan yang sudah tercatat pada bulan pembanding."
    return analisis(text, indeks, (), konteks_stok), note


# ---------------------------------------------------------------------------
# Live PostgreSQL + Snapshot Data Store (Thread-Safe + TTL Cache)
# ---------------------------------------------------------------------------


@dataclass
class RAGBundle:
    snapshot: dict[str, Any]
    indeks: Pencarian
    inventori: dict[str, dict[str, Any]]
    label_stok: str
    alerts: dict[str, dict[str, Any]] | None
    nama_alert: str
    source_mode: str
    loaded_at: float


def _build_sqlalchemy_engine(db_url: str):
    clean_url = db_url.strip()
    if clean_url.startswith("postgres://"):
        clean_url = "postgresql://" + clean_url[len("postgres://") :]
    if clean_url.startswith("postgresql://"):
        clean_url = "postgresql+psycopg://" + clean_url[len("postgresql://") :]

    connect_args: dict[str, Any] = {"connect_timeout": 5}
    if "supabase.com" in clean_url and "sslmode=" not in clean_url:
        connect_args["sslmode"] = "require"

    return create_engine(clean_url, pool_pre_ping=True, connect_args=connect_args)


class RAGDataStore:
    """
    Memuat katalog prediksi N-HiTS, inventori terkini, dan alert restok untuk mesin RAG.
    Prioritas:
    1. Live PostgreSQL (`DATABASE_URL`) -> membaca `forecasts` aktif, `transaction_items`,
       `v_stok_saat_ini`, `reorder_settings`, dan `v_rekomendasi_restok`.
    2. Fallback snapshot lokal (`artifacts/rag_forecast_snapshot.json`) + overlay `context`
       dari Backend Express (`aiService.js`) apabila DB tidak dapat dijangkau / belum ada
       forecast aktif.
    """

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self._lock = threading.Lock()
        self._bundle: RAGBundle | None = None
        self._engine: Any = None
        self._reload_lock = threading.Lock()

    def _load_local_snapshot(self) -> dict[str, Any] | None:
        path = self.settings.rag_snapshot_path
        if not path.exists():
            logger.warning("File snapshot RAG tidak ditemukan di %s", path)
            return None
        try:
            raw = path.read_bytes()
            return baca_sumber(raw, path.name)
        except Exception as exc:
            logger.warning("Gagal memuat snapshot RAG lokal (%s).", type(exc).__name__)
            return None

    def _get_engine(self):
        db_url = os.getenv("DATABASE_URL", "").strip()
        if not db_url:
            return None
        if self._engine is None:
            try:
                self._engine = _build_sqlalchemy_engine(db_url)
            except Exception as exc:
                logger.warning(
                    "Konfigurasi koneksi PostgreSQL gagal (%s).", type(exc).__name__
                )
                self._engine = None
        return self._engine

    def ranking_units(self, start: date, end: date, limit: int):
        """Rank the full transaction set before applying LIMIT."""
        if not 1 <= limit <= 25 or not 0 <= (end - start).days <= 400:
            return []
        try:
            engine = self._get_engine()
            if engine is None:
                return []
            with engine.connect() as conn:
                rows = conn.execute(
                    text("""
                    SELECT t.sku, p.nama, SUM(t.qty) AS qty
                    FROM transaction_items t JOIN products p ON p.sku=t.sku
                    WHERE t.tanggal BETWEEN :start AND :end
                    GROUP BY t.sku, p.nama
                    ORDER BY SUM(t.qty) DESC, t.sku ASC LIMIT :limit
                """),
                    {"start": start, "end": end, "limit": limit},
                )
                return [dict(row) for row in rows.mappings().all()]
        except Exception as exc:
            logger.warning("Peringkat unit tidak tersedia (%s).", type(exc).__name__)
            return []

    def _load_from_postgres(
        self,
    ) -> tuple[
        dict[str, Any] | None,
        dict[str, dict[str, Any]],
        dict[str, dict[str, Any]] | None,
    ]:
        engine = self._get_engine()
        if engine is None:
            return None, {}, None

        snapshot: dict[str, Any] | None = None
        inventori: dict[str, dict[str, Any]] = {}
        alerts: dict[str, dict[str, Any]] | None = None

        with engine.connect() as conn:
            # 1. Baca stok & lead_time live dari v_stok_saat_ini + reorder_settings
            inv_rows = (
                conn.execute(
                    text(
                        """
                    SELECT
                        p.sku,
                        s.stok, p.satuan_stok, rs.lead_time_hari
                    FROM products p
                    LEFT JOIN v_stok_saat_ini s ON s.sku = p.sku
                    LEFT JOIN reorder_settings rs ON rs.sku = p.sku
                    WHERE p.is_active = TRUE
                      AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.sku = p.sku)
                    """
                    )
                )
                .mappings()
                .all()
            )

            for idx, r in enumerate(inv_rows, 1):
                sku = str(r["sku"]).strip().upper()
                st = optional_number(r["stok"])
                if st is None:
                    continue
                inventori[sku] = {
                    "stok": st,
                    "unit": r["satuan_stok"],
                    "lead": optional_number(r["lead_time_hari"], True),
                    "jadwal": None,
                    "jenis": "operasional",
                    "sumber": "PostgreSQL (v_stok_saat_ini)",
                    "baris": [idx],
                }

            # 2. Baca alert restok operasional live dari v_rekomendasi_restok
            alert_rows = (
                conn.execute(
                    text(
                        """
                    SELECT
                        sku,
                        nama,
                        satuan_stok,
                        satuan_beli,
                        isi_per_pembelian,
                        nama_supplier,
                        lead_time_hari,
                        stok_saat_ini,
                        stok_pengaman,
                        titik_pesan_ulang,
                        prediksi_kebutuhan_30_hari,
                        selisih_kebutuhan_stok,
                        saran_jumlah_beli
                    FROM v_rekomendasi_restok
                    ORDER BY stok_saat_ini ASC, sku ASC
                    """
                    )
                )
                .mappings()
                .all()
            )

            alert_payload = [
                {
                    "sku": r["sku"],
                    "nama": r["nama"],
                    "satuanStok": r["satuan_stok"],
                    "satuanBeli": r["satuan_beli"],
                    "isiPerPembelian": r["isi_per_pembelian"],
                    "namaSupplier": r["nama_supplier"] or "",
                    "leadTimeHari": r["lead_time_hari"],
                    "stokSaatIni": r["stok_saat_ini"],
                    "stokPengaman": r["stok_pengaman"],
                    "titikPesanUlang": r["titik_pesan_ulang"],
                    "prediksiKebutuhan30Hari": r["prediksi_kebutuhan_30_hari"],
                    "selisihKebutuhanStok": r["selisih_kebutuhan_stok"],
                    "saranJumlahBeli": r["saran_jumlah_beli"],
                }
                for r in alert_rows
                if str(r["sku"]).strip().upper() in inventori
            ]
            alerts = _normalize_alert_list(alert_payload, "v_rekomendasi_restok")

            # 3. Baca forecast bulanan aktif dari tabel forecasts + model_runs
            # Pilih bulan prediksi terdekat/pertama dari model_run aktif.
            period_row = (
                conn.execute(
                    text(
                        """
                    SELECT
                        TO_CHAR(DATE_TRUNC('month', f.periode), 'YYYY-MM') AS target_month,
                        f.granularitas,
                        mr.run_id, mr.nama_model,
                        mr.versi_model
                    FROM forecasts f
                    JOIN model_runs mr ON mr.run_id = f.run_id
                    WHERE mr.aktif = TRUE AND f.granularitas = 'bulanan'
                    ORDER BY
                        DATE_TRUNC('month', f.periode) ASC, mr.run_id DESC
                    LIMIT 1
                    """
                    )
                )
                .mappings()
                .first()
            )

            if period_row and period_row["target_month"]:
                periode = str(period_row["target_month"])
                granularitas = str(period_row["granularitas"])
                awal = date.fromisoformat(periode + "-01")
                cutoff = awal - timedelta(days=1)
                lalu = cutoff.strftime("%Y-%m")
                lalu_start = date(cutoff.year, cutoff.month, 1)
                hari_target = calendar.monthrange(awal.year, awal.month)[1]
                akhir = awal + timedelta(days=hari_target - 1)

                fc_rows = (
                    conn.execute(
                        text(
                            """
                        SELECT
                            f.sku,
                            p.nama,
                            SUM(f.qty_prediksi) AS predicted_units
                        FROM forecasts f
                        JOIN model_runs mr ON mr.run_id = f.run_id
                        JOIN products p ON p.sku = f.sku
                        WHERE mr.aktif = TRUE
                          AND f.run_id = :run_id AND f.granularitas = :gran
                          AND f.periode >= :awal
                          AND f.periode <= :akhir
                          AND p.is_active = TRUE
                        GROUP BY f.sku, p.nama
                        ORDER BY f.sku ASC
                        """
                        ),
                        {
                            "gran": granularitas,
                            "awal": awal,
                            "akhir": akhir,
                            "run_id": period_row["run_id"],
                        },
                    )
                    .mappings()
                    .all()
                )

                # Aktual bulan sebelumnya + jumlah hari aktif penjualan untuk status riwayat
                actual_rows = (
                    conn.execute(
                        text(
                            """
                        SELECT
                            sku,
                            COALESCE(SUM(CASE WHEN tanggal >= :lalu_start AND tanggal <= :cutoff THEN qty ELSE 0 END), 0) AS prev_units,
                            COUNT(DISTINCT CASE WHEN tanggal <= :cutoff AND qty > 0 THEN tanggal END) AS active_days
                        FROM transaction_items
                        GROUP BY sku
                        """
                        ),
                        {"lalu_start": lalu_start, "cutoff": cutoff},
                    )
                    .mappings()
                    .all()
                )
                actual_map = {
                    str(r["sku"]).strip().upper(): (
                        Decimal(str(r["prev_units"] or 0)),
                        int(r["active_days"] or 0),
                    )
                    for r in actual_rows
                }

                katalog: dict[str, dict[str, Any]] = {}
                for i, r in enumerate(fc_rows):
                    sku = str(r["sku"]).strip().upper()
                    nama_produk = str(r["nama"]).strip()
                    p = optional_number(r["predicted_units"])
                    if p is None or sku in katalog:
                        raise ValueError("Forecast PostgreSQL tidak valid.")
                    a_raw, active_days = actual_map.get(sku, (Decimal(0), 0))
                    a = max(Decimal(0), a_raw)
                    if active_days == 0:
                        hist_status = "tanpa_penjualan_tercatat"
                    elif active_days < 10:
                        hist_status = "riwayat_penjualan_jarang"
                    else:
                        hist_status = "tersedia"
                    katalog[sku] = {
                        "sku": sku,
                        "nama": nama_produk,
                        "prediksi": p,
                        "aktual": a,
                        "delta": p - a,
                        "persen": (100 * (p - a) / a if a else None),
                        "status": hist_status,
                        "sumber": f"PostgreSQL forecasts (run {period_row['run_id']}, SKU {sku}, {periode}) + transaction_items ({lalu})",
                    }

                if katalog:
                    model_tag = f"{period_row['nama_model']} {period_row['versi_model'] or ''}".strip()
                    snapshot = {
                        "katalog": katalog,
                        "periode": periode,
                        "lalu": lalu,
                        "sumber": f"PostgreSQL ({model_tag})",
                        "data_source": "postgresql_live_forecasts",
                        "sha": "",
                    }

        return snapshot, inventori, alerts

    def get_bundle(self, force_refresh: bool = False) -> RAGBundle | None:
        # Serialize rebuilds so that an older database read cannot undo a refresh.
        with self._reload_lock:
            return self._cached_or_reload(force_refresh)

    def _cached_or_reload(self, force_refresh: bool) -> RAGBundle | None:
        now = time.monotonic()
        with self._lock:
            if (
                not force_refresh
                and self._bundle is not None
                and (now - self._bundle.loaded_at) < self.settings.rag_cache_ttl_seconds
            ):
                return self._bundle

        snapshot: dict[str, Any] | None = None
        inventori: dict[str, dict[str, Any]] = {}
        alerts: dict[str, dict[str, Any]] | None = None
        source_mode = "snapshot-lokal"

        try:
            pg_snapshot, pg_inv, pg_alerts = self._load_from_postgres()
            if pg_inv:
                inventori = pg_inv
            if pg_alerts is not None:
                alerts = pg_alerts
            if pg_snapshot is not None:
                snapshot = pg_snapshot
                source_mode = "postgresql-live"
            elif pg_inv or pg_alerts is not None:
                source_mode = "hybrid-snapshot-dan-postgresql"
        except Exception as exc:
            logger.warning("Sumber database tidak tersedia (%s).", type(exc).__name__)

        if snapshot is None:
            snapshot = self._load_local_snapshot()

        if snapshot is None:
            with self._lock:
                self._bundle = None
            return None

        # Filter inventori hanya untuk SKU yang ada di katalog aktif
        inv_filtered = {k: v for k, v in inventori.items() if k in snapshot["katalog"]}
        label_stok = "Inventori live PostgreSQL" if inv_filtered else "Tanpa inventori"
        nama_alert = "PostgreSQL (v_rekomendasi_restok)" if alerts is not None else ""

        indeks = Pencarian(snapshot)
        bundle = RAGBundle(
            snapshot=snapshot,
            indeks=indeks,
            inventori=inv_filtered,
            label_stok=label_stok,
            alerts=alerts,
            nama_alert=nama_alert,
            source_mode=source_mode,
            loaded_at=time.monotonic(),
        )
        with self._lock:
            self._bundle = bundle
        return bundle

    def build_request_stock_context(
        self, bundle: RAGBundle, express_context: dict[str, Any] | None
    ) -> tuple[dict[str, dict[str, Any]], str, dict[str, dict[str, Any]] | None, str]:
        """
        Menggabungkan stok & alert dari PostgreSQL dengan `context` kiriman
        Backend Express (`aiService.js`) agar tetap akurat walau DB offline.
        """
        inventori = dict(bundle.inventori)
        label_stok = bundle.label_stok
        alerts = dict(bundle.alerts) if bundle.alerts is not None else None
        nama_alert = bundle.nama_alert

        # A missing movement is not a recorded zero. The compact Express summary
        # cannot restore that distinction when the full PostgreSQL read succeeded.
        if not express_context or bundle.alerts is not None:
            return inventori, label_stok, alerts, nama_alert

        restok_list = _records(express_context.get("rekomendasiRestok"))
        kritis_list = _records(express_context.get("stokKritis"))
        if alerts is None and restok_list:
            alerts = _normalize_alert_list(restok_list, "$.context.rekomendasiRestok")
            nama_alert = "Dashboard Express"
        # Unlike the CSV import, this view provides neither an opening date nor an ETA schedule.
        for key, rows in (
            ("rekomendasiRestok", restok_list),
            ("stokKritis", kritis_list),
        ):
            for i, row in enumerate(rows):
                sku = str(row.get("sku") or "").strip().upper()
                st = optional_number(row.get("stokSaatIni"))
                if (
                    st is None
                    or sku not in bundle.snapshot["katalog"]
                    or sku in inventori
                ):
                    continue
                inventori[sku] = dict(
                    stok=st,
                    unit=str(row.get("satuanStok") or ""),
                    lead=optional_number(row.get("leadTimeHari"), True),
                    jadwal=None,
                    jenis="operasional",
                    sumber=f"$.context.{key}[{i}]",
                    baris=[i + 1],
                )
        if inventori:
            label_stok = "Stok operasional terpisah dari stok awal"
        return inventori, label_stok, alerts, nama_alert

    def get_status(self) -> dict[str, Any]:
        bundle = self.get_bundle()
        if bundle is None:
            return {
                "ready": False,
                "source_mode": "unavailable",
                "sku_count": 0,
                "forecast_month": None,
                "inventory_sku_count": 0,
                "alert_count": 0,
            }
        return {
            "ready": True,
            "source_mode": bundle.source_mode,
            "sku_count": len(bundle.snapshot["katalog"]),
            "forecast_month": bundle.snapshot["periode"],
            "inventory_sku_count": len(bundle.inventori),
            "alert_count": len(bundle.alerts or {}),
        }


rag_store = RAGDataStore()
