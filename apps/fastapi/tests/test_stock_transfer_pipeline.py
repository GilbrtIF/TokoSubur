from __future__ import annotations

from io import BytesIO
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.data_processing.core.settings import Settings
from app.data_processing.pipelines.stock_import_pipeline import run_stock_import_pipeline
from app.data_processing.pipelines.stock_transfer_pipeline import (
    StockTransferPipelineError,
    TransferReferences,
    read_transfer_sheets,
    run_stock_transfer_pipeline,
)
from app.main import create_app

MASUK_KELUAR = ["Tanggal", "SKU", "Jenis", "Qty", "Harga Beli Satuan", "Supplier", "Keterangan"]
PEMECAHAN = ["Tanggal", "Barang Induk", "Bahan Dipakai (kg)", "SKU Hasil", "Jumlah Kemasan", "Catatan"]
RAKIT = ["Tanggal", "SKU Paket", "Jumlah Paket Jadi", "Catatan"]


def referensi() -> TransferReferences:
    products = pd.DataFrame(
        [
            {"sku": "UREA50KG", "nama": "Pupuk Urea Petro (karung 50 kg)", "sku_induk": None, "faktor_ke_induk": None,
             "nama_induk": "Pupuk Urea Petro", "is_induk_pemecahan": True, "is_bundle": False, "isi_per_pembelian": 50},
            {"sku": "UREA", "nama": "Urea Curah", "sku_induk": "UREA50KG", "faktor_ke_induk": 0.5,
             "nama_induk": "Pupuk Urea Petro", "is_induk_pemecahan": False, "is_bundle": False, "isi_per_pembelian": None},
            {"sku": "KCL50KG", "nama": "Pupuk KCL Mahkota (karung 50 kg)", "sku_induk": None, "faktor_ke_induk": None,
             "nama_induk": "Pupuk KCL Mahkota", "is_induk_pemecahan": True, "is_bundle": False, "isi_per_pembelian": 50},
            {"sku": "KCL", "nama": "KCL Curah", "sku_induk": "KCL50KG", "faktor_ke_induk": 0.5,
             "nama_induk": "Pupuk KCL Mahkota", "is_induk_pemecahan": False, "is_bundle": False, "isi_per_pembelian": None},
            {"sku": "AGB", "nama": "Pupuk Amazing Grow Pembuahan", "sku_induk": None, "faktor_ke_induk": None,
             "nama_induk": None, "is_induk_pemecahan": False, "is_bundle": False, "isi_per_pembelian": None},
            {"sku": "AGT", "nama": "Pupuk Amazing Grow Pertumbuhan", "sku_induk": None, "faktor_ke_induk": None,
             "nama_induk": None, "is_induk_pemecahan": False, "is_bundle": False, "isi_per_pembelian": None},
            {"sku": "PAKETAG", "nama": "Paket AG Buah dan Tumbuh", "sku_induk": None, "faktor_ke_induk": None,
             "nama_induk": None, "is_induk_pemecahan": False, "is_bundle": True, "isi_per_pembelian": None},
        ]
    )
    components = pd.DataFrame(
        [
            {"sku_paket": "PAKETAG", "sku_komponen": "AGB", "qty_komponen_per_paket": 1},
            {"sku_paket": "PAKETAG", "sku_komponen": "AGT", "qty_komponen_per_paket": 1},
        ]
    )
    return TransferReferences(products=products, bundle_components=components)


def buat_template(masuk_keluar=(), pemecahan=(), rakit=()) -> bytes:
    berkas = BytesIO()
    with pd.ExcelWriter(berkas, engine="openpyxl") as writer:
        pd.DataFrame(list(masuk_keluar), columns=MASUK_KELUAR).to_excel(writer, sheet_name="Masuk Keluar", index=False)
        pd.DataFrame(list(pemecahan), columns=PEMECAHAN).to_excel(writer, sheet_name="Pemecahan", index=False)
        pd.DataFrame(list(rakit), columns=RAKIT).to_excel(writer, sheet_name="Rakit Paket", index=False)
        pd.DataFrame([["Petunjuk pengisian"]]).to_excel(writer, sheet_name="Petunjuk", index=False, header=False)
    return berkas.getvalue()


def proses(pemecahan=(), rakit=()):
    isi = buat_template(pemecahan=pemecahan, rakit=rakit)
    return run_stock_transfer_pipeline(read_transfer_sheets(isi, "stok.xlsx"), "stok.xlsx", referensi())


def mutasi(baris):
    return [(m["sku"], m["jenis"], m["qty"]) for m in baris["movements"]]


def test_sheet_kosong_tidak_dibaca():
    assert read_transfer_sheets(buat_template(), "stok.xlsx") == {}
    assert read_transfer_sheets(b"tanggal,sku\n", "stok.csv") == {}


def test_pemecahan_menjadi_split_out_dan_split_in():
    hasil = proses(pemecahan=[["2026-10-06", "Pupuk Urea Petro", 50, "UREA", 100, None]])
    baris = hasil["splitRows"][0]
    assert baris["status"] == "valid"
    assert mutasi(baris) == [("UREA50KG", "SPLIT_OUT", -50), ("UREA", "SPLIT_IN", 100)]
    assert hasil["transferSummary"]["pemecahan"]["movements"] == 2


def test_bahan_kosong_dihitung_dari_jumlah_kemasan():
    hasil = proses(pemecahan=[["2026-10-06", "pupuk urea petro", None, "urea", 40, None]])
    baris = hasil["splitRows"][0]
    assert baris["status"] == "valid"
    assert baris["values"]["qty_induk_keluar"] == 20
    assert hasil["transferChangeLog"][0]["masalah"] == "bahan dipakai kosong"


def test_bahan_berbeda_mengikuti_jumlah_kemasan_dengan_peringatan():
    hasil = proses(pemecahan=[["2026-10-06", "Pupuk Urea Petro", 48, "UREA", "100 bks", None]])
    baris = hasil["splitRows"][0]
    assert baris["status"] == "valid"
    assert mutasi(baris)[0] == ("UREA50KG", "SPLIT_OUT", -50)
    assert baris["warnings"][0]["code"] == "MATERIAL_MISMATCH"


def test_bahan_dalam_karung_dikali_isi_per_karung():
    hasil = proses(pemecahan=[["2026-10-06", "Pupuk Urea Petro", "1 karung", "UREA", 100, None]])
    assert hasil["splitRows"][0]["warnings"] == []


def test_kode_hasil_tertukar_diperbaiki_dari_kemasan_induk():
    hasil = proses(pemecahan=[["2026-10-06", "Pupuk KCL Mahkota", 50, "KLC", 100, None]])
    assert hasil["splitRows"][0]["values"]["sku_hasil"] == "KCL"


@pytest.mark.parametrize(
    ("baris", "kode"),
    [
        (["2026-10-06", "Pupuk Urea Petro", 50, "KCL", 100, None], "PARENT_MISMATCH"),
        (["2026-10-06", "Pupuk Ajaib", 50, "UREA", 100, None], "UNKNOWN_PARENT"),
        (["2026-10-06", "Pupuk Urea Petro", 50, "UREA", 0, None], "INVALID_NUMBER"),
        (["32/13/2026", "Pupuk Urea Petro", 50, "UREA", 100, None], "INVALID_DATE"),
    ],
)
def test_pemecahan_tidak_valid(baris, kode):
    hasil = proses(pemecahan=[baris])
    assert hasil["splitRows"][0]["status"] == "invalid"
    assert hasil["splitRows"][0]["errors"][0]["code"] == kode
    assert hasil["splitRows"][0]["movements"] == []


def test_pemecahan_kembar_tetap_disimpan_dengan_peringatan():
    baris = ["2026-10-06", "Pupuk Urea Petro", 50, "UREA", 100, None]
    hasil = proses(pemecahan=[baris, baris])
    assert [b["status"] for b in hasil["splitRows"]] == ["valid", "valid"]
    assert all(b["warnings"][0]["code"] == "POSSIBLE_DUPLICATE" for b in hasil["splitRows"])


def test_rakit_paket_mengurangi_komponen():
    hasil = proses(rakit=[["2026-10-22", "Paket AG Buah dan Tumbuh", "3 pcs", None]])
    baris = hasil["assemblyRows"][0]
    assert baris["status"] == "valid"
    assert mutasi(baris) == [("AGB", "ASSEMBLE_OUT", -3), ("AGT", "ASSEMBLE_OUT", -3), ("PAKETAG", "ASSEMBLE_IN", 3)]


def test_rakit_kembar_persis_dilewati():
    baris = ["2026-10-22", "PAKETAG", 2, None]
    hasil = proses(rakit=[baris, baris])
    assert [b["status"] for b in hasil["assemblyRows"]] == ["valid", "duplicate"]


@pytest.mark.parametrize(
    ("baris", "kode"),
    [
        (["2026-10-22", "UREA", 1, None], "NOT_BUNDLE"),
        (["2026-10-22", "BIBIT CABAI", 1, None], "UNKNOWN_PRODUCT"),
        (["2026-10-22", "PAKETAG", -1, None], "INVALID_NUMBER"),
    ],
)
def test_rakit_tidak_valid(baris, kode):
    hasil = proses(rakit=[baris])
    assert hasil["assemblyRows"][0]["status"] == "invalid"
    assert hasil["assemblyRows"][0]["errors"][0]["code"] == kode


def test_kolom_wajib_sheet_pemecahan_hilang():
    berkas = BytesIO()
    with pd.ExcelWriter(berkas, engine="openpyxl") as writer:
        pd.DataFrame([["2026-10-06", "UREA", 100]], columns=["Tanggal", "SKU Hasil", "Jumlah Kemasan"]).to_excel(
            writer, sheet_name="Pemecahan", index=False)
    sheets = read_transfer_sheets(berkas.getvalue(), "stok.xlsx")
    with pytest.raises(StockTransferPipelineError) as info:
        run_stock_transfer_pipeline(sheets, "stok.xlsx", referensi())
    assert info.value.code == "MISSING_REQUIRED_COLUMNS"


def test_masuk_keluar_boleh_kosong_jika_ada_pemecahan():
    isi = buat_template(pemecahan=[["2026-10-06", "Pupuk Urea Petro", 50, "UREA", 100, None]])
    hasil = run_stock_import_pipeline(isi, "stok.xlsx", allow_empty_rows=True)
    assert hasil["rows"] == []


def test_qty_karung_di_masuk_keluar_dibaca_angkanya():
    isi = buat_template(masuk_keluar=[["2026-10-04", "UREA50KG", "RESTOK", "1 karung", 651300, "SUP-01", None]])
    hasil = run_stock_import_pipeline(isi, "stok.xlsx")
    assert hasil["rows"][0]["values"]["qty"] == 1
    assert hasil["rows"][0]["errors"] == []


def test_endpoint_mengembalikan_rencana_mutasi(tmp_path: Path, monkeypatch):
    monkeypatch.setattr("app.data_processing.services.stock_import.load_transfer_references", referensi)
    config = Settings(data_processing_api_key="test-internal-key", data_processing_work_dir=tmp_path / "work")
    isi = buat_template(
        masuk_keluar=[["2026-10-04", "UREA50KG", "RESTOK", "1 karung", 651300, "SUP-01", None]],
        pemecahan=[["2026-10-06", "Pupuk Urea Petro", 50, "UREA", 100, None]],
        rakit=[["2026-10-22", "PAKETAG", 2, None]],
    )
    with TestClient(create_app(config)) as client:
        response = client.post(
            "/api/v1/stock-imports/preview",
            files={"file": ("stok.xlsx", isi, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            headers={"X-Internal-API-Key": "test-internal-key"},
        )
    assert response.status_code == 200
    body = response.json()
    assert body["summary"]["totalRows"] == 1
    assert body["transferSummary"]["pemecahan"]["valid"] == 1
    assert body["transferSummary"]["rakitPaket"]["movements"] == 3
    assert body["splitRows"][0]["movements"][0] == {"tanggal": "2026-10-06", "sku": "UREA50KG", "jenis": "SPLIT_OUT", "qty": -50}


def test_tanggal_nomor_seri_excel_terbaca_di_semua_sheet():
    isi = buat_template(
        masuk_keluar=[[46327, "AGB", "RESTOK", 5, 8900, "SUP-03", None]],
        pemecahan=[[46328, "Pupuk Urea Petro", 50, "UREA", 100, None]],
        rakit=[["46333", "PAKETAG", 2, None]],
    )
    masuk_keluar = run_stock_import_pipeline(isi, "stok.xlsx")
    assert masuk_keluar["rows"][0]["values"]["tanggal"] == "2026-11-01"
    assert masuk_keluar["rows"][0]["errors"] == []
    hasil = run_stock_transfer_pipeline(read_transfer_sheets(isi, "stok.xlsx"), "stok.xlsx", referensi())
    assert hasil["splitRows"][0]["values"]["tanggal"] == "2026-11-02"
    assert hasil["assemblyRows"][0]["values"]["tanggal"] == "2026-11-07"


@pytest.mark.parametrize(
    ("qty", "angka"),
    [("20 pcs", 20), ("50.0 kg", 50), ("2 bks", 2), ("1 karung", 1), ("1,5 kg", 1.5), (30, 30)],
)
def test_qty_masuk_keluar_dengan_satuan(qty, angka):
    isi = buat_template(masuk_keluar=[["2026-11-01", "AGB", "RESTOK", qty, 8900, "SUP-03", None]])
    baris = run_stock_import_pipeline(isi, "stok.xlsx")["rows"][0]
    assert baris["errors"] == []
    assert baris["values"]["qty"] == angka
    assert baris["rawValues"]["qty"] == qty


def test_satuan_qty_dicatat_di_log_perubahan():
    isi = buat_template(masuk_keluar=[["2026-11-01", "AGB", "RESTOK", "20 pcs", 8900, "SUP-03", None]])
    hasil = run_stock_import_pipeline(isi, "stok.xlsx")
    perubahan = [log for log in hasil["changeLog"] if log["kolom"] == "qty"]
    assert perubahan and perubahan[0]["nilai_lama"] == "20 pcs"


def test_angka_biasa_tidak_dianggap_tanggal():
    isi = buat_template(masuk_keluar=[[2026, "AGB", "RESTOK", 5, 8900, "SUP-03", None]])
    baris = run_stock_import_pipeline(isi, "stok.xlsx")["rows"][0]
    assert baris["errors"][0]["code"] == "INVALID_DATE"
