---
name: clinical-range-engine
description: >-
  Deterministic clinical biomarker normalization, unit conversion, and status
  evaluation rules for MediTrack. Use when implementing, modifying, or testing
  analyte aliases, unit conversions, nullable reference bounds, 5% borderline
  math, panic thresholds, or UNKNOWN status handling.
---

# Clinical Range Engine

All biomarker status computation MUST execute deterministically in Python after
unit conversion. Never delegate status classification, threshold comparisons, or
unit math to an LLM.

## Status Enum

Every evaluated reading MUST produce one of these exact strings:

`CRITICAL` | `LOW` | `HIGH` | `BORDERLINE` | `NORMAL` | `UNKNOWN`

## Evaluation Pipeline (Strict Order)

1. **Alias Normalization**
   - Normalize whitespace, punctuation, parenthetical codes, and case before lookup.
   - Map variant Indian and international lab labels to canonical analyte keys, e.g.:
     - `Hb`, `Hemoglobin`, `Haemoglobin`, `HGB` -> `hemoglobin`
     - `Platelet Count`, `Platelets`, `PLT` -> `platelets`
     - `FBS`, `Fasting Blood Sugar`, `Glucose Fasting`, `Blood Glucose (F)` -> `glucose_fasting`
     - `ALT`, `SGPT`, `ALT (SGPT)`, `Alanine Aminotransferase` -> `alt`
     - `AST`, `SGOT`, `AST (SGOT)`, `Aspartate Aminotransferase` -> `ast`
     - `25-OH Vitamin D`, `Vitamin D`, `25-Hydroxy Vitamin D`, `Vit D Total` -> `vitamin_d`
     - `Potassium`, `Serum Potassium`, `K+` -> `potassium`
     - `Total Cholesterol`, `Cholesterol Total` -> `total_cholesterol`
     - `LDL`, `LDL Cholesterol`, `HDL`, `HDL Cholesterol`, `Triglycerides`, `TG` -> canonical lipid keys
   - Preserve the original `raw_name` alongside `canonical_name` for auditability.

2. **Validated Unit Conversions**
   - Normalize unit strings (case, micro symbols `µ`/`u`, spaces, `/cumm`, `/cmm`, `/mm3`, `/µL`, `/uL`) before conversion.
   - Convert both the numeric reading and (when compatible) report reference bounds into the canonical unit **before** evaluating thresholds:
     - **Platelets** (canonical: `10^3/uL`):
       - `lakh/cumm`, `lakh/uL`, `lakhs/cmm`, `10^5/uL`: multiply by `100.0` (e.g., `1.65 lakh/cumm` = `165.0 × 10^3/uL`)
       - `/cumm`, `/cmm`, `/mm3`, `/uL`, `cells/uL`: multiply by `0.001`
       - `10^9/L`, `K/uL`, `10^3/uL`: multiply by `1.0`
     - **Vitamin D (25-OH)** (canonical: `ng/mL`):
       - `nmol/L`: divide by `2.496` (or multiply by `0.400641`)
       - `ng/mL`, `ug/L`: multiply by `1.0`
     - **Glucose** (canonical: `mg/dL`):
       - `mmol/L`: multiply by `18.0182`
       - `mg/dL`: multiply by `1.0`
     - **Lipids** (canonical: `mg/dL`):
       - Cholesterol (`Total`, `HDL`, `LDL`, `VLDL`, `Non-HDL`) `mmol/L`: multiply by `38.67`
       - Triglycerides `mmol/L`: multiply by `88.57`
       - `mg/dL`: multiply by `1.0`
     - **Hemoglobin** (canonical: `g/dL`):
       - `g/L`: multiply by `0.1`
       - `g/dL`, `g%`, `gm/dL`, `gm%`: multiply by `1.0`
     - **Potassium (`K+`)** (canonical: `mmol/L`):
       - `mEq/L`: multiply by `1.0` (monovalent ion equivalence)
       - `mmol/L`: multiply by `1.0`
   - **Never** apply lipid conversion factors to glucose or vice versa, and never guess unknown units.

3. **`UNKNOWN` Handling**
   - Return `UNKNOWN` immediately if:
     - The measured value is `None`, non-numeric, `NaN`, or non-finite (`inf`, `-inf`).
     - The reading unit is unrecognized or incompatible with the analyte's canonical unit (do not run threshold math on unvalidated units).
     - Both `ref_low` and `ref_high` are `None` (no evaluable reference bound) AND no applicable panic threshold triggered.

4. **Post-Conversion Panic Thresholds (`CRITICAL`)**
   - Evaluate panic thresholds **only after** successful unit conversion to canonical units.
   - If `critical_low is not None and value <= critical_low` OR `critical_high is not None and value >= critical_high`, return `CRITICAL`.
   - Panic thresholds override `LOW`, `HIGH`, `BORDERLINE`, and `NORMAL`.

5. **Out-of-Range Checks (`LOW` / `HIGH`)**
   - If `ref_low is not None and value < ref_low`: return `LOW`.
   - If `ref_high is not None and value > ref_high`: return `HIGH`.

6. **5% Inside-Interval Borderline Math (`BORDERLINE`)**
   - Evaluated **strictly inside** the reference interval (`ref_low <= value <= ref_high`):
   - **Two-sided interval** (`ref_low is not None and ref_high is not None`):
     - Let `span = ref_high - ref_low`. If `span <= 0`, skip borderline division and handle invalid/point range safely.
     - Margin = `0.05 * span`.
     - Return `BORDERLINE` if `value <= ref_low + margin` OR `value >= ref_high - margin`.
   - **Single-sided lower bound** (`ref_low is not None and ref_high is None`, e.g., HDL or eGFR):
     - If `ref_low > 0`: margin = `0.05 * abs(ref_low)`; return `BORDERLINE` if `value <= ref_low + margin`.
   - **Single-sided upper bound** (`ref_low is None and ref_high is not None`, e.g., ALT `<= 40 U/L`, LDL `<= 100 mg/dL`):
     - If `ref_high > 0`: margin = `0.05 * abs(ref_high)`; return `BORDERLINE` if `value >= ref_high - margin`.

7. **Otherwise `NORMAL`**
   - If inside all applicable bounds and outside panic and 5% borderline zones, return `NORMAL`.

## Verification Checklist

- Test every unit conversion round-trip and invalid/mismatched unit fallback to `UNKNOWN`.
- Test nullable single-sided bounds (`ref_low=None` and `ref_high=None` separately, plus both `None` -> `UNKNOWN`).
- Test exact 5% borderline edges for both two-sided and single-sided intervals (e.g., ALT `39 U/L` with `ref_high=40 U/L` -> `BORDERLINE`).
- Test that `CRITICAL` panic thresholds override `LOW`/`HIGH` only after conversion (e.g., `g/L` hemoglobin or `mEq/L` potassium).
