"""Router endpoint Sales Analytics (/sales/*)."""

from __future__ import annotations

import io
import os
import secrets

import pandas as pd
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse

from app.analytics import hitung, sumber_data
from app.analytics.sumber_data import SalesDataUnavailableError

MINIMAL_BULAN = 3


def cek_kunci_analytics(
    x_service_key: str | None = Header(
        default=None,
        description="Opsional/Wajib jika ANALYTICS_REQUIRE_KEY=true",
    ),
    x_internal_api_key: str | None = Header(
        default=None,
        include_in_schema=False,
    ),
) -> None:
    require_key = os.getenv("ANALYTICS_REQUIRE_KEY", "false").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }
    expected = os.getenv("SERVICE_API_KEY", "").strip()
    provided = (x_service_key or x_internal_api_key or "").strip()

    if require_key and expected:
        if not provided or not secrets.compare_digest(provided, expected):
            raise HTTPException(
                status_code=401,
                detail="X-Service-Key tidak valid atau tidak dikirim.",
            )
    elif provided and expected and not secrets.compare_digest(provided, expected):
        raise HTTPException(
            status_code=401,
            detail="X-Service-Key tidak valid.",
        )


router = APIRouter(
    prefix="/sales",
    tags=["Sales Analytics"],
    dependencies=[Depends(cek_kunci_analytics)],
)

QUERY_MULAI = Query(
    None,
    description="Bulan awal, format YYYY-MM. Kosong = bulan pertama data.",
    examples=["2025-11"],
)
QUERY_AKHIR = Query(
    None,
    description="Bulan akhir, format YYYY-MM. Kosong = bulan terakhir lengkap di semua kanal.",
    examples=["2026-10"],
)


def _ambil_data_aman():
    try:
        return sumber_data.ambil()
    except SalesDataUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Gagal memuat data Sales Analytics: {exc}",
        ) from exc


def baca_periode(mulai: str | None, akhir: str | None):
    d = _ambil_data_aman()
    try:
        bulan_mulai = pd.Period(mulai, freq="M") if mulai else d.BULAN_AWAL
        bulan_akhir = pd.Period(akhir, freq="M") if akhir else d.BULAN_LENGKAP
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail="Format bulan harus YYYY-MM, misalnya 2026-10.",
        ) from exc

    if bulan_mulai > bulan_akhir:
        raise HTTPException(
            status_code=400,
            detail="Bulan mulai tidak boleh setelah bulan akhir.",
        )
    if bulan_mulai < d.BULAN_AWAL or bulan_akhir > d.BULAN_AKHIR:
        raise HTTPException(
            status_code=400,
            detail=f"Periode harus di antara {d.BULAN_AWAL} dan {d.BULAN_AKHIR}.",
        )
    if (bulan_akhir - bulan_mulai).n + 1 < MINIMAL_BULAN:
        raise HTTPException(
            status_code=400,
            detail=f"Periode minimal {MINIMAL_BULAN} bulan.",
        )
    return bulan_mulai, bulan_akhir


@router.get("/periode", summary="Rentang bulan data penjualan yang tersedia")
def periode():
    _ambil_data_aman()
    return hitung.rentang_data()


@router.get("/ringkasan", summary="4 kartu KPI utama halaman Sales Analytics")
def ringkasan(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.ringkasan(*baca_periode(mulai, akhir))


@router.get("/tren-kanal", summary="Tren penjualan bulanan per kanal")
def tren_kanal(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.tren_kanal(*baca_periode(mulai, akhir))


@router.get("/kanal", summary="Proporsi penjualan & laba per kanal")
def kanal(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.kanal(*baca_periode(mulai, akhir))


@router.get("/kategori", summary="Performa penjualan & margin per kategori produk")
def kategori(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.kategori(*baca_periode(mulai, akhir))


@router.get("/marketplace", summary="Metrik impresi, klik, CTR, dan konversi marketplace")
def marketplace(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.marketplace(*baca_periode(mulai, akhir))


@router.get(
    "/klik-tinggi-konversi-rendah",
    summary="Daftar produk dengan klik tinggi namun konversi rendah",
)
def klik_tinggi_konversi_rendah(
    mulai: str | None = QUERY_MULAI,
    akhir: str | None = QUERY_AKHIR,
):
    return hitung.klik_tinggi_konversi_rendah(*baca_periode(mulai, akhir))


@router.get("/peringkat-produk", summary="Peringkat produk terlaris & paling menguntungkan")
def peringkat_produk(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    return hitung.peringkat_produk(*baca_periode(mulai, akhir))


@router.get("/export", summary="Unduh laporan lengkap Sales Analytics (.xlsx)")
def export(mulai: str | None = QUERY_MULAI, akhir: str | None = QUERY_AKHIR):
    bulan_mulai, bulan_akhir = baca_periode(mulai, akhir)

    r = hitung.ringkasan(bulan_mulai, bulan_akhir)
    lembar_ringkasan = pd.DataFrame(
        [
            {
                "indikator": "Margin bersih (%)",
                "nilai": r["margin_bersih"]["nilai_persen"],
                "periode sebelumnya": r["margin_bersih"]["sebelumnya_persen"],
                "perubahan": r["margin_bersih"]["perubahan_poin"],
            },
            {
                "indikator": "Rata-rata nilai per transaksi (Rp)",
                "nilai": r["rata_nilai_transaksi"]["nilai_rp"],
                "periode sebelumnya": r["rata_nilai_transaksi"]["sebelumnya_rp"],
                "perubahan": r["rata_nilai_transaksi"]["perubahan_persen"],
            },
            {
                "indikator": "SKU yang terjual",
                "nilai": r["sku_terjual"]["jumlah"],
                "periode sebelumnya": None,
                "perubahan": None,
            },
            {
                "indikator": "Porsi omzet online (%)",
                "nilai": r["porsi_omzet_online"]["nilai_persen"],
                "periode sebelumnya": r["porsi_omzet_online"]["sebelumnya_persen"],
                "perubahan": r["porsi_omzet_online"]["perubahan_poin"],
            },
        ]
    )

    tren = hitung.tren_kanal(bulan_mulai, bulan_akhir)
    lembar_tren = pd.DataFrame(
        [
            {
                "bulan": b["bulan"],
                **{f"omzet {k}": v["omzet"] for k, v in b["kanal"].items()},
                **{f"unit {k}": v["unit"] for k, v in b["kanal"].items()},
                "total omzet": b["total_omzet"],
                "total unit": b["total_unit"],
            }
            for b in tren["bulanan"]
        ]
    )

    m = hitung.marketplace(bulan_mulai, bulan_akhir)
    lembar_marketplace = pd.DataFrame(m["kanal"] + [{"kanal": "Total", **m["total"]}])

    lembar = {
        "Ringkasan": lembar_ringkasan,
        "Tren Kanal": lembar_tren,
        "Kanal": pd.DataFrame(hitung.kanal(bulan_mulai, bulan_akhir)["kanal"]),
        "Kategori": pd.DataFrame(hitung.kategori(bulan_mulai, bulan_akhir)["kategori"]),
        "Marketplace": lembar_marketplace,
        "Klik Tinggi Konversi Rendah": pd.DataFrame(
            hitung.klik_tinggi_konversi_rendah(bulan_mulai, bulan_akhir)["produk"]
        ),
        "Peringkat Produk": pd.DataFrame(
            hitung.peringkat_produk(bulan_mulai, bulan_akhir)["produk"]
        ),
    }

    berkas = io.BytesIO()
    with pd.ExcelWriter(berkas, engine="openpyxl") as writer:
        for nama, tabel in lembar.items():
            tabel.to_excel(writer, sheet_name=nama, index=False)
            sheet = writer.sheets[nama]
            for kolom in sheet.columns:
                panjang = max(
                    len(str(sel.value)) if sel.value is not None else 0 for sel in kolom
                )
                sheet.column_dimensions[kolom[0].column_letter].width = min(panjang + 2, 40)
    berkas.seek(0)

    nama_berkas = f"sales_analytics_{bulan_mulai}_{bulan_akhir}.xlsx"
    return StreamingResponse(
        berkas,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nama_berkas}"'},
    )
