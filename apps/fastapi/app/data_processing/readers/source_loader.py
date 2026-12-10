"""Source-file loading for the Tokosubur data-wrangling inputs.

Column names and header markers are taken from the Gathering section of
notebooks/01_data_wrangling.ipynb. This module loads source frames only; cleaning,
SKU decisions, business rules, and final table construction are separate stages.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

from app.data_processing.core.exceptions import SourceFileError
from app.data_processing.readers.excel import read_all_sheets, read_excel_by_header

OFFLINE_COLUMNS = {
    "tgl": "tanggal",
    "tanggal": "tanggal",
    "no nota": "no_nota",
    "no. nota": "no_nota",
    "nama barang": "nama_produk",
    "nama produk di nota": "nama_produk",
    "jml": "qty",
    "qty": "qty",
    "harga": "harga_satuan",
    "harga satuan": "harga_satuan",
    "disc": "diskon",
    "diskon": "diskon",
    "total": "subtotal",
    "subtotal": "subtotal",
    "ket": "catatan",
    "catatan": "catatan",
}

ONLINE_COLUMNS = {
    "NO": "no",
    "TANGGAL PESANAN MASUK": "tanggal_pesanan",
    "NO ORDER": "no_order",
    "DAERAH": "daerah",
    "NO HP": "no_hp",
    "SKU BARANG": "sku_barang",
    "NAMA PRODUK": "nama_produk",
    "HARGA": "harga",
    "QTY": "qty",
    "BRUTO": "bruto",
    "DISKON": "diskon_persen",
    "RP DISKON PLATFORM": "rp_diskon_platform",
    "RP DISKON": "rp_diskon",
    "NETTO": "netto",
    "TOTAL": "total",
    "ONGKIR": "ongkir",
    "PROMO ONGKIR": "promo_ongkir",
    "BIAYA PROGRAM ONGKIR": "biaya_program_ongkir",
    "SISA ONGKIR (TANGGUNGAN PEMBELI)": "sisa_ongkir_pembeli",
    "KOMISI PLATFORM": "komisi_platform",
    "KOMISI AFFILIATOR / BIAYA CASHBACK": "komisi_affiliator",
    "LABA KOTOR (TIKTOK)": "laba_kotor",
    "HARGA KULAKAN": "harga_kulakan",
    "BIAYA PACKING": "biaya_packing",
    "LABA BERSIH": "laba_bersih",
    "BIAYA BALIK KULAKAN": "biaya_balik_kulakan",
    "LABA BERSIH TOTAL": "laba_bersih_total",
}

STOCK_COLUMNS = {
    "tanggal": "tanggal",
    "tgl": "tanggal",
    "sku": "sku_teks",
    "kode": "sku_teks",
    "jenis": "jenis",
    "qty": "qty_teks",
    "jumlah": "qty_teks",
    "harga beli satuan": "harga_beli",
    "harga beli": "harga_beli",
    "supplier": "supplier",
    "keterangan": "keterangan",
    "ket": "keterangan",
}

SPLIT_COLUMNS = {
    "Tanggal": "tanggal",
    "Barang Induk": "barang_induk",
    "Bahan Dipakai (kg)": "bahan_teks",
    "SKU Hasil": "sku_hasil_teks",
    "Jumlah Kemasan": "kemasan_teks",
    "Catatan": "catatan",
}

ASSEMBLY_COLUMNS = {
    "Tanggal": "tanggal",
    "SKU Paket": "sku_paket_teks",
    "Jumlah Paket Jadi": "paket_teks",
    "Catatan": "catatan",
}

METRICS_COLUMNS = {
    "Periode Mulai": "periode_mulai",
    "Periode Akhir": "periode_akhir",
    "Kanal": "kanal",
    "SKU / Nama Produk": "produk",
    "Impresi": "impresi",
    "Klik / Pengunjung": "klik",
    "Pesanan": "pesanan",
    "Rating (1-5)": "rating",
    "Jumlah Ulasan": "jumlah_ulasan",
    "Harga Tayang (Rp)": "harga_tayang",
}


@dataclass(slots=True)
class RawDataBundle:
    """Raw source tables loaded for one historical/batch wrangling run."""

    master_kategori: pd.DataFrame
    master_konversi: pd.DataFrame
    master_harga: pd.DataFrame
    master_komposisi: pd.DataFrame
    master_supplier: pd.DataFrame
    offline_raw: pd.DataFrame
    online_raw: pd.DataFrame
    stock_in_out_raw: pd.DataFrame
    stock_split_raw: pd.DataFrame
    stock_assembly_raw: pd.DataFrame
    stock_opname_raw: pd.DataFrame
    marketplace_metrics_raw: pd.DataFrame | None
    stock_in_out_original_columns: dict[str, list[str]]
    marketplace_metrics_original_columns: dict[str, list[str]] | None


class SourceLoader:
    """Load the source directory layout used by the Data Science repository."""

    def __init__(self, raw_root: str | Path) -> None:
        self.raw_root = Path(raw_root).expanduser().resolve()
        if not self.raw_root.exists() or not self.raw_root.is_dir():
            raise SourceFileError(f"Direktori data mentah tidak ditemukan: {self.raw_root}")

    def _require_files(self, files: list[Path], description: str) -> list[Path]:
        if not files:
            raise SourceFileError(f"Tidak ada file {description} di {self.raw_root}.")
        return files

    def load_master_tables(self) -> dict[str, pd.DataFrame]:
        master_root = self.raw_root / "master_produk"
        paths = {
            "master_kategori": master_root / "master_kategori.csv",
            "master_konversi": master_root / "master_induk_konversi.csv",
            "master_harga": master_root / "penetapan_harga_dasar.xlsx",
            "master_komposisi": master_root / "master_paket_komposisi.csv",
            "master_supplier": master_root / "master_supplier.csv",
        }
        missing = [str(path) for path in paths.values() if not path.is_file()]
        if missing:
            raise SourceFileError("File master wajib tidak ditemukan: " + ", ".join(missing))
        return {
            "master_kategori": pd.read_csv(paths["master_kategori"]),
            "master_konversi": pd.read_csv(paths["master_konversi"]),
            "master_harga": pd.read_excel(paths["master_harga"]),
            "master_komposisi": pd.read_csv(paths["master_komposisi"]),
            "master_supplier": pd.read_csv(paths["master_supplier"]),
        }

    def load_offline_sales(self) -> pd.DataFrame:
        files = self._require_files(
            sorted((self.raw_root / "rekap_offline").glob("*.xlsx")),
            "rekap penjualan offline (*.xlsx)",
        )
        parts: list[pd.DataFrame] = []
        for path in files:
            frame = read_excel_by_header(path, "nota")
            frame = frame.rename(columns=lambda name: OFFLINE_COLUMNS.get(str(name).lower(), name))
            match = re.search(r"\d{4}-\d{2}", path.name)
            if not match:
                raise SourceFileError(f"Nama file offline tidak memiliki periode YYYY-MM: {path.name}")
            frame["berkas"] = path.name
            frame["bulan_berkas"] = match[0]
            parts.append(frame)
        return pd.concat(parts, ignore_index=True)

    def load_online_sales(self) -> pd.DataFrame:
        files = self._require_files(
            sorted((self.raw_root / "rekap_online").glob("rekap_online_*.xlsx")),
            "rekap penjualan marketplace (rekap_online_*.xlsx)",
        )
        parts: list[pd.DataFrame] = []
        for path in files:
            frame = read_excel_by_header(path, "NO ORDER")
            frame = frame.rename(columns=lambda name: ONLINE_COLUMNS.get(str(name).strip().upper(), name))
            match = re.search(r"rekap_online_(\w+?)_(\d{4}-\d{2})", path.name)
            if not match:
                raise SourceFileError(f"Nama file online tidak sesuai pola kanal-periode: {path.name}")
            frame["platform"] = match[1]
            frame["bulan_laporan"] = match[2]
            frame["berkas"] = path.name
            parts.append(frame)
        return pd.concat(parts, ignore_index=True)

    def load_stock_workbooks(self) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, dict[str, list[str]]]:
        stock_root = self.raw_root / "stok"
        stock_path = stock_root / "stok_masuk_keluar.xlsx"
        split_path = stock_root / "stok_pemecahan.xlsx"
        assembly_path = stock_root / "stok_rakit_paket.xlsx"
        missing = [str(path) for path in (stock_path, split_path, assembly_path) if not path.is_file()]
        if missing:
            raise SourceFileError("Workbook stok wajib tidak ditemukan: " + ", ".join(missing))

        stock_in_out, original_columns = read_all_sheets(stock_path, "jenis", STOCK_COLUMNS)
        stock_split, _ = read_all_sheets(split_path, "SKU Hasil", SPLIT_COLUMNS)
        stock_assembly, _ = read_all_sheets(assembly_path, "SKU Paket", ASSEMBLY_COLUMNS)
        return stock_in_out, stock_split, stock_assembly, original_columns

    def load_stock_opname(self) -> pd.DataFrame:
        files = self._require_files(
            sorted((self.raw_root / "stok").glob("stok_opname_*.xlsx")),
            "file stok opname (stok_opname_*.xlsx)",
        )
        parts: list[pd.DataFrame] = []
        for path in files:
            frame = read_excel_by_header(path, "SKU")
            frame = frame.rename(
                columns={
                    "Tanggal Opname": "tanggal",
                    "SKU": "sku_teks",
                    "Stok Fisik": "stok_fisik",
                    "Catatan": "catatan",
                }
            )
            match = re.search(r"\d{4}-\d{2}-\d{2}", path.name)
            if not match:
                raise SourceFileError(f"Nama file opname tidak memiliki tanggal YYYY-MM-DD: {path.name}")
            frame["berkas"] = path.name
            frame["tanggal_berkas"] = match[0]
            parts.append(frame)
        return pd.concat(parts, ignore_index=True)

    def load_marketplace_metrics(self) -> tuple[pd.DataFrame | None, dict[str, list[str]] | None]:
        path = self.raw_root / "rekap_online" / "metrik_marketplace_OPSIONAL.xlsx"
        if not path.is_file():
            return None, None
        frame, original_columns = read_all_sheets(path, "Kanal", METRICS_COLUMNS)
        return frame, original_columns

    def load_all(self) -> RawDataBundle:
        masters = self.load_master_tables()
        offline = self.load_offline_sales()
        online = self.load_online_sales()
        stock_in_out, stock_split, stock_assembly, stock_columns = self.load_stock_workbooks()
        stock_opname = self.load_stock_opname()
        metrics, metrics_columns = self.load_marketplace_metrics()
        return RawDataBundle(
            **masters,
            offline_raw=offline,
            online_raw=online,
            stock_in_out_raw=stock_in_out,
            stock_split_raw=stock_split,
            stock_assembly_raw=stock_assembly,
            stock_opname_raw=stock_opname,
            marketplace_metrics_raw=metrics,
            stock_in_out_original_columns=stock_columns,
            marketplace_metrics_original_columns=metrics_columns,
        )
