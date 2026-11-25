from __future__ import annotations

import math

import pytest

from clinical_engine import (
    ALIAS_TO_CANONICAL,
    CANONICAL_UNITS,
    CRITICAL_THRESHOLDS,
    DISPLAY_NAMES,
    evaluate_reading,
    normalize_analyte_name,
)


@pytest.mark.parametrize(
    ("raw_name", "expected_key"),
    [
        ("Hb", "hemoglobin"),
        ("Haemoglobin", "hemoglobin"),
        ("HGB", "hemoglobin"),
        ("Haemoglobin *", "hemoglobin"),
        ("Glycosylated Hemoglobin", "hba1c"),
        ("HbA1c", "hba1c"),
        ("SGPT", "alt"),
        ("ALT", "alt"),
        ("SGPT (ALT)", "alt"),
        ("S.G.P.T.", "alt"),
        ("SGPT / ALT", "alt"),
        ("SGOT", "ast"),
        ("AST", "ast"),
        ("S.G.O.T.", "ast"),
        ("25-OH Vitamin D", "vitamin_d"),
        ("Vitamin D", "vitamin_d"),
        ("Vit D", "vitamin_d"),
        ("Vitamin B12", "vitamin_b12"),
        ("Vit B12", "vitamin_b12"),
        ("Cyanocobalamin", "vitamin_b12"),
        ("Total Cholesterol", "total_cholesterol"),
        ("Cholesterol, Total", "total_cholesterol"),
        ("LDL", "ldl"),
        ("LDL Cholesterol", "ldl"),
        ("HDL", "hdl"),
        ("HDL Cholesterol", "hdl"),
        ("Triglycerides", "triglycerides"),
        ("Triglyceride", "triglycerides"),
        ("VLDL", "vldl"),
        ("VLDL Cholesterol", "vldl"),
        ("TSH", "tsh"),
        ("Free T3", "free_t3"),
        ("FT3", "free_t3"),
        ("Free T4", "free_t4"),
        ("FT4", "free_t4"),
        ("Fasting Blood Sugar", "fasting_glucose"),
        ("FBS", "fasting_glucose"),
        ("Fasting Glucose", "fasting_glucose"),
        ("Potassium", "potassium"),
        ("Serum Potassium (K+)", "potassium"),
        ("K+", "potassium"),
        ("Platelets", "platelets"),
        ("Platelet Count", "platelets"),
        ("WBC", "wbc"),
        ("Total Leucocyte Count", "wbc"),
        ("TLC", "wbc"),
        ("RBC", "rbc"),
        ("Red Blood Cell Count", "rbc"),
        ("PCV", "pcv"),
        ("Hematocrit", "pcv"),
        ("MCV", "mcv"),
        ("Creatinine", "creatinine"),
        ("Serum Creatinine", "creatinine"),
        ("S. Creatinine", "creatinine"),
        ("Uric Acid", "uric_acid"),
        ("Bilirubin Total", "bilirubin_total"),
        ("Total Bilirubin", "bilirubin_total"),
        ("Alkaline Phosphatase", "alp"),
        ("ALP", "alp"),
        ("Alk Phos", "alp"),
    ],
)
def test_alias_normalization(raw_name: str, expected_key: str) -> None:
    canonical, display = normalize_analyte_name(raw_name)
    assert canonical == expected_key
    assert display


def test_canonical_registry_completeness() -> None:
    for canonical in set(ALIAS_TO_CANONICAL.values()):
        assert canonical in DISPLAY_NAMES
        assert canonical in CANONICAL_UNITS


def test_extended_indian_lab_units_and_conversions() -> None:
    # WBC: 10^3/uL -> /uL (* 1000), and cells/cu.mm -> /uL (* 1)
    wbc_k = evaluate_reading("Total Leucocyte Count (TLC)", 7.2, "10^3/uL", ref_min=4.0, ref_max=11.0)
    assert wbc_k.unit == "/uL"
    assert wbc_k.value == pytest.approx(7200.0)
    assert wbc_k.status == "NORMAL"

    wbc_cumm = evaluate_reading("WBC", 12500.0, "cells/cu.mm", ref_min=4000.0, ref_max=11000.0)
    assert wbc_cumm.unit == "/uL"
    assert wbc_cumm.status == "HIGH"

    # RBC: million/cu.mm & 10⁶/µL -> 10^6/uL
    rbc = evaluate_reading("RBC", 4.8, "mill/cu.mm", ref_min=4.5, ref_max=5.9)
    assert rbc.unit == "10^6/uL"
    assert rbc.status == "NORMAL"

    rbc_uni = evaluate_reading("RBC Count", 4.9, "10\u2076/\u00b5L", ref_min=4.5, ref_max=5.9)
    assert rbc_uni.unit == "10^6/uL"
    assert rbc_uni.status == "NORMAL"

    # PCV L/L -> % (* 100)
    pcv = evaluate_reading("PCV", 0.34, "L/L", ref_min=0.38, ref_max=0.50)
    assert pcv.unit == "%"
    assert pcv.value == pytest.approx(34.0)
    assert pcv.status == "LOW"

    # Serum Creatinine: umol/L -> mg/dL
    creat = evaluate_reading("Serum Creatinine", 106.08, "umol/L", ref_min=62.0, ref_max=115.0)
    assert creat.unit == "mg/dL"
    assert creat.value == pytest.approx(1.19997696)
    assert creat.status == "NORMAL"

    # Bilirubin Total: umol/L -> mg/dL
    bili = evaluate_reading("Bilirubin Total", 25.0, "umol/L", ref_min=3.4, ref_max=20.5)
    assert bili.unit == "mg/dL"
    assert bili.status == "HIGH"

    # Free T4: pmol/L -> ng/dL
    ft4 = evaluate_reading("Free T4", 18.0, "pmol/L", ref_min=12.0, ref_max=22.0)
    assert ft4.unit == "ng/dL"
    assert ft4.status == "NORMAL"

    # VLDL Cholesterol: mmol/L -> mg/dL
    vldl = evaluate_reading("VLDL", 0.7, "mmol/L", ref_min=None, ref_max=0.8)
    assert vldl.unit == "mg/dL"
    assert vldl.status == "NORMAL"


def test_unit_conversions_and_bounds() -> None:
    # Vitamin D: nmol/L -> ng/mL (* 0.4)
    vit_d = evaluate_reading("25-OH Vitamin D", 50.0, "nmol/L", ref_min=75.0, ref_max=250.0)
    assert vit_d.unit == "ng/mL"
    assert vit_d.value == pytest.approx(20.0)
    assert vit_d.ref_min == pytest.approx(30.0)
    assert vit_d.ref_max == pytest.approx(100.0)
    assert vit_d.status == "LOW"

    # Fasting Glucose: mmol/L -> mg/dL (* 18.018)
    fbs = evaluate_reading("FBS", 5.8, "mmol/L", ref_min=3.9, ref_max=5.5)
    assert fbs.unit == "mg/dL"
    assert fbs.value == pytest.approx(104.5044)
    assert fbs.ref_min == pytest.approx(70.2702)
    assert fbs.ref_max == pytest.approx(99.099)
    assert fbs.status == "HIGH"

    # Lipids: cholesterol mmol/L -> mg/dL (* 38.67), triglycerides (* 88.57)
    tc = evaluate_reading("Total Cholesterol", 5.0, "mmol/L", ref_min=None, ref_max=5.2)
    assert tc.unit == "mg/dL"
    assert tc.value == pytest.approx(193.35)
    assert tc.ref_max == pytest.approx(201.084)
    assert tc.status == "NORMAL"

    tg = evaluate_reading("Triglycerides", 2.0, "mmol/L", ref_min=None, ref_max=1.7)
    assert tg.unit == "mg/dL"
    assert tg.value == pytest.approx(177.14)
    assert tg.ref_max == pytest.approx(150.569)
    assert tg.status == "HIGH"

    # Platelets: lakh/cumm (* 100000) and 10^3/uL (* 1000) -> /uL
    plt_lakh = evaluate_reading("Platelet Count", 1.65, "lakh/cumm", ref_min=1.5, ref_max=4.5)
    assert plt_lakh.unit == "/uL"
    assert plt_lakh.value == pytest.approx(165000.0)
    assert plt_lakh.ref_min == pytest.approx(150000.0)
    assert plt_lakh.ref_max == pytest.approx(450000.0)
    assert plt_lakh.status == "BORDERLINE"  # 165000 <= 150000 + 0.05*(300000) = 165000

    plt_k = evaluate_reading("Platelets", 220.0, "k/uL", ref_min=150.0, ref_max=450.0)
    assert plt_k.unit == "/uL"
    assert plt_k.value == pytest.approx(220000.0)
    assert plt_k.status == "NORMAL"

    # Potassium: mEq/L -> mmol/L (1:1)
    k = evaluate_reading("K+", 4.2, "mEq/L", ref_min=3.5, ref_max=5.1)
    assert k.unit == "mmol/L"
    assert k.value == pytest.approx(4.2)
    assert k.status == "NORMAL"


def test_critical_after_conversion_and_priority() -> None:
    assert set(CRITICAL_THRESHOLDS.keys()) == {"hemoglobin", "potassium", "fasting_glucose", "platelets"}

    # Hemoglobin in g/L -> g/dL (* 0.1) BEFORE critical (< 7.0 or > 20.0)
    hb_crit_low = evaluate_reading("Hb", 65.0, "g/L", ref_min=130.0, ref_max=170.0)
    assert hb_crit_low.unit == "g/dL"
    assert hb_crit_low.value == pytest.approx(6.5)
    assert hb_crit_low.status == "CRITICAL"

    hb_low_not_crit = evaluate_reading("Hb", 70.0, "g/L", ref_min=130.0, ref_max=170.0)
    assert hb_low_not_crit.value == pytest.approx(7.0)
    assert hb_low_not_crit.status == "LOW"

    hb_crit_high = evaluate_reading("Haemoglobin", 205.0, "g/L", ref_min=130.0, ref_max=170.0)
    assert hb_crit_high.value == pytest.approx(20.5)
    assert hb_crit_high.status == "CRITICAL"

    # Critical takes priority even when ref_min and ref_max are both None
    k_crit = evaluate_reading("Potassium", 6.2, "mEq/L", ref_min=None, ref_max=None)
    assert k_crit.status == "CRITICAL"

    # Platelets critical thresholds (< 30000 or > 1000000 /uL)
    plt_crit_low = evaluate_reading("Platelet Count", 0.25, "lakh/cumm", ref_min=1.5, ref_max=4.5)
    assert plt_crit_low.value == pytest.approx(25000.0)
    assert plt_crit_low.status == "CRITICAL"

    plt_crit_high = evaluate_reading("Platelets", 1050.0, "10^3/uL", ref_min=150.0, ref_max=450.0)
    assert plt_crit_high.value == pytest.approx(1050000.0)
    assert plt_crit_high.status == "CRITICAL"

    # Fasting glucose critical (< 45.0 or > 400.0 mg/dL)
    glu_crit_low = evaluate_reading("Fasting Glucose", 2.0, "mmol/L", ref_min=3.9, ref_max=5.5)
    assert glu_crit_low.value == pytest.approx(36.036)
    assert glu_crit_low.status == "CRITICAL"


def test_unknown_bounds_and_incompatible_units() -> None:
    # Missing both bounds -> UNKNOWN (for non-critical reading)
    no_bounds = evaluate_reading("TSH", 2.5, "mIU/L", ref_min=None, ref_max=None)
    assert no_bounds.status == "UNKNOWN"

    # Incompatible unit preserves raw value/bounds and NEVER triggers CRITICAL
    bad_unit = evaluate_reading("Hemoglobin", 5.0, "mg/dL", ref_min=13.0, ref_max=17.0)
    assert bad_unit.value == 5.0
    assert bad_unit.unit == "mg/dL"
    assert bad_unit.ref_min == 13.0
    assert bad_unit.ref_max == 17.0
    assert bad_unit.status == "UNKNOWN"

    # Unrecognized unit for unmapped analyte -> UNKNOWN
    unmapped = evaluate_reading("Experimental Marker", 12.5, "foo/bar", ref_min=1.0, ref_max=20.0)
    assert unmapped.status == "UNKNOWN"

    # Non-finite value -> UNKNOWN
    nan_val = evaluate_reading("TSH", math.nan, "mIU/L", ref_min=0.4, ref_max=4.0)
    assert nan_val.status == "UNKNOWN"


def test_single_sided_bounds_never_borderline() -> None:
    # Upper bound only: value inside [<= 40] must be NORMAL, never BORDERLINE
    alt_near_top = evaluate_reading("ALT", 39.5, "U/L", ref_min=None, ref_max=40.0)
    assert alt_near_top.status == "NORMAL"

    alt_over = evaluate_reading("SGPT", 41.0, "U/L", ref_min=None, ref_max=40.0)
    assert alt_over.status == "HIGH"

    # Lower bound only: value inside [>= 40] must be NORMAL, never BORDERLINE
    hdl_near_low = evaluate_reading("HDL", 40.5, "mg/dL", ref_min=40.0, ref_max=None)
    assert hdl_near_low.status == "NORMAL"

    hdl_under = evaluate_reading("HDL Cholesterol", 39.0, "mg/dL", ref_min=40.0, ref_max=None)
    assert hdl_under.status == "LOW"


def test_five_percent_borderline_boundaries() -> None:
    # Span = 40 - 10 = 30 -> 5% margin = 1.5 -> borderline [10..11.5] and [38.5..40]
    assert evaluate_reading("ALT", 10.0, "U/L", ref_min=10.0, ref_max=40.0).status == "BORDERLINE"
    assert evaluate_reading("ALT", 11.5, "U/L", ref_min=10.0, ref_max=40.0).status == "BORDERLINE"
    assert evaluate_reading("ALT", 11.51, "U/L", ref_min=10.0, ref_max=40.0).status == "NORMAL"
    assert evaluate_reading("ALT", 38.49, "U/L", ref_min=10.0, ref_max=40.0).status == "NORMAL"
    assert evaluate_reading("ALT", 38.5, "U/L", ref_min=10.0, ref_max=40.0).status == "BORDERLINE"
    assert evaluate_reading("ALT", 40.0, "U/L", ref_min=10.0, ref_max=40.0).status == "BORDERLINE"

    # IEEE-754 precision sensitive bounds: Potassium 3.5..5.1 (span=1.6, 5%=0.08 -> 3.58 / 5.02)
    assert evaluate_reading("Potassium", 3.58, "mmol/L", ref_min=3.5, ref_max=5.1).status == "BORDERLINE"
    assert evaluate_reading("Potassium", 5.02, "mmol/L", ref_min=3.5, ref_max=5.1).status == "BORDERLINE"
    assert evaluate_reading("Potassium", 4.30, "mmol/L", ref_min=3.5, ref_max=5.1).status == "NORMAL"


def test_ratio_and_index_isolation_never_collapses_to_single_analytes():
    from clinical_engine import get_biomarker_panel, get_loinc_code, normalize_analyte_name

    ratio_cases = [
        ("SGOT/SGPT Ratio", "ast_alt_ratio"),
        ("AST / ALT Ratio", "ast_alt_ratio"),
        ("LDL/HDL Ratio", "ldl_hdl_ratio"),
        ("Total CHOL/HDL Ratio", "tc_hdl_ratio"),
        ("TC / HDL Cholesterol Ratio", "tc_hdl_ratio"),
        ("TG/HDL Ratio", "tg_hdl_ratio"),
        ("Albumin/Globulin Ratio", "ag_ratio"),
        ("A/G Ratio", "ag_ratio"),
        ("BUN/Creatinine Ratio", "bun_creatinine_ratio"),
        ("Mentzer Index", "mentzer_index"),
        ("RDWI", "rdwi"),
        ("Green and King Index", "green_king_index"),
    ]
    for raw_name, expected_key in ratio_cases:
        canonical, _ = normalize_analyte_name(raw_name)
        assert canonical == expected_key
        assert get_biomarker_panel(canonical) == "Other / Ratios"

    # Unknown composite ratios must stay distinct unknown keys rather than matching "ast" or "ldl"
    unknown_ratio_key, _ = normalize_analyte_name("SGOT / ALP Ratio")
    assert unknown_ratio_key not in {"ast", "alp", "alt", "ldl", "hdl", "total_cholesterol", "albumin"}

    # Equivalent slash-separated names for the SAME analyte still resolve cleanly
    same_analyte_key, _ = normalize_analyte_name("SGPT / ALT")
    assert same_analyte_key == "alt"
    assert get_biomarker_panel("alt") == "Liver Function (LFT)"
    assert get_loinc_code("alt") is not None


def test_single_sided_bounds_never_borderline_and_panel_loinc_metadata():
    from clinical_engine import ORGAN_PANELS, get_biomarker_panel, get_loinc_code

    # Unbounded lower side (< 170): 168 is very close to 170 but must stay NORMAL, not BORDERLINE
    chol = evaluate_reading("Total Cholesterol", 168.0, "mg/dL", ref_min=None, ref_max=170.0)
    assert chol.status == "NORMAL"
    assert chol.panel == "Lipid Profile"
    assert chol.loinc_code is not None

    # Unbounded upper side (> 45): 46 is very close to 45 but must stay NORMAL, not BORDERLINE
    hdl = evaluate_reading("HDL", 46.0, "mg/dL", ref_min=45.0, ref_max=None)
    assert hdl.status == "NORMAL"
    assert hdl.panel == "Lipid Profile"
    assert hdl.loinc_code is not None

    assert len(ORGAN_PANELS) >= 7
    assert get_biomarker_panel("tsh") == "Thyroid Panel"
    assert get_biomarker_panel("hemoglobin") == "Complete Blood Count (CBC)"
    assert get_biomarker_panel("creatinine") == "Kidney Function (KFT)"
    assert get_biomarker_panel("hba1c") == "Glycemic & Metabolic"
    assert get_biomarker_panel("vitamin_d") == "Vitamins & Hormones"
    assert get_biomarker_panel("unmapped_custom_marker") == "Other / Ratios"
    assert get_loinc_code("unmapped_custom_marker") is None


def test_real_indian_hormone_units_and_composite_ratio_aliases() -> None:
    fsh = evaluate_reading("Follicle Stimulating Hormone (FSH)", 2.46, "mIU/mL", ref_min=1.27, ref_max=19.26)
    assert fsh.status == "NORMAL"  # 5% lower borderline ends at 2.1695; 2.46 is inside NORMAL range

    lh = evaluate_reading("Luteinizing Hormone (LH)", 3.11, "mlU/ml", ref_min=1.24, ref_max=8.62)
    assert lh.status == "NORMAL"

    cortisol = evaluate_reading("CORTISOL", 13.88, "ug/dl", ref_min=6.6, ref_max=22.6)
    assert cortisol.status == "NORMAL"

    tc_hdl = evaluate_reading("Total CHOL / HDL Cholesterol Ratio", 4.6, "Ratio", ref_min=3.3, ref_max=4.4)
    assert tc_hdl.canonical_name == "tc_hdl_ratio"
    assert tc_hdl.unit == "ratio"
    assert tc_hdl.status == "HIGH"

    ldl_hdl = evaluate_reading("LDL / HDL Cholesterol Ratio", 2.66, "Ratio", ref_min=0.5, ref_max=3.0)
    assert ldl_hdl.canonical_name == "ldl_hdl_ratio"
    assert ldl_hdl.unit == "ratio"
    assert ldl_hdl.status == "NORMAL"

    hdl_ldl = evaluate_reading("HDL / LDL Cholesterol Ratio", 0.38, "Ratio", ref_min=0.4, ref_max=None)
    assert hdl_ldl.canonical_name == "hdl_ldl_ratio"
    assert hdl_ldl.unit == "ratio"
    assert hdl_ldl.status == "LOW"


