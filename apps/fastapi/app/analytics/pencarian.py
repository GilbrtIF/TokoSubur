"""Pencarian produk dengan TF-IDF karakter.

Dipakai untuk kotak "Cari nama produk atau SKU" di Peringkat produk, dan untuk
memberi saran produk saat nama di file import metrik marketplace tidak dikenali.

Cara kerjanya:
- dokumen = nama produk + kode SKU, dinormalisasi (huruf kecil, tanda baca jadi spasi)
- token = potongan karakter 2 sampai 4 huruf (char_wb), dibobot TF-IDF,
  lalu dibandingkan dengan kueri memakai cosine similarity
- hasil = produk dengan skor >= BATAS_SKOR, ditambah produk yang nama/SKU-nya
  memuat teks kueri, supaya kueri yang baru diketik sebagian tetap ketemu
- semua hasil diurutkan dari skor TF-IDF tertinggi
"""

from __future__ import annotations

import re

import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer

BATAS_SKOR = 0.40


def normalisasi(teks) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(teks).lower()).strip()


class IndeksProduk:
    """Indeks TF-IDF untuk satu daftar produk (kolom sku dan nama)."""

    def __init__(self, produk: pd.DataFrame) -> None:
        self.produk = produk[["sku", "nama"]].reset_index(drop=True)
        self.vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4))
        dokumen = (self.produk["nama"].astype(str) + " " + self.produk["sku"].astype(str)).map(normalisasi)
        self.matriks = self.vectorizer.fit_transform(dokumen)

    def skor(self, kueri: str) -> pd.Series:
        vektor = self.vectorizer.transform([normalisasi(kueri)])
        nilai = (self.matriks @ vektor.T).toarray().ravel()
        return pd.Series(nilai, index=self.produk["sku"].to_numpy())

    def cari(self, kueri: str) -> pd.Series:
        """Skor relevansi per SKU yang cocok, urut dari yang paling relevan."""
        skor = self.skor(kueri)
        teks = str(kueri).strip().lower()
        memuat = (
            self.produk["nama"].str.lower().str.contains(teks, regex=False)
            | self.produk["sku"].str.lower().str.contains(teks, regex=False)
        ).to_numpy()
        hasil = skor[(skor >= BATAS_SKOR).to_numpy() | memuat]
        return hasil.sort_values(ascending=False, kind="stable")

    def saran(self, kueri: str, jumlah: int = 3) -> list[dict]:
        """Beberapa produk paling mirip dengan teks, untuk membantu memperbaiki file import."""
        skor = self.skor(kueri)
        skor = skor[skor >= BATAS_SKOR].sort_values(ascending=False, kind="stable").head(jumlah)
        nama = self.produk.set_index("sku")["nama"]
        return [
            {"sku": sku, "nama": nama.at[sku], "skor": round(float(nilai), 3)}
            for sku, nilai in skor.items()
        ]


_cache: tuple[pd.DataFrame, IndeksProduk] | None = None


def indeks_produk_dijual(products: pd.DataFrame) -> IndeksProduk:
    """Indeks untuk produk yang dijual; dibuat ulang hanya jika data produk berubah."""
    global _cache
    if _cache is None or _cache[0] is not products:
        _cache = (products, IndeksProduk(products[products["is_sellable"].astype(bool)]))
    return _cache[1]
