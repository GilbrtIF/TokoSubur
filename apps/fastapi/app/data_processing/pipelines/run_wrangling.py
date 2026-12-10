"""Command-line entry point for the complete Tokosubur wrangling pipeline."""

from __future__ import annotations

import argparse
import contextlib
import io
import sys
from pathlib import Path

from app.data_processing.core.config import DataPaths
from app.data_processing.pipelines.wrangling_pipeline import run_wrangling_pipeline


def build_parser() -> argparse.ArgumentParser:
    paths = DataPaths.from_environment()
    parser = argparse.ArgumentParser(
        description="Jalankan data wrangling Tokosubur dan tulis output ke processed_candidate."
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=paths.data_root,
        help="Direktori yang berisi raw/, interim/, dan processed/ (default: konfigurasi environment).",
    )
    parser.add_argument("--output-dir", type=Path, default=None, help="Default: <data-dir>/processed_candidate.")
    parser.add_argument("--interim-dir", type=Path, default=None, help="Default: <data-dir>/interim.")
    parser.add_argument("--baseline-dir", type=Path, default=None, help="Default: <data-dir>/processed.")
    parser.add_argument("--saved-mapping", type=Path, default=None, help="CSV mapping manual yang sudah disetujui.")
    parser.add_argument("--quiet", action="store_true", help="Sembunyikan log detail notebook.")
    parser.add_argument(
        "--strict-baseline",
        action="store_true",
        help="Keluar dengan status gagal jika ada tabel tidak identik dengan baseline.",
    )
    parser.add_argument(
        "--allow-overwrite-baseline",
        action="store_true",
        help="Izinkan output-dir sama dengan baseline-dir. Gunakan hanya setelah backup.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    output_stream = io.StringIO()
    try:
        redirect = contextlib.redirect_stdout(output_stream) if args.quiet else contextlib.nullcontext()
        with redirect:
            result = run_wrangling_pipeline(
                args.data_dir,
                output_dir=args.output_dir,
                interim_dir=args.interim_dir,
                baseline_dir=args.baseline_dir,
                saved_mapping_path=args.saved_mapping,
                allow_overwrite_baseline=args.allow_overwrite_baseline,
                verbose=not args.quiet,
            )
        print(f"Selesai: {len(result.tables)} tabel dihasilkan.")
        print(f"Output: {result.output_dir}")
        print(f"Validasi: {int(result.validations['lolos'].sum())}/{len(result.validations)} lulus.")
        if not result.baseline_comparison.empty:
            identical = int((result.baseline_comparison["status"] == "identik").sum())
            print(f"Baseline identik: {identical}/{len(result.baseline_comparison)} tabel.")
            different = result.baseline_comparison[
                result.baseline_comparison["status"].isin(["berbeda", "baseline_missing"])
            ]
            if not different.empty:
                print("Tabel yang belum identik:")
                print(different[["tabel", "status", "baris_generated", "baris_baseline"]].to_string(index=False))
            if args.strict_baseline and not different.empty:
                return 2
        else:
            print("Baseline tidak ditemukan; perbandingan historis belum dijalankan.")
        return 0
    except Exception as exc:  # noqa: BLE001 - CLI boundary prints actionable context.
        print(f"Gagal menjalankan pipeline: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
