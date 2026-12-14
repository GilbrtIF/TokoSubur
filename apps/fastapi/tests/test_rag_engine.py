from __future__ import annotations

import asyncio
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from app.models.chat_schema import ChatHistoryItem, ChatRequest, ChatUserInfo
from app.services.llm_service import LLMChatService
from app.services.rag_service import (
    KOLOM_STOK,
    Pencarian,
    analisis,
    baca_sumber,
    cek_narasi,
    csv_contoh,
    fakta_stok,
    hitung_stok,
    muat_inventori,
    run_stateless_rag,
)

SNAPSHOT_PATH = (
    Path(__file__).resolve().parents[1] / "artifacts" / "rag_forecast_snapshot.json"
)


@pytest.fixture(scope="module")
def snapshot():
    return baca_sumber(SNAPSHOT_PATH.read_bytes(), "web_forecast_2026-11.json")


@pytest.fixture(scope="module")
def indeks(snapshot):
    return Pencarian(snapshot)


def test_evaluasi_penjualan_notebook_40_kasus(snapshot, indeks):
    kasus = [
        ("lookup SKU", "Berapa prediksi KCL?", "produk", ["KCL"]),
        ("nama lengkap", "Berapa prediksi Kapur Dolomite?", "produk", ["DLMT"]),
        ("dua produk", "Bandingkan Urea Curah dan KCL Curah", "produk", ["UREA", "KCL"]),
        ("nama tumpang tindih", "Berapa prediksi NPK Mutiara GROWER?", "produk", ["NPKMGRW"]),
        ("SKU mengandung spasi", "Berapa prediksi MST 2L?", "produk", ["MST 2L"]),
        ("nama ambigu", "Berapa prediksi Antracol 70 WP?", "ambigu", None),
        ("disambiguasi", "Prediksi Antracol 70 WP (ANTRCL500)?", "produk", ["ANTRCL500"]),
        ("salah ketik", "Berapa prediksi Kapur Dolomte?", "saran", None),
        ("sebagian tak dikenal", "Bandingkan KCL dan XYZBARU", "klarifikasi", None),
        ("prediksi teratas", "3 SKU dengan prediksi tertinggi November 2026", "peringkat", ["DLMT", "KCL", "UREA"]),
        ("realisasi teratas", "3 SKU dengan aktual tertinggi Oktober 2026", "peringkat", ["KCL", "DLMT", "TROBOS100"]),
        ("kenaikan unit", "5 produk dengan kenaikan terbesar dalam unit", "peringkat", ["UREA", "DLMT", "GRNSTIK", "EMKAPE1", "DANGKE100"]),
        ("penurunan unit", "3 produk dengan penurunan terbesar", "peringkat", ["KCL", "KOVINPLUS", "GIBGRO"]),
        ("kenaikan persen", "3 SKU dengan kenaikan persentase terbesar", "peringkat", ["M21", "BBLSS", "GDSLB500"]),
        ("peringkat kelompok", "Mana yang paling tinggi antara KCL dan UREA?", "peringkat", ["KCL"]),
        ("total", "Berapa total prediksi semua SKU?", "total", None),
        ("jumlah produk", "Berapa jumlah SKU?", "hitung", None),
        ("aktual nol", "Berapa SKU dengan penjualan Oktober nol?", "hitung", None),
        ("riwayat jarang", "Berapa SKU dengan riwayat penjualan jarang?", "hitung", None),
        ("riwayat kosong", "Berapa SKU tanpa penjualan tercatat?", "hitung", None),
        ("ambang prediksi", "Berapa SKU dengan prediksi di atas 100 unit?", "hitung", None),
        ("persen ketika nol", "Berapa persen perubahan ANTILA500?", "produk", ["ANTILA500"]),
        ("stok tanpa inventori", "Apakah stok gudang KCL cukup?", "stok_produk", ["KCL"]),
        ("periode lain", "Berapa prediksi KCL Desember 2026?", "periode", None),
        ("aktual belum tersedia", "Berapa penjualan aktual KCL November 2026?", "periode", None),
        ("jenis dokumen", "Apa arti riwayat penjualan jarang?", "panduan", None),
        ("kategori tak tersedia", "Top 5 pupuk dengan prediksi tertinggi", "klarifikasi", None),
    ]

    for nama, q, jenis, sku in kasus:
        out = analisis(q, indeks)
        assert out["jenis"] == jenis, f"Gagal pada {nama}: {out}"
        if sku is not None:
            assert out["skus"] == sku, f"SKU salah pada {nama}: {out['skus']} != {sku}"

    def fakta_str(q: str) -> str:
        return " ".join(t for t, _ in analisis(q, indeks)["fakta"])

    assert "248,09 unit" in fakta_str("Prediksi KCL?")
    assert "328,00 unit" in fakta_str("Prediksi KCL?")
    assert "tidak terdefinisi" in fakta_str("Persen ANTILA500?")
    assert "3.870,60" in fakta_str("Berapa total penjualan?")
    assert "4.025,00" in fakta_str("Berapa total penjualan?")
    assert "67,32 unit" in fakta_str("Bandingkan UREA dan KCL")

    for q, n in [
        ("Berapa jumlah SKU?", 186),
        ("Berapa SKU dengan riwayat penjualan jarang?", 24),
        ("Berapa SKU tanpa penjualan tercatat?", 3),
        ("Berapa SKU dengan aktual Oktober nol?", 34),
        ("Berapa SKU dengan prediksi di atas 100 unit?", 8),
    ]:
        assert f" {n} SKU." in fakta_str(q)

    lanjut = analisis("Bandingkan kedua produk tadi", indeks, ["KCL", "UREA"])
    assert lanjut["skus"] == ["KCL", "UREA"]


def test_uji_stok_dan_lead_time(snapshot):
    contoh = muat_inventori(csv_contoh(snapshot), "SIMULASI uji", snapshot)

    def ambil(k: str, mod=None):
        return hitung_stok(
            snapshot["katalog"][k],
            snapshot,
            contoh.get(k) if mod is None else mod,
        )

    h = ambil("KCL")
    assert (h["buffer"], h["target"], h["base"], h["prioritas"]) == (38, 287, 187, "TINGGI")
    assert h["pesan"] == 157 and not h["risiko"]
    assert ambil("DLMT")["pesan"] == 0 and ambil("DLMT")["prioritas"] == "AMAN"
    assert ambil("UREA")["tanggal_risiko"] == "2026-11-02"
    assert "manual" in fakta_stok(ambil("ANTILA500"), snapshot)[-1][0]
    assert ambil("ANTILA500")["prioritas"] == "SEDANG"

    bare = hitung_stok(snapshot["katalog"]["KCL"], snapshot)
    assert bare["target"] == 287 and bare["pesan"] is None and bare["base"] is None

    base = contoh["KCL"]
    assert ambil("KCL", {**base, "jadwal": {}})["pesan"] == 187
    assert ambil("KCL", {**base, "jadwal": None})["pesan"] is None
    assert ambil("KCL", {**base, "jadwal": {date(2026, 12, 1): Decimal(30)}})["pesan"] == 187
    assert ambil("KCL", {**base, "lead": None})["risiko"] is None
    assert ambil("KCL", {**base, "lead": 0})["hari_dinilai"] == 0
    assert ambil("KCL", {**base, "lead": 40})["hari_dinilai"] == 30
    assert ambil("KCL", {**base, "stok": Decimal("99.5")})["pesan"] == 158
    assert ambil("UREA", {**contoh["UREA"], "jadwal": {date(2026, 11, 2): Decimal(80)}})["risiko"] is False

    header = ",".join(KOLOM_STOK) + "\n"
    for bad_row in [
        "KCL,2026-12-01,1,7,0,",
        "ABCXXX,2026-11-01,1,7,0,",
        "KCL,2026-11-01,-1,7,0,",
    ]:
        with pytest.raises(ValueError):
            muat_inventori((header + bad_row).encode(), "uji.csv", snapshot)


def test_anti_halusinasi_cek_narasi():
    bukti = {"E1": "Prediksi KCL adalah 248,09 unit, turun -79,91 unit (-24,36%)."}
    valid = cek_narasi(
        {"kalimat": [{"teks": "KCL diprediksi turun 248,09 unit.", "bukti": ["E1"]}]},
        bukti,
    )
    assert valid == ["KCL diprediksi turun 248,09 unit. [E1]"]

    # Tolak angka asing
    with pytest.raises(ValueError):
        cek_narasi(
            {"kalimat": [{"teks": "KCL diprediksi 264,94 unit.", "bukti": ["E1"]}]},
            bukti,
        )

    # Tolak ID bukti asing
    with pytest.raises(ValueError):
        cek_narasi(
            {"kalimat": [{"teks": "Prediksi KCL.", "bukti": ["E9"]}]},
            bukti,
        )

    # Tolak arah terbalik (bukti negatif tapi narasi bilang naik)
    with pytest.raises(ValueError):
        cek_narasi(
            {"kalimat": [{"teks": "KCL meningkat menjadi 248,09 unit.", "bukti": ["E1"]}]},
            bukti,
        )


def test_stateless_multiturn_disambiguation(snapshot, indeks):
    konteks_stok = ({}, "Tanpa inventori", None, "")
    # Turn 1: bandingkan KCL dengan produk ambigu
    hasil1, _ = run_stateless_rag(
        "Bandingkan KCL dengan Antracol 70 WP", indeks, [], konteks_stok
    )
    assert hasil1["jenis"] == "ambigu"
    assert "ANTRCL500" in hasil1["pesan"]

    # Turn 2: user memilih ANTRCL500 -> sistem stateless menggabungkan KCL + ANTRCL500
    history = [
        {"role": "user", "content": "Bandingkan KCL dengan Antracol 70 WP"},
        {"role": "assistant", "content": hasil1["pesan"]},
    ]
    hasil2, note = run_stateless_rag("ANTRCL500", indeks, history, konteks_stok)
    assert hasil2["jenis"] == "produk"
    assert hasil2["skus"] == ["KCL", "ANTRCL500"]
    assert note == "Melanjutkan perbandingan sebelumnya."


def _run_sync_coro(coro):
    try:
        coro.send(None)
    except StopIteration as stop:
        return stop.value
    raise AssertionError("Coroutine melakukan await tak terduga pada mode lokal.")


def test_llm_chat_service_end_to_end_local_rag(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    from app.services.rag_service import rag_store

    rag_store._bundle = None
    rag_store._engine = None
    svc = LLMChatService()

    # 1. Greeting
    res_hi = _run_sync_coro(
        svc.generate_reply(
            ChatRequest(message="Halo", user=ChatUserInfo(username="fauzi", role="owner"))
        )
    )
    assert "Asisten AI Toko Subur" in res_hi.reply

    # 2. Perbandingan 2 SKU -> hasil Markdown table + sources
    res_cmp = _run_sync_coro(
        svc.generate_reply(
            ChatRequest(message="Bandingkan Urea Curah dan KCL Curah")
        )
    )
    assert "| Bukti | SKU |" in res_cmp.reply
    assert "UREA" in res_cmp.reply and "KCL" in res_cmp.reply
    assert len(res_cmp.sources) > 0

    # 3. Dashboard omzet & kanal dengan context Express
    res_dash = _run_sync_coro(
        svc.generate_reply(
            ChatRequest(
                message="Ringkasan omzet dan penjualan per kanal",
                context={
                    "periode": {"from": "2026-10-01", "to": "2026-10-31"},
                    "kpi": {
                        "omzet": {"value": 15250000},
                        "jumlahTransaksi": {"value": 142},
                        "qtyTerjual": {"value": 510},
                    },
                    "penjualanPerKanal": [
                        {"kanal": "Offline", "omzet": 9500000, "qty": 320},
                        {"kanal": "Shopee", "omzet": 5750000, "qty": 190},
                    ],
                },
            )
        )
    )
    assert "15.250.000" in res_dash.reply
    assert "Offline" in res_dash.reply and "Shopee" in res_dash.reply

    # 4. Multi-turn via ChatRequest.history
    res_multi = _run_sync_coro(
        svc.generate_reply(
            ChatRequest(
                message="Bandingkan keduanya",
                history=[
                    ChatHistoryItem(role="user", content="Berapa prediksi UREA dan KCL?"),
                    ChatHistoryItem(
                        role="assistant",
                        content="Urea Curah (UREA) dan KCL Curah (KCL) tersedia.",
                    ),
                ],
            )
        )
    )
    assert "UREA" in res_multi.reply and "KCL" in res_multi.reply
