"""
Memuat data penjualan untuk modul Sales Analytics (/sales/*) secara lazy-loading
agar server FastAPI tetap dapat menyala meskipun DATABASE_URL / CSV lokal belum disiapkan.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pandas as pd
from dotenv import load_dotenv
from sqlalchemy import create_engine, text

SERVICE_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(SERVICE_ROOT / ".env")

logger = logging.getLogger("tokosubur.analytics")

KANAL = ["Offline", "Shopee", "Tokopedia", "TikTok Shop"]
KANAL_ONLINE = ["Shopee", "Tokopedia", "TikTok Shop"]

KOLOM = {
    "products": [
        "sku",
        "nama",
        "kategori",
        "is_sellable",
        "is_bundle",
        "sku_induk",
        "faktor_ke_induk",
        "hpp",
        "harga_jual_online",
    ],
    "transaction_items": ["transaction_id", "kanal", "tanggal", "sku", "qty", "revenue"],
    "online_item_financials": ["kanal", "order_date", "sku", "netto", "laba_bersih"],
    "marketplace_metrics": ["periode_mulai", "kanal", "sku", "impresi", "klik", "pesanan"],
    "product_price_history": ["jenis_harga", "sku", "bulan", "harga"],
    "bundle_components": ["sku_paket", "sku_komponen", "qty_komponen_per_paket"],
}
KOLOM_TANGGAL = ["tanggal", "order_date", "periode_mulai", "bulan"]


class SalesDataUnavailableError(RuntimeError):
    """Sumber data Sales Analytics (PostgreSQL maupun CSV) belum tersedia."""


_engine: Any = None
_data: SimpleNamespace | None = None
_sidik: list[Any] | None = None
_sumber_aktif: str = "belum_dimuat"


def _get_processed_dir() -> Path:
    raw_dir = os.getenv("DATA_DIR", "").strip()
    if raw_dir:
        p = Path(raw_dir)
        return p if p.is_absolute() else (SERVICE_ROOT / p).resolve()
    # Cek folder data/processed monorepo terlebih dahulu, lalu apps/fastapi/data
    monorepo_processed = SERVICE_ROOT.parent.parent / "data" / "processed"
    if (monorepo_processed / "transaction_items.csv").exists():
        return monorepo_processed
    return SERVICE_ROOT / "data"


def _buat_engine(url: str):
    clean_url = url.strip()
    if clean_url.startswith("postgres://"):
        clean_url = "postgresql://" + clean_url[len("postgres://") :]
    if clean_url.startswith("postgresql://"):
        clean_url = "postgresql+psycopg://" + clean_url[len("postgresql://") :]

    connect_args: dict[str, Any] = {}
    if "supabase.com" in clean_url and "sslmode=" not in clean_url:
        connect_args["sslmode"] = "require"

    return create_engine(clean_url, pool_pre_ping=True, connect_args=connect_args)


def _pastikan_sumber() -> tuple[Any, Path]:
    global _engine, _sumber_aktif
    db_url = os.getenv("DATABASE_URL", "").strip()
    processed_dir = _get_processed_dir()

    if db_url and _engine is None:
        try:
            _engine = _buat_engine(db_url)
            _sumber_aktif = "PostgreSQL"
        except Exception as exc:
            logger.warning("Gagal menginisialisasi engine PostgreSQL Sales Analytics: %s", exc)
            _engine = None

    if _engine is not None:
        _sumber_aktif = "PostgreSQL"
        return _engine, processed_dir

    if (processed_dir / "transaction_items.csv").exists():
        _sumber_aktif = "CSV"
        return None, processed_dir

    _sumber_aktif = "tidak_tersedia"
    raise SalesDataUnavailableError(
        "Sumber data Sales Analytics belum tersedia. Isi DATABASE_URL di apps/fastapi/.env "
        f"atau taruh CSV hasil wrangling di {processed_dir} (variabel DATA_DIR)."
    )


def get_sumber_status() -> str:
    if _sumber_aktif != "belum_dimuat":
        return _sumber_aktif
    if os.getenv("DATABASE_URL", "").strip():
        return "PostgreSQL (lazy)"
    if (_get_processed_dir() / "transaction_items.csv").exists():
        return "CSV (lazy)"
    return "belum_dikonfigurasi"


def _baca(nama: str, engine: Any, processed_dir: Path) -> pd.DataFrame:
    kolom = KOLOM[nama]
    if engine is not None:
        tabel = pd.read_sql(f"SELECT {', '.join(kolom)} FROM {nama}", engine)
    else:
        tabel = pd.read_csv(processed_dir / f"{nama}.csv", usecols=kolom)
    for k in kolom:
        if k in KOLOM_TANGGAL:
            tabel[k] = pd.to_datetime(tabel[k])
    return tabel


def baca_referensi(nama: str, kolom: list[str]) -> pd.DataFrame:
    """Membaca tabel pendukung yang tidak ikut di-cache Sales Analytics.

    Dipakai oleh import metrik marketplace untuk mengambil daftar produk, mapping
    teks produk, riwayat harga jual online, dan metrik yang sudah tersimpan.
    Jika sumbernya CSV dan berkasnya tidak ada, dikembalikan tabel kosong.
    """
    engine, processed_dir = _pastikan_sumber()
    if engine is not None:
        return pd.read_sql(f"SELECT {', '.join(kolom)} FROM {nama}", engine)
    berkas = processed_dir / f"{nama}.csv"
    if not berkas.exists():
        return pd.DataFrame(columns=kolom)
    return pd.read_csv(berkas, usecols=kolom)


def _sidik_data(engine: Any, processed_dir: Path) -> list[Any]:
    if engine is None:
        return [os.path.getmtime(processed_dir / f"{nama}.csv") for nama in KOLOM]
    query = text(
        """
        SELECT
            (SELECT COUNT(*) FROM transaction_items),
            (SELECT MAX(tanggal) FROM transaction_items),
            (SELECT SUM(revenue) FROM transaction_items),
            (SELECT COUNT(*) FROM online_item_financials),
            (SELECT SUM(laba_bersih) FROM online_item_financials),
            (SELECT COUNT(*) FROM marketplace_metrics),
            (SELECT SUM(impresi) FROM marketplace_metrics),
            (SELECT SUM(klik) FROM marketplace_metrics),
            (SELECT SUM(pesanan) FROM marketplace_metrics),
            (SELECT COUNT(*) FROM product_price_history),
            (SELECT COUNT(*) FROM products),
            (SELECT COUNT(*) FROM bundle_components)
        """
    )
    with engine.connect() as koneksi:
        return list(koneksi.execute(query).one())


def _hitung_laba(
    items: pd.DataFrame,
    finansial: pd.DataFrame,
    products: pd.DataFrame,
    riwayat_harga: pd.DataFrame,
    bundle: pd.DataFrame,
    bulan_akhir: pd.Period,
) -> pd.DataFrame:
    info = products.set_index("sku")

    awal_harga = min(riwayat_harga["bulan"].min().to_period("M"), items["bulan"].min())
    akhir_harga = max(riwayat_harga["bulan"].max().to_period("M"), bulan_akhir)
    semua_bulan = pd.period_range(awal_harga, akhir_harga, freq="M")
    beli = riwayat_harga[riwayat_harga["jenis_harga"] == "beli"].copy()
    beli["bulan"] = beli["bulan"].dt.to_period("M")
    harga_beli = beli.pivot_table(index="bulan", columns="sku", values="harga")
    harga_beli = harga_beli.reindex(semua_bulan).ffill().bfill()

    def harga_beli_bulan(sku: str, bulan: pd.Period):
        if sku in harga_beli.columns:
            return harga_beli.at[bulan, sku]
        return np.nan

    def hpp_dari_beli(sku: str, bulan: pd.Period):
        if pd.notna(info.at[sku, "sku_induk"]):
            return harga_beli_bulan(info.at[sku, "sku_induk"], bulan) * info.at[
                sku, "faktor_ke_induk"
            ]
        if info.at[sku, "is_bundle"]:
            komponen = bundle[bundle["sku_paket"] == sku]
            total = 0
            for sku_komponen, qty in zip(
                komponen["sku_komponen"], komponen["qty_komponen_per_paket"]
            ):
                total = total + harga_beli_bulan(sku_komponen, bulan) * qty
            return total
        return harga_beli_bulan(sku, bulan)

    offline = items[items["kanal"] == "Offline"].copy()
    pasangan = offline[["sku", "bulan"]].drop_duplicates()
    pasangan["hpp_unit"] = [
        hpp_dari_beli(s, b) for s, b in zip(pasangan["sku"], pasangan["bulan"])
    ]
    offline = offline.merge(pasangan, on=["sku", "bulan"], how="left")
    offline["hpp_unit"] = offline["hpp_unit"].fillna(offline["sku"].map(info["hpp"]))
    offline["laba_bersih"] = offline["revenue"] - offline["qty"] * offline["hpp_unit"]

    online = finansial.copy()
    online["bulan"] = online["order_date"].dt.to_period("M")
    online["kategori"] = online["sku"].map(info["kategori"])
    online = online.rename(columns={"netto": "revenue"})

    return pd.concat(
        [
            offline[["bulan", "kanal", "kategori", "sku", "revenue", "laba_bersih"]],
            online[["bulan", "kanal", "kategori", "sku", "revenue", "laba_bersih"]],
        ],
        ignore_index=True,
    )


def _muat(engine: Any, processed_dir: Path) -> SimpleNamespace:
    products = _baca("products", engine, processed_dir)
    items = _baca("transaction_items", engine, processed_dir)
    finansial = _baca("online_item_financials", engine, processed_dir)
    metrik = _baca("marketplace_metrics", engine, processed_dir)
    riwayat_harga = _baca("product_price_history", engine, processed_dir)
    bundle = _baca("bundle_components", engine, processed_dir)

    info = products.set_index("sku")
    items["bulan"] = items["tanggal"].dt.to_period("M")
    items["kategori"] = items["sku"].map(info["kategori"])
    items["nama"] = items["sku"].map(info["nama"])
    metrik["bulan"] = metrik["periode_mulai"].dt.to_period("M")

    bulan_awal = items["bulan"].min()
    bulan_akhir = items["bulan"].max()
    bulan_mulai_kanal = items.groupby("kanal")["bulan"].min()
    bulan_terakhir_kanal = items.groupby("kanal")["bulan"].max()

    return SimpleNamespace(
        products=products,
        info=info,
        items=items,
        metrik=metrik,
        laba=_hitung_laba(items, finansial, products, riwayat_harga, bundle, bulan_akhir),
        BULAN_AWAL=bulan_awal,
        BULAN_AKHIR=bulan_akhir,
        BULAN_LENGKAP=bulan_terakhir_kanal.min(),
        BULAN_MULAI_KANAL=bulan_mulai_kanal,
        BULAN_TERAKHIR_KANAL=bulan_terakhir_kanal,
    )


def ambil() -> SimpleNamespace:
    global _data, _sidik
    engine, processed_dir = _pastikan_sumber()

    if _data is None:
        _data = _muat(engine, processed_dir)
        _sidik = _sidik_data(engine, processed_dir)
        logger.info(
            "Data Sales Analytics dimuat dari %s: %d baris (%s s/d %s)",
            _sumber_aktif,
            len(_data.items),
            _data.BULAN_AWAL,
            _data.BULAN_AKHIR,
        )
        return _data

    try:
        sidik_sekarang = _sidik_data(engine, processed_dir)
        if sidik_sekarang != _sidik:
            _data = _muat(engine, processed_dir)
            _sidik = sidik_sekarang
            logger.info("Data Sales Analytics dimuat ulang sampai %s", _data.BULAN_AKHIR)
    except Exception as exc:
        logger.warning("Gagal memeriksa pembaruan Sales Analytics, memakai cache: %s", exc)

    return _data
