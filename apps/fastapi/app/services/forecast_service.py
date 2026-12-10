from __future__ import annotations

import calendar
import csv
import hashlib
import io
import json
import math
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np

from app.config import Settings, get_settings
from app.models.forecast_schema import (
    BackendForecastPayloadItem,
    DailySalesRecord,
    InventoryRecommendation,
    ModelEvaluationMetrics,
    ModelInfoResponse,
    PredictResponse,
    SkuForecastItem,
    VerifyModelResponse,
)

WIB_TZ = timezone(timedelta(hours=7))


class ForecastInputError(ValueError):
    """Kesalahan validasi input CSV/JSON atau parameter tanggal."""


class ModelNotReadyError(RuntimeError):
    """Model ONNX belum berhasil dimuat."""


def parse_iso_date(date_str: str) -> date:
    clean = str(date_str or "").strip()
    try:
        return date.fromisoformat(clean[:10])
    except ValueError as exc:
        raise ForecastInputError(
            f"Format tanggal wajib YYYY-MM-DD, diterima: '{date_str}'"
        ) from exc


def last_day_of_month(year: int, month: int) -> int:
    return calendar.monthrange(year, month)[1]


def next_month_bounds(cutoff_dt: date) -> tuple[str, int, date, date]:
    """
    Validasi cutoff adalah hari terakhir bulan kalender, lalu kembalikan
    (target_month_str, days_in_target_month, target_start_date, target_end_date).
    """
    expected_last_day = last_day_of_month(cutoff_dt.year, cutoff_dt.month)
    if cutoff_dt.day != expected_last_day:
        expected_iso = date(cutoff_dt.year, cutoff_dt.month, expected_last_day).isoformat()
        raise ForecastInputError(
            f"Cutoff bulanan wajib akhir bulan lengkap (diterima {cutoff_dt.isoformat()}, "
            f"akhir bulan adalah {expected_iso})."
        )

    if cutoff_dt.month == 12:
        next_year, next_month = cutoff_dt.year + 1, 1
    else:
        next_year, next_month = cutoff_dt.year, cutoff_dt.month + 1

    target_days = last_day_of_month(next_year, next_month)
    start_dt = date(next_year, next_month, 1)
    end_dt = date(next_year, next_month, target_days)
    target_month = f"{next_year:04d}-{next_month:02d}"
    return target_month, target_days, start_dt, end_dt


def resolve_auto_cutoff(cutoff_str: str | None, max_data_date: date | None) -> date:
    """
    Tentukan tanggal cutoff akhir bulan lengkap:
    - Jika cutoff_str diisi eksplisit, validasi bahwa tanggal tersebut adalah akhir bulan.
    - Jika kosong dan max_data_date sudah jatuh di akhir bulan, gunakan max_data_date.
    - Jika max_data_date berada di tengah bulan, mundur ke akhir bulan penuh sebelumnya
      sesuai syarat model N-HiTS (required_cutoff = last_calendar_day_of_complete_month).
    """
    if cutoff_str:
        dt = parse_iso_date(cutoff_str)
        next_month_bounds(dt)
        return dt

    if max_data_date is None:
        today_wib = datetime.now(WIB_TZ).date()
        first_this_month = date(today_wib.year, today_wib.month, 1)
        return first_this_month - timedelta(days=1)

    end_of_max_month = last_day_of_month(max_data_date.year, max_data_date.month)
    if max_data_date.day == end_of_max_month:
        return max_data_date

    first_of_max_month = date(max_data_date.year, max_data_date.month, 1)
    return first_of_max_month - timedelta(days=1)


def compute_calendar_row(dt: date) -> list[float]:
    """
    Fitur kalender identik 100% dengan fungsi training Python N-HiTS:
    [dow_sin, dow_cos, is_weekend, dom_sin, dom_cos] dalam presisi float32.
    """
    dow = dt.weekday()  # Senin=0 .. Sabtu=5, Minggu=6 (identik dengan pandas dt.dayofweek)
    dow_sin = float(np.float32(math.sin((2.0 * math.pi * dow) / 7.0)))
    dow_cos = float(np.float32(math.cos((2.0 * math.pi * dow) / 7.0)))
    is_weekend = 1.0 if dow >= 5 else 0.0

    days_in_m = last_day_of_month(dt.year, dt.month)
    phase = (dt.day - 1) / days_in_m
    dom_sin = float(np.float32(math.sin(2.0 * math.pi * phase)))
    dom_cos = float(np.float32(math.cos(2.0 * math.pi * phase)))
    return [dow_sin, dow_cos, is_weekend, dom_sin, dom_cos]


def compute_calendar_matrix(dates: list[date]) -> np.ndarray:
    return np.asarray([compute_calendar_row(dt) for dt in dates], dtype=np.float32)


def compute_rolling_months_needed(cutoff_dt: date, min_end_date: date) -> int:
    """Hitung berapa bulan rolling yang diperlukan agar prediksi mencapai >= min_end_date."""
    months = 1
    cursor = cutoff_dt
    while months < 12:
        _, _, _, end_dt = next_month_bounds(cursor)
        if end_dt >= min_end_date:
            return months
        cursor = end_dt
        months += 1
    return months


class NHitsForecastService:
    """Service utama untuk memuat nhits.onnx dan menjalankan prediksi stok Toko Subur."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self._session: Any = None
        self._config: dict[str, Any] | None = None
        self._manifest: dict[str, Any] = {}
        self._metrics: ModelEvaluationMetrics = ModelEvaluationMetrics()
        self._sha256_verified: bool = False
        self._load_error: str | None = None

    def load(self) -> None:
        if self._session is not None and self._config is not None:
            return

        model_path = self.settings.onnx_model_path
        config_path = self.settings.onnx_config_path

        if not model_path.exists():
            self._load_error = f"Berkas model ONNX tidak ditemukan di {model_path}"
            raise ModelNotReadyError(self._load_error)
        if not config_path.exists():
            self._load_error = f"Berkas konfigurasi ONNX tidak ditemukan di {config_path}"
            raise ModelNotReadyError(self._load_error)

        try:
            import onnxruntime as ort
        except ImportError as exc:
            self._load_error = "Package 'onnxruntime' belum terpasang di environment Python."
            raise ModelNotReadyError(self._load_error) from exc

        raw_cfg = json.loads(config_path.read_text(encoding="utf-8"))
        actual_sha = hashlib.sha256(model_path.read_bytes()).hexdigest()
        expected_sha = raw_cfg.get("model_sha256")
        self._sha256_verified = bool(expected_sha and actual_sha == expected_sha)

        session_options = ort.SessionOptions()
        session_options.intra_op_num_threads = 2
        self._session = ort.InferenceSession(
            str(model_path),
            sess_options=session_options,
            providers=["CPUExecutionProvider"],
        )
        self._config = raw_cfg
        self._manifest = self._load_json_if_exists(self.settings.model_manifest_path)
        self._metrics = self._load_evaluation_metrics()
        self._load_error = None

    @staticmethod
    def _load_json_if_exists(path: Path) -> dict[str, Any]:
        if path.exists():
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                return {}
        return {}

    def _load_evaluation_metrics(self) -> ModelEvaluationMetrics:
        wape: float | None = None
        rmse: float | None = None
        mae: float | None = None

        csv_path = self.settings.metrics_csv_path
        if csv_path.exists():
            with csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
                reader = csv.DictReader(fh)
                for row in reader:
                    if row.get("model") == "NHITS_selected":
                        wape = round(float(row["WAPE_pct"]), 2)
                        rmse = round(float(row["RMSE"]), 2)
                        mae = round(float(row["MAE"]), 2)
                        break

        split_data = self._load_json_if_exists(self.settings.split_json_path)
        train_mulai = str(self._manifest.get("train_start", split_data.get("train_start", "2023-11-01")))[:10]
        train_selesai = str(self._manifest.get("final_fit_end", self._config.get("final_fit_end", "2026-10-31")))[:10]

        test_months = split_data.get("test_months") or []
        if test_months:
            first_m = str(test_months[0])
            last_m = str(test_months[-1])
            y_end, m_end = map(int, last_m.split("-"))
            test_mulai = f"{first_m}-01"
            test_selesai = f"{y_end:04d}-{m_end:02d}-{last_day_of_month(y_end, m_end):02d}"
        else:
            test_mulai = "2026-08-01"
            test_selesai = "2026-10-31"

        akurasi = round(max(100.0 - wape, 0.0), 2) if wape is not None else None
        return ModelEvaluationMetrics(
            wape=wape,
            mape=None,
            rmse=rmse,
            mae=mae,
            estimasi_akurasi_persen=akurasi,
            train_mulai=train_mulai,
            train_selesai=train_selesai,
            test_mulai=test_mulai,
            test_selesai=test_selesai,
        )

    @property
    def is_loaded(self) -> bool:
        return self._session is not None and self._config is not None

    def ensure_loaded(self) -> dict[str, Any]:
        if not self.is_loaded:
            self.load()
        assert self._config is not None
        return self._config

    def get_model_info(self) -> ModelInfoResponse:
        cfg = self.ensure_loaded()
        return ModelInfoResponse(
            loaded=True,
            runtime="python-onnxruntime",
            nama_model="N-HiTS",
            versi_model=str(cfg.get("model_name", "V3_Adam_joint_L56")),
            model_file=str(cfg.get("model_file", "nhits.onnx")),
            sha256_verified=self._sha256_verified,
            input_size_days=int(cfg["input_size_days"]),
            horizon_days=int(cfg["horizon_days"]),
            sku_count=len(cfg["series_ids"]),
            calendar_columns=list(cfg["calendar_columns"]),
            default_safety_buffer_pct=float(
                cfg.get("postprocessing", {}).get("default_safety_stock_buffer_pct", 0.15)
            ),
            final_fit_end=cfg.get("final_fit_end"),
            metrics=self._metrics,
            backend_api_url=self.settings.backend_api_url,
            service_key_configured=bool(self.settings.service_api_key),
        )

    def verify_against_fixture(self) -> VerifyModelResponse:
        """Uji regresi numerik nhits.onnx terhadap onnx_test_fixture.json (output asli PyTorch)."""
        self.ensure_loaded()
        fixture_path = self.settings.onnx_fixture_path
        if not fixture_path.exists():
            raise ModelNotReadyError(f"Berkas fixture uji tidak ditemukan di {fixture_path}")

        fixture = json.loads(fixture_path.read_text(encoding="utf-8"))
        all_dates = [parse_iso_date(d) for d in [*fixture["hist_dates"], *fixture["future_dates"]]]
        input_len = len(fixture["hist_dates"])
        horizon_len = len(fixture["future_dates"])
        batch_size = len(fixture["skus"])

        py_cal = compute_calendar_matrix(all_dates)
        ref_cal = np.asarray(fixture["futr_exog_single_series"], dtype=np.float32)
        max_cal_diff = float(np.max(np.abs(py_cal - ref_cal)))

        insample = np.asarray(fixture["insample_y"], dtype=np.float32)
        futr = np.broadcast_to(py_cal, (batch_size, input_len + horizon_len, py_cal.shape[1])).copy()

        outputs = self._session.run(
            ["forecast_raw"],
            {"insample_y": insample, "futr_exog": futr},
        )
        preds = np.asarray(outputs[0], dtype=np.float32)
        ref_daily = np.asarray(fixture["expected_forecast_raw_31d"], dtype=np.float32)
        max_daily_diff = float(np.max(np.abs(preds - ref_daily)))

        target_days = int(fixture["days_in_target_month"])
        monthly_preds = np.sum(np.maximum(0.0, preds[:, :target_days]), axis=1)
        ref_monthly = np.asarray(fixture["expected_monthly_prediction"], dtype=np.float32)
        max_monthly_diff = float(np.max(np.abs(monthly_preds - ref_monthly)))

        passed = max_cal_diff <= 1e-5 and max_daily_diff <= 1e-4 and max_monthly_diff <= 1e-3
        return VerifyModelResponse(
            passed=passed,
            cutoff=str(fixture["cutoff"]),
            forecast_month=str(fixture["forecast_month"]),
            sku_count=batch_size,
            max_calendar_diff=max_cal_diff,
            max_daily_diff=max_daily_diff,
            max_monthly_diff=max_monthly_diff,
            message=(
                f"Verifikasi ONNX vs PyTorch LULUS ({batch_size} SKU)."
                if passed
                else "Verifikasi melampaui toleransi numerik."
            ),
        )

    def parse_csv_to_daily_map(
        self, csv_text: str
    ) -> tuple[dict[tuple[str, str], float], date | None, date | None, int, set[str], set[str]]:
        """
        Parse CSV dari:
        1) GET /api/forecasts/training-dataset (tanggal, kanal, sku, qty, revenue, is_stockout)
        2) CSV item transaksi (item_id, kanal, tanggal, sku, qty)
        3) CSV panel harian DS (unique_id, ds, y)

        Mengembalikan:
        (daily_map, min_date, max_date, row_count, known_skus_seen, ignored_unknown_skus)
        """
        cfg = self.ensure_loaded()
        allowed_skus = set(cfg["series_ids"])

        clean_text = csv_text.lstrip("\ufeff")
        reader = csv.DictReader(io.StringIO(clean_text))
        if not reader.fieldnames:
            raise ForecastInputError("Berkas CSV kosong atau tidak memiliki header.")

        headers = {h.strip(): h for h in reader.fieldnames if h}
        is_daily_panel = {"unique_id", "ds", "y"}.issubset(headers.keys())
        is_sales_table = {"tanggal", "sku", "qty"}.issubset(headers.keys())

        if not is_daily_panel and not is_sales_table:
            raise ForecastInputError(
                "Format kolom CSV tidak dikenali. Gunakan kolom (tanggal, sku, qty) "
                "seperti /api/forecasts/training-dataset atau panel (unique_id, ds, y)."
            )

        sku_col = headers["unique_id"] if is_daily_panel else headers["sku"]
        date_col = headers["ds"] if is_daily_panel else headers["tanggal"]
        qty_col = headers["y"] if is_daily_panel else headers["qty"]

        daily_map: dict[tuple[str, str], float] = {}
        min_dt: date | None = None
        max_dt: date | None = None
        row_count = 0
        known_skus_seen: set[str] = set()
        unknown_skus: set[str] = set()

        for idx, row in enumerate(reader, start=2):
            raw_sku = (row.get(sku_col) or "").strip().upper()
            raw_date = (row.get(date_col) or "").strip()
            raw_qty = (row.get(qty_col) or "").strip()

            if not raw_sku and not raw_date:
                continue

            row_count += 1
            dt = parse_iso_date(raw_date)
            try:
                qty_val = float(raw_qty)
            except ValueError as exc:
                raise ForecastInputError(f"Baris {idx}: nilai qty tidak valid ('{raw_qty}').") from exc

            if not math.isfinite(qty_val) or qty_val < 0:
                raise ForecastInputError(f"Baris {idx}: nilai qty wajib >= 0 (diterima {qty_val}).")

            if raw_sku not in allowed_skus:
                unknown_skus.add(raw_sku)
                continue

            known_skus_seen.add(raw_sku)
            date_iso = dt.isoformat()
            key = (raw_sku, date_iso)
            daily_map[key] = daily_map.get(key, 0.0) + qty_val

            if min_dt is None or dt < min_dt:
                min_dt = dt
            if max_dt is None or dt > max_dt:
                max_dt = dt

        if row_count == 0:
            raise ForecastInputError("Berkas CSV tidak memiliki baris data.")

        return daily_map, min_dt, max_dt, row_count, known_skus_seen, unknown_skus

    def parse_records_to_daily_map(
        self, records: list[DailySalesRecord]
    ) -> tuple[dict[tuple[str, str], float], date | None, date | None, set[str], set[str]]:
        cfg = self.ensure_loaded()
        allowed_skus = set(cfg["series_ids"])

        daily_map: dict[tuple[str, str], float] = {}
        min_dt: date | None = None
        max_dt: date | None = None
        known_skus_seen: set[str] = set()
        unknown_skus: set[str] = set()

        for rec in records:
            sku = rec.sku.strip().upper()
            dt = parse_iso_date(rec.tanggal)
            if sku not in allowed_skus:
                unknown_skus.add(sku)
                continue

            known_skus_seen.add(sku)
            d_iso = dt.isoformat()
            daily_map[(sku, d_iso)] = daily_map.get((sku, d_iso), 0.0) + float(rec.qty)
            if min_dt is None or dt < min_dt:
                min_dt = dt
            if max_dt is None or dt > max_dt:
                max_dt = dt

        return daily_map, min_dt, max_dt, known_skus_seen, unknown_skus

    def run_forecast(
        self,
        daily_map: dict[tuple[str, str], float],
        *,
        cutoff_dt: date,
        rolling_months: int = 1,
        safety_buffer_pct: float | None = None,
        current_stock_map: dict[str, float] | None = None,
        filter_skus: set[str] | None = None,
        include_daily_series: bool = True,
        ignored_unknown_skus: set[str] | None = None,
    ) -> tuple[PredictResponse, list[BackendForecastPayloadItem]]:
        """
        Jalankan inferensi N-HiTS untuk seluruh 186 SKU secara simultan (single atau rolling multi-bulan).
        Mengembalikan:
        - PredictResponse lengkap (untuk endpoint /predict & /predict-csv)
        - Daftar BackendForecastPayloadItem siap kirim ke POST /api/forecasts/runs
        """
        cfg = self.ensure_loaded()
        input_len = int(cfg["input_size_days"])
        horizon_len = int(cfg["horizon_days"])
        series_ids: list[str] = list(cfg["series_ids"])
        num_skus = len(series_ids)
        products_map: dict[str, str] = cfg.get("products", {})
        min_active_days = int(cfg.get("min_active_days_flag", 14))

        buffer_pct = (
            float(safety_buffer_pct)
            if safety_buffer_pct is not None
            else float(cfg.get("postprocessing", {}).get("default_safety_stock_buffer_pct", 0.15))
        )
        stock_map = {k.upper(): float(v) for k, v in (current_stock_map or {}).items()}
        normalized_filter = {s.strip().upper() for s in filter_skus} if filter_skus else None

        # Salinan peta harian untuk autoregressive rolling antar bulan
        working_map = dict(daily_map)

        # Statistik 56 hari historis asli sebelum cutoff awal
        initial_hist_dates = [
            cutoff_dt - timedelta(days=offset) for offset in range(input_len - 1, -1, -1)
        ]
        prev_month_prefix = cutoff_dt.isoformat()[:7]
        sku_initial_stats: dict[str, dict[str, Any]] = {}

        for sku in series_ids:
            active_days_56 = 0
            prev_month_units = 0.0
            recent_daily = []
            for d_obj in initial_hist_dates:
                d_str = d_obj.isoformat()
                val = float(working_map.get((sku, d_str), 0.0))
                if val > 0:
                    active_days_56 += 1
                if d_str.startswith(prev_month_prefix):
                    prev_month_units += val
                if include_daily_series:
                    recent_daily.append({"date": d_str, "actual": round(val, 4)})

            sku_initial_stats[sku] = {
                "active_days_56": active_days_56,
                "prev_month_units": round(prev_month_units, 4),
                "recent_daily": recent_daily,
            }

        # Akumulator hasil per SKU lintas bulan rolling
        per_sku_daily: dict[str, list[dict[str, Any]]] = {sku: [] for sku in series_ids}
        per_sku_month_sums: dict[str, list[float]] = {sku: [] for sku in series_ids}
        per_sku_neg_clipped: dict[str, int] = {sku: 0 for sku in series_ids}

        forecast_months: list[str] = []
        cursor_cutoff = cutoff_dt
        overall_start: date | None = None
        overall_end: date | None = None

        for _ in range(max(1, rolling_months)):
            target_month, target_days, start_dt, end_dt = next_month_bounds(cursor_cutoff)
            forecast_months.append(target_month)
            if overall_start is None:
                overall_start = start_dt
            overall_end = end_dt

            hist_dates = [
                cursor_cutoff - timedelta(days=offset) for offset in range(input_len - 1, -1, -1)
            ]
            future_dates = [cursor_cutoff + timedelta(days=step) for step in range(1, horizon_len + 1)]
            all_dates = [*hist_dates, *future_dates]

            cal_single = compute_calendar_matrix(all_dates)  # [L + H, 5]
            futr_tensor = np.broadcast_to(
                cal_single, (num_skus, input_len + horizon_len, cal_single.shape[1])
            ).copy()

            insample_tensor = np.zeros((num_skus, input_len), dtype=np.float32)
            for s_idx, sku in enumerate(series_ids):
                for t_idx, d_obj in enumerate(hist_dates):
                    insample_tensor[s_idx, t_idx] = np.float32(
                        working_map.get((sku, d_obj.isoformat()), 0.0)
                    )

            outputs = self._session.run(
                ["forecast_raw"],
                {"insample_y": insample_tensor, "futr_exog": futr_tensor},
            )
            raw_out = np.asarray(outputs[0], dtype=np.float32)  # [N, 31]

            for s_idx, sku in enumerate(series_ids):
                month_sum = 0.0
                cum_exact = 0.0
                prev_cum_2d = 0.0
                for d_idx in range(target_days):
                    f_date_str = future_dates[d_idx].isoformat()
                    raw_val = float(raw_out[s_idx, d_idx])
                    if raw_val < 0.0:
                        per_sku_neg_clipped[sku] += 1
                    clipped = max(0.0, raw_val)
                    month_sum += clipped

                    # Cumulative 2-decimal rounding per bulan agar SUM(qty_prediksi) di PostgreSQL
                    # NUMERIC(12,2) sama persis dengan round(monthly_sum, 2) tanpa kehilangan SKU slow-moving.
                    cum_exact += clipped
                    curr_cum_2d = round(cum_exact, 2)
                    pred_db_2d = max(0.0, round(curr_cum_2d - prev_cum_2d, 2))
                    prev_cum_2d = curr_cum_2d

                    lower_val = max(0.0, clipped * (1.0 - buffer_pct))
                    upper_val = clipped * (1.0 + buffer_pct)

                    per_sku_daily[sku].append(
                        {
                            "date": f_date_str,
                            "predicted": round(clipped, 4),
                            "predicted_db_2d": pred_db_2d,
                            "lower": round(lower_val, 4),
                            "upper": round(upper_val, 4),
                        }
                    )
                    # Isi working_map untuk rolling bulan berikutnya jika belum ada data aktual
                    if (sku, f_date_str) not in working_map:
                        working_map[(sku, f_date_str)] = clipped

                per_sku_month_sums[sku].append(month_sum)

            cursor_cutoff = end_dt

        assert overall_start is not None and overall_end is not None

        sku_items: list[SkuForecastItem] = []
        backend_items: list[BackendForecastPayloadItem] = []

        for sku in series_ids:
            if normalized_filter is not None and sku not in normalized_filter:
                continue

            product_name = products_map.get(sku, sku)
            init_stat = sku_initial_stats[sku]
            daily_points = per_sku_daily[sku]
            first_month_units = round(per_sku_month_sums[sku][0], 4)
            total_units = round(sum(per_sku_month_sums[sku]), 4)

            safety_stock = int(math.ceil(first_month_units * buffer_pct))
            target_stock = int(math.ceil(first_month_units)) + safety_stock
            curr_stock = float(stock_map.get(sku, 0.0))
            restock_qty = max(0, int(math.ceil(target_stock - curr_stock)))

            if restock_qty > 0 and first_month_units >= 20:
                priority = "TINGGI"
            elif restock_qty > 0:
                priority = "SEDANG"
            else:
                priority = "AMAN"

            active_days_56 = init_stat["active_days_56"]
            if active_days_56 == 0:
                history_status = "tanpa_penjualan_tercatat"
            elif active_days_56 < min_active_days:
                history_status = "riwayat_penjualan_jarang"
            else:
                history_status = "tersedia"

            narrative = (
                f"Prediksi {product_name} ({sku}) untuk {forecast_months[0]} adalah "
                f"{first_month_units:.2f} unit jual. Bulan {prev_month_prefix} mencatat "
                f"{init_stat['prev_month_units']:.0f} unit."
            )
            if history_status != "tersedia":
                narrative += (
                    f" Riwayat 56 hari terakhir memiliki {active_days_56} hari aktif, "
                    "sehingga rekomendasi stok disarankan ditinjau manual."
                )

            chart_daily = [
                {
                    "date": pt["date"],
                    "predicted": pt["predicted"],
                    "lower": pt["lower"],
                    "upper": pt["upper"],
                }
                for pt in daily_points
            ]

            sku_items.append(
                SkuForecastItem(
                    sku=sku,
                    product_name=product_name,
                    target_months=forecast_months,
                    predicted_units_first_month=first_month_units,
                    predicted_units_total=total_units,
                    previous_month_units=init_stat["prev_month_units"],
                    days_forecasted=len(daily_points),
                    negative_days_clipped=per_sku_neg_clipped[sku],
                    history_status=history_status,
                    inventory_recommendation=InventoryRecommendation(
                        safety_buffer_pct=buffer_pct,
                        safety_stock_units=safety_stock,
                        recommended_target_stock=target_stock,
                        current_stock_units=curr_stock,
                        recommended_restock_units=restock_qty,
                        priority=priority,
                    ),
                    narrative=narrative,
                    chart_series=(
                        {
                            "recent_actual_daily": init_stat["recent_daily"],
                            "forecast_daily": chart_daily,
                        }
                        if include_daily_series
                        else {"recent_actual_daily": [], "forecast_daily": []}
                    ),
                )
            )

            for pt in daily_points:
                pred_2d = float(pt["predicted_db_2d"])
                low_2d = min(round(max(0.0, pred_2d * (1.0 - buffer_pct)), 2), pred_2d)
                high_2d = max(round(pred_2d * (1.0 + buffer_pct), 2), pred_2d)
                backend_items.append(
                    BackendForecastPayloadItem(
                        sku=sku,
                        kanal=None,
                        periode=pt["date"],
                        granularitas="harian",
                        qtyPrediksi=pred_2d,
                        qtyBawah=low_2d,
                        qtyAtas=high_2d,
                    )
                )

        response = PredictResponse(
            schema_version=1,
            runtime="python-onnxruntime",
            nama_model="N-HiTS",
            versi_model=str(cfg.get("model_name", "V3_Adam_joint_L56")),
            history_cutoff=cutoff_dt.isoformat(),
            forecast_start=overall_start.isoformat(),
            forecast_end=overall_end.isoformat(),
            forecast_months=forecast_months,
            sku_count=len(sku_items),
            total_daily_rows=len(backend_items),
            ignored_unknown_skus=sorted(ignored_unknown_skus or set()),
            forecasts=sku_items,
        )
        return response, backend_items

    def build_backend_run_metadata(self) -> dict[str, Any]:
        cfg = self.ensure_loaded()
        m = self._metrics
        now_wib = datetime.now(WIB_TZ).isoformat(timespec="seconds")
        return {
            "namaModel": "N-HiTS",
            "versiModel": str(cfg.get("model_name", "V3_Adam_joint_L56"))[:30],
            "dilatihPada": now_wib,
            "trainMulai": m.train_mulai,
            "trainSelesai": m.train_selesai,
            "testMulai": m.test_mulai,
            "testSelesai": m.test_selesai,
            "wape": m.wape,
            "mape": m.mape,
            "rmse": m.rmse,
        }


forecast_service = NHitsForecastService()
