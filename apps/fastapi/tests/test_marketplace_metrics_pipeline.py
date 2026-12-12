from __future__ import annotations

from io import BytesIO

import pandas as pd
import pytest

from app.analytics.pencarian import IndeksProduk
from app.data_processing.pipelines.marketplace_metrics_pipeline import (
    MarketplaceMetricsPipelineError,
    MetricReferences,
    run_marketplace_metrics_pipeline,
)

HEADER = "Periode Mulai,Periode Akhir,Kanal,SKU / Nama Produk,Impresi,Klik / Pengunjung,Pesanan,Rating (1-5),Jumlah Ulasan,Harga Tayang (Rp)"
HEADER_TANPA_KANAL = "Periode Mulai,Periode Akhir,SKU / Nama Produk,Impresi,Klik / Pengunjung,Pesanan,Rating (1-5),Jumlah Ulasan,Harga Tayang (Rp)"


def referensi(existing=None):
    products = pd.DataFrame(
        [
            {"sku": "MKP1", "nama": "MKP Pak Tani", "is_sellable": True, "harga_jual_online": 78000},
            {"sku": "GDSLD", "nama": "Gandasil D", "is_sellable": True, "harga_jual_online": 20000},
            {"sku": "GDSLD500", "nama": "Gandasil D", "is_sellable": True, "harga_jual_online": 85000},
        ]
    )
    return MetricReferences(products=products, existing_keys=existing or set())


def jalankan(baris, existing=None, header=HEADER, kanal=None):
    isi = "\n".join([header, *baris]).encode()
    return run_marketplace_metrics_pipeline(isi, "metrik.csv", referensi(existing), kanal)


def test_baris_valid_dirapikan_dan_kanal_dibakukan():
    hasil = jalankan(["2026-11-01,2026-11-30,tiktok shop,mkp1,1.200,30,2,\"4,6\",3,78000"])
    baris = hasil["rows"][0]
    assert baris["status"] == "valid"
    assert baris["values"]["kanal"] == "TikTok Shop"
    assert baris["values"]["sku"] == "MKP1"
    assert baris["values"]["impresi"] == 1200
    assert baris["values"]["rating"] == 4.6
    assert baris["values"]["periode"] == "2026-11"


def test_nama_ganda_dipilih_dari_harga_tayang():
    hasil = jalankan(["2026-11-01,2026-11-30,Shopee,Gandasil D,500,20,1,,,84000"])
    baris = hasil["rows"][0]
    assert baris["status"] == "valid"
    assert baris["values"]["sku"] == "GDSLD500"
    assert baris["values"]["sku_inferred"] is True


def test_nama_ganda_tanpa_harga_ditolak():
    hasil = jalankan(["2026-11-01,2026-11-30,Shopee,Gandasil D,500,20,1,,,"])
    baris = hasil["rows"][0]
    assert baris["status"] == "invalid"
    assert baris["errors"][0]["code"] == "AMBIGUOUS_PRODUCT"
    assert {s["sku"] for s in baris["suggestions"]} == {"GDSLD", "GDSLD500"}


def test_produk_salah_ketik_diberi_saran():
    hasil = jalankan(["2026-11-01,2026-11-30,Shopee,MKP Pak Tni,500,20,1,,,"])
    baris = hasil["rows"][0]
    assert baris["status"] == "invalid"
    assert baris["errors"][0]["code"] == "UNKNOWN_PRODUCT"
    assert baris["suggestions"][0]["sku"] == "MKP1"


def test_sku_ganda_di_periode_dan_kanal_sama_ditolak_semua():
    hasil = jalankan([
        "2026-11-01,2026-11-30,Shopee,MKP1,500,20,1,,,",
        "2026-11-01,2026-11-30,Shopee,MKP Pak Tani,600,25,1,,,",
    ])
    assert [b["status"] for b in hasil["rows"]] == ["invalid", "invalid"]
    assert all(b["errors"][0]["code"] == "DUPLICATE_IN_FILE" for b in hasil["rows"])


def test_baris_sama_persis_hanya_disimpan_sekali():
    baris = "2026-11-01,2026-11-30,Shopee,MKP1,500,20,1,,,"
    hasil = jalankan([baris, baris])
    assert [b["status"] for b in hasil["rows"]] == ["valid", "duplicate"]


def test_metrik_yang_sudah_tersimpan_dilewati():
    hasil = jalankan(["2026-11-01,2026-11-30,Shopee,MKP1,500,20,1,,,"], existing={("2026-11", "Shopee", "MKP1")})
    assert hasil["rows"][0]["status"] == "duplicate"


@pytest.mark.parametrize(
    ("baris", "kode"),
    [
        ("2026-11-01,2026-12-05,Shopee,MKP1,500,20,1,,,", "INVALID_PERIOD"),
        ("2026-11-01,2026-11-30,Offline,MKP1,500,20,1,,,", "NOT_MARKETPLACE"),
        ("2026-11-01,2026-11-30,Shopee,MKP1,lima,20,1,,,", "INVALID_NUMBER"),
        ("2026-11-01,2026-11-30,Shopee,MKP1,500,20,1,6,,", "INVALID_RATING"),
    ],
)
def test_nilai_tidak_valid(baris, kode):
    hasil = jalankan([baris])
    assert hasil["rows"][0]["status"] == "invalid"
    assert hasil["rows"][0]["errors"][0]["code"] == kode


def test_klik_melebihi_impresi_hanya_peringatan():
    hasil = jalankan(["2026-11-01,2026-11-30,Shopee,MKP1,10,20,1,,,"])
    assert hasil["rows"][0]["status"] == "valid"
    assert hasil["rows"][0]["warnings"][0]["code"] == "CLICKS_ABOVE_IMPRESSIONS"


def test_kolom_wajib_hilang():
    isi = b"Periode Mulai,Kanal,SKU\n2026-11-01,Shopee,MKP1\n"
    with pytest.raises(MarketplaceMetricsPipelineError) as info:
        run_marketplace_metrics_pipeline(isi, "metrik.csv", referensi())
    assert info.value.code == "MISSING_REQUIRED_COLUMNS"


def test_kanal_dari_dropdown_saat_file_tanpa_kolom_kanal():
    hasil = jalankan(["2026-11-01,2026-11-30,MKP1,500,20,1,,,"], header=HEADER_TANPA_KANAL, kanal="tokopedia")
    baris = hasil["rows"][0]
    assert hasil["channel"] == "Tokopedia"
    assert baris["status"] == "valid"
    assert baris["values"]["kanal"] == "Tokopedia"


def test_kolom_kanal_wajib_jika_kanal_tidak_dipilih():
    with pytest.raises(MarketplaceMetricsPipelineError) as info:
        jalankan(["2026-11-01,2026-11-30,MKP1,500,20,1,,,"], header=HEADER_TANPA_KANAL)
    assert info.value.code == "MISSING_REQUIRED_COLUMNS"


def test_kanal_di_file_berbeda_dengan_dropdown_ditolak():
    hasil = jalankan([
        "2026-11-01,2026-11-30,Shopee,MKP1,500,20,1,,,",
        "2026-11-01,2026-11-30,,GDSLD,500,20,1,,,20000",
    ], kanal="Tokopedia")
    assert hasil["rows"][0]["errors"][0]["code"] == "CHANNEL_MISMATCH"
    assert hasil["rows"][1]["status"] == "valid"
    assert hasil["rows"][1]["values"]["kanal"] == "Tokopedia"


def test_kanal_dropdown_tidak_dikenal():
    with pytest.raises(MarketplaceMetricsPipelineError) as info:
        jalankan(["2026-11-01,2026-11-30,Shopee,MKP1,500,20,1,,,"], kanal="Lazada")
    assert info.value.code == "INVALID_CHANNEL"


def test_file_lama_tiga_sheet_hanya_sheet_kanal_terpilih():
    kolom = HEADER.split(",")
    berkas = BytesIO()
    with pd.ExcelWriter(berkas, engine="openpyxl") as writer:
        for nama in ["Shopee", "Tokopedia", "TikTok Shop"]:
            pd.DataFrame([["2026-11-01", "2026-11-30", nama, "MKP1", 500, 20, 1, None, None, None]],
                         columns=kolom).to_excel(writer, sheet_name=nama, index=False)
    hasil = run_marketplace_metrics_pipeline(berkas.getvalue(), "lama.xlsx", referensi(), "TikTok Shop")
    assert hasil["sheets"] == ["TikTok Shop"]
    assert set(hasil["skippedSheets"]) == {"Shopee", "Tokopedia"}
    assert hasil["summary"]["valid"] == 1


def test_pencarian_tfidf_menemukan_kueri_sebagian():
    produk = referensi().products
    hasil = IndeksProduk(produk).cari("gan")
    assert set(hasil.index) == {"GDSLD", "GDSLD500"}
