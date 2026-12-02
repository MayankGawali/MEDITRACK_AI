"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useReducedMotion } from "@/lib/motion";
import {
  BIOLOGICAL_COMPONENTS,
  type BloodLayerKey,
  type CameraPresetId,
  type LayerSelectionMap,
  type StudioVisualSettings,
} from "./bloodKnowledge";
import {
  buildAntibodyGeometry,
  buildBiconcaveRbcGeometry,
  buildPlateletGeometry,
  buildReticulocyteGeometry,
  buildWbcSubtypeGroup,
  createWbcSharedAssets,
  type WbcSubtype,
} from "./cellGeometries";

interface BloodSceneCanvasProps {
  layers: LayerSelectionMap;
  settings: StudioVisualSettings;
  paused: boolean;
  clotStage: number; // 1..4
  cameraPreset: CameraPresetId;
  cameraResetNonce: number;
  selectedLayer: BloodLayerKey | null;
  onSelectComponent: (layerKey: BloodLayerKey | null) => void;
}

interface FlowParticle {
  t: number;
  speed: number;
  radial: number;
  angle: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  scale: number;
  variant: number;
}

const CAMERA_PRESET_TARGETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { pos: [0, 0.8, 12.2], target: [0, 0, 0] },
  microscope: { pos: [0.4, 0.35, 5.2], target: [0, 0, 0] },
  cross_section: { pos: [9.5, 0.6, 2.4], target: [0, 0, 0] },
};

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeFlowSeeds(count: number, seedBase: number, speedRange: [number, number]): FlowParticle[] {
  const rnd = seededRandom(seedBase);
  const out: FlowParticle[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      t: rnd(),
      speed: speedRange[0] + rnd() * (speedRange[1] - speedRange[0]),
      radial: Math.sqrt(rnd()),
      angle: rnd() * Math.PI * 2,
      rotX: rnd() * Math.PI * 2,
      rotY: rnd() * Math.PI * 2,
      rotZ: rnd() * Math.PI * 2,
      spinX: (rnd() - 0.5) * 0.9,
      spinY: (rnd() - 0.5) * 0.9,
      scale: 0.82 + rnd() * 0.36,
      variant: rnd(),
    });
  }
  return out;
}

export function BloodSceneCanvas({
  layers,
  settings,
  paused,
  clotStage,
  cameraPreset,
  cameraResetNonce,
  selectedLayer,
  onSelectComponent,
}: BloodSceneCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglSupported, setWebglSupported] = useState(true);
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();

  const layersRef = useRef(layers);
  const settingsRef = useRef(settings);
  const pausedRef = useRef(paused);
  const clotStageRef = useRef(clotStage);
  const reducedMotionRef = useRef(reducedMotion);
  const onSelectRef = useRef(onSelectComponent);
  const selectedLayerRef = useRef(selectedLayer);
  const cameraGoalRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(...CAMERA_PRESET_TARGETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESET_TARGETS.overview.target),
    active: false,
  });

  useEffect(() => {
    layersRef.current = layers;
  }, [layers]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    clotStageRef.current = clotStage;
  }, [clotStage]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onSelectRef.current = onSelectComponent;
  }, [onSelectComponent]);

  useEffect(() => {
    selectedLayerRef.current = selectedLayer;
  }, [selectedLayer]);

  useEffect(() => {
    const preset = CAMERA_PRESET_TARGETS[cameraPreset];
    cameraGoalRef.current = {
      pos: new THREE.Vector3(...preset.pos),
      target: new THREE.Vector3(...preset.target),
      active: true,
    };
  }, [cameraPreset, cameraResetNonce]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => setWebglSupported(false));
      return;
    }

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const baseBg = new THREE.Color(0x2c111b);
    scene.background = baseBg.clone();
    const sceneFog = new THREE.FogExp2(0x2c111b, 0.022);
    scene.fog = sceneFog;

    const initW = container.clientWidth || 960;
    const initH = container.clientHeight || 540;
    const camera = new THREE.PerspectiveCamera(42, initW / Math.max(1, initH), 0.1, 100);
    camera.position.set(...CAMERA_PRESET_TARGETS.overview.pos);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.6;
    controls.maxDistance = 22.0;

    // Photorealistic Biological LightingSystem
    const hemiLight = new THREE.HemisphereLight(0xfff6ed, 0x6b2232, 1.55);
    const keyLight = new THREE.DirectionalLight(0xfff5eb, 2.2);
    keyLight.position.set(5, 7, 8);
    const rimLight = new THREE.DirectionalLight(0x9ee0d5, 1.15);
    rimLight.position.set(-7, -4, -6);
    const warmPoint = new THREE.PointLight(0xff7f66, 1.8, 28);
    warmPoint.position.set(2, 1.8, 4.5);
    const fillPoint = new THREE.PointLight(0xffbe94, 1.15, 26);
    fillPoint.position.set(-4.5, -1.6, 3.5);
    scene.add(hemiLight, keyLight, rimLight, warmPoint, fillPoint);

    // BloodFlowEnvironment & PlasmaLayer
    const vesselGroup = new THREE.Group();
    const vesselGeom = new THREE.CylinderGeometry(4.2, 4.2, 22, 40, 1, true);
    vesselGeom.rotateZ(Math.PI / 2);
    const vesselMat = new THREE.MeshPhysicalMaterial({
      color: 0xf0b59c,
      transparent: true,
      opacity: 0.13,
      roughness: 0.25,
      clearcoat: 0.2,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const vesselMesh = new THREE.Mesh(vesselGeom, vesselMat);
    vesselMesh.userData = { layerKey: "plasma" as BloodLayerKey };
    vesselGroup.add(vesselMesh);

    const ringGeom = new THREE.TorusGeometry(4.18, 0.02, 10, 56);
    ringGeom.rotateY(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf2c6b4,
      transparent: true,
      opacity: 0.11,
    });
    const ringOffsets = [-8, -4, 0, 4, 8];
    for (const rx of ringOffsets) {
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.position.x = rx;
      vesselGroup.add(ring);
    }
    scene.add(vesselGroup);

    // Shared geometries & materials (white base when using instanceColor to prevent double-darkening)
    const rbcGeom = buildBiconcaveRbcGeometry(28, 16, 0.54);
    const rbcMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.03,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
      sheen: 0.45,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color(0xff99a8),
    });

    const reticGeom = buildReticulocyteGeometry();
    const reticMat = new THREE.MeshPhysicalMaterial({
      color: 0x9f4b7a,
      roughness: 0.38,
      clearcoat: 0.25,
    });

    const pltDiscGeom = buildPlateletGeometry(false);
    const pltSpikeGeom = buildPlateletGeometry(true);
    const pltMat = new THREE.MeshStandardMaterial({
      color: 0xd9ab57,
      roughness: 0.45,
      metalness: 0.05,
    });

    const sphereGeom = new THREE.SphereGeometry(0.14, 14, 12);
    const proteinMat = new THREE.MeshStandardMaterial({
      color: 0x6ba39d,
      roughness: 0.3,
      transparent: true,
      opacity: 0.85,
    });
    const electrolyteMat = new THREE.MeshStandardMaterial({
      color: 0x6ea4d0,
      emissive: 0x1b3a54,
      roughness: 0.2,
    });
    const nutrientMat = new THREE.MeshStandardMaterial({
      color: 0x92b874,
      roughness: 0.35,
    });
    const lipoproteinMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.08,
    });
    const oxygenMat = new THREE.MeshStandardMaterial({
      color: 0xff6b7a,
      emissive: 0x5c101b,
      roughness: 0.2,
    });

    const antibodyGeom = buildAntibodyGeometry();
    const antibodyMat = new THREE.MeshStandardMaterial({
      color: 0x9d8bd1,
      roughness: 0.35,
      metalness: 0.1,
    });

    const fibrinGeom = new THREE.CylinderGeometry(0.02, 0.02, 2.4, 8);
    const fibrinMat = new THREE.MeshStandardMaterial({
      color: 0xebd9b7,
      roughness: 0.45,
      transparent: true,
      opacity: 0.85,
    });

    // Instanced Layer Capacities
    const MAX_RBC = 140;
    const MAX_RETIC = 18;
    const MAX_PLT = 42;
    const MAX_PROTEIN = 50;
    const MAX_ELEC = 70;
    const MAX_NUTR = 55;
    const MAX_AB = 28;
    const MAX_LIPO = 48;
    const MAX_OXY = 64;
    const MAX_FIBRIN = 28;

    const rbcInst = new THREE.InstancedMesh(rbcGeom, rbcMat, MAX_RBC);
    rbcInst.userData = { layerKey: "rbc" as BloodLayerKey };
    const reticInst = new THREE.InstancedMesh(reticGeom, reticMat, MAX_RETIC);
    reticInst.userData = { layerKey: "reticulocyte" as BloodLayerKey };
    const pltDiscInst = new THREE.InstancedMesh(pltDiscGeom, pltMat, MAX_PLT);
    pltDiscInst.userData = { layerKey: "platelet" as BloodLayerKey };
    const pltSpikeInst = new THREE.InstancedMesh(pltSpikeGeom, pltMat, MAX_PLT);
    pltSpikeInst.userData = { layerKey: "clotting" as BloodLayerKey };

    const proteinInst = new THREE.InstancedMesh(sphereGeom, proteinMat, MAX_PROTEIN);
    proteinInst.userData = { layerKey: "plasma_proteins" as BloodLayerKey };
    const elecInst = new THREE.InstancedMesh(sphereGeom, electrolyteMat, MAX_ELEC);
    elecInst.userData = { layerKey: "electrolytes" as BloodLayerKey };
    const nutrInst = new THREE.InstancedMesh(sphereGeom, nutrientMat, MAX_NUTR);
    nutrInst.userData = { layerKey: "nutrients" as BloodLayerKey };
    const abInst = new THREE.InstancedMesh(antibodyGeom, antibodyMat, MAX_AB);
    abInst.userData = { layerKey: "antibodies" as BloodLayerKey };
    const lipoInst = new THREE.InstancedMesh(sphereGeom, lipoproteinMat, MAX_LIPO);
    lipoInst.userData = { layerKey: "lipoproteins" as BloodLayerKey };
    const oxyInst = new THREE.InstancedMesh(sphereGeom, oxygenMat, MAX_OXY);
    oxyInst.userData = { layerKey: "oxygen_transport" as BloodLayerKey };
    const fibrinInst = new THREE.InstancedMesh(fibrinGeom, fibrinMat, MAX_FIBRIN);
    fibrinInst.userData = { layerKey: "clotting" as BloodLayerKey };

    // Initialize lipoprotein colors (LDL golden vs HDL teal)
    const ldlColor = new THREE.Color(0xe5a94c);
    const hdlColor = new THREE.Color(0x397f79);
    for (let i = 0; i < MAX_LIPO; i++) {
      lipoInst.setColorAt(i, i % 3 === 0 ? hdlColor : ldlColor);
    }
    if (lipoInst.instanceColor) lipoInst.instanceColor.needsUpdate = true;

    scene.add(
      rbcInst,
      reticInst,
      pltDiscInst,
      pltSpikeInst,
      proteinInst,
      elecInst,
      nutrInst,
      abInst,
      lipoInst,
      oxyInst,
      fibrinInst
    );

    // 5 Distinct WBC Subtype Groups
    const wbcShared = createWbcSharedAssets();
    const wbcSpecs: Array<{ subtype: WbcSubtype; count: number; seed: number }> = [
      { subtype: "neutrophil", count: 4, seed: 101 },
      { subtype: "lymphocyte", count: 3, seed: 202 },
      { subtype: "monocyte", count: 2, seed: 303 },
      { subtype: "eosinophil", count: 2, seed: 404 },
      { subtype: "basophil", count: 1, seed: 505 },
    ];
    const wbcGroups: Array<{
      subtype: WbcSubtype;
      group: THREE.Group;
      flow: FlowParticle;
    }> = [];
    for (const spec of wbcSpecs) {
      const seeds = makeFlowSeeds(spec.count, spec.seed, [0.025, 0.048]);
      for (let i = 0; i < spec.count; i++) {
        const grp = buildWbcSubtypeGroup(spec.subtype, wbcShared, i);
        scene.add(grp);
        wbcGroups.push({ subtype: spec.subtype, group: grp, flow: seeds[i] });
      }
    }

    // Flow particle seeds
    const rbcSeeds = makeFlowSeeds(MAX_RBC, 11, [0.055, 0.095]);
    const reticSeeds = makeFlowSeeds(MAX_RETIC, 22, [0.05, 0.085]);
    const pltSeeds = makeFlowSeeds(MAX_PLT, 33, [0.06, 0.11]);
    const proteinSeeds = makeFlowSeeds(MAX_PROTEIN, 44, [0.05, 0.09]);
    const elecSeeds = makeFlowSeeds(MAX_ELEC, 55, [0.07, 0.13]);
    const nutrSeeds = makeFlowSeeds(MAX_NUTR, 66, [0.06, 0.11]);
    const abSeeds = makeFlowSeeds(MAX_AB, 77, [0.05, 0.09]);
    const lipoSeeds = makeFlowSeeds(MAX_LIPO, 88, [0.045, 0.08]);
    const oxySeeds = makeFlowSeeds(MAX_OXY, 99, [0.065, 0.12]);
    const fibrinSeeds = makeFlowSeeds(MAX_FIBRIN, 111, [0.01, 0.02]);

    const dummy = new THREE.Object3D();
    const tempColor = new THREE.Color();
    const oxyRed = new THREE.Color(0xd91e3a);
    const deoxyRed = new THREE.Color(0x82172a);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const pickables: THREE.Object3D[] = [
      rbcInst,
      reticInst,
      pltDiscInst,
      pltSpikeInst,
      proteinInst,
      elecInst,
      nutrInst,
      abInst,
      lipoInst,
      oxyInst,
      fibrinInst,
      ...wbcGroups.map((w) => w.group),
    ];

    function resolveLayerFromHit(hit: THREE.Intersection): BloodLayerKey | null {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (obj.userData?.layerKey) {
          return obj.userData.layerKey as BloodLayerKey;
        }
        obj = obj.parent;
      }
      return null;
    }

    let pointerDownPos = { x: 0, y: 0 };
    function onPointerDown(e: PointerEvent) {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    }

    function onPointerUp(e: PointerEvent) {
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 6) return; // Dragging camera, not clicking
      const rect = canvas!.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, true).filter((h) => h.object.visible);
      if (hits.length > 0) {
        const key = resolveLayerFromHit(hits[0]);
        if (key) {
          onSelectRef.current(key);
          const p = hits[0].point.clone();
          cameraGoalRef.current = {
            pos: p.clone().add(new THREE.Vector3(0.4, 0.35, 3.3)),
            target: p,
            active: true,
          };
        }
      }
    }

    function onPointerMove(e: PointerEvent) {
      const rect = canvas!.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, true).filter((h) => h.object.visible);
      if (hits.length > 0) {
        const key = resolveLayerFromHit(hits[0]);
        setHoveredName(key ? BIOLOGICAL_COMPONENTS[key].name : null);
        canvas!.style.cursor = key ? "pointer" : "grab";
      } else {
        setHoveredName(null);
        canvas!.style.cursor = "grab";
      }
    }

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointermove", onPointerMove);

    let elapsed = 0;
    let lastTime = performance.now();
    let rafId = 0;
    let inViewport = true;

    function updateInstancedLayer(
      mesh: THREE.InstancedMesh,
      seeds: FlowParticle[],
      activeCount: number,
      baseScale: number,
      radiusSpan: number,
      dt: number,
      moveScale: number,
      options?: {
        isRbc?: boolean;
        isOxygen?: boolean;
        isLipoprotein?: boolean;
        isClotCluster?: boolean;
        isFibrin?: boolean;
      }
    ) {
      mesh.count = activeCount;
      const stage = clotStageRef.current;
      const clotActive = layersRef.current.clotting;

      for (let i = 0; i < activeCount; i++) {
        const p = seeds[i];
        p.t = (p.t + p.speed * dt * moveScale) % 1;
        const x = (p.t - 0.5) * 20;
        const rad = p.radial * radiusSpan;
        let y = Math.sin(p.angle) * rad;
        let z = Math.cos(p.angle) * rad;

        if (options?.isClotCluster && clotActive) {
          // Educational 4-stage clot cluster near lower-center endothelial site
          const clusterWeight = stage >= 3 ? 0.92 : stage === 2 ? 0.65 : 0.35;
          const cx = ((i % 7) - 3) * 0.28;
          const cy = -2.2 + ((i % 5) - 2) * 0.16;
          const cz = (((i * 3) % 5) - 2) * 0.22;
          y = THREE.MathUtils.lerp(y, cy, clusterWeight);
          z = THREE.MathUtils.lerp(z, cz, clusterWeight);
          dummy.position.set(THREE.MathUtils.lerp(x, cx, clusterWeight), y, z);
        } else if (options?.isFibrin) {
          dummy.position.set(
            ((i % 7) - 3) * 0.45,
            -2.15 + ((i % 4) - 1.5) * 0.28,
            (((i * 5) % 5) - 2) * 0.32
          );
        } else {
          const wave = Math.sin(elapsed * 1.4 + p.t * 6.0) * 0.08 * settingsRef.current.motionIntensity;
          dummy.position.set(x, y + wave, z);
        }

        dummy.rotation.set(
          p.rotX + elapsed * p.spinX * moveScale,
          p.rotY + elapsed * p.spinY * moveScale,
          p.rotZ
        );

        let s = p.scale * baseScale * settingsRef.current.scale;
        if (options?.isLipoprotein) {
          s *= i % 3 === 0 ? 0.68 : 1.15; // HDL smaller than LDL
        }
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        if (options?.isRbc) {
          if (layersRef.current.oxygen_transport) {
            const oxMix = p.t < 0.5 ? 1.0 : 0.25;
            tempColor.copy(deoxyRed).lerp(oxyRed, oxMix);
            mesh.setColorAt(i, tempColor);
          } else {
            // Natural oxygenated crimson variation per erythrocyte
            tempColor.setHSL(0.97 + p.variant * 0.018, 0.84, 0.40 + p.variant * 0.08);
            mesh.setColorAt(i, tempColor);
          }
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (options?.isRbc && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    function syncSize() {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 540;
      const q = settingsRef.current.quality;
      const maxDpr = q === "low" ? 1.0 : q === "high" ? 1.75 : 1.35;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }

    function renderFrame(dt: number) {
      const L = layersRef.current;
      const S = settingsRef.current;
      const speedMul = pausedRef.current || reducedMotionRef.current ? 0 : S.animationSpeed * S.motionIntensity;
      elapsed += dt * speedMul;

      // Update lighting & warm arterial plasma atmosphere
      hemiLight.intensity = 1.55 * S.lightingIntensity;
      keyLight.intensity = 2.2 * S.lightingIntensity;
      rimLight.intensity = 1.15 * S.lightingIntensity;
      warmPoint.intensity = 1.8 * S.lightingIntensity;
      fillPoint.intensity = 1.15 * S.lightingIntensity;
      const bgScale = Math.max(0.4, S.backgroundIntensity);
      const bgR = Math.min(0.45, 0.18 * bgScale);
      const bgG = Math.min(0.24, 0.068 * bgScale);
      const bgB = Math.min(0.30, 0.105 * bgScale);
      (scene.background as THREE.Color).setRGB(bgR, bgG, bgB);
      sceneFog.color.setRGB(bgR, bgG, bgB);
      vesselGroup.visible = L.plasma;

      controls.rotateSpeed = 0.75 * S.cameraSensitivity;
      controls.zoomSpeed = 0.9 * S.cameraSensitivity;

      if (cameraGoalRef.current.active) {
        camera.position.lerp(cameraGoalRef.current.pos, 0.08);
        controls.target.lerp(cameraGoalRef.current.target, 0.08);
        if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.05) {
          cameraGoalRef.current.active = false;
        }
      }
      controls.update();

      const qFactor = S.quality === "low" ? 0.55 : S.quality === "high" ? 1.1 : 0.85;
      const cellMul = S.cellDensity * qFactor;
      const partMul = S.particleDensity * qFactor;

      // Update cellular & molecular layers
      rbcInst.visible = L.rbc;
      if (L.rbc) {
        updateInstancedLayer(
          rbcInst,
          rbcSeeds,
          Math.min(MAX_RBC, Math.max(8, Math.round(92 * cellMul))),
          1.0,
          3.3,
          dt,
          speedMul,
          { isRbc: true }
        );
      }

      reticInst.visible = L.reticulocyte;
      if (L.reticulocyte) {
        updateInstancedLayer(
          reticInst,
          reticSeeds,
          Math.min(MAX_RETIC, Math.max(2, Math.round(10 * cellMul))),
          0.95,
          3.2,
          dt,
          speedMul
        );
      }

      const stage = clotStageRef.current;
      const showSpikyPlatelets = L.clotting && stage >= 2;
      pltDiscInst.visible = L.platelet && !showSpikyPlatelets;
      pltSpikeInst.visible = (L.platelet && showSpikyPlatelets) || (L.clotting && stage >= 2);
      if (pltDiscInst.visible) {
        updateInstancedLayer(
          pltDiscInst,
          pltSeeds,
          Math.min(MAX_PLT, Math.max(4, Math.round(24 * cellMul))),
          0.95,
          3.4,
          dt,
          speedMul
        );
      }
      if (pltSpikeInst.visible) {
        updateInstancedLayer(
          pltSpikeInst,
          pltSeeds,
          Math.min(MAX_PLT, Math.max(6, Math.round(28 * cellMul))),
          1.05,
          3.2,
          dt,
          speedMul,
          { isClotCluster: true }
        );
      }

      fibrinInst.visible = L.clotting && stage >= 4;
      if (fibrinInst.visible) {
        updateInstancedLayer(
          fibrinInst,
          fibrinSeeds,
          MAX_FIBRIN,
          1.0,
          2.0,
          dt,
          speedMul * 0.2,
          { isFibrin: true }
        );
      }

      proteinInst.visible = L.plasma_proteins;
      if (L.plasma_proteins) {
        updateInstancedLayer(
          proteinInst,
          proteinSeeds,
          Math.min(MAX_PROTEIN, Math.max(6, Math.round(32 * partMul))),
          0.62,
          3.6,
          dt,
          speedMul
        );
      }

      elecInst.visible = L.electrolytes;
      if (L.electrolytes) {
        updateInstancedLayer(
          elecInst,
          elecSeeds,
          Math.min(MAX_ELEC, Math.max(10, Math.round(48 * partMul))),
          0.32,
          3.7,
          dt,
          speedMul * 1.25
        );
      }

      nutrInst.visible = L.nutrients;
      if (L.nutrients) {
        updateInstancedLayer(
          nutrInst,
          nutrSeeds,
          Math.min(MAX_NUTR, Math.max(8, Math.round(36 * partMul))),
          0.42,
          3.6,
          dt,
          speedMul
        );
      }

      abInst.visible = L.antibodies;
      if (L.antibodies) {
        updateInstancedLayer(
          abInst,
          abSeeds,
          Math.min(MAX_AB, Math.max(4, Math.round(18 * partMul))),
          1.05,
          3.4,
          dt,
          speedMul
        );
      }

      lipoInst.visible = L.lipoproteins;
      if (L.lipoproteins) {
        updateInstancedLayer(
          lipoInst,
          lipoSeeds,
          Math.min(MAX_LIPO, Math.max(6, Math.round(32 * partMul))),
          1.15,
          3.5,
          dt,
          speedMul * 0.85,
          { isLipoprotein: true }
        );
      }

      oxyInst.visible = L.oxygen_transport;
      if (L.oxygen_transport) {
        updateInstancedLayer(
          oxyInst,
          oxySeeds,
          Math.min(MAX_OXY, Math.max(8, Math.round(44 * partMul))),
          0.36,
          3.4,
          dt,
          speedMul * 1.2
        );
      }

      // Update 5 WBC subtype groups
      for (const item of wbcGroups) {
        const visible = L[item.subtype];
        item.group.visible = visible;
        if (!visible) continue;
        const f = item.flow;
        f.t = (f.t + f.speed * dt * speedMul) % 1;
        const x = (f.t - 0.5) * 18;
        const rad = f.radial * 2.85;
        item.group.position.set(x, Math.sin(f.angle) * rad, Math.cos(f.angle) * rad);
        item.group.rotation.set(
          f.rotX + elapsed * 0.3,
          f.rotY + elapsed * 0.4,
          f.rotZ
        );
        const selBoost = selectedLayerRef.current === item.subtype ? 1.18 : 1.0;
        item.group.scale.setScalar(S.scale * selBoost);
      }

      renderer.render(scene, camera);
    }

    function tick(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      if (!document.hidden && inViewport) {
        renderFrame(dt);
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    }

    function startLoop() {
      if (rafId) window.cancelAnimationFrame(rafId);
      lastTime = performance.now();
      if (!document.hidden && inViewport) {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            inViewport = entries.some((e) => e.isIntersecting);
            if (inViewport) startLoop();
          })
        : null;
    io?.observe(container);

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => syncSize())
        : null;
    ro?.observe(container);

    function onVisibilityChange() {
      if (!document.hidden) startLoop();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    syncSize();
    renderFrame(0.016);
    startLoop();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      io?.disconnect();
      ro?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointermove", onPointerMove);
      controls.dispose();
      vesselGeom.dispose();
      vesselMat.dispose();
      ringGeom.dispose();
      ringMat.dispose();
      rbcGeom.dispose();
      rbcMat.dispose();
      reticGeom.dispose();
      reticMat.dispose();
      pltDiscGeom.dispose();
      pltSpikeGeom.dispose();
      pltMat.dispose();
      sphereGeom.dispose();
      proteinMat.dispose();
      electrolyteMat.dispose();
      nutrientMat.dispose();
      lipoproteinMat.dispose();
      oxygenMat.dispose();
      antibodyGeom.dispose();
      antibodyMat.dispose();
      fibrinGeom.dispose();
      fibrinMat.dispose();
      wbcShared.dispose();
      renderer.dispose();
    };
  }, []);

  if (!webglSupported) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#180D11] p-8 text-center text-white">
        <p className="font-editorial text-xl font-bold">
          2D Educational Blood Composition Fallback
        </p>
        <p className="mt-2 max-w-md text-xs text-white/75">
          WebGL is unavailable on this device. All cellular and plasma component
          information panels and Your Blood Profile remain fully interactive.
        </p>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative h-full w-full select-none">
      <canvas ref={canvasRef} className="h-full w-full" />

      {settings.showLabels && (
        <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap gap-1.5">
          {(Object.keys(layers) as BloodLayerKey[])
            .filter((k) => layers[k])
            .slice(0, 6)
            .map((k) => (
              <span
                key={k}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: BIOLOGICAL_COMPONENTS[k].accentColor }}
                />
                {BIOLOGICAL_COMPONENTS[k].name.split(" (")[0]}
              </span>
            ))}
        </div>
      )}

      {hoveredName && (
        <div className="pointer-events-none absolute bottom-4 left-4 rounded-lg border border-white/20 bg-black/75 px-3 py-1.5 text-xs font-medium text-white">
          Click to inspect: <strong>{hoveredName}</strong>
        </div>
      )}
    </div>
  );
}
