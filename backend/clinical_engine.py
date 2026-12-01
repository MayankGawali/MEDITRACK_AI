from __future__ import annotations

import math
import re
from dataclasses import dataclass
from decimal import Decimal

RULE_VERSION = "2026.12.0"
RULE_SOURCE = "MediTrack Deterministic Clinical Registry"

FLAGGED_STATUSES = frozenset({"CRITICAL", "HIGH", "LOW", "BORDERLINE"})

CRITICAL_THRESHOLDS: dict[str, tuple[float | None, float | None]] = {
    "hemoglobin": (7.0, 20.0),          # g/dL: < 7.0 or > 20.0
    "potassium": (2.8, 6.0),            # mmol/L: < 2.8 or > 6.0
    "fasting_glucose": (45.0, 400.0),   # mg/dL: < 45.0 or > 400.0
    "platelets": (30000.0, 1000000.0),  # /uL: < 30000 or > 1000000
}

DISPLAY_NAMES: dict[str, str] = {
    "hemoglobin": "Hemoglobin",
    "hba1c": "HbA1c",
    "alt": "ALT (SGPT)",
    "ast": "AST (SGOT)",
    "vitamin_d": "Vitamin D (25-OH)",
    "vitamin_b12": "Vitamin B12",
    "total_cholesterol": "Total Cholesterol",
    "ldl": "LDL Cholesterol",
    "hdl": "HDL Cholesterol",
    "triglycerides": "Triglycerides",
    "vldl": "VLDL Cholesterol",
    "tsh": "TSH",
    "free_t3": "Free T3",
    "free_t4": "Free T4",
    "fasting_glucose": "Fasting Glucose",
    "potassium": "Potassium",
    "platelets": "Platelets",
    "wbc": "Total WBC Count (TLC)",
    "rbc": "RBC Count",
    "pcv": "PCV (Hematocrit)",
    "mcv": "MCV",
    "creatinine": "Serum Creatinine",
    "uric_acid": "Uric Acid",
    "bilirubin_total": "Total Bilirubin",
    "alp": "Alkaline Phosphatase (ALP)",
    "albumin": "Serum Albumin",
    "bun": "Blood Urea Nitrogen (BUN)",
    "non_hdl_cholesterol": "Non-HDL Cholesterol",
    "egfr": "eGFR",
    "calcium": "Serum Calcium",
    "sodium": "Serum Sodium",
    "chloride": "Serum Chloride",
    "ferritin": "Serum Ferritin",
    "crp": "C-Reactive Protein (CRP)",
    "esr": "ESR",
    "total_protein": "Total Protein",
    "globulin": "Serum Globulin",
    "ggt": "GGT",
    "bilirubin_direct": "Direct Bilirubin",
    # Calculated Ratios & Hematologic Indices (never map to single analytes)
    "ast_alt_ratio": "AST / ALT (SGOT/SGPT) Ratio",
    "ldl_hdl_ratio": "LDL / HDL Ratio",
    "hdl_ldl_ratio": "HDL / LDL Ratio",
    "tc_hdl_ratio": "Total Cholesterol / HDL Ratio",
    "tg_hdl_ratio": "Triglyceride / HDL Ratio",
    "ag_ratio": "Albumin / Globulin Ratio",
    "bun_creatinine_ratio": "BUN / Creatinine Ratio",
    "mentzer_index": "Mentzer Index",
    "rdwi": "RDWI",
    "green_king_index": "Green & King Index",
}

CANONICAL_UNITS: dict[str, str] = {
    "hemoglobin": "g/dL",
    "hba1c": "%",
    "alt": "U/L",
    "ast": "U/L",
    "vitamin_d": "ng/mL",
    "vitamin_b12": "pg/mL",
    "total_cholesterol": "mg/dL",
    "ldl": "mg/dL",
    "hdl": "mg/dL",
    "triglycerides": "mg/dL",
    "vldl": "mg/dL",
    "tsh": "mIU/L",
    "free_t3": "pg/mL",
    "free_t4": "ng/dL",
    "fasting_glucose": "mg/dL",
    "potassium": "mmol/L",
    "platelets": "/uL",
    "wbc": "/uL",
    "rbc": "10^6/uL",
    "pcv": "%",
    "mcv": "fL",
    "creatinine": "mg/dL",
    "uric_acid": "mg/dL",
    "bilirubin_total": "mg/dL",
    "alp": "U/L",
    "albumin": "g/dL",
    "bun": "mg/dL",
    "non_hdl_cholesterol": "mg/dL",
    "egfr": "mL/min/1.73m2",
    "calcium": "mg/dL",
    "sodium": "mmol/L",
    "chloride": "mmol/L",
    "ferritin": "ng/mL",
    "crp": "mg/L",
    "esr": "mm/hr",
    "total_protein": "g/dL",
    "globulin": "g/dL",
    "ggt": "U/L",
    "bilirubin_direct": "mg/dL",
    "ast_alt_ratio": "ratio",
    "ldl_hdl_ratio": "ratio",
    "hdl_ldl_ratio": "ratio",
    "tc_hdl_ratio": "ratio",
    "tg_hdl_ratio": "ratio",
    "ag_ratio": "ratio",
    "bun_creatinine_ratio": "ratio",
    "mentzer_index": "index",
    "rdwi": "index",
    "green_king_index": "index",
}

ORGAN_PANELS: tuple[str, ...] = (
    "Lipid Profile",
    "Thyroid Panel",
    "Complete Blood Count (CBC)",
    "Liver Function (LFT)",
    "Kidney Function (KFT)",
    "Glycemic & Metabolic",
    "Vitamins & Hormones",
    "Other / Ratios",
)

PANEL_BY_CANONICAL: dict[str, str] = {
    "total_cholesterol": "Lipid Profile",
    "ldl": "Lipid Profile",
    "hdl": "Lipid Profile",
    "triglycerides": "Lipid Profile",
    "vldl": "Lipid Profile",
    "tsh": "Thyroid Panel",
    "free_t3": "Thyroid Panel",
    "free_t4": "Thyroid Panel",
    "hemoglobin": "Complete Blood Count (CBC)",
    "platelets": "Complete Blood Count (CBC)",
    "wbc": "Complete Blood Count (CBC)",
    "rbc": "Complete Blood Count (CBC)",
    "pcv": "Complete Blood Count (CBC)",
    "mcv": "Complete Blood Count (CBC)",
    "alt": "Liver Function (LFT)",
    "ast": "Liver Function (LFT)",
    "alp": "Liver Function (LFT)",
    "bilirubin_total": "Liver Function (LFT)",
    "albumin": "Liver Function (LFT)",
    "total_protein": "Liver Function (LFT)",
    "globulin": "Liver Function (LFT)",
    "ggt": "Liver Function (LFT)",
    "bilirubin_direct": "Liver Function (LFT)",
    "creatinine": "Kidney Function (KFT)",
    "egfr": "Kidney Function (KFT)",
    "uric_acid": "Kidney Function (KFT)",
    "potassium": "Kidney Function (KFT)",
    "sodium": "Kidney Function (KFT)",
    "chloride": "Kidney Function (KFT)",
    "calcium": "Kidney Function (KFT)",
    "bun": "Kidney Function (KFT)",
    "non_hdl_cholesterol": "Lipid Profile",
    "hba1c": "Glycemic & Metabolic",
    "fasting_glucose": "Glycemic & Metabolic",
    "vitamin_d": "Vitamins & Hormones",
    "vitamin_b12": "Vitamins & Hormones",
    "ferritin": "Complete Blood Count (CBC)",
    "crp": "Other / Ratios",
    "esr": "Complete Blood Count (CBC)",
    "ast_alt_ratio": "Other / Ratios",
    "ldl_hdl_ratio": "Other / Ratios",
    "hdl_ldl_ratio": "Other / Ratios",
    "tc_hdl_ratio": "Other / Ratios",
    "tg_hdl_ratio": "Other / Ratios",
    "ag_ratio": "Other / Ratios",
    "bun_creatinine_ratio": "Other / Ratios",
    "mentzer_index": "Other / Ratios",
    "rdwi": "Other / Ratios",
    "green_king_index": "Other / Ratios",
}

LOINC_CODES: dict[str, str] = {
    "hemoglobin": "718-7",
    "hba1c": "4548-4",
    "total_cholesterol": "2093-3",
    "ldl": "13457-7",
    "hdl": "2085-9",
    "triglycerides": "2571-8",
    "vldl": "13458-5",
    "tsh": "3016-3",
    "free_t3": "3051-0",
    "free_t4": "3024-7",
    "vitamin_d": "1989-3",
    "vitamin_b12": "2132-9",
    "alt": "1742-6",
    "ast": "1920-8",
    "alp": "6768-6",
    "bilirubin_total": "1975-2",
    "albumin": "1751-7",
    "creatinine": "2160-0",
    "uric_acid": "3084-1",
    "potassium": "2823-3",
    "bun": "3094-0",
    "fasting_glucose": "1558-6",
    "platelets": "777-3",
    "wbc": "6690-2",
    "rbc": "789-8",
    "pcv": "4544-3",
    "mcv": "787-2",
    "ag_ratio": "1759-0",
    "bun_creatinine_ratio": "3097-3",
    "tc_hdl_ratio": "9830-1",
    "ldl_hdl_ratio": "11054-4",
    "non_hdl_cholesterol": "43396-1",
    "egfr": "33914-3",
    "calcium": "17861-6",
    "sodium": "2951-2",
    "chloride": "2075-0",
    "ferritin": "2276-4",
    "crp": "1988-5",
    "esr": "4537-7",
    "total_protein": "2885-2",
    "globulin": "10834-0",
    "ggt": "2324-2",
    "bilirubin_direct": "1968-7",
}

UCUM_UNITS: dict[str, str] = {
    "g/dL": "g/dL",
    "%": "%",
    "U/L": "U/L",
    "ng/mL": "ng/mL",
    "pg/mL": "pg/mL",
    "mg/dL": "mg/dL",
    "mIU/L": "m[IU]/L",
    "ng/dL": "ng/dL",
    "mmol/L": "mmol/L",
    "/uL": "/uL",
    "10^6/uL": "10*6/uL",
    "fL": "fL",
    "mL/min/1.73m2": "mL/min/{1.73_m2}",
    "mg/L": "mg/L",
    "mm/hr": "mm/h",
    "ratio": "{ratio}",
    "index": "{index}",
}

ALIAS_TO_CANONICAL: dict[str, str] = {
    # Hemoglobin
    "hb": "hemoglobin",
    "hb%": "hemoglobin",
    "haemoglobin": "hemoglobin",
    "haemoglobin%": "hemoglobin",
    "hemoglobin": "hemoglobin",
    "hgb": "hemoglobin",
    "hemoglobin (hb)": "hemoglobin",
    "haemoglobin (hb)": "hemoglobin",
    "hb (haemoglobin)": "hemoglobin",
    "hemoglobin (cyanmethemoglobin)": "hemoglobin",
    # HbA1c
    "glycosylated hemoglobin": "hba1c",
    "glycosylated haemoglobin": "hba1c",
    "glycosylated hb": "hba1c",
    "glycated hemoglobin": "hba1c",
    "glycated haemoglobin": "hba1c",
    "glycated hb": "hba1c",
    "hba1c": "hba1c",
    "hb a1c": "hba1c",
    "a1c": "hba1c",
    "hba1c (glycosylated hemoglobin)": "hba1c",
    "hba1c (glycated haemoglobin)": "hba1c",
    # ALT
    "sgpt": "alt",
    "alt": "alt",
    "sgpt (alt)": "alt",
    "alt (sgpt)": "alt",
    "sgpt / alt": "alt",
    "alt / sgpt": "alt",
    "alanine aminotransferase": "alt",
    "alanine transaminase": "alt",
    # AST
    "sgot": "ast",
    "ast": "ast",
    "sgot (ast)": "ast",
    "ast (sgot)": "ast",
    "sgot / ast": "ast",
    "ast / sgot": "ast",
    "aspartate aminotransferase": "ast",
    "aspartate transaminase": "ast",
    # ALP
    "alkaline phosphatase": "alp",
    "alp": "alp",
    "alk phos": "alp",
    "alk. phosphatase": "alp",
    "alk phosphatase": "alp",
    "alp (alkaline phosphatase)": "alp",
    "alkaline phosphatase (alp)": "alp",
    # Bilirubin Total
    "bilirubin total": "bilirubin_total",
    "total bilirubin": "bilirubin_total",
    "t. bilirubin": "bilirubin_total",
    "t bilirubin": "bilirubin_total",
    "bilirubin - total": "bilirubin_total",
    "bilirubin (total)": "bilirubin_total",
    "t.bil": "bilirubin_total",
    "tbil": "bilirubin_total",
    # Vitamin D
    "25-oh vitamin d": "vitamin_d",
    "25 oh vitamin d": "vitamin_d",
    "25-oh-vitamin d": "vitamin_d",
    "25-oh vitamin d (total)": "vitamin_d",
    "25-hydroxy vitamin d": "vitamin_d",
    "25 hydroxy vitamin d": "vitamin_d",
    "25-hydroxyvitamin d": "vitamin_d",
    "25 oh vit d": "vitamin_d",
    "vitamin d": "vitamin_d",
    "vitamin d3": "vitamin_d",
    "vit d": "vitamin_d",
    "vit. d": "vitamin_d",
    "vit d total": "vitamin_d",
    "vitamin d total": "vitamin_d",
    # Vitamin B12
    "vitamin b12": "vitamin_b12",
    "vitamin b-12": "vitamin_b12",
    "vit b12": "vitamin_b12",
    "vit. b12": "vitamin_b12",
    "vit b-12": "vitamin_b12",
    "vit. b-12": "vitamin_b12",
    "cyanocobalamin": "vitamin_b12",
    "vitamin b12 (cyanocobalamin)": "vitamin_b12",
    "b12": "vitamin_b12",
    # Lipids
    "total cholesterol": "total_cholesterol",
    "cholesterol total": "total_cholesterol",
    "cholesterol - total": "total_cholesterol",
    "total cholesterol (tc)": "total_cholesterol",
    "ldl": "ldl",
    "ldl cholesterol": "ldl",
    "ldl-c": "ldl",
    "cholesterol ldl": "ldl",
    "cholesterol - ldl": "ldl",
    "hdl": "hdl",
    "hdl cholesterol": "hdl",
    "hdl-c": "hdl",
    "cholesterol hdl": "hdl",
    "cholesterol - hdl": "hdl",
    "triglycerides": "triglycerides",
    "triglyceride": "triglycerides",
    "triglycerides (tg)": "triglycerides",
    "tg": "triglycerides",
    "vldl": "vldl",
    "vldl cholesterol": "vldl",
    "vldl-c": "vldl",
    "cholesterol vldl": "vldl",
    "cholesterol - vldl": "vldl",
    # Thyroid
    "tsh": "tsh",
    "thyroid stimulating hormone": "tsh",
    "tsh (thyroid stimulating hormone)": "tsh",
    "tsh 3rd generation": "tsh",
    "ultrasensitive tsh": "tsh",
    "tsh - ultrasensitive": "tsh",
    "free t3": "free_t3",
    "ft3": "free_t3",
    "f-t3": "free_t3",
    "t3 free": "free_t3",
    "free triiodothyronine": "free_t3",
    "free t3 (ft3)": "free_t3",
    "free t4": "free_t4",
    "ft4": "free_t4",
    "f-t4": "free_t4",
    "t4 free": "free_t4",
    "free thyroxine": "free_t4",
    "free t4 (ft4)": "free_t4",
    # Fasting Glucose
    "fasting blood sugar": "fasting_glucose",
    "fbs": "fasting_glucose",
    "fpg": "fasting_glucose",
    "fasting glucose": "fasting_glucose",
    "glucose fasting": "fasting_glucose",
    "glucose (fasting)": "fasting_glucose",
    "fasting blood glucose": "fasting_glucose",
    "blood glucose fasting": "fasting_glucose",
    "blood glucose (f)": "fasting_glucose",
    "blood sugar fasting": "fasting_glucose",
    "plasma glucose fasting": "fasting_glucose",
    # Kidney & Metabolic
    "creatinine": "creatinine",
    "serum creatinine": "creatinine",
    "s. creatinine": "creatinine",
    "s creatinine": "creatinine",
    "creat": "creatinine",
    "uric acid": "uric_acid",
    "serum uric acid": "uric_acid",
    "s. uric acid": "uric_acid",
    "urate": "uric_acid",
    "bun": "bun",
    "blood urea nitrogen": "bun",
    "urea nitrogen": "bun",
    # Liver protein
    "albumin": "albumin",
    "serum albumin": "albumin",
    "s. albumin": "albumin",
    # Calculated Ratios & Hematologic Indices
    "sgot/sgpt ratio": "ast_alt_ratio",
    "sgot / sgpt ratio": "ast_alt_ratio",
    "sgot/sgpt": "ast_alt_ratio",
    "ast/alt ratio": "ast_alt_ratio",
    "ast / alt ratio": "ast_alt_ratio",
    "ast/alt": "ast_alt_ratio",
    "de ritis ratio": "ast_alt_ratio",
    "ldl/hdl ratio": "ldl_hdl_ratio",
    "ldl / hdl ratio": "ldl_hdl_ratio",
    "ldl / hdl cholesterol ratio": "ldl_hdl_ratio",
    "ldl/hdl cholesterol ratio": "ldl_hdl_ratio",
    "ldl/hdl": "ldl_hdl_ratio",
    "ldl-c/hdl-c ratio": "ldl_hdl_ratio",
    "ldl:hdl ratio": "ldl_hdl_ratio",
    "hdl/ldl ratio": "hdl_ldl_ratio",
    "hdl / ldl ratio": "hdl_ldl_ratio",
    "hdl / ldl cholesterol ratio": "hdl_ldl_ratio",
    "hdl/ldl cholesterol ratio": "hdl_ldl_ratio",
    "hdl/ldl": "hdl_ldl_ratio",
    "total chol/hdl ratio": "tc_hdl_ratio",
    "total chol / hdl ratio": "tc_hdl_ratio",
    "total chol / hdl cholesterol ratio": "tc_hdl_ratio",
    "total chol/hdl cholesterol ratio": "tc_hdl_ratio",
    "total cholesterol/hdl ratio": "tc_hdl_ratio",
    "total cholesterol / hdl ratio": "tc_hdl_ratio",
    "total cholesterol / hdl cholesterol ratio": "tc_hdl_ratio",
    "total cholesterol/hdl": "tc_hdl_ratio",
    "total cholesterol / hdl": "tc_hdl_ratio",
    "tc/hdl ratio": "tc_hdl_ratio",
    "tc / hdl ratio": "tc_hdl_ratio",
    "tc / hdl cholesterol ratio": "tc_hdl_ratio",
    "tc/hdl cholesterol ratio": "tc_hdl_ratio",
    "tc/hdl": "tc_hdl_ratio",
    "chol/hdl ratio": "tc_hdl_ratio",
    "cholesterol/hdl ratio": "tc_hdl_ratio",
    "cholesterol/hdl": "tc_hdl_ratio",
    "triglyceride/hdl ratio": "tg_hdl_ratio",
    "triglycerides/hdl ratio": "tg_hdl_ratio",
    "tg/hdl ratio": "tg_hdl_ratio",
    "albumin/globulin ratio": "ag_ratio",
    "albumin / globulin ratio": "ag_ratio",
    "a/g ratio": "ag_ratio",
    "a / g ratio": "ag_ratio",
    "ag ratio": "ag_ratio",
    "bun/creatinine ratio": "bun_creatinine_ratio",
    "bun / creatinine ratio": "bun_creatinine_ratio",
    "bun/creatinine": "bun_creatinine_ratio",
    "urea/creatinine ratio": "bun_creatinine_ratio",
    "mentzer index": "mentzer_index",
    "rdwi": "rdwi",
    "green and king index": "green_king_index",
    "green & king index": "green_king_index",
    "g&k index": "green_king_index",
    # Potassium
    "potassium": "potassium",
    "k+": "potassium",
    "serum potassium": "potassium",
    "potassium (k+)": "potassium",
    # CBC Counts & Indices
    "platelets": "platelets",
    "platelet count": "platelets",
    "platelet": "platelets",
    "plt": "platelets",
    "wbc": "wbc",
    "wbc count": "wbc",
    "total wbc": "wbc",
    "total wbc count": "wbc",
    "tlc": "wbc",
    "total leucocyte count": "wbc",
    "total leukocyte count": "wbc",
    "total leucocyte count (tlc)": "wbc",
    "total leukocyte count (tlc)": "wbc",
    "leucocyte count": "wbc",
    "leukocyte count": "wbc",
    "white blood cell count": "wbc",
    "white blood cells": "wbc",
    "rbc": "rbc",
    "rbc count": "rbc",
    "total rbc": "rbc",
    "total rbc count": "rbc",
    "red blood cell count": "rbc",
    "red blood cells": "rbc",
    "erythrocyte count": "rbc",
    "pcv": "pcv",
    "packed cell volume": "pcv",
    "hct": "pcv",
    "hematocrit": "pcv",
    "haematocrit": "pcv",
    "pcv (hct)": "pcv",
    "pcv (hematocrit)": "pcv",
    "mcv": "mcv",
    "mean corpuscular volume": "mcv",
    # Expanded clinical analytes & Indian lab aliases
    "non-hdl cholesterol": "non_hdl_cholesterol",
    "non hdl cholesterol": "non_hdl_cholesterol",
    "non-hdl": "non_hdl_cholesterol",
    "egfr": "egfr",
    "estimated gfr": "egfr",
    "gfr": "egfr",
    "calcium": "calcium",
    "serum calcium": "calcium",
    "s. calcium": "calcium",
    "sodium": "sodium",
    "serum sodium": "sodium",
    "na+": "sodium",
    "chloride": "chloride",
    "serum chloride": "chloride",
    "cl-": "chloride",
    "ferritin": "ferritin",
    "serum ferritin": "ferritin",
    "crp": "crp",
    "c-reactive protein": "crp",
    "c reactive protein": "crp",
    "hs-crp": "crp",
    "esr": "esr",
    "erythrocyte sedimentation rate": "esr",
    "total protein": "total_protein",
    "serum protein": "total_protein",
    "globulin": "globulin",
    "serum globulin": "globulin",
    "ggt": "ggt",
    "gamma gt": "ggt",
    "gamma-glutamyl transferase": "ggt",
    "direct bilirubin": "bilirubin_direct",
    "bilirubin direct": "bilirubin_direct",
    "conjugated bilirubin": "bilirubin_direct",
}

_CHOLESTEROL_FACTORS: dict[str, float] = {
    "mg/dl": 1.0,
    "mmol/l": 38.67,
}
_ENZYME_FACTORS: dict[str, float] = {
    "u/l": 1.0,
    "iu/l": 1.0,
}

_RATIO_OR_INDEX_FACTORS: dict[str, float] = {
    "": 1.0,
    "ratio": 1.0,
    "index": 1.0,
    "1": 1.0,
}

# Exact conversion multipliers into each analyte's canonical unit.
UNIT_FACTORS: dict[str, dict[str, float]] = {
    "vitamin_d": {
        "ng/ml": 1.0,
        "ug/l": 1.0,
        "nmol/l": 0.4,
    },
    "fasting_glucose": {
        "mg/dl": 1.0,
        "mmol/l": 18.018,
    },
    "total_cholesterol": _CHOLESTEROL_FACTORS,
    "ldl": _CHOLESTEROL_FACTORS,
    "hdl": _CHOLESTEROL_FACTORS,
    "vldl": _CHOLESTEROL_FACTORS,
    "triglycerides": {
        "mg/dl": 1.0,
        "mmol/l": 88.57,
    },
    "hemoglobin": {
        "g/dl": 1.0,
        "gm/dl": 1.0,
        "gms/dl": 1.0,
        "g%": 1.0,
        "gm%": 1.0,
        "g/l": 0.1,
        "gm/l": 0.1,
    },
    "albumin": {
        "g/dl": 1.0,
        "gm/dl": 1.0,
        "gms/dl": 1.0,
        "g%": 1.0,
        "g/l": 0.1,
        "gm/l": 0.1,
    },
    "bun": {
        "mg/dl": 1.0,
        "mmol/l": 2.801,
    },
    "potassium": {
        "mmol/l": 1.0,
        "meq/l": 1.0,
    },
    "alt": _ENZYME_FACTORS,
    "ast": _ENZYME_FACTORS,
    "alp": _ENZYME_FACTORS,
    "ggt": _ENZYME_FACTORS,
    "non_hdl_cholesterol": _CHOLESTEROL_FACTORS,
    "calcium": {
        "mg/dl": 1.0,
        "mmol/l": 4.008,
    },
    "sodium": {
        "mmol/l": 1.0,
        "meq/l": 1.0,
    },
    "chloride": {
        "mmol/l": 1.0,
        "meq/l": 1.0,
    },
    "ferritin": {
        "ng/ml": 1.0,
        "ug/l": 1.0,
    },
    "crp": {
        "mg/l": 1.0,
        "mg/dl": 10.0,
    },
    "esr": {
        "mm/hr": 1.0,
        "mm/1st hr": 1.0,
        "mm/h": 1.0,
    },
    "total_protein": {
        "g/dl": 1.0,
        "gm/dl": 1.0,
        "g/l": 0.1,
    },
    "globulin": {
        "g/dl": 1.0,
        "gm/dl": 1.0,
        "g/l": 0.1,
    },
    "bilirubin_direct": {
        "mg/dl": 1.0,
        "umol/l": 0.05848,
    },
    "egfr": {
        "ml/min/1.73m2": 1.0,
        "ml/min": 1.0,
    },
    "hba1c": {
        "%": 1.0,
        "percent": 1.0,
    },
    "pcv": {
        "%": 1.0,
        "percent": 1.0,
        "l/l": 100.0,
        "ratio": 100.0,
    },
    "mcv": {
        "fl": 1.0,
        "um^3": 1.0,
    },
    "rbc": {
        "10^6/ul": 1.0,
        "10^6/cumm": 1.0,
        "10^6/cmm": 1.0,
        "10^6/mm3": 1.0,
        "mill/ul": 1.0,
        "mill/cumm": 1.0,
        "mill/cmm": 1.0,
        "mill/mm3": 1.0,
        "million/ul": 1.0,
        "million/cumm": 1.0,
        "millions/cumm": 1.0,
        "m/ul": 1.0,
        "10^12/l": 1.0,
        "10^3/ul": 0.001,
        "k/ul": 0.001,
    },
    "creatinine": {
        "mg/dl": 1.0,
        "umol/l": 0.011312,
    },
    "uric_acid": {
        "mg/dl": 1.0,
        "umol/l": 0.01681,
        "mmol/l": 16.811,
    },
    "bilirubin_total": {
        "mg/dl": 1.0,
        "umol/l": 0.05848,
    },
    "vitamin_b12": {
        "pg/ml": 1.0,
        "ng/l": 1.0,
    },
    "tsh": {
        "miu/l": 1.0,
        "uiu/ml": 1.0,
        "mu/l": 1.0,
    },
    "free_t3": {
        "pg/ml": 1.0,
        "pmol/l": 0.651,
    },
    "free_t4": {
        "ng/dl": 1.0,
        "pmol/l": 0.0777,
        "ng/l": 0.1,
    },
    "ast_alt_ratio": _RATIO_OR_INDEX_FACTORS,
    "ldl_hdl_ratio": _RATIO_OR_INDEX_FACTORS,
    "hdl_ldl_ratio": _RATIO_OR_INDEX_FACTORS,
    "tc_hdl_ratio": _RATIO_OR_INDEX_FACTORS,
    "tg_hdl_ratio": _RATIO_OR_INDEX_FACTORS,
    "ag_ratio": _RATIO_OR_INDEX_FACTORS,
    "bun_creatinine_ratio": _RATIO_OR_INDEX_FACTORS,
    "mentzer_index": _RATIO_OR_INDEX_FACTORS,
    "rdwi": _RATIO_OR_INDEX_FACTORS,
    "green_king_index": _RATIO_OR_INDEX_FACTORS,
}

UNMAPPED_VALID_UNITS = frozenset({
    "mg/dl",
    "g/dl",
    "gm/dl",
    "g/l",
    "u/l",
    "iu/l",
    "mmol/l",
    "umol/l",
    "nmol/l",
    "pmol/l",
    "ng/ml",
    "pg/ml",
    "ug/l",
    "ug/dl",
    "ng/l",
    "ng/dl",
    "pg/dl",
    "miu/l",
    "miu/ml",
    "mlu/ml",
    "uiu/ml",
    "iu/ml",
    "u/ml",
    "meq/l",
    "%",
    "/ul",
    "/cumm",
    "/cmm",
    "/mm3",
    "10^3/ul",
    "10^6/ul",
    "10^9/l",
    "10^12/l",
    "k/ul",
    "fl",
    "pg",
    "mm/hr",
    "sec",
    "seconds",
    "ml/min/1.73m2",
    "ratio",
    "index",
})


@dataclass(frozen=True)
class EvaluatedReading:
    """Deterministic clinical evaluation output for a single biomarker reading."""

    canonical_name: str
    display_name: str
    raw_name: str
    value: float
    unit: str
    ref_min: float | None
    ref_max: float | None
    status: str
    panel: str = "Other / Ratios"
    loinc_code: str | None = None


_RATIO_OR_INDEX_NAME_RE = re.compile(
    r"\b(?:ratio|index)\b|\brdwi\b|mentzer|green\s*(?:and|&)\s*king",
    re.IGNORECASE,
)


def _lookup_alias(candidate: str) -> str | None:
    """Resolve a normalized alias token via direct or dot-collapsed lookup."""
    if candidate in ALIAS_TO_CANONICAL:
        return ALIAS_TO_CANONICAL[candidate]
    collapsed = re.sub(r"\.(?=[a-z])|\.(?=\s|$)", "", candidate)
    collapsed = re.sub(r"\s+", " ", collapsed).strip()
    return ALIAS_TO_CANONICAL.get(collapsed)


def normalize_analyte_name(raw_name: str) -> tuple[str, str]:
    """Map an arbitrary lab analyte label to (canonical_name, display_name), isolating ratios."""
    cleaned_raw = re.sub(r"\s+", " ", (raw_name or "").strip())
    if not cleaned_raw:
        return "unknown_biomarker", "Unknown Biomarker"

    lowered = cleaned_raw.replace("\u2013", "-").replace("\u2014", "-")
    lowered = lowered.rstrip(":*#, ").strip().lower()
    if not lowered:
        return "unknown_biomarker", "Unknown Biomarker"

    direct = _lookup_alias(lowered)
    if direct:
        return direct, DISPLAY_NAMES[direct]

    # Isolate calculated ratios/indices BEFORE prefix stripping or slash splitting
    # so "SGOT/SGPT Ratio" or "LDL/HDL Ratio" never collapses onto ast or ldl.
    is_ratio_or_index = bool(_RATIO_OR_INDEX_NAME_RE.search(lowered))

    # Strip common specimen prefixes/suffixes without losing multi-word names.
    stripped = re.sub(
        r"^(?:whole\s+blood|serum|plasma|blood|s\.|p\.|s)\s+", "", lowered
    ).strip()
    stripped = re.sub(
        r"(?:\s*[-,]\s*(?:serum|plasma|blood|whole\s+blood)|\s*\((?:serum|plasma|blood|edta|whole\s+blood)\))$",
        "",
        stripped,
    ).strip()
    for candidate in (stripped, re.sub(r"^(\w[^,]+),\s*(.+)$", r"\2 \1", stripped).strip()):
        match = _lookup_alias(candidate)
        if match:
            return match, DISPLAY_NAMES[match]

    if not is_ratio_or_index:
        # Try matching base before parentheses or token inside parentheses, e.g. "Serum Potassium (K+)".
        paren_match = re.search(r"\(([^)]+)\)", stripped)
        if paren_match:
            inside = paren_match.group(1).strip()
            outside = re.sub(r"\s*\([^)]*\)\s*", " ", stripped).strip()
            for candidate in (outside, inside):
                match = _lookup_alias(candidate)
                if match:
                    return match, DISPLAY_NAMES[match]

        # Only map slash-separated parts when ALL recognized parts agree on the SAME single analyte
        # (e.g. "SGPT / ALT" -> alt). Cross-analyte ratios like "LDL/HDL" stay distinct.
        if "/" in stripped:
            parts = [p.strip() for p in stripped.split("/") if p.strip()]
            part_matches = [_lookup_alias(part) for part in parts]
            distinct = {m for m in part_matches if m is not None}
            if len(distinct) == 1 and all(m is not None for m in part_matches):
                canonical = next(iter(distinct))
                return canonical, DISPLAY_NAMES[canonical]

    fallback_key = re.sub(r"[^a-z0-9]+", "_", lowered).strip("_") or "unknown_biomarker"
    return fallback_key, cleaned_raw


def normalize_unit_str(unit: str | None) -> str:
    """Canonicalize whitespace, micro symbols, cubic mm notation, and superscripts."""
    if not unit:
        return ""
    text = unit.strip().lower()
    text = text.replace("\u00b5", "u").replace("\u03bc", "u")
    text = text.replace("\u00b9\u00b2", "^12").replace("\u00b2", "^2")
    text = (
        text.replace("\u00b3", "^3")
        .replace("\u2075", "^5")
        .replace("\u2076", "^6")
        .replace("\u2079", "^9")
    )
    text = text.replace("\u00d7", "x")
    text = re.sub(r"\bmc(?=(?:u|iu|mol|g)\b)", "u", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s*/\s*", "/", text)
    text = re.sub(r"^x\s*", "", text)
    text = text.replace("cu.mm", "cumm").replace("cu mm", "cumm").replace("c.mm", "cmm")
    text = text.replace("/mm^3", "/mm3")
    return text.strip()


def _scale_value(value: float, factor: float) -> float:
    """Multiply float using Decimal string representation to avoid binary float noise."""
    if factor == 1.0:
        return float(value)
    return float(Decimal(str(value)) * Decimal(str(factor)))


def _resolve_cell_count_factor(norm_unit: str, *, allow_lakh: bool) -> float | None:
    """Resolve conversion factor to /uL for platelet or leukocyte count variants."""
    if not norm_unit:
        return None
    if allow_lakh:
        if "lakh" in norm_unit or "lac" in norm_unit:
            return 100000.0
        if norm_unit in {"10^5/ul", "10^5/cumm", "10^5/cmm", "10^5/mm3"}:
            return 100000.0
    if norm_unit in {
        "10^3/ul",
        "10^3/cumm",
        "10^3/cmm",
        "10^3/mm3",
        "k/ul",
        "thou/ul",
        "thous/ul",
        "thou/cumm",
        "thous/cumm",
        "thousands/ul",
        "thousand/ul",
        "thousand/cumm",
        "10^9/l",
    }:
        return 1000.0
    if norm_unit in {"/ul", "/cumm", "/cmm", "/mm3", "cells/ul", "cells/cumm", "cells/cmm", "cells/mm3", "ul"}:
        return 1.0
    return None


def convert_to_canonical_unit(
    canonical_name: str,
    value: float,
    unit: str | None,
    ref_min: float | None = None,
    ref_max: float | None = None,
) -> tuple[float, str, float | None, float | None, bool]:
    """
    Convert reading value and bounds into canonical units.

    Returns (value, unit, ref_min, ref_max, conversion_ok).
    When conversion fails, raw values and unit are preserved and conversion_ok=False.
    """
    raw_unit = (unit or "").strip()
    norm_unit = normalize_unit_str(raw_unit)

    if not math.isfinite(value):
        return value, raw_unit, ref_min, ref_max, False
    if ref_min is not None and not math.isfinite(ref_min):
        return value, raw_unit, ref_min, ref_max, False
    if ref_max is not None and not math.isfinite(ref_max):
        return value, raw_unit, ref_min, ref_max, False

    if canonical_name in {"platelets", "wbc"}:
        factor = _resolve_cell_count_factor(norm_unit, allow_lakh=(canonical_name == "platelets"))
        if factor is None:
            return value, raw_unit, ref_min, ref_max, False
        return (
            _scale_value(value, factor),
            CANONICAL_UNITS[canonical_name],
            _scale_value(ref_min, factor) if ref_min is not None else None,
            _scale_value(ref_max, factor) if ref_max is not None else None,
            True,
        )

    if canonical_name in UNIT_FACTORS:
        factor = UNIT_FACTORS[canonical_name].get(norm_unit)
        if factor is None:
            return value, raw_unit, ref_min, ref_max, False
        return (
            _scale_value(value, factor),
            CANONICAL_UNITS[canonical_name],
            _scale_value(ref_min, factor) if ref_min is not None else None,
            _scale_value(ref_max, factor) if ref_max is not None else None,
            True,
        )

    # Unmapped analyte: only validate against known standard lab unit strings.
    if norm_unit not in UNMAPPED_VALID_UNITS:
        return value, raw_unit, ref_min, ref_max, False

    return float(value), raw_unit, ref_min, ref_max, True


def compute_status(
    canonical_name: str,
    value: float,
    ref_min: float | None,
    ref_max: float | None,
    conversion_ok: bool = True,
) -> str:
    """
    Compute deterministic clinical status strictly in Python after unit conversion.

    Priority:
      1. CRITICAL (panic thresholds in canonical units, only when conversion_ok)
      2. UNKNOWN (conversion failed, non-finite inputs, or both bounds missing)
      3. LOW
      4. HIGH
      5. BORDERLINE (5% inside-interval edges when both ref_min and ref_max exist)
      6. NORMAL
    """
    if not conversion_ok or not math.isfinite(value):
        return "UNKNOWN"
    if ref_min is not None and not math.isfinite(ref_min):
        return "UNKNOWN"
    if ref_max is not None and not math.isfinite(ref_max):
        return "UNKNOWN"

    # 1. Critical panic thresholds (evaluated strictly in canonical units).
    if canonical_name in CRITICAL_THRESHOLDS:
        crit_low, crit_high = CRITICAL_THRESHOLDS[canonical_name]
        if (crit_low is not None and value < crit_low) or (
            crit_high is not None and value > crit_high
        ):
            return "CRITICAL"

    # 2. Missing or inverted bounds -> UNKNOWN.
    if ref_min is None and ref_max is None:
        return "UNKNOWN"
    if ref_min is not None and ref_max is not None and ref_min > ref_max:
        return "UNKNOWN"

    # 3 & 4. Outside reference interval -> LOW / HIGH.
    if ref_min is not None and value < ref_min:
        return "LOW"
    if ref_max is not None and value > ref_max:
        return "HIGH"

    # 5. Inside-interval 5% borderline check (two-sided bounds only).
    if ref_min is not None and ref_max is not None:
        d_val = Decimal(str(value))
        d_min = Decimal(str(ref_min))
        d_max = Decimal(str(ref_max))
        span = d_max - d_min
        if span > 0:
            margin = Decimal("0.05") * span
            if d_val <= d_min + margin or d_val >= d_max - margin:
                return "BORDERLINE"

    # 6. Normal otherwise.
    return "NORMAL"


def get_biomarker_panel(canonical_name: str) -> str:
    """Return the clinical organ panel for a canonical biomarker key."""
    return PANEL_BY_CANONICAL.get(canonical_name, "Other / Ratios")


def get_loinc_code(canonical_name: str) -> str | None:
    """Return the official LOINC code for a canonical biomarker if mapped."""
    return LOINC_CODES.get(canonical_name)


def get_ucum_unit(unit: str | None) -> str:
    """Return UCUM unit code for FHIR valueQuantity serialization."""
    cleaned = (unit or "").strip()
    return UCUM_UNITS.get(cleaned, cleaned or "1")


def evaluate_reading(
    raw_name: str,
    value: float,
    unit: str | None,
    ref_min: float | None = None,
    ref_max: float | None = None,
) -> EvaluatedReading:
    """Normalize analyte name, convert units, and compute deterministic status."""
    canonical_name, display_name = normalize_analyte_name(raw_name)
    conv_value, conv_unit, conv_min, conv_max, conversion_ok = convert_to_canonical_unit(
        canonical_name=canonical_name,
        value=value,
        unit=unit,
        ref_min=ref_min,
        ref_max=ref_max,
    )
    status = compute_status(
        canonical_name=canonical_name,
        value=conv_value,
        ref_min=conv_min,
        ref_max=conv_max,
        conversion_ok=conversion_ok,
    )
    return EvaluatedReading(
        canonical_name=canonical_name,
        display_name=display_name,
        raw_name=raw_name.strip(),
        value=conv_value,
        unit=conv_unit,
        ref_min=conv_min,
        ref_max=conv_max,
        status=status,
        panel=get_biomarker_panel(canonical_name),
        loinc_code=get_loinc_code(canonical_name),
    )


def get_display_name(canonical_name: str) -> str:
    """Return display label for a canonical biomarker key."""
    if canonical_name in DISPLAY_NAMES:
        return DISPLAY_NAMES[canonical_name]
    return canonical_name.replace("_", " ").title()


def get_canonical_unit(canonical_name: str) -> str:
    """Return canonical unit string if known, else empty string."""
    return CANONICAL_UNITS.get(canonical_name, "")


BIOMARKER_DESCRIPTIONS: dict[str, dict[str, str]] = {
    "hemoglobin": {
        "description": "Oxygen-carrying protein inside red blood cells.",
        "specimen": "Whole blood (EDTA)",
        "limitations": "Hydration status, altitude, and lab analyzer calibration can shift measurements.",
    },
    "hba1c": {
        "description": "Glycated hemoglobin reflecting average blood glucose over ~2–3 months.",
        "specimen": "Whole blood (EDTA)",
        "limitations": "Altered red blood cell lifespan or hemoglobinopathies can affect accuracy.",
    },
    "fasting_glucose": {
        "description": "Blood glucose measured after an overnight fast.",
        "specimen": "Fluoride plasma / serum",
        "limitations": "Requires strict 8–12 hour fasting; acute stress or illness may elevate readings.",
    },
    "total_cholesterol": {
        "description": "Combined circulating cholesterol across HDL, LDL, and VLDL lipoproteins.",
        "specimen": "Serum",
        "limitations": "Does not distinguish protective HDL from atherogenic LDL on its own.",
    },
    "ldl": {
        "description": "Low-density lipoprotein cholesterol, often calculated or directly measured.",
        "specimen": "Serum",
        "limitations": "Friedewald-calculated LDL is less reliable when triglycerides exceed 400 mg/dL.",
    },
    "hdl": {
        "description": "High-density lipoprotein cholesterol involved in reverse cholesterol transport.",
        "specimen": "Serum",
        "limitations": "Should be interpreted alongside triglycerides, LDL, and overall metabolic context.",
    },
    "triglycerides": {
        "description": "Circulating blood fats used for energy storage and transport.",
        "specimen": "Serum",
        "limitations": "Sensitive to recent meals and alcohol intake if not strictly fasting.",
    },
    "tsh": {
        "description": "Pituitary hormone regulating thyroid gland hormone production.",
        "specimen": "Serum",
        "limitations": "Diurnal variation and biotin supplements can interfere with immunoassays.",
    },
    "alt": {
        "description": "Alanine aminotransferase (SGPT), an enzyme predominantly found in liver cells.",
        "specimen": "Serum",
        "limitations": "Reference intervals vary across laboratories and assay temperatures.",
    },
    "ast": {
        "description": "Aspartate aminotransferase (SGOT), an enzyme found in liver, heart, and skeletal muscle.",
        "specimen": "Serum",
        "limitations": "Strenuous exercise or muscle injury can elevate AST independently of the liver.",
    },
    "creatinine": {
        "description": "Muscle metabolism byproduct cleared primarily by the kidneys.",
        "specimen": "Serum",
        "limitations": "Affected by muscle mass, hydration, and high-protein intake.",
    },
    "vitamin_d": {
        "description": "25-hydroxyvitamin D, the primary circulating marker of vitamin D status.",
        "specimen": "Serum",
        "limitations": "Assay methods (LC-MS/MS vs immunoassay) and seasonal sunlight cause variation.",
    },
    "vitamin_b12": {
        "description": "Essential water-soluble vitamin supporting nerve function and red blood cell formation.",
        "specimen": "Serum",
        "limitations": "Serum B12 may not always reflect cellular B12 activity without clinical correlation.",
    },
}


def get_biomarker_metadata(canonical_name: str) -> dict[str, object]:
    """Return structured registry metadata for a canonical biomarker."""
    aliases = sorted(
        alias for alias, target in ALIAS_TO_CANONICAL.items() if target == canonical_name
    )
    info = BIOMARKER_DESCRIPTIONS.get(canonical_name, {})
    return {
        "canonical_name": canonical_name,
        "display_name": get_display_name(canonical_name),
        "canonical_unit": get_canonical_unit(canonical_name),
        "panel": get_biomarker_panel(canonical_name),
        "loinc_code": get_loinc_code(canonical_name),
        "ucum_unit": get_ucum_unit(get_canonical_unit(canonical_name)),
        "aliases": aliases,
        "description": info.get(
            "description",
            "Laboratory biomarker normalized by the MediTrack deterministic clinical registry.",
        ),
        "specimen": info.get("specimen", "Serum / Whole blood"),
        "limitations": info.get(
            "limitations",
            "Interpret alongside laboratory-specific reference intervals and clinician review.",
        ),
        "rule_version": RULE_VERSION,
        "rule_source": RULE_SOURCE,
    }


def explain_status_reason(
    canonical_name: str,
    value: float,
    unit: str,
    ref_min: float | None,
    ref_max: float | None,
    status: str,
) -> str:
    """Return a deterministic audit explanation of why a clinical status was assigned."""
    if status == "CRITICAL" and canonical_name in CRITICAL_THRESHOLDS:
        crit_low, crit_high = CRITICAL_THRESHOLDS[canonical_name]
        if crit_low is not None and value < crit_low:
            return f"Value {value:g} {unit} is below critical panic threshold (< {crit_low:g} {unit})."
        if crit_high is not None and value > crit_high:
            return f"Value {value:g} {unit} exceeds critical panic threshold (> {crit_high:g} {unit})."
    if status == "UNKNOWN":
        if ref_min is None and ref_max is None:
            return "No numeric reference bounds were reported, or unit conversion was unsupported."
        if ref_min is not None and ref_max is not None and ref_min > ref_max:
            return f"Reported reference bounds are inverted ({ref_min:g} > {ref_max:g})."
        return "Unit conversion to canonical clinical unit could not be validated."
    if status == "LOW" and ref_min is not None:
        return f"Value {value:g} {unit} is below the lower reference bound ({ref_min:g} {unit})."
    if status == "HIGH" and ref_max is not None:
        return f"Value {value:g} {unit} exceeds the upper reference bound ({ref_max:g} {unit})."
    if status == "BORDERLINE" and ref_min is not None and ref_max is not None:
        margin = round(0.05 * (ref_max - ref_min), 4)
        return (
            f"Value {value:g} {unit} lies within the 5% edge zone (±{margin:g} {unit}) "
            f"of [{ref_min:g}, {ref_max:g}] {unit}."
        )
    if status == "NORMAL":
        return f"Value {value:g} {unit} falls safely within the reported reference interval."
    return f"Evaluated deterministically under rule version {RULE_VERSION}."
