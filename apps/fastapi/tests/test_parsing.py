import numpy as np
import pandas as pd

from app.data_processing.core.parsing import is_empty, normalize_text, parse_date, parse_number, parse_quantity


def test_empty_values_and_text_normalization():
    assert is_empty(None)
    assert is_empty(np.nan)
    assert is_empty("   ")
    assert not is_empty(0)
    assert normalize_text("  KCL   Curah ") == "kcl curah"


def test_parse_date_formats_from_notebook():
    assert parse_date("21 Des 2023") == pd.Timestamp("2023-12-21")
    assert parse_date("4-8-24") == pd.Timestamp("2024-08-04")
    assert parse_date("2024/12/05") == pd.Timestamp("2024-12-05")
    assert parse_date("26/11/2023") == pd.Timestamp("2023-11-26")
    assert pd.isna(parse_date("31/02/2024"))
    assert pd.isna(parse_date("not-a-date"))


def test_number_parser_keeps_offline_and_online_percent_rules_separate():
    assert parse_number("Rp 112.500") == 112500.0
    assert parse_number("13,500") == 13500.0
    assert np.isnan(parse_number("12%"))
    assert parse_number("12%", allow_percent=True) == 0.12
    assert parse_number("12,5%", allow_percent=True) == 0.125


def test_quantity_parser():
    assert parse_quantity("3 karung") == (3.0, "karung")
    assert parse_quantity("50.0 kg") == (50.0, "kg")
    assert parse_quantity(10) == (10.0, "")
    quantity, unit = parse_quantity("not-a-quantity")
    assert np.isnan(quantity)
    assert unit == ""
