# MediTrack AI — Frontend Architecture & Design Assumptions

This document records the product, visual system, clinical safety, and engineering decisions made for the MediTrack AI frontend (`frontend/`). No backend API contracts, deterministic `Decimal` clinical range logic, or privacy guardrails were altered.

## 1. Typography & Local Font Bundling
- **Font Selection:** Bundled offline **Schibsted Grotesk** (`@fontsource/schibsted-grotesk`, weights 500/600/700/800) for display headings paired with **Figtree** (`@fontsource/figtree`, weights 400/500/600/700) for clinical body copy and **JetBrains Mono** (`@fontsource/jetbrains-mono`, weights 400/500/600) with `tabular-nums` for clinical measurements, LOINC codes, reference intervals, and dates.
  - *Rationale:* Eliminates generic font defaults while giving clinical tables distinct numeral alignment and offline zero-network reliability.
- **No Unsolicited Kickers:** Display headlines carry hierarchy directly without stacked uppercase kickers.

## 2. Visual System & Hematologic Palette
- **Cohesive Hematologic Obsidian System:** `#090507` deep oxblood-obsidian ground, `#12090D` elevated surfaces, `#1B0F14` inset surfaces, `#2C1B22` hairline borders, `#F8F2F3` warm alabaster primary ink, `#CABAC0` secondary ink, and `#B5A0A8` muted metadata (all text pairs clearing WCAG AA 4.5:1 contrast).
- **Arterial Crimson Accent & Semantic Restraint:** `#C8102E` (`hover: #DC2140`) serves as the single primary brand action accent per screen harmonized with living arterial blood flow; `#FDA4AF` highlights interactive clinical links; semantic badges (`CRITICAL`, `HIGH`, `LOW`, `BORDERLINE`, `NORMAL`, `UNKNOWN`) use high-contrast tinted surfaces calibrated for dark obsidian backgrounds.
- **Translucent Upload Console (`#workspace-panel`):** Uses `bg-[#10060A]/68 backdrop-blur-lg` with `border-[#FDA4AF]/22` and subtle top specular edge highlight so the diagonal 3D bloodstream refracts cleanly behind and around the `"Analyze Lab Document"` workspace while keeping form controls high-contrast.
- **Monochrome Clinical Print Override:** `@media print` switches cleanly to `#FFFFFF` paper and `#0F172A` black ink (including Recharts SVG axis/line overrides), strips `.no-print` chrome, and automatically expands flagged biomarker clinical notes and doctor questions.

## 3. Full-Viewport Diagonal 3D Biological Studio (`BloodStream3D.tsx`)
- **Viewport-Adaptive Diagonal Trajectory:** Computes aspect-aware `CatmullRomCurve3` diagonal trajectories (`buildViewportControlPoints`) spanning bottom-left through `#workspace-panel` to top-right across portrait mobile (`390x844`), desktop (`1280x900`), and ultrawide (`2560x700`) viewports, backed by a clip-space volumetric arterial plasma backdrop shader and a secondary deep-capillary stream for microscopic depth-of-field.
- **Subsurface Erythrocytes, Smooth Organic Leukocytes & Gaussian Plasma Wisps:** Uses single-draw-call `InstancedMesh` pools for neutral-luminance biconcave erythrocytes with hemoglobin Fresnel subsurface scattering (`onBeforeCompile`) so `Anemia (Low Hb)` renders unmistakably hypochromic coral-rose vs saturated arterial crimson; indexed harmonic `SphereGeometry` leukocytes with translucent Fresnel halos and 3-lobed glowing nuclei (zero flat triangle facets); smooth lenticular platelets; Gaussian-falloff fluid plasma wisps; and circular bokeh particles driven by a ~68 BPM systolic/dicrotic pulse, smooth state cross-fading, and cursor wake physics.
- **Graceful Degradation & Lifecycle Controls:** Pauses `requestAnimationFrame` automatically when `document.hidden` is true or user clicks `Stream: Paused` (`#stream-toggle-button`), renders a `ResizeObserver`-synced static diagonal 2D canvas composition when WebGL is unavailable or under `prefers-reduced-motion: reduce`, and stays isolated to the `Upload Report` tab so `Report Breakdown` and `Trend Tracker` remain calm and scannable.

## 4. Clinical Readability, Motion & Latency Measurement
- **Zero Misleading Intermediate Numbers:** `useCountUp` initializes at the true target value (`safeTarget`) and animates only on subsequent transitions over `260ms` cubic ease-out.
- **Client-Observed Upload Latency:** `MediTrackDashboard` records round-trip wall-clock duration client-side per `report_id` and displays it beside the active `provider_used` badge (`Analyzed via Groq / Gemini / OpenRouter / Offline Mock · X.Xs`).
- **Auto-Expanded Primary Finding:** Sorts biomarker rows by clinical severity (`CRITICAL` -> `HIGH` -> `LOW` -> `BORDERLINE` -> `NORMAL` -> `UNKNOWN`) and auto-expands the highest-priority flagged row (`#1`) for immediate doctor-question visibility.
