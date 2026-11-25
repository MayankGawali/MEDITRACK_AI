# MediTrack AI — Frontend Architecture & Design Assumptions

This document records the product, visual system, clinical safety, and engineering decisions made while redesigning the MediTrack AI frontend (`frontend/`). No backend API contracts, deterministic `Decimal` clinical range logic, or privacy guardrails were altered.

## 1. Typography & Local Font Bundling
- **Font Selection:** Replaced generic `Inter` body text with bundled offline **IBM Plex Sans** (`@fontsource/ibm-plex-sans`, weights 400/500/600) paired with **Inter Tight** (`@fontsource/inter-tight`, weights 600/700) for display headings and **JetBrains Mono** (`@fontsource/jetbrains-mono`, weights 400/500/600) with `tabular-nums` for clinical measurements, LOINC codes, reference intervals, and dates.
  - *Rationale:* Eliminates Impeccable's `[overused-font]` anti-pattern on `Inter` while giving clinical tables distinct numeral shapes and offline zero-network reliability.
- **No Unsolicited Kickers:** Removed uppercase kicker labels directly above display headings so `<h1>` headlines carry visual hierarchy cleanly on their own.

## 2. Visual System & Surface Tokens
- **Strict Neutral Palette:** `#FAFAFA` page background, `#FFFFFF` elevated surfaces, `1px solid #E5E5E5` hairline borders, `16px` card radius (`rounded-2xl`), `12px` button radius (`rounded-xl`), `8px` input radius (`rounded-lg`), resting shadow `0 1px 2px rgba(0,0,0,0.04)` and hover shadow `0 8px 24px rgba(0,0,0,0.06)` with `-2px` elevation (`hover:-translate-y-0.5`).
- **Single Brand Accent + Semantic Restraint:** `#0F766E` (`hover: #0D655E`) is the sole UI action/navigation accent. `#C8102E` is restricted strictly to 3D oxygenated Red Blood Cells and `CRITICAL` clinical alerts (meeting WCAG AA 5.37:1 contrast on pale crimson/white surfaces).
- **Accessible Text Contrast:** Replaced low-contrast `#94A3B8` on readable micro-copy with `#475569` across captions, helper labels, and LOINC tags so all readable UI copy clears WCAG 4.5:1 contrast.
- **Non-Sticky Header Navigation:** Kept the top header non-sticky (`relative z-30`) with wrapping tab pills on narrow mobile viewports (`390px`) so scrolling into results or charts never obscures section titles or clips tab labels.

## 3. Interactive 3D Biological Studio (`BloodStream3D.tsx`)
- **Three.js `InstancedMesh` Architecture:** Uses vanilla `three` with single-draw-call `InstancedMesh` pools (custom bottom-to-top `LatheGeometry` biconcave RBCs with outward-facing normals, frosted-pearl WBC shells with `#0F766E` nuclei, `#D97706` platelet fragments, and biomarker micro-molecules) streaming along a right-framed 3D `CatmullRomCurve3` S-curve (`x: -1.5 -> 12.5`) so left hero copy stays unobstructed.
- **Headless / Software WebGL Compatibility:** Uses alpha-blended `MeshPhysicalMaterial` (`clearcoat` + `sheen`) for translucent WBC shells rather than multi-pass `transmission`, preventing double-pass GPU stalls on software WebGL (SwiftShader) and preserving 60fps.
- **Graceful Degradation & Lifecycle Controls:** Pauses `requestAnimationFrame` automatically when `document.hidden` is true or user clicks `Stream: Paused` (`#stream-toggle-button`), renders a static right-framed SVG studio composition under `prefers-reduced-motion: reduce`, and falls back seamlessly if WebGL context creation fails.
- **Tab Isolation:** The 3D studio hero renders only on the `Upload Report` tab (`activeTab === "upload"`) and collapses immediately on `Report Breakdown` and `Trend Tracker` so clinical reading surfaces remain distraction-free.

## 4. Clinical Readability, Motion & Latency Measurement
- **Zero Misleading Intermediate Numbers:** `useCountUp` initializes at the true target value (`safeTarget`) and animates only on subsequent value transitions over `260ms` cubic ease-out, ensuring lab values (e.g., `13.5 g/dL`) and KPI totals never display inaccurate intermediate numbers on first paint.
- **Restrained Entrance Motion:** Content panels animate smoothly (`220ms`, `opacity: 0.72 -> 1`, `translateY(8px -> 0)`, capped `140ms` stagger) and collapse cleanly under `prefers-reduced-motion: reduce`.
- **Client-Observed Upload Latency:** Because `POST /api/reports/upload` returns extraction results synchronously without adding new backend fields, `MediTrackDashboard` records round-trip wall-clock duration client-side per `report_id` and displays it beside the active `provider_used` badge (`Analyzed via Groq / Gemini / OpenRouter / Offline Mock · X.Xs`).
- **Auto-Expanded Primary Finding & Monochrome Print:** Sorts biomarker rows by clinical severity (`CRITICAL` -> `HIGH` -> `LOW` -> `BORDERLINE` -> `NORMAL` -> `UNKNOWN`), auto-expands the highest-priority flagged row (`#1`) for immediate doctor-question visibility, and forces clean monochrome print tables (`@media print`) with all flagged clinical notes visible.
