# Fungsi perhitungan untuk setiap section halaman Sales Analytics.
# Semua fungsi menerima periode (mulai, akhir) berupa pd.Period bulanan.
# Data diambil lewat sumber_data.ambil() supaya selalu memakai data terbaru.

import pandas as pd

from app.analytics import pencarian, sumber_data
from app.analytics.sumber_data import KANAL, KANAL_ONLINE

BULAN_SINGKAT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]

CATATAN_LABA_KANAL = (
    "Margin offline belum dikurangi biaya operasional toko; "
    "margin online sudah dikurangi komisi platform dan ongkir."
)
CATATAN_LABA_KATEGORI = (
    "Margin = laba bersih dibagi omzet. Laba sudah dikurangi modal barang, "
    "dan untuk penjualan online juga sudah dikurangi biaya platform."
)


# ---------- bantuan umum ----------
def label_bulan(bulan):
    # Contoh: Period 2025-02 -> "Feb 25", dipakai untuk penanda di grafik tren.
    return f"{BULAN_SINGKAT[bulan.month - 1]} {str(bulan.year)[2:]}"


def potong(df, mulai, akhir):
    # Ambil baris dengan bulan di antara mulai dan akhir (inklusif).
    return df[(df["bulan"] >= mulai) & (df["bulan"] <= akhir)]


def periode_sebelumnya(d, mulai, akhir):
    # Periode dengan panjang sama tepat sebelum periode terpilih; None jika keluar dari data.
    panjang = (akhir - mulai).n + 1
    mulai_lalu = mulai - panjang
    akhir_lalu = mulai - 1
    if mulai_lalu < d.BULAN_AWAL:
        return None
    return mulai_lalu, akhir_lalu


def bagi(a, b):
    if b == 0 or pd.isna(b):
        return None
    return a / b


def persen(a, b):
    hasil = bagi(a, b)
    return None if hasil is None else round(hasil * 100, 2)


def ubah_persen(sekarang, lalu):
    # Perubahan relatif dalam persen, misalnya omzet naik 17,2%.
    if sekarang is None or lalu is None or lalu == 0:
        return None
    return round((sekarang - lalu) / lalu * 100, 2)


def ubah_poin(sekarang, lalu):
    # Selisih dua angka persen, misalnya margin naik 1,4 poin.
    if sekarang is None or lalu is None:
        return None
    return round(sekarang - lalu, 2)


def kanal_belum_diupdate(d, mulai, akhir):
    # Bulan di periode terpilih yang belum di-import di semua kanal, beserta kanal yang tertinggal.
    hasil = []
    for bulan in pd.period_range(mulai, akhir, freq="M"):
        tertinggal = [k for k in KANAL if d.BULAN_TERAKHIR_KANAL[k] < bulan]
        if tertinggal:
            hasil.append({"bulan": str(bulan), "kanal": tertinggal})
    return hasil


def info_periode(d, mulai, akhir):
    lalu = periode_sebelumnya(d, mulai, akhir)
    belum = kanal_belum_diupdate(d, mulai, akhir)
    peringatan = None
    if belum:
        daftar = "; ".join(f"{b['bulan']}: {', '.join(b['kanal'])}" for b in belum)
        peringatan = f"Data beberapa kanal belum diupdate ({daftar}). Angka bulan tersebut belum lengkap."
    return {
        "mulai": str(mulai),
        "akhir": str(akhir),
        "jumlah_bulan": (akhir - mulai).n + 1,
        "pembanding_mulai": str(lalu[0]) if lalu else None,
        "pembanding_akhir": str(lalu[1]) if lalu else None,
        "lengkap": not belum,
        "kanal_belum_diupdate": belum,
        "peringatan": peringatan,
    }


# ---------- angka dasar satu periode ----------
def angka_dasar(d, mulai, akhir):
    penjualan = potong(d.items, mulai, akhir)
    data_laba = potong(d.laba, mulai, akhir)
    omzet = penjualan["revenue"].sum()
    omzet_online = penjualan.loc[penjualan["kanal"].isin(KANAL_ONLINE), "revenue"].sum()
    transaksi = penjualan["transaction_id"].nunique()
    return {
        "omzet": omzet,
        "unit": penjualan["qty"].sum(),
        "transaksi": transaksi,
        "margin_bersih_persen": persen(data_laba["laba_bersih"].sum(), data_laba["revenue"].sum()),
        "rata_nilai_transaksi": bagi(omzet, transaksi),
        "porsi_online_persen": persen(omzet_online, omzet),
        "sku_terjual": penjualan["sku"].nunique(),
    }


# ---------- section ----------
def ringkasan(mulai, akhir):
    d = sumber_data.ambil()
    ini = angka_dasar(d, mulai, akhir)
    lalu_periode = periode_sebelumnya(d, mulai, akhir)
    lalu = angka_dasar(d, *lalu_periode) if lalu_periode else None

    def ambil(kunci):
        return lalu[kunci] if lalu else None

    rata_ini = ini["rata_nilai_transaksi"]
    rata_lalu = ambil("rata_nilai_transaksi")
    return {
        "periode": info_periode(d, mulai, akhir),
        "margin_bersih": {
            "nilai_persen": ini["margin_bersih_persen"],
            "sebelumnya_persen": ambil("margin_bersih_persen"),
            "perubahan_poin": ubah_poin(ini["margin_bersih_persen"], ambil("margin_bersih_persen")),
        },
        "rata_nilai_transaksi": {
            "nilai_rp": None if rata_ini is None else round(rata_ini),
            "sebelumnya_rp": None if rata_lalu is None else round(rata_lalu),
            "perubahan_persen": ubah_persen(rata_ini, rata_lalu),
        },
        "sku_terjual": {
            "jumlah": int(ini["sku_terjual"]),
            "total_sku_dijual": int(d.products["is_sellable"].sum()),
        },
        "porsi_omzet_online": {
            "nilai_persen": ini["porsi_online_persen"],
            "sebelumnya_persen": ambil("porsi_online_persen"),
            "perubahan_poin": ubah_poin(ini["porsi_online_persen"], ambil("porsi_online_persen")),
        },
    }


def tren_kanal(mulai, akhir):
    d = sumber_data.ambil()
    penjualan = potong(d.items, mulai, akhir)
    omzet = penjualan.pivot_table(index="bulan", columns="kanal", values="revenue", aggfunc="sum", fill_value=0)
    unit = penjualan.pivot_table(index="bulan", columns="kanal", values="qty", aggfunc="sum", fill_value=0)
    bulan_semua = pd.period_range(mulai, akhir, freq="M")
    omzet = omzet.reindex(index=bulan_semua, columns=KANAL, fill_value=0)
    unit = unit.reindex(index=bulan_semua, columns=KANAL, fill_value=0)

    baris = []
    for bulan in bulan_semua:
        per_kanal = {}
        for kanal in KANAL:
            belum_buka = bulan < d.BULAN_MULAI_KANAL[kanal]
            belum_import = bulan > d.BULAN_TERAKHIR_KANAL[kanal]
            if belum_buka or belum_import:                  # kosong, bukan 0, supaya garis tidak jatuh ke 0
                per_kanal[kanal] = {"omzet": None, "unit": None}
            else:
                per_kanal[kanal] = {"omzet": round(omzet.at[bulan, kanal]), "unit": int(unit.at[bulan, kanal])}
        baris.append({
            "bulan": str(bulan),
            "total_omzet": round(omzet.loc[bulan].sum()),
            "total_unit": int(unit.loc[bulan].sum()),
            "kanal": per_kanal,
        })

    ini = angka_dasar(d, mulai, akhir)
    lalu_periode = periode_sebelumnya(d, mulai, akhir)
    lalu = angka_dasar(d, *lalu_periode) if lalu_periode else None
    kanal_dibuka = [
        {"kanal": kanal, "bulan_mulai": str(d.BULAN_MULAI_KANAL[kanal])}
        for kanal in KANAL_ONLINE
        if mulai < d.BULAN_MULAI_KANAL[kanal] <= akhir     # hanya jika titik mulainya ada di dalam grafik
    ]
    # Kanal yang mulai di bulan yang sama digabung jadi satu penanda garis putus-putus.
    penanda = []
    for bulan_mulai in sorted({k["bulan_mulai"] for k in kanal_dibuka}):
        nama_kanal = [k["kanal"] for k in kanal_dibuka if k["bulan_mulai"] == bulan_mulai]
        penanda.append({
            "bulan": bulan_mulai,
            "kanal": nama_kanal,
            "label": f"{' & '.join(nama_kanal)} (mulai {label_bulan(pd.Period(bulan_mulai, freq='M'))})",
        })
    return {
        "periode": info_periode(d, mulai, akhir),
        "total_omzet": round(ini["omzet"]),
        "total_unit": int(ini["unit"]),
        "perubahan_omzet_persen": ubah_persen(ini["omzet"], lalu["omzet"]) if lalu else None,
        "perubahan_unit_persen": ubah_persen(ini["unit"], lalu["unit"]) if lalu else None,
        "kanal_dibuka": kanal_dibuka,
        "penanda": penanda,
        "bulanan": baris,
    }


def kanal(mulai, akhir):
    d = sumber_data.ambil()
    penjualan = potong(d.items, mulai, akhir)
    data_laba = potong(d.laba, mulai, akhir)
    total_omzet = penjualan["revenue"].sum()
    total_unit = penjualan["qty"].sum()
    hasil = []
    for nama_kanal in KANAL:
        bagian = penjualan[penjualan["kanal"] == nama_kanal]
        bagian_laba = data_laba[data_laba["kanal"] == nama_kanal]
        omzet = bagian["revenue"].sum()
        laba_bersih = bagian_laba["laba_bersih"].sum()
        hasil.append({
            "kanal": nama_kanal,
            "omzet": round(omzet),
            "unit": int(bagian["qty"].sum()),
            "porsi_omzet_persen": persen(omzet, total_omzet),
            "porsi_unit_persen": persen(bagian["qty"].sum(), total_unit),
            "laba_bersih": round(laba_bersih),
            "margin_bersih_persen": persen(laba_bersih, bagian_laba["revenue"].sum()),
        })
    return {"periode": info_periode(d, mulai, akhir), "kanal": hasil, "catatan_laba": CATATAN_LABA_KANAL}


def kategori(mulai, akhir):
    d = sumber_data.ambil()
    penjualan = potong(d.items, mulai, akhir)
    data_laba = potong(d.laba, mulai, akhir)
    total_omzet = penjualan["revenue"].sum()
    omzet = penjualan.groupby("kategori")["revenue"].sum()
    unit = penjualan.groupby("kategori")["qty"].sum()
    laba_kat = data_laba.groupby("kategori")[["revenue", "laba_bersih"]].sum()

    hasil = []
    for nama_kategori in sorted(d.products["kategori"].unique()):
        omzet_kat = omzet.get(nama_kategori, 0)
        laba_bersih = laba_kat["laba_bersih"].get(nama_kategori, 0)
        hasil.append({
            "kategori": nama_kategori,
            "omzet": round(omzet_kat),
            "unit": int(unit.get(nama_kategori, 0)),
            "porsi_omzet_persen": persen(omzet_kat, total_omzet),
            "laba_bersih": round(laba_bersih),
            "margin_bersih_persen": persen(laba_bersih, laba_kat["revenue"].get(nama_kategori, 0)),
        })
    hasil = sorted(hasil, key=lambda baris: baris["omzet"], reverse=True)
    return {"periode": info_periode(d, mulai, akhir), "kategori": hasil, "catatan_laba": CATATAN_LABA_KATEGORI}


def periode_metrik(d, mulai, akhir):
    # Bagian periode terpilih yang punya data marketplace (data mulai Feb 2025).
    bagian = potong(d.metrik, mulai, akhir)
    if bagian.empty:
        return bagian, None
    return bagian, {"mulai": str(bagian["bulan"].min()), "akhir": str(bagian["bulan"].max())}


def marketplace(mulai, akhir):
    d = sumber_data.ambil()
    bagian, terpakai = periode_metrik(d, mulai, akhir)
    hasil = {
        "periode": info_periode(d, mulai, akhir),
        "periode_data_tersedia": terpakai,
        "keterangan": None if terpakai else f"Data marketplace baru tersedia mulai {d.metrik['bulan'].min()}.",
    }

    def ringkas(baris):
        impresi, klik, pesanan = baris["impresi"].sum(), baris["klik"].sum(), baris["pesanan"].sum()
        return {
            "impresi": int(impresi),
            "klik": int(klik),
            "pesanan": int(pesanan),
            "ctr_persen": persen(klik, impresi),
            "konversi_persen": persen(pesanan, klik),
        }

    hasil["total"] = ringkas(bagian)
    hasil["kanal"] = [{"kanal": k, **ringkas(bagian[bagian["kanal"] == k])} for k in KANAL_ONLINE]
    return hasil


def klik_tinggi_konversi_rendah(mulai, akhir, jumlah=10):
    d = sumber_data.ambil()
    bagian, terpakai = periode_metrik(d, mulai, akhir)
    hasil = {
        "periode": info_periode(d, mulai, akhir),
        "periode_data_tersedia": terpakai,
        "keterangan": None if terpakai else f"Data marketplace baru tersedia mulai {d.metrik['bulan'].min()}.",
        "median_konversi_persen": None,
        "jumlah_produk_dinilai": 0,
        "produk": [],
    }
    if bagian.empty:
        return hasil

    per_sku = bagian.groupby("sku")[["klik", "pesanan"]].sum()
    per_sku = per_sku[per_sku["klik"] > 0]
    per_sku["konversi_persen"] = (per_sku["pesanan"] / per_sku["klik"] * 100).round(2)
    median = per_sku["konversi_persen"].median()
    terpilih = per_sku[per_sku["konversi_persen"] < median].nlargest(jumlah, "klik")

    hasil["median_konversi_persen"] = round(median, 2)
    hasil["jumlah_produk_dinilai"] = len(per_sku)
    hasil["produk"] = [
        {
            "sku": sku,
            "nama": d.info.at[sku, "nama"],
            "klik": int(baris["klik"]),
            "pesanan": int(baris["pesanan"]),
            "konversi_persen": baris["konversi_persen"],
        }
        for sku, baris in terpilih.iterrows()
    ]
    return hasil


def urutan_omzet(d, mulai, akhir):
    # Peringkat SKU yang terjual menurut omzet (1 = terbesar).
    penjualan = potong(d.items, mulai, akhir)
    per_sku = penjualan.groupby("sku").agg(omzet=("revenue", "sum"), unit=("qty", "sum"))
    per_sku = per_sku.sort_values(["omzet", "unit"], ascending=False)
    per_sku["peringkat"] = range(1, len(per_sku) + 1)
    return per_sku


def peringkat_produk(mulai, akhir, cari=None):
    d = sumber_data.ambil()
    ini = urutan_omzet(d, mulai, akhir)
    lalu_periode = periode_sebelumnya(d, mulai, akhir)
    lalu = urutan_omzet(d, *lalu_periode) if lalu_periode else None
    total_omzet = ini["omzet"].sum()

    terjual, belum = [], []
    dijual = d.products[d.products["is_sellable"]].sort_values("nama")
    for sku, nama, nama_kategori in zip(dijual["sku"], dijual["nama"], dijual["kategori"]):
        if sku in ini.index:
            peringkat = int(ini.at[sku, "peringkat"])
            sebelumnya = int(lalu.at[sku, "peringkat"]) if lalu is not None and sku in lalu.index else None
            terjual.append({
                "peringkat": peringkat,
                "sku": sku,
                "nama": nama,
                "kategori": nama_kategori,
                "unit": int(ini.at[sku, "unit"]),
                "omzet": round(ini.at[sku, "omzet"]),
                "kontribusi_persen": persen(ini.at[sku, "omzet"], total_omzet),
                "peringkat_sebelumnya": sebelumnya,
                "perubahan_peringkat": None if sebelumnya is None else sebelumnya - peringkat,
                "status": "Terjual",
            })
        else:
            belum.append({
                "peringkat": None, "sku": sku, "nama": nama, "kategori": nama_kategori,
                "unit": 0, "omzet": 0, "kontribusi_persen": 0.0,
                "peringkat_sebelumnya": None, "perubahan_peringkat": None,
                "status": "Belum terjual",
            })
    terjual = sorted(terjual, key=lambda baris: baris["peringkat"])
    semua = terjual + belum

    kata_kunci = (cari or "").strip()
    if kata_kunci:
        # Nomor peringkat tetap dari seluruh produk; pencarian hanya menyaring dan
        # mengurutkan baris dari yang paling relevan.
        skor = pencarian.indeks_produk_dijual(d.products).cari(kata_kunci)
        per_sku = {baris["sku"]: baris for baris in semua}
        semua = [per_sku[sku] for sku in skor.index if sku in per_sku]

    return {
        "periode": info_periode(d, mulai, akhir),
        "jumlah_sku_terjual": len(terjual),
        "jumlah_sku_dijual": len(dijual),
        "kata_kunci": kata_kunci or None,
        "jumlah_hasil": len(semua),
        "produk": semua,
    }


def rentang_data():
    d = sumber_data.ambil()
    return {
        "bulan_awal": str(d.BULAN_AWAL),
        "bulan_akhir": str(d.BULAN_AKHIR),
        "bulan_lengkap_sampai": str(d.BULAN_LENGKAP),
        "minimal_bulan": 3,
        "bawaan_mulai": str(d.BULAN_AWAL),
        "bawaan_akhir": str(d.BULAN_LENGKAP),
        "kanal": KANAL,
        "bulan_mulai_kanal": {k: str(d.BULAN_MULAI_KANAL[k]) for k in KANAL},
        "bulan_terakhir_kanal": {k: str(d.BULAN_TERAKHIR_KANAL[k]) for k in KANAL},
        "marketplace_mulai": str(d.metrik["bulan"].min()),
    }
