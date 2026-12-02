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

export interface BiologicalColourEntry {
  id: BloodLayerKey;
  name: string;
  baseHex: string;
  materialHex: string;
  legendHex: string;
  uiHex: string;
  highlightHex: string;
  outlineHex: string;
  membraneHex?: string;
  granuleHex?: string;
}

/**
 * Single source of truth for every biological component colour across Three.js
 * materials, Multi-Layer Component Controls, and legends.
 */
export const BIOLOGICAL_COLOUR_REGISTRY: Record<BloodLayerKey, BiologicalColourEntry> = {
  rbc: {
    id: "rbc",
    name: "Red Blood Cells",
    baseHex: "#C81E3A",
    materialHex: "#C81E3A",
    legendHex: "#C81E3A",
    uiHex: "#C81E3A",
    highlightHex: "#E84862",
    outlineHex: "#F26D83",
  },
  reticulocyte: {
    id: "reticulocyte",
    name: "Reticulocytes",
    baseHex: "#D69BB8",
    materialHex: "#C97EA3",
    legendHex: "#D69BB8",
    uiHex: "#D69BB8",
    highlightHex: "#E9BED3",
    outlineHex: "#F0CDE0",
  },
  neutrophil: {
    id: "neutrophil",
    name: "Neutrophils",
    baseHex: "#397F79",
    materialHex: "#397F79",
    legendHex: "#397F79",
    uiHex: "#397F79",
    highlightHex: "#5CA8A1",
    outlineHex: "#7BC2BB",
    membraneHex: "#A8D6D1",
    granuleHex: "#4E9A93",
  },
  lymphocyte: {
    id: "lymphocyte",
    name: "Lymphocytes",
    baseHex: "#3D6A99",
    materialHex: "#3D6A99",
    legendHex: "#3D6A99",
    uiHex: "#3D6A99",
    highlightHex: "#5C8EC2",
    outlineHex: "#7CA9D9",
    membraneHex: "#A7C4E2",
    granuleHex: "#5B84B0",
  },
  monocyte: {
    id: "monocyte",
    name: "Monocytes",
    baseHex: "#5E7B8C",
    materialHex: "#5E7B8C",
    legendHex: "#5E7B8C",
    uiHex: "#5E7B8C",
    highlightHex: "#7E9CAE",
    outlineHex: "#9BB5C4",
    membraneHex: "#B5C9D4",
    granuleHex: "#7692A3",
  },
  eosinophil: {
    id: "eosinophil",
    name: "Eosinophils",
    baseHex: "#E8A67D",
    materialHex: "#D9824C",
    legendHex: "#E8A67D",
    uiHex: "#E8A67D",
    highlightHex: "#F4C2A1",
    outlineHex: "#F8D3BA",
    membraneHex: "#F3CEB6",
    granuleHex: "#E07A3D",
  },
  basophil: {
    id: "basophil",
    name: "Basophils",
    baseHex: "#A394C4",
    materialHex: "#7B6AA8",
    legendHex: "#A394C4",
    uiHex: "#A394C4",
    highlightHex: "#BFB2DA",
    outlineHex: "#D4CAE8",
    membraneHex: "#CEC5E3",
    granuleHex: "#62508F",
  },
  platelet: {
    id: "platelet",
    name: "Platelets",
    baseHex: "#D4A34E",
    materialHex: "#D4A34E",
    legendHex: "#D4A34E",
    uiHex: "#D4A34E",
    highlightHex: "#E8BF74",
    outlineHex: "#F2D296",
  },
  plasma: {
    id: "plasma",
    name: "Blood Plasma",
    baseHex: "#C8A96B",
    materialHex: "#C8A96B",
    legendHex: "#C8A96B",
    uiHex: "#C8A96B",
    highlightHex: "#DEC48E",
    outlineHex: "#EBD7AD",
  },
  plasma_proteins: {
    id: "plasma_proteins",
    name: "Plasma Proteins",
    baseHex: "#6BA39D",
    materialHex: "#6BA39D",
    legendHex: "#6BA39D",
    uiHex: "#6BA39D",
    highlightHex: "#8EC2BC",
    outlineHex: "#ABD6D1",
  },
  electrolytes: {
    id: "electrolytes",
    name: "Electrolytes",
    baseHex: "#5E86A4",
    materialHex: "#5E86A4",
    legendHex: "#5E86A4",
    uiHex: "#5E86A4",
    highlightHex: "#7FA6C4",
    outlineHex: "#9EC0DB",
  },
  nutrients: {
    id: "nutrients",
    name: "Nutrients & Solutes",
    baseHex: "#8FA876",
    materialHex: "#8FA876",
    legendHex: "#8FA876",
    uiHex: "#8FA876",
    highlightHex: "#ACC493",
    outlineHex: "#C4D9AE",
  },
  antibodies: {
    id: "antibodies",
    name: "Antibodies & Ig",
    baseHex: "#7E6BA8",
    materialHex: "#7E6BA8",
    legendHex: "#7E6BA8",
    uiHex: "#7E6BA8",
    highlightHex: "#9D8BC7",
    outlineHex: "#B8A9DC",
  },
  lipoproteins: {
    id: "lipoproteins",
    name: "Lipoproteins (LDL/HDL)",
    baseHex: "#D99B38",
    materialHex: "#D99B38",
    legendHex: "#D99B38",
    uiHex: "#D99B38",
    highlightHex: "#EDB65C",
    outlineHex: "#F5CA82",
  },
  oxygen_transport: {
    id: "oxygen_transport",
    name: "O2 / CO2 Transport",
    baseHex: "#E05263",
    materialHex: "#E05263",
    legendHex: "#E05263",
    uiHex: "#E05263",
    highlightHex: "#F27987",
    outlineHex: "#F89BA6",
  },
  clotting: {
    id: "clotting",
    name: "Clot & Fibrin Mesh",
    baseHex: "#C98B42",
    materialHex: "#C98B42",
    legendHex: "#C98B42",
    uiHex: "#C98B42",
    highlightHex: "#E0A663",
    outlineHex: "#EFC088",
  },
};

export type ToneMappingMode = "aces" | "reinhard" | "neutral" | "linear";
export type BackgroundThemeMode = "natural" | "dark" | "light" | "clinical" | "custom";
export type RenderResolutionMode = "low" | "medium" | "high" | "ultra";
export type ViewPresetId =
  | "natural_microscopic"
  | "clinical_clarity"
  | "soft_scientific"
  | "high_detail"
  | "cinematic_biological"
  | "neutral_lighting"
  | "dark_laboratory"
  | "bright_laboratory"
  | "custom";

export interface StudioVisualSettings {
  // Active preset
  presetId: ViewPresetId;

  // 1. Basic Adjustments
  brightness: number; // -100 .. 100
  exposure: number; // -2.0 .. 2.0
  contrast: number; // -100 .. 100
  saturation: number; // -100 .. 100
  vibrance: number; // -100 .. 100
  gamma: number; // 0.6 .. 1.8

  // 2. Colour & Tone
  hueShift: number; // -180 .. 180
  temperature: number; // -100 .. 100
  tint: number; // -100 .. 100
  colourBalance: number; // -100 .. 100
  toneMappingMode: ToneMappingMode;
  whiteBalance: number; // -100 .. 100
  preserveComponentColours: boolean; // Component Colour Lock

  // 3. Highlights & Shadows
  highlights: number; // -100 .. 100
  shadows: number; // -100 .. 100
  whites: number; // -100 .. 100
  blacks: number; // -100 .. 100
  blackPoint: number; // 0 .. 40
  whitePoint: number; // 60 .. 100
  shadowLift: number; // 0 .. 100
  highlightRecovery: number; // 0 .. 100

  // 4. Lighting & Ambience
  ambientLight: number; // 0 .. 200 (%)
  directionalLight: number; // 0 .. 250 (%)
  lightingDirection: number; // 0 .. 360 (deg)
  specularReflection: number; // 0 .. 100 (%)
  rimLighting: number; // 0 .. 150 (%)
  shadowIntensity: number; // 0 .. 100 (%)
  shadowSoftness: number; // 0 .. 100 (%)

  // 5. Detail & Sharpness
  sharpness: number; // 0 .. 100
  clarity: number; // -50 .. 100
  edgeDefinition: number; // 0 .. 100
  depthBlur: number; // 0 .. 100
  bloomGlow: number; // 0 .. 100
  chromaticAberration: number; // 0 .. 100

  // 6. Background & Environment
  backgroundTheme: BackgroundThemeMode;
  customBackgroundHex: string;
  backgroundBrightness: number; // 0 .. 100
  fogDepth: number; // 0 .. 100
  vignette: number; // 0 .. 100
  vesselOpacity: number; // 0 .. 100
  plasmaTint: number; // 0 .. 100

  // 7. Rendering Quality & Simulation
  antiAliasing: boolean;
  renderResolution: RenderResolutionMode;
  fpsLimit: 30 | 60 | 120;
  cellDensity: number; // 0.3 .. 2.0
  animationSpeed: number; // 0.1 .. 2.5
  particleDensity: number; // 0.3 .. 1.8
  scale: number; // 0.7 .. 1.4
  motionIntensity: number; // 0.2 .. 1.8
  cameraSensitivity: number; // 0.4 .. 1.8

  // Advanced View Options
  showLabels: boolean;
  showOutlines: boolean;
  showGuides: boolean;
  enableEnvEffects: boolean;
  depthOfField: boolean;
  lightingIntensity: number;
  backgroundIntensity: number;
  quality: QualityPresetId;
}

export const DEFAULT_VISUAL_SETTINGS: StudioVisualSettings = {
  presetId: "natural_microscopic",

  // 1. Basic Adjustments
  brightness: 4,
  exposure: 0.12,
  contrast: 10,
  saturation: 4,
  vibrance: 8,
  gamma: 1.0,

  // 2. Colour & Tone
  hueShift: 0,
  temperature: 0,
  tint: 0,
  colourBalance: 0,
  toneMappingMode: "aces",
  whiteBalance: 0,
  preserveComponentColours: true,

  // 3. Highlights & Shadows
  highlights: 0,
  shadows: 10,
  whites: 4,
  blacks: 0,
  blackPoint: 2,
  whitePoint: 98,
  shadowLift: 12,
  highlightRecovery: 16,

  // 4. Lighting & Ambience
  ambientLight: 105,
  directionalLight: 125,
  lightingDirection: 35,
  specularReflection: 50,
  rimLighting: 55,
  shadowIntensity: 48,
  shadowSoftness: 60,

  // 5. Detail & Sharpness
  sharpness: 28,
  clarity: 16,
  edgeDefinition: 22,
  depthBlur: 10,
  bloomGlow: 14,
  chromaticAberration: 0,

  // 6. Background & Environment
  backgroundTheme: "natural",
  customBackgroundHex: "#2A1F28",
  backgroundBrightness: 26,
  fogDepth: 24,
  vignette: 22,
  vesselOpacity: 36,
  plasmaTint: 32,

  // 7. Rendering Quality & Simulation
  antiAliasing: true,
  renderResolution: "high",
  fpsLimit: 60,
  cellDensity: 1.0,
  animationSpeed: 1.0,
  particleDensity: 1.0,
  scale: 1.0,
  motionIntensity: 1.0,
  cameraSensitivity: 1.0,

  // Advanced View Options
  showLabels: true,
  showOutlines: false,
  showGuides: true,
  enableEnvEffects: true,
  depthOfField: true,
  lightingIntensity: 1.05,
  backgroundIntensity: 1.0,
  quality: "balanced",
};

export const VIEW_PRESETS: Array<{
  id: Exclude<ViewPresetId, "custom">;
  label: string;
  description: string;
  patch: Partial<StudioVisualSettings>;
}> = [
  {
    id: "natural_microscopic",
    label: "Natural Microscopic",
    description: "True-to-life hematology colour fidelity with balanced depth.",
    patch: { ...DEFAULT_VISUAL_SETTINGS, presetId: "natural_microscopic" },
  },
  {
    id: "clinical_clarity",
    label: "Clinical Clarity",
    description: "High legibility, crisp edges, and neutral diagnostic lighting.",
    patch: {
      presetId: "clinical_clarity",
      brightness: 12,
      exposure: 0.22,
      contrast: 18,
      saturation: 2,
      vibrance: 6,
      gamma: 1.0,
      ambientLight: 125,
      directionalLight: 135,
      sharpness: 46,
      clarity: 32,
      edgeDefinition: 42,
      bloomGlow: 8,
      vignette: 10,
      backgroundTheme: "clinical",
      backgroundBrightness: 38,
      fogDepth: 14,
      showOutlines: true,
    },
  },
  {
    id: "soft_scientific",
    label: "Soft Scientific",
    description: "Gentle highlights, low glare, and smooth physiological shading.",
    patch: {
      presetId: "soft_scientific",
      brightness: 6,
      exposure: 0.08,
      contrast: -6,
      saturation: -4,
      vibrance: 4,
      highlights: -18,
      shadows: 18,
      shadowLift: 24,
      highlightRecovery: 32,
      ambientLight: 120,
      directionalLight: 95,
      specularReflection: 28,
      sharpness: 14,
      clarity: 6,
      bloomGlow: 18,
      backgroundTheme: "natural",
      backgroundBrightness: 28,
      vignette: 18,
    },
  },
  {
    id: "high_detail",
    label: "High Detail",
    description: "Enhanced micro-surface structure, biconcave contours, and sharpness.",
    patch: {
      presetId: "high_detail",
      brightness: 4,
      exposure: 0.16,
      contrast: 24,
      saturation: 8,
      vibrance: 14,
      sharpness: 68,
      clarity: 48,
      edgeDefinition: 58,
      specularReflection: 68,
      rimLighting: 78,
      shadowIntensity: 68,
      shadowSoftness: 35,
      bloomGlow: 10,
      renderResolution: "ultra",
      antiAliasing: true,
    },
  },
  {
    id: "cinematic_biological",
    label: "Cinematic Biological",
    description: "Rich volumetric depth, subtle rim glow, and focused vignette.",
    patch: {
      presetId: "cinematic_biological",
      brightness: 0,
      exposure: 0.18,
      contrast: 22,
      saturation: 12,
      vibrance: 20,
      shadows: 6,
      highlights: 12,
      ambientLight: 82,
      directionalLight: 148,
      specularReflection: 72,
      rimLighting: 96,
      shadowIntensity: 72,
      depthBlur: 34,
      bloomGlow: 34,
      vignette: 48,
      backgroundTheme: "dark",
      backgroundBrightness: 16,
      fogDepth: 36,
    },
  },
  {
    id: "neutral_lighting",
    label: "Neutral Lighting",
    description: "Zero temperature/tint bias with uniform multi-directional illumination.",
    patch: {
      presetId: "neutral_lighting",
      brightness: 8,
      exposure: 0.1,
      contrast: 8,
      saturation: 0,
      vibrance: 0,
      temperature: 0,
      tint: 0,
      colourBalance: 0,
      whiteBalance: 0,
      hueShift: 0,
      toneMappingMode: "neutral",
      ambientLight: 130,
      directionalLight: 115,
      rimLighting: 40,
      specularReflection: 40,
      backgroundTheme: "clinical",
      backgroundBrightness: 34,
      vignette: 8,
    },
  },
  {
    id: "dark_laboratory",
    label: "Dark Laboratory",
    description: "Deep darkfield microscopy backdrop with crisp luminous cells.",
    patch: {
      presetId: "dark_laboratory",
      brightness: -2,
      exposure: 0.15,
      contrast: 20,
      saturation: 10,
      vibrance: 16,
      ambientLight: 85,
      directionalLight: 140,
      rimLighting: 90,
      bloomGlow: 28,
      vignette: 44,
      backgroundTheme: "dark",
      backgroundBrightness: 10,
      fogDepth: 30,
      vesselOpacity: 28,
    },
  },
  {
    id: "bright_laboratory",
    label: "Bright Laboratory",
    description: "Brightfield microscope illumination with clean light backdrop.",
    patch: {
      presetId: "bright_laboratory",
      brightness: 18,
      exposure: 0.28,
      contrast: 12,
      saturation: 4,
      vibrance: 8,
      shadowLift: 28,
      ambientLight: 145,
      directionalLight: 135,
      rimLighting: 35,
      bloomGlow: 6,
      vignette: 6,
      backgroundTheme: "light",
      backgroundBrightness: 82,
      fogDepth: 12,
      vesselOpacity: 26,
      plasmaTint: 20,
    },
  },
];

export const LAYER_GROUPS: Array<{
  title: string;
  items: Array<{ key: BloodLayerKey; label: string; color: string }>;
}> = [
  {
    title: "Cellular Components",
    items: [
      { key: "rbc", label: BIOLOGICAL_COLOUR_REGISTRY.rbc.name, color: BIOLOGICAL_COLOUR_REGISTRY.rbc.legendHex },
      { key: "reticulocyte", label: BIOLOGICAL_COLOUR_REGISTRY.reticulocyte.name, color: BIOLOGICAL_COLOUR_REGISTRY.reticulocyte.legendHex },
      { key: "neutrophil", label: BIOLOGICAL_COLOUR_REGISTRY.neutrophil.name, color: BIOLOGICAL_COLOUR_REGISTRY.neutrophil.legendHex },
      { key: "lymphocyte", label: BIOLOGICAL_COLOUR_REGISTRY.lymphocyte.name, color: BIOLOGICAL_COLOUR_REGISTRY.lymphocyte.legendHex },
      { key: "monocyte", label: BIOLOGICAL_COLOUR_REGISTRY.monocyte.name, color: BIOLOGICAL_COLOUR_REGISTRY.monocyte.legendHex },
      { key: "eosinophil", label: BIOLOGICAL_COLOUR_REGISTRY.eosinophil.name, color: BIOLOGICAL_COLOUR_REGISTRY.eosinophil.legendHex },
      { key: "basophil", label: BIOLOGICAL_COLOUR_REGISTRY.basophil.name, color: BIOLOGICAL_COLOUR_REGISTRY.basophil.legendHex },
      { key: "platelet", label: BIOLOGICAL_COLOUR_REGISTRY.platelet.name, color: BIOLOGICAL_COLOUR_REGISTRY.platelet.legendHex },
    ],
  },
  {
    title: "Plasma & Molecular Layers",
    items: [
      { key: "plasma", label: BIOLOGICAL_COLOUR_REGISTRY.plasma.name, color: BIOLOGICAL_COLOUR_REGISTRY.plasma.legendHex },
      { key: "plasma_proteins", label: BIOLOGICAL_COLOUR_REGISTRY.plasma_proteins.name, color: BIOLOGICAL_COLOUR_REGISTRY.plasma_proteins.legendHex },
      { key: "electrolytes", label: BIOLOGICAL_COLOUR_REGISTRY.electrolytes.name, color: BIOLOGICAL_COLOUR_REGISTRY.electrolytes.legendHex },
      { key: "nutrients", label: BIOLOGICAL_COLOUR_REGISTRY.nutrients.name, color: BIOLOGICAL_COLOUR_REGISTRY.nutrients.legendHex },
      { key: "antibodies", label: BIOLOGICAL_COLOUR_REGISTRY.antibodies.name, color: BIOLOGICAL_COLOUR_REGISTRY.antibodies.legendHex },
      { key: "lipoproteins", label: BIOLOGICAL_COLOUR_REGISTRY.lipoproteins.name, color: BIOLOGICAL_COLOUR_REGISTRY.lipoproteins.legendHex },
      { key: "oxygen_transport", label: BIOLOGICAL_COLOUR_REGISTRY.oxygen_transport.name, color: BIOLOGICAL_COLOUR_REGISTRY.oxygen_transport.legendHex },
      { key: "clotting", label: BIOLOGICAL_COLOUR_REGISTRY.clotting.name, color: BIOLOGICAL_COLOUR_REGISTRY.clotting.legendHex },
    ],
  },
];

/**
 * Returns the effective hex swatch for a component, synchronized with global
 * hue/saturation if Component Colour Lock is disabled.
 */
export function getComponentDisplayHex(
  key: BloodLayerKey,
  settings?: Pick<StudioVisualSettings, "preserveComponentColours" | "hueShift" | "saturation">
): string {
  const base = BIOLOGICAL_COLOUR_REGISTRY[key].legendHex;
  if (!settings || settings.preserveComponentColours) return base;
  if (settings.hueShift === 0 && settings.saturation === 0) return base;

  const r = parseInt(base.slice(1, 3), 16) / 255;
  const g = parseInt(base.slice(3, 5), 16) / 255;
  const b = parseInt(base.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  const nh = (((h * 360 + settings.hueShift) % 360) + 360) % 360 / 360;
  const ns = Math.max(0, Math.min(1, s * (1 + settings.saturation / 100)));
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + ns) : l + ns - l * ns;
  const p = 2 * l - q;
  const toHex = (v: number) => Math.round(Math.max(0, Math.min(255, v * 255))).toString(16).padStart(2, "0");
  return `#${toHex(hue2rgb(p, q, nh + 1 / 3))}${toHex(hue2rgb(p, q, nh))}${toHex(hue2rgb(p, q, nh - 1 / 3))}`.toUpperCase();
}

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
