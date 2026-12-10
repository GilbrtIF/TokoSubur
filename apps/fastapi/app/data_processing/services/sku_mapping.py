"""SKU mapping and price-based variant selection ported from notebook K1-K3.

The mapper owns its indexes and saved mapping instead of reading notebook globals
(`kamus_kode`, `kamus_nama`, `mapping_tersimpan`, `target_benar`).
"""

from __future__ import annotations

import difflib
from dataclasses import dataclass, field
from typing import Any, Mapping

import numpy as np
import pandas as pd

from app.data_processing.core.parsing import is_empty, normalize_text, strip_listing_suffix

DEFAULT_TOLERANCE = 0.10
DEFAULT_LISTING_SUFFIXES = (
    " ready stock",
    " asli bergaransi",
    " original",
    " - murah",
)


def similarity_score(left: str, right: str) -> float:
    """Return the notebook's 0..1 similarity score, with and without spaces."""
    return round(
        max(
            difflib.SequenceMatcher(None, left, right).ratio(),
            difflib.SequenceMatcher(None, left.replace(" ", ""), right.replace(" ", "")).ratio(),
        ),
        2,
    )


def adjacent_transposition(left: str, right: str) -> bool:
    """True when two adjacent characters are swapped and everything else matches."""
    if len(left) != len(right) or left == right:
        return False
    differing = [index for index in range(len(left)) if left[index] != right[index]]
    return (
        len(differing) == 2
        and differing[1] == differing[0] + 1
        and left[differing[0]] == right[differing[1]]
        and left[differing[1]] == right[differing[0]]
    )


def one_edit_distance(left: str, right: str) -> bool:
    """True for one substitution, insertion, deletion, or adjacent transposition."""
    if left == right or abs(len(left) - len(right)) > 1:
        return False
    if len(left) == len(right):
        differences = sum(a != b for a, b in zip(left, right))
        return differences == 1 or adjacent_transposition(left, right)
    shorter, longer = (left, right) if len(left) < len(right) else (right, left)
    return any(longer[:index] + longer[index + 1 :] == shorter for index in range(len(longer)))


@dataclass(slots=True)
class SkuMapper:
    """Strict SKU mapper based on product master and an explicitly supplied mapping.

    ``products`` must contain ``sku`` and ``nama`` columns. Names can map to
    multiple SKUs; those cases are resolved only by price evidence.
    """

    products: pd.DataFrame
    saved_mapping: Mapping[str, str] = field(default_factory=dict)
    tolerance: float = DEFAULT_TOLERANCE
    listing_suffixes: tuple[str, ...] = DEFAULT_LISTING_SUFFIXES
    _sku_by_code: dict[str, str] = field(init=False, repr=False)
    _skus_by_name: dict[str, list[str]] = field(init=False, repr=False)
    _known_targets: dict[str, set[str]] = field(init=False, repr=False)
    _saved_mapping: dict[str, str] = field(init=False, repr=False)

    def __post_init__(self) -> None:
        required = {"sku", "nama"}
        missing = required.difference(self.products.columns)
        if missing:
            raise ValueError(f"products harus memiliki kolom {sorted(required)}; kurang: {sorted(missing)}")

        self._sku_by_code = {
            str(sku).upper(): str(sku)
            for sku in self.products["sku"].dropna().unique()
        }
        self._skus_by_name = {}
        for row in self.products[["sku", "nama"]].dropna(subset=["sku"]).itertuples(index=False):
            sku, name = str(row[0]), row[1]
            normalized_name = normalize_text(name)
            if normalized_name:
                self._skus_by_name.setdefault(normalized_name, []).append(sku)
        self._skus_by_name = {
            name: list(dict.fromkeys(skus)) for name, skus in self._skus_by_name.items()
        }

        self._known_targets = {
            name: set(skus) for name, skus in self._skus_by_name.items()
        }
        for sku in self._sku_by_code.values():
            self._known_targets.setdefault(sku.lower(), set()).add(sku)

        # Never accept saved mapping targets that do not resolve to a known SKU/name.
        safe_mapping: dict[str, str] = {}
        for raw_text, target_text in self.saved_mapping.items():
            key = normalize_text(raw_text)
            target = normalize_text(target_text)
            if not key or target not in self._known_targets:
                continue
            safe_mapping[key] = target
        self._saved_mapping = safe_mapping

    @property
    def code_index(self) -> dict[str, str]:
        return dict(self._sku_by_code)

    @property
    def name_index(self) -> dict[str, list[str]]:
        return {name: list(skus) for name, skus in self._skus_by_name.items()}

    def match_text(self, normalized_text: str, *, use_saved_mapping: bool = True) -> dict[str, Any]:
        """Apply K1 matching order: code, exact name, name prefix, saved mapping."""
        text = normalize_text(normalized_text)
        if text == "":
            return {"status": "tidak_dikenal", "aturan": "kosong", "kandidat": []}
        if text.upper() in self._sku_by_code:
            return {"status": "cocok", "aturan": "kode", "kandidat": [self._sku_by_code[text.upper()]]}
        if text in self._skus_by_name:
            skus = self._skus_by_name[text]
            return {
                "status": "cocok" if len(skus) == 1 else "ganda",
                "aturan": "nama",
                "kandidat": list(skus),
            }

        prefix_names = [name for name in sorted(self._skus_by_name) if name.startswith(text + " ")]
        if prefix_names:
            candidates = [sku for name in prefix_names for sku in self._skus_by_name[name]]
            return {
                "status": "cocok" if len(candidates) == 1 else "ganda",
                "aturan": "nama terpotong" if len(prefix_names) == 1 else "nama terpotong ambigu",
                "kandidat": candidates,
            }

        if use_saved_mapping and text in self._saved_mapping:
            result = self.match_text(self._saved_mapping[text], use_saved_mapping=False)
            return {**result, "aturan": "mapping tersimpan -> " + result["aturan"]}

        return {"status": "tidak_dikenal", "aturan": "tidak dikenal", "kandidat": []}

    def suggest_correct_text(self, text: str) -> tuple[str | None, str, float | None]:
        """Apply notebook K3 typo logic; return no suggestion when ambiguous."""
        normalized = normalize_text(text)
        compact = normalized.replace(" ", "")

        def close_by_one(candidate: str) -> bool:
            return one_edit_distance(normalized, candidate) or one_edit_distance(
                compact, candidate.replace(" ", "")
            )

        nearby = {candidate for candidate in self._known_targets if close_by_one(candidate)}
        target_groups = {frozenset(self._known_targets[candidate]) for candidate in nearby}
        if len(target_groups) > 1:
            skus = sorted({sku for candidate in nearby for sku in self._known_targets[candidate]})
            return None, "ambigu: satu langkah dari beberapa SKU (" + ", ".join(skus) + ")", None

        swaps = {
            candidate
            for candidate in nearby
            if adjacent_transposition(normalized, candidate)
            or adjacent_transposition(compact, candidate.replace(" ", ""))
        }
        if swaps:
            return sorted(swaps)[0], "tukar dua huruf bersebelahan (satu-satunya SKU berjarak satu langkah)", 1.0

        scores = sorted(
            ((similarity_score(normalized, candidate), candidate) for candidate in self._known_targets),
            reverse=True,
        )
        if not scores:
            return None, "tidak ada kandidat master", None
        best_score, best_text = scores[0]
        runner_up = next(
            (score for score, candidate in scores[1:] if not (self._known_targets[candidate] & self._known_targets[best_text])),
            0,
        )
        if best_score >= 0.80 and best_score - runner_up >= 0.10:
            return best_text, f"skor {best_score:.2f}, unggul {best_score - runner_up:.2f} dari SKU lain", best_score
        return (
            None,
            f"ambigu: skor {best_score:.2f}, unggul {best_score - runner_up:.2f} (perlu >= 0,80 dan >= 0,10)",
            None,
        )

    def map_dataframe(
        self,
        frame: pd.DataFrame,
        text_column: str,
        *,
        fallback_column: str | None = None,
        remove_listing_suffixes: bool = False,
    ) -> pd.DataFrame:
        """Map unique product text once and attach notebook-compatible result columns."""
        if text_column not in frame.columns:
            raise KeyError(f"Kolom sumber '{text_column}' tidak ditemukan.")
        if fallback_column and fallback_column not in frame.columns:
            raise KeyError(f"Kolom fallback '{fallback_column}' tidak ditemukan.")

        result = frame.copy()
        prepare = (
            (lambda series: series.map(lambda value: strip_listing_suffix(value, self.listing_suffixes)))
            if remove_listing_suffixes
            else (lambda series: series.map(normalize_text))
        )
        result["teks_sku_asli"] = result[text_column]
        result["teks_normal"] = prepare(result[text_column])
        lookup_texts = result["teks_normal"].dropna().unique().tolist()
        lookup = {text: self.match_text(text) for text in lookup_texts}
        result["dari_cadangan"] = False

        if fallback_column:
            fallback_text = prepare(result[fallback_column])
            for text in fallback_text.dropna().unique():
                if text not in lookup:
                    lookup[text] = self.match_text(text)
            primary_failed = result["teks_normal"].map(lambda text: lookup[text]["status"] != "cocok")
            fallback_ok = fallback_text.map(
                lambda text: lookup[text]["status"] in ("cocok", "ganda")
            ) | (result["teks_normal"] == "")
            use_fallback = primary_failed & fallback_ok
            result.loc[use_fallback, "teks_sku_asli"] = result.loc[use_fallback, fallback_column]
            result.loc[use_fallback, "teks_normal"] = fallback_text[use_fallback]
            result["dari_cadangan"] = use_fallback

        result["status_cocok"] = result["teks_normal"].map(lambda text: lookup[text]["status"])
        result["aturan_sku"] = result["teks_normal"].map(lambda text: lookup[text]["aturan"]) + np.where(
            result["dari_cadangan"], " (dari nama produk)", ""
        )
        result["kandidat"] = result["teks_normal"].map(lambda text: lookup[text]["kandidat"])
        result["sku"] = [
            candidates[0] if status == "cocok" else None
            for status, candidates in zip(result["status_cocok"], result["kandidat"])
        ]
        result["sku_inferred"] = False
        result["rincian_harga"] = None
        result["alasan_ditolak"] = result.get("alasan_ditolak", pd.Series(pd.NA, index=result.index))
        return result

    @staticmethod
    def build_price_history(
        frame: pd.DataFrame,
        *,
        date_column: str,
        price_column: str,
        price_type: str,
    ) -> pd.DataFrame:
        """Build monthly median prices from definite, non-rejected SKU matches."""
        required = {"status_cocok", "aturan_sku", "sku", "alasan_ditolak", date_column, price_column}
        missing = required.difference(frame.columns)
        if missing:
            raise ValueError(f"Kolom untuk membangun histori harga tidak tersedia: {sorted(missing)}")
        definite = (frame["status_cocok"] == "cocok") & ~frame["aturan_sku"].fillna("").str.startswith(
            "mapping tersimpan"
        )
        eligible = frame[
            definite
            & frame["alasan_ditolak"].isna()
            & frame[date_column].notna()
            & (frame[price_column] > 0)
        ].copy()
        if eligible.empty:
            return pd.DataFrame(columns=["jenis_harga", "sku", "bulan", "harga", "jumlah_transaksi"])
        eligible["bulan"] = eligible[date_column].dt.to_period("M").dt.to_timestamp()
        result = (
            eligible.groupby(["sku", "bulan"])[price_column]
            .agg(harga="median", jumlah_transaksi="size")
            .reset_index()
        )
        result.insert(0, "jenis_harga", price_type)
        return result

    @staticmethod
    def build_price_reference(history: pd.DataFrame) -> dict[str, pd.Series]:
        if history.empty:
            return {}
        return {
            str(sku): group.set_index("bulan")["harga"].sort_index()
            for sku, group in history.groupby("sku")
        }

    @staticmethod
    def reference_price(
        sku: str,
        transaction_date: Any,
        reference: Mapping[str, pd.Series],
        master_prices: Mapping[str, float],
    ) -> tuple[float, str]:
        series = reference.get(sku)
        if series is not None and not is_empty(transaction_date):
            month = pd.Timestamp(transaction_date).to_period("M").to_timestamp()
            if month in series.index:
                return float(series.loc[month]), "bulan yang sama"
            nearest = series.index[np.argmin(abs((series.index - month).days))]
            return float(series.loc[nearest]), f"bulan terdekat ({nearest:%Y-%m})"
        return float(master_prices.get(sku, np.nan)), "harga master"

    def choose_variant_by_price(
        self,
        candidates: list[str],
        price: Any,
        transaction_date: Any,
        reference: Mapping[str, pd.Series],
        master_prices: Mapping[str, float],
    ) -> tuple[str | None, str, str]:
        """Resolve a duplicate product name only when exactly one price matches."""
        if is_empty(price) or price <= 0:
            return None, "harga kosong", ""
        matches: list[str] = []
        details: list[str] = []
        for sku in candidates:
            expected, source = self.reference_price(sku, transaction_date, reference, master_prices)
            if is_empty(expected):
                details.append(f"{sku} (tanpa harga acuan)")
                continue
            ratio = price / expected
            details.append(f"{sku} (rasio {ratio:.2f}, {source})")
            if abs(ratio - 1) <= self.tolerance:
                matches.append(sku)
        if len(matches) == 1:
            return matches[0], "cocok ke satu ukuran", "; ".join(details)
        if not matches:
            return None, "harga jauh dari semua kandidat", "; ".join(details)
        return None, "harga cocok ke lebih dari satu kandidat", "; ".join(details)

    def determine_variants(
        self,
        frame: pd.DataFrame,
        *,
        price_column: str | None,
        date_column: str,
        price_reference: Mapping[str, pd.Series],
        master_prices: Mapping[str, float],
    ) -> pd.DataFrame:
        """Resolve rows marked ``ganda`` using price; reject unresolved variants."""
        result = frame.copy()
        for index in result.index[result["status_cocok"] == "ganda"]:
            if price_column:
                sku, reason, details = self.choose_variant_by_price(
                    result.at[index, "kandidat"],
                    result.at[index, price_column],
                    result.at[index, date_column],
                    price_reference,
                    master_prices,
                )
            else:
                sku, reason, details = None, "tidak ada kolom harga", ""
            result.at[index, "rincian_harga"] = details
            if sku:
                result.at[index, "sku"] = sku
                result.at[index, "sku_inferred"] = True
                result.at[index, "aturan_sku"] += " + harga"
            else:
                result.at[index, "alasan_ditolak"] = f"nama dipakai beberapa SKU: {reason}"

        unknown = (result["status_cocok"] == "tidak_dikenal") & result["alasan_ditolak"].isna()
        result.loc[unknown, "alasan_ditolak"] = (
            "SKU tidak dikenal (tidak ada di master maupun mapping tersimpan)"
        )
        return result
