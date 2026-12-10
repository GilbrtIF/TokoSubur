from __future__ import annotations

from pathlib import Path

import pandas as pd

from app.data_processing.pipelines.wrangling_pipeline import run_wrangling_pipeline


def _create_minimal_raw_dataset(data_root: Path) -> None:
    raw = data_root / "raw"
    for folder in ("master_produk", "rekap_offline", "rekap_online", "stok"):
        (raw / folder).mkdir(parents=True, exist_ok=True)

    pd.DataFrame([{"sku": "UREA1", "nama": "Pupuk Urea", "kategori": "Pupuk"}]).to_csv(
        raw / "master_produk" / "master_kategori.csv", index=False
    )
    pd.DataFrame(
        [
            {
                "sku": "UREA1",
                "product_id": 1,
                "parent_id": "UREA",
                "parent_name": "Pupuk Urea",
                "base_unit": "kg",
                "faktor_per_unit_jual": 1.0,
                "isi_per_pembelian": 50,
                "satuan_beli": "karung",
                "is_bundle": False,
            }
        ]
    ).to_csv(raw / "master_produk" / "master_induk_konversi.csv", index=False)
    pd.DataFrame(
        [
            {
                "KODE SKU": "UREA1",
                "NAMA": "Pupuk Urea",
                "HARGA PRODUKSI/KULAKAN": 10000,
                "HPP": 10000,
                "HARGA JUAL ONLINE": 15000,
                "HARGA JUAL OFFLINE": 20000,
                "SUMBER DATA": "test fixture",
            }
        ]
    ).to_excel(raw / "master_produk" / "penetapan_harga_dasar.xlsx", index=False)
    pd.DataFrame(
        columns=["sku_paket", "sku_komponen", "jumlah_per_paket_dalam_satuan_jual_komponen"]
    ).to_csv(raw / "master_produk" / "master_paket_komposisi.csv", index=False)
    pd.DataFrame(
        columns=["supplier_code", "nama_dummy", "kelompok_produk", "lead_time_hari_asumsi"]
    ).to_csv(raw / "master_produk" / "master_supplier.csv", index=False)

    with pd.ExcelWriter(raw / "rekap_offline" / "rekap_offline_2026-10.xlsx", engine="openpyxl") as writer:
        pd.DataFrame([["Rekap Penjualan Toko"]]).to_excel(
            writer, sheet_name="Sheet1", header=False, index=False
        )
        pd.DataFrame(
            [
                {
                    "Tanggal": pd.Timestamp("2026-10-05"),
                    "No Nota": "1234",
                    "Nama Barang": "Pupuk Urea",
                    "Qty": 1,
                    "Harga": 20000,
                    "Disc": 0,
                    "Total": 20000,
                    "Ket": "",
                }
            ]
        ).to_excel(writer, sheet_name="Sheet1", index=False, startrow=1)

    online_columns = [
        "NO", "TANGGAL PESANAN MASUK", "NO ORDER", "DAERAH", "NO HP", "SKU BARANG", "NAMA PRODUK",
        "HARGA", "QTY", "BRUTO", "DISKON", "RP DISKON PLATFORM", "RP DISKON", "NETTO", "TOTAL", "ONGKIR",
        "PROMO ONGKIR", "BIAYA PROGRAM ONGKIR", "SISA ONGKIR (TANGGUNGAN PEMBELI)", "KOMISI PLATFORM",
        "KOMISI AFFILIATOR / BIAYA CASHBACK", "LABA KOTOR (TIKTOK)", "HARGA KULAKAN", "BIAYA PACKING",
        "LABA BERSIH", "BIAYA BALIK KULAKAN", "LABA BERSIH TOTAL",
    ]
    online_row = [
        1, pd.Timestamp("2026-10-06"), "23100000000001", "Surabaya", "08123456789", "UREA1", "Pupuk Urea",
        15000, 1, 15000, "0%", 0, 0, 15000, 15000, 0, 0, 0, 0, 1000, 0, 14000, 10000, 500, 3500, 10000, 3500,
    ]
    with pd.ExcelWriter(raw / "rekap_online" / "rekap_online_shopee_2026-10.xlsx", engine="openpyxl") as writer:
        pd.DataFrame([["Rekap Shopee"]]).to_excel(writer, sheet_name="Sheet1", header=False, index=False)
        pd.DataFrame([online_row], columns=online_columns).to_excel(writer, sheet_name="Sheet1", index=False, startrow=1)

    stock_workbooks = {
        "stok_masuk_keluar.xlsx": ["Tanggal", "SKU", "Jenis", "Qty", "Harga Beli Satuan", "Supplier", "Keterangan"],
        "stok_pemecahan.xlsx": ["Tanggal", "Barang Induk", "Bahan Dipakai (kg)", "SKU Hasil", "Jumlah Kemasan", "Catatan"],
        "stok_rakit_paket.xlsx": ["Tanggal", "SKU Paket", "Jumlah Paket Jadi", "Catatan"],
    }
    for filename, columns in stock_workbooks.items():
        pd.DataFrame(columns=columns).to_excel(raw / "stok" / filename, index=False)

    for date, stock in (("2026-10-01", 100), ("2026-10-31", 98)):
        pd.DataFrame(
            [{"Tanggal Opname": pd.Timestamp(date), "SKU": "UREA1", "Stok Fisik": stock, "Catatan": ""}]
        ).to_excel(raw / "stok" / f"stok_opname_{date}.xlsx", index=False)


def test_full_pipeline_creates_17_tables_and_reconciles_stock(tmp_path: Path):
    data_root = tmp_path / "data"
    _create_minimal_raw_dataset(data_root)

    result = run_wrangling_pipeline(data_root, verbose=False)

    assert len(result.tables) == 17
    assert set(result.validations["lolos"]) == {True}
    assert len(result.validations) == 27
    assert result.tables["online_item_financials"].iloc[0]["laba_bersih"] == 3500
    assert result.tables["stock_movements"]["jenis"].tolist() == ["OPENING", "SALE_OFFLINE", "SALE_ONLINE"]
    final_opname = result.tables["stock_opname"].iloc[-1]
    assert final_opname["stok_fisik"] == 98
    assert final_opname["stok_sistem"] == 98
    assert (result.output_dir / "transaction_items.csv").is_file()
    assert (result.output_dir / "pipeline_summary.json").is_file()


def test_pipeline_does_not_overwrite_baseline_by_default(tmp_path: Path):
    data_root = tmp_path / "data"
    _create_minimal_raw_dataset(data_root)
    baseline_dir = data_root / "processed"
    baseline_dir.mkdir(parents=True)
    baseline_file = baseline_dir / "products.csv"
    baseline_file.write_text("sku\nBASELINE\n", encoding="utf-8")

    result = run_wrangling_pipeline(data_root, verbose=False)

    assert baseline_file.read_text(encoding="utf-8") == "sku\nBASELINE\n"
    assert result.output_dir == data_root / "processed_candidate"
    assert "berbeda" in set(result.baseline_comparison["status"])
    assert result.baseline_comparison.loc[
        result.baseline_comparison["tabel"] == "change_log", "status"
    ].iloc[0] == "additional_output"
