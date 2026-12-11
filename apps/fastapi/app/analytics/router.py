"""Router endpoint Sales Analytics (/sales/*)."""

from __future__ import annotations

import os
import secrets

import pandas as pd
from fastapi import APIRouter, Depends, Header, HTTPException, Query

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


@router.get("/peringkat-produk", summary="Peringkat produk menurut omzet, bisa dicari dengan nama atau SKU")
def peringkat_produk(
    mulai: str | None = QUERY_MULAI,
    akhir: str | None = QUERY_AKHIR,
    cari: str | None = Query(
        None,
        max_length=100,
        description="Kata kunci nama produk atau SKU. Kosong = semua produk.",
        examples=["gandasil"],
    ),
):
    return hitung.peringkat_produk(*baca_periode(mulai, akhir), cari=cari)