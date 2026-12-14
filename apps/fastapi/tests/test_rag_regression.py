"""Regresi RAG untuk snapshot tim. Seluruh koneksi data dan provider diisolasi."""

import asyncio
import json
from dataclasses import replace
from datetime import date
from decimal import Decimal
from importlib import import_module
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from app.ai_chat import router as chat
from app.ai_chat.schemas import ChatRequest
from app.ai_chat import rag_service as rag
from fastapi import FastAPI
from fastapi.testclient import TestClient

llm = import_module("app.ai_chat.llm_service")
SNAPSHOT = Path(__file__).resolve().parents[1] / "artifacts/rag_forecast_snapshot.json"


@pytest.fixture(scope="module")
def bundle():
    config = replace(rag.get_settings(), rag_snapshot_path=SNAPSHOT)
    store = rag.RAGDataStore(config)
    with pytest.MonkeyPatch.context() as patch:
        patch.delenv("DATABASE_URL", raising=False)
        loaded = store.get_bundle()
        assert loaded is not None and loaded.source_mode == "snapshot-lokal"
        return loaded


@pytest.fixture()
def service(bundle, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    conf = replace(rag.get_settings(), openrouter_api_key="", gemini_api_key="")
    store = rag.RAGDataStore(conf)
    monkeypatch.setattr(store, "get_bundle", lambda *a, **kw: bundle)
    monkeypatch.setattr(llm, "rag_store", store)
    return llm.LLMChatService(conf)


def ask(service, message, *previous, context=None):
    history = [{"role": "user", "content": q} for q in previous]
    payload = ChatRequest(message=message, history=history, context=context)
    return asyncio.run(service.generate_reply(payload))


@pytest.mark.parametrize(
    "name",
    [
        "AMISTAR TOP 325 SC",
        "Mar-trex 500 EC",
        "Paket AG Buah dan Tumbuh",
        "Paket Gandasil B dan D",
        "See Top 525 SL",
    ],
)
def test_nama_produk_didahulukan(bundle, name):
    expected = bundle.indeks.nama[rag.normal(name)]
    assert expected
    result, _ = rag.run_stateless_rag(
        f"Halo, prediksi {name}?", bundle.indeks, [], ({}, "", None, "")
    )
    if len(expected) == 1:
        assert result["jenis"] == "produk" and result["skus"] == expected
    else:
        assert result["jenis"] == "ambigu"
        assert all(k in result["pesan"] for k in expected)


def test_urutan_dan_arah_perbandingan(service):
    first = ask(service, "ANTRCL500", "Bandingkan Antracol 70 WP dan KCL").reply
    last = ask(service, "ANTRCL500", "Bandingkan KCL dan Antracol 70 WP").reply
    assert "ANTRCL500, KCL" in first and "231,82 unit lebih rendah" in first
    assert "KCL, ANTRCL500" in last and "231,82 unit lebih tinggi" in last
    fresh = ask(
        service, "Berapa prediksi UREA?", "Bandingkan KCL dan Antracol 70 WP"
    ).reply
    assert "UREA" in fresh and "KCL" not in fresh


def test_berpindah_produk_dan_topik(service):
    assert "KCL, UREA" in ask(service, "Bandingkan dengan UREA", "Prediksi KCL?").reply
    reply = ask(
        service, "Trs stokny cukup gk?", "Prediksi KCL?", "kalau UREA gimana?"
    ).reply
    assert "UREA" in reply and "KCL" not in reply and "Target stok" in reply
    both = ask(service, "keduanya", "Bandingkan KCL dan UREA", "Stoknya cukup?").reply
    assert "Target stok" in both and "KCL" in both and "UREA" in both


@pytest.mark.parametrize(
    "history",
    [
        (),
        ("Prediksi KCL?", "mulai ulang"),
        ("Prediksi KCL?", "Prediksi XYZBARU?"),
        ("Prediksi KCL?", "Kalau produk lain gimana?"),
    ],
)
def test_tidak_mewarisi_sku_lama(service, history):
    result = ask(service, "Terus stoknya cukup?", *history)
    assert "Target stok" not in result.reply and "248,09" not in result.reply


@pytest.mark.parametrize(
    "query",
    [
        "Stok KCL dan XYZ gimana?",
        "Berapa stok XYZ dan KCL sekarang?",
        "Bandingkan KCL dan XYZ kenapa?",
    ],
)
def test_produk_kedua_belum_diketahui(service, query):
    r = ask(service, query)
    assert "SKU" in r.reply and "248,09" not in r.reply and "Target stok" not in r.reply


def test_permintaan_baru_dan_asisten_tidak_mengarahkan_sku(service):
    ctx = {"stokKritis": [{"sku": "KCL", "stokSaatIni": 143, "satuanStok": "kg"}]}
    q = ask(service, "Stok XYZ sekarang berapa?", "Prediksi KCL?", context=ctx)
    assert "143" not in q.reply and "SKU" in q.reply
    result = asyncio.run(
        service.generate_reply(
            ChatRequest(
                message="Berapa stoknya sekarang?",
                history=[
                    {"role": "user", "content": "Prediksi KCL?"},
                    {"role": "assistant", "content": "UREA terjual 9999 unit."},
                ],
                context=ctx,
            )
        )
    )
    assert "143,00 kg" in result.reply and "9999" not in result.reply


def test_sumber_dashboard_sebagian_dan_sku_berbeda(service):
    row = {
        "sku": "KCL",
        "satuanBeli": "sak",
        "saranJumlahBeli": 2,
        "leadTimeHari": "belum tahu",
        "stokSaatIni": 100,
    }
    ctx = {"rekomendasiRestok": [row]}
    ans = ask(service, "Berapa saran restok KCL menurut dashboard?", context=ctx)
    assert "2,00 sak" in ans.reply and "belum lengkap" in ans.reply
    assert "0,00 unit" not in ans.reply and "100,00" not in ans.reply
    assert "rekomendasiRestok[0]" in ans.sources[0]
    other = ask(service, "Saran restok UREA menurut dashboard?", context=ctx)
    assert "belum tersedia" in other.reply and "sak" not in other.reply
    del row["satuanBeli"]
    assert (
        "belum dapat dipastikan"
        in ask(service, "Saran restok KCL menurut dashboard?", context=ctx).reply
    )


@pytest.mark.parametrize("raw", [None, -1, "?", "Infinity", "NaN", True, {}, "1e10000"])
def test_data_rusak_bukan_nol(raw):
    assert rag.optional_number(raw, True) is None
    assert rag.optional_number(0) == 0


def test_posisi_stok_dan_kiriman(bundle):
    source = bundle.snapshot

    def calc(**data):
        fields = dict(stok=100, sumber="simulasi.csv", baris=[1], lead=5)
        return rag.hitung_stok(source["katalog"]["KCL"], source, {**fields, **data})

    assert calc(jadwal=None)["pesan"] is None
    assert calc(jadwal={})["pesan"] == 187
    assert calc(jadwal={}, jenis="operasional")["pesan"] is None
    assert calc(jadwal={}, tanggal_stok="2026-10-01")["pesan"] is None
    assert calc(jadwal={date(2026, 12, 1): 99})["pesan"] == 187
    assert calc(jadwal={date(2026, 11, 2): 30})["pesan"] == 157
    assert calc(jadwal={}, lead="belum diketahui")["risiko"] is None
    assert any(
        "SIMULASI" in text for text, _ in rag.fakta_stok(calc(jadwal={}), source)
    )


def test_peringkat_unit_tidak_memakai_urutan_omzet(service, monkeypatch):
    ctx = {
        "periode": {"from": "2026-10-01", "to": "2026-10-31"},
        "produkTerlaris": [{"sku": "KCL", "nama": "KCL", "revenue": 900000, "qty": 4}],
    }
    assert "belum tersedia" in ask(service, "Barang paling laris?", context=ctx).reply

    def by_units(start, end, n):
        assert start == date(2026, 10, 1) and end == date(2026, 10, 31)
        return [{"sku": "UREA", "qty": 50}]

    monkeypatch.setattr(llm.rag_store, "ranking_units", by_units)
    by_qty = ask(service, "Barang paling laris?", context=ctx)
    assert "UREA" in by_qty.reply and "KCL" not in by_qty.reply
    assert (
        "KCL" in ask(service, "Barang terlaris berdasarkan omzet?", context=ctx).reply
    )


def test_cache_wajib_membaca_ulang_dan_menolak_berkas_rusak(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    path = tmp_path / "sample.json"
    path.write_bytes(SNAPSHOT.read_bytes())
    store = rag.RAGDataStore(replace(rag.get_settings(), rag_snapshot_path=path))
    before = store.get_bundle()
    data = json.loads(path.read_bytes())
    next(row for row in data["forecasts"] if row["sku"] == "KCL")["predicted_units"] = (
        12.34
    )
    path.write_text(json.dumps(data), encoding="utf-8")
    after = store.get_bundle(force_refresh=True)
    assert before.snapshot["sha"] != after.snapshot["sha"]
    assert after.indeks.s["katalog"]["KCL"]["prediksi"] == Decimal("12.34")
    path.write_text("{", encoding="utf-8")
    assert store.get_bundle(force_refresh=True) is None
    assert store.get_bundle() is None


@pytest.mark.parametrize(
    "reply",
    [
        "KCL diprediksi turun 248,09 unit.",
        "Prediksi UREA November 2026 adalah 248,09 unit.",
        "KCL turun karena promosi.",
        "Prediksi KCL Oktober 2026 adalah 248,09 unit.",
        "KCL diprediksi naik 79,91 unit.",
        "Prediksi KCL November 2026 adalah 900,00 unit.",
        "KCL diprediksi turun 24,36 unit.",
        "Segera beli 248,09 unit KCL.",
    ],
)
def test_narasi_ditolak(service, monkeypatch, reply):
    service.settings = replace(service.settings, openrouter_api_key="test-only")
    mock = AsyncMock(
        return_value=json.dumps({"kalimat": [{"teks": reply, "bukti": ["E1"]}]})
    )
    monkeypatch.setattr(service, "_call_openrouter", mock)
    r = ask(service, "Prediksi KCL?")
    mock.assert_awaited_once()
    assert (
        r.model == "rag-local-verified" and reply not in r.reply and "-79,91" in r.reply
    )


@pytest.fixture
def openrouter(service, monkeypatch):
    service.settings = replace(
        service.settings, openrouter_api_key="test-only", openrouter_model=llm.NEMOTRON_MODEL
    )

    def respond(handler):
        monkeypatch.setattr(
            httpx.AsyncClient, "_transport_for_url",
            lambda client, url: httpx.MockTransport(handler),
        )

    return respond


@pytest.mark.parametrize("first_status", [429, 500, 502, 503, 504])
def test_nemotron_retries_transient_http(service, openrouter, first_status):
    requests = []

    def handler(request):
        requests.append(request)
        if len(requests) == 1:
            return httpx.Response(first_status, headers={"Retry-After": "0"})
        return httpx.Response(
            200, json={"choices": [{"message": {"content": '{"pilihan":["E1.2"]}'}}]}
        )

    openrouter(handler)
    result = ask(service, "Prediksi KCL?")
    assert len(requests) == 2
    assert requests[0].content == requests[1].content
    payload = json.loads(requests[0].content)
    assert payload["model"] == llm.NEMOTRON_MODEL
    assert payload["max_tokens"] == 96
    assert payload["reasoning"] == {"enabled": False}
    assert result.model == f"rag+{llm.NEMOTRON_MODEL}"
    assert "Prediksi KCL November 2026 adalah 248,09 unit." in result.reply


@pytest.mark.parametrize(
    ("response", "attempts"),
    [
        (lambda: httpx.Response(429, headers={"Retry-After": "30"}), 1),
        (lambda: httpx.Response(503), 2),
        (lambda: httpx.Response(401), 1),
        (lambda: httpx.Response(200, content=b"{"), 1),
        (lambda: httpx.Response(200, json={"choices": []}), 1),
        (lambda: httpx.Response(200, json={"choices": [{"message": {"content": "{"}}]}), 1),
        (lambda: httpx.Response(200, json={"choices": [{"message": {"content": '{"pilihan":["E2.1"]}'}}]}), 1),
    ],
)
def test_nemotron_invalid_or_failed_response_falls_back(service, openrouter, response, attempts):
    calls = []

    def handler(request):
        calls.append(request)
        return response()

    openrouter(handler)
    result = ask(service, "Prediksi KCL?")
    assert len(calls) == attempts
    assert result.model == "rag-local-verified"
    assert "248,09" in result.reply


def test_nemotron_does_not_retry_read_timeout(service, openrouter):
    calls = []

    def handler(request):
        calls.append(request)
        raise httpx.ReadTimeout("fixture", request=request)

    openrouter(handler)
    result = ask(service, "Prediksi KCL?")
    assert len(calls) == 1
    assert result.model == "rag-local-verified"


def test_nemotron_retry_bounds(service, openrouter, monkeypatch):
    calls = []
    cancelled = []

    async def handler(request):
        calls.append(request)
        if len(calls) == 1:
            raise httpx.ConnectTimeout("fixture", request=request)
        try:
            await asyncio.Future()
        finally:
            cancelled.append(True)

    openrouter(handler)
    monkeypatch.setattr(llm, "RAG_RESPONSE_BUDGET", 1.0)
    result = ask(service, "Prediksi KCL?")
    assert len(calls) == 1
    assert result.model == "rag-local-verified"

    calls.clear()
    monkeypatch.setattr(llm, "RAG_RESPONSE_BUDGET", 3.0)
    result = ask(service, "Prediksi KCL?")
    assert len(calls) == 2
    assert cancelled == [True]
    assert result.model == "rag-local-verified"


def test_id_bukti_tidak_boleh_ditukar(bundle):
    s = bundle.snapshot
    facts = {
        k: rag.satu_bukti(s["katalog"][sku], s)
        for k, sku in [("E1", "KCL"), ("E2", "UREA")]
    }
    line = "KCL diprediksi turun 79,91 unit."
    for ref in ["E2", "E3"]:
        with pytest.raises(ValueError):
            rag.cek_narasi({"kalimat": [{"teks": line, "bukti": [ref]}]}, facts)
    assert rag.cek_narasi({"kalimat": [{"teks": line, "bukti": ["E1"]}]}, facts) == [
        line + " [E1]"
    ]


def test_http_dan_data_kosong(service, monkeypatch):
    monkeypatch.setattr(chat, "llm_service", service)
    app = FastAPI()
    app.include_router(chat.router)
    with TestClient(app) as client:

        def send(message):
            return client.post("/api/ai/chat", json={"message": message})

        assert send("").status_code == 422
        assert "248,09" in send("Prediksi KCL?").json()["reply"]
        monkeypatch.setattr(llm.rag_store, "get_bundle", lambda: None)
        res = send("Prediksi KCL?")
        assert res.status_code == 200 and "belum tersedia" in res.json()["reply"]
        assert "248,09" not in res.json()["reply"]


# Uji tambahan versi 2 memakai nilai buatan yang berbeda dari target bulanan.
@pytest.fixture
def persediaan():
    return {
        "stokKritis": [
            {"sku": sku, "stokSaatIni": stok, "satuanStok": "kg"}
            for sku, stok in [
                ("KCL", 15),
                ("UREA", 75),
                ("ANTRCL", 8),
                ("ANTRCL500", 37),
            ]
        ]
    }


def percakapan(service, *pesan, context=None):
    history = []
    replies = []
    for text in pesan:
        request = ChatRequest(message=text, history=history, context=context)
        response = asyncio.run(service.generate_reply(request))
        replies.append(response.reply)
        history.extend(
            [
                {"role": "user", "content": text},
                {"role": "assistant", "content": response.reply},
            ]
        )
    return replies


@pytest.mark.parametrize(
    "lanjutan",
    [
        "Kalau gitu, stoknya masih aman nggak?",
        "Kira-kira cukup sampai akhir bulan nggak stoknya?",
        "Jadi, persediaannya masih mencukupi nggak ya?",
        "Kalo begitu, masih cukup nggak sih buat akhir bulan?",
        "Trus, barang yang tadi stoknya aman sampai akhir bulan?",
    ],
)
def test_lanjutan_rencana_tidak_mengambil_saldo_sekarang(service, persediaan, lanjutan):
    answers = percakapan(
        service,
        "Berapa prediksi KCL?",
        "Terus stoknya cukup nggak?",
        lanjutan,
        context=persediaan,
    )
    for answer in answers[1:]:
        assert "KCL" in answer and "Target stok 287" in answer
        assert "belum bisa ditentukan" in answer and "15,00 kg" not in answer


def test_pindah_saldo_ke_penjualan_dan_rencana(service, persediaan):
    a, b, c, d, e = percakapan(
        service,
        "Stok KCL sekarang berapa?",
        "Kalau UREA?",
        "Terus berapa yang perlu aku kulak?",
        "Kalau prediksinya?",
        "Kalo KCL gimana?",
        context=persediaan,
    )
    assert "15,00 kg" in a
    assert "75,00 kg" in b and "UREA" in b and "209" not in b and "KCL" not in b
    assert "Target stok 209" in c and "belum bisa ditentukan" in c
    assert "180,77" in d and "Target stok" not in d
    assert "248,09" in e and "UREA" not in e


@pytest.mark.parametrize(
    "pilihan",
    ["ANTRCL500", "yang ANTRCL500 aja ya", "pilih yang kedua", "Nomor 2 ya dong"],
)
def test_klarifikasi_menjaga_jenis_dan_urutan(service, persediaan, pilihan):
    a, b, c = percakapan(
        service,
        "Cek stok Antracol 70 WP saat ini.",
        pilihan,
        "Kalau stok yang pertama?",
        context=persediaan,
    )
    assert "ANTRCL500" in a and "Pilih" in a
    assert "37,00 kg" in b and "Target stok" not in b and "November" not in b
    assert "8,00 kg" in c and "37,00" not in c


def test_tidak_mewarisi_angka_saldo_di_riwayat(service, persediaan):
    first = ask(service, "Berapa stok KCL sekarang?", context=persediaan)
    assert "15,00 kg" in first.reply
    payload = ChatRequest(
        message="Kalau UREA?",
        history=[
            {"role": "user", "content": "Berapa stok KCL sekarang?"},
            {"role": "assistant", "content": first.reply},
        ],
    )
    r = asyncio.run(service.generate_reply(payload))
    assert "UREA" in r.reply and "belum tersedia" in r.reply and "15,00" not in r.reply


def test_koreksi_dan_reset(service, persediaan):
    replies = percakapan(
        service,
        "Stok KCL sekarang?",
        "Bukan KCL, maksud saya UREA",
        "Mulai ulang",
        "Stoknya berapa?",
        context=persediaan,
    )
    assert "75,00 kg" in replies[1] and "KCL" not in replies[1]
    assert "SKU" in replies[-1] and "75,00" not in replies[-1]


def test_ambigu_dibatalkan_oleh_maksud_baru(service, persediaan):
    a, b = percakapan(
        service, "Stok Antracol 70 WP sekarang?", "Prediksi UREA?", context=persediaan
    )
    assert "Pilih" in a and "180,77" in b
    assert "ANTRCL" not in b and "kg" not in b


def test_perbandingan_lalu_pilih_urutan(service, persediaan):
    a, b, c, d = percakapan(
        service,
        "Bandingkan KCL dengan Antracol 70 WP",
        "Yang ANTRCL500 aja ya",
        "Stok produk kedua sekarang berapa?",
        "Kalau yang pertama?",
        context=persediaan,
    )
    assert "Pilih" in a and "Perbandingan KCL, ANTRCL500" in b
    assert "37,00 kg" in c and "15,00" not in c
    assert "15,00 kg" in d and "37,00" not in d


@pytest.mark.parametrize(
    "horizon",
    [
        "tiga bulan ke depan",
        "3-4 bulan",
        "empat bln",
        "satu tahun",
        "2 bulan",
        "enam bulan berikutnya",
        "kuartal depan",
        "beberapa bulan",
    ],
)
def test_tidak_menyalin_satu_angka_ke_beberapa_bulan(service, horizon):
    ans = ask(service, f"Berapa prediksi KCL untuk {horizon}?")
    assert "satu bulan" in ans.reply and "November 2026" in ans.reply
    assert "248,09" not in ans.reply and "Target stok" not in ans.reply


def test_horizon_pada_pertanyaan_lanjutan(service):
    ans = ask(service, "Kalau buat tiga bulan lagi?", "Prediksi KCL?")
    assert "hanya mencakup satu bulan" in ans.reply and "248,09" not in ans.reply


def test_angka_peringkat_tidak_dianggap_durasi(service):
    ans = ask(service, "3 produk dengan prediksi tertinggi November 2026")
    assert all(k in ans.reply for k in ["DLMT", "KCL", "UREA"])
    assert "hanya mencakup" not in ans.reply


@pytest.mark.parametrize(
    "q,doc,keyword",
    [
        ("Bulan mana yang ada di laporan ini?", "D1", "November 2026"),
        ("Jelaskan cara memahami hasil forecast", "D2", "perkiraan"),
        ("Forecast sama aktual itu bedanya apa?", "D2", "tercatat"),
        ("Kenapa ada tanda strip di kolom perubahan?", "D3", "nol"),
        ("Kalau riwayatnya jarang maksudnya gimana?", "D4", "hari aktif"),
        ("Apakah jumlah prediksi sama dengan stok di gudang?", "D5", "stok"),
        ("Prediksi bisa dipakai menghitung omzet nggak?", "D5", "harga"),
    ],
)
def test_arti_metrik_tetap_memakai_panduan(service, q, doc, keyword):
    res = ask(
        service,
        q,
        "Prediksi KCL?",
        context={
            "periode": {"from": "2026-10-01", "to": "2026-10-31"},
            "kpi": {"omzet": {"value": 9876543}},
        },
    )
    assert any(doc in src for src in res.sources)
    assert keyword.lower() in res.reply.lower() and "9.876.543" not in res.reply
    assert "248,09" not in res.reply


def test_klarifikasi_metrik_dan_periode(service):
    a, b, c = percakapan(
        service,
        "Barang apa yang paling laris?",
        "Yang aktual Oktober 2026.",
        "Kalau prediksi November?",
    )
    assert "aktual" in a and "omzet" in a
    assert "Urutan aktual" in b and "KCL" in b
    assert "Urutan prediksi" in c and "DLMT" in c


def test_salah_asumsi_penurunan_dikoreksi(service):
    a = ask(service, "Kenapa turun?", "Berapa prediksi UREA?")
    assert "lebih tinggi" in a.reply and "belum bisa dipastikan" in a.reply


def test_angka_pertanyaan_tidak_menentukan_pesanan(service, persediaan):
    a = ask(
        service, "Jadi aku harus beli 248 unit?", "Prediksi KCL?", context=persediaan
    )
    assert "bergantung" in a.reply and "belum bisa ditentukan" in a.reply
    assert "Pesan tambahan 248" not in a.reply
