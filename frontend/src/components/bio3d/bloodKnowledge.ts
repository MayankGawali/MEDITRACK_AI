export type BloodLayerKey =
  | "rbc"
  | "reticulocyte"
  | "neutrophil"
  | "lymphocyte"
  | "monocyte"
  | "eosinophil"
  | "basophil"
  | "platelet"
  | "plasma"
  | "plasma_proteins"
  | "electrolytes"
  | "nutrients"
  | "antibodies"
  | "lipoproteins"
  | "oxygen_transport"
  | "clotting";

export type VisualizationModeId =
  | "normal"
  | "immune"
  | "anemia"
  | "lipid"
  | "clotting"
  | "oxygen"
  | "custom";

export type CameraPresetId = "overview" | "microscope" | "cross_section";
export type QualityPresetId = "auto" | "low" | "balanced" | "high";

export type LayerSelectionMap = Record<BloodLayerKey, boolean>;

export interface BiologicalComponentInfo {
  key: BloodLayerKey;
  name: string;
  category: "Cellular Component" | "Cell Fragment" | "Plasma & Proteins" | "Molecular & Gas";
  subtype: string;
  abundance: string;
  sizeNote: string;
  structure: string;
  functionDesc: string;
  clinicalContext: string;
  relatedCanonicals: string[];
  accentColor: string;
  subNotes?: string[];
}

export const BIOLOGICAL_COMPONENTS: Record<BloodLayerKey, BiologicalComponentInfo> = {
  rbc: {
    key: "rbc",
    name: "Red Blood Cells (Erythrocytes)",
    category: "Cellular Component",
    subtype: "Biconcave anucleate erythrocyte",
    abundance: "~4.5–5.9 million / µL (approx. 40–45% of blood volume)",
    sizeNote: "Diameter ~7.5 µm · Lifespan ~120 days",
    structure:
      "Flexible biconcave disc with central pallor depression and no nucleus, maximizing surface area for gas diffusion.",
    functionDesc:
      "Transports oxygen from lungs to tissues and assists carbon dioxide return via hemoglobin.",
    clinicalContext:
      "Evaluated using RBC count, Hemoglobin, Hematocrit (PCV), MCV, MCH, MCHC, and RDW. Routine morphology is assessed via smear, not simulated.",
    relatedCanonicals: ["hemoglobin", "rbc", "pcv", "mcv"],
    accentColor: "#C81E3A",
  },
  reticulocyte: {
    key: "reticulocyte",
    name: "Reticulocytes",
    category: "Cellular Component",
    subtype: "Immature red blood cell (polychromatic erythrocyte)",
    abundance: "~0.5%–2.0% of circulating RBCs in healthy adults",
    sizeNote: "Slightly larger (~8–9 µm) than mature erythrocytes",
    structure:
      "Newly released from bone marrow with residual ribosomal RNA meshwork before maturing into erythrocytes over 1–2 days.",
    functionDesc:
      "Reflects active bone marrow erythropoiesis (new red blood cell production). Precursors remain in bone marrow in health.",
    clinicalContext:
      "Measured via reticulocyte count when ordered separately from a standard CBC.",
    relatedCanonicals: ["rbc", "hemoglobin", "mcv"],
    accentColor: "#9F4B7A",
  },
  neutrophil: {
    key: "neutrophil",
    name: "Neutrophils",
    category: "Cellular Component",
    subtype: "Granulocyte (Polymorphonuclear leukocyte)",
    abundance: "~50%–70% of circulating WBCs",
    sizeNote: "Diameter ~12–15 µm",
    structure:
      "Multilobed nucleus (3–5 connected lobes) with fine neutral-staining cytoplasmic granules.",
    functionDesc:
      "First-responder phagocyte in innate immunity; engulfs bacteria and releases antimicrobial enzymes.",
    clinicalContext:
      "Assessed via Absolute Neutrophil Count (ANC) and differential percentage when included in a CBC differential.",
    relatedCanonicals: ["wbc"],
    accentColor: "#397F79",
  },
  lymphocyte: {
    key: "lymphocyte",
    name: "Lymphocytes",
    category: "Cellular Component",
    subtype: "Agranulocyte (B cells, T cells & NK cells)",
    abundance: "~20%–40% of circulating WBCs",
    sizeNote: "Diameter ~7–12 µm",
    structure:
      "Large dense spherical nucleus occupying most of the cell volume surrounded by a narrow cytoplasm rim.",
    functionDesc:
      "Drives adaptive immunity (B cells produce antibodies; T cells coordinate cellular responses) and innate surveillance (NK cells).",
    clinicalContext:
      "Routine CBC differential reports total lymphocytes only; identifying B, T, or NK subsets requires specialized flow cytometry.",
    relatedCanonicals: ["wbc"],
    accentColor: "#3D6A99",
    subNotes: [
      "B Lymphocytes: Differentiate into antibody-secreting plasma cells.",
      "T Lymphocytes: Helper (CD4+) and cytotoxic (CD8+) cellular immunity.",
      "Natural Killer (NK) Cells: Innate surveillance of stressed or infected cells.",
    ],
  },
  monocyte: {
    key: "monocyte",
    name: "Monocytes",
    category: "Cellular Component",
    subtype: "Agranulocyte (Macrophage precursor)",
    abundance: "~2%–8% of circulating WBCs",
    sizeNote: "Largest circulating WBC (~14–20 µm)",
    structure:
      "Abundant gray-blue cytoplasm with a characteristic kidney- or horseshoe-shaped indented nucleus.",
    functionDesc:
      "Circulating phagocyte that migrates into tissues to differentiate into macrophages and dendritic cells.",
    clinicalContext:
      "Evaluated via monocyte percentage and absolute monocyte count in a CBC differential.",
    relatedCanonicals: ["wbc"],
    accentColor: "#5E7B8C",
  },
  eosinophil: {
    key: "eosinophil",
    name: "Eosinophils",
    category: "Cellular Component",
    subtype: "Granulocyte",
    abundance: "~1%–4% of circulating WBCs",
    sizeNote: "Diameter ~12–17 µm",
    structure:
      "Bilobed (spectacle-shaped) nucleus paired with prominent bright orange-red eosinophilic granules.",
    functionDesc:
      "Participates in allergic inflammation modulation and defense against multicellular parasites.",
    clinicalContext:
      "Evaluated via Absolute Eosinophil Count (AEC) and differential percentage.",
    relatedCanonicals: ["wbc"],
    accentColor: "#D97742",
  },
  basophil: {
    key: "basophil",
    name: "Basophils",
    category: "Cellular Component",
    subtype: "Granulocyte",
    abundance: "<1% of circulating WBCs (rarest granulocyte)",
    sizeNote: "Diameter ~10–14 µm",
    structure:
      "Bilobed or S-shaped nucleus partially obscured by large dark purple-blue basophilic granules containing histamine and heparin.",
    functionDesc:
      "Releases histamine and inflammatory mediators during immediate hypersensitivity and allergic reactions.",
    clinicalContext:
      "Evaluated via basophil differential count; typically very low in healthy peripheral blood.",
    relatedCanonicals: ["wbc"],
    accentColor: "#6B5B95",
  },
  platelet: {
    key: "platelet",
    name: "Platelets (Thrombocytes)",
    category: "Cell Fragment",
    subtype: "Anucleate megakaryocyte fragment",
    abundance: "~150,000–450,000 / µL",
    sizeNote: "Diameter ~2–4 µm (much smaller than RBCs)",
    structure:
      "Small, irregular lenticular disc fragments containing alpha and dense granules with surface adhesion receptors.",
    functionDesc:
      "Essential for primary hemostasis: adheres to injured vessel endothelium, activates, changes shape, and aggregates to form a platelet plug.",
    clinicalContext:
      "Evaluated via Platelet Count and indices (MPV, PDW, PCT) when provided on a CBC.",
    relatedCanonicals: ["platelets"],
    accentColor: "#D4A34E",
  },
  plasma: {
    key: "plasma",
    name: "Blood Plasma Matrix",
    category: "Plasma & Proteins",
    subtype: "Aqueous extracellular fluid (~55% of whole blood)",
    abundance: "~91–92% water, ~7% proteins, ~1–2% solutes",
    sizeNote: "Continuous fluid medium",
    structure:
      "Translucent straw-amber fluid carrying suspended blood cells, proteins, electrolytes, hormones, nutrients, and metabolic waste.",
    functionDesc:
      "Maintains blood volume, blood pressure, pH buffering, temperature distribution, and systemic solute transport.",
    clinicalContext:
      "Assessed indirectly through serum chemistry panels (albumin, total protein, electrolytes, BUN, creatinine).",
    relatedCanonicals: ["albumin", "total_protein", "sodium", "potassium"],
    accentColor: "#C8A96B",
  },
  plasma_proteins: {
    key: "plasma_proteins",
    name: "Plasma Proteins (Albumin, Globulins, Fibrinogen)",
    category: "Plasma & Proteins",
    subtype: "Dissolved macromolecules (scaled molecular representation)",
    abundance: "~6.0–8.3 g/dL total serum protein",
    sizeNote: "Nanometer-scale proteins (not cellular objects)",
    structure:
      "Albumin (~60%) maintains oncotic pressure; Globulins (~35%) support transport & immunity; Fibrinogen (~4%) converts to fibrin in clotting.",
    functionDesc:
      "Regulates fluid balance across capillaries, transports hormones/drugs, and supports coagulation and immunity.",
    clinicalContext:
      "Measured via Serum Albumin, Total Protein, Globulin, and A/G Ratio in Liver Function Tests (LFT).",
    relatedCanonicals: ["albumin", "total_protein", "globulin", "ag_ratio"],
    accentColor: "#6BA39D",
  },
  electrolytes: {
    key: "electrolytes",
    name: "Electrolytes (Na+, K+, Ca2+, Cl-, HCO3-)",
    category: "Molecular & Gas",
    subtype: "Dissolved ionic solutes (conceptual micro-markers)",
    abundance: "Tightly regulated millimolar plasma concentrations",
    sizeNote: "Atomic/ionic scale (conceptual overlay)",
    structure:
      "Dissolved charged ions including Sodium, Potassium, Calcium, Chloride, and Bicarbonate.",
    functionDesc:
      "Maintains nerve conduction, cardiac & skeletal muscle excitability, osmotic balance, and acid-base pH homeostasis.",
    clinicalContext:
      "Measured via Serum Electrolytes / KFT (Sodium, Potassium, Chloride, Calcium).",
    relatedCanonicals: ["potassium", "sodium", "chloride", "calcium"],
    accentColor: "#5E86A4",
  },
  nutrients: {
    key: "nutrients",
    name: "Nutrients, Vitamins & Metabolic Solutes",
    category: "Molecular & Gas",
    subtype: "Dissolved small molecules (glucose, vitamins, urea, creatinine)",
    abundance: "Dynamic post-prandial and fasting plasma ranges",
    sizeNote: "Molecular scale (conceptual micro-particles)",
    structure:
      "Includes glucose, amino acids, fatty acids, water/fat-soluble vitamins, hormones, urea, and creatinine.",
    functionDesc:
      "Supplies cellular energy and cofactors while transporting metabolic byproducts to liver and kidneys for clearance.",
    clinicalContext:
      "Measured via Fasting Glucose, HbA1c, Vitamin D, Vitamin B12, BUN, Creatinine, and Uric Acid.",
    relatedCanonicals: [
      "fasting_glucose",
      "hba1c",
      "vitamin_d",
      "vitamin_b12",
      "creatinine",
      "bun",
    ],
    accentColor: "#8FA876",
  },
  antibodies: {
    key: "antibodies",
    name: "Antibodies & Complement Proteins",
    category: "Plasma & Proteins",
    subtype: "Immunoglobulins (IgG, IgM) & complement cascade",
    abundance: "Part of the gamma-globulin plasma fraction",
    sizeNote: "Y-shaped glycoprotein complexes (~150 kDa)",
    structure:
      "Y-shaped immunoglobulins with two antigen-binding Fab arms and an Fc stem, accompanied by complement cascade proteins.",
    functionDesc:
      "Recognizes and neutralizes pathogens, opsonizes targets for phagocytosis, and activates complement lysis.",
    clinicalContext:
      "Specific immunoglobulins require dedicated serology/electrophoresis beyond a routine CBC.",
    relatedCanonicals: ["globulin", "crp"],
    accentColor: "#7E6BA8",
  },
  lipoproteins: {
    key: "lipoproteins",
    name: "Lipoproteins (LDL, HDL, VLDL & Triglycerides)",
    category: "Molecular & Gas",
    subtype: "Lipid-protein transport micelles (NOT blood cells)",
    abundance: "Measured chemically in mg/dL or mmol/L",
    sizeNote: "LDL ~22 nm · HDL ~8–11 nm (conceptual molecular layer)",
    structure:
      "Spherical phospholipid-apolipoprotein particles carrying hydrophobic cholesterol esters and triglycerides through aqueous plasma.",
    functionDesc:
      "LDL delivers cholesterol to peripheral tissues; HDL participates in reverse cholesterol transport back to the liver; VLDL carries triglycerides.",
    clinicalContext:
      "Connected to Total Cholesterol, LDL, HDL, Triglycerides, and Non-HDL Cholesterol. A routine lipid panel does not count particle size directly.",
    relatedCanonicals: [
      "total_cholesterol",
      "ldl",
      "hdl",
      "triglycerides",
      "vldl",
      "non_hdl_cholesterol",
    ],
    accentColor: "#D99B38",
  },
  oxygen_transport: {
    key: "oxygen_transport",
    name: "Oxygen & Carbon Dioxide Transport",
    category: "Molecular & Gas",
    subtype: "Hemoglobin gas exchange (simplified physiology model)",
    abundance: "~97% O2 bound to hemoglobin; ~3% dissolved in plasma",
    sizeNote: "4 O2 molecules bind per hemoglobin tetramer",
    structure:
      "Oxyhemoglobin displays bright arterial crimson; deoxygenated hemoglobin shifts toward deeper maroon while CO2 travels as bicarbonate and dissolved gas.",
    functionDesc:
      "Demonstrates cooperative oxygen uptake in pulmonary capillaries and release to metabolically active tissues.",
    clinicalContext:
      "Related to Hemoglobin and Hematocrit; actual arterial blood gas saturation requires pulse oximetry or ABG testing.",
    relatedCanonicals: ["hemoglobin", "pcv"],
    accentColor: "#E05263",
  },
  clotting: {
    key: "clotting",
    name: "Platelet Activation & Fibrin Clot Formation",
    category: "Plasma & Proteins",
    subtype: "Simplified 4-stage hemostasis educational sequence",
    abundance: "Triggered locally at vascular injury sites",
    sizeNote: "Cellular plug + polymeric fibrin meshwork",
    structure:
      "Platelets adhere, extend pseudopods (activation), aggregate into a plug, and stabilize via soluble fibrinogen converting into insoluble fibrin strands.",
    functionDesc:
      "Educational demonstration of primary hemostasis (platelets) and secondary hemostasis (coagulation factors & fibrin).",
    clinicalContext:
      "Related to Platelets and coagulation panels (PT/INR, aPTT, Fibrinogen when ordered).",
    relatedCanonicals: ["platelets"],
    accentColor: "#C98B42",
  },
};

export const DEFAULT_LAYERS: LayerSelectionMap = {
  rbc: true,
  reticulocyte: false,
  neutrophil: true,
  lymphocyte: true,
  monocyte: true,
  eosinophil: false,
  basophil: false,
  platelet: true,
  plasma: true,
  plasma_proteins: false,
  electrolytes: false,
  nutrients: false,
  antibodies: false,
  lipoproteins: false,
  oxygen_transport: false,
  clotting: false,
};

export interface VisualizationModeSpec {
  id: VisualizationModeId;
  label: string;
  shortDesc: string;
  layers: LayerSelectionMap;
}

const ALL_FALSE: LayerSelectionMap = {
  rbc: false,
  reticulocyte: false,
  neutrophil: false,
  lymphocyte: false,
  monocyte: false,
  eosinophil: false,
  basophil: false,
  platelet: false,
  plasma: false,
  plasma_proteins: false,
  electrolytes: false,
  nutrients: false,
  antibodies: false,
  lipoproteins: false,
  oxygen_transport: false,
  clotting: false,
};

export const ALL_LAYERS_TRUE: LayerSelectionMap = Object.keys(ALL_FALSE).reduce(
  (acc, key) => ({ ...acc, [key]: true }),
  {} as LayerSelectionMap
);

export const ALL_LAYERS_FALSE: LayerSelectionMap = { ...ALL_FALSE };

export const VISUALIZATION_MODES: Record<VisualizationModeId, VisualizationModeSpec> = {
  normal: {
    id: "normal",
    label: "Normal Blood Flow",
    shortDesc: "Balanced erythrocytes, core leukocytes, platelets, and plasma flow.",
    layers: { ...DEFAULT_LAYERS },
  },
  immune: {
    id: "immune",
    label: "Immune Response",
    shortDesc: "All 5 leukocyte subtypes with antibodies and inflammatory signaling.",
    layers: {
      ...ALL_FALSE,
      rbc: true,
      neutrophil: true,
      lymphocyte: true,
      monocyte: true,
      eosinophil: true,
      basophil: true,
      plasma: true,
      antibodies: true,
    },
  },
  anemia: {
    id: "anemia",
    label: "Anemia Education",
    shortDesc: "Highlights erythrocytes, reticulocytes, and oxygen-carrying hemoglobin concepts.",
    layers: {
      ...ALL_FALSE,
      rbc: true,
      reticulocyte: true,
      plasma: true,
      oxygen_transport: true,
    },
  },
  lipid: {
    id: "lipid",
    label: "Lipid Profile",
    shortDesc: "Explores LDL, HDL, and triglyceride lipoprotein particles separately from blood cells.",
    layers: {
      ...ALL_FALSE,
      rbc: true,
      plasma: true,
      lipoproteins: true,
      nutrients: true,
    },
  },
  clotting: {
    id: "clotting",
    label: "Platelet & Clot Formation",
    shortDesc: "Step-by-step primary hemostasis: adhesion, activation, aggregation, and fibrin mesh.",
    layers: {
      ...ALL_FALSE,
      rbc: true,
      platelet: true,
      plasma: true,
      plasma_proteins: true,
      clotting: true,
    },
  },
  oxygen: {
    id: "oxygen",
    label: "Oxygen Transport",
    shortDesc: "Simplified hemoglobin oxygen binding/release and CO2 transport physiology.",
    layers: {
      ...ALL_FALSE,
      rbc: true,
      plasma: true,
      oxygen_transport: true,
    },
  },
  custom: {
    id: "custom",
    label: "Custom Exploration",
    shortDesc: "Combine any cellular, plasma, and molecular layers freely.",
    layers: { ...DEFAULT_LAYERS },
  },
};

export interface StudioVisualSettings {
  cellDensity: number; // 0.4 .. 1.4
  animationSpeed: number; // 0.2 .. 2.0
  particleDensity: number; // 0.3 .. 1.5
  scale: number; // 0.7 .. 1.3
  lightingIntensity: number; // 0.5 .. 1.6
  backgroundIntensity: number; // 0.4 .. 1.4
  depthOfField: boolean;
  cameraSensitivity: number; // 0.4 .. 1.8
  showLabels: boolean;
  motionIntensity: number; // 0.3 .. 1.6
  quality: QualityPresetId;
}

export const DEFAULT_VISUAL_SETTINGS: StudioVisualSettings = {
  cellDensity: 1.0,
  animationSpeed: 1.0,
  particleDensity: 1.0,
  scale: 1.0,
  lightingIntensity: 1.0,
  backgroundIntensity: 1.0,
  depthOfField: true,
  cameraSensitivity: 1.0,
  showLabels: true,
  motionIntensity: 1.0,
  quality: "balanced",
};

export const LAYER_GROUPS: Array<{
  title: string;
  items: Array<{ key: BloodLayerKey; label: string; color: string }>;
}> = [
  {
    title: "Cellular Components",
    items: [
      { key: "rbc", label: "Red Blood Cells", color: "#C81E3A" },
      { key: "reticulocyte", label: "Reticulocytes", color: "#9F4B7A" },
      { key: "neutrophil", label: "Neutrophils", color: "#397F79" },
      { key: "lymphocyte", label: "Lymphocytes", color: "#3D6A99" },
      { key: "monocyte", label: "Monocytes", color: "#5E7B8C" },
      { key: "eosinophil", label: "Eosinophils", color: "#D97742" },
      { key: "basophil", label: "Basophils", color: "#6B5B95" },
      { key: "platelet", label: "Platelets", color: "#D4A34E" },
    ],
  },
  {
    title: "Plasma & Molecular Layers",
    items: [
      { key: "plasma", label: "Blood Plasma", color: "#C8A96B" },
      { key: "plasma_proteins", label: "Plasma Proteins", color: "#6BA39D" },
      { key: "electrolytes", label: "Electrolytes", color: "#5E86A4" },
      { key: "nutrients", label: "Nutrients & Solutes", color: "#8FA876" },
      { key: "antibodies", label: "Antibodies & Ig", color: "#7E6BA8" },
      { key: "lipoproteins", label: "Lipoproteins (LDL/HDL)", color: "#D99B38" },
      { key: "oxygen_transport", label: "O2 / CO2 Transport", color: "#E05263" },
      { key: "clotting", label: "Clot & Fibrin Mesh", color: "#C98B42" },
    ],
  },
];

import type { ReportDetail } from "@/lib/types";

export interface ReportSimulationProfile {
  mode: VisualizationModeId;
  layers: LayerSelectionMap;
  settings: StudioVisualSettings;
  focusLayer: BloodLayerKey;
  summaryLabel: string;
  highlights: string[];
}

const FLAGGED = new Set(["CRITICAL", "HIGH", "LOW", "BORDERLINE"]);

/**
 * Derive an educational 3D blood simulation profile from the active laboratory report.
 * Affects visual appearance only (cell/particle prominence and active layers).
 */
export function computeReportSimulationProfile(
  report: ReportDetail | null
): ReportSimulationProfile {
  if (!report || !report.readings || report.readings.length === 0) {
    return {
      mode: "normal",
      layers: { ...DEFAULT_LAYERS },
      settings: { ...DEFAULT_VISUAL_SETTINGS },
      focusLayer: "rbc",
      summaryLabel: "Default Educational Bloodstream",
      highlights: ["Upload or select a lab report to adapt 3D cell & particle prominence"],
    };
  }

  const byKey = new Map(report.readings.map((r) => [r.canonical_name, r]));
  const layers: LayerSelectionMap = { ...DEFAULT_LAYERS };
  const settings: StudioVisualSettings = { ...DEFAULT_VISUAL_SETTINGS };
  const highlights: string[] = [];
  let mode: VisualizationModeId = "normal";
  let focusLayer: BloodLayerKey = "rbc";

  const hb = byKey.get("hemoglobin");
  const rbc = byKey.get("rbc");
  const pcv = byKey.get("pcv");
  const wbc = byKey.get("wbc");
  const platelets = byKey.get("platelets");
  const ldl = byKey.get("ldl");
  const chol = byKey.get("total_cholesterol");
  const trig = byKey.get("triglycerides");
  const glucose = byKey.get("fasting_glucose");
  const hba1c = byKey.get("hba1c");

  const lowOxygenCarrier =
    (hb && (hb.status === "LOW" || hb.status === "CRITICAL")) ||
    (rbc && (rbc.status === "LOW" || rbc.status === "CRITICAL")) ||
    (pcv && (pcv.status === "LOW" || pcv.status === "CRITICAL"));

  const highImmune =
    wbc && (wbc.status === "HIGH" || wbc.status === "CRITICAL" || wbc.status === "BORDERLINE");

  const highLipid =
    (ldl && FLAGGED.has(ldl.status)) ||
    (chol && FLAGGED.has(chol.status)) ||
    (trig && FLAGGED.has(trig.status));

  const highGlycemic =
    (glucose && FLAGGED.has(glucose.status)) ||
    (hba1c && FLAGGED.has(hba1c.status));

  const plateletFlagged = platelets && FLAGGED.has(platelets.status);

  if (lowOxygenCarrier) {
    mode = "anemia";
    layers.reticulocyte = true;
    layers.oxygen_transport = true;
    settings.cellDensity = 0.65;
    settings.scale = 0.92;
    focusLayer = "rbc";
    highlights.push("Sparser RBC density & O2 context (Low Hemoglobin/RBC/PCV)");
  }

  if (highLipid) {
    if (mode === "normal") mode = "lipid";
    layers.lipoproteins = true;
    layers.plasma = true;
    layers.nutrients = true;
    settings.particleDensity = Math.max(settings.particleDensity, 1.35);
    if (!lowOxygenCarrier) focusLayer = "lipoproteins";
    highlights.push("Elevated lipoprotein prominence (Cholesterol/LDL/TG)");
  }

  if (highImmune) {
    if (mode === "normal") mode = "immune";
    layers.neutrophil = true;
    layers.lymphocyte = true;
    layers.monocyte = true;
    layers.antibodies = true;
    settings.cellDensity = Math.max(settings.cellDensity, 1.15);
    if (!lowOxygenCarrier && !highLipid) focusLayer = "neutrophil";
    highlights.push("Expanded leukocyte & antibody layers (WBC signal)");
  }

  if (plateletFlagged) {
    if (mode === "normal") mode = "clotting";
    layers.platelet = true;
    if (platelets.status === "HIGH" || platelets.status === "CRITICAL") {
      layers.clotting = true;
    }
    if (focusLayer === "rbc" && !lowOxygenCarrier) focusLayer = "platelet";
    highlights.push("Platelet layer emphasized (Platelet count flagged)");
  }

  if (highGlycemic) {
    layers.nutrients = true;
    layers.electrolytes = true;
    settings.particleDensity = Math.max(settings.particleDensity, 1.25);
    if (focusLayer === "rbc" && !lowOxygenCarrier && !highLipid) focusLayer = "nutrients";
    highlights.push("Increased plasma solute particles (HbA1c/Glucose)");
  }

  // Also ensure layers matching any present normal readings are visible if useful
  if (hb || rbc) layers.rbc = true;
  if (ldl || chol || trig) layers.lipoproteins = true;
  if (platelets) layers.platelet = true;

  const summaryLabel =
    highlights.length > 0
      ? `Synced to ${report.report_date} · ${VISUALIZATION_MODES[mode].label}`
      : `Synced to ${report.report_date} · Balanced Bloodstream`;

  if (highlights.length === 0) {
    highlights.push("All mapped hematologic & lipid markers within reference range");
  }

  return { mode, layers, settings, focusLayer, summaryLabel, highlights };
}

export const CLOT_STAGES = [
  {
    stage: 1,
    title: "Stage 1 · Platelet Adhesion",
    desc: "Circulating discoid platelets slow near the vessel wall and tether via surface receptors.",
  },
  {
    stage: 2,
    title: "Stage 2 · Platelet Activation",
    desc: "Adhered platelets undergo shape change, extending spiny projections and releasing chemical signals.",
  },
  {
    stage: 3,
    title: "Stage 3 · Platelet Aggregation",
    desc: "Activated platelets recruit nearby platelets into a temporary primary hemostatic plug.",
  },
  {
    stage: 4,
    title: "Stage 4 · Fibrin Mesh Stabilization",
    desc: "Soluble fibrinogen converts into insoluble fibrin strands weaving a conceptual clot lattice.",
  },
] as const;
