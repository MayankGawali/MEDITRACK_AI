"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useReducedMotion } from "@/lib/motion";
import {
  BIOLOGICAL_COLOUR_REGISTRY,
  BIOLOGICAL_COMPONENTS,
  getComponentDisplayHex,
  type BloodLayerKey,
  type CameraPresetId,
  type LayerSelectionMap,
  type StudioVisualSettings,
} from "./bloodKnowledge";
import { createBioPostProcessing } from "./postProcessing";
import {
  buildAntibodyGeometry,
  buildBiconcaveRbcGeometry,
  buildPlateletGeometry,
  buildReticulocyteGeometry,
  buildWbcSubtypeGroup,
  createWbcSharedAssets,
  type WbcSubtype,
} from "./cellGeometries";

export interface SceneViewAction {
  type: "zoom_in" | "zoom_out" | "rotate_left" | "rotate_right" | "focus_selected";
  nonce: number;
}

interface BloodSceneCanvasProps {
  layers: LayerSelectionMap;
  settings: StudioVisualSettings;
  paused: boolean;
  clotStage: number; // 1..4
  cameraPreset: CameraPresetId;
  cameraResetNonce: number;
  selectedLayer: BloodLayerKey | null;
  onSelectComponent: (layerKey: BloodLayerKey | null) => void;
  viewAction?: SceneViewAction | null;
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
  viewAction,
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
  const viewActionRef = useRef<SceneViewAction | null>(null);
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
    if (viewAction) {
      viewActionRef.current = viewAction;
    }
  }, [viewAction]);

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
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const baseBg = new THREE.Color(0x24161e);
    scene.background = baseBg.clone();
    const sceneFog = new THREE.FogExp2(0x24161e, 0.012);
    scene.fog = sceneFog;

    const initW = container.clientWidth || 960;
    const initH = container.clientHeight || 540;
    const camera = new THREE.PerspectiveCamera(42, initW / Math.max(1, initH), 0.1, 100);
    camera.position.set(...CAMERA_PRESET_TARGETS.overview.pos);

    const postFx = createBioPostProcessing(renderer, scene, camera, initW, initH);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.6;
    controls.maxDistance = 22.0;

    // Neutral, spatially uniform multi-directional biological lighting (zero side-to-side colour cast)
    const hemiLight = new THREE.HemisphereLight(0xfcfcfc, 0xc8c8c8, 1.35);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(5, 7, 8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.camera.left = -11;
    keyLight.shadow.camera.right = 11;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;

    const fillLight = new THREE.DirectionalLight(0xf7f7f7, 0.95);
    fillLight.position.set(-5, -3, 7);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.85);
    rimLight.position.set(0, 4, -8);

    const backFillLight = new THREE.DirectionalLight(0xf5f5f5, 0.55);
    backFillLight.position.set(0, -5, -6);

    scene.add(hemiLight, keyLight, fillLight, rimLight, backFillLight);

    // BloodFlowEnvironment & PlasmaLayer
    const vesselGroup = new THREE.Group();
    const vesselGeom = new THREE.CylinderGeometry(4.2, 4.2, 22, 44, 1, true);
    vesselGeom.rotateZ(Math.PI / 2);
    const vesselMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.plasma.materialHex),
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

    const ringGroup = new THREE.Group();
    const ringGeom = new THREE.TorusGeometry(4.18, 0.02, 10, 56);
    ringGeom.rotateY(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.plasma.highlightHex),
      transparent: true,
      opacity: 0.14,
    });
    const ringOffsets = [-8, -4, 0, 4, 8];
    for (const rx of ringOffsets) {
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.position.x = rx;
      ringGroup.add(ring);
    }
    vesselGroup.add(ringGroup);
    scene.add(vesselGroup);

    // Shared geometries & materials strictly anchored to BIOLOGICAL_COLOUR_REGISTRY
    const rbcGeom = buildBiconcaveRbcGeometry(32, 18, 0.54);
    const rbcMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.rbc.materialHex),
      roughness: 0.28,
      metalness: 0.02,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
      sheen: 0.32,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.rbc.highlightHex),
    });

    const reticGeom = buildReticulocyteGeometry();
    const reticMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.reticulocyte.materialHex),
      roughness: 0.34,
      clearcoat: 0.28,
    });

    const pltDiscGeom = buildPlateletGeometry(false);
    const pltSpikeGeom = buildPlateletGeometry(true);
    const pltMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.platelet.materialHex),
      roughness: 0.4,
      metalness: 0.04,
    });

    const sphereGeom = new THREE.SphereGeometry(0.14, 16, 14);
    const proteinMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.plasma_proteins.materialHex),
      roughness: 0.3,
      transparent: true,
      opacity: 0.88,
    });
    const electrolyteMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.electrolytes.materialHex),
      emissive: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.electrolytes.materialHex),
      emissiveIntensity: 0.16,
      roughness: 0.22,
    });
    const nutrientMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.nutrients.materialHex),
      roughness: 0.35,
    });
    const lipoproteinMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.lipoproteins.materialHex),
      roughness: 0.3,
      metalness: 0.06,
    });
    const oxygenMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.oxygen_transport.materialHex),
      emissive: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.oxygen_transport.materialHex),
      emissiveIntensity: 0.22,
      roughness: 0.2,
    });

    const antibodyGeom = buildAntibodyGeometry();
    const antibodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.antibodies.materialHex),
      roughness: 0.35,
      metalness: 0.08,
    });

    const fibrinGeom = new THREE.CylinderGeometry(0.02, 0.02, 2.4, 8);
    const fibrinMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.clotting.materialHex),
      roughness: 0.42,
      transparent: true,
      opacity: 0.88,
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

    // Initialize lipoprotein colors within the assigned Lipoprotein golden-amber family
    const ldlColor = new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.lipoproteins.materialHex);
    const hdlColor = new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.lipoproteins.highlightHex);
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
    const bgTempColor = new THREE.Color();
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
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    function syncSize() {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 540;
      const S = settingsRef.current;
      const resScale =
        S.renderResolution === "low"
          ? 0.75
          : S.renderResolution === "medium"
            ? 1.0
            : S.renderResolution === "ultra"
              ? Math.min(window.devicePixelRatio || 1, 2.0)
              : Math.min(window.devicePixelRatio || 1, 1.5);
      const dpr = S.antiAliasing ? resScale : Math.min(1.0, resScale);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      postFx.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }

    let lastAppliedDprKey = "";

    function renderFrame(dt: number) {
      const L = layersRef.current;
      const S = settingsRef.current;
      const speedMul = pausedRef.current || reducedMotionRef.current ? 0 : S.animationSpeed * S.motionIntensity;
      elapsed += dt * speedMul;

      // Keep pixel ratio synced if renderResolution or antiAliasing changed
      const dprKey = `${S.renderResolution}:${S.antiAliasing}`;
      if (dprKey !== lastAppliedDprKey) {
        lastAppliedDprKey = dprKey;
        syncSize();
      }

      // Tone mapping mode
      renderer.toneMapping =
        S.toneMappingMode === "reinhard"
          ? THREE.ReinhardToneMapping
          : S.toneMappingMode === "neutral"
            ? THREE.NeutralToneMapping
            : S.toneMappingMode === "linear"
              ? THREE.LinearToneMapping
              : THREE.ACESFilmicToneMapping;

      // Neutral, spatially uniform lighting driven by Adjust 3D View controls
      const az = (S.lightingDirection * Math.PI) / 180;
      keyLight.position.set(Math.sin(az) * 8.5, 6.8, Math.cos(az) * 8.5);
      fillLight.position.set(-Math.sin(az) * 7.5, -2.8, -Math.cos(az) * 4.5 + 5.0);

      const ambFactor = S.ambientLight / 100;
      const dirFactor = S.directionalLight / 100;
      const rimFactor = S.rimLighting / 100;
      hemiLight.intensity = 1.25 * ambFactor;
      keyLight.intensity = 1.55 * dirFactor;
      fillLight.intensity = 0.85 * dirFactor;
      rimLight.intensity = 0.95 * rimFactor;
      backFillLight.intensity = 0.5 * ambFactor;

      // Shadows
      const shadowsOn = S.shadowIntensity > 4;
      renderer.shadowMap.enabled = shadowsOn;
      keyLight.castShadow = shadowsOn;
      keyLight.shadow.intensity = S.shadowIntensity / 100;
      keyLight.shadow.radius = 1 + (S.shadowSoftness / 100) * 6;

      // Specular / surface sheen & optional outlines/selection highlight
      const spec = S.specularReflection / 100;
      rbcMat.clearcoat = 0.15 + spec * 0.75;
      rbcMat.sheen = 0.1 + spec * 0.45;
      rbcMat.roughness = 0.46 - spec * 0.24;
      rbcMat.emissive.set(BIOLOGICAL_COLOUR_REGISTRY.rbc.materialHex);
      rbcMat.emissiveIntensity =
        selectedLayerRef.current === "rbc" ? 0.28 : S.showOutlines ? 0.1 : 0.0;

      // Background theme, brightness, fog, vessel opacity & plasma tint
      const themeHex =
        S.backgroundTheme === "dark"
          ? "#0B0F17"
          : S.backgroundTheme === "light"
            ? "#E8EDF2"
            : S.backgroundTheme === "clinical"
              ? "#16222B"
              : S.backgroundTheme === "custom"
                ? S.customBackgroundHex
                : "#261922";
      bgTempColor.set(themeHex);
      const brightFactor =
        S.backgroundTheme === "light"
          ? 0.55 + (S.backgroundBrightness / 100) * 0.55
          : 0.35 + (S.backgroundBrightness / 100) * 1.45;
      bgTempColor.multiplyScalar(brightFactor);
      if (S.plasmaTint > 0) {
        const plasmaCol = new THREE.Color(BIOLOGICAL_COLOUR_REGISTRY.plasma.materialHex);
        bgTempColor.lerp(plasmaCol, (S.plasmaTint / 100) * 0.16);
      }
      (scene.background as THREE.Color).copy(bgTempColor);
      sceneFog.color.copy(bgTempColor);
      sceneFog.density = S.enableEnvEffects ? (S.fogDepth / 100) * 0.045 : 0;

      vesselGroup.visible = L.plasma;
      ringGroup.visible = S.showGuides;
      vesselMat.opacity = (S.vesselOpacity / 100) * 0.35;
      ringMat.opacity = S.showGuides ? 0.14 : 0;

      controls.rotateSpeed = 0.75 * S.cameraSensitivity;
      controls.zoomSpeed = 0.9 * S.cameraSensitivity;

      // Handle one-shot view actions from UI
      if (viewActionRef.current) {
        const act = viewActionRef.current;
        viewActionRef.current = null;
        const offset = camera.position.clone().sub(controls.target);
        if (act.type === "zoom_in") {
          offset.multiplyScalar(0.8);
          cameraGoalRef.current = {
            pos: controls.target.clone().add(offset),
            target: controls.target.clone(),
            active: true,
          };
        } else if (act.type === "zoom_out") {
          offset.multiplyScalar(1.25);
          cameraGoalRef.current = {
            pos: controls.target.clone().add(offset),
            target: controls.target.clone(),
            active: true,
          };
        } else if (act.type === "rotate_left" || act.type === "rotate_right") {
          const angle = act.type === "rotate_left" ? 0.35 : -0.35;
          offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
          cameraGoalRef.current = {
            pos: controls.target.clone().add(offset),
            target: controls.target.clone(),
            active: true,
          };
        } else if (act.type === "focus_selected" && selectedLayerRef.current) {
          const sel = selectedLayerRef.current;
          const matchWbc = wbcGroups.find((w) => w.subtype === sel && w.group.visible);
          const targetPt = matchWbc ? matchWbc.group.position.clone() : new THREE.Vector3(0, 0, 0);
          cameraGoalRef.current = {
            pos: targetPt.clone().add(new THREE.Vector3(0.5, 0.4, 4.2)),
            target: targetPt,
            active: true,
          };
        }
      }

      if (cameraGoalRef.current.active) {
        camera.position.lerp(cameraGoalRef.current.pos, 0.08);
        controls.target.lerp(cameraGoalRef.current.target, 0.08);
        if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.05) {
          cameraGoalRef.current.active = false;
        }
      }
      controls.update();

      const qFactor =
        S.renderResolution === "low"
          ? 0.55
          : S.renderResolution === "medium"
            ? 0.8
            : S.renderResolution === "ultra"
              ? 1.25
              : 1.0;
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
          speedMul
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

      const renderW = container?.clientWidth || 960;
      const renderH = container?.clientHeight || 540;
      postFx.updateUniforms(S, renderW, renderH);
      postFx.composer.render();
    }

    function tick(now: number) {
      const minFrameMs = 1000 / Math.max(30, settingsRef.current.fpsLimit || 60);
      const rawMs = now - lastTime;
      if (rawMs < minFrameMs * 0.92) {
        if (!document.hidden && inViewport) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          rafId = 0;
        }
        return;
      }
      const dt = Math.min(rawMs / 1000, 0.05);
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
      postFx.dispose();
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
                  style={{ backgroundColor: getComponentDisplayHex(k, settings) }}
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
