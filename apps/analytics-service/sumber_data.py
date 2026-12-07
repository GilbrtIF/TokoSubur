# Memuat data penjualan untuk API, lalu menyiapkan tabel laba per baris penjualan (dipakai untuk margin).
#
# Sumber data:
# - Jika DATABASE_URL diisi (di file .env atau variabel lingkungan), data dibaca dari PostgreSQL.
# - Jika tidak, data dibaca dari CSV hasil wrangling di folder DATA_DIR (bawaan: folder data/ di sini),
#   berguna untuk mencoba tanpa database.
# Data dimuat ulang otomatis jika isinya berubah, misalnya setelah import data bulan baru.
#
# Aturan perhitungan sama dengan notebook 02_eda.ipynb:
# - Angka penjualan hanya dari transaction_items (penjualan_ambigu tidak ikut).
# - Omzet offline = subtotal, omzet online = netto.
# - Laba online = laba_bersih di online_item_financials (sudah dikurangi HPP dan biaya platform).
# - Laba offline = omzet - qty x HPP per unit, HPP dari harga beli terakhir sampai bulan transaksi.

import os
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
from dotenv import load_dotenv
from sqlalchemy import create_engine, text

FOLDER = Path(__file__).resolve().parent
load_dotenv(FOLDER / ".env")

PROCESSED = Path(os.getenv("DATA_DIR") or FOLDER / "data")
DATABASE_URL = os.getenv("DATABASE_URL")

KANAL = ["Offline", "Shopee", "Tokopedia", "TikTok Shop"]
KANAL_ONLINE = ["Shopee", "Tokopedia", "TikTok Shop"]

# Hanya kolom yang dipakai perhitungan. Kolom lain di tabel boleh bertambah tanpa mengganggu API.
KOLOM = {
    "products": ["sku", "nama", "kategori", "is_sellable", "is_bundle", "sku_induk", "faktor_ke_induk", "hpp"],
    "transaction_items": ["transaction_id", "kanal", "tanggal", "sku", "qty", "revenue"],
    "online_item_financials": ["kanal", "order_date", "sku", "netto", "laba_bersih"],
    "marketplace_metrics": ["periode_mulai", "kanal", "sku", "impresi", "klik", "pesanan"],
    "product_price_history": ["jenis_harga", "sku", "bulan", "harga"],
    "bundle_components": ["sku_paket", "sku_komponen", "qty_komponen_per_paket"],
}
KOLOM_TANGGAL = ["tanggal", "order_date", "periode_mulai", "bulan"]


# ---------- koneksi database ----------
def buat_engine(url):
    # Alamat dari layanan seperti Supabase/Neon biasanya diawali postgres:// atau postgresql://.
    # Driver yang dipakai di sini adalah psycopg (versi 3), jadi awalannya disesuaikan.
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return create_engine(url, pool_pre_ping=True)


engine = buat_engine(DATABASE_URL) if DATABASE_URL else None
SUMBER = "PostgreSQL" if engine is not None else "CSV"

if engine is None and not (PROCESSED / "transaction_items.csv").exists():
    raise RuntimeError(
        f"Tidak ada sumber data. Isi DATABASE_URL di file .env, "
        f"atau taruh CSV hasil wrangling di {PROCESSED} (atau atur DATA_DIR)."
    )


def baca(nama):
    kolom = KOLOM[nama]
    if engine is not None:
        tabel = pd.read_sql(f"SELECT {', '.join(kolom)} FROM {nama}", engine)
    else:
        tabel = pd.read_csv(PROCESSED / f"{nama}.csv", usecols=kolom)
    for k in kolom:
        if k in KOLOM_TANGGAL:
            tabel[k] = pd.to_datetime(tabel[k])
    return tabel


def sidik_data():
    # Ringkasan kecil isi data. Jika berubah, berarti ada data baru (import) dan data perlu dimuat ulang.
    if engine is None:
        return [os.path.getmtime(PROCESSED / f"{nama}.csv") for nama in KOLOM]
    query = text("""
        SELECT
            (SELECT COUNT(*) FROM transaction_items),
            (SELECT MAX(tanggal) FROM transaction_items),
            (SELECT SUM(revenue) FROM transaction_items),
            (SELECT COUNT(*) FROM online_item_financials),
            (SELECT SUM(laba_bersih) FROM online_item_financials),
            (SELECT COUNT(*) FROM marketplace_metrics),
            (SELECT COUNT(*) FROM product_price_history),
            (SELECT COUNT(*) FROM products),
            (SELECT COUNT(*) FROM bundle_components)
    """)
    with engine.connect() as koneksi:
        return list(koneksi.execute(query).one())


# ---------- laba per baris penjualan ----------
def hitung_laba(items, finansial, products, riwayat_harga, bundle, bulan_akhir):
    info = products.set_index("sku")

    # harga beli per SKU per bulan; bulan tanpa restok memakai harga terakhir
    semua_bulan = pd.period_range(riwayat_harga["bulan"].min().to_period("M"), bulan_akhir, freq="M")
    beli = riwayat_harga[riwayat_harga["jenis_harga"] == "beli"].copy()
    beli["bulan"] = beli["bulan"].dt.to_period("M")
    harga_beli = beli.pivot_table(index="bulan", columns="sku", values="harga")
    harga_beli = harga_beli.reindex(semua_bulan).ffill()

    def harga_beli_bulan(sku, bulan):
        if sku in harga_beli.columns:
            return harga_beli.at[bulan, sku]
        return np.nan

    def hpp_dari_beli(sku, bulan):
        if pd.notna(info.at[sku, "sku_induk"]):                 # kemasan hasil pemecahan
            return harga_beli_bulan(info.at[sku, "sku_induk"], bulan) * info.at[sku, "faktor_ke_induk"]
        if info.at[sku, "is_bundle"]:                            # paket = jumlah HPP komponen
            komponen = bundle[bundle["sku_paket"] == sku]
            total = 0
            for sku_komponen, qty in zip(komponen["sku_komponen"], komponen["qty_komponen_per_paket"]):
                total = total + harga_beli_bulan(sku_komponen, bulan) * qty
            return total
        return harga_beli_bulan(sku, bulan)

    offline = items[items["kanal"] == "Offline"].copy()
    pasangan = offline[["sku", "bulan"]].drop_duplicates()
    pasangan["hpp_unit"] = [hpp_dari_beli(s, b) for s, b in zip(pasangan["sku"], pasangan["bulan"])]
    offline = offline.merge(pasangan, on=["sku", "bulan"], how="left")
    offline["hpp_unit"] = offline["hpp_unit"].fillna(offline["sku"].map(info["hpp"]))  # belum pernah dibeli: HPP master
    offline["laba_bersih"] = offline["revenue"] - offline["qty"] * offline["hpp_unit"]

    online = finansial.copy()
    online["bulan"] = online["order_date"].dt.to_period("M")
    online["kategori"] = online["sku"].map(info["kategori"])
    online = online.rename(columns={"netto": "revenue"})

    # satu tabel: setiap baris penjualan beserta omzet dan laba bersihnya
    return pd.concat([
        offline[["bulan", "kanal", "kategori", "sku", "revenue", "laba_bersih"]],
        online[["bulan", "kanal", "kategori", "sku", "revenue", "laba_bersih"]],
    ], ignore_index=True)


def muat():
    products = baca("products")
    items = baca("transaction_items")
    finansial = baca("online_item_financials")
    metrik = baca("marketplace_metrics")
    riwayat_harga = baca("product_price_history")
    bundle = baca("bundle_components")

    info = products.set_index("sku")
    items["bulan"] = items["tanggal"].dt.to_period("M")
    items["kategori"] = items["sku"].map(info["kategori"])
    items["nama"] = items["sku"].map(info["nama"])
    metrik["bulan"] = metrik["periode_mulai"].dt.to_period("M")

    bulan_awal = items["bulan"].min()
    bulan_akhir = items["bulan"].max()
    bulan_mulai_kanal = items.groupby("kanal")["bulan"].min()        # bulan pertama kanal berjualan
    bulan_terakhir_kanal = items.groupby("kanal")["bulan"].max()     # bulan terakhir yang sudah di-import

    return SimpleNamespace(
        products=products,
        info=info,
        items=items,
        metrik=metrik,
        laba=hitung_laba(items, finansial, products, riwayat_harga, bundle, bulan_akhir),
        BULAN_AWAL=bulan_awal,
        BULAN_AKHIR=bulan_akhir,
        BULAN_LENGKAP=bulan_terakhir_kanal.min(),    # bulan terakhir yang sudah ada di semua kanal
        BULAN_MULAI_KANAL=bulan_mulai_kanal,
        BULAN_TERAKHIR_KANAL=bulan_terakhir_kanal,
    )


_data = muat()
_sidik = sidik_data()
print(f"Data dimuat dari {SUMBER}: {len(_data.items)} baris penjualan, {_data.BULAN_AWAL} sampai {_data.BULAN_AKHIR}")


def ambil():
    # Kembalikan data terbaru; muat ulang dulu jika isi data berubah sejak terakhir dimuat.
    # Jika data baru gagal dibaca (misalnya koneksi putus atau CSV setengah ditulis), data lama tetap dipakai.
    global _data, _sidik
    try:
        sidik_sekarang = sidik_data()
        if sidik_sekarang != _sidik:
            _data = muat()
            _sidik = sidik_sekarang
            print(f"Data dimuat ulang dari {SUMBER}: sampai {_data.BULAN_AKHIR}")
    except Exception as error:
        print(f"Gagal memeriksa atau memuat ulang data, memakai data sebelumnya: {error}")
    return _data
