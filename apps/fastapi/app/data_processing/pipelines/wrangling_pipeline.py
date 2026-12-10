"""Baseline-equivalent data-wrangling pipeline ported from 01_data_wrangling.ipynb.

Business rules in the original notebook are retained intentionally. The
historical raw-data run has been verified by the developer: all 16 legacy
processed tables matched the baseline, and all 27 business validations passed.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from io import StringIO
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from app.data_processing.core.parsing import is_empty as kosong
from app.data_processing.core.parsing import normalize_text as normalisasi_teks
from app.data_processing.core.parsing import parse_date as parse_tanggal
from app.data_processing.core.parsing import parse_number
from app.data_processing.core.parsing import parse_quantity as parse_qty
from app.data_processing.readers.source_loader import (
    METRICS_COLUMNS,
    RawDataBundle,
    SourceLoader,
)
from app.data_processing.services.change_log import ChangeLogger
from app.data_processing.services.sku_mapping import (
    SkuMapper,
    adjacent_transposition as tukar_bersebelahan,
    similarity_score as skor_kemiripan,
)


@dataclass(slots=True)
class PipelineResult:
    tables: dict[str, pd.DataFrame]
    validations: pd.DataFrame
    stage_summary: pd.DataFrame
    baseline_comparison: pd.DataFrame
    output_dir: Path
    interim_dir: Path


def _csv_roundtrip(frame: pd.DataFrame) -> pd.DataFrame:
    """Normalize an in-memory output exactly as a CSV consumer will read it."""
    buffer = StringIO()
    frame.to_csv(buffer, index=False)
    buffer.seek(0)
    return pd.read_csv(buffer, dtype=str, keep_default_na=False)


def compare_to_baseline(
    tables: dict[str, pd.DataFrame], baseline_dir: str | Path
) -> pd.DataFrame:
    """Compare generated tables with existing CSV baseline without modifying it."""
    baseline = Path(baseline_dir)
    rows: list[dict[str, Any]] = []
    for name, frame in tables.items():
        path = baseline / f"{name}.csv"
        if not path.is_file():
            status = "additional_output" if name == "change_log" else "baseline_missing"
            rows.append({"tabel": name, "status": status, "baris_generated": len(frame),
                         "baris_baseline": None, "kolom_sama": False, "isi_identik": False})
            continue
        expected = pd.read_csv(path, dtype=str, keep_default_na=False)
        actual = _csv_roundtrip(frame)
        columns_same = actual.columns.tolist() == expected.columns.tolist()
        same = columns_same and actual.shape == expected.shape and actual.equals(expected)
        rows.append({"tabel": name, "status": "identik" if same else "berbeda",
                     "baris_generated": len(frame), "baris_baseline": len(expected),
                     "kolom_sama": columns_same, "isi_identik": same})
    return pd.DataFrame(rows)


def _write_outputs(
    tables: dict[str, pd.DataFrame],
    validations: pd.DataFrame,
    stage_summary: pd.DataFrame,
    baseline_comparison: pd.DataFrame,
    output_dir: Path,
) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    for name, frame in tables.items():
        frame.to_csv(output_dir / f"{name}.csv", index=False)
    validations.to_csv(output_dir / "validation_results.csv", index=False)
    stage_summary.to_csv(output_dir / "stage_summary.csv", index=False)
    baseline_comparison.to_csv(output_dir / "baseline_comparison.csv", index=False)
    summary = {
        "tables": {name: {"rows": len(frame), "columns": len(frame.columns)} for name, frame in tables.items()},
        "validation_count": int(len(validations)),
        "validation_passed": int(validations["lolos"].sum()) if not validations.empty else 0,
        "baseline_identical": int((baseline_comparison["status"] == "identik").sum()) if not baseline_comparison.empty else 0,
        "baseline_different": int((baseline_comparison["status"].isin(["berbeda", "baseline_missing"])).sum()) if not baseline_comparison.empty else 0,
        "additional_outputs": int((baseline_comparison["status"] == "additional_output").sum()) if not baseline_comparison.empty else 0,
    }
    (output_dir / "pipeline_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")


def run_wrangling_pipeline(
    data_dir: str | Path,
    *,
    output_dir: str | Path | None = None,
    interim_dir: str | Path | None = None,
    baseline_dir: str | Path | None = None,
    saved_mapping_path: str | Path | None = None,
    allow_overwrite_baseline: bool = False,
    verbose: bool = True,
) -> PipelineResult:
    """Run all wrangling stages and write candidate outputs.

    ``data_dir`` must contain ``raw/``. By default generated CSVs are written to
    ``processed_candidate/`` so the notebook's baseline in ``processed/`` is
    never overwritten accidentally.
    """
    data_root = Path(data_dir).expanduser().resolve()
    raw_root = data_root / "raw"
    interim_path = Path(interim_dir).expanduser().resolve() if interim_dir else data_root / "interim"
    baseline_path = Path(baseline_dir).expanduser().resolve() if baseline_dir else data_root / "processed"
    output_path = Path(output_dir).expanduser().resolve() if output_dir else data_root / "processed_candidate"
    if output_path == baseline_path and not allow_overwrite_baseline:
        raise ValueError(
            "Output sama dengan direktori baseline. Gunakan processed_candidate atau "
            "set allow_overwrite_baseline=True secara eksplisit setelah backup."
        )
    interim_path.mkdir(parents=True, exist_ok=True)
    output_path.mkdir(parents=True, exist_ok=True)

    raw: RawDataBundle = SourceLoader(raw_root).load_all()
    master_kategori = raw.master_kategori.copy()
    master_konversi = raw.master_konversi.copy()
    master_harga = raw.master_harga.copy()
    master_komposisi = raw.master_komposisi.copy()
    master_supplier = raw.master_supplier.copy()
    offline_raw = raw.offline_raw.copy()
    online_raw = raw.online_raw.copy()
    stok_mk_raw = raw.stock_in_out_raw.copy()
    pemecahan_raw = raw.stock_split_raw.copy()
    rakit_raw = raw.stock_assembly_raw.copy()
    opname_raw = raw.stock_opname_raw.copy()
    if raw.marketplace_metrics_raw is None:
        metrik_raw = pd.DataFrame(columns=list(METRICS_COLUMNS.values()) + ["sheet", "berkas", "baris_excel", "baris_header"])
    else:
        metrik_raw = raw.marketplace_metrics_raw.copy()

    INTERIM = interim_path
    PROCESSED = output_path
    logger = ChangeLogger()
    display = lambda *args, **kwargs: None  # notebook output only; processing logic remains active

    def catat(tahap, baris, masalah, tindakan, kolom=None, lama=None, baru=None):
        logger.record(tahap, baris, masalah, tindakan, column=kolom,
                      old_value_column=lama, new_value_column=baru)

    def tolak(df, kond, alasan):
        return logger.reject_rows(df, kond, alasan)

    def log_tahap(tahap):
        return logger.for_stage(tahap)

    def ringkasan_tahap(tahap, n_masuk, bersih, ditolak_df):
        log = log_tahap(tahap)
        dibuang = log["tindakan"].fillna("").str.startswith("dibuang").sum()
        seimbang = n_masuk == len(bersih) + len(ditolak_df) + dibuang
        if verbose:
            print(f"{tahap}: masuk {n_masuk} = bersih {len(bersih)} + ditolak {len(ditolak_df)} + dibuang {dibuang} -> {'SEIMBANG' if seimbang else 'TIDAK SEIMBANG'}")
        return (log.groupby(["masalah", "tindakan"]).size().rename("jumlah_baris").reset_index()
                .sort_values("jumlah_baris", ascending=False).reset_index(drop=True))

    def parse_angka(value):
        return parse_number(value, allow_percent=False)

    # Metadata and canonical source columns from the original notebook.
    KOLOM_ISI_ONLINE = list(raw.online_raw.columns.intersection([
        "no", "tanggal_pesanan", "no_order", "daerah", "no_hp", "sku_barang", "nama_produk", "harga", "qty", "bruto",
        "diskon_persen", "rp_diskon_platform", "rp_diskon", "netto", "total", "ongkir", "promo_ongkir",
        "biaya_program_ongkir", "sisa_ongkir_pembeli", "komisi_platform", "komisi_affiliator", "laba_kotor",
        "harga_kulakan", "biaya_packing", "laba_bersih", "biaya_balik_kulakan", "laba_bersih_total"
    ]))
    # Preserve the exact ordered list used by notebook duplicate/empty-row checks.
    KOLOM_ISI_ONLINE = ["no", "tanggal_pesanan", "no_order", "daerah", "no_hp", "sku_barang", "nama_produk", "harga", "qty", "bruto",
                        "diskon_persen", "rp_diskon_platform", "rp_diskon", "netto", "total", "ongkir", "promo_ongkir",
                        "biaya_program_ongkir", "sisa_ongkir_pembeli", "komisi_platform", "komisi_affiliator", "laba_kotor",
                        "harga_kulakan", "biaya_packing", "laba_bersih", "biaya_balik_kulakan", "laba_bersih_total"]
    kolom_off = ["tanggal", "no_nota", "nama_produk", "qty", "harga_satuan", "diskon", "subtotal", "catatan"]
    kolom_stok = ["tanggal", "sku_teks", "jenis", "qty_teks", "harga_beli", "supplier", "keterangan"]
    kolom_pecah = ["tanggal", "barang_induk", "bahan_teks", "sku_hasil_teks", "kemasan_teks", "catatan"]
    kolom_rakit = ["tanggal", "sku_paket_teks", "paket_teks", "catatan"]
    kolom_opname = ["tanggal", "sku_teks", "stok_fisik", "catatan"]
    kolom_metrik = list(METRICS_COLUMNS.values())

    # Original notebook constants.
    KG_PER_KARUNG = 50

    # K13: canonical channel labels.
    KAMUS_KANAL = {"offline": "Offline", "shopee": "Shopee", "tokopedia": "Tokopedia",
                   "tiktokshop": "TikTok Shop", "tiktok shop": "TikTok Shop"}
    KANAL_BAKU = ["Offline", "Shopee", "Tokopedia", "TikTok Shop"]

    # Build canonical product, bundle, and supplier reference tables (notebook cells 187-190).
    SKU_INDUK_TIDAK_DIJUAL = ["UREA50KG", "KCL50KG", "DLMT50KG", "FRTPHS50KG"]
    products = master_konversi.rename(columns={"parent_id": "kelompok_induk", "parent_name": "nama_induk",
                                               "faktor_per_unit_jual": "faktor"})
    products = products[["sku", "product_id", "kelompok_induk", "nama_induk", "base_unit", "faktor",
                         "isi_per_pembelian", "satuan_beli", "is_bundle"]]
    products = products.merge(master_kategori[["sku", "nama", "kategori"]], on="sku", how="left")
    harga = master_harga.rename(columns={"KODE SKU": "sku", "HARGA PRODUKSI/KULAKAN": "harga_kulakan", "HPP": "hpp",
                                         "HARGA JUAL ONLINE": "harga_jual_online", "HARGA JUAL OFFLINE": "harga_jual_offline",
                                         "SUMBER DATA": "sumber_harga"})
    products = products.merge(harga[["sku", "harga_kulakan", "hpp", "harga_jual_online", "harga_jual_offline", "sumber_harga"]],
                              on="sku", how="left")
    induk50 = products["sku"].isin(SKU_INDUK_TIDAK_DIJUAL)
    for i in products.index[induk50]:
        kelompok = products.loc[i, "kelompok_induk"]
        anak = products[(products["kelompok_induk"] == kelompok) & ~induk50]
        if not anak.empty:
            products.loc[i, "nama"] = products.loc[i, "nama_induk"] + " (karung 50 kg)"
            products.loc[i, "kategori"] = anak["kategori"].iloc[0]
    catatan_master = products.loc[induk50, ["sku", "nama"]].assign(berkas="master_kategori.csv", baris_excel=None)
    catat("master", catatan_master, "SKU induk tidak ada di master_kategori",
          "nama dan kategori diisi dari produk induknya", kolom="nama,kategori", baru="sku")
    products["is_bundle"] = products["is_bundle"].astype(bool)
    products["is_sellable"] = ~induk50
    products["satuan_stok"] = np.where(induk50, "kg", "unit")
    products["sku_induk"] = None
    products["faktor_ke_induk"] = np.nan
    for kelompok, grup in products.groupby("kelompok_induk"):
        if len(grup) < 2:
            continue
        sku_induk = grup.loc[grup["faktor"].idxmax(), "sku"]
        anak_idx = grup.index[grup["sku"] != sku_induk]
        products.loc[anak_idx, "sku_induk"] = sku_induk
        products.loc[anak_idx, "faktor_ke_induk"] = grup.loc[anak_idx, "faktor"]
    products["is_induk_pemecahan"] = products["sku"].isin(products["sku_induk"].dropna())
    products = products[["sku", "product_id", "nama", "kategori", "is_sellable", "is_bundle", "satuan_stok",
                         "kelompok_induk", "nama_induk", "sku_induk", "faktor_ke_induk", "is_induk_pemecahan",
                         "base_unit", "faktor", "isi_per_pembelian", "satuan_beli", "harga_kulakan", "hpp",
                         "harga_jual_online", "harga_jual_offline", "sumber_harga"]].sort_values("product_id").reset_index(drop=True)
    bundle_components = master_komposisi.rename(columns={"jumlah_per_paket_dalam_satuan_jual_komponen": "qty_komponen_per_paket"})
    bundle_components = bundle_components[["sku_paket", "sku_komponen", "qty_komponen_per_paket"]]
    suppliers = master_supplier.rename(columns={"nama_dummy": "nama_supplier", "lead_time_hari_asumsi": "lead_time_hari"})
    suppliers = suppliers[["supplier_code", "nama_supplier", "kelompok_produk", "lead_time_hari"]]

    # Build the same pre-cleaning candidate text pool used by notebook K3.
    is_total_off = (offline_raw["nama_produk"].astype("string").str.upper().str.contains("TOTAL", na=False)
                    & offline_raw["tanggal"].isna())
    off_tx = offline_raw[~is_total_off].copy()
    kosong_on = online_raw[KOLOM_ISI_ONLINE].isna().all(axis=1)
    header_ulang = online_raw["no"].astype("string").str.strip().str.upper().eq("NO").fillna(False).astype(bool)
    total_on = online_raw["no_order"].isna() & ~kosong_on & ~header_ulang
    on_tx = online_raw[~kosong_on & ~header_ulang & ~total_on].copy()

    mapper_base = SkuMapper(products)
    target_benar = {name: set(skus) for name, skus in mapper_base.name_index.items()}
    for sku in products["sku"]:
        target_benar.setdefault(str(sku).lower(), set()).add(sku)
    SUFIKS_LISTING = [" ready stock", " asli bergaransi", " original", " - murah"]
    mapping_path = Path(saved_mapping_path).expanduser().resolve() if saved_mapping_path else INTERIM / "product_mapping_manual.csv"
    if mapping_path.exists():
        teks_salah_ketik = pd.read_csv(mapping_path)
    else:
        def teks_online(series):
            teks = series.map(normalisasi_teks)
            for sufiks in SUFIKS_LISTING:
                teks = teks.str.removesuffix(sufiks).str.strip()
            return teks
        semua_teks = pd.concat([
            off_tx["nama_produk"].map(normalisasi_teks),
            teks_online(on_tx["sku_barang"]), teks_online(on_tx["nama_produk"]),
            stok_mk_raw["sku_teks"].map(normalisasi_teks),
            opname_raw["sku_teks"].map(normalisasi_teks),
            metrik_raw["produk"].map(normalisasi_teks),
        ], ignore_index=True)
        jumlah = semua_teks.value_counts().sort_index().sort_values(ascending=False, kind="stable")
        baris_mapping = []
        for teks, jumlah_baris in jumlah.items():
            if mapper_base.match_text(teks, use_saved_mapping=False)["status"] != "tidak_dikenal" or teks == "":
                continue
            teks_benar, dasar, skor = mapper_base.suggest_correct_text(teks)
            baris_mapping.append({"teks": teks, "jumlah_baris_historis": jumlah_baris, "teks_benar": teks_benar,
                                  "sku_tujuan": ", ".join(sorted(target_benar[teks_benar])) if teks_benar else None,
                                  "dasar": dasar, "skor": skor, "status": "masuk" if teks_benar else "ambigu"})
        teks_salah_ketik = pd.DataFrame(baris_mapping, columns=["teks", "jumlah_baris_historis", "teks_benar", "sku_tujuan", "dasar", "skor", "status"])
        mapping_path.parent.mkdir(parents=True, exist_ok=True)
        teks_salah_ketik.to_csv(mapping_path, index=False)
    if "status" in teks_salah_ketik.columns and "teks_benar" in teks_salah_ketik.columns:
        mapping_df = teks_salah_ketik[(teks_salah_ketik["status"] == "masuk") & teks_salah_ketik["teks_benar"].isin(target_benar)]
        mapping_tersimpan = dict(zip(mapping_df["teks"], mapping_df["teks_benar"]))
    else:
        mapping_tersimpan = {}
    mapper = SkuMapper(products, saved_mapping=mapping_tersimpan)

    def cocokkan_teks(teks, pakai_mapping=True):
        return (mapper if pakai_mapping else mapper_base).match_text(teks, use_saved_mapping=pakai_mapping)

    def petakan_teks(df, kolom_teks, kolom_cadangan=None, buang_sufiks=False):
        return mapper.map_dataframe(df, kolom_teks, fallback_column=kolom_cadangan,
                                    remove_listing_suffixes=buang_sufiks)

    def riwayat_harga(df, kolom_tanggal, kolom_harga, jenis_harga):
        return SkuMapper.build_price_history(df, date_column=kolom_tanggal,
                                             price_column=kolom_harga, price_type=jenis_harga)

    def buat_acuan(riwayat):
        return SkuMapper.build_price_reference(riwayat)

    def harga_acuan(sku, tanggal, acuan, harga_master):
        return SkuMapper.reference_price(sku, tanggal, acuan, harga_master)

    def tentukan_ukuran(df, kolom_harga, kolom_tanggal, acuan, harga_master):
        return mapper.determine_variants(df, price_column=kolom_harga, date_column=kolom_tanggal,
                                         price_reference=acuan, master_prices=harga_master)

    def catat_pemetaan(df, tahap):
        ok = df[df["sku"].notna() & df["alasan_ditolak"].isna()]
        for aturan, grup in ok.groupby("aturan_sku"):
            if grup["sku_inferred"].iloc[0]:
                catat(tahap, grup.assign(_baru=grup["sku"] + " | " + grup["rincian_harga"]),
                      f"pemetaan SKU dari harga ({aturan})", "dipetakan dari harga (sku_inferred = True)",
                      kolom="sku", lama="teks_sku_asli", baru="_baru")
            else:
                catat(tahap, grup, f"pemetaan SKU otomatis ({aturan})", "dipetakan otomatis",
                      kolom="sku", lama="teks_sku_asli", baru="sku")
        gagal = df[df["status_cocok"].notna() & df["alasan_ditolak"].fillna("").str.match("SKU tidak dikenal|nama dipakai")]
        catat(tahap, gagal, "SKU tidak dikenali atau ambigu", "ditolak (dilaporkan)",
              kolom="sku", lama="teks_sku_asli", baru="alasan_ditolak")

    def tabel_mapping(df, sumber):
        d = df.assign(masuk=df["sku"].notna() & df["alasan_ditolak"].isna())
        m = (d.groupby("teks_normal").agg(
            contoh_teks_asli=("teks_sku_asli", lambda s: next((str(v) for v in s if not kosong(v)), "")),
            jumlah_baris=("masuk", "size"), baris_masuk=("masuk", "sum"), aturan=("aturan_sku", "first"),
            sku_hasil=("sku", lambda s: ", ".join(sorted(set(s.dropna())))),
        ).reset_index().rename(columns={"teks_normal": "teks"}))
        m.insert(0, "sumber", sumber)
        m["status"] = np.where(m["baris_masuk"] == m["jumlah_baris"], "masuk",
                                np.where(m["baris_masuk"] == 0, "ditolak", "sebagian ditolak"))
        return m

    def laporan_ditolak(df, tahap, kolom_teks):
        lap = pd.DataFrame({"tahap": tahap, "berkas": df["berkas"], "baris_excel": df["baris_excel"],
                            "teks": df[kolom_teks].astype(str), "alasan": df["alasan_ditolak"]})
        if "rincian_harga" in df:
            lap["rincian_harga"] = df["rincian_harga"]
        return lap.reset_index(drop=True)

    def cek_harga_wajar(df, kolom_harga, kolom_tanggal, acuan, harga_master, tahap):
        ok = df["sku"].notna() & df["alasan_ditolak"].isna()
        rasio = pd.Series(np.nan, index=df.index)
        for i in df.index[ok]:
            harga_referensi, _ = harga_acuan(df.at[i, "sku"], df.at[i, kolom_tanggal], acuan, harga_master)
            if not kosong(harga_referensi) and harga_referensi > 0:
                rasio.at[i] = df.at[i, kolom_harga] / harga_referensi
        aneh = ok & ((rasio < 0.5) | (rasio > 2.0))
        df.loc[aneh, "alasan_ditolak"] = "harga satuan tidak wajar vs harga acuan"
        catat(tahap, df[aneh].assign(_rasio=rasio[aneh].round(2)),
              "harga satuan tidak wajar (<0,5x atau >2x harga acuan)", "ditolak (dilaporkan)",
              kolom=kolom_harga, lama=kolom_harga, baru="_rasio")
        return df

    ALASAN_HARGA_MAPPING = "harga tidak sesuai SKU hasil mapping salah ketik"
    TOLERANSI_HARGA = 0.10

    def cek_harga_mapping(df, kolom_harga, kolom_tanggal, acuan, harga_master, tahap, dicek=None):
        dari_mapping = (df["aturan_sku"].fillna("").str.startswith("mapping tersimpan")
                        & df["sku"].notna() & df["alasan_ditolak"].isna())
        if dicek is None:
            dicek = pd.Series(True, index=df.index)
        rasio = pd.Series(np.nan, index=df.index)
        for i in df.index[dari_mapping & dicek]:
            harga = df.at[i, kolom_harga]
            if kosong(harga) or harga <= 0:
                continue
            acuan_i, _ = harga_acuan(df.at[i, "sku"], df.at[i, kolom_tanggal], acuan, harga_master)
            if not kosong(acuan_i) and acuan_i > 0:
                rasio.at[i] = harga / acuan_i
        tidak_dicek = dari_mapping & rasio.isna()
        luar = dari_mapping & ((rasio - 1).abs() > TOLERANSI_HARGA)
        df["harga_mapping_tidak_dicek"] = tidak_dicek
        df["rasio_harga_mapping"] = rasio
        tolak(df, luar, ALASAN_HARGA_MAPPING)
        catat(tahap, df[luar].assign(_rasio=rasio[luar].round(2)), ALASAN_HARGA_MAPPING + " (di luar +-10%)",
              "ditolak (dilaporkan)", kolom=kolom_harga, lama="teks_sku_asli", baru="_rasio")
        catat(tahap, df[tidak_dicek], "harga tidak bisa dicek pada baris hasil mapping salah ketik",
              "dibiarkan, ditandai harga_mapping_tidak_dicek", kolom=kolom_harga)
        return df

    def perbaiki_kandidat_sempit(df, baris, kandidat_per_baris, tahap, masalah):
        df = df.copy()
        if "sku_diperbaiki" not in df.columns:
            df["sku_diperbaiki"] = False
        for i in df.index[baris]:
            kandidat = kandidat_per_baris.get(i, [])
            if not kandidat:
                continue
            teks = normalisasi_teks(df.at[i, "teks_sku_asli"]).replace(" ", "")
            tukar = [k for k in kandidat if tukar_bersebelahan(teks, k.lower())]
            skor = sorted(((skor_kemiripan(teks, k.lower()), k) for k in kandidat), reverse=True)
            kedua = skor[1][0] if len(skor) > 1 else 0
            if len(tukar) == 1:
                skor = [(1.0, tukar[0])]
            if len(tukar) == 1 or (skor and skor[0][0] >= 0.5 and skor[0][0] - kedua >= 0.1):
                df.at[i, "sku"] = skor[0][1]
                df.at[i, "status_cocok"] = "cocok"
                df.at[i, "aturan_sku"] = f"kandidat sempit (skor {skor[0][0]:.2f})"
                df.at[i, "alasan_ditolak"] = None
                df.at[i, "sku_diperbaiki"] = True
        diperbaiki = baris & df["sku_diperbaiki"].astype(bool)
        catat(tahap, df[diperbaiki], masalah, "diperbaiki dari kandidat sempit (sku_diperbaiki = True)",
              kolom="sku", lama="teks_sku_asli", baru="sku")
        return df

    def kategori_tindakan(tindakan):
        if tindakan.startswith("dibuang"):
            return "dibuang"
        if tindakan.startswith("ditolak"):
            return "ditolak (dilaporkan)"
        if tindakan.startswith("kolom tidak dipakai"):
            return "kolom tidak dipakai"
        if tindakan.startswith(("dibiarkan", "dicatat", "subtotal dipertahankan", "dipertahankan")):
            return "ditandai (nilai tidak diubah)"
        if tindakan.startswith("dipetakan otomatis"):
            return "dipetakan otomatis"
        if tindakan.startswith("dipetakan dari harga"):
            return "dipetakan dari harga (inferred)"
        return "diperbaiki"

    # Offline parser; online parser is switched to allow percentages before online cleaning.
    def parse_angka(value):
        return parse_number(value, allow_percent=False)



    # ---- Original notebook cell 203: preserved business rules ----
    offline = offline_raw.copy()
    offline["alasan_ditolak"] = None    # diisi jika baris ditolak
    n_masuk_offline = len(offline)
    print("Baris masuk:", n_masuk_offline)


    # ---- Original notebook cell 205: preserved business rules ----
    is_kosong = offline[kolom_off].isna().all(axis=1)
    catat("offline", offline[is_kosong], "baris kosong", "dibuang")
    is_total = offline["nama_produk"].astype("string").str.upper().str.contains("TOTAL", na=False) & offline["tanggal"].isna()
    catat("offline", offline[is_total], "baris subtotal/total", "dibuang", lama="nama_produk")
    offline = offline[~is_kosong & ~is_total].copy()
    print("Dibuang:", is_kosong.sum(), "baris kosong +", is_total.sum(), "baris subtotal/total. Sisa:", len(offline))


    # ---- Original notebook cell 207: preserved business rules ----
    dup = offline.duplicated(subset=["berkas"] + kolom_off, keep="first")
    catat("offline", offline[dup], "baris duplikat persis (semua kolom mentah identik)", "dibuang (salinan pertama disimpan)")
    duplikat_offline = offline[dup].groupby("berkas").size().rename("duplikat_dibuang")
    offline = offline[~dup].copy()
    print("Duplikat dibuang:", dup.sum())
    duplikat_offline.sort_values(ascending=False).head()


    # ---- Original notebook cell 209: preserved business rules ----
    offline["tanggal_asli"] = offline["tanggal"]
    offline["tanggal"] = offline["tanggal"].map(parse_tanggal)

    tahun_berkas = offline["bulan_berkas"].str[:4].astype(int)
    bulan_berkas = offline["bulan_berkas"].str[5:7].astype(int)
    salah_tahun = (offline["tanggal"].dt.month == bulan_berkas) & (offline["tanggal"].dt.year != tahun_berkas)
    offline["tanggal_sebelum"] = offline["tanggal"]
    offline.loc[salah_tahun, "tanggal"] = [t.replace(year=y) for t, y in
                                           zip(offline.loc[salah_tahun, "tanggal"], tahun_berkas[salah_tahun])]
    catat("offline", offline[salah_tahun], "tahun tanggal salah ketik", "tahun diganti sesuai bulan berkas",
          kolom="tanggal", lama="tanggal_sebelum", baru="tanggal")

    di_luar = offline["tanggal"].isna() | (offline["tanggal"].dt.strftime("%Y-%m") != offline["bulan_berkas"])
    tolak(offline, di_luar, "tanggal kosong/di luar bulan berkas")
    catat("offline", offline[di_luar], "tanggal kosong/di luar bulan berkas", "ditolak (dilaporkan)", kolom="tanggal", lama="tanggal_asli")
    print("Tahun diperbaiki:", salah_tahun.sum(), "| tanggal masih di luar bulan berkas:", di_luar.sum())


    # ---- Original notebook cell 211: preserved business rules ----
    offline["harga_asli"] = offline["harga_satuan"]
    for kolom in ["qty", "harga_satuan", "diskon", "subtotal"]:
        offline[kolom] = offline[kolom].map(parse_angka)
    harga_teks = offline["harga_asli"].map(lambda v: isinstance(v, str))
    catat("offline", offline[harga_teks], "harga berupa teks ('Rp 1.000'/'13,500')", "diubah ke angka",
          kolom="harga_satuan", lama="harga_asli", baru="harga_satuan")
    offline["diskon"] = offline["diskon"].fillna(0)
    print("Harga teks diubah:", harga_teks.sum())
    offline[["qty", "harga_satuan", "diskon", "subtotal"]].dtypes


    # ---- Original notebook cell 213: preserved business rules ----
    offline["nota_asli"] = offline["no_nota"]
    offline["no_nota"] = offline["no_nota"].map(lambda v: None if kosong(v) else str(v).strip())
    empat_digit = offline["no_nota"].map(lambda v: isinstance(v, str) and re.fullmatch(r"\d{4}", v) is not None)
    prefiks = offline["tanggal"].dt.strftime("%y%m")                       # 2023-11-05 -> '2311'
    prefiks = prefiks.fillna(offline["bulan_berkas"].str[2:4] + offline["bulan_berkas"].str[5:7])   # cadangan jika tanggal kosong
    offline.loc[empat_digit, "no_nota"] = prefiks[empat_digit] + "-" + offline.loc[empat_digit, "no_nota"]
    catat("offline", offline[empat_digit], "nomor nota tidak lengkap (4 digit)", "dilengkapi YYMM- dari tanggal transaksi",
          kolom="no_nota", lama="nota_asli", baru="no_nota")
    print("Nota dilengkapi:", empat_digit.sum())
    offline.loc[empat_digit, ["tanggal", "nota_asli", "no_nota"]].head(3)


    # ---- Original notebook cell 215: preserved business rules ----
    negatif = offline["qty"] < 0
    dibalik = negatif & (offline["subtotal"] > 0)
    offline["qty_sebelum"] = offline["qty"]
    offline["qty_sign_fixed"] = dibalik
    offline.loc[dibalik, "qty"] = offline.loc[dibalik, "qty"].abs()
    catat("offline", offline[dibalik], "qty negatif dengan subtotal positif", "dijadikan positif (qty_sign_fixed = True)",
          kolom="qty", lama="qty_sebelum", baru="qty")
    tidak_wajar = negatif & ~dibalik
    tolak(offline, tidak_wajar, "qty negatif dengan subtotal negatif/nol")
    catat("offline", offline[tidak_wajar], "qty negatif dengan subtotal negatif/nol", "ditolak (dilaporkan)", kolom="qty", lama="qty")
    print("Qty negatif:", negatif.sum(), "| dibalik:", dibalik.sum(), "| ditolak:", tidak_wajar.sum())


    # ---- Original notebook cell 217: preserved business rules ----
    qty_kosong = offline["qty"].isna()
    qty_hitung = (offline["subtotal"] + offline["diskon"]) / offline["harga_satuan"]
    bisa = qty_kosong & np.isfinite(qty_hitung) & np.isclose(qty_hitung, qty_hitung.round()) & (qty_hitung > 0)
    offline.loc[bisa, "qty"] = qty_hitung[bisa].round()
    catat("offline", offline[bisa], "qty kosong", "dihitung dari (subtotal + diskon) / harga", kolom="qty", baru="qty")
    tidak_bisa = qty_kosong & ~bisa
    tolak(offline, tidak_bisa, "qty kosong dan tidak bisa dihitung")
    catat("offline", offline[tidak_bisa], "qty kosong dan tidak bisa dihitung", "ditolak (dilaporkan)", kolom="qty")

    harga_kosong = (offline["harga_satuan"].isna() | (offline["harga_satuan"] == 0)) & offline["qty"].notna()
    offline["harga_sebelum"] = offline["harga_satuan"]
    offline.loc[harga_kosong, "harga_satuan"] = (offline["subtotal"] + offline["diskon"]) / offline["qty"].abs()
    catat("offline", offline[harga_kosong], "harga kosong atau 0", "dihitung dari (subtotal + diskon) / qty",
          kolom="harga_satuan", lama="harga_sebelum", baru="harga_satuan")
    print("Qty diisi:", bisa.sum(), "| qty tidak bisa dihitung:", tidak_bisa.sum(), "| harga diisi:", harga_kosong.sum())


    # ---- Original notebook cell 219: preserved business rules ----
    qty_dari_subtotal = (offline["subtotal"] + offline["diskon"]) / offline["harga_satuan"]
    qty_salah = (offline["alasan_ditolak"].isna() & (offline["harga_satuan"] > 0) & np.isfinite(qty_dari_subtotal)
                 & np.isclose(qty_dari_subtotal, qty_dari_subtotal.round()) & (qty_dari_subtotal.round() > 0)
                 & (qty_dari_subtotal.round() != offline["qty"]))
    offline["qty_sebelum_subtotal"] = offline["qty"]
    offline.loc[qty_salah, "qty"] = qty_dari_subtotal[qty_salah].round()
    offline["qty_diperbaiki_dari_subtotal"] = qty_salah
    catat("offline", offline[qty_salah], "qty tidak cocok dengan subtotal (subtotal = harga x bilangan bulat lain)",
          "diganti dari subtotal (qty_diperbaiki_dari_subtotal = True)", kolom="qty", lama="qty_sebelum_subtotal", baru="qty")
    print("Qty diganti dari subtotal:", qty_salah.sum())
    print("Pola qty lama -> baru:", offline.loc[qty_salah, ["qty_sebelum_subtotal", "qty"]].astype(int).value_counts().head(5).to_dict())

    offline["subtotal_hitung"] = offline["qty"].abs() * offline["harga_satuan"] - offline["diskon"]
    offline["subtotal_selisih"] = (offline["subtotal_hitung"] - offline["subtotal"]).abs() > 0.5
    catat("offline", offline[offline["subtotal_selisih"]], "subtotal tidak sama dengan qty x harga - diskon",
          "subtotal dipertahankan (omzet offline = subtotal), diberi tanda subtotal_selisih",
          kolom="subtotal", lama="subtotal_hitung", baru="subtotal")
    print("Baris bertanda subtotal_selisih:", offline["subtotal_selisih"].sum())


    # ---- Original notebook cell 221: preserved business rules ----
    offline = offline.sort_values(["berkas", "baris_excel"])
    nota_atas = offline.groupby("berkas")["no_nota"].shift(1)
    nota_bawah = offline.groupby("berkas")["no_nota"].shift(-1)
    tgl_atas = offline.groupby("berkas")["tanggal"].shift(1)
    tgl_bawah = offline.groupby("berkas")["tanggal"].shift(-1)

    nota_kosong = offline["no_nota"].isna()
    bisa_isi = (nota_kosong & nota_atas.notna() & (nota_atas == nota_bawah)
                & (tgl_atas == offline["tanggal"]) & (tgl_bawah == offline["tanggal"]))
    offline.loc[bisa_isi, "no_nota"] = nota_atas[bisa_isi]
    catat("offline", offline[bisa_isi], "nomor nota kosong", "diisi dari baris atas & bawah (nota dan tanggal sama)",
          kolom="no_nota", baru="no_nota")

    sisa = nota_kosong & ~bisa_isi
    offline["order_no_generated"] = sisa
    offline.loc[sisa, "no_nota"] = ("TANPA-NOTA-" + offline.loc[sisa, "bulan_berkas"].str.replace("-", "")
                                    + "-" + offline.loc[sisa, "baris_excel"].astype(str))
    catat("offline", offline[sisa], "nomor nota kosong", "diberi ID TANPA-NOTA (order_no_generated = True)",
          kolom="no_nota", baru="no_nota")
    print("Nota kosong:", nota_kosong.sum(), "| diisi dari tetangga:", bisa_isi.sum(), "| diberi ID TANPA-NOTA:", sisa.sum())


    # ---- Original notebook cell 223: preserved business rules ----
    belum_ditolak = offline["alasan_ditolak"].isna()
    dipetakan = petakan_teks(offline[belum_ditolak], "nama_produk")
    offline = pd.concat([dipetakan, offline[~belum_ditolak]]).sort_values(["berkas", "baris_excel"])
    print("Variasi nama:", dipetakan["teks_normal"].nunique())
    dipetakan.groupby(["status_cocok", "aturan_sku"]).size().rename("jumlah_baris")


    # ---- Original notebook cell 225: preserved business rules ----
    harga_master_offline = dict(zip(products["sku"], products["harga_jual_offline"]))
    riwayat_offline = riwayat_harga(offline, "tanggal", "harga_satuan", "jual_offline")
    acuan_offline = buat_acuan(riwayat_offline)
    print("Riwayat harga jual offline:", len(riwayat_offline), "baris (SKU x bulan)")

    offline = tentukan_ukuran(offline, "harga_satuan", "tanggal", acuan_offline, harga_master_offline)
    print("Ukuran dipilih dari harga (sku_inferred):", offline["sku_inferred"].sum())
    print("Nama beberapa ukuran yang ditolak:", offline["alasan_ditolak"].str.startswith("nama dipakai", na=False).sum())
    offline.loc[offline["sku_inferred"] == True, ["tanggal", "nama_produk", "harga_satuan", "sku", "rincian_harga"]].head(4)


    # ---- Original notebook cell 227: preserved business rules ----
    offline = cek_harga_mapping(offline, "harga_satuan", "tanggal", acuan_offline, harga_master_offline, "offline")
    ditolak_harga = offline["alasan_ditolak"] == ALASAN_HARGA_MAPPING
    offline.loc[ditolak_harga, ["berkas", "baris_excel", "nama_produk", "sku", "harga_satuan", "rasio_harga_mapping"]]


    # ---- Original notebook cell 228: preserved business rules ----
    # Catat semua pemetaan ke log, lalu cek SKU induk (tidak boleh terjual) dan harga tidak wajar
    catat_pemetaan(offline, "offline")
    induk_terjual = offline["sku"].isin(SKU_INDUK_TIDAK_DIJUAL)
    tolak(offline, induk_terjual, "SKU induk tidak dijual")
    offline = cek_harga_wajar(offline, "harga_satuan", "tanggal", acuan_offline, harga_master_offline, "offline")
    offline["alasan_ditolak"].value_counts()


    # ---- Original notebook cell 230: preserved business rules ----
    lolos = offline["alasan_ditolak"].isna()
    kunci_dup = ["berkas", "tanggal", "no_nota", "sku", "qty", "harga_satuan", "diskon", "subtotal", "catatan"]
    offline["kemungkinan_duplikat"] = lolos & offline.duplicated(subset=kunci_dup, keep=False)
    catat("offline", offline[offline["kemungkinan_duplikat"]], "kemungkinan duplikat (baru sama setelah dibersihkan)",
          "dipertahankan, diberi tanda kemungkinan_duplikat")
    print("Baris bertanda kemungkinan_duplikat (semua salinan):", offline["kemungkinan_duplikat"].sum())


    # ---- Original notebook cell 232: preserved business rules ----
    kolom_offline_bersih = ["tanggal", "no_nota", "sku", "nama_produk", "qty", "harga_satuan", "diskon", "subtotal",
                            "aturan_sku", "sku_inferred", "qty_sign_fixed", "order_no_generated", "subtotal_selisih", "qty_diperbaiki_dari_subtotal", "kemungkinan_duplikat", "harga_mapping_tidak_dicek",
                            "catatan", "berkas", "baris_excel"]
    offline_clean = offline[offline["alasan_ditolak"].isna()][kolom_offline_bersih].sort_values(["tanggal", "no_nota", "baris_excel"])
    offline_clean["qty"] = offline_clean["qty"].astype(int)
    kolom_tanda = ["sku_inferred", "qty_sign_fixed", "order_no_generated", "qty_diperbaiki_dari_subtotal",
                   "kemungkinan_duplikat", "harga_mapping_tidak_dicek"]
    offline_clean[kolom_tanda] = offline_clean[kolom_tanda].astype("boolean").fillna(False).astype(bool)
    offline_ditolak = laporan_ditolak(offline[offline["alasan_ditolak"].notna()], "offline", "nama_produk")
    mapping_offline = tabel_mapping(offline[offline["status_cocok"].notna()], "offline")

    offline_clean.to_csv(INTERIM / "offline_clean.csv", index=False)
    offline_ditolak.to_csv(INTERIM / "offline_ditolak.csv", index=False)
    print(offline_ditolak["alasan"].str.split(":").str[0].value_counts())
    ringkasan_tahap("offline", n_masuk_offline, offline_clean, offline_ditolak)


    # ---- Original notebook cell 235: preserved business rules ----
    nama_ambigu = offline[offline["alasan_ditolak"].fillna("").str.startswith("nama dipakai beberapa SKU")].copy()
    nama_ambigu["bulan"] = nama_ambigu["bulan_berkas"]
    omzet_bulan = offline_clean.assign(bulan=offline_clean["berkas"].str.extract(r"(\d{4}-\d{2})")[0]).groupby("bulan")["subtotal"].sum()
    semua_ditolak = offline[offline["alasan_ditolak"].notna()].groupby("bulan_berkas")["subtotal"].sum()

    dampak_bulan = (nama_ambigu.groupby("bulan").agg(baris=("subtotal", "size"), qty=("qty", "sum"), subtotal=("subtotal", "sum"))
                    .reindex(omzet_bulan.index, fill_value=0))
    dampak_bulan["omzet_offline_bersih"] = omzet_bulan
    dampak_bulan["persen_omzet"] = (dampak_bulan["subtotal"] / dampak_bulan["omzet_offline_bersih"] * 100).round(2)
    dampak_bulan["persen_semua_ditolak"] = (semua_ditolak.reindex(omzet_bulan.index, fill_value=0) / omzet_bulan * 100).round(2)
    total_persen = nama_ambigu["subtotal"].sum() / omzet_bulan.sum() * 100
    print(f"Nama ambigu ditolak: {len(nama_ambigu)} baris, qty {nama_ambigu['qty'].sum():.0f}, subtotal Rp{nama_ambigu['subtotal'].sum():,.0f}")
    print(f"= {total_persen:.2f}% omzet offline bersih | bulan tertinggi: {dampak_bulan['persen_omzet'].idxmax()} ({dampak_bulan['persen_omzet'].max():.2f}%)")
    print("Bulan dengan dampak >= 1% omzet:", (dampak_bulan["persen_omzet"] >= 1).sum(), "dari", len(dampak_bulan))
    dampak_bulan


    # ---- Original notebook cell 241: preserved business rules ----
    penjualan_ambigu = pd.DataFrame({
        "tanggal": nama_ambigu["tanggal"], "bulan": nama_ambigu["bulan"], "kanal": "Offline",
        "teks_asli": nama_ambigu["teks_sku_asli"], "qty": nama_ambigu["qty"], "subtotal": nama_ambigu["subtotal"],
        "sku_kandidat": nama_ambigu["kandidat"].map(lambda k: ", ".join(sorted(k))), "alasan": nama_ambigu["alasan_ditolak"],
        "berkas": nama_ambigu["berkas"], "baris_excel": nama_ambigu["baris_excel"]}).reset_index(drop=True)
    print("penjualan_ambigu (offline):", len(penjualan_ambigu), "baris")
    penjualan_ambigu.head()


    # Online source parser: allow percentage strings such as 12% (notebook cell 105).
    def parse_angka(value):
        return parse_number(value, allow_percent=True)


    # ---- Original notebook cell 246: preserved business rules ----
    online = online_raw.copy()
    online["alasan_ditolak"] = None
    n_masuk_online = len(online)
    print("Baris masuk:", n_masuk_online)


    # ---- Original notebook cell 248: preserved business rules ----
    is_kosong = online[KOLOM_ISI_ONLINE].isna().all(axis=1)
    is_header = online["no"].astype("string").str.strip().str.upper().eq("NO").fillna(False).astype(bool)
    is_total = (online["no_order"].isna() & ~is_kosong
                & online[KOLOM_ISI_ONLINE].astype("string").apply(lambda s: s.str.strip().str.upper().eq("TOTAL").fillna(False)).any(axis=1))
    catat("online", online[is_kosong], "baris kosong", "dibuang")
    catat("online", online[is_total], "baris TOTAL", "dibuang")
    catat("online", online[is_header], "baris header terulang di tengah file", "dibuang")
    online = online[~is_kosong & ~is_total & ~is_header].copy()
    print("Dibuang:", is_kosong.sum(), "kosong,", is_total.sum(), "TOTAL,", is_header.sum(), "header. Sisa:", len(online))


    # ---- Original notebook cell 250: preserved business rules ----
    dup = online.duplicated(subset=["berkas"] + KOLOM_ISI_ONLINE, keep="first")
    catat("online", online[dup], "baris duplikat persis (semua kolom mentah identik)", "dibuang (salinan pertama disimpan)")
    duplikat_online = online[dup].groupby("berkas").size().rename("duplikat_dibuang")
    online = online[~dup].copy()
    print("Duplikat dibuang:", dup.sum())


    # ---- Original notebook cell 252: preserved business rules ----
    KOLOM_DIBUANG_ONLINE = {"no_hp": "data pribadi pembeli", "daerah": "tidak dipakai di Q1-Q10",
                            "total": "sama dengan NETTO", "laba_bersih_total": "sel gabungan, laba dihitung ulang per baris",
                            "biaya_balik_kulakan": "sama dengan HARGA KULAKAN"}
    per_berkas = online.groupby("berkas").size().rename("jumlah").reset_index()
    per_berkas["baris_excel"] = None
    per_berkas["keterangan"] = per_berkas["jumlah"].astype(str) + " baris di berkas ini"
    for kolom, alasan in KOLOM_DIBUANG_ONLINE.items():
        catat("online", per_berkas, f"kolom {kolom} tidak dipakai ({alasan})", "kolom tidak dipakai (dibuang dari tabel)",
              kolom=kolom, lama="keterangan")
    online = online.drop(columns=list(KOLOM_DIBUANG_ONLINE))
    print("Kolom dibuang:", list(KOLOM_DIBUANG_ONLINE))


    # ---- Original notebook cell 254: preserved business rules ----
    online["kanal"] = online["platform"].map(lambda v: KAMUS_KANAL[normalisasi_teks(v)])
    berubah = online["kanal"] != online["platform"]
    catat("online", online[berubah], "nama kanal tidak baku", "dibakukan dengan kamus kanal", kolom="kanal", lama="platform", baru="kanal")
    online = online.drop(columns="platform")
    print(online["kanal"].value_counts())


    # ---- Original notebook cell 256: preserved business rules ----
    POLA_NO_ORDER = {"Shopee": r"[0-9A-Z]{14}", "Tokopedia": r"INV/\d{8}/MPL/\d{9}", "TikTok Shop": r"\d{18}"}
    online["no_order"] = online["no_order"].map(lambda v: None if kosong(v) else str(v).strip())
    pola_ok = pd.Series([isinstance(o, str) and re.fullmatch(POLA_NO_ORDER[p], o) is not None
                         for p, o in zip(online["kanal"], online["no_order"])], index=online.index)
    tolak(online, ~pola_ok, "format nomor pesanan tidak valid")
    catat("online", online[~pola_ok], "format nomor pesanan tidak valid", "ditolak (dilaporkan)", kolom="no_order", lama="no_order")
    print("Nomor pesanan tidak valid:", (~pola_ok).sum())
    print(online.groupby("kanal")["no_order"].apply(lambda s: s.str.len().unique().tolist()))


    # ---- Original notebook cell 258: preserved business rules ----
    online["tanggal_asli"] = online["tanggal_pesanan"]
    online["order_date"] = online["tanggal_pesanan"].map(parse_tanggal)
    online["harga_asli"] = online["harga"]
    online["diskon_asli"] = online["diskon_persen"]
    kolom_angka_online = ["harga", "qty", "bruto", "diskon_persen", "rp_diskon_platform", "rp_diskon", "netto",
                          "ongkir", "promo_ongkir", "biaya_program_ongkir", "sisa_ongkir_pembeli", "komisi_platform",
                          "komisi_affiliator", "laba_kotor", "harga_kulakan", "biaya_packing", "laba_bersih"]
    for kolom in kolom_angka_online:
        online[kolom] = online[kolom].map(parse_angka)
    catat("online", online[online["harga_asli"].map(lambda v: isinstance(v, str))], "harga berupa teks ('Rp 78.168')",
          "diubah ke angka", kolom="harga", lama="harga_asli", baru="harga")
    catat("online", online[online["diskon_asli"].map(lambda v: isinstance(v, str))], "diskon berupa teks ('12%')",
          "diubah ke pecahan", kolom="diskon_persen", lama="diskon_asli", baru="diskon_persen")
    online["rp_diskon_platform"] = online["rp_diskon_platform"].fillna(0)
    print("Tanggal tidak terbaca:", online["order_date"].isna().sum())


    # ---- Original notebook cell 260: preserved business rules ----
    harga_nol = (online["harga"].isna() | (online["harga"] == 0)) & (online["qty"] > 0)
    online["harga_sebelum"] = online["harga"]
    online.loc[harga_nol, "harga"] = online["bruto"] / online["qty"]
    catat("online", online[harga_nol], "harga 0 atau kosong", "dihitung dari bruto / qty", kolom="harga", lama="harga_sebelum", baru="harga")

    qty_dari_bruto = online["bruto"] / online["harga"]
    qty_salah = qty_dari_bruto.notna() & np.isclose(qty_dari_bruto, qty_dari_bruto.round()) & (qty_dari_bruto.round() != online["qty"])
    online["qty_sebelum"] = online["qty"]
    online.loc[qty_salah, "qty"] = qty_dari_bruto[qty_salah].round()
    catat("online", online[qty_salah], "qty tidak sesuai bruto / harga", "qty diganti = bruto / harga", kolom="qty", lama="qty_sebelum", baru="qty")
    print("Harga diperbaiki:", harga_nol.sum(), "| qty diperbaiki:", qty_salah.sum())


    # ---- Original notebook cell 262: preserved business rules ----
    belum_ditolak = online["alasan_ditolak"].isna()
    dipetakan = petakan_teks(online[belum_ditolak], "sku_barang", kolom_cadangan="nama_produk", buang_sufiks=True)
    online = pd.concat([dipetakan, online[~belum_ditolak]]).sort_values(["berkas", "baris_excel"])

    harga_master_online = dict(zip(products["sku"], products["harga_jual_online"]))
    riwayat_online = riwayat_harga(online, "order_date", "harga", "jual_online")
    acuan_online = buat_acuan(riwayat_online)
    online = tentukan_ukuran(online, "harga", "order_date", acuan_online, harga_master_online)
    catat_pemetaan(online, "online")
    print("Ukuran dipilih dari harga:", online["sku_inferred"].sum())
    online.groupby("aturan_sku").size().rename("jumlah_baris")


    # ---- Original notebook cell 264: preserved business rules ----
    online["kunci_sku"] = online["sku"].fillna(online["teks_normal"])
    online["bulan_pesanan"] = online["order_date"].dt.strftime("%Y-%m")
    lolos = online["alasan_ditolak"].isna()
    beda_bulan = lolos & (online["bulan_pesanan"] != online["bulan_laporan"])
    asli = online[lolos & ~beda_bulan]

    salinan = pd.Series(False, index=online.index)
    beda_angka = pd.Series(False, index=online.index)
    for i in online.index[beda_bulan]:
        r = online.loc[i]
        pasangan = asli[(asli["kanal"] == r["kanal"]) & (asli["no_order"] == r["no_order"])
                        & (asli["kunci_sku"] == r["kunci_sku"]) & (asli["bulan_laporan"] == r["bulan_pesanan"])]
        if len(pasangan) == 0:
            continue
        sama = ((pasangan["qty"] == r["qty"]) & np.isclose(pasangan["bruto"], r["bruto"]) & np.isclose(pasangan["netto"], r["netto"])).any()
        salinan[i] = sama
        beda_angka[i] = not sama

    catat("online", online[salinan], "pesanan terulang di file bulan berikutnya (No Order + SKU sama)",
          "dibuang (disimpan di file bulan pesanan)", kolom="no_order", lama="no_order")
    tolak(online, beda_angka, "pesanan lintas bulan: No Order + SKU sama, angka berbeda")
    catat("online", online[beda_angka], "pesanan lintas bulan dengan angka berbeda", "ditolak (dilaporkan)", kolom="no_order", lama="no_order")
    tanpa_pasangan = beda_bulan & ~salinan & ~beda_angka
    catat("online", online[tanpa_pasangan], "tanggal pesanan di luar bulan laporan (tanpa salinan)",
          "dipertahankan, stok dikurangi di bulan laporan", kolom="order_date", lama="tanggal_asli")
    online = online[~salinan].copy()
    print("Salinan dibuang:", salinan.sum(), "| angka beda (ditolak):", beda_angka.sum(), "| tanpa pasangan:", tanpa_pasangan.sum())


    # ---- Original notebook cell 265: preserved business rules ----
    # SKU induk tidak boleh terjual, dan cek harga tidak wajar
    tolak(online, online["sku"].isin(SKU_INDUK_TIDAK_DIJUAL), "SKU induk tidak dijual")
    online = cek_harga_wajar(online, "harga", "order_date", acuan_online, harga_master_online, "online")
    online = cek_harga_mapping(online, "harga", "order_date", acuan_online, harga_master_online, "online")    # K3
    online["alasan_ditolak"].value_counts()


    # ---- Original notebook cell 267: preserved business rules ----
    online_clean = online[online["alasan_ditolak"].isna()].copy()
    online_ditolak_df = online[online["alasan_ditolak"].notna()]

    # K10: komisi dihitung balik memakai angka asli di file (sebelum hitung ulang)
    komisi_kosong = online_clean["komisi_platform"].isna()
    online_clean["komisi_dihitung_balik"] = komisi_kosong
    online_clean.loc[komisi_kosong, "komisi_platform"] = (online_clean["netto"] - online_clean["biaya_program_ongkir"]
                                                         - online_clean["komisi_affiliator"] - online_clean["laba_kotor"])[komisi_kosong].round()
    catat("online", online_clean[komisi_kosong], "komisi platform kosong",
          "dihitung balik: netto - biaya program ongkir - komisi affiliator - laba kotor (komisi_dihitung_balik = True)",
          kolom="komisi_platform", baru="komisi_platform")
    print("Komisi dihitung balik:", komisi_kosong.sum(), "| masih kosong:", online_clean["komisi_platform"].isna().sum())
    print("Komisi hasil hitung balik / netto per kanal:")
    print((online_clean["komisi_platform"] / online_clean["netto"])[komisi_kosong].groupby(online_clean["kanal"]).describe()[["count", "mean", "min", "max"]].round(3))

    lama = online_clean[["bruto", "rp_diskon", "netto", "laba_kotor", "laba_bersih"]].copy()
    online_clean["bruto"] = online_clean["harga"] * online_clean["qty"]
    online_clean["rp_diskon"] = online_clean["bruto"] * online_clean["diskon_persen"]
    online_clean["netto"] = online_clean["bruto"] - online_clean["rp_diskon"] - online_clean["rp_diskon_platform"]
    online_clean["laba_kotor"] = (online_clean["netto"] - online_clean["biaya_program_ongkir"]
                                  - online_clean["komisi_platform"] - online_clean["komisi_affiliator"])
    online_clean["laba_bersih"] = online_clean["laba_kotor"] - online_clean["harga_kulakan"] - online_clean["biaya_packing"]
    for kolom in lama.columns:
        berubah = (online_clean[kolom] - lama[kolom]).abs() > 1
        catat("online", online_clean[berubah].assign(_lama=lama.loc[berubah, kolom]), f"nilai {kolom} di file berbeda dengan hitung ulang",
              "diganti hasil hitung ulang", kolom=kolom, lama="_lama", baru=kolom)
    print("Selisih rumus setelah hitung ulang:",
          ((online_clean["laba_kotor"] - online_clean["harga_kulakan"] - online_clean["biaya_packing"]) - online_clean["laba_bersih"]).abs().max())


    # ---- Original notebook cell 269: preserved business rules ----
    dup_bersih = online_clean.duplicated(subset=["berkas", "no", "no_order", "sku", "qty", "bruto", "netto", "order_date"], keep="first")
    catat("online", online_clean[dup_bersih], "duplikat setelah dibersihkan (isi sama)", "dibuang (salinan pertama disimpan)")
    online_clean = online_clean[~dup_bersih]
    print("Duplikat setelah dibersihkan dibuang:", dup_bersih.sum())

    kolom_online_bersih = ["kanal", "bulan_laporan", "order_date", "no_order", "sku", "nama_produk", "harga", "qty", "bruto",
                           "diskon_persen", "rp_diskon", "rp_diskon_platform", "netto", "ongkir", "promo_ongkir",
                           "biaya_program_ongkir", "sisa_ongkir_pembeli", "komisi_platform", "komisi_dihitung_balik",
                           "komisi_affiliator", "laba_kotor", "harga_kulakan", "biaya_packing", "laba_bersih",
                           "aturan_sku", "sku_inferred", "harga_mapping_tidak_dicek", "berkas", "baris_excel"]
    online_clean = online_clean[kolom_online_bersih].sort_values(["order_date", "kanal", "no_order"])
    online_clean["qty"] = online_clean["qty"].astype(int)
    kolom_tanda_online = ["sku_inferred", "komisi_dihitung_balik", "harga_mapping_tidak_dicek"]
    online_clean[kolom_tanda_online] = online_clean[kolom_tanda_online].astype("boolean").fillna(False).astype(bool)
    online_ditolak = laporan_ditolak(online_ditolak_df.assign(teks=online_ditolak_df["sku_barang"].fillna(online_ditolak_df["nama_produk"])), "online", "teks")
    mapping_online = tabel_mapping(online[online["status_cocok"].notna()], "online")

    online_clean.to_csv(INTERIM / "online_clean.csv", index=False)
    online_ditolak.to_csv(INTERIM / "online_ditolak.csv", index=False)
    print("Tipe nomor pesanan:", online_clean["no_order"].map(type).value_counts().to_dict())
    ringkasan_tahap("online", n_masuk_online, online_clean, online_ditolak)


    # ---- Original notebook cell 272: preserved business rules ----
    stok_mk = stok_mk_raw.copy()
    stok_mk["alasan_ditolak"] = None
    n_masuk_stok_mk = len(stok_mk)

    is_kosong = stok_mk[kolom_stok].isna().all(axis=1)
    catat("stok_masuk_keluar", stok_mk[is_kosong], "baris kosong", "dibuang")
    stok_mk = stok_mk[~is_kosong]

    # Masalah 4.4: duplikat persis (K7), dicek pada data mentah
    dup = stok_mk.duplicated(subset=["berkas"] + kolom_stok, keep="first")
    catat("stok_masuk_keluar", stok_mk[dup], "baris duplikat persis (semua kolom mentah identik)", "dibuang (salinan pertama disimpan)")
    duplikat_stok_mk = stok_mk[dup].groupby("berkas").size().rename("duplikat_dibuang")
    stok_mk = stok_mk[~dup].copy()
    print("Baris masuk:", n_masuk_stok_mk, "| kosong:", is_kosong.sum(), "| duplikat dibuang:", dup.sum())


    # ---- Original notebook cell 274: preserved business rules ----
    JENIS_STOK = {"restok": "RESTOCK_IN", "restock": "RESTOCK_IN", "barang masuk": "RESTOCK_IN",
                  "retur": "RETURN_IN", "retur pembeli": "RETURN_IN",
                  "rusak": "DAMAGED_OUT", "kadaluarsa": "DAMAGED_OUT", "rusak/kadaluarsa": "DAMAGED_OUT"}

    stok_mk["tanggal"] = stok_mk["tanggal"].map(parse_tanggal)
    stok_mk["harga_beli"] = stok_mk["harga_beli"].map(parse_angka)
    stok_mk["qty_angka"] = stok_mk["qty_teks"].map(lambda v: parse_qty(v)[0])
    stok_mk["satuan"] = stok_mk["qty_teks"].map(lambda v: parse_qty(v)[1])
    stok_mk["jenis_asli"] = stok_mk["jenis"]
    stok_mk["jenis"] = stok_mk["jenis"].map(lambda v: JENIS_STOK.get(normalisasi_teks(v)))
    catat("stok_masuk_keluar", stok_mk[stok_mk["jenis"].notna()], "jenis pencatatan tidak seragam (RESTOK/restock/Barang masuk/...)",
          "diseragamkan", kolom="jenis", lama="jenis_asli", baru="jenis")

    tak_jelas = stok_mk["jenis"].isna() | stok_mk["qty_angka"].isna() | stok_mk["tanggal"].isna()
    tolak(stok_mk, tak_jelas, "jenis/qty/tanggal tidak terbaca")
    catat("stok_masuk_keluar", stok_mk[tak_jelas], "jenis/qty/tanggal tidak terbaca", "ditolak (dilaporkan)")
    print(stok_mk["jenis"].value_counts(dropna=False))


    # ---- Original notebook cell 276: preserved business rules ----
    belum_ditolak = stok_mk["alasan_ditolak"].isna()
    dipetakan = petakan_teks(stok_mk[belum_ditolak], "sku_teks")
    stok_mk = pd.concat([dipetakan, stok_mk[~belum_ditolak]]).sort_values(["berkas", "baris_excel"])
    harga_master_beli = dict(zip(products["sku"], products["harga_kulakan"]))
    acuan_beli = buat_acuan(riwayat_harga(stok_mk, "tanggal", "harga_beli", "beli"))
    stok_mk = tentukan_ukuran(stok_mk, "harga_beli", "tanggal", acuan_beli, harga_master_beli)
    catat_pemetaan(stok_mk, "stok_masuk_keluar")
    stok_mk.groupby("aturan_sku").size().rename("jumlah_baris")


    # ---- Original notebook cell 278: preserved business rules ----
    info = products.set_index("sku")
    induk_dari_sku = stok_mk["sku"].map(info["sku_induk"])
    dialihkan = (stok_mk["alasan_ditolak"].isna() & (stok_mk["jenis"] == "RESTOCK_IN")
                 & induk_dari_sku.isin(SKU_INDUK_TIDAK_DIJUAL))
    stok_mk["sku_sebelum"] = stok_mk["sku"]
    stok_mk["sku_dialihkan_ke_induk"] = dialihkan
    stok_mk.loc[dialihkan, "sku"] = induk_dari_sku[dialihkan]
    catat("stok_masuk_keluar", stok_mk[dialihkan], "restok memakai nama kemasan hasil pemecahan",
          "dialihkan ke SKU induk (sku_dialihkan_ke_induk = True)", kolom="sku", lama="sku_sebelum", baru="sku")
    stok_mk.loc[dialihkan, ["berkas", "baris_excel", "sku_teks", "qty_teks", "sku_sebelum", "sku"]]


    # ---- Original notebook cell 280: preserved business rules ----
    induk = stok_mk["sku"].isin(SKU_INDUK_TIDAK_DIJUAL)
    stok_mk["qty"] = stok_mk["qty_angka"]
    karung = induk & stok_mk["satuan"].isin(["karung", ""])
    stok_mk.loc[karung, "qty"] = stok_mk.loc[karung, "qty_angka"] * KG_PER_KARUNG
    catat("stok_masuk_keluar", stok_mk[karung & (stok_mk["satuan"] == "")], "qty induk tanpa satuan",
          "dianggap karung (x50 kg)", kolom="qty", lama="qty_teks", baru="qty")
    catat("stok_masuk_keluar", stok_mk[karung & (stok_mk["satuan"] == "karung")], "qty induk dalam karung",
          "dikonversi ke kg (x50)", kolom="qty", lama="qty_teks", baru="qty")

    satuan_aneh = (stok_mk["alasan_ditolak"].isna()
                   & ((~induk & stok_mk["satuan"].isin(["karung", "kg"])) | (induk & ~stok_mk["satuan"].isin(["karung", "kg", ""]))))
    tolak(stok_mk, satuan_aneh, "satuan qty tidak sesuai SKU")
    catat("stok_masuk_keluar", stok_mk[satuan_aneh], "satuan qty tidak sesuai SKU", "ditolak (dilaporkan)", lama="qty_teks")
    stok_mk["harga_beli_per_satuan_stok"] = np.where(induk, stok_mk["harga_beli"] / KG_PER_KARUNG, stok_mk["harga_beli"])
    print("Dikonversi ke kg:", karung.sum(), "| satuan tidak sesuai:", satuan_aneh.sum())
    stok_mk[satuan_aneh][["berkas", "baris_excel", "sku_teks", "qty_teks"]]


    # ---- Original notebook cell 282: preserved business rules ----
    harga_master_beli_satuan = dict(zip(products["sku"], products["harga_kulakan"]))     # induk 50 kg: kosong
    restok_saja = stok_mk[stok_mk["jenis"] == "RESTOCK_IN"]
    acuan_beli_satuan = buat_acuan(riwayat_harga(restok_saja, "tanggal", "harga_beli_per_satuan_stok", "beli"))
    stok_mk = cek_harga_mapping(stok_mk, "harga_beli_per_satuan_stok", "tanggal", acuan_beli_satuan, harga_master_beli_satuan,
                                "stok_masuk_keluar", dicek=stok_mk["jenis"] == "RESTOCK_IN")
    ditolak_harga = stok_mk["alasan_ditolak"] == ALASAN_HARGA_MAPPING
    tidak_dicek = stok_mk["harga_mapping_tidak_dicek"]
    print("Tidak bisa dicek per jenis:", stok_mk.loc[tidak_dicek, "jenis"].value_counts().to_dict())
    stok_mk.loc[ditolak_harga, ["berkas", "baris_excel", "sku_teks", "sku", "jenis", "harga_beli_per_satuan_stok", "rasio_harga_mapping"]].head(10)


    # ---- Original notebook cell 284: preserved business rules ----
    lolos = stok_mk["alasan_ditolak"].isna()
    catat("stok_masuk_keluar", stok_mk[lolos & (stok_mk["jenis"] == "RETURN_IN")], "retur tanpa nota asal",
          "dicatat sebagai stok masuk (RETURN_IN), tidak mengoreksi omzet")
    restok = lolos & (stok_mk["jenis"] == "RESTOCK_IN")
    catat("stok_masuk_keluar", stok_mk[restok & stok_mk["harga_beli"].isna()], "restok tanpa harga beli",
          "dibiarkan kosong (tidak dipakai di riwayat harga)")
    catat("stok_masuk_keluar", stok_mk[restok & stok_mk["supplier"].isna()], "restok tanpa supplier", "dibiarkan kosong")

    dup_bersih = lolos & stok_mk.duplicated(subset=["sheet", "tanggal", "sku", "jenis", "qty", "harga_beli", "supplier", "keterangan"], keep="first")
    catat("stok_masuk_keluar", stok_mk[dup_bersih], "duplikat setelah dibersihkan (isi sama)", "dibuang (salinan pertama disimpan)")
    stok_mk = stok_mk[~dup_bersih]
    lolos = stok_mk["alasan_ditolak"].isna()
    print("Duplikat setelah dibersihkan dibuang:", dup_bersih.sum())

    stok_mk_clean = stok_mk[lolos][["tanggal", "sku", "jenis", "qty", "harga_beli", "harga_beli_per_satuan_stok", "supplier",
                                    "keterangan", "aturan_sku", "sku_inferred", "sku_dialihkan_ke_induk", "harga_mapping_tidak_dicek",
                                    "berkas", "baris_excel"]]
    stok_mk_clean = stok_mk_clean.sort_values(["tanggal", "baris_excel"])
    kolom_tanda_stok = ["sku_inferred", "sku_dialihkan_ke_induk", "harga_mapping_tidak_dicek"]
    stok_mk_clean[kolom_tanda_stok] = stok_mk_clean[kolom_tanda_stok].fillna(False).astype(bool)
    stok_mk_ditolak = laporan_ditolak(stok_mk[~lolos], "stok_masuk_keluar", "sku_teks")
    mapping_stok_mk = tabel_mapping(stok_mk[stok_mk["status_cocok"].notna()], "stok_masuk_keluar")
    stok_mk_clean.to_csv(INTERIM / "stok_masuk_keluar_clean.csv", index=False)
    stok_mk_ditolak.to_csv(INTERIM / "stok_masuk_keluar_ditolak.csv", index=False)
    print(stok_mk_ditolak["alasan"].str.split(":").str[0].value_counts())
    ringkasan_tahap("stok_masuk_keluar", n_masuk_stok_mk, stok_mk_clean, stok_mk_ditolak)


    # ---- Original notebook cell 287: preserved business rules ----
    pemecahan = pemecahan_raw.copy()
    pemecahan["alasan_ditolak"] = None
    n_masuk_pemecahan = len(pemecahan)
    is_kosong = pemecahan[kolom_pecah].isna().all(axis=1)
    catat("pemecahan", pemecahan[is_kosong], "baris kosong", "dibuang")
    pemecahan = pemecahan[~is_kosong]
    # K7: baris identik TIDAK dibuang di pemecahan (memecah barang yang sama 2x sehari wajar);
    # baris ini ikut ditandai kemungkinan_duplikat di langkah akhir
    dup = pemecahan.duplicated(subset=["berkas"] + kolom_pecah, keep="first")
    pemecahan = pemecahan.copy()

    # Masalah 4.5: bahan '50.0 kg' dan kemasan '2 bks' berisi satuan
    pemecahan["tanggal"] = pemecahan["tanggal"].map(parse_tanggal)
    pemecahan["bahan_kg"] = pemecahan["bahan_teks"].map(lambda v: parse_qty(v)[0])
    pemecahan["jumlah_kemasan"] = pemecahan["kemasan_teks"].map(lambda v: parse_qty(v)[0])
    catat("pemecahan", pemecahan[pemecahan["kemasan_teks"].map(lambda v: isinstance(v, str))],
          "jumlah kemasan berisi satuan ('2 bks')", "diambil angkanya", kolom="jumlah_kemasan", lama="kemasan_teks", baru="jumlah_kemasan")
    print("Baris masuk:", n_masuk_pemecahan, "| baris identik di file mentah (dipertahankan, ditandai nanti):", dup.sum())


    # ---- Original notebook cell 289: preserved business rules ----
    def perbaiki_kandidat_sempit(df, baris, kandidat_per_baris, tahap, masalah):
        # K4: untuk baris yang SKU-nya tidak dikenal, pilih kode dari daftar kandidat sempit.
        # Diterima jika hanya beda tukar dua huruf bersebelahan dari tepat satu kandidat, atau skor kemiripan
        # kandidat terbaik >= 0,5 dan unggul >= 0,1 dari kandidat kedua (atau hanya 1 kandidat).
        df["sku_diperbaiki"] = df.get("sku_diperbaiki", False)
        for i in df.index[baris]:
            kandidat = kandidat_per_baris[i]
            if not kandidat:
                continue
            teks = normalisasi_teks(df.at[i, "teks_sku_asli"]).replace(" ", "")
            tukar = [k for k in kandidat if tukar_bersebelahan(teks, k.lower())]
            skor = sorted(((skor_kemiripan(teks, k.lower()), k) for k in kandidat), reverse=True)
            kedua = skor[1][0] if len(skor) > 1 else 0
            if len(tukar) == 1:
                skor = [(1.0, tukar[0])]
            if len(tukar) == 1 or (skor[0][0] >= 0.5 and skor[0][0] - kedua >= 0.1):
                df.at[i, "sku"] = skor[0][1]
                df.at[i, "status_cocok"] = "cocok"
                df.at[i, "aturan_sku"] = f"kandidat sempit (skor {skor[0][0]:.2f})"
                df.at[i, "alasan_ditolak"] = None
                df.at[i, "sku_diperbaiki"] = True
        diperbaiki = baris & df["sku_diperbaiki"].astype(bool)
        catat(tahap, df[diperbaiki], masalah, "diperbaiki dari kandidat sempit (sku_diperbaiki = True)",
              kolom="sku", lama="teks_sku_asli", baru="sku")
        return df


    # ---- Original notebook cell 290: preserved business rules ----
    pemecahan = petakan_teks(pemecahan, "sku_hasil_teks")
    pemecahan = tentukan_ukuran(pemecahan, None, None, {}, {})        # tidak ada kolom harga

    # SKU induk dari nama barang induk, lalu kandidat sempit = SKU hasil milik induk itu
    induk_pecah = products[products["is_induk_pemecahan"]]
    sku_induk_dari_nama = dict(zip(induk_pecah["nama_induk"].map(normalisasi_teks), induk_pecah["sku"]))
    pemecahan["sku_induk"] = pemecahan["barang_induk"].map(lambda v: sku_induk_dari_nama.get(normalisasi_teks(v)))
    info = products.set_index("sku")
    anak_per_induk = products[products["sku_induk"].notna()].groupby("sku_induk")["sku"].apply(list).to_dict()
    tidak_dikenal = pemecahan["status_cocok"] == "tidak_dikenal"
    kandidat = {i: anak_per_induk.get(pemecahan.at[i, "sku_induk"], []) for i in pemecahan.index}
    pemecahan = perbaiki_kandidat_sempit(pemecahan, tidak_dikenal, kandidat, "pemecahan", "kode SKU hasil salah ketik")
    catat_pemetaan(pemecahan, "pemecahan")
    pemecahan = pemecahan.rename(columns={"sku": "sku_hasil"})
    display(pemecahan.loc[pemecahan["sku_diperbaiki"], ["berkas", "baris_excel", "barang_induk", "sku_hasil_teks", "sku_hasil"]].head(6))

    salah_induk = pemecahan["alasan_ditolak"].isna() & (pemecahan["sku_hasil"].map(info["sku_induk"]) != pemecahan["sku_induk"])
    tolak(pemecahan, salah_induk, "induk tidak cocok dengan SKU hasil")
    catat("pemecahan", pemecahan[salah_induk], "induk tidak cocok dengan SKU hasil", "ditolak (dilaporkan)")
    print("Diperbaiki dari kandidat sempit:", pemecahan["sku_diperbaiki"].sum(), "| induk tidak cocok:", salah_induk.sum(),
          "| masih ditolak:", pemecahan["alasan_ditolak"].notna().sum())


    # ---- Original notebook cell 292: preserved business rules ----
    pemecahan["qty_induk_keluar"] = pemecahan["jumlah_kemasan"] * pemecahan["sku_hasil"].map(info["faktor_ke_induk"])
    lolos = pemecahan["alasan_ditolak"].isna()
    bahan_kosong = lolos & pemecahan["bahan_kg"].isna()
    catat("pemecahan", pemecahan[bahan_kosong], "bahan dipakai (kg) kosong", "dihitung dari jumlah kemasan x faktor (tanpa susut)",
          kolom="bahan_kg", baru="qty_induk_keluar")
    beda = lolos & pemecahan["bahan_kg"].notna() & ((pemecahan["bahan_kg"] - pemecahan["qty_induk_keluar"]).abs() > 1e-6)
    catat("pemecahan", pemecahan[beda], "bahan dipakai tidak sama dengan kemasan x faktor", "mengikuti jumlah kemasan (tanpa susut)",
          kolom="bahan_kg", lama="bahan_kg", baru="qty_induk_keluar")

    pemecahan["kemungkinan_duplikat"] = False
    pemecahan.loc[lolos, "kemungkinan_duplikat"] = pemecahan[lolos].duplicated(
        subset=["sheet", "tanggal", "sku_induk", "sku_hasil", "jumlah_kemasan", "catatan"], keep=False)
    catat("pemecahan", pemecahan[pemecahan["kemungkinan_duplikat"]], "kemungkinan duplikat (baru sama setelah dibersihkan)",
          "dipertahankan, diberi tanda kemungkinan_duplikat (memecah 2x di hari yang sama mungkin terjadi)")

    pemecahan_clean = pemecahan[lolos][["tanggal", "sku_induk", "qty_induk_keluar", "sku_hasil", "jumlah_kemasan", "aturan_sku",
                                       "sku_diperbaiki", "kemungkinan_duplikat", "berkas", "baris_excel"]].sort_values(["tanggal", "baris_excel"])
    pemecahan_ditolak = laporan_ditolak(pemecahan[~lolos], "pemecahan", "sku_hasil_teks")
    mapping_pemecahan = tabel_mapping(pemecahan.rename(columns={"sku_hasil": "sku"}), "pemecahan")
    pemecahan_clean.to_csv(INTERIM / "pemecahan_clean.csv", index=False)
    pemecahan_ditolak.to_csv(INTERIM / "pemecahan_ditolak.csv", index=False)
    print("Bahan dihitung:", bahan_kosong.sum(), "| bahan bertentangan:", beda.sum())
    display(pemecahan_clean.groupby(["sku_induk", "sku_hasil"]).agg(kali_pecah=("tanggal", "size"),
            induk_keluar=("qty_induk_keluar", "sum"), kemasan_masuk=("jumlah_kemasan", "sum")))
    ringkasan_tahap("pemecahan", n_masuk_pemecahan, pemecahan_clean, pemecahan_ditolak)


    # ---- Original notebook cell 295: preserved business rules ----
    rakit = rakit_raw.copy()
    rakit["alasan_ditolak"] = None
    n_masuk_rakit = len(rakit)
    kolom_rakit = ["tanggal", "sku_paket_teks", "paket_teks", "catatan"]
    is_kosong = rakit[kolom_rakit].isna().all(axis=1)
    catat("rakit_paket", rakit[is_kosong], "baris kosong", "dibuang")
    rakit = rakit[~is_kosong]
    dup = rakit.duplicated(subset=["berkas"] + kolom_rakit, keep="first")
    catat("rakit_paket", rakit[dup], "baris duplikat persis (semua kolom mentah identik)", "dibuang (salinan pertama disimpan)")
    rakit = rakit[~dup].copy()

    rakit["tanggal"] = rakit["tanggal"].map(parse_tanggal)
    rakit["jumlah_paket"] = rakit["paket_teks"].map(lambda v: parse_qty(v)[0])
    catat("rakit_paket", rakit[rakit["paket_teks"].map(lambda v: isinstance(v, str))], "jumlah paket berisi satuan ('4 pcs')",
          "diambil angkanya", kolom="jumlah_paket", lama="paket_teks", baru="jumlah_paket")

    rakit = petakan_teks(rakit, "sku_paket_teks")
    rakit = tentukan_ukuran(rakit, None, None, {}, {})
    SKU_PAKET = products.loc[products["is_bundle"], "sku"].tolist()
    tidak_dikenal = rakit["status_cocok"] == "tidak_dikenal"
    rakit = perbaiki_kandidat_sempit(rakit, tidak_dikenal, {i: SKU_PAKET for i in rakit.index}, "rakit_paket", "kode SKU paket salah ketik")
    catat_pemetaan(rakit, "rakit_paket")
    display(rakit.loc[rakit["sku_diperbaiki"], ["berkas", "baris_excel", "sku_paket_teks", "sku", "aturan_sku"]])
    bukan_paket = rakit["alasan_ditolak"].isna() & ~rakit["sku"].map(info["is_bundle"]).fillna(False).astype(bool)
    tolak(rakit, bukan_paket, "SKU bukan paket")

    lolos = rakit["alasan_ditolak"].isna()
    rakit_clean = rakit[lolos].rename(columns={"sku": "sku_paket"})[["tanggal", "sku_paket", "jumlah_paket", "aturan_sku", "sku_diperbaiki", "berkas", "baris_excel"]]
    rakit_ditolak = laporan_ditolak(rakit[~lolos], "rakit_paket", "sku_paket_teks")
    mapping_rakit = tabel_mapping(rakit, "rakit_paket")
    rakit_clean.to_csv(INTERIM / "rakit_paket_clean.csv", index=False)
    rakit_ditolak.to_csv(INTERIM / "rakit_paket_ditolak.csv", index=False)
    print("Ditolak:", len(rakit_ditolak))
    ringkasan_tahap("rakit_paket", n_masuk_rakit, rakit_clean, rakit_ditolak)


    # ---- Original notebook cell 298: preserved business rules ----
    opname = opname_raw.copy()
    opname["alasan_ditolak"] = None
    n_masuk_opname = len(opname)
    kolom_opname = ["tanggal", "sku_teks", "stok_fisik", "catatan"]
    is_kosong = opname[["tanggal", "sku_teks", "stok_fisik"]].isna().all(axis=1)
    catat("opname", opname[is_kosong], "baris kosong", "dibuang")
    opname = opname[~is_kosong]
    dup = opname.duplicated(subset=["berkas"] + kolom_opname, keep="first")
    catat("opname", opname[dup], "baris duplikat persis (semua kolom mentah identik)", "dibuang (salinan pertama disimpan)")
    opname = opname[~dup].copy()

    opname["tanggal_isi"] = opname["tanggal"].map(parse_tanggal)
    opname["tanggal"] = pd.to_datetime(opname["tanggal_berkas"])
    beda_tgl = opname["tanggal_isi"] != opname["tanggal"]
    catat("opname", opname[beda_tgl], "tanggal di isi berbeda dengan nama berkas", "memakai tanggal nama berkas",
          kolom="tanggal", lama="tanggal_isi", baru="tanggal")
    opname["stok_fisik"] = opname["stok_fisik"].map(parse_angka)
    tolak(opname, opname["stok_fisik"].isna() | (opname["stok_fisik"] < 0), "stok fisik kosong/negatif")

    belum_ditolak = opname["alasan_ditolak"].isna()
    dipetakan = tentukan_ukuran(petakan_teks(opname[belum_ditolak], "sku_teks"), None, None, {}, {})
    teks_paket = (dipetakan["status_cocok"] == "tidak_dikenal") & dipetakan["teks_normal"].str.startswith("pake")
    dipetakan = perbaiki_kandidat_sempit(dipetakan, teks_paket, {i: SKU_PAKET for i in dipetakan.index}, "opname", "kode SKU paket salah ketik")
    opname = pd.concat([dipetakan, opname[~belum_ditolak]])
    catat_pemetaan(opname, "opname")
    sku_ganda = opname["alasan_ditolak"].isna() & opname.duplicated(subset=["tanggal", "sku"], keep=False) & opname["sku"].notna()
    tolak(opname, sku_ganda, "SKU tercatat >1 kali di opname yang sama")
    catat("opname", opname[sku_ganda], "SKU tercatat >1 kali di opname yang sama", "ditolak (dilaporkan)")

    lolos = opname["alasan_ditolak"].isna()
    opname_clean = opname[lolos].merge(products[["sku", "satuan_stok"]], on="sku", how="left")
    opname_clean = opname_clean[["tanggal", "sku", "stok_fisik", "satuan_stok", "catatan", "aturan_sku", "berkas", "baris_excel"]].sort_values(["tanggal", "sku"])
    opname_ditolak = laporan_ditolak(opname[~lolos], "opname", "sku_teks")
    mapping_opname = tabel_mapping(opname[opname["status_cocok"].notna()], "opname")
    opname_clean.to_csv(INTERIM / "opname_clean.csv", index=False)
    opname_ditolak.to_csv(INTERIM / "opname_ditolak.csv", index=False)
    display(opname_ditolak)
    ringkasan_tahap("opname", n_masuk_opname, opname_clean, opname_ditolak)


    # ---- Original notebook cell 301: preserved business rules ----
    metrik = metrik_raw.copy()
    metrik["alasan_ditolak"] = None
    n_masuk_metrik = len(metrik)

    is_kosong = metrik[kolom_metrik].isna().all(axis=1)
    catat("metrik_marketplace", metrik[is_kosong], "baris kosong", "dibuang")
    metrik = metrik[~is_kosong]
    dup = metrik.duplicated(subset=["berkas"] + kolom_metrik, keep="first")                    # K7
    catat("metrik_marketplace", metrik[dup], "baris duplikat persis (semua kolom mentah identik)", "dibuang (salinan pertama disimpan)")
    metrik = metrik[~dup].copy()
    print("Baris masuk:", n_masuk_metrik, "| kosong:", is_kosong.sum(), "| duplikat persis dibuang:", dup.sum())


    # Keep typed datetime columns even when the optional metrics workbook is absent.
    metrik["periode_mulai"] = pd.to_datetime(metrik["periode_mulai"])
    metrik["periode_akhir"] = pd.to_datetime(metrik["periode_akhir"])


    # ---- Original notebook cell 303: preserved business rules ----
    metrik["kanal_asli"] = metrik["kanal"]
    metrik["kanal"] = metrik["kanal"].map(lambda v: KAMUS_KANAL.get(normalisasi_teks(v)))
    berubah = metrik["kanal"] != metrik["kanal_asli"]
    catat("metrik_marketplace", metrik[berubah & metrik["kanal"].notna()], "nama kanal tidak baku", "dibakukan dengan kamus kanal",
          kolom="kanal", lama="kanal_asli", baru="kanal")
    tolak(metrik, metrik["kanal"].isna(), "kanal tidak dikenal")

    metrik["periode_mulai"] = metrik["periode_mulai"].map(parse_tanggal)
    metrik["periode_akhir"] = metrik["periode_akhir"].map(parse_tanggal)
    for kolom in ["impresi", "klik", "pesanan", "rating", "jumlah_ulasan", "harga_tayang"]:
        metrik[kolom] = metrik[kolom].map(parse_angka)
    tolak(metrik, metrik["periode_mulai"].isna(), "periode tidak terbaca")
    print(metrik["kanal"].value_counts(dropna=False))
    print("Periode tidak terbaca:", metrik["periode_mulai"].isna().sum())


    # ---- Original notebook cell 305: preserved business rules ----
    belum_ditolak = metrik["alasan_ditolak"].isna()
    dipetakan = petakan_teks(metrik[belum_ditolak], "produk")
    metrik = pd.concat([dipetakan, metrik[~belum_ditolak]]).sort_values(["berkas", "baris_excel"])
    metrik = tentukan_ukuran(metrik, "harga_tayang", "periode_mulai", acuan_online, harga_master_online)
    catat_pemetaan(metrik, "metrik_marketplace")
    print("Ukuran dipilih dari harga tayang:", metrik["sku_inferred"].sum())
    metrik.groupby(["status_cocok", "aturan_sku"]).size().rename("jumlah_baris")


    # ---- Original notebook cell 307: preserved business rules ----
    lolos = metrik["alasan_ditolak"].isna()
    dup_sku = lolos & metrik.duplicated(subset=["periode_mulai", "kanal", "sku"], keep=False)
    tolak(metrik, dup_sku, "SKU muncul >1 kali di periode dan kanal yang sama")
    catat("metrik_marketplace", metrik[dup_sku], "SKU muncul >1 kali di periode dan kanal yang sama", "ditolak (dilaporkan)",
          kolom="sku", lama="produk", baru="sku")
    print("Duplikat periode-kanal-SKU setelah pemetaan:", dup_sku.sum())


    # ---- Original notebook cell 309: preserved business rules ----
    lolos = metrik["alasan_ditolak"].isna()
    rating_kosong = lolos & metrik["rating"].isna()
    catat("metrik_marketplace", metrik[rating_kosong], "rating kosong", "dibiarkan kosong (tidak diisi rata-rata)", kolom="rating")
    print("Rating kosong:", rating_kosong.sum(), "| di antaranya jumlah ulasan 0:", (rating_kosong & (metrik["jumlah_ulasan"] == 0)).sum())


    # ---- Original notebook cell 310: preserved business rules ----
    marketplace_metrics = metrik[lolos].copy()
    marketplace_metrics["periode"] = marketplace_metrics["periode_mulai"].dt.strftime("%Y-%m")
    marketplace_metrics = marketplace_metrics[["periode", "periode_mulai", "periode_akhir", "kanal", "sku", "impresi", "klik", "pesanan",
                                               "rating", "jumlah_ulasan", "harga_tayang", "aturan_sku", "sku_inferred",
                                               "berkas", "baris_excel"]].sort_values(["periode", "kanal", "sku"]).reset_index(drop=True)
    marketplace_metrics["sku_inferred"] = marketplace_metrics["sku_inferred"].astype(bool)
    metrik_ditolak = laporan_ditolak(metrik[~lolos], "metrik_marketplace", "produk")
    mapping_metrik = tabel_mapping(metrik[metrik["status_cocok"].notna()], "metrik_marketplace")
    marketplace_metrics.to_csv(INTERIM / "marketplace_metrics_clean.csv", index=False)
    metrik_ditolak.to_csv(INTERIM / "metrik_marketplace_ditolak.csv", index=False)
    print("SKU per kanal:", marketplace_metrics.groupby("kanal")["sku"].nunique().to_dict())
    ringkasan_tahap("metrik_marketplace", n_masuk_metrik, marketplace_metrics, metrik_ditolak)


    # ---- Original notebook cell 312: preserved business rules ----
    pesanan_rekap = (online_clean.assign(periode=online_clean["order_date"].dt.strftime("%Y-%m"))
                     .groupby(["periode", "kanal", "sku"])["no_order"].nunique().rename("pesanan_rekap"))
    banding = marketplace_metrics.set_index(["periode", "kanal", "sku"])[["pesanan"]].join(pesanan_rekap, how="left").fillna({"pesanan_rekap": 0})
    banding["selisih"] = banding["pesanan"] - banding["pesanan_rekap"]
    print("Baris metrik:", len(banding), "| pesanan sama persis:", (banding["selisih"] == 0).sum())
    print("Korelasi pesanan metrik vs rekap:", round(banding["pesanan"].corr(banding["pesanan_rekap"]), 3))
    banding.groupby("kanal")[["pesanan", "pesanan_rekap"]].sum()


    # ---- Original notebook cell 315: preserved business rules ----
    product_mapping = pd.concat([mapping_offline, mapping_online, mapping_stok_mk, mapping_pemecahan, mapping_rakit,
                                 mapping_opname, mapping_metrik], ignore_index=True)
    product_mapping.pivot_table(index="sumber", columns="status", values="jumlah_baris", aggfunc="sum", fill_value=0)


    # ---- Original notebook cell 316: preserved business rules ----
    laporan_ditolak_semua = pd.concat([offline_ditolak, online_ditolak, stok_mk_ditolak, pemecahan_ditolak, rakit_ditolak,
                                       opname_ditolak, metrik_ditolak], ignore_index=True)
    laporan_ditolak_semua["jenis_alasan"] = laporan_ditolak_semua["alasan"].str.split(":").str[0].str.split(" \\(").str[0]
    laporan_ditolak_semua.to_csv(INTERIM / "laporan_ditolak.csv", index=False)
    print("Total baris ditolak:", len(laporan_ditolak_semua))
    laporan_ditolak_semua.pivot_table(index="jenis_alasan", columns="tahap", values="baris_excel", aggfunc="size", fill_value=0)


    # ---- Original notebook cell 319: preserved business rules ----
    def kategori_tindakan(tindakan):
        """Kelompokkan teks tindakan berdasarkan kata pertamanya."""
        if tindakan.startswith("dibuang"):
            return "dibuang"
        if tindakan.startswith("ditolak"):
            return "ditolak (dilaporkan)"
        if tindakan.startswith("kolom tidak dipakai"):
            return "kolom tidak dipakai"
        if tindakan.startswith(("dibiarkan", "dicatat", "subtotal dipertahankan", "dipertahankan")):
            return "ditandai (nilai tidak diubah)"
        if tindakan.startswith("dipetakan otomatis"):
            return "dipetakan otomatis"
        if tindakan.startswith("dipetakan dari harga"):
            return "dipetakan dari harga (inferred)"
        return "diperbaiki"


    change_log = logger.to_frame()
    change_log["kategori"] = change_log["tindakan"].map(kategori_tindakan)
    print("Jumlah catatan log:", len(change_log))
    change_log.pivot_table(index="tahap", columns="kategori", values="masalah", aggfunc="size", fill_value=0)


    # ---- Original notebook cell 321: preserved business rules ----
    duplikat_per_berkas = (change_log[change_log["masalah"].str.startswith(("baris duplikat persis", "duplikat setelah dibersihkan"))]
                           .assign(jenis=lambda d: np.where(d["masalah"].str.startswith("baris duplikat persis"), "duplikat mentah", "duplikat setelah dibersihkan"))
                           .groupby(["tahap", "berkas", "jenis"]).size().rename("baris_dibuang").reset_index())
    duplikat_per_berkas.pivot_table(index="tahap", columns="jenis", values="baris_dibuang", aggfunc="sum", fill_value=0)


    # ---- Original notebook cell 324: preserved business rules ----
    channels = pd.DataFrame({
        "channel_id": [1, 2, 3, 4],
        "kanal": KANAL_BAKU,
        "kode": ["OFF", "SHP", "TKP", "TTS"],
        "jenis": ["toko fisik", "marketplace", "marketplace", "marketplace"],
        "dasar_pendapatan": ["subtotal nota", "netto", "netto", "netto"],
        "frekuensi_data": ["harian (nota)", "laporan bulanan", "laporan bulanan", "laporan bulanan"]})
    KODE_KANAL = dict(zip(channels["kanal"], channels["kode"]))
    channels


    # ---- Original notebook cell 325: preserved business rules ----
    # Item offline
    off = offline_clean.copy()
    off["kanal"] = "Offline"
    off["transaction_id"] = "OFF-" + off["no_nota"]
    off["item_id"] = "OFF-" + off["berkas"].str.extract(r"(\d{4}-\d{2})")[0] + "-" + off["baris_excel"].astype(str)
    off = off.rename(columns={"diskon": "diskon_rp", "subtotal": "revenue"})

    # Item online
    on = online_clean.copy()
    on["transaction_id"] = on["kanal"].map(KODE_KANAL) + "-" + on["no_order"]
    on["item_id"] = on["kanal"].map(KODE_KANAL) + "-" + on["bulan_laporan"] + "-" + on["baris_excel"].astype(str)
    on["diskon_rp"] = on["rp_diskon"] + on["rp_diskon_platform"]
    on = on.rename(columns={"order_date": "tanggal", "harga": "harga_satuan", "netto": "revenue"})

    kolom_item = ["item_id", "transaction_id", "kanal", "tanggal", "sku", "qty", "harga_satuan", "diskon_rp", "revenue", "berkas", "baris_excel"]
    transaction_items = pd.concat([off[kolom_item], on[kolom_item]], ignore_index=True).sort_values(["tanggal", "transaction_id"]).reset_index(drop=True)
    transactions = (transaction_items.groupby(["transaction_id", "kanal"])
                    .agg(tanggal=("tanggal", "min"), jumlah_item=("item_id", "size"), total_qty=("qty", "sum"), total_revenue=("revenue", "sum"))
                    .reset_index().sort_values("tanggal").reset_index(drop=True))
    transactions["order_no_generated"] = transactions["transaction_id"].str.startswith("OFF-TANPA-NOTA")
    online_item_financials = online_clean.assign(item_id=on["item_id"], transaction_id=on["transaction_id"]).rename(columns={"harga_kulakan": "hpp_total"})[
        ["item_id", "transaction_id", "kanal", "bulan_laporan", "order_date", "sku", "qty", "bruto", "rp_diskon", "rp_diskon_platform",
         "netto", "ongkir", "promo_ongkir", "biaya_program_ongkir", "sisa_ongkir_pembeli", "komisi_platform", "komisi_dihitung_balik",
         "komisi_affiliator", "laba_kotor", "hpp_total", "biaya_packing", "laba_bersih"]]

    print("transactions:", transactions.shape, "| transaction_items:", transaction_items.shape, "| online_item_financials:", online_item_financials.shape)
    transaction_items.groupby("kanal").agg(baris=("item_id", "size"), qty=("qty", "sum"), revenue=("revenue", "sum"),
                                           mulai=("tanggal", "min"), sampai=("tanggal", "max"))


    # ---- Original notebook cell 329: preserved business rules ----
    tgl_awal = opname_clean["tanggal"].min()
    awal = opname_clean[opname_clean["tanggal"] == tgl_awal]
    tanda = stok_mk_clean["jenis"].map({"RESTOCK_IN": 1, "RETURN_IN": 1, "DAMAGED_OUT": -1})
    if rakit_clean.empty:
        komponen = rakit_clean.assign(
            sku_komponen=pd.Series(dtype="object"),
            qty_komponen_per_paket=pd.Series(dtype="float64"),
        )
    else:
        komponen = rakit_clean.merge(bundle_components, on="sku_paket")
    tgl_impor = pd.to_datetime(online_clean["bulan_laporan"] + "-01") + pd.offsets.MonthEnd(0)    # hari terakhir bulan laporan

    bagian = [
        pd.DataFrame({"tanggal": awal["tanggal"], "sku": awal["sku"], "jenis": "OPENING", "qty": awal["stok_fisik"],
                      "ref": f"opname {tgl_awal:%Y-%m-%d}", "sumber": awal["berkas"]}),
        pd.DataFrame({"tanggal": stok_mk_clean["tanggal"], "sku": stok_mk_clean["sku"], "jenis": stok_mk_clean["jenis"],
                      "qty": stok_mk_clean["qty"] * tanda, "ref": stok_mk_clean["supplier"], "sumber": stok_mk_clean["berkas"]}),
        pd.DataFrame({"tanggal": pemecahan_clean["tanggal"], "sku": pemecahan_clean["sku_induk"], "jenis": "SPLIT_OUT",
                      "qty": -pemecahan_clean["qty_induk_keluar"], "ref": "-> " + pemecahan_clean["sku_hasil"].astype("string"), "sumber": pemecahan_clean["berkas"]}),
        pd.DataFrame({"tanggal": pemecahan_clean["tanggal"], "sku": pemecahan_clean["sku_hasil"], "jenis": "SPLIT_IN",
                      "qty": pemecahan_clean["jumlah_kemasan"], "ref": "<- " + pemecahan_clean["sku_induk"].astype("string"), "sumber": pemecahan_clean["berkas"]}),
        pd.DataFrame({"tanggal": rakit_clean["tanggal"], "sku": rakit_clean["sku_paket"], "jenis": "ASSEMBLE_IN",
                      "qty": rakit_clean["jumlah_paket"], "ref": "rakit paket", "sumber": rakit_clean["berkas"]}),
        pd.DataFrame({"tanggal": komponen["tanggal"], "sku": komponen["sku_komponen"], "jenis": "ASSEMBLE_OUT",
                      "qty": -komponen["jumlah_paket"] * komponen["qty_komponen_per_paket"], "ref": "-> " + komponen["sku_paket"].astype("string"),
                      "sumber": komponen["berkas"]}),
        pd.DataFrame({"tanggal": offline_clean["tanggal"], "sku": offline_clean["sku"], "jenis": "SALE_OFFLINE",
                      "qty": -offline_clean["qty"], "ref": "OFF-" + offline_clean["no_nota"].astype("string"), "sumber": offline_clean["berkas"]}),
        pd.DataFrame({"tanggal": tgl_impor, "sku": online_clean["sku"], "jenis": "SALE_ONLINE", "qty": -online_clean["qty"],
                      "ref": online_clean["kanal"].map(KODE_KANAL).astype("string") + "-" + online_clean["no_order"].astype("string"), "sumber": online_clean["berkas"],
                      "order_date": online_clean["order_date"]}),
    ]
    gerak = pd.concat([bagian_df for bagian_df in bagian if not bagian_df.empty], ignore_index=True)
    print("Pergerakan sebelum ADJUSTMENT:", len(gerak))


    # ---- Original notebook cell 330: preserved business rules ----
    # K12: ADJUSTMENT setelah tiap opname, berurutan dari opname kedua sampai terakhir
    penyesuaian, opname_banding = [], []
    for tgl in sorted(opname_clean["tanggal"].unique())[1:]:
        sudah = pd.concat([gerak] + penyesuaian)
        stok_sistem = sudah[sudah["tanggal"] <= tgl].groupby("sku")["qty"].sum()        # termasuk penyesuaian sebelumnya
        fisik = opname_clean[opname_clean["tanggal"] == tgl].copy()
        fisik["stok_sistem"] = fisik["sku"].map(stok_sistem).fillna(0)
        fisik["selisih"] = fisik["stok_fisik"] - fisik["stok_sistem"]
        opname_banding.append(fisik)
        ada_selisih = fisik[fisik["selisih"].abs() > 1e-9]
        penyesuaian.append(pd.DataFrame({"tanggal": ada_selisih["tanggal"], "sku": ada_selisih["sku"], "jenis": "ADJUSTMENT",
                                         "qty": ada_selisih["selisih"], "ref": f"opname {pd.Timestamp(tgl):%Y-%m-%d}",
                                         "sumber": ada_selisih["berkas"]}))

    URUTAN_JENIS = {"OPENING": 0, "RESTOCK_IN": 1, "RETURN_IN": 2, "SPLIT_OUT": 3, "SPLIT_IN": 4, "ASSEMBLE_OUT": 5,
                    "ASSEMBLE_IN": 6, "SALE_OFFLINE": 7, "SALE_ONLINE": 8, "DAMAGED_OUT": 9, "ADJUSTMENT": 10}
    stock_movements = pd.concat([gerak] + penyesuaian, ignore_index=True)
    stock_movements["urutan"] = stock_movements["jenis"].map(URUTAN_JENIS)
    stock_movements = stock_movements.sort_values(["tanggal", "urutan", "sku"]).drop(columns="urutan").reset_index(drop=True)
    stock_movements.insert(0, "movement_id", np.arange(1, len(stock_movements) + 1))

    stock_opname = pd.concat([awal.assign(stok_sistem=np.nan, selisih=np.nan)] + opname_banding, ignore_index=True)
    stock_opname = stock_opname[["tanggal", "sku", "stok_fisik", "stok_sistem", "selisih", "satuan_stok", "catatan",
                                 "aturan_sku", "berkas", "baris_excel"]].sort_values(["tanggal", "sku"]).reset_index(drop=True)
    print(stock_movements.shape)
    stock_movements.groupby("jenis")["qty"].agg(["size", "sum"]).round(1)


    # ---- Original notebook cell 331: preserved business rules ----
    # Cek: setelah ADJUSTMENT, stok sistem di setiap tanggal opname = stok fisik
    cek = stock_opname[stock_opname["tanggal"] > tgl_awal].copy()      # opname pertama = saldo awal (sebelum transaksi hari itu)
    for tgl in cek["tanggal"].unique():
        saldo = stock_movements[stock_movements["tanggal"] <= tgl].groupby("sku")["qty"].sum()
        di_tgl = cek["tanggal"] == tgl
        cek.loc[di_tgl, "saldo"] = cek.loc[di_tgl, "sku"].map(saldo).fillna(0)
    print("Opname yang saldo akhirnya != stok fisik:", ((cek["saldo"] - cek["stok_fisik"]).abs() > 1e-6).sum())

    tgl_akhir = opname_clean["tanggal"].max()
    stok_akhir = stock_movements[stock_movements["tanggal"] <= tgl_akhir].groupby("sku")["qty"].sum()
    stok_tanpa_penyesuaian = gerak[gerak["tanggal"] <= tgl_akhir].groupby("sku")["qty"].sum()
    print("SKU dengan stok sistem negatif per", tgl_akhir.date(), ":", (stok_akhir < -1e-9).sum(),
          "| jika tanpa ADJUSTMENT:", (stok_tanpa_penyesuaian < -1e-9).sum())


    # ---- Original notebook cell 335: preserved business rules ----
    status = [{"kanal": "Offline", "periode_mulai": offline_clean["tanggal"].min(),
               "data_complete_until": offline_clean["tanggal"].max(), "catatan": "rekap harian dari nota toko"}]
    for kanal, grup in online_clean.groupby("kanal"):
        status.append({"kanal": kanal,
                       "periode_mulai": pd.Timestamp(grup["bulan_laporan"].min() + "-01"),
                       "data_complete_until": pd.Timestamp(grup["bulan_laporan"].max() + "-01") + pd.offsets.MonthEnd(0),
                       "catatan": ("laporan bulanan; stok berkurang saat laporan diimpor (akhir bulan), jadi stok sistem tengah "
                                   "bulan bisa lebih tinggi dari fisik. Analisis penjualan dan forecast memakai order_date")})
    status.append({"kanal": "Stok (restok/retur/pemecahan/rakit)", "periode_mulai": stok_mk_clean["tanggal"].min(),
                   "data_complete_until": stok_mk_clean["tanggal"].max(), "catatan": "pencatatan gudang"})
    if not marketplace_metrics.empty:
        status.append({"kanal": "Metrik marketplace", "periode_mulai": marketplace_metrics["periode_mulai"].min(),
                       "data_complete_until": marketplace_metrics["periode_akhir"].max(), "catatan": "metrik bulanan dari dashboard platform"})
    data_status = pd.DataFrame(status)
    data_status


    # ---- Original notebook cell 337: preserved business rules ----
    riwayat_offline_final = riwayat_harga(offline_clean.assign(status_cocok="cocok", alasan_ditolak=None)[offline_clean["sku_inferred"] == False],
                                          "tanggal", "harga_satuan", "jual_offline")
    riwayat_online_final = riwayat_harga(online_clean.assign(status_cocok="cocok", alasan_ditolak=None)[online_clean["sku_inferred"] == False],
                                         "order_date", "harga", "jual_online")
    restok_berharga = stok_mk_clean[stok_mk_clean["jenis"] == "RESTOCK_IN"].assign(status_cocok="cocok", alasan_ditolak=None)
    riwayat_beli_final = riwayat_harga(restok_berharga, "tanggal", "harga_beli_per_satuan_stok", "beli")
    riwayat_terisi = [frame for frame in [riwayat_offline_final, riwayat_online_final, riwayat_beli_final] if not frame.empty]
    product_price_history = pd.concat(riwayat_terisi, ignore_index=True) if riwayat_terisi else riwayat_offline_final.copy()
    print(product_price_history.groupby("jenis_harga").agg(sku=("sku", "nunique"), baris=("sku", "size")))
    contoh = product_price_history[(product_price_history["jenis_harga"] == "jual_offline") & (product_price_history["sku"] == "EMKAPE1")]
    contoh.groupby(contoh["bulan"].dt.year)["harga"].median()      # harga jual Emkape 1 kg naik per tahun


    # ---- Original notebook cell 339: preserved business rules ----
    restok_bersupplier = stok_mk_clean[(stok_mk_clean["jenis"] == "RESTOCK_IN") & stok_mk_clean["supplier"].notna()]
    restok_bersupplier = restok_bersupplier.assign(kelompok_induk=restok_bersupplier["sku"].map(info["kelompok_induk"]))
    supplier_sku = restok_bersupplier.groupby("sku")["supplier"].agg(lambda s: s.value_counts().index[0])
    supplier_kelompok = restok_bersupplier.groupby("kelompok_induk")["supplier"].agg(lambda s: s.value_counts().index[0])

    products_final = products.copy()
    products_final["supplier_utama"] = products_final["kelompok_induk"].map(supplier_kelompok)
    print("SKU tanpa supplier: per SKU =", (~products["sku"].isin(supplier_sku.index)).sum(),
          "| per kelompok induk =", products_final["supplier_utama"].isna().sum())
    print("Masih tanpa supplier:", products_final.loc[products_final["supplier_utama"].isna(), "sku"].tolist())
    products_final["supplier_utama"].value_counts()


    # ---- Original notebook cell 341: preserved business rules ----
    sku_master = set(products_final["sku"])
    tabel_ber_sku = {"transaction_items": transaction_items, "online_item_financials": online_item_financials,
                     "stock_movements": stock_movements, "stock_opname": stock_opname, "marketplace_metrics": marketplace_metrics,
                     "product_price_history": product_price_history}
    hasil_validasi = []

    def periksa(nama, lolos):
        hasil_validasi.append({"aturan": nama, "lolos": bool(lolos)})
        assert lolos, nama

    # 1. Semua SKU ada di master
    for nama, df in tabel_ber_sku.items():
        periksa(f"SKU {nama} ada di master", df["sku"].isin(sku_master).all())
    periksa("SKU paket di bundle_components ada di master", bundle_components[["sku_paket", "sku_komponen"]].isin(sku_master).all().all())

    # 2. Tidak ada nilai kosong di kolom inti
    kolom_inti = {"transaction_items": ["item_id", "transaction_id", "kanal", "tanggal", "sku", "qty", "revenue"],
                  "stock_movements": ["movement_id", "tanggal", "sku", "jenis", "qty"],
                  "stock_opname": ["tanggal", "sku", "stok_fisik"],
                  "online_item_financials": ["netto", "komisi_platform", "laba_kotor", "laba_bersih"],
                  "marketplace_metrics": ["periode", "kanal", "sku", "impresi", "klik", "pesanan"]}
    for nama, kolom in kolom_inti.items():
        periksa(f"{nama}: kolom inti tidak kosong", tabel_ber_sku[nama][kolom].notna().all().all())

    # 3. Rumus netto dan laba online
    f = online_item_financials
    periksa("netto = bruto - diskon - diskon platform", ((f["bruto"] - f["rp_diskon"] - f["rp_diskon_platform"] - f["netto"]).abs() <= 1).all())
    periksa("laba kotor = netto - program ongkir - komisi - affiliator",
            ((f["netto"] - f["biaya_program_ongkir"] - f["komisi_platform"] - f["komisi_affiliator"] - f["laba_kotor"]).abs() <= 1).all())
    periksa("laba bersih = laba kotor - kulakan - packing", ((f["laba_kotor"] - f["hpp_total"] - f["biaya_packing"] - f["laba_bersih"]).abs() <= 1).all())

    # 4. Panjang nomor pesanan per kanal
    PANJANG_NO_ORDER = {"Shopee": 14, "Tokopedia": 26, "TikTok Shop": 18}
    for kanal, panjang in PANJANG_NO_ORDER.items():
        periksa(f"nomor pesanan {kanal} = {panjang} karakter", (online_clean.loc[online_clean["kanal"] == kanal, "no_order"].str.len() == panjang).all())

    # 5. Nama kanal baku di semua tabel
    for nama, seri in {"transaction_items": transaction_items["kanal"], "online_item_financials": online_item_financials["kanal"],
                       "marketplace_metrics": marketplace_metrics["kanal"], "data_status (kanal penjualan)": data_status.loc[data_status["kanal"].isin(KANAL_BAKU), "kanal"]}.items():
        periksa(f"kanal baku di {nama}", seri.isin(KANAL_BAKU).all())

    # 6. Lain-lain
    periksa("item_id unik", transaction_items["item_id"].is_unique)
    periksa("SKU induk 50 kg tidak terjual", ~transaction_items["sku"].isin(SKU_INDUK_TIDAK_DIJUAL).any())
    periksa("qty transaksi positif", (transaction_items["qty"] > 0).all())
    periksa("periode-kanal-SKU di metrik unik", ~marketplace_metrics.duplicated(subset=["periode", "kanal", "sku"]).any())
    periksa("stok sistem = fisik di setiap opname setelah ADJUSTMENT", ((cek["saldo"] - cek["stok_fisik"]).abs() <= 1e-6).all())
    pd.DataFrame(hasil_validasi)


    # ---- Original notebook cell 343: preserved business rules ----
    # penjualan_ambigu: offline (dari bagian 5.5) + online jika ada baris dengan alasan yang sama
    on_ambigu = online[online["alasan_ditolak"].fillna("").str.startswith("nama dipakai beberapa SKU")]
    if len(on_ambigu):
        penjualan_ambigu = pd.concat([penjualan_ambigu, pd.DataFrame({
            "tanggal": on_ambigu["order_date"], "bulan": on_ambigu["order_date"].dt.strftime("%Y-%m"), "kanal": on_ambigu["kanal"],
            "teks_asli": on_ambigu["teks_sku_asli"], "qty": on_ambigu["qty"], "subtotal": on_ambigu["netto"],
            "sku_kandidat": on_ambigu["kandidat"].map(lambda k: ", ".join(sorted(k))), "alasan": on_ambigu["alasan_ditolak"],
            "berkas": on_ambigu["berkas"], "baris_excel": on_ambigu["baris_excel"]})], ignore_index=True)
    print("penjualan_ambigu:", len(penjualan_ambigu), "baris | per kanal:", penjualan_ambigu["kanal"].value_counts().to_dict())

    tabel_akhir = {
        "channels": channels,
        "products": products_final,
        "bundle_components": bundle_components,
        "suppliers": suppliers,
        "transactions": transactions,
        "transaction_items": transaction_items,
        "online_item_financials": online_item_financials,
        "stock_movements": stock_movements,
        "stock_opname": stock_opname,
        "marketplace_metrics": marketplace_metrics,
        "product_price_history": product_price_history,
        "data_status": data_status,
        "penjualan_ambigu": penjualan_ambigu,
        "product_mapping": product_mapping,
        "laporan_ditolak": laporan_ditolak_semua,
        "duplikat_per_berkas": duplikat_per_berkas,
        "change_log": change_log,
    }
    tabel_summary = pd.DataFrame([{"tabel": k, "baris": len(v), "kolom": v.shape[1]} for k, v in tabel_akhir.items()])


    # Build stage summaries from the exact clean/rejected frames generated above.
    stage_defs = {
        "offline": (n_masuk_offline, offline_clean, offline_ditolak),
        "online": (n_masuk_online, online_clean, online_ditolak),
        "stok_masuk_keluar": (n_masuk_stok_mk, stok_mk_clean, stok_mk_ditolak),
        "pemecahan": (n_masuk_pemecahan, pemecahan_clean, pemecahan_ditolak),
        "rakit_paket": (n_masuk_rakit, rakit_clean, rakit_ditolak),
        "opname": (n_masuk_opname, opname_clean, opname_ditolak),
        "metrik_marketplace": (n_masuk_metrik, marketplace_metrics, metrik_ditolak),
    }
    stage_rows = []
    for stage, (received, clean, rejected) in stage_defs.items():
        stage_log = logger.for_stage(stage)
        actions = stage_log["tindakan"].fillna("")
        fixed = stage_log[actions.str.startswith("diperbaiki")][["berkas", "baris_excel"]].drop_duplicates()
        dropped = int(actions.str.startswith("dibuang").sum())
        stage_rows.append({"tahap": stage, "baris_masuk": received, "baris_bersih": len(clean),
                           "baris_ditolak": len(rejected), "baris_dibuang": dropped,
                           "baris_diperbaiki": len(fixed),
                           "persen_bersih": round(len(clean) / received * 100, 1) if received else 0.0,
                           "seimbang": received == len(clean) + len(rejected) + dropped})
    stage_summary = pd.DataFrame(stage_rows)

    validations = pd.DataFrame(hasil_validasi)
    if not validations.empty and not validations["lolos"].all():
        failed = validations.loc[~validations["lolos"], "aturan"].tolist()
        raise AssertionError("Validasi pipeline gagal: " + "; ".join(failed))

    baseline_comparison = compare_to_baseline(tabel_akhir, baseline_path) if baseline_path.is_dir() else pd.DataFrame(
        columns=["tabel", "status", "baris_generated", "baris_baseline", "kolom_sama", "isi_identik"]
    )
    _write_outputs(tabel_akhir, validations, stage_summary, baseline_comparison, output_path)

    if verbose:
        print("\\nRingkasan tabel:")
        print(tabel_summary.to_string(index=False))
        print("\\nValidasi:", int(validations["lolos"].sum()), "/", len(validations), "lulus")
        if not baseline_comparison.empty:
            print("Baseline identik:", int((baseline_comparison["status"] == "identik").sum()), "/", len(baseline_comparison))
        print("Output kandidat:", output_path)

    return PipelineResult(
        tables=tabel_akhir,
        validations=validations,
        stage_summary=stage_summary,
        baseline_comparison=baseline_comparison,
        output_dir=output_path,
        interim_dir=interim_path,
    )
