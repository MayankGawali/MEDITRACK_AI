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
  deepRbcCount: number;
  fgRbcCount: number;
  wbcCount: number;
  plateletCount: number;
  moleculeCount: number;
  streakCount: number;
  rbcWarmth: number; // 0.34 = hypochromic coral-rose, 1.0 = rich oxygenated #C8102E
  speedMultiplier: number;
  lipidShare: number;
  streamOpacity: number;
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
      "Balanced erythrocyte density, pulsatile arterial laminar streamlines, and physiological leukocyte/platelet ratios.",
    rbcCount: 124,
    deepRbcCount: 54,
    fgRbcCount: 10,
    wbcCount: 5,
    plateletCount: 22,
    moleculeCount: 32,
    streakCount: 64,
    rbcWarmth: 1.0,
    speedMultiplier: 1.0,
    lipidShare: 0.24,
    streamOpacity: 0.28,
  },
  immune: {
    id: "immune",
    label: "Immune Response (High WBC)",
    shortLabel: "Immune Response (High WBC)",
    description:
      "Elevated frosted-pearl leukocytes rolling along outer vascular streamlines with heightened plasma signaling.",
    rbcCount: 108,
    deepRbcCount: 46,
    fgRbcCount: 9,
    wbcCount: 15,
    plateletCount: 28,
    moleculeCount: 42,
    streakCount: 70,
    rbcWarmth: 0.94,
    speedMultiplier: 1.16,
    lipidShare: 0.18,
    streamOpacity: 0.33,
  },
  lipid: {
    id: "lipid",
    label: "Lipid Surge (High LDL/TG)",
    shortLabel: "Lipid Surge (High LDL/TG)",
    description:
      "Abundant golden LDL/triglyceride micro-globules suspended in plasma with heavier viscous drag.",
    rbcCount: 112,
    deepRbcCount: 48,
    fgRbcCount: 9,
    wbcCount: 6,
    plateletCount: 28,
    moleculeCount: 54,
    streakCount: 58,
    rbcWarmth: 0.92,
    speedMultiplier: 0.84,
    lipidShare: 0.82,
    streamOpacity: 0.32,
  },
  anemia: {
    id: "anemia",
    label: "Anemia (Low Hb)",
    shortLabel: "Anemia (Low Hb)",
    description:
      "Sparse hypochromic red blood cells with paler oxygenation tone, reduced ferritin carriers, and faster compensatory flow.",
    rbcCount: 56,
    deepRbcCount: 24,
    fgRbcCount: 5,
    wbcCount: 4,
    plateletCount: 16,
    moleculeCount: 22,
    streakCount: 52,
    rbcWarmth: 0.34,
    speedMultiplier: 1.32,
    lipidShare: 0.26,
    streamOpacity: 0.21,
  },
};

const MAX_RBC = 132;
const MAX_DEEP_RBC = 60;
const MAX_FG_RBC = 12;
const MAX_WBC = 16;
const MAX_PLATELET = 30;
const MAX_MOLECULE = 54;
const MAX_STREAK = 72;
const PLASMA_PARTICLE_COUNT = 240;

const GOLDEN_ANGLE = 2.399963229728653;
const MAX_YAW_RAD = 0.068;
const MAX_PITCH_RAD = 0.04;
const PARALLAX_FRAME_LERP = 0.06;

const BASE_CAMERA_POS = new THREE.Vector3(0, 0, 12.4);
const BASE_LOOK_AT = new THREE.Vector3(0, -0.04, 0);

const NOISE_GRAIN_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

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

function buildBiconcaveRbcGeometry(
  radialSegments = 28,
  profileSteps = 16
): THREE.LatheGeometry {
  // Evans-Fung parametric biconcave erythrocyte profile ordered bottom-to-top (-yHalf -> +yHalf)
  // with deep central pallor luma so hemoglobin subsurface tint drives both arterial crimson and anemia.
  const pts: THREE.Vector2[] = [];
  const R = 0.54;
  const steps = profileSteps;

  const evalYHalf = (rho: number) => {
    const rn = rho / R;
    return (
      0.5 *
      R *
      Math.sqrt(Math.max(0.0001, 1 - rn * rn)) *
      (0.15 + 1.56 * rn * rn - 0.78 * rn * rn * rn * rn)
    );
  };

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rho = Math.sin(t * (Math.PI / 2)) * R;
    const yHalf = i === steps ? 0 : evalYHalf(rho);
    pts.push(new THREE.Vector2(rho, -yHalf));
  }

  for (let i = steps - 1; i >= 0; i--) {
    const t = i / steps;
    const rho = Math.sin(t * (Math.PI / 2)) * R;
    const yHalf = evalYHalf(rho);
    pts.push(new THREE.Vector2(rho, yHalf));
  }

  const geom = new THREE.LatheGeometry(pts, radialSegments);
  geom.computeVertexNormals();

  const posAttr = geom.getAttribute("position");
  const colors = new Float32Array(posAttr.count * 3);
  const dimpleLuma = new THREE.Color(0x471b24);
  const bellyLuma = new THREE.Color(0xffffff);
  const rimLuma = new THREE.Color(0xdcc0c8);
  const scratch = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const rn = Math.min(1, Math.hypot(x, z) / R);
    if (rn < 0.65) {
      scratch.copy(dimpleLuma).lerp(bellyLuma, Math.pow(rn / 0.65, 1.35));
    } else {
      scratch.copy(bellyLuma).lerp(rimLuma, (rn - 0.65) / 0.35);
    }
    colors[i * 3] = scratch.r;
    colors[i * 3 + 1] = scratch.g;
    colors[i * 3 + 2] = scratch.b;
  }

  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geom;
}

function buildOrganicWbcShellGeometry(): THREE.BufferGeometry {
  // Smooth multi-harmonic leukocyte membrane evaluated strictly on unit direction -> zero facets
  const radius = 0.44;
  const geom = new THREE.SphereGeometry(radius, 24, 18);
  const pos = geom.getAttribute("position");
  const dir = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    dir.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const len = dir.length() || 1;
    dir.divideScalar(len);

    const waveA = Math.sin(dir.x * 5.0 + dir.y * 3.7) * Math.cos(dir.z * 4.5);
    const waveB = Math.cos(dir.y * 7.2 - dir.z * 4.9) * Math.sin(dir.x * 6.1);
    const waveC = Math.sin((dir.x + dir.z) * 8.4) * 0.5;
    const disp = 1.0 + 0.038 * waveA + 0.02 * waveB + 0.012 * waveC;
    pos.setXYZ(
      i,
      dir.x * radius * disp,
      dir.y * radius * disp,
      dir.z * radius * disp
    );
  }

  geom.computeVertexNormals();
  return geom;
}

function buildLobedNucleusGeometry(): THREE.BufferGeometry {
  // 5-lobe polymorphic neutrophil nucleus nestled organically inside the frosted membrane
  const lobeSpecs = [
    { x: -0.095, y: 0.054, z: 0.028, r: 0.105 },
    { x: 0.088, y: 0.062, z: -0.022, r: 0.098 },
    { x: 0.024, y: -0.084, z: 0.036, r: 0.102 },
    { x: -0.052, y: -0.044, z: -0.056, r: 0.086 },
    { x: 0.058, y: -0.012, z: 0.058, r: 0.082 },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  for (const spec of lobeSpecs) {
    const sphere = new THREE.SphereGeometry(spec.r, 14, 12);
    sphere.translate(spec.x, spec.y, spec.z);
    const posAttr = sphere.getAttribute("position");
    const normAttr = sphere.getAttribute("normal");
    const idxAttr = sphere.getIndex();

    for (let i = 0; i < posAttr.count; i++) {
      positions.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
      normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
    }
    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i++) {
        indices.push(idxAttr.getX(i) + vertexOffset);
      }
    }
    vertexOffset += posAttr.count;
    sphere.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  merged.setIndex(indices);
  return merged;
}

interface CurveSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
}

function buildDiagonalCurveLut(
  controlPoints: THREE.Vector3[],
  segments = 200
): { curve: THREE.CatmullRomCurve3; samples: CurveSample[] } {
  const curve = new THREE.CatmullRomCurve3(
    controlPoints,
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
  return { curve, samples };
}

function buildViewportControlPoints(
  aspect: number,
  camZ: number
): { main: THREE.Vector3[]; deep: THREE.Vector3[]; fg: THREE.Vector3[] } {
  const halfH = camZ * Math.tan(THREE.MathUtils.degToRad(21));
  const halfW = halfH * Math.max(0.35, aspect);
  const isPortrait = aspect < 0.92;

  if (isPortrait) {
    // Portrait / mobile: graceful diagonal river sweeping behind #workspace-panel up-right
    return {
      main: [
        new THREE.Vector3(-halfW * 1.48, -halfH * 1.1, 1.35),
        new THREE.Vector3(-halfW * 0.44, -halfH * 0.44, 0.52),
        new THREE.Vector3(halfW * 0.14, -halfH * 0.04, -0.05),
        new THREE.Vector3(halfW * 0.64, halfH * 0.48, -0.78),
        new THREE.Vector3(halfW * 1.44, halfH * 1.12, -2.25),
      ],
      deep: [
        new THREE.Vector3(-halfW * 1.68, -halfH * 0.72, -4.0),
        new THREE.Vector3(-halfW * 0.2, -halfH * 0.1, -5.2),
        new THREE.Vector3(halfW * 0.5, halfH * 0.34, -6.5),
        new THREE.Vector3(halfW * 1.58, halfH * 1.1, -8.9),
      ],
      fg: [
        new THREE.Vector3(-halfW * 1.38, -halfH * 1.18, 2.9),
        new THREE.Vector3(halfW * 0.22, -halfH * 0.12, 2.45),
        new THREE.Vector3(halfW * 1.32, halfH * 1.14, 1.9),
      ],
    };
  }

  // Landscape / desktop / ultrawide: bottom-left behind #workspace-panel -> diagonally up-right
  const xSpan = Math.min(halfW, 17.5);
  return {
    main: [
      new THREE.Vector3(-xSpan * 1.2, -halfH * 1.08, 1.4),
      new THREE.Vector3(-xSpan * 0.44, -halfH * 0.46, 0.55),
      new THREE.Vector3(xSpan * 0.06, -halfH * 0.06, -0.02),
      new THREE.Vector3(xSpan * 0.58, halfH * 0.38, -0.62),
      new THREE.Vector3(xSpan * 1.24, halfH * 1.08, -1.55),
    ],
    deep: [
      new THREE.Vector3(-xSpan * 1.34, -halfH * 0.76, -3.6),
      new THREE.Vector3(-xSpan * 0.32, -halfH * 0.18, -4.8),
      new THREE.Vector3(xSpan * 0.38, halfH * 0.28, -5.9),
      new THREE.Vector3(xSpan * 1.4, halfH * 1.14, -7.8),
    ],
    fg: [
      new THREE.Vector3(-xSpan * 1.12, -halfH * 1.18, 3.25),
      new THREE.Vector3(xSpan * 0.18, -halfH * 0.14, 2.75),
      new THREE.Vector3(xSpan * 1.16, halfH * 1.1, 2.2),
    ],
  };
}

function buildSoftPlasmaRibbonGeometry(
  lut: CurveSample[],
  radius: number,
  angleOffset: number,
  halfWidth: number,
  twistTurns: number,
  segments = 120
): THREE.BufferGeometry {
  const lutLen = lut.length - 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const center = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const binormRibbon = new THREE.Vector3();
  const prevCenter = new THREE.Vector3();
  const tangentApprox = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const idxFloat = u * lutLen;
    const idx0 = Math.floor(idxFloat);
    const idx1 = Math.min(lutLen, idx0 + 1);
    const frac = idxFloat - idx0;
    const s0 = lut[idx0];
    const s1 = lut[idx1];

    center.copy(s0.pos).lerp(s1.pos, frac);
    const angle = angleOffset + u * Math.PI * twistTurns;
    radial
      .copy(s0.normal)
      .multiplyScalar(Math.cos(angle) * radius)
      .addScaledVector(s0.binormal, Math.sin(angle) * radius * 0.76);
    center.add(radial);

    if (i === 0) {
      tangentApprox.copy(s0.tangent);
    } else {
      tangentApprox.copy(center).sub(prevCenter).normalize();
    }
    prevCenter.copy(center);

    binormRibbon.set(0, 0, 1).cross(tangentApprox).normalize();
    if (binormRibbon.lengthSq() < 0.001) {
      binormRibbon.copy(s0.binormal);
    }

    const pLeft = center.clone().addScaledVector(binormRibbon, -halfWidth);
    const pRight = center.clone().addScaledVector(binormRibbon, halfWidth);
    positions.push(pLeft.x, pLeft.y, pLeft.z, pRight.x, pRight.y, pRight.z);
    uvs.push(u, 0, u, 1);

    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

interface CellInstance {
  u: number;
  radiusFrac: number;
  theta: number;
  spiralSpeed: number;
  baseSpeed: number;
  scale: number;
  livePresence: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  wakeOffset: THREE.Vector3;
  seedColorFactor: number;
}

function createInstances(
  maxCount: number,
  activeInitial: number,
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
  const radialShells = 6;
  for (let i = 0; i < maxCount; i++) {
    // Stratified golden-angle phyllotaxis lanes + Weyl u sequence prevent clumping
    // and keep every active prefix (e.g. Anemia 56 vs Normal 124) evenly distributed end-to-end.
    const shell = ((i % radialShells) + Math.random() * 0.72) / radialShells;
    const radiusFrac =
      options.minRadiusFrac +
      Math.pow(shell, 0.85) * (options.maxRadiusFrac - options.minRadiusFrac);
    const theta = (i * GOLDEN_ANGLE + Math.random() * 0.42) % (Math.PI * 2);
    const u = ((i * 0.6180339887498949 + Math.random() * 0.035) % 1 + 1) % 1;

    out.push({
      u,
      radiusFrac,
      theta,
      spiralSpeed: (Math.random() - 0.5) * 0.34,
      baseSpeed:
        options.minSpeed + Math.random() * (options.maxSpeed - options.minSpeed),
      scale:
        options.minScale + Math.random() * (options.maxScale - options.minScale),
      livePresence: i < activeInitial ? 1 : 0,
      rotX: Math.random() * Math.PI * 2,
      rotY: Math.random() * Math.PI * 2,
      rotZ: Math.random() * Math.PI * 2,
      spinX: (Math.random() - 0.5) * options.spinMultiplier,
      spinY: (Math.random() - 0.5) * options.spinMultiplier,
      spinZ: (Math.random() - 0.5) * options.spinMultiplier,
      wakeOffset: new THREE.Vector3(),
      seedColorFactor: Math.random(),
    });
  }
  return out;
}

function drawStaticFallbackCanvas(
  canvas: HTMLCanvasElement,
  cfg: BiologicalStateConfig
) {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(320, Math.round(rect.width || 1280));
  const h = Math.max(300, Math.round(rect.height || 780));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (
    canvas.width !== Math.round(w * dpr) ||
    canvas.height !== Math.round(h * dpr)
  ) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // Deep hematologic obsidian base
  ctx.fillStyle = "#080305";
  ctx.fillRect(0, 0, w, h);

  // Volumetric diagonal arterial darkfield aura
  const auraGrad = ctx.createLinearGradient(0, h, w, 0);
  auraGrad.addColorStop(0, "rgba(150, 12, 38, 0.22)");
  auraGrad.addColorStop(0.5, "rgba(200, 16, 46, 0.16)");
  auraGrad.addColorStop(1, "rgba(120, 10, 32, 0.18)");
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-80, h * 1.05);
  ctx.bezierCurveTo(w * 0.25, h * 0.85, w * 0.72, h * 0.42, w + 80, h * 0.16);
  ctx.lineTo(w + 80, -60);
  ctx.bezierCurveTo(w * 0.65, h * 0.15, w * 0.2, h * 0.58, -80, h * 0.76);
  ctx.closePath();
  ctx.fillStyle = auraGrad;
  ctx.filter = "blur(28px)";
  ctx.fill();
  ctx.restore();

  // Soft wide Gaussian-like plasma wisps + subtle diagonal flow filaments
  const wispSpecs = [
    { off: -38, width: 24, color: "rgba(225, 29, 72, 0.13)" },
    { off: 4, width: 34, color: "rgba(200, 16, 46, 0.16)" },
    { off: 34, width: 18, color: "rgba(229, 169, 109, 0.10)" },
  ];
  for (const ws of wispSpecs) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-40, h * 0.96 + ws.off);
    ctx.bezierCurveTo(
      w * 0.32,
      h * 0.72 + ws.off,
      w * 0.66,
      h * 0.34 + ws.off,
      w + 40,
      h * 0.06 + ws.off
    );
    ctx.strokeStyle = ws.color;
    ctx.lineWidth = ws.width;
    ctx.lineCap = "round";
    ctx.filter = "blur(8px)";
    ctx.stroke();
    ctx.restore();
  }

  // Diagonal velocity streaks
  for (let i = 0; i < 18; i++) {
    const t = (i + 0.2) / 18;
    const x = w * (0.04 + t * 0.9) + Math.sin(i * 2.3) * 46;
    const y = h * (0.94 - t * 0.84) + Math.cos(i * 1.9) * 32;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.58);
    const sGrad = ctx.createLinearGradient(-34, 0, 34, 0);
    sGrad.addColorStop(0, "rgba(251, 113, 133, 0)");
    sGrad.addColorStop(0.5, "rgba(251, 113, 133, 0.26)");
    sGrad.addColorStop(1, "rgba(251, 113, 133, 0)");
    ctx.strokeStyle = sGrad;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-34, 0);
    ctx.lineTo(34, 0);
    ctx.stroke();
    ctx.restore();
  }

  // Stratified diagonal biconcave RBCs
  const rbcTotal = cfg.id === "anemia" ? 10 : cfg.id === "normal" ? 22 : 18;
  for (let i = 0; i < rbcTotal; i++) {
    const t = (i + 0.35) / rbcTotal;
    const lane = ((i % 5) - 2) * 26;
    const x = w * (0.04 + t * 0.92) + lane * 0.7;
    const y = h * (0.91 - t * 0.82) + lane;
    const rx = 18 + (i % 4) * 6;
    const ry = rx * 0.56;
    const angle = -0.58 + Math.sin(i * 1.3) * 0.22;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const grad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    if (cfg.rbcWarmth < 0.6) {
      grad.addColorStop(0, "rgba(96, 26, 42, 0.85)");
      grad.addColorStop(0.6, "rgba(228, 122, 140, 0.88)");
      grad.addColorStop(1, "rgba(244, 162, 176, 0.88)");
    } else {
      grad.addColorStop(0, "rgba(56, 5, 16, 0.94)");
      grad.addColorStop(0.6, "rgba(206, 18, 54, 0.94)");
      grad.addColorStop(1, "rgba(248, 86, 114, 0.86)");
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Organic WBCs with multi-lobed seafoam-emerald chromatin
  const wbcTotal = cfg.id === "immune" ? 6 : cfg.id === "anemia" ? 2 : 3;
  for (let i = 0; i < wbcTotal; i++) {
    const t = 0.16 + (i / Math.max(1, wbcTotal)) * 0.72;
    const x = w * t + (i % 2 === 0 ? -28 : 28);
    const y = h * (0.87 - t * 0.75);
    const r = 18 + (i % 2) * 4;

    const halo = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    halo.addColorStop(0, "rgba(248, 242, 243, 0.10)");
    halo.addColorStop(0.7, "rgba(253, 212, 220, 0.18)");
    halo.addColorStop(1, "rgba(255, 232, 238, 0.40)");
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = halo;
    ctx.fill();

    const lobes = [
      [-3.4, 2.0, r * 0.2],
      [3.2, 1.8, r * 0.19],
      [0.4, -3.2, r * 0.2],
      [-1.8, -1.6, r * 0.16],
    ];
    for (const [lx, ly, lr] of lobes) {
      ctx.beginPath();
      ctx.arc(x + lx, y + ly, lr, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(94, 234, 212, 0.68)";
      ctx.fill();
    }
  }

  // Lipid gold & plasma particles
  const molTotal = cfg.id === "lipid" ? 30 : 14;
  for (let i = 0; i < molTotal; i++) {
    const t = (i + 0.3) / molTotal;
    const x = w * (0.06 + t * 0.88) + Math.cos(i * 3.1) * 48;
    const y = h * (0.88 - t * 0.76) + Math.sin(i * 2.4) * 36;
    ctx.beginPath();
    ctx.arc(x, y, i % 3 === 0 ? 4.0 : 2.4, 0, Math.PI * 2);
    ctx.fillStyle =
      i / molTotal < cfg.lipidShare
        ? "rgba(245, 158, 11, 0.86)"
        : "rgba(253, 164, 175, 0.68)";
    ctx.fill();
  }

  ctx.restore();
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
    if (webglReady) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;

    const redraw = () => drawStaticFallbackCanvas(canvas, config);
    redraw();

    const observer =
      container && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => redraw())
        : null;
    if (container && observer) observer.observe(container);

    window.addEventListener("resize", redraw, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", redraw);
    };
  }, [webglReady, config]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || typeof window === "undefined") return;

    const markUnsupported = () => {
      window.queueMicrotask(() => setWebglReady(false));
    };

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

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x080305, 0.029);

    const initW = container.clientWidth || 1280;
    const initH = container.clientHeight || 820;
    const camera = new THREE.PerspectiveCamera(42, initW / initH, 0.1, 65);
    camera.position.copy(BASE_CAMERA_POS);
    camera.lookAt(BASE_LOOK_AT);

    // 0. Volumetric Diagonal Darkfield Vascular Backdrop Plane (Clip-space GLSL)
    const backdropUniforms = {
      uTime: { value: 0 },
      uAspect: { value: initW / Math.max(1, initH) },
      uPulse: { value: 1.0 },
      uWarmth: { value: configRef.current.rbcWarmth },
      uLipidShare: { value: configRef.current.lipidShare },
      uSurge: { value: 1.0 },
    };

    const backdropGeom = new THREE.PlaneGeometry(2, 2);
    const backdropMat = new THREE.ShaderMaterial({
      uniforms: backdropUniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.999, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uAspect;
        uniform float uPulse;
        uniform float uWarmth;
        uniform float uLipidShare;
        uniform float uSurge;
        varying vec2 vUv;

        void main() {
          vec2 p = (vUv - 0.5) * vec2(max(uAspect, 0.5), 1.0);
          vec2 axis = normalize(vec2(max(uAspect, 0.58), 1.0));
          vec2 perp = vec2(-axis.y, axis.x);

          float along = dot(p, axis);
          float wave = 0.048 * sin(along * 3.2 - uTime * 1.05 * uSurge) +
                       0.022 * cos(along * 5.8 - uTime * 1.55 * uSurge);
          float across = dot(p, perp) - wave;

          float bandCore = exp(-(across * across) / 0.062);
          float bandHalo = exp(-(across * across) / 0.26);

          // Traveling systolic light wave moving diagonally bottom-left -> top-right
          float pulseTravel = 0.72 + 0.34 * pow(0.5 + 0.5 * sin(along * 2.8 - uTime * 2.9 * uSurge), 2.5);

          // Gently darken top-left quadrant so hero typography stays effortless to read
          float heroMask = smoothstep(-0.28, 0.42, vUv.x + (1.0 - vUv.y) * 0.55);

          vec3 oxblood = mix(vec3(0.30, 0.08, 0.14), vec3(0.40, 0.02, 0.08), uWarmth);
          vec3 arterial = mix(vec3(0.64, 0.25, 0.33), vec3(0.82, 0.05, 0.16), uWarmth);
          vec3 lipidAmber = vec3(0.58, 0.35, 0.11) * max(0.0, uLipidShare - 0.3) * 0.72;

          vec3 glow = (oxblood * bandHalo * 0.32 + (arterial + lipidAmber) * bandCore * 0.38) *
                      (0.84 + 0.22 * (uPulse - 1.0)) * pulseTravel * (0.34 + 0.66 * heroMask);

          gl_FragColor = vec4(glow, 1.0);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const backdropMesh = new THREE.Mesh(backdropGeom, backdropMat);
    backdropMesh.frustumCulled = false;
    backdropMesh.renderOrder = -10;
    scene.add(backdropMesh);

    // Cinematic darkfield hematology 3-point lighting (soft warm key + deep crimson backlight)
    const hemiLight = new THREE.HemisphereLight(0xffe8ec, 0x1b040a, 1.0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff0f2, 1.95);
    keyLight.position.set(6.2, 9.2, 10.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xff385d, 2.55);
    rimLight.position.set(-8.5, -5.0, -7.0);
    scene.add(rimLight);

    const crimsonCoreLight = new THREE.PointLight(0xd91432, 2.15, 28);
    crimsonCoreLight.position.set(0.9, -0.3, 5.5);
    scene.add(crimsonCoreLight);

    // 1. Primary Foreground RBC InstancedMesh (Velvety organic hemoglobin SSS — zero plastic shine)
    const rbcSssUniforms = {
      uSssTint: { value: new THREE.Color(0xff2345) },
      uPulseGlow: { value: 0.45 },
    };
    const rbcGeom = buildBiconcaveRbcGeometry(28, 16);
    const deepRbcGeom = buildBiconcaveRbcGeometry(16, 10);
    const rbcMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.0,
      clearcoat: 0.08,
      clearcoatRoughness: 0.56,
      sheen: 0.58,
      sheenRoughness: 0.58,
      sheenColor: new THREE.Color(0xff8ea3),
      emissive: new THREE.Color(0x260309),
      emissiveIntensity: 0.34,
    });
    rbcMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSssTint = rbcSssUniforms.uSssTint;
      shader.uniforms.uPulseGlow = rbcSssUniforms.uPulseGlow;
      shader.fragmentShader =
        `
        uniform vec3 uSssTint;
        uniform float uPulseGlow;
        ` +
        shader.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          vec3 rbcViewDir = normalize(vViewPosition);
          vec3 rbcNorm = normalize(normal);
          float rbcNdotV = clamp(abs(dot(rbcNorm, rbcViewDir)), 0.0, 1.0);
          float rbcRim = pow(1.0 - rbcNdotV, 2.25);
          // Subsurface backlit glow through thin biconcave membrane center
          float rbcBack = pow(clamp(dot(rbcNorm, normalize(vec3(-0.45, -0.35, -0.82))), 0.0, 1.0), 1.6);
          totalEmissiveRadiance += uSssTint * (rbcRim * uPulseGlow + rbcBack * 0.22);
          `
        );
    };

    const rbcMesh = new THREE.InstancedMesh(rbcGeom, rbcMat, MAX_RBC);
    rbcMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(rbcMesh);

    // 1b. Foreground Soft-Focus Bokeh RBC Layer (macro lens depth-of-field)
    const fgRbcMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.0,
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
      emissive: new THREE.Color(0x880f26),
      emissiveIntensity: 0.55,
    });
    fgRbcMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSssTint = rbcSssUniforms.uSssTint;
      shader.fragmentShader =
        `
        uniform vec3 uSssTint;
        ` +
        shader.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          vec3 fgViewDir = normalize(vViewPosition);
          float fgNdotV = clamp(abs(dot(normalize(normal), fgViewDir)), 0.0, 1.0);
          float fgRim = pow(1.0 - fgNdotV, 1.9);
          totalEmissiveRadiance += uSssTint * fgRim * 0.65;
          diffuseColor.a *= mix(0.45, 1.15, fgRim);
          `
        );
    };
    const fgRbcMesh = new THREE.InstancedMesh(
      deepRbcGeom,
      fgRbcMat,
      MAX_FG_RBC
    );
    fgRbcMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    fgRbcMesh.renderOrder = 3;
    scene.add(fgRbcMesh);

    // 2. Deep Capillary Background RBC InstancedMesh (Opaque fog-faded depth-of-field layer)
    const deepRbcMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.0,
      emissive: new THREE.Color(0x1a0207),
      emissiveIntensity: 0.22,
    });
    const deepRbcMesh = new THREE.InstancedMesh(
      deepRbcGeom,
      deepRbcMat,
      MAX_DEEP_RBC
    );
    deepRbcMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(deepRbcMesh);

    // 3. Organic Leukocytes (WBC) with translucent Fresnel membrane & multi-lobed chromatin
    const wbcShellGeom = buildOrganicWbcShellGeometry();
    const wbcShellMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff5f7,
      roughness: 0.34,
      metalness: 0.0,
      transparent: true,
      opacity: 0.34,
      clearcoat: 0.16,
      clearcoatRoughness: 0.45,
      sheen: 0.78,
      sheenRoughness: 0.38,
      sheenColor: new THREE.Color(0xffe4ea),
      emissive: new THREE.Color(0x28151e),
      emissiveIntensity: 0.22,
      depthWrite: false,
    });
    wbcShellMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 wbcViewDir = normalize(vViewPosition);
        float wbcNdotV = clamp(abs(dot(normalize(normal), wbcViewDir)), 0.0, 1.0);
        float wbcHalo = pow(1.0 - wbcNdotV, 2.1);
        totalEmissiveRadiance += vec3(0.92, 0.84, 0.88) * wbcHalo * 0.36;
        diffuseColor.a = mix(0.10, 0.52, wbcHalo);
        `
      );
    };
    const wbcShellMesh = new THREE.InstancedMesh(
      wbcShellGeom,
      wbcShellMat,
      MAX_WBC
    );
    wbcShellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(wbcShellMesh);

    const wbcNucleusGeom = buildLobedNucleusGeometry();
    const wbcNucleusMat = new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      emissive: 0x0d9488,
      emissiveIntensity: 0.58,
      roughness: 0.38,
      transparent: true,
      opacity: 0.84,
    });
    const wbcNucleusMesh = new THREE.InstancedMesh(
      wbcNucleusGeom,
      wbcNucleusMat,
      MAX_WBC
    );
    wbcNucleusMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(wbcNucleusMesh);

    // 4. Platelet InstancedMesh (Smooth lenticular warm serum-amber bio-discs)
    const pltGeom = new THREE.SphereGeometry(0.115, 12, 9);
    pltGeom.scale(1.42, 0.34, 0.94);
    const pltMat = new THREE.MeshStandardMaterial({
      color: 0xf6c46d,
      emissive: 0x78350f,
      emissiveIntensity: 0.34,
      roughness: 0.38,
      metalness: 0.04,
    });
    const pltMesh = new THREE.InstancedMesh(pltGeom, pltMat, MAX_PLATELET);
    pltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(pltMesh);

    // 5. Biomarker Micro-Molecules InstancedMesh
    const molGeom = new THREE.SphereGeometry(0.078, 14, 10);
    const molMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.04,
      emissive: new THREE.Color(0x2c140e),
      emissiveIntensity: 0.34,
    });
    const molMesh = new THREE.InstancedMesh(molGeom, molMat, MAX_MOLECULE);
    molMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(molMesh);

    // 5b. Laminar Velocity Micro-Streaks (Tangent-aligned translucent fluid filaments)
    const streakGeom = new THREE.PlaneGeometry(0.055, 1.45);
    const streakMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xfb7185) },
        uOpacity: { value: 0.22 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float along = sin(vUv.y * 3.14159265);
          float across = exp(-pow((vUv.x - 0.5) * 3.4, 2.0));
          float alpha = pow(max(0.0, along), 1.4) * across * uOpacity;
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const streakMesh = new THREE.InstancedMesh(
      streakGeom,
      streakMat,
      MAX_STREAK
    );
    streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(streakMesh);

    // 6. Soft Gaussian Organic Plasma Flow Ribbons
    const ribbonConfigs = [
      {
        radius: 0.72,
        angleOffset: 0.0,
        speed: 1.55,
        color: new THREE.Color(0xe11d48),
        alpha: 0.32,
        halfWidth: 0.38,
        twist: 2.5,
      },
      {
        radius: 1.38,
        angleOffset: 1.55,
        speed: 1.22,
        color: new THREE.Color(0xe5a96d),
        alpha: 0.18,
        halfWidth: 0.28,
        twist: 2.1,
      },
      {
        radius: 1.88,
        angleOffset: 3.15,
        speed: 1.72,
        color: new THREE.Color(0xfb7185),
        alpha: 0.24,
        halfWidth: 0.32,
        twist: 2.7,
      },
      {
        radius: 1.08,
        angleOffset: 4.7,
        speed: 1.38,
        color: new THREE.Color(0xc8102e),
        alpha: 0.28,
        halfWidth: 0.42,
        twist: 2.3,
      },
      {
        radius: 2.15,
        angleOffset: 5.5,
        speed: 1.48,
        color: new THREE.Color(0x9f1239),
        alpha: 0.22,
        halfWidth: 0.46,
        twist: 1.9,
      },
    ];

    const streamVertexShader = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    const streamFragmentShader = `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uSpeed;
      varying vec2 vUv;

      void main() {
        float endFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float crossDist = (vUv.y - 0.5) * 2.0;
        float gaussian = exp(-crossDist * crossDist * 4.8);
        float waveA = 0.5 + 0.5 * sin(vUv.x * 24.0 - uTime * uSpeed * 2.5);
        float waveB = 0.5 + 0.5 * sin(vUv.x * 10.0 - uTime * uSpeed * 1.4 + 1.4);
        float pulse = pow(waveA, 2.0) * 0.68 + waveB * 0.32;
        float coreAlpha = uOpacity * endFade * gaussian * (0.26 + 0.74 * pulse);
        gl_FragColor = vec4(uColor * (0.9 + pulse * 0.52), coreAlpha);
      }
    `;

    let curveLut: CurveSample[] = [];
    let lutLen = 0;
    let deepLut: CurveSample[] = [];
    let deepLutLen = 0;
    let fgLut: CurveSample[] = [];
    let fgLutLen = 0;
    const streamMeshes: Array<{
      geom: THREE.BufferGeometry;
      mat: THREE.ShaderMaterial;
      mesh: THREE.Mesh;
      baseAlpha: number;
      rc: (typeof ribbonConfigs)[number];
    }> = [];

    for (const rc of ribbonConfigs) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: rc.color },
          uOpacity: { value: rc.alpha },
          uSpeed: { value: rc.speed },
        },
        vertexShader: streamVertexShader,
        fragmentShader: streamFragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const placeholderGeom = new THREE.BufferGeometry();
      const mesh = new THREE.Mesh(placeholderGeom, mat);
      scene.add(mesh);
      streamMeshes.push({
        geom: placeholderGeom,
        mat,
        mesh,
        baseAlpha: rc.alpha,
        rc,
      });
    }

    function rebuildStreamGeometry(aspect: number, camZ: number) {
      const pts = buildViewportControlPoints(aspect, camZ);
      const mainBuilt = buildDiagonalCurveLut(pts.main, 200);
      curveLut = mainBuilt.samples;
      lutLen = curveLut.length - 1;

      const deepBuilt = buildDiagonalCurveLut(pts.deep, 140);
      deepLut = deepBuilt.samples;
      deepLutLen = deepLut.length - 1;

      const fgBuilt = buildDiagonalCurveLut(pts.fg, 100);
      fgLut = fgBuilt.samples;
      fgLutLen = fgLut.length - 1;

      for (const sm of streamMeshes) {
        const nextGeom = buildSoftPlasmaRibbonGeometry(
          curveLut,
          sm.rc.radius,
          sm.rc.angleOffset,
          sm.rc.halfWidth,
          sm.rc.twist,
          120
        );
        sm.mesh.geometry = nextGeom;
        sm.geom.dispose();
        sm.geom = nextGeom;
      }
    }

    rebuildStreamGeometry(initW / Math.max(1, initH), BASE_CAMERA_POS.z);

    // 7. Soft Circular Bokeh Plasma Micro-Particles
    const particlePositions = new Float32Array(PLASMA_PARTICLE_COUNT * 3);
    const particleColors = new Float32Array(PLASMA_PARTICLE_COUNT * 3);
    const particleSizes = new Float32Array(PLASMA_PARTICLE_COUNT);
    const particleMeta = Array.from(
      { length: PLASMA_PARTICLE_COUNT },
      (_, i) => ({
        u: (i / PLASMA_PARTICLE_COUNT + Math.random() * 0.04) % 1,
        radiusFrac: 0.14 + Math.random() * 1.15,
        theta: (i * GOLDEN_ANGLE) % (Math.PI * 2),
        spiral: (Math.random() - 0.5) * 0.44,
        speed: 0.068 + Math.random() * 0.085,
      })
    );

    const pPalette = [
      new THREE.Color(0xfda4af),
      new THREE.Color(0xe5a96d),
      new THREE.Color(0xfb7185),
      new THREE.Color(0x5eead4),
    ];

    for (let i = 0; i < PLASMA_PARTICLE_COUNT; i++) {
      const c = pPalette[i % pPalette.length];
      particleColors[i * 3] = c.r;
      particleColors[i * 3 + 1] = c.g;
      particleColors[i * 3 + 2] = c.b;
      particleSizes[i] = 8 + (i % 6) * 4.0;
    }

    const plasmaGeom = new THREE.BufferGeometry();
    plasmaGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(particlePositions, 3)
    );
    plasmaGeom.setAttribute(
      "color",
      new THREE.BufferAttribute(particleColors, 3)
    );
    plasmaGeom.setAttribute(
      "aSize",
      new THREE.BufferAttribute(particleSizes, 1)
    );

    const plasmaMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute float aSize;
        varying vec3 vColor;
        uniform float uPixelRatio;
        void main() {
          vColor = color;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (10.0 / max(1.0, -mvPosition.z));
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          float dist = length(gl_PointCoord - vec2(0.5));
          if (dist > 0.5) discard;
          float glow = exp(-dist * dist * 16.0);
          gl_FragColor = vec4(vColor, glow * 0.54);
        }
      `,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const plasmaPoints = new THREE.Points(plasmaGeom, plasmaMat);
    scene.add(plasmaPoints);

    // Instance pools
    const initialCfg = configRef.current;
    const rbcData = createInstances(MAX_RBC, initialCfg.rbcCount, {
      minRadiusFrac: 0.08,
      maxRadiusFrac: 0.96,
      minSpeed: 0.048,
      maxSpeed: 0.074,
      minScale: 0.72,
      maxScale: 1.14,
      spinMultiplier: 0.95,
    });
    const deepRbcData = createInstances(MAX_DEEP_RBC, initialCfg.deepRbcCount, {
      minRadiusFrac: 0.1,
      maxRadiusFrac: 1.15,
      minSpeed: 0.03,
      maxSpeed: 0.048,
      minScale: 0.54,
      maxScale: 0.88,
      spinMultiplier: 0.72,
    });
    const fgRbcData = createInstances(MAX_FG_RBC, initialCfg.fgRbcCount, {
      minRadiusFrac: 0.65,
      maxRadiusFrac: 1.25,
      minSpeed: 0.072,
      maxSpeed: 0.105,
      minScale: 1.34,
      maxScale: 1.72,
      spinMultiplier: 0.6,
    });
    const wbcData = createInstances(MAX_WBC, initialCfg.wbcCount, {
      minRadiusFrac: 0.42,
      maxRadiusFrac: 0.88,
      minSpeed: 0.032,
      maxSpeed: 0.046,
      minScale: 0.94,
      maxScale: 1.22,
      spinMultiplier: 0.52,
    });
    const pltData = createInstances(MAX_PLATELET, initialCfg.plateletCount, {
      minRadiusFrac: 0.58,
      maxRadiusFrac: 0.98,
      minSpeed: 0.06,
      maxSpeed: 0.098,
      minScale: 0.74,
      maxScale: 1.18,
      spinMultiplier: 2.2,
    });
    const molData = createInstances(MAX_MOLECULE, initialCfg.moleculeCount, {
      minRadiusFrac: 0.16,
      maxRadiusFrac: 0.98,
      minSpeed: 0.056,
      maxSpeed: 0.09,
      minScale: 0.76,
      maxScale: 1.26,
      spinMultiplier: 0.85,
    });
    const streakData = createInstances(MAX_STREAK, initialCfg.streakCount, {
      minRadiusFrac: 0.06,
      maxRadiusFrac: 1.05,
      minSpeed: 0.11,
      maxSpeed: 0.175,
      minScale: 0.72,
      maxScale: 1.35,
      spinMultiplier: 0.0,
    });

    const dummy = new THREE.Object3D();
    const posScratch = new THREE.Vector3();
    const tangentQuat = new THREE.Quaternion();
    const wobbleEuler = new THREE.Euler();
    const wobbleQuat = new THREE.Quaternion();
    const upForward = new THREE.Vector3(0, 1, 0);
    const wakeClosest = new THREE.Vector3();
    const wakeDelta = new THREE.Vector3();
    const pointerNdc = { x: 0, y: 0, active: false };
    const raycaster = new THREE.Raycaster();
    const pointerVec = new THREE.Vector2();
    const colorScratch = new THREE.Color();
    const colorRichScratch = new THREE.Color();

    const richCrimson = new THREE.Color(0xd11134);
    const deepOxblood = new THREE.Color(0x820a20);
    const deepBackgroundRuby = new THREE.Color(0x5c081a);
    const paleAnemiaBase = new THREE.Color(0xe68c9b);
    const paleAnemiaAlt = new THREE.Color(0xb84c60);
    const sssArterial = new THREE.Color(0xff2345);
    const sssAnemia = new THREE.Color(0xf48da0);
    const emeraldO2 = new THREE.Color(0x5eead4);
    const goldLipid = new THREE.Color(0xf59e0b);
    const rubyIron = new THREE.Color(0xfb7185);
    const streakArterial = new THREE.Color(0xfb7185);
    const streakLipid = new THREE.Color(0xe5a96d);

    let scrollFrac = Math.min(1, Math.max(0, window.scrollY / 520));
    let currentYaw = 0;
    let currentPitch = 0;
    let currentCamY = BASE_CAMERA_POS.y;
    let currentCamZ = BASE_CAMERA_POS.z;
    let surgeFactor = 1.0;
    let smoothWarmth = initialCfg.rbcWarmth;
    let smoothSpeedMult = initialCfg.speedMultiplier;
    let smoothLipidShare = initialCfg.lipidShare;
    let smoothStreamOpacity = initialCfg.streamOpacity;
    let elapsedSimTime = 0;
    let lastWarmthBucket = "";
    let lastLipidBucket = "";
    let lastTime = performance.now();
    let rafId = 0;

    function evalTravelingPulse(uPos: number, simTime: number): number {
      const wavePhase =
        (((simTime * 0.96 - uPos * 0.85) % 1) + 1) % 1;
      const systole = Math.exp(-Math.pow((wavePhase - 0.18) / 0.11, 2));
      const dicrotic =
        0.42 * Math.exp(-Math.pow((wavePhase - 0.44) / 0.13, 2));
      return 1.0 + 0.46 * (systole + dicrotic);
    }

    function applyPaletteColors(warmthVal: number, lipidVal: number) {
      const warmthBucket = warmthVal.toFixed(2);
      if (warmthBucket !== lastWarmthBucket) {
        lastWarmthBucket = warmthBucket;
        const arterialMix = THREE.MathUtils.clamp(
          (warmthVal - 0.34) / 0.66,
          0,
          1
        );

        rbcSssUniforms.uSssTint.value
          .copy(sssAnemia)
          .lerp(sssArterial, arterialMix);

        for (let i = 0; i < MAX_RBC; i++) {
          const item = rbcData[i];
          const cPale = colorScratch
            .copy(paleAnemiaBase)
            .lerp(paleAnemiaAlt, item.seedColorFactor * 0.65);
          const cRich = colorRichScratch
            .copy(richCrimson)
            .lerp(deepOxblood, item.seedColorFactor * 0.52);
          cPale.lerp(cRich, arterialMix);
          rbcMesh.setColorAt(i, cPale);
        }
        if (rbcMesh.instanceColor) rbcMesh.instanceColor.needsUpdate = true;

        for (let i = 0; i < MAX_FG_RBC; i++) {
          const item = fgRbcData[i];
          const cPale = colorScratch
            .copy(paleAnemiaBase)
            .lerp(paleAnemiaAlt, item.seedColorFactor * 0.5);
          const cRich = colorRichScratch
            .copy(richCrimson)
            .lerp(deepOxblood, item.seedColorFactor * 0.45);
          cPale.lerp(cRich, arterialMix);
          fgRbcMesh.setColorAt(i, cPale);
        }
        if (fgRbcMesh.instanceColor) fgRbcMesh.instanceColor.needsUpdate = true;

        for (let i = 0; i < MAX_DEEP_RBC; i++) {
          const item = deepRbcData[i];
          const cPaleDeep = colorScratch
            .copy(paleAnemiaAlt)
            .lerp(deepBackgroundRuby, 0.35 + item.seedColorFactor * 0.35);
          const cRichDeep = colorRichScratch
            .copy(deepBackgroundRuby)
            .lerp(deepOxblood, item.seedColorFactor * 0.45);
          cPaleDeep.lerp(cRichDeep, arterialMix);
          deepRbcMesh.setColorAt(i, cPaleDeep);
        }
        if (deepRbcMesh.instanceColor) {
          deepRbcMesh.instanceColor.needsUpdate = true;
        }
      }

      const lipidBucket = lipidVal.toFixed(2);
      if (lipidBucket !== lastLipidBucket) {
        lastLipidBucket = lipidBucket;
        for (let i = 0; i < MAX_MOLECULE; i++) {
          const item = molData[i];
          if (item.seedColorFactor < lipidVal) {
            colorScratch.copy(goldLipid);
          } else if (i % 3 === 0 && warmthVal > 0.6) {
            colorScratch.copy(rubyIron);
          } else {
            colorScratch.copy(emeraldO2);
          }
          molMesh.setColorAt(i, colorScratch);
        }
        if (molMesh.instanceColor) molMesh.instanceColor.needsUpdate = true;

        streakMat.uniforms.uColor.value
          .copy(streakArterial)
          .lerp(streakLipid, THREE.MathUtils.clamp((lipidVal - 0.24) / 0.6, 0, 0.65));
      }
    }

    function updateStreamPositions(dt: number, animate: boolean) {
      const cfg = configRef.current;

      const containerW = container?.clientWidth || 1280;
      const containerH = container?.clientHeight || 820;
      const aspect = containerW / Math.max(1, containerH);
      const responsiveBaseZ =
        aspect < 0.85
          ? BASE_CAMERA_POS.z + (0.85 - aspect) * 1.9
          : BASE_CAMERA_POS.z;

      let globalCardiacPulse = 1.0;

      if (animate) {
        elapsedSimTime += dt;
        const blendAlpha = Math.min(1, dt * 3.8);
        smoothWarmth += (cfg.rbcWarmth - smoothWarmth) * blendAlpha;
        smoothSpeedMult += (cfg.speedMultiplier - smoothSpeedMult) * blendAlpha;
        smoothLipidShare += (cfg.lipidShare - smoothLipidShare) * blendAlpha;
        smoothStreamOpacity +=
          (cfg.streamOpacity - smoothStreamOpacity) * blendAlpha;

        globalCardiacPulse = evalTravelingPulse(0.5, elapsedSimTime);

        const targetSurge = analyzingRef.current ? 2.25 : 1.0;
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

        const frameLerp =
          1 - Math.pow(1 - PARALLAX_FRAME_LERP, Math.max(dt, 1 / 120) * 60);
        currentYaw += (targetYaw - currentYaw) * frameLerp;
        currentPitch += (targetPitch - currentPitch) * frameLerp;

        const targetCamY = BASE_CAMERA_POS.y - scrollFrac * 0.25;
        const targetCamZ = responsiveBaseZ + scrollFrac * 0.42;
        currentCamY += (targetCamY - currentCamY) * frameLerp;
        currentCamZ += (targetCamZ - currentCamZ) * frameLerp;
      } else {
        smoothWarmth = cfg.rbcWarmth;
        smoothSpeedMult = cfg.speedMultiplier;
        smoothLipidShare = cfg.lipidShare;
        smoothStreamOpacity = cfg.streamOpacity;
        currentCamZ = responsiveBaseZ;
        if (isReducedMotionActive()) {
          currentYaw = 0;
          currentPitch = 0;
          currentCamY = BASE_CAMERA_POS.y;
        }
      }

      applyPaletteColors(smoothWarmth, smoothLipidShare);

      rbcSssUniforms.uPulseGlow.value =
        (0.4 + 0.26 * (globalCardiacPulse - 1.0)) *
        (analyzingRef.current ? 1.22 : 1.0);

      backdropUniforms.uTime.value = elapsedSimTime;
      backdropUniforms.uAspect.value = aspect;
      backdropUniforms.uPulse.value = globalCardiacPulse;
      backdropUniforms.uWarmth.value = smoothWarmth;
      backdropUniforms.uLipidShare.value = smoothLipidShare;
      backdropUniforms.uSurge.value = surgeFactor;

      streakMat.uniforms.uOpacity.value =
        (0.18 + (globalCardiacPulse - 1.0) * 0.12) *
        (analyzingRef.current ? 1.5 : 1.0);

      for (const sm of streamMeshes) {
        sm.mat.uniforms.uTime.value = elapsedSimTime * surgeFactor;
        sm.mat.uniforms.uOpacity.value =
          sm.baseAlpha *
          (smoothStreamOpacity / 0.28) *
          (analyzingRef.current ? 1.45 : 1.0);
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

      const presenceRate = Math.min(1, dt * 4.5);

      function stepPool(
        items: CellInstance[],
        targetActiveCount: number,
        mesh: THREE.InstancedMesh,
        secondaryMesh: THREE.InstancedMesh | null,
        lut: CurveSample[],
        maxIdx: number,
        lumenMaxRadius: number,
        shearOuterFast: boolean,
        enableWake: boolean,
        alignWithTangent: "jeffery" | "strict" | "free"
      ) {
        let visibleCount = 0;

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const targetPresence = i < targetActiveCount ? 1 : 0;

          if (animate) {
            item.livePresence +=
              (targetPresence - item.livePresence) * presenceRate;
            if (Math.abs(targetPresence - item.livePresence) < 0.01) {
              item.livePresence = targetPresence;
            }
          } else {
            item.livePresence = targetPresence;
          }

          if (item.livePresence <= 0.015) continue;

          if (animate) {
            const localPulse = evalTravelingPulse(item.u, elapsedSimTime);
            const laminar = shearOuterFast
              ? 0.82 + 0.42 * item.radiusFrac
              : 0.4 + 0.6 * (1 - item.radiusFrac * item.radiusFrac);
            item.u +=
              item.baseSpeed *
              laminar *
              smoothSpeedMult *
              surgeFactor *
              localPulse *
              dt;
            if (item.u > 1) item.u -= 1;
            item.theta += item.spiralSpeed * dt * smoothSpeedMult;
            item.rotX += item.spinX * dt * surgeFactor * localPulse;
            item.rotY += item.spinY * dt * surgeFactor;
            item.rotZ += item.spinZ * dt * surgeFactor;
          }

          const idxFloat = Math.max(0, Math.min(1, item.u)) * maxIdx;
          const idx0 = Math.floor(idxFloat);
          const idx1 = Math.min(maxIdx, idx0 + 1);
          const frac = idxFloat - idx0;

          const s0 = lut[idx0];
          const s1 = lut[idx1];

          posScratch.copy(s0.pos).lerp(s1.pos, frac);
          const rWorld = item.radiusFrac * lumenMaxRadius;
          const cosT = Math.cos(item.theta);
          const sinT = Math.sin(item.theta);

          posScratch.addScaledVector(s0.normal, cosT * rWorld);
          posScratch.addScaledVector(s0.binormal, sinT * rWorld * 0.78);

          if (enableWake) {
            if (animate && pointerNdc.active) {
              wakeDelta.copy(posScratch).sub(raycaster.ray.origin);
              const rayDist = wakeDelta.dot(raycaster.ray.direction);
              if (rayDist > 0) {
                wakeClosest
                  .copy(raycaster.ray.origin)
                  .addScaledVector(raycaster.ray.direction, rayDist);
                wakeDelta.copy(posScratch).sub(wakeClosest);
                const dSq = wakeDelta.lengthSq();
                if (dSq > 0.001 && dSq < 6.25) {
                  const dist = Math.sqrt(dSq);
                  const strength = (1 - dist / 2.5) * 1.05;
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
          }

          dummy.position.copy(posScratch);

          if (alignWithTangent === "strict") {
            tangentQuat.setFromUnitVectors(upForward, s0.tangent);
            dummy.quaternion.copy(tangentQuat);
          } else if (alignWithTangent === "jeffery") {
            tangentQuat.setFromUnitVectors(upForward, s0.tangent);
            wobbleEuler.set(
              0.38 * Math.sin(item.rotX),
              item.rotY,
              0.36 * Math.cos(item.rotZ)
            );
            wobbleQuat.setFromEuler(wobbleEuler);
            dummy.quaternion.copy(tangentQuat).multiply(wobbleQuat);
          } else {
            dummy.rotation.set(item.rotX, item.rotY, item.rotZ);
          }

          const finalScale = item.scale * item.livePresence;
          dummy.scale.setScalar(finalScale);
          dummy.updateMatrix();
          mesh.setMatrixAt(visibleCount, dummy.matrix);

          if (secondaryMesh) {
            dummy.rotation.set(
              item.rotX * 0.55,
              item.rotY * 0.55,
              item.rotZ * 0.55
            );
            dummy.scale.setScalar(finalScale * 0.96);
            dummy.updateMatrix();
            secondaryMesh.setMatrixAt(visibleCount, dummy.matrix);
          }

          visibleCount += 1;
        }

        mesh.count = visibleCount;
        mesh.instanceMatrix.needsUpdate = true;
        if (secondaryMesh) {
          secondaryMesh.count = visibleCount;
          secondaryMesh.instanceMatrix.needsUpdate = true;
        }
      }

      const lumenScale = aspect < 0.85 ? 0.72 : 1.0;

      stepPool(
        rbcData,
        cfg.rbcCount,
        rbcMesh,
        null,
        curveLut,
        lutLen,
        2.45 * lumenScale,
        false,
        true,
        "jeffery"
      );
      stepPool(
        fgRbcData,
        cfg.fgRbcCount,
        fgRbcMesh,
        null,
        fgLut,
        fgLutLen,
        2.65 * lumenScale,
        false,
        false,
        "jeffery"
      );
      stepPool(
        deepRbcData,
        cfg.deepRbcCount,
        deepRbcMesh,
        null,
        deepLut,
        deepLutLen,
        3.15 * lumenScale,
        false,
        false,
        "jeffery"
      );
      stepPool(
        wbcData,
        cfg.wbcCount,
        wbcShellMesh,
        wbcNucleusMesh,
        curveLut,
        lutLen,
        2.48 * lumenScale,
        false,
        true,
        "free"
      );
      stepPool(
        pltData,
        cfg.plateletCount,
        pltMesh,
        null,
        curveLut,
        lutLen,
        2.54 * lumenScale,
        true,
        true,
        "free"
      );
      stepPool(
        molData,
        cfg.moleculeCount,
        molMesh,
        null,
        curveLut,
        lutLen,
        2.6 * lumenScale,
        false,
        true,
        "free"
      );
      stepPool(
        streakData,
        cfg.streakCount,
        streakMesh,
        null,
        curveLut,
        lutLen,
        2.5 * lumenScale,
        false,
        false,
        "strict"
      );

      // Update plasma micro-particle bokeh positions
      const pAttr = plasmaGeom.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < PLASMA_PARTICLE_COUNT; i++) {
        const pm = particleMeta[i];
        if (animate) {
          const localPulse = evalTravelingPulse(pm.u, elapsedSimTime);
          pm.u += pm.speed * smoothSpeedMult * surgeFactor * localPulse * dt;
          if (pm.u > 1) pm.u -= 1;
          pm.theta += pm.spiral * dt * smoothSpeedMult;
        }
        const idxFloat = Math.max(0, Math.min(1, pm.u)) * lutLen;
        const idx0 = Math.floor(idxFloat);
        const idx1 = Math.min(lutLen, idx0 + 1);
        const frac = idxFloat - idx0;
        const s0 = curveLut[idx0];
        const s1 = curveLut[idx1];

        posScratch.copy(s0.pos).lerp(s1.pos, frac);
        const rWorld = pm.radiusFrac * 2.75 * lumenScale;
        posScratch.addScaledVector(s0.normal, Math.cos(pm.theta) * rWorld);
        posScratch.addScaledVector(
          s0.binormal,
          Math.sin(pm.theta) * rWorld * 0.8
        );
        pAttr.setXYZ(i, posScratch.x, posScratch.y, posScratch.z);
      }
      pAttr.needsUpdate = true;

      renderer.render(scene, camera);
    }

    let lastLayoutKey = `${initW}x${initH}`;

    function syncSize() {
      if (!container) return;
      const w = container.clientWidth || 1280;
      const h = container.clientHeight || 820;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      plasmaMat.uniforms.uPixelRatio.value = dpr;

      const aspect = w / Math.max(1, h);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();

      const nextKey = `${w}x${h}`;
      if (nextKey !== lastLayoutKey) {
        lastLayoutKey = nextKey;
        const responsiveBaseZ =
          aspect < 0.85
            ? BASE_CAMERA_POS.z + (0.85 - aspect) * 1.9
            : BASE_CAMERA_POS.z;
        rebuildStreamGeometry(aspect, responsiveBaseZ);
      }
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

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            syncSize();
            if (isMotionDisabled()) {
              updateStreamPositions(0, false);
            }
          })
        : null;
    resizeObserver?.observe(container);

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
      resizeObserver?.disconnect();
      canvas.removeEventListener("webglcontextlost", onWebglContextLost);
      canvas.removeEventListener("webglcontextrestored", onWebglContextRestored);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("blur", onPointerInactive);
      document.removeEventListener("mouseleave", onPointerInactive);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      backdropGeom.dispose();
      backdropMat.dispose();
      rbcGeom.dispose();
      deepRbcGeom.dispose();
      rbcMat.dispose();
      fgRbcMat.dispose();
      deepRbcMat.dispose();
      wbcShellGeom.dispose();
      wbcShellMat.dispose();
      wbcNucleusGeom.dispose();
      wbcNucleusMat.dispose();
      pltGeom.dispose();
      pltMat.dispose();
      molGeom.dispose();
      molMat.dispose();
      streakGeom.dispose();
      streakMat.dispose();
      plasmaGeom.dispose();
      plasmaMat.dispose();
      for (const sm of streamMeshes) {
        sm.geom.dispose();
        sm.mat.dispose();
      }
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      data-testid="blood-stream-3d"
      data-biological-state={biologicalState}
      aria-hidden="true"
      className="no-print pointer-events-none absolute inset-0 overflow-hidden bg-[#080305]"
    >
      <canvas
        key={webglReady ? "gl" : "2d"}
        ref={canvasRef}
        data-testid="blood-stream-canvas"
        data-biological-state={biologicalState}
        className="h-full w-full"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#080305]/86 via-[#080305]/28 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#080305] to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: 0.024,
          backgroundImage: NOISE_GRAIN_DATA_URI,
        }}
      />
    </div>
  );
}
