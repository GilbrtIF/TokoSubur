# API Sales Analytics SuburOnline.
#
# Jalankan dari dalam folder ini:
#     python -m uvicorn main:app --reload --port 8002
#
# Dokumentasi interaktif otomatis ada di http://localhost:8002/docs

import io
import os

import pandas as pd
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

import hitung
import sumber_data

MINIMAL_BULAN = 3

app = FastAPI(
    title="SuburOnline Sales Analytics API",
    description="Data untuk halaman Sales Analytics. Semua endpoint memakai filter periode bulanan ?mulai=YYYY-MM&akhir=YYYY-MM.",
    version="1.0.0",
)

# alamat frontend yang boleh memanggil API, dipisah koma
asal_frontend = os.getenv("FRONTEND_ORIGINS", "http://localhost:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[alamat.strip() for alamat in asal_frontend],
    allow_methods=["GET"],
    allow_headers=["*"],
)

# Kunci antarlayanan. Jika diisi, setiap request ke /sales/... wajib membawa header X-Service-Key
# yang sama (dikirim oleh Backend Express). Jika kosong, endpoint terbuka (untuk mencoba di laptop).
KUNCI_LAYANAN = os.getenv("SERVICE_API_KEY", "").strip()


def cek_kunci_layanan(x_service_key: str | None = Header(None, description="Wajib jika SERVICE_API_KEY diisi.")):
    if KUNCI_LAYANAN and x_service_key != KUNCI_LAYANAN:
        raise HTTPException(status_code=401, detail="X-Service-Key tidak valid atau tidak dikirim.")


router = APIRouter(prefix="/sales", dependencies=[Depends(cek_kunci_layanan)])


def baca_periode(mulai, akhir):
    # Ubah teks 'YYYY-MM' menjadi pd.Period lalu cek aturannya.
    # Akhir kosong = bulan terakhir yang sudah lengkap di semua kanal.
    d = sumber_data.ambil()
    try:
        bulan_mulai = pd.Period(mulai, freq="M") if mulai else d.BULAN_AWAL
        bulan_akhir = pd.Period(akhir, freq="M") if akhir else d.BULAN_LENGKAP
    except ValueError:
        raise HTTPException(status_code=400, detail="Format bulan harus YYYY-MM, misalnya 2026-10.")

    if bulan_mulai > bulan_akhir:
        raise HTTPException(status_code=400, detail="Bulan mulai tidak boleh setelah bulan akhir.")
    if bulan_mulai < d.BULAN_AWAL or bulan_akhir > d.BULAN_AKHIR:
        raise HTTPException(status_code=400, detail=f"Periode harus di antara {d.BULAN_AWAL} dan {d.BULAN_AKHIR}.")
    if (bulan_akhir - bulan_mulai).n + 1 < MINIMAL_BULAN:
        raise HTTPException(status_code=400, detail=f"Periode minimal {MINIMAL_BULAN} bulan.")
    return bulan_mulai, bulan_akhir


QUERY_MULAI = Query(None, description="Bulan awal, format YYYY-MM. Kosong = bulan pertama data.", examples=["2025-11"])
QUERY_AKHIR = Query(None, description="Bulan akhir, format YYYY-MM. Kosong = bulan terakhir yang sudah lengkap di semua kanal.", examples=["2026-10"])


@app.get("/")
def cek():
    return {"status": "ok", "sumber_data": sumber_data.SUMBER, "kunci_layanan_aktif": bool(KUNCI_LAYANAN), "dokumentasi": "/docs"}


@router.get("/periode")
def periode():
    return hitung.rentang_data()


@router.get("/ringkasan")
def ringkasan(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.ringkasan(*baca_periode(mulai, akhir))


@router.get("/tren-kanal")
def tren_kanal(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.tren_kanal(*baca_periode(mulai, akhir))


@router.get("/kanal")
def kanal(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.kanal(*baca_periode(mulai, akhir))


@router.get("/kategori")
def kategori(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.kategori(*baca_periode(mulai, akhir))


@router.get("/marketplace")
def marketplace(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.marketplace(*baca_periode(mulai, akhir))


@router.get("/klik-tinggi-konversi-rendah")
def klik_tinggi_konversi_rendah(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.klik_tinggi_konversi_rendah(*baca_periode(mulai, akhir))


@router.get("/peringkat-produk")
def peringkat_produk(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.peringkat_produk(*baca_periode(mulai, akhir))


@router.get("/export")
def export(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    bulan_mulai, bulan_akhir = baca_periode(mulai, akhir)

    r = hitung.ringkasan(bulan_mulai, bulan_akhir)
    lembar_ringkasan = pd.DataFrame([
        {"indikator": "Margin bersih (%)", "nilai": r["margin_bersih"]["nilai_persen"],
         "periode sebelumnya": r["margin_bersih"]["sebelumnya_persen"], "perubahan": r["margin_bersih"]["perubahan_poin"]},
        {"indikator": "Rata-rata nilai per transaksi (Rp)", "nilai": r["rata_nilai_transaksi"]["nilai_rp"],
         "periode sebelumnya": r["rata_nilai_transaksi"]["sebelumnya_rp"], "perubahan": r["rata_nilai_transaksi"]["perubahan_persen"]},
        {"indikator": "SKU yang terjual", "nilai": r["sku_terjual"]["jumlah"],
         "periode sebelumnya": None, "perubahan": None},
        {"indikator": "Porsi omzet online (%)", "nilai": r["porsi_omzet_online"]["nilai_persen"],
         "periode sebelumnya": r["porsi_omzet_online"]["sebelumnya_persen"], "perubahan": r["porsi_omzet_online"]["perubahan_poin"]},
    ])

    tren = hitung.tren_kanal(bulan_mulai, bulan_akhir)
    lembar_tren = pd.DataFrame([
        {"bulan": b["bulan"],
         **{f"omzet {k}": v["omzet"] for k, v in b["kanal"].items()},
         **{f"unit {k}": v["unit"] for k, v in b["kanal"].items()},
         "total omzet": b["total_omzet"], "total unit": b["total_unit"]}
        for b in tren["bulanan"]
    ])

    m = hitung.marketplace(bulan_mulai, bulan_akhir)
    lembar_marketplace = pd.DataFrame(m["kanal"] + [{"kanal": "Total", **m["total"]}])

    lembar = {
        "Ringkasan": lembar_ringkasan,
        "Tren Kanal": lembar_tren,
        "Kanal": pd.DataFrame(hitung.kanal(bulan_mulai, bulan_akhir)["kanal"]),
        "Kategori": pd.DataFrame(hitung.kategori(bulan_mulai, bulan_akhir)["kategori"]),
        "Marketplace": lembar_marketplace,
        "Klik Tinggi Konversi Rendah": pd.DataFrame(hitung.klik_tinggi_konversi_rendah(bulan_mulai, bulan_akhir)["produk"]),
        "Peringkat Produk": pd.DataFrame(hitung.peringkat_produk(bulan_mulai, bulan_akhir)["produk"]),
    }

    berkas = io.BytesIO()
    with pd.ExcelWriter(berkas, engine="openpyxl") as writer:
        for nama, tabel in lembar.items():
            tabel.to_excel(writer, sheet_name=nama, index=False)
            sheet = writer.sheets[nama]
            for kolom in sheet.columns:                      # lebar kolom secukupnya
                panjang = max(len(str(sel.value)) if sel.value is not None else 0 for sel in kolom)
                sheet.column_dimensions[kolom[0].column_letter].width = min(panjang + 2, 40)
    berkas.seek(0)

    nama_berkas = f"sales_analytics_{bulan_mulai}_{bulan_akhir}.xlsx"
    return StreamingResponse(
        berkas,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nama_berkas}"'},
    )


app.include_router(router)
