"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useReducedMotion } from "@/lib/motion";
import type { BiomarkerStatus, Reading } from "@/lib/types";

export type BiologicalStateId = "normal" | "immune" | "lipid" | "anemia";

export interface BiologicalStateConfig {
  id: BiologicalStateId;
  label: string;
  shortLabel: string;
  description: string;
  rbcCount: number;
  wbcCount: number;
  plateletCount: number;
  moleculeCount: number;
  rbcWarmth: number; // 0.35 = hypochromic coral-red, 1.0 = rich oxygenated #C8102E
  speedMultiplier: number;
  lipidShare: number;
}

export const BIOLOGICAL_STATES: Record<
  BiologicalStateId,
  BiologicalStateConfig
> = {
  normal: {
    id: "normal",
    label: "Normal Flow",
    shortLabel: "Normal Flow",
    description:
      "Balanced erythrocyte density, steady laminar Poiseuille streamlines, and physiological leukocyte/platelet ratios.",
    rbcCount: 132,
    wbcCount: 5,
    plateletCount: 20,
    moleculeCount: 28,
    rbcWarmth: 1.0,
    speedMultiplier: 1.0,
    lipidShare: 0.25,
  },
  immune: {
    id: "immune",
    label: "Immune Response (High WBC)",
    shortLabel: "Immune Response (High WBC)",
    description:
      "Elevated frosted-pearl leukocytes rolling along outer vascular streamlines with heightened plasma signaling.",
    rbcCount: 118,
    wbcCount: 14,
    plateletCount: 26,
    moleculeCount: 34,
    rbcWarmth: 0.94,
    speedMultiplier: 1.12,
    lipidShare: 0.22,
  },
  lipid: {
    id: "lipid",
    label: "Lipid Surge (High LDL/TG)",
    shortLabel: "Lipid Surge (High LDL/TG)",
    description:
      "Abundant golden LDL/triglyceride micro-molecules suspended in plasma with slightly higher viscous drag.",
    rbcCount: 122,
    wbcCount: 6,
    plateletCount: 26,
    moleculeCount: 45,
    rbcWarmth: 0.92,
    speedMultiplier: 0.88,
    lipidShare: 0.72,
  },
  anemia: {
    id: "anemia",
    label: "Anemia (Low Hb)",
    shortLabel: "Anemia (Low Hb)",
    description:
      "Sparse hypochromic red blood cells with paler oxygenation tone, reduced ferritin molecules, and faster compensatory flow.",
    rbcCount: 62,
    wbcCount: 4,
    plateletCount: 14,
    moleculeCount: 18,
    rbcWarmth: 0.38,
    speedMultiplier: 1.24,
    lipidShare: 0.28,
  },
};

const MAX_RBC = 160;
const MAX_WBC = 14;
const MAX_PLATELET = 35;
const MAX_MOLECULE = 45;

const MAX_YAW_RAD = 0.08;
const MAX_PITCH_RAD = 0.05;
const PARALLAX_FRAME_LERP = 0.06;

const BASE_CAMERA_POS = new THREE.Vector3(-1.3, 0.15, 11.4);
const BASE_LOOK_AT = new THREE.Vector3(-1.6, 0.1, -1.5);

const NOISE_GRAIN_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

const SVG_FALLBACK_RBCS = [
  { cx: 615, cy: 485, rx: 44, ry: 25, angle: -24 },
  { cx: 705, cy: 405, rx: 38, ry: 22, angle: -18 },
  { cx: 790, cy: 335, rx: 35, ry: 20, angle: -21 },
  { cx: 875, cy: 295, rx: 32, ry: 18, angle: -14 },
  { cx: 955, cy: 225, rx: 29, ry: 17, angle: -19 },
  { cx: 1040, cy: 175, rx: 25, ry: 15, angle: -15 },
  { cx: 1130, cy: 118, rx: 22, ry: 13, angle: -20 },
] as const;

const SVG_FALLBACK_WBCS = [
  { cx: 835, cy: 280, r: 24 },
  { cx: 945, cy: 265, r: 21 },
  { cx: 735, cy: 365, r: 22 },
  { cx: 1060, cy: 195, r: 19 },
] as const;

const SVG_FALLBACK_LIPIDS = [
  { cx: 655, cy: 445, r: 6 },
  { cx: 730, cy: 420, r: 5 },
  { cx: 760, cy: 320, r: 7 },
  { cx: 845, cy: 355, r: 6 },
  { cx: 905, cy: 245, r: 5 },
  { cx: 935, cy: 300, r: 6 },
  { cx: 1005, cy: 215, r: 7 },
  { cx: 1030, cy: 150, r: 5 },
  { cx: 1095, cy: 165, r: 6 },
  { cx: 1150, cy: 105, r: 5 },
] as const;

const SVG_FALLBACK_TEAL_O2 = [
  { cx: 685, cy: 465, r: 4 },
  { cx: 815, cy: 380, r: 4 },
  { cx: 970, cy: 185, r: 3.5 },
  { cx: 1110, cy: 138, r: 3.5 },
] as const;

function isElevated(status?: BiomarkerStatus): boolean {
  return status === "HIGH" || status === "BORDERLINE" || status === "CRITICAL";
}

export function deriveBiologicalStateFromReadings(
  readings?: Reading[] | null
): BiologicalStateId {
  if (!readings || readings.length === 0) return "normal";

  const byKey = new Map<string, Reading>();
  for (const r of readings) {
    if (!byKey.has(r.canonical_name)) {
      byKey.set(r.canonical_name, r);
    }
  }

  const wbc = byKey.get("wbc");
  const lymph = byKey.get("lymphocytes");
  if (isElevated(wbc?.status) || isElevated(lymph?.status)) {
    return "immune";
  }

  const hb = byKey.get("hemoglobin");
  const rbc = byKey.get("rbc");
  if (
    hb?.status === "LOW" ||
    hb?.status === "CRITICAL" ||
    rbc?.status === "LOW"
  ) {
    return "anemia";
  }

  const tg = byKey.get("triglycerides");
  const ldl = byKey.get("ldl");
  if (isElevated(tg?.status) || isElevated(ldl?.status)) {
    return "lipid";
  }

  return "normal";
}

function buildBiconcaveRbcGeometry(): THREE.LatheGeometry {
  // Parametric biconcave erythrocyte profile ordered bottom-to-top (-yHalf -> +yHalf)
  // so Three.js LatheGeometry generates outward-facing vertex normals for specular rim lighting.
  const pts: THREE.Vector2[] = [];
  const R = 0.58;
  const steps = 14;

  const evalYHalf = (rho: number) => {
    const rn = rho / R;
    return (
      0.5 *
      R *
      Math.sqrt(Math.max(0.0001, 1 - rn * rn)) *
      (0.207 + 1.45 * rn * rn - 0.72 * rn * rn * rn * rn)
    );
  };

  // Bottom half: bottom center axis (0, -yCenter) outward to equator (R, 0)
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rho = Math.sin(t * (Math.PI / 2)) * R;
    const yHalf = i === steps ? 0 : evalYHalf(rho);
    pts.push(new THREE.Vector2(rho, -yHalf));
  }

  // Top half: equator (R, 0) inward back to top center axis (0, +yCenter)
  for (let i = steps - 1; i >= 0; i--) {
    const t = i / steps;
    const rho = Math.sin(t * (Math.PI / 2)) * R;
    const yHalf = evalYHalf(rho);
    pts.push(new THREE.Vector2(rho, yHalf));
  }

  const geom = new THREE.LatheGeometry(pts, 22);
  geom.computeVertexNormals();
  return geom;
}

interface CurveSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
}

function buildCurveLut(segments = 160): CurveSample[] {
  // Shifted rightward (x: -1.5 -> 12.5) so the S-curve occupies the right 55% cleanly.
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-1.5, -4.5, 4.4),
      new THREE.Vector3(0.9, -1.65, 1.5),
      new THREE.Vector3(2.4, 0.35, -0.9),
      new THREE.Vector3(6.2, 2.05, -4.5),
      new THREE.Vector3(12.5, 5.1, -10.4),
    ],
    false,
    "catmullrom",
    0.5
  );

  const frames = curve.computeFrenetFrames(segments, false);
  const samples: CurveSample[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    samples.push({
      pos: curve.getPointAt(u),
      tangent: frames.tangents[i].clone(),
      normal: frames.normals[i].clone(),
      binormal: frames.binormals[i].clone(),
    });
  }
  return samples;
}

interface CellInstance {
  u: number; // position along curve [0, 1]
  radiusFrac: number; // normalized distance from centerline [0, 1]
  theta: number; // spiral angle around lumen axis
  spiralSpeed: number;
  baseSpeed: number;
  scale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  wakeOffset: THREE.Vector3;
  seedColorFactor: number;
  moleculeKind: 0 | 1 | 2; // 0=oxygen cyan, 1=lipid gold, 2=iron ruby
}

function createInstances(
  maxCount: number,
  options: {
    minRadiusFrac: number;
    maxRadiusFrac: number;
    minSpeed: number;
    maxSpeed: number;
    minScale: number;
    maxScale: number;
    spinMultiplier: number;
  }
): CellInstance[] {
  const out: CellInstance[] = [];
  for (let i = 0; i < maxCount; i++) {
    const tRand = Math.random();
    out.push({
      u: i / maxCount + (Math.random() - 0.5) * (0.5 / maxCount),
      radiusFrac:
        options.minRadiusFrac +
        Math.pow(tRand, 0.8) * (options.maxRadiusFrac - options.minRadiusFrac),
      theta: Math.random() * Math.PI * 2,
      spiralSpeed: (Math.random() - 0.5) * 0.48,
      baseSpeed:
        options.minSpeed + Math.random() * (options.maxSpeed - options.minSpeed),
      scale:
        options.minScale + Math.random() * (options.maxScale - options.minScale),
      rotX: Math.random() * Math.PI * 2,
      rotY: Math.random() * Math.PI * 2,
      rotZ: Math.random() * Math.PI * 2,
      spinX: (Math.random() - 0.5) * options.spinMultiplier,
      spinY: (Math.random() - 0.5) * options.spinMultiplier,
      spinZ: (Math.random() - 0.5) * options.spinMultiplier,
      wakeOffset: new THREE.Vector3(),
      seedColorFactor: Math.random(),
      moleculeKind: (i % 3) as 0 | 1 | 2,
    });
  }
  return out;
}

export interface BloodStream3DProps {
  biologicalState: BiologicalStateId;
  isAnalyzing?: boolean;
  paused?: boolean;
}

export function BloodStream3D({
  biologicalState,
  isAnalyzing = false,
  paused = false,
}: BloodStream3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglReady, setWebglReady] = useState(true);
  const reducedMotion = useReducedMotion();

  const config = useMemo(
    () => BIOLOGICAL_STATES[biologicalState] ?? BIOLOGICAL_STATES.normal,
    [biologicalState]
  );

  const configRef = useRef(config);
  const analyzingRef = useRef(isAnalyzing);
  const pausedRef = useRef(paused);
  const reducedMotionRef = useRef(reducedMotion);
  const renderOnceRef = useRef<(() => void) | null>(null);
  const syncRunStateRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    configRef.current = config;
    renderOnceRef.current?.();
  }, [config]);

  useEffect(() => {
    analyzingRef.current = isAnalyzing;
  }, [isAnalyzing]);

  useEffect(() => {
    pausedRef.current = paused;
    reducedMotionRef.current = reducedMotion;
    syncRunStateRef.current?.();
  }, [paused, reducedMotion]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || typeof window === "undefined") return;

    const markUnsupported = () => {
      window.queueMicrotask(() => setWebglReady(false));
    };

    // Probe WebGL silently before creating Three.js renderer so disabled headless runs stay 0-console-error
    const probeCtx =
      canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      }) ||
      canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
      });
    if (!probeCtx) {
      markUnsupported();
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        context: probeCtx as WebGLRenderingContext,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      markUnsupported();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xfafafa, 13, 28);

    const width = container.clientWidth || 1200;
    const height = container.clientHeight || 560;
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.copy(BASE_CAMERA_POS);
    camera.lookAt(BASE_LOOK_AT);

    // High-key 3-point clinical studio lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xe2e8f0, 1.45);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.35);
    keyLight.position.set(7.5, 11, 10);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffe4e6, 1.75);
    rimLight.position.set(-8.5, -4.5, -8.5);
    scene.add(rimLight);

    const tealAccentLight = new THREE.PointLight(0x0f766e, 1.3, 24);
    tealAccentLight.position.set(6.0, 3.2, 5.5);
    scene.add(tealAccentLight);

    const crimsonFillLight = new THREE.PointLight(0xc8102e, 1.4, 22);
    crimsonFillLight.position.set(0.5, -3.2, 6.2);
    scene.add(crimsonFillLight);

    // 1. RBC InstancedMesh (Biconcave LatheGeometry)
    const rbcGeom = buildBiconcaveRbcGeometry();
    const rbcMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.02,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
      sheen: 0.38,
      sheenColor: new THREE.Color(0xfda4af),
    });
    const rbcMesh = new THREE.InstancedMesh(rbcGeom, rbcMat, MAX_RBC);
    rbcMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(rbcMesh);

    // 2. WBC InstancedMesh (Frosted-pearl icosahedron shell + inner #0F766E clinical teal nucleus — zero extra transmission pass)
    const wbcShellGeom = new THREE.IcosahedronGeometry(0.45, 2);
    const wbcShellMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.14,
      metalness: 0.0,
      transparent: true,
      opacity: 0.58,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      sheen: 0.4,
      sheenColor: new THREE.Color(0xe2e8f0),
      depthWrite: false,
    });
    const wbcShellMesh = new THREE.InstancedMesh(
      wbcShellGeom,
      wbcShellMat,
      MAX_WBC
    );
    wbcShellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(wbcShellMesh);

    const wbcNucleusGeom = new THREE.DodecahedronGeometry(0.21, 1);
    const wbcNucleusMat = new THREE.MeshStandardMaterial({
      color: 0x0f766e,
      emissive: 0x0d655e,
      emissiveIntensity: 0.32,
      roughness: 0.42,
    });
    const wbcNucleusMesh = new THREE.InstancedMesh(
      wbcNucleusGeom,
      wbcNucleusMat,
      MAX_WBC
    );
    wbcNucleusMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(wbcNucleusMesh);

    // 3. Platelet InstancedMesh (Amber-gold #D97706 fragments)
    const pltGeom = new THREE.DodecahedronGeometry(0.14, 0);
    pltGeom.scale(1.3, 0.36, 0.95);
    const pltMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.28,
      metalness: 0.22,
    });
    const pltMesh = new THREE.InstancedMesh(pltGeom, pltMat, MAX_PLATELET);
    pltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(pltMesh);

    // 4. Biomarker Micro-Molecules InstancedMesh
    const molGeom = new THREE.SphereGeometry(0.09, 12, 10);
    const molMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.06,
    });
    const molMesh = new THREE.InstancedMesh(molGeom, molMat, MAX_MOLECULE);
    molMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(molMesh);

    const curveLut = buildCurveLut(160);
    const lutLen = curveLut.length - 1;

    const rbcData = createInstances(MAX_RBC, {
      minRadiusFrac: 0.05,
      maxRadiusFrac: 0.88,
      minSpeed: 0.042,
      maxSpeed: 0.068,
      minScale: 0.78,
      maxScale: 1.15,
      spinMultiplier: 1.4,
    });
    const wbcData = createInstances(MAX_WBC, {
      minRadiusFrac: 0.35,
      maxRadiusFrac: 0.82,
      minSpeed: 0.028,
      maxSpeed: 0.044,
      minScale: 0.85,
      maxScale: 1.18,
      spinMultiplier: 0.75,
    });
    const pltData = createInstances(MAX_PLATELET, {
      minRadiusFrac: 0.58,
      maxRadiusFrac: 0.96,
      minSpeed: 0.055,
      maxSpeed: 0.088,
      minScale: 0.72,
      maxScale: 1.22,
      spinMultiplier: 2.6,
    });
    const molData = createInstances(MAX_MOLECULE, {
      minRadiusFrac: 0.1,
      maxRadiusFrac: 0.96,
      minSpeed: 0.05,
      maxSpeed: 0.085,
      minScale: 0.75,
      maxScale: 1.35,
      spinMultiplier: 1.0,
    });

    const dummy = new THREE.Object3D();
    const posScratch = new THREE.Vector3();
    const wakeClosest = new THREE.Vector3();
    const wakeDelta = new THREE.Vector3();
    const pointerNdc = { x: 0, y: 0, active: false };
    const raycaster = new THREE.Raycaster();
    const pointerVec = new THREE.Vector2();
    const colorScratch = new THREE.Color();
    const richCrimson = new THREE.Color(0xc8102e);
    const deepRuby = new THREE.Color(0x991b1b);
    const paleAnemia = new THREE.Color(0xf07178);
    const tealO2 = new THREE.Color(0x0f766e);
    const goldLipid = new THREE.Color(0xd97706);
    const rubyIron = new THREE.Color(0x9f1239);

    let scrollFrac = Math.min(1, Math.max(0, window.scrollY / 520));
    let currentYaw = 0;
    let currentPitch = 0;
    let currentCamY = BASE_CAMERA_POS.y;
    let currentCamZ = BASE_CAMERA_POS.z;
    let surgeFactor = 1.0;
    let lastWarmthBucket = "";
    let lastLipidBucket = "";
    let lastTime = performance.now();
    let rafId = 0;

    function applyPaletteColors(cfg: BiologicalStateConfig) {
      const warmthBucket = cfg.rbcWarmth.toFixed(2);
      if (warmthBucket !== lastWarmthBucket) {
        lastWarmthBucket = warmthBucket;
        for (let i = 0; i < MAX_RBC; i++) {
          const item = rbcData[i];
          if (cfg.rbcWarmth < 0.6) {
            colorScratch
              .copy(paleAnemia)
              .lerp(richCrimson, item.seedColorFactor * 0.45);
          } else {
            colorScratch
              .copy(richCrimson)
              .lerp(deepRuby, item.seedColorFactor * 0.45);
          }
          rbcMesh.setColorAt(i, colorScratch);
        }
        if (rbcMesh.instanceColor) rbcMesh.instanceColor.needsUpdate = true;
      }

      const lipidBucket = cfg.lipidShare.toFixed(2);
      if (lipidBucket !== lastLipidBucket) {
        lastLipidBucket = lipidBucket;
        for (let i = 0; i < MAX_MOLECULE; i++) {
          const item = molData[i];
          if (item.seedColorFactor < cfg.lipidShare) {
            colorScratch.copy(goldLipid);
          } else if (i % 4 === 0 && cfg.rbcWarmth > 0.6) {
            colorScratch.copy(rubyIron);
          } else {
            colorScratch.copy(tealO2);
          }
          molMesh.setColorAt(i, colorScratch);
        }
        if (molMesh.instanceColor) molMesh.instanceColor.needsUpdate = true;
      }
    }

    function updateStreamPositions(dt: number, animate: boolean) {
      const cfg = configRef.current;
      applyPaletteColors(cfg);

      if (animate) {
        const targetSurge = analyzingRef.current ? 2.15 : 1.0;
        surgeFactor += (targetSurge - surgeFactor) * Math.min(1, dt * 3.5);

        const targetYaw = pointerNdc.active
          ? THREE.MathUtils.clamp(
              -pointerNdc.x * MAX_YAW_RAD,
              -MAX_YAW_RAD,
              MAX_YAW_RAD
            )
          : 0;
        const targetPitch = pointerNdc.active
          ? THREE.MathUtils.clamp(
              pointerNdc.y * MAX_PITCH_RAD,
              -MAX_PITCH_RAD,
              MAX_PITCH_RAD
            )
          : 0;

        // Frame lerp 0.06 at 60fps, normalized smoothly for high-refresh displays
        const frameLerp =
          1 - Math.pow(1 - PARALLAX_FRAME_LERP, Math.max(dt, 1 / 120) * 60);
        currentYaw += (targetYaw - currentYaw) * frameLerp;
        currentPitch += (targetPitch - currentPitch) * frameLerp;

        const targetCamY = BASE_CAMERA_POS.y - scrollFrac * 0.25;
        const targetCamZ = BASE_CAMERA_POS.z + scrollFrac * 0.6;
        currentCamY += (targetCamY - currentCamY) * frameLerp;
        currentCamZ += (targetCamZ - currentCamZ) * frameLerp;
      } else if (isReducedMotionActive()) {
        currentYaw = 0;
        currentPitch = 0;
        currentCamY = BASE_CAMERA_POS.y;
        currentCamZ = BASE_CAMERA_POS.z;
      }

      camera.position.set(BASE_CAMERA_POS.x, currentCamY, currentCamZ);
      camera.lookAt(BASE_LOOK_AT);
      camera.rotateY(currentYaw);
      camera.rotateX(currentPitch);
      camera.updateMatrixWorld();

      if (animate && pointerNdc.active) {
        pointerVec.set(pointerNdc.x, pointerNdc.y);
        raycaster.setFromCamera(pointerVec, camera);
      }

      const lumenMaxRadius = 2.4;

      function stepPool(
        items: CellInstance[],
        activeCount: number,
        mesh: THREE.InstancedMesh,
        secondaryMesh: THREE.InstancedMesh | null,
        shearOuterFast: boolean
      ) {
        mesh.count = activeCount;
        if (secondaryMesh) secondaryMesh.count = activeCount;

        for (let i = 0; i < activeCount; i++) {
          const item = items[i];
          if (animate) {
            // Hagen-Poiseuille profile vs outer platelet shear speed
            const laminar = shearOuterFast
              ? 0.8 + 0.45 * item.radiusFrac
              : 0.35 + 0.65 * (1 - item.radiusFrac * item.radiusFrac);
            item.u +=
              item.baseSpeed * laminar * cfg.speedMultiplier * surgeFactor * dt;
            if (item.u > 1) item.u -= 1;
            item.theta += item.spiralSpeed * dt * cfg.speedMultiplier;
            item.rotX += item.spinX * dt * surgeFactor;
            item.rotY += item.spinY * dt * surgeFactor;
            item.rotZ += item.spinZ * dt * surgeFactor;
          }

          const idxFloat = Math.max(0, Math.min(1, item.u)) * lutLen;
          const idx0 = Math.floor(idxFloat);
          const idx1 = Math.min(lutLen, idx0 + 1);
          const frac = idxFloat - idx0;

          const s0 = curveLut[idx0];
          const s1 = curveLut[idx1];

          posScratch.copy(s0.pos).lerp(s1.pos, frac);
          const rWorld = item.radiusFrac * lumenMaxRadius;
          const cosT = Math.cos(item.theta);
          const sinT = Math.sin(item.theta);

          posScratch.addScaledVector(s0.normal, cosT * rWorld);
          posScratch.addScaledVector(s0.binormal, sinT * rWorld * 0.82);

          if (animate && pointerNdc.active) {
            wakeDelta.copy(posScratch).sub(raycaster.ray.origin);
            const rayDist = wakeDelta.dot(raycaster.ray.direction);
            if (rayDist > 0) {
              wakeClosest
                .copy(raycaster.ray.origin)
                .addScaledVector(raycaster.ray.direction, rayDist);
              wakeDelta.copy(posScratch).sub(wakeClosest);
              const dSq = wakeDelta.lengthSq();
              if (dSq > 0.001 && dSq < 5.76) {
                const dist = Math.sqrt(dSq);
                const strength = (1 - dist / 2.4) * 0.9;
                const pushAlpha = Math.min(1, dt * 7);
                item.wakeOffset.x +=
                  ((wakeDelta.x / dist) * strength - item.wakeOffset.x) *
                  pushAlpha;
                item.wakeOffset.y +=
                  ((wakeDelta.y / dist) * strength - item.wakeOffset.y) *
                  pushAlpha;
                item.wakeOffset.z +=
                  ((wakeDelta.z / dist) * strength - item.wakeOffset.z) *
                  pushAlpha;
              } else {
                item.wakeOffset.multiplyScalar(Math.exp(-4 * dt));
              }
            } else {
              item.wakeOffset.multiplyScalar(Math.exp(-4 * dt));
            }
          } else if (animate) {
            item.wakeOffset.multiplyScalar(Math.exp(-4 * dt));
          } else if (isReducedMotionActive()) {
            item.wakeOffset.set(0, 0, 0);
          }

          posScratch.add(item.wakeOffset);

          dummy.position.copy(posScratch);
          dummy.rotation.set(item.rotX, item.rotY, item.rotZ);
          dummy.scale.setScalar(item.scale);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);

          if (secondaryMesh) {
            dummy.rotation.set(
              item.rotX * 0.6,
              item.rotY * 0.6,
              item.rotZ * 0.6
            );
            dummy.scale.setScalar(item.scale * 0.98);
            dummy.updateMatrix();
            secondaryMesh.setMatrixAt(i, dummy.matrix);
          }
        }

        mesh.instanceMatrix.needsUpdate = true;
        if (secondaryMesh) secondaryMesh.instanceMatrix.needsUpdate = true;
      }

      stepPool(rbcData, cfg.rbcCount, rbcMesh, null, false);
      stepPool(wbcData, cfg.wbcCount, wbcShellMesh, wbcNucleusMesh, false);
      stepPool(pltData, cfg.plateletCount, pltMesh, null, true);
      stepPool(molData, cfg.moleculeCount, molMesh, null, false);

      renderer.render(scene, camera);
    }

    function syncSize() {
      if (!container) return;
      const w = container.clientWidth || 1200;
      const h = container.clientHeight || 560;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    function isReducedMotionActive(): boolean {
      return (
        reducedMotionRef.current ||
        (typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      );
    }

    function isMotionDisabled(): boolean {
      return document.hidden || pausedRef.current || isReducedMotionActive();
    }

    function tick(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (!isMotionDisabled()) {
        updateStreamPositions(dt, true);
        rafId = window.requestAnimationFrame(tick);
      } else {
        updateStreamPositions(0, false);
        rafId = 0;
      }
    }

    function startOrStatic() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = performance.now();
      if (!isMotionDisabled()) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        updateStreamPositions(0, false);
      }
    }

    syncRunStateRef.current = startOrStatic;

    renderOnceRef.current = () => {
      if (isMotionDisabled()) {
        updateStreamPositions(0, false);
      }
    };

    function onPointerMove(e: PointerEvent) {
      if (!container || pausedRef.current || isReducedMotionActive()) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      pointerNdc.active =
        e.clientY >= rect.top - 120 && e.clientY <= rect.bottom + 120;
    }

    function onPointerInactive() {
      pointerNdc.active = false;
    }

    function onScroll() {
      scrollFrac = Math.min(1, Math.max(0, window.scrollY / 520));
    }

    function onVisibilityChange() {
      if (!document.hidden) {
        startOrStatic();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function onResize() {
      syncSize();
      updateStreamPositions(0, false);
    }

    function onWebglContextLost(event: Event) {
      event.preventDefault();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function onWebglContextRestored() {
      syncSize();
      startOrStatic();
    }

    syncSize();
    startOrStatic();

    canvas.addEventListener("webglcontextlost", onWebglContextLost);
    canvas.addEventListener("webglcontextrestored", onWebglContextRestored);
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("blur", onPointerInactive, { passive: true });
    document.addEventListener("mouseleave", onPointerInactive, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      renderOnceRef.current = null;
      syncRunStateRef.current = null;
      canvas.removeEventListener("webglcontextlost", onWebglContextLost);
      canvas.removeEventListener("webglcontextrestored", onWebglContextRestored);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("blur", onPointerInactive);
      document.removeEventListener("mouseleave", onPointerInactive);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      rbcGeom.dispose();
      rbcMat.dispose();
      wbcShellGeom.dispose();
      wbcShellMat.dispose();
      wbcNucleusGeom.dispose();
      wbcNucleusMat.dispose();
      pltGeom.dispose();
      pltMat.dispose();
      molGeom.dispose();
      molMat.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      data-testid="blood-stream-3d"
      aria-hidden="true"
      className="no-print pointer-events-none absolute inset-0 overflow-hidden bg-[#FAFAFA]"
    >
      {webglReady ? (
        <canvas
          ref={canvasRef}
          data-testid="blood-stream-canvas"
          className="h-full w-full"
        />
      ) : (
        <svg
          data-testid="blood-stream-canvas"
          data-biological-state={biologicalState}
          viewBox="0 0 1200 600"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full opacity-90"
        >
          <defs>
            <radialGradient id="rbcFallback" cx="38%" cy="35%" r="60%">
              <stop offset="0%" stopColor="#991B1B" />
              <stop offset="55%" stopColor="#C8102E" />
              <stop offset="100%" stopColor="#881337" />
            </radialGradient>
            <radialGradient id="rbcFallbackPale" cx="38%" cy="35%" r="60%">
              <stop offset="0%" stopColor="#E11D48" />
              <stop offset="55%" stopColor="#F07178" />
              <stop offset="100%" stopColor="#FDA4AF" />
            </radialGradient>
          </defs>
          <path
            d="M 520 570 C 660 440, 820 270, 1260 65"
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="170"
            strokeOpacity="0.45"
          />
          {SVG_FALLBACK_RBCS.slice(
            0,
            biologicalState === "anemia"
              ? 3
              : biologicalState === "normal"
              ? 7
              : 6
          ).map((rbc, idx) => (
            <ellipse
              key={idx}
              cx={rbc.cx}
              cy={rbc.cy}
              rx={rbc.rx}
              ry={rbc.ry}
              fill={
                config.rbcWarmth < 0.6
                  ? "url(#rbcFallbackPale)"
                  : "url(#rbcFallback)"
              }
              fillOpacity={config.rbcWarmth < 0.6 ? 0.68 : 0.94}
              transform={`rotate(${rbc.angle} ${rbc.cx} ${rbc.cy})`}
            />
          ))}
          {SVG_FALLBACK_WBCS.slice(
            0,
            biologicalState === "immune"
              ? 4
              : biologicalState === "anemia"
              ? 1
              : 2
          ).map((wbc, idx) => (
            <g key={idx}>
              <circle
                cx={wbc.cx}
                cy={wbc.cy}
                r={wbc.r}
                fill="#F8FAFC"
                fillOpacity="0.82"
                stroke="#94A3B8"
                strokeWidth="1.5"
              />
              <circle
                cx={wbc.cx}
                cy={wbc.cy}
                r={Math.round(wbc.r * 0.42)}
                fill="#0F766E"
              />
            </g>
          ))}
          {SVG_FALLBACK_LIPIDS.slice(
            0,
            biologicalState === "lipid"
              ? 10
              : biologicalState === "anemia"
              ? 2
              : 4
          ).map((dot, idx) => (
            <circle
              key={idx}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill="#D97706"
              fillOpacity={biologicalState === "lipid" ? 0.95 : 0.85}
            />
          ))}
          {SVG_FALLBACK_TEAL_O2.slice(
            0,
            biologicalState === "anemia" ? 2 : 4
          ).map((mol, idx) => (
            <circle
              key={idx}
              cx={mol.cx}
              cy={mol.cy}
              r={mol.r}
              fill="#0F766E"
              fillOpacity="0.85"
            />
          ))}
          {config.rbcWarmth > 0.6 && (
            <>
              <circle cx="775" cy="395" r="4" fill="#9F1239" fillOpacity="0.85" />
              <circle cx="1015" cy="240" r="3.5" fill="#9F1239" fillOpacity="0.85" />
            </>
          )}
        </svg>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[46%] bg-gradient-to-r from-[#FAFAFA] via-[#FAFAFA]/85 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: 0.02,
          backgroundImage: NOISE_GRAIN_DATA_URI,
        }}
      />
    </div>
  );
}
