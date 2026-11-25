"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { BiomarkerStatus, Reading } from "@/lib/types";

export interface HemodynamicProfile {
  rbcCount: number;
  rbcWarmth: number; // 0.35 = hypochromic/low, 0.78 = healthy, 0.96 = rich/high
  wbcCount: number;
  plateletCount: number;
  lipidCount: number;
  plasmaBubbleCount: number;
  rbcTier: "Low" | "Balanced" | "Elevated";
  wbcTier: "Low" | "Balanced" | "Elevated";
  plateletTier: "Low" | "Balanced" | "Elevated";
  lipidTier: "Clear" | "Balanced" | "Elevated";
  summaryLines: string[];
}

function statusScore(status?: BiomarkerStatus): number {
  switch (status) {
    case "LOW":
      return -1;
    case "BORDERLINE":
    case "HIGH":
      return 1;
    case "CRITICAL":
      return 1.35;
    default:
      return 0;
  }
}

export function computeHemodynamicProfile(
  readings?: Reading[] | null
): HemodynamicProfile {
  if (!readings || readings.length === 0) {
    return {
      rbcCount: 38,
      rbcWarmth: 0.78,
      wbcCount: 5,
      plateletCount: 14,
      lipidCount: 4,
      plasmaBubbleCount: 18,
      rbcTier: "Balanced",
      wbcTier: "Balanced",
      plateletTier: "Balanced",
      lipidTier: "Balanced",
      summaryLines: [
        "Baseline healthy physiological flow active",
        "Upload or select a report to map live biomarker cell ratios",
      ],
    };
  }

  const byKey = new Map<string, Reading>();
  for (const r of readings) {
    if (!byKey.has(r.canonical_name)) {
      byKey.set(r.canonical_name, r);
    }
  }

  const hb = byKey.get("hemoglobin");
  const rbc = byKey.get("rbc");
  const wbc = byKey.get("wbc");
  const lymph = byKey.get("lymphocytes");
  const plt = byKey.get("platelets");
  const tg = byKey.get("triglycerides");
  const ldl = byKey.get("ldl");

  // RBC density & oxygenation tint driven by hemoglobin + rbc
  const rbcSignal = hb
    ? statusScore(hb.status)
    : rbc
    ? statusScore(rbc.status)
    : 0;
  let rbcCount = 38;
  let rbcWarmth = 0.78;
  let rbcTier: HemodynamicProfile["rbcTier"] = "Balanced";
  if (rbcSignal < 0) {
    rbcCount = 20;
    rbcWarmth = 0.36;
    rbcTier = "Low";
  } else if (rbcSignal > 0) {
    rbcCount = 56;
    rbcWarmth = 0.96;
    rbcTier = "Elevated";
  }

  // Leukocytes driven by WBC / lymphocytes
  const wbcSignal = Math.max(
    wbc ? statusScore(wbc.status) : 0,
    lymph ? statusScore(lymph.status) : 0
  );
  const wbcMinSignal = Math.min(
    wbc ? statusScore(wbc.status) : 0,
    lymph ? statusScore(lymph.status) : 0
  );
  let wbcCount = 5;
  let wbcTier: HemodynamicProfile["wbcTier"] = "Balanced";
  if (wbcSignal > 0) {
    wbcCount = wbcSignal > 1.1 ? 15 : 11;
    wbcTier = "Elevated";
  } else if (wbcMinSignal < 0) {
    wbcCount = 2;
    wbcTier = "Low";
  }

  // Platelets
  const pltSignal = plt ? statusScore(plt.status) : 0;
  let plateletCount = 14;
  let plateletTier: HemodynamicProfile["plateletTier"] = "Balanced";
  if (pltSignal > 0) {
    plateletCount = 28;
    plateletTier = "Elevated";
  } else if (pltSignal < 0) {
    plateletCount = 4;
    plateletTier = "Low";
  }

  // Golden lipid droplets driven by triglycerides / LDL
  const lipidSignal = Math.max(
    tg ? statusScore(tg.status) : 0,
    ldl ? statusScore(ldl.status) : 0
  );
  let lipidCount = 4;
  let lipidTier: HemodynamicProfile["lipidTier"] = "Balanced";
  if (lipidSignal > 0) {
    lipidCount = 20;
    lipidTier = "Elevated";
  } else if (
    (tg?.status === "LOW" || ldl?.status === "LOW") &&
    lipidSignal <= 0
  ) {
    lipidCount = 2;
    lipidTier = "Clear";
  }

  const summaryLines = [
    `RBC oxygen density (${rbcTier}) — ${hb ? `Hb ${hb.status}` : rbc ? `RBC ${rbc.status}` : "baseline"}`,
    `Leukocytes (${wbcTier}) — ${wbc ? `WBC ${wbc.status}` : lymph ? `Lymphocytes ${lymph.status}` : "baseline"}`,
    `Platelets (${plateletTier}) · Lipid droplets (${lipidTier})`,
  ];

  return {
    rbcCount,
    rbcWarmth,
    wbcCount,
    plateletCount,
    lipidCount,
    plasmaBubbleCount: 18,
    rbcTier,
    wbcTier,
    plateletTier,
    lipidTier,
    summaryLines,
  };
}

type CellKind = "rbc" | "wbc" | "platelet" | "lipid" | "bubble";

interface Particle {
  kind: CellKind;
  x: number;
  r: number; // radial position in [-0.90, 0.90] relative to curved lumen half-width
  baseSpeed: number;
  size: number;
  angle: number;
  spin: number;
  tumblePhase: number;
  tumbleSpeed: number;
  alpha: number;
  offsetX: number;
  offsetY: number;
  vxOffset: number;
  vyOffset: number;
}

interface SpriteAtlas {
  rbc: HTMLCanvasElement;
  wbc: HTMLCanvasElement;
  platelet: HTMLCanvasElement;
  lipid: HTMLCanvasElement;
  bubble: HTMLCanvasElement;
}

function createOffscreenCanvas(
  logicalSize: number,
  dpr: number
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.ceil(logicalSize * dpr);
  c.height = Math.ceil(logicalSize * dpr);
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("2D context unavailable for offscreen blood sprite.");
  }
  ctx.scale(dpr, dpr);
  return [c, ctx];
}

function buildSpriteAtlas(rbcWarmth: number, dpr: number): SpriteAtlas {
  // 1. Red Blood Cell (Biconcave disc with oxygenated crimson rim & central dimple)
  const rbcSize = 64;
  const [rbcCanvas, rbcCtx] = createOffscreenCanvas(rbcSize, dpr);
  const cx = rbcSize / 2;
  const cy = rbcSize / 2;
  const rad = 22;

  // Warmth interpolates from pale hypochromic rose-salmon (0.35) to rich crimson (0.96)
  const rimR = Math.round(175 + rbcWarmth * 55);
  const rimG = Math.round(62 - rbcWarmth * 34);
  const rimB = Math.round(76 - rbcWarmth * 36);
  const midR = Math.round(132 + rbcWarmth * 42);
  const midG = Math.round(36 - rbcWarmth * 22);
  const midB = Math.round(46 - rbcWarmth * 24);
  const dimpleR = Math.round(74 + rbcWarmth * 18);
  const dimpleG = Math.round(18 - rbcWarmth * 10);
  const dimpleB = Math.round(24 - rbcWarmth * 10);

  // Outer glow
  const rbcHalo = rbcCtx.createRadialGradient(cx, cy, rad * 0.6, cx, cy, rad + 8);
  rbcHalo.addColorStop(0, `rgba(${rimR}, ${rimG}, ${rimB}, 0.25)`);
  rbcHalo.addColorStop(1, `rgba(${rimR}, ${rimG}, ${rimB}, 0)`);
  rbcCtx.fillStyle = rbcHalo;
  rbcCtx.beginPath();
  rbcCtx.arc(cx, cy, rad + 8, 0, Math.PI * 2);
  rbcCtx.fill();

  // Biconcave torus body
  const bodyGrad = rbcCtx.createRadialGradient(
    cx - 2,
    cy - 2,
    rad * 0.16,
    cx,
    cy,
    rad
  );
  bodyGrad.addColorStop(0, `rgb(${dimpleR}, ${dimpleG}, ${dimpleB})`);
  bodyGrad.addColorStop(0.45, `rgb(${midR}, ${midG}, ${midB})`);
  bodyGrad.addColorStop(0.8, `rgb(${rimR}, ${rimG}, ${rimB})`);
  bodyGrad.addColorStop(1, `rgba(${dimpleR}, ${dimpleG}, ${dimpleB}, 0.9)`);

  rbcCtx.fillStyle = bodyGrad;
  rbcCtx.beginPath();
  rbcCtx.arc(cx, cy, rad, 0, Math.PI * 2);
  rbcCtx.fill();

  // Subtle top-left rim specular highlight
  rbcCtx.strokeStyle = `rgba(255, 195, 200, ${0.18 + rbcWarmth * 0.16})`;
  rbcCtx.lineWidth = 1.6;
  rbcCtx.beginPath();
  rbcCtx.arc(cx, cy, rad * 0.72, Math.PI * 0.95, Math.PI * 1.65);
  rbcCtx.stroke();

  // 2. White Blood Cell (Leukocyte: pearl-indigo translucent sphere + lobed nucleus)
  const wbcSize = 76;
  const [wbcCanvas, wbcCtx] = createOffscreenCanvas(wbcSize, dpr);
  const wx = wbcSize / 2;
  const wy = wbcSize / 2;
  const wr = 24;

  const wbcGlow = wbcCtx.createRadialGradient(wx, wy, wr * 0.4, wx, wy, wr + 12);
  wbcGlow.addColorStop(0, "rgba(199, 210, 254, 0.28)");
  wbcGlow.addColorStop(0.65, "rgba(129, 140, 248, 0.18)");
  wbcGlow.addColorStop(1, "rgba(129, 140, 248, 0)");
  wbcCtx.fillStyle = wbcGlow;
  wbcCtx.beginPath();
  wbcCtx.arc(wx, wy, wr + 12, 0, Math.PI * 2);
  wbcCtx.fill();

  const wbcShell = wbcCtx.createRadialGradient(wx - 5, wy - 5, 3, wx, wy, wr);
  wbcShell.addColorStop(0, "rgba(248, 250, 252, 0.55)");
  wbcShell.addColorStop(0.65, "rgba(199, 210, 254, 0.34)");
  wbcShell.addColorStop(1, "rgba(99, 102, 241, 0.48)");
  wbcCtx.fillStyle = wbcShell;
  wbcCtx.beginPath();
  wbcCtx.arc(wx, wy, wr, 0, Math.PI * 2);
  wbcCtx.fill();

  wbcCtx.strokeStyle = "rgba(224, 231, 255, 0.45)";
  wbcCtx.lineWidth = 1.25;
  wbcCtx.stroke();

  // Subtle multi-lobed nucleus inside leukocyte
  wbcCtx.fillStyle = "rgba(99, 102, 241, 0.52)";
  const lobes: Array<[number, number, number]> = [
    [-5, -4, 6.5],
    [5, -2, 6],
    [0, 5, 6.2],
  ];
  for (const [lx, ly, lr] of lobes) {
    wbcCtx.beginPath();
    wbcCtx.arc(wx + lx, wy + ly, lr, 0, Math.PI * 2);
    wbcCtx.fill();
  }

  // 3. Platelet (Small irregular amber-gold fragment)
  const pltSize = 32;
  const [pltCanvas, pltCtx] = createOffscreenCanvas(pltSize, dpr);
  const px = pltSize / 2;
  const py = pltSize / 2;
  const pltGrad = pltCtx.createRadialGradient(px - 1, py - 1, 1, px, py, 9);
  pltGrad.addColorStop(0, "rgba(254, 240, 138, 0.92)");
  pltGrad.addColorStop(0.6, "rgba(245, 158, 11, 0.78)");
  pltGrad.addColorStop(1, "rgba(180, 83, 9, 0.25)");
  pltCtx.fillStyle = pltGrad;
  pltCtx.beginPath();
  pltCtx.moveTo(px - 6, py - 2);
  pltCtx.lineTo(px - 1, py - 7);
  pltCtx.lineTo(px + 6, py - 3);
  plt.quadraticSafe(pltCtx, px + 4, py + 6, px - 2, py + 5);
  pltCtx.closePath();
  pltCtx.fill();

  // 4. Golden Lipid Droplet (Triglycerides / LDL)
  const lipSize = 28;
  const [lipCanvas, lipCtx] = createOffscreenCanvas(lipSize, dpr);
  const lx = lipSize / 2;
  const ly = lipSize / 2;
  const lipGrad = lipCtx.createRadialGradient(lx - 2, ly - 2, 1, lx, ly, 8);
  lipGrad.addColorStop(0, "rgba(254, 249, 195, 0.85)");
  lipGrad.addColorStop(0.55, "rgba(250, 204, 21, 0.45)");
  lipGrad.addColorStop(1, "rgba(217, 119, 6, 0)");
  lipCtx.fillStyle = lipGrad;
  lipCtx.beginPath();
  lipCtx.arc(lx, ly, 8, 0, Math.PI * 2);
  lipCtx.fill();

  // 5. Plasma Micro-Bubble
  const bubSize = 24;
  const [bubCanvas, bubCtx] = createOffscreenCanvas(bubSize, dpr);
  const bx = bubSize / 2;
  const by = bubSize / 2;
  const bubGrad = bubCtx.createRadialGradient(bx - 1.5, by - 1.5, 0.5, bx, by, 6);
  bubGrad.addColorStop(0, "rgba(255, 228, 230, 0.35)");
  bubGrad.addColorStop(0.7, "rgba(255, 228, 230, 0.09)");
  bubGrad.addColorStop(1, "rgba(255, 228, 230, 0)");
  bubCtx.fillStyle = bubGrad;
  bubCtx.beginPath();
  bubCtx.arc(bx, by, 6, 0, Math.PI * 2);
  bubCtx.fill();

  return {
    rbc: rbcCanvas,
    wbc: wbcCanvas,
    platelet: pltCanvas,
    lipid: lipCanvas,
    bubble: bubCanvas,
  };
}

// Helper preserving smooth jagged platelet tip curve
const plt = {
  quadraticSafe(
    ctx: CanvasRenderingContext2D,
    cpx: number,
    cpy: number,
    x: number,
    y: number
  ) {
    ctx.quadraticCurveTo(cpx, cpy, x, y);
  },
};

function vesselCenterAndSlope(
  x: number,
  width: number,
  height: number
): { cy: number; halfWidth: number; angle: number } {
  const safeW = Math.max(width, 320);
  const nx = x / safeW;
  const a1 = 2.1 * Math.PI;
  const a2 = 3.8 * Math.PI;
  const amp1 = height * 0.13;
  const amp2 = height * 0.038;

  const cy =
    height * 0.52 +
    amp1 * Math.sin(nx * a1 + 0.35) +
    amp2 * Math.cos(nx * a2 - 0.5);

  const dydx =
    (amp1 * (a1 / safeW) * Math.cos(nx * a1 + 0.35) -
      amp2 * (a2 / safeW) * Math.sin(nx * a2 - 0.5));

  const halfWidth = Math.max(
    110,
    Math.min(width, height) * 0.34 + height * 0.03 * Math.sin(nx * 3.1 * Math.PI)
  );

  return {
    cy,
    halfWidth,
    angle: Math.atan(dydx),
  };
}

function makeParticle(kind: CellKind, width: number, randomizeX: boolean): Particle {
  const span = width + 140;
  const x = randomizeX ? -70 + Math.random() * span : -70 - Math.random() * 40;
  // Bias core vs wall naturally using triangular/smooth distribution
  const radialRaw = (Math.random() + Math.random() - 1) * 0.88;
  const r =
    kind === "wbc"
      ? (Math.random() > 0.5 ? 1 : -1) * (0.42 + Math.random() * 0.44) // Marginating/near-wall leukocytes
      : radialRaw;

  let baseSpeed = 48;
  let size = 1.0;
  let alpha = 0.72;

  if (kind === "rbc") {
    baseSpeed = 52 + Math.random() * 14;
    size = 0.72 + Math.random() * 0.42;
    alpha = 0.48 + Math.random() * 0.32;
  } else if (kind === "wbc") {
    baseSpeed = 36 + Math.random() * 10;
    size = 0.78 + Math.random() * 0.28;
    alpha = 0.42 + Math.random() * 0.22;
  } else if (kind === "platelet") {
    baseSpeed = 62 + Math.random() * 18;
    size = 0.65 + Math.random() * 0.4;
    alpha = 0.45 + Math.random() * 0.3;
  } else if (kind === "lipid") {
    baseSpeed = 56 + Math.random() * 15;
    size = 0.68 + Math.random() * 0.55;
    alpha = 0.36 + Math.random() * 0.26;
  } else {
    baseSpeed = 68 + Math.random() * 24;
    size = 0.55 + Math.random() * 0.55;
    alpha = 0.25 + Math.random() * 0.25;
  }

  return {
    kind,
    x,
    r,
    baseSpeed,
    size,
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.85,
    tumblePhase: Math.random() * Math.PI * 2,
    tumbleSpeed: 0.7 + Math.random() * 1.1,
    alpha,
    offsetX: 0,
    offsetY: 0,
    vxOffset: 0,
    vyOffset: 0,
  };
}

function reconcilePool(
  pool: Particle[],
  profile: HemodynamicProfile,
  width: number
): Particle[] {
  const targets: Record<CellKind, number> = {
    rbc: profile.rbcCount,
    wbc: profile.wbcCount,
    platelet: profile.plateletCount,
    lipid: profile.lipidCount,
    bubble: profile.plasmaBubbleCount,
  };

  const buckets: Record<CellKind, Particle[]> = {
    rbc: [],
    wbc: [],
    platelet: [],
    lipid: [],
    bubble: [],
  };

  for (const p of pool) {
    buckets[p.kind].push(p);
  }

  const next: Particle[] = [];
  (Object.keys(targets) as CellKind[]).forEach((kind) => {
    const arr = buckets[kind];
    const target = targets[kind];
    if (arr.length > target) {
      next.push(...arr.slice(0, target));
    } else {
      next.push(...arr);
      for (let i = arr.length; i < target; i++) {
        next.push(makeParticle(kind, width, pool.length === 0));
      }
    }
  });
  return next;
}

export interface BloodStreamCanvasProps {
  readings?: Reading[] | null;
  isAnalyzing?: boolean;
  paused?: boolean;
}

export function BloodStreamCanvas({
  readings,
  isAnalyzing = false,
  paused = false,
}: BloodStreamCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  const profile = useMemo(
    () => computeHemodynamicProfile(readings),
    [readings]
  );

  const profileRef = useRef(profile);
  const analyzingRef = useRef(isAnalyzing);
  const pausedRef = useRef(paused);
  const reducedMotionRef = useRef(reducedMotion);
  const particlesRef = useRef<Particle[]>([]);
  const atlasRef = useRef<SpriteAtlas | null>(null);
  const atlasKeyRef = useRef<string>("");
  const drawStaticRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    profileRef.current = profile;
    if (typeof window !== "undefined") {
      particlesRef.current = reconcilePool(
        particlesRef.current,
        profile,
        window.innerWidth || 1280
      );
      if (pausedRef.current || reducedMotionRef.current) {
        drawStaticRef.current?.();
      }
    }
  }, [profile]);

  useEffect(() => {
    analyzingRef.current = isAnalyzing;
  }, [isAnalyzing]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setReducedMotion(mq.matches);
      reducedMotionRef.current = mq.matches;
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 900;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const mouse = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };
    let surgeScale = 1.0;
    let elapsed = 0;
    let lastTime = performance.now();
    let rafId = 0;

    function syncSize() {
      if (!canvas || !ctx) return;
      width = window.innerWidth || 1280;
      height = window.innerHeight || 900;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function ensureAtlas(): SpriteAtlas {
      const warmthBucket = profileRef.current.rbcWarmth.toFixed(2);
      const key = `${warmthBucket}-${dpr}`;
      if (!atlasRef.current || atlasKeyRef.current !== key) {
        atlasRef.current = buildSpriteAtlas(profileRef.current.rbcWarmth, dpr);
        atlasKeyRef.current = key;
      }
      return atlasRef.current;
    }

    function drawFrame(dt: number, animate: boolean) {
      if (!ctx) return;
      const atlas = ensureAtlas();

      if (animate) {
        elapsed += dt;
        const targetSurge = analyzingRef.current ? 2.35 : 1.0;
        surgeScale += (targetSurge - surgeScale) * Math.min(1, dt * 3.5);
      }

      // Base dark obsidian-crimson canvas
      ctx.fillStyle = "#090608";
      ctx.fillRect(0, 0, width, height);

      // Subtle curved endothelial lumen channel & soft membrane glow
      const steps = 28;
      const stepW = (width + 120) / steps;
      const topWall: Array<[number, number]> = [];
      const botWall: Array<[number, number]> = [];

      for (let i = 0; i <= steps; i++) {
        const sx = -60 + i * stepW;
        const { cy, halfWidth } = vesselCenterAndSlope(sx, width, height);
        const pulse =
          1 + 0.025 * Math.pow(Math.sin(elapsed * 2.1 - sx * 0.002), 4);
        topWall.push([sx, cy - halfWidth * pulse]);
        botWall.push([sx, cy + halfWidth * pulse]);
      }

      // Deep luminal plasma core glow
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(topWall[0][0], topWall[0][1]);
      for (let i = 1; i < topWall.length; i++) {
        ctx.lineTo(topWall[i][0], topWall[i][1]);
      }
      for (let i = botWall.length - 1; i >= 0; i--) {
        ctx.lineTo(botWall[i][0], botWall[i][1]);
      }
      ctx.closePath();

      const lumenGrad = ctx.createLinearGradient(0, height * 0.15, 0, height * 0.85);
      lumenGrad.addColorStop(0, "rgba(127, 29, 29, 0.04)");
      lumenGrad.addColorStop(0.5, analyzingRef.current ? "rgba(159, 18, 57, 0.16)" : "rgba(127, 29, 29, 0.11)");
      lumenGrad.addColorStop(1, "rgba(127, 29, 29, 0.04)");
      ctx.fillStyle = lumenGrad;
      ctx.fill();

      // Delicate upper & lower endothelial wall glow lines
      ctx.strokeStyle = "rgba(225, 29, 72, 0.18)";
      ctx.lineWidth = 1.5;
      ctx.shadowColor = "rgba(225, 29, 72, 0.35)";
      ctx.shadowBlur = 16;

      ctx.beginPath();
      ctx.moveTo(topWall[0][0], topWall[0][1]);
      for (let i = 1; i < topWall.length; i++) {
        ctx.lineTo(topWall[i][0], topWall[i][1]);
      }
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(botWall[0][0], botWall[0][1]);
      for (let i = 1; i < botWall.length; i++) {
        ctx.lineTo(botWall[i][0], botWall[i][1]);
      }
      ctx.stroke();
      ctx.restore();

      const cardiacPulse = 1 + 0.16 * Math.pow(Math.sin(elapsed * 2.1), 4);
      const pool = particlesRef.current;

      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        const { cy, halfWidth, angle: flowAngle } = vesselCenterAndSlope(
          p.x,
          width,
          height
        );

        if (animate) {
          // Hagen-Poiseuille parabolic velocity profile: core faster than wall
          const poiseuille = 0.26 + 0.74 * (1 - p.r * p.r);
          const speed = p.baseSpeed * poiseuille * cardiacPulse * surgeScale;

          p.x += Math.cos(flowAngle) * speed * dt;
          p.angle += p.spin * dt * surgeScale;
          p.tumblePhase += p.tumbleSpeed * dt * (0.7 + surgeScale * 0.4);

          if (p.x > width + 80) {
            p.x = -70;
            p.offsetX = 0;
            p.offsetY = 0;
            p.vxOffset = 0;
            p.vyOffset = 0;
          }

          // Cursor viscosity (gentle lerp displacement around cursor)
          const baseY = cy + p.r * halfWidth;
          if (mouse.active) {
            const dx = p.x + p.offsetX - mouse.x;
            const dy = baseY + p.offsetY - mouse.y;
            const distSq = dx * dx + dy * dy;
            const influenceRadius = 150;
            if (distSq > 1 && distSq < influenceRadius * influenceRadius) {
              const dist = Math.sqrt(distSq);
              const strength = (1 - dist / influenceRadius) * 28;
              const targetOx = (dx / dist) * strength + mouse.vx * 0.12;
              const targetOy = (dy / dist) * strength + mouse.vy * 0.12;
              p.vxOffset += (targetOx - p.offsetX) * Math.min(1, dt * 6);
              p.vyOffset += (targetOy - p.offsetY) * Math.min(1, dt * 6);
            }
          }

          // Exponential lerp relaxation back toward laminar streamline
          const decay = Math.exp(-3.2 * dt);
          p.offsetX = p.offsetX * decay + p.vxOffset * dt * 2.2;
          p.offsetY = p.offsetY * decay + p.vyOffset * dt * 2.2;
          p.vxOffset *= decay;
          p.vyOffset *= decay;
        }

        const drawX = p.x + p.offsetX;
        const drawY = cy + p.r * halfWidth + p.offsetY;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(drawX, drawY);

        if (p.kind === "rbc") {
          ctx.rotate(flowAngle + p.angle * 0.35);
          // Biconcave tumbling foreshortening
          const foreshorten = 0.58 + 0.42 * Math.abs(Math.cos(p.tumblePhase));
          ctx.scale(p.size * foreshorten, p.size);
          ctx.drawImage(atlas.rbc, -32, -32, 64, 64);
        } else if (p.kind === "wbc") {
          ctx.rotate(p.angle * 0.2);
          ctx.scale(p.size, p.size);
          ctx.drawImage(atlas.wbc, -38, -38, 76, 76);
        } else if (p.kind === "platelet") {
          ctx.rotate(flowAngle + p.angle);
          ctx.scale(p.size, p.size);
          ctx.drawImage(atlas.platelet, -16, -16, 32, 32);
        } else if (p.kind === "lipid") {
          ctx.scale(p.size, p.size);
          ctx.drawImage(atlas.lipid, -14, -14, 28, 28);
        } else {
          ctx.scale(p.size, p.size);
          ctx.drawImage(atlas.bubble, -12, -12, 24, 24);
        }

        ctx.restore();
      }

      mouse.vx *= 0.85;
      mouse.vy *= 0.85;
    }

    function tick(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const shouldAnimate =
        !document.hidden && !pausedRef.current && !reducedMotionRef.current;

      if (shouldAnimate) {
        drawFrame(dt, true);
        rafId = window.requestAnimationFrame(tick);
      } else {
        drawFrame(0, false);
        rafId = 0;
      }
    }

    function startOrDrawStatic() {
      if (rafId) window.cancelAnimationFrame(rafId);
      lastTime = performance.now();
      if (!document.hidden && !pausedRef.current && !reducedMotionRef.current) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        drawFrame(0, false);
      }
    }

    drawStaticRef.current = () => drawFrame(0, false);

    function onPointerMove(e: PointerEvent) {
      mouse.vx = Math.max(-40, Math.min(40, e.clientX - mouse.x));
      mouse.vy = Math.max(-40, Math.min(40, e.clientY - mouse.y));
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
    }

    function onPointerLeave() {
      mouse.active = false;
    }

    function onVisibilityChange() {
      if (!document.hidden) {
        startOrDrawStatic();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    syncSize();
    if (particlesRef.current.length === 0) {
      particlesRef.current = reconcilePool([], profileRef.current, width);
    } else {
      particlesRef.current = reconcilePool(particlesRef.current, profileRef.current, width);
    }
    startOrDrawStatic();

    window.addEventListener("resize", syncSize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncSize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [paused, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="blood-stream-canvas"
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}
