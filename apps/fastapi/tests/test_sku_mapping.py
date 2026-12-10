import pandas as pd
import pytest

from app.data_processing.services.sku_mapping import SkuMapper, adjacent_transposition, one_edit_distance


@pytest.fixture
def products():
    return pd.DataFrame(
        {
            "sku": ["KCL", "UREA", "NPK1", "NPK2"],
            "nama": ["KCL Curah", "Pupuk Urea", "NPK Pak Tani", "NPK Pak Tani"],
            "harga_jual_offline": [12000, 15000, 10000, 20000],
        }
    )



def test_exact_code_name_and_ambiguous_name(products):
    mapper = SkuMapper(products)
    assert mapper.match_text("kcl") == {"status": "cocok", "aturan": "kode", "kandidat": ["KCL"]}
    assert mapper.match_text("pupuk urea")["kandidat"] == ["UREA"]
    assert mapper.match_text("npk pak tani")["status"] == "ganda"


def test_strict_saved_mapping_only_resolves_known_master_target(products):
    mapper = SkuMapper(products, saved_mapping={"kclc urah": "kcl curah", "unknown": "sku-not-in-master"})
    result = mapper.match_text("kclc urah")
    assert result["status"] == "cocok"
    assert result["aturan"].startswith("mapping tersimpan")
    assert mapper.match_text("unknown")["status"] == "tidak_dikenal"


def test_typo_rules(products):
    mapper = SkuMapper(products)
    assert adjacent_transposition("uera", "urea")
    assert one_edit_distance("urea", "uera")
    corrected, reason, score = mapper.suggest_correct_text("pupk urea")
    assert corrected == "pupuk urea"
    assert "skor" in reason or "tukar" in reason
    assert score is not None


def test_dataframe_mapping_keeps_fallback_behavior(products):
    mapper = SkuMapper(products)
    frame = pd.DataFrame(
        {
            "sku_source": ["KCL", "UNKNOWN", None],
            "product_name": ["ignored name", "Pupuk Urea", "KCL Curah"],
        }
    )
    mapped = mapper.map_dataframe(frame, "sku_source", fallback_column="product_name")
    assert mapped["sku"].tolist() == ["KCL", "UREA", "KCL"]
    assert mapped["dari_cadangan"].tolist() == [False, True, True]


def test_price_based_variant_is_not_guessed_when_multiple_match(products):
    mapper = SkuMapper(products)
    result = mapper.map_dataframe(pd.DataFrame({"product": ["NPK Pak Tani"]}), "product")
    price_reference = {}
    master_prices = {"NPK1": 10000, "NPK2": 20000}
    resolved = mapper.determine_variants(
        result,
        price_column="price" if "price" in result else None,
        date_column="date" if "date" in result else "unused",
        price_reference=price_reference,
        master_prices=master_prices,
    )
    assert resolved.iloc[0]["sku"] is None
    assert "nama dipakai beberapa SKU" in resolved.iloc[0]["alasan_ditolak"]


def test_price_based_variant_selects_one_candidate(products):
    mapper = SkuMapper(products)
    frame = pd.DataFrame({"product": ["NPK Pak Tani"], "price": [10100], "date": [pd.Timestamp("2026-10-01")]})
    result = mapper.map_dataframe(frame, "product")
    resolved = mapper.determine_variants(
        result,
        price_column="price",
        date_column="date",
        price_reference={},
        master_prices={"NPK1": 10000, "NPK2": 20000},
    )
    assert resolved.iloc[0]["sku"] == "NPK1"
    assert bool(resolved.iloc[0]["sku_inferred"])
