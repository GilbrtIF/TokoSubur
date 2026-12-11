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
from decimal import Decimal, InvalidOperation, ROUND_CEILING, ROUND_HALF_UP
from pathlib import Path
from typing import Any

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
            or r["days_in_target_month"] != calendar.monthrange(awal.year, awal.month)[1]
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
        "data_source": obj.get("data_source", ""),
        "sha": hashlib.sha256(raw).hexdigest(),
    }


def muat_inventori(raw: bytes, filename: str, s: dict[str, Any]) -> dict[str, dict[str, Any]]:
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
        raise ValueError("Pilih respons sukses GET /api/stocks/alerts dengan data.restock.")
    return _normalize_alert_list(daftar)


def _normalize_alert_list(daftar: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    items: dict[str, dict[str, Any]] = {}
    for i, r in enumerate(daftar):
        k = str(r.get("sku", "")).strip().upper()
        if not k or k in items:
            continue
        try:
            nilai = {
                col: bilangan(r.get(col, 0), col)
                for col in (
                    "stokPengaman",
                    "titikPesanUlang",
                    "prediksiKebutuhan30Hari",
                    "selisihKebutuhanStok",
                    "saranJumlahBeli",
                    "leadTimeHari",
                    "isiPerPembelian",
                )
            }
            st = Decimal(str(r.get("stokSaatIni", 0)))
            if not st.is_finite():
                continue
        except (ValueError, InvalidOperation):
            continue
        items[k] = dict(
            nilai,
            sku=k,
            nama=str(r.get("nama") or k),
            stokSaatIni=st,
            satuanStok=str(r.get("satuanStok") or "unit"),
            satuanBeli=str(r.get("satuanBeli") or "unit"),
            namaSupplier=str(r.get("namaSupplier") or ""),
            lokasi=f"$.data.restock[{i}]",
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
            "Prediksi adalah estimasi unit yang akan terjual selama bulan target. Aktual adalah unit penjualan tercatat pada bulan sebelumnya. Perbandingan ini mengukur perubahan yang diperkirakan, bukan akurasi prediksi.",
            "metadata target dan skema forecasts",
        ),
        "D3": (
            "Cara hitung selisih, persentase kenaikan, nol, pertumbuhan relatif, rumus persen",
            f"Selisih unit = prediksi dikurangi aktual sebelumnya. Perubahan persen = 100 × selisih / aktual. {nol} SKU memiliki aktual nol dan dikeluarkan dari peringkat persen. SKU itu tetap dapat dibandingkan dalam unit.",
            "rumus analisis dan forecasts[*].previous_month_units",
        ),
        "D4": (
            "Arti status riwayat jarang, tanpa penjualan tercatat, histori terbatas, interpretasi kualitas",
            "Status riwayat mendeskripsikan data penjualan historis per SKU. Riwayat jarang berarti penjualan hanya tercatat pada sedikit hari aktif. Tanpa penjualan tercatat berarti riwayat tidak memuat penjualan positif. Status tersedia menunjukkan riwayat melewati ambang aktivitas model.",
            "forecasts[*].history_status dan definisi status pada pipeline N-HiTS",
        ),
        "D5": (
            "Cakupan forecast dan inventori, data terpisah untuk rekomendasi persediaan, harga, omzet, margin, laba",
            "Sumber ini memuat unit penjualan dan prediksi. Untuk menilai restok, hubungkan stok terkini dan aturan persediaan. Perhitungan nilai rupiah memerlukan data harga yang sesuai.",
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
        kode_map = {normal(r["sku"]): r["sku"] for r in self.rows}
        kecocokan: list[tuple[int, int, str]] = []
        for alias in set(kode_map) | self.nama.keys():
            if not alias:
                continue
            for m in re.finditer(r"(?<!\w)" + re.escape(alias) + r"(?!\w)", q):
                kecocokan.append((m.start(), m.end(), alias))
        terpilih: list[tuple[int, int, str]] = []
        for a, b, alias in sorted(kecocokan, key=lambda t: (t[0] - t[1], t[0])):
            if all(b <= awal or a >= akhir for awal, akhir, _ in terpilih):
                terpilih.append((a, b, alias))
        codes = {kode_map[x] for _, _, x in terpilih if x in kode_map}
        ditemukan: list[str] = []
        ambigu: list[str] = []
        for _, _, x in sorted(terpilih):
            opts = [kode_map[x]] if x in kode_map else self.nama[x]
            if len(opts) > 1:
                spesifik = [k for k in opts if k in codes]
                if not spesifik:
                    ambigu.extend(opts)
                    continue
                opts = spesifik
            ditemukan.extend(opts)
        return list(dict.fromkeys(ditemukan)), list(dict.fromkeys(ambigu))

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


def periksa_waktu(teks: str, s: dict[str, Any]) -> bool:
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
        + r")\s+(?:produk|sku|teratas|tertinggi|terendah)\b",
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
    raw = pertanyaan.strip().lower()
    q = normal(raw)
    if not q:
        return info("Tulis satu pertanyaan tentang data penjualan.")
    if not periksa_waktu(raw, s) or cocok(
        "hari ini|bulan ini|minggu ini|tahun depan|bulan depan|kemarin", q
    ):
        return info(
            f"Sebutkan periode yang tersedia: aktual {bulan(s['lalu'])} atau prediksi {bulan(s['periode'])}.",
            "periode",
        )
    definisi = cocok(
        "apa itu|apa arti|apa maksud|apa beda|apa bedanya|maksudnya|artinya|rumus|"
        "cara (?:meng)?hitung|jelaskan istilah|cakupan data|periode apa|bulan apa|berapa bulan",
        q,
    )
    if definisi:
        if not cocok(
            "penjualan|prediksi|forecast|aktual|riwayat|stok|restok|harga|persen|"
            "persentase|perubahan|selisih|periode|data|sku|model|bulan|estimasi|"
            "realisasi|proyeksi|omzet",
            q,
        ):
            return info("Pertanyaan ini di luar panduan data TokoSubur.", "di_luar_data")
        d = indeks.panduan(q)
        if not d:
            return info("Panduan yang cocok belum ditemukan.")
        _, isi, sumber = indeks.docs[d]
        return {
            "jenis": "panduan",
            "pesan": "Panduan data",
            "fakta": [(isi, sumber)],
            "baris": [],
            "skus": [],
        }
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
    skus, ambigu = indeks.nama_produk(q)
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
            if not frag or indeks.nama_produk(frag)[0]:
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
            "Pilih satu arah untuk pertanyaan ini: tertinggi, terendah, naik, atau turun."
        )
    batas = re.search(
        r"\b(di atas|lebih dari|di bawah|kurang dari|minimal|setidaknya|maksimal)\s+(\d+(?:[,.]\d+)?)\b",
        raw,
    )
    if not skus and not (
        batas or rank or hitung or total or ((status or nol or turun or naik) and daftar)
    ):
        kandidat = indeks.sarankan(q)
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
    populasi = (
        [s["katalog"][k] for k in skus] if skus else list(s["katalog"].values())
    )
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
        judul = "Perbandingan " + ", ".join(skus) if len(skus) > 1 else "Rincian " + skus[0]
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
    if inv is None:
        return h
    st, lt, jadwal = inv["stok"], inv["lead"], inv["jadwal"]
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
            h.update(risiko=True, riskqty=ke_atas(defisit), tanggal_risiko=d.isoformat())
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
                f"Jumlah yang perlu dipesan untuk {tag} belum bisa ditentukan. "
                "Masukkan stok awal dan barang masuk terkonfirmasi beserta ETA. "
                "Isi 0 jika sudah dipastikan tidak ada kiriman.",
                "Cakupan inventori yang dipilih",
            )
        )
    else:
        asal = h["sumber_angka"]
        prefix = "SIMULASI. " if asal.startswith("SIMULASI") else ""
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


def jelaskan_alert(
    q: str,
    indeks: Pencarian,
    daftar: dict[str, dict[str, Any]] | None,
    file: str,
) -> dict[str, Any]:
    if daftar is None:
        return info(
            "Untuk saran pembelian dalam satuan pemasok, data alert dashboard (`v_rekomendasi_restok`) "
            "belum tersedia. Untuk simulasi per unit, tanyakan ‘Berapa restok KCL?’"
        )
    if not daftar:
        return info(
            "Saat ini tidak ada SKU pada daftar alert pembelian dashboard (`v_rekomendasi_restok`).",
            "kosong",
        )
    ids = [k for k in daftar if f" {normal(k)} " in f" {q} "]
    if not ids:
        ids = [k for k, r in daftar.items() if f" {normal(r['nama'])} " in f" {q} "]
    if len(ids) > 1:
        return info("Pilih satu kode SKU dari alert: " + ", ".join(ids) + ".", "ambigu")
    if not ids:
        # Jika user menanyakan daftar alert dashboard secara umum (tanpa menyebut 1 SKU)
        if cocok("daftar|apa saja|mana saja|produk mana|sku mana|prioritas|tampilkan|sebutkan|kritis", q):
            urut = sorted(
                daftar.values(),
                key=lambda r: (r["stokSaatIni"], -r["selisihKebutuhanStok"], r["sku"]),
            )[:8]
            bukti_list: list[tuple[str, str]] = []
            for r in urut:
                sup = f" Supplier: {r['namaSupplier']}." if r.get("namaSupplier") else ""
                bukti_list.append(
                    (
                        f"{r['nama']} ({r['sku']}): stok saat ini {angka(r['stokSaatIni'])} {r['satuanStok']} "
                        f"(titik pesan ulang {angka(r['titikPesanUlang'])}), prediksi 30 hari "
                        f"{angka(r['prediksiKebutuhan30Hari'])}, saran beli **{angka(r['saranJumlahBeli'])} "
                        f"{r['satuanBeli']}** (lead time {angka(r['leadTimeHari'])} hari).{sup}",
                        file + " " + r["lokasi"],
                    )
                )
            return format_stok(
                "stok_dashboard",
                f"Daftar alert pembelian 30 hari dari {file} ({len(daftar)} SKU aktif)",
                bukti_list,
                [r["sku"] for r in urut],
            )
        return info(
            "Sebutkan satu SKU yang ada dalam alert dashboard. SKU yang tidak muncul belum membuktikan stoknya aman."
        )
    k = ids[0]
    r = daftar[k]
    asal = file + " " + r["lokasi"]
    alasan: list[str] = []
    if r["stokSaatIni"] <= r["titikPesanUlang"]:
        alasan.append("stok berada pada atau di bawah titik pesan ulang")
    if r["selisihKebutuhanStok"] > 0:
        alasan.append("stok belum menutup kebutuhan 30 hari ditambah cadangan")
    bukti = [
        (
            f"Dashboard menyarankan pembelian {angka(r['saranJumlahBeli'])} {r['satuanBeli']} "
            f"untuk {r['nama']} ({k}). Isi per pembelian {angka(r['isiPerPembelian'])} {r['satuanStok']}.",
            asal,
        )
    ]
    bukti.append(
        (
            f"Alasan yang terlihat pada data: {', dan '.join(alasan) or 'periksa detail alert sumber'}. "
            f"Stok {angka(r['stokSaatIni'])}, titik pesan ulang {angka(r['titikPesanUlang'])}, "
            f"prediksi 30 hari {angka(r['prediksiKebutuhan30Hari'])}, cadangan {angka(r['stokPengaman'])}, "
            f"kekurangan {angka(r['selisihKebutuhanStok'])} {r['satuanStok']}. "
            f"Lead time {angka(r['leadTimeHari'])} hari.",
            asal,
        )
    )
    minimum = 10 if r["satuanStok"] == "unit" else 1
    bukti.append(
        (
            f"Aturan pembelian memakai minimal {minimum} {r['satuanBeli']} saat perlu memesan. "
            "Jika ada kekurangan, backend membaginya dengan isi per pembelian dan membulatkan ke atas, "
            "kemudian menerapkan minimum. Jika hanya batas pesan ulang yang tercapai, saran mengikuti minimum. "
            "Jumlah pembelian di atas diambil langsung dari sumber alert.",
            "v_rekomendasi_restok dan " + asal,
        )
    )
    return format_stok(
        "stok_dashboard",
        "Alert operasional 30 hari dari " + file,
        bukti,
        ids,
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
    raw = pertanyaan.casefold()
    if cocok("omzet|omset|harga|modal|rupiah|laba|diskon|biaya", q):
        return info("Perhitungan rupiah memerlukan data harga terpisah.", "di_luar_data")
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
    tanpa_angka_produk = " " + q + " "
    for k in ids + ambigu:
        for label in (s["katalog"][k]["nama"], k):
            tanpa_angka_produk = tanpa_angka_produk.replace(
                " " + normal(label) + " ", " "
            )
    tanpa_angka_produk = re.sub(
        r"\b(?:19|20)\d{2}(?:\s+(?:0[1-9]|1[0-2]))?\b", " ", tanpa_angka_produk
    )
    tanpa_angka_produk = re.sub(
        r"\b(?:top|teratas)\s+\d{1,2}\b|\b\d{1,2}\s+(?:produk|sku|teratas)\b",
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
        for bagian in re.split(r"\b(?:dan|vs|versus)\b", q)[1:]:
            if not indeks.nama_produk(bagian)[0] and not cocok(
                "mengapa|kenapa|kapan|berapa|apa|bagaimana|alasan|jelaskan|"
                "prioritas|barang masuk|lead time|risiko|sku tadi",
                bagian,
            ):
                return info(
                    "Ada bagian yang belum cocok dengan katalog: "
                    + bagian
                    + ". Sebutkan kode SKU."
                )
    umum = cocok("rumus|apa itu|apa arti|cara (?:meng)?hitung|cara kerja|arti prioritas", q)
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
    if ranking and not ids and cocok(
        "pupuk|pestisida|fungisida|kategori|merek|hanya|khusus", q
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
        kandidat = indeks.sarankan(q)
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
    if cocok(POLA_STOK, q) or cocok(
        "alert dashboard|alert pembelian|berapa sak|berapa dus|berapa karton", q
    ):
        data = (
            ({}, "Tanpa inventori", None, "")
            if konteks_stok is None
            else konteks_stok
        )
        return jawab_stok(pertanyaan, indeks, sebelumnya, *data)
    return analisis_penjualan(pertanyaan, indeks, sebelumnya)


# ---------------------------------------------------------------------------
# Anti-halusinasi validator (cek_narasi)
# ---------------------------------------------------------------------------


def cek_narasi(data: Any, fakta: dict[str, str]) -> list[str]:
    klaim = data.get("kalimat") if isinstance(data, dict) else None
    if not isinstance(klaim, list) or not 1 <= len(klaim) <= 5:
        raise ValueError("Format narasi tidak cocok.")

    def angka_dan_arah(teks: str) -> set[tuple[str, bool, bool]]:
        temuan = re.findall(
            r"(?<![\w])[-+]?\d+(?:[.,]\d+)*(?:\s?%)?(?![\w])",
            teks,
        )
        hasil: set[tuple[str, bool, bool]] = set()
        for item in temuan:
            nilai = item.strip()
            negatif = nilai.startswith("-")
            positif = nilai.startswith("+")
            bersih = nilai.lstrip("+-").replace(" ", "")
            hasil.add((bersih, negatif, positif))
        return hasil

    def cek_arah(teks: str, referensi: str) -> bool:
        t_low = teks.lower()
        r_low = referensi.lower()
        kata_turun = (
            "turun",
            "menurun",
            "penurunan",
            "berkurang",
            "lebih rendah",
            "menyusut",
        )
        kata_naik = (
            "naik",
            "meningkat",
            "peningkatan",
            "bertambah",
            "lebih tinggi",
        )
        ada_negatif = bool(re.search(r"(?<!\w)-\d", r_low))
        ada_positif = bool(re.search(r"(?<!\w)\+\d", r_low))
        menyatakan_turun = any(k in t_low for k in kata_turun)
        menyatakan_naik = any(k in t_low for k in kata_naik)
        if ada_negatif and menyatakan_naik:
            return False
        if ada_positif and menyatakan_turun:
            return False
        return True

    hasil: list[str] = []
    for item in klaim:
        if not isinstance(item, dict):
            raise ValueError("Format klaim tidak valid.")
        teks = item.get("teks")
        refs = item.get("bukti")
        if (
            not isinstance(teks, str)
            or not teks.strip()
            or not isinstance(refs, list)
            or not refs
        ):
            raise ValueError("Klaim belum memiliki bukti.")
        if not all(isinstance(k, str) and k in fakta for k in refs):
            raise ValueError("Referensi tidak ditemukan.")
        referensi = " ".join(fakta[k] for k in refs)
        angka_bukti = angka_dan_arah(referensi)
        angka_klaim = angka_dan_arah(teks)
        nilai_bukti = {a[0] for a in angka_bukti}
        nilai_klaim = {a[0] for a in angka_klaim}
        if not nilai_klaim <= nilai_bukti:
            raise ValueError("Ada angka yang tidak cocok dengan referensinya.")
        if not cek_arah(teks, referensi):
            raise ValueError("Arah perubahan tidak sesuai dengan bukti.")
        hasil.append(teks.strip() + " [" + ", ".join(dict.fromkeys(refs)) + "]")
    return hasil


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


def extract_conversation_state(
    history: list[dict[str, str]], indeks: Pencarian
) -> tuple[list[str], list[str] | None, str | None]:
    """
    Mengekstrak konteks percakapan sebelumnya secara stateless dari array `history`:
    - `sebelumnya`: daftar SKU terakhir yang dibahas pada turn sebelumnya.
    - `tunggu_perbandingan_skus`: daftar SKU dasar jika turn sebelumnya meminta
      klarifikasi produk ambigu dalam pertanyaan perbandingan.
    - `last_user_question`: pertanyaan user terakhir yang memiliki fakta untuk
      menjawab pertanyaan lanjutan ("kenapa?", "jelaskan lebih detail").
    """
    sebelumnya: list[str] = []
    tunggu_skus: list[str] | None = None
    last_user_question: str | None = None

    if not history:
        return sebelumnya, tunggu_skus, last_user_question

    # Cek apakah balasan asisten terakhir meminta disambiguasi SKU saat membandingkan
    if history[-1].get("role") == "assistant":
        last_assistant = history[-1].get("content", "")
        is_ambigu_prompt = any(
            marker in last_assistant
            for marker in (
                "Pilih kode yang dimaksud:",
                "Sebutkan kode yang dimaksud:",
                "Sebutkan satu kode:",
            )
        )
        if is_ambigu_prompt and len(history) >= 2 and history[-2].get("role") == "user":
            prev_q = normal(history[-2].get("content", ""))
            if re.search(POLA_BANDING, prev_q):
                base_skus, _ = indeks.nama_produk(prev_q)
                if not base_skus:
                    # Cari SKU dari pesan sebelum pertanyaan ambigu tersebut
                    for msg in reversed(history[:-2]):
                        found, _ = indeks.nama_produk(normal(msg.get("content", "")))
                        if found:
                            base_skus = found[:4]
                            break
                if base_skus:
                    tunggu_skus = list(dict.fromkeys(base_skus))

    # Ekstrak SKU terakhir yang muncul di riwayat (prioritaskan pesan terbaru)
    for msg in reversed(history):
        found, _ = indeks.nama_produk(normal(msg.get("content", "")))
        if found:
            sebelumnya = found[:5]
            break

    # Cari pertanyaan user terakhir yang bukan sekadar pertanyaan lanjutan singkat
    for msg in reversed(history):
        if msg.get("role") == "user":
            txt = msg.get("content", "").strip()
            if txt:
                last_user_question = txt
                break

    return sebelumnya, tunggu_skus, last_user_question


def run_stateless_rag(
    pertanyaan: str,
    indeks: Pencarian,
    history: list[dict[str, str]],
    konteks_stok: tuple[
        dict[str, dict[str, Any]], str, dict[str, dict[str, Any]] | None, str
    ],
) -> tuple[dict[str, Any], str | None]:
    """
    Menjalankan alur 5 cabang `tanya()` dari notebook secara stateless.
    Mengembalikan `(hasil_analisis, catatan_konteks)`.
    """
    pertanyaan_asli = pertanyaan.strip()
    q = normal(pertanyaan_asli)
    sebelumnya, tunggu_skus, last_user_question = extract_conversation_state(
        history, indeks
    )

    skus_baru, ambigu = indeks.nama_produk(q)
    minta_banding = bool(re.search(POLA_BANDING, q))
    catatan_konteks: str | None = None

    # 1. Nama produk ambigu -> minta pengguna memilih kode SKU
    if ambigu:
        hasil = {
            "jenis": "ambigu",
            "pesan": (
                "Nama produk tersebut memiliki beberapa SKU. "
                "Pilih kode yang dimaksud: " + ", ".join(ambigu) + "."
            ),
            "fakta": [],
            "baris": [],
            "skus": [],
        }
        return hasil, None

    # 2. Melanjutkan perbandingan setelah klarifikasi SKU ambigu
    if tunggu_skus and skus_baru:
        skus_gabungan = list(dict.fromkeys(tunggu_skus + skus_baru))
        query_analisis = pertanyaan_asli + " " + " ".join(skus_gabungan)
        hasil = analisis_penjualan(query_analisis, indeks, skus_gabungan)
        catatan_konteks = "Melanjutkan perbandingan sebelumnya."
        return hasil, catatan_konteks

    # 3. Perbandingan langsung >= 2 SKU
    if minta_banding and len(skus_baru) >= 2 and not cocok(POLA_STOK, q):
        hasil = analisis_penjualan(pertanyaan_asli, indeks, skus_baru)
        return hasil, None

    # 4. Pertanyaan lanjutan singkat tanpa SKU baru (mis. "kenapa?", "jelaskan lebih detail")
    if (
        last_user_question
        and not skus_baru
        and bool(re.search(POLA_LANJUTAN, q))
        and not cocok("total|jumlah|peringkat|top|tertinggi|terendah|daftar|apa itu|rumus", q)
        and not cocok(
            "omzet|omset|harga|rupiah|shopee|tokopedia|tiktok|offline|per kanal|kritis",
            q,
        )
    ):
        # Coba analisis ulang pertanyaan langsung dulu (misal "bandingkan keduanya")
        hasil_langsung = analisis(pertanyaan_asli, indeks, sebelumnya, konteks_stok)
        if hasil_langsung.get("fakta"):
            return hasil_langsung, None
        # Jika tidak menghasilkan fakta baru, re-evaluasi pertanyaan user terakhir
        hasil_prev = analisis(last_user_question, indeks, sebelumnya, konteks_stok)
        if hasil_prev.get("fakta"):
            return hasil_prev, "Menggunakan konteks hasil analisis sebelumnya."

    # 5. Pertanyaan standar
    hasil = analisis(pertanyaan_asli, indeks, sebelumnya, konteks_stok)
    return hasil, None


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
        self._snapshot_fallback_cache: dict[str, Any] | None = None

    def _load_local_snapshot(self) -> dict[str, Any] | None:
        if self._snapshot_fallback_cache is not None:
            return self._snapshot_fallback_cache
        path = self.settings.rag_snapshot_path
        if not path.exists():
            logger.warning("File snapshot RAG tidak ditemukan di %s", path)
            return None
        try:
            raw = path.read_bytes()
            self._snapshot_fallback_cache = baca_sumber(raw, path.name)
            return self._snapshot_fallback_cache
        except Exception as exc:
            logger.warning("Gagal memuat snapshot RAG lokal: %s", exc)
            return None

    def _get_engine(self):
        db_url = os.getenv("DATABASE_URL", "").strip()
        if not db_url:
            return None
        if self._engine is None:
            try:
                self._engine = _build_sqlalchemy_engine(db_url)
            except Exception as exc:
                logger.warning("Gagal membuat engine PostgreSQL untuk RAG: %s", exc)
                self._engine = None
        return self._engine

    def _load_from_postgres(self) -> tuple[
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
            inv_rows = conn.execute(
                text(
                    """
                    SELECT
                        p.sku,
                        COALESCE(s.stok, 0) AS stok,
                        COALESCE(rs.lead_time_hari, 7) AS lead_time_hari
                    FROM products p
                    LEFT JOIN v_stok_saat_ini s ON s.sku = p.sku
                    LEFT JOIN reorder_settings rs ON rs.sku = p.sku
                    WHERE p.is_active = TRUE
                    """
                )
            ).mappings().all()

            for idx, r in enumerate(inv_rows, 1):
                sku = str(r["sku"]).strip().upper()
                try:
                    st = Decimal(str(r["stok"]))
                    if not st.is_finite() or st < 0:
                        st = Decimal(0)
                except (InvalidOperation, ValueError):
                    st = Decimal(0)
                lt = int(r["lead_time_hari"]) if r["lead_time_hari"] is not None else None
                inventori[sku] = {
                    "stok": st,
                    "lead": lt,
                    "jadwal": {},
                    "jenis": "kosong",
                    "sumber": "PostgreSQL (v_stok_saat_ini)",
                    "baris": [idx],
                }

            # 2. Baca alert restok operasional live dari v_rekomendasi_restok
            alert_rows = conn.execute(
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
            ).mappings().all()

            alert_payload = [
                {
                    "sku": r["sku"],
                    "nama": r["nama"],
                    "satuanStok": r["satuan_stok"],
                    "satuanBeli": r["satuan_beli"],
                    "isiPerPembelian": r["isi_per_pembelian"] or 1,
                    "namaSupplier": r["nama_supplier"] or "",
                    "leadTimeHari": r["lead_time_hari"] or 0,
                    "stokSaatIni": r["stok_saat_ini"] or 0,
                    "stokPengaman": r["stok_pengaman"] or 0,
                    "titikPesanUlang": r["titik_pesan_ulang"] or 0,
                    "prediksiKebutuhan30Hari": r["prediksi_kebutuhan_30_hari"] or 0,
                    "selisihKebutuhanStok": r["selisih_kebutuhan_stok"] or 0,
                    "saranJumlahBeli": r["saran_jumlah_beli"] or 0,
                }
                for r in alert_rows
            ]
            alerts = _normalize_alert_list(alert_payload)

            # 3. Baca forecast bulanan aktif dari tabel forecasts + model_runs
            # Pilih bulan prediksi terdekat/pertama dari model_run aktif.
            period_row = conn.execute(
                text(
                    """
                    SELECT
                        TO_CHAR(DATE_TRUNC('month', f.periode), 'YYYY-MM') AS target_month,
                        f.granularitas,
                        mr.nama_model,
                        mr.versi_model
                    FROM forecasts f
                    JOIN model_runs mr ON mr.run_id = f.run_id
                    WHERE mr.aktif = TRUE
                    ORDER BY
                        CASE WHEN f.granularitas = 'bulanan' THEN 0 ELSE 1 END,
                        DATE_TRUNC('month', f.periode) ASC
                    LIMIT 1
                    """
                )
            ).mappings().first()

            if period_row and period_row["target_month"]:
                periode = str(period_row["target_month"])
                granularitas = str(period_row["granularitas"])
                awal = date.fromisoformat(periode + "-01")
                cutoff = awal - timedelta(days=1)
                lalu = cutoff.strftime("%Y-%m")
                lalu_start = date(cutoff.year, cutoff.month, 1)
                hari_target = calendar.monthrange(awal.year, awal.month)[1]
                akhir = awal + timedelta(days=hari_target - 1)

                fc_rows = conn.execute(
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
                          AND f.granularitas = :gran
                          AND f.periode >= :awal
                          AND f.periode <= :akhir
                          AND p.is_active = TRUE
                        GROUP BY f.sku, p.nama
                        ORDER BY f.sku ASC
                        """
                    ),
                    {"gran": granularitas, "awal": awal, "akhir": akhir},
                ).mappings().all()

                # Aktual bulan sebelumnya + jumlah hari aktif penjualan untuk status riwayat
                actual_rows = conn.execute(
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
                ).mappings().all()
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
                    p = max(Decimal(0), Decimal(str(r["predicted_units"] or 0)))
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
                        "sumber": f"PostgreSQL forecasts[{i}]",
                    }

                if katalog:
                    model_tag = f"{period_row['nama_model']} {period_row['versi_model']}".strip()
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
            logger.warning("Gagal memuat data RAG live dari PostgreSQL (memakai fallback): %s", exc)

        if snapshot is None:
            snapshot = self._load_local_snapshot()

        if snapshot is None:
            return None

        # Filter inventori hanya untuk SKU yang ada di katalog aktif
        inv_filtered = {
            k: v for k, v in inventori.items() if k in snapshot["katalog"]
        }
        label_stok = (
            "Inventori live PostgreSQL"
            if inv_filtered
            else "Tanpa inventori"
        )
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
    ) -> tuple[
        dict[str, dict[str, Any]], str, dict[str, dict[str, Any]] | None, str
    ]:
        """
        Menggabungkan stok & alert dari PostgreSQL dengan `context` kiriman
        Backend Express (`aiService.js`) agar tetap akurat walau DB offline.
        """
        inventori = dict(bundle.inventori)
        label_stok = bundle.label_stok
        alerts = dict(bundle.alerts) if bundle.alerts is not None else None
        nama_alert = bundle.nama_alert

        if not express_context:
            return inventori, label_stok, alerts, nama_alert

        restok_list = express_context.get("rekomendasiRestok") or []
        kritis_list = express_context.get("stokKritis") or []

        # Jika alert dari PG belum ada, gunakan rekomendasiRestok dari Express
        if alerts is None and restok_list:
            alerts = _normalize_alert_list(restok_list)
            nama_alert = "Dashboard Express (rekomendasiRestok)"

        # Lengkapi inventori untuk SKU yang ada di context Express bila belum ada di PG
        if not inventori and (restok_list or kritis_list):
            for idx, item in enumerate(restok_list, 1):
                sku = str(item.get("sku", "")).strip().upper()
                if sku in bundle.snapshot["katalog"] and sku not in inventori:
                    try:
                        st = max(Decimal(0), Decimal(str(item.get("stokSaatIni", 0))))
                    except (InvalidOperation, ValueError):
                        st = Decimal(0)
                    lt_raw = item.get("leadTimeHari")
                    lt = int(lt_raw) if lt_raw is not None else None
                    inventori[sku] = {
                        "stok": st,
                        "lead": lt,
                        "jadwal": {},
                        "jenis": "kosong",
                        "sumber": "Dashboard Express (rekomendasiRestok)",
                        "baris": [idx],
                    }
            for idx, item in enumerate(kritis_list, 1):
                sku = str(item.get("sku", "")).strip().upper()
                if sku in bundle.snapshot["katalog"] and sku not in inventori:
                    try:
                        st = max(Decimal(0), Decimal(str(item.get("stokSaatIni", 0))))
                    except (InvalidOperation, ValueError):
                        st = Decimal(0)
                    inventori[sku] = {
                        "stok": st,
                        "lead": 7,
                        "jadwal": {},
                        "jenis": "kosong",
                        "sumber": "Dashboard Express (stokKritis)",
                        "baris": [idx],
                    }
            if inventori:
                label_stok = "Inventori dari konteks Dashboard Express"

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
