import * as THREE from "three";
import { BIOLOGICAL_COLOUR_REGISTRY } from "./bloodKnowledge";

export type WbcSubtype =
  | "neutrophil"
  | "lymphocyte"
  | "monocyte"
  | "eosinophil"
  | "basophil";

/**
 * Evans-Fung parametric biconcave erythrocyte profile with central depression.
 */
export function buildBiconcaveRbcGeometry(
  radialSegments = 28,
  profileSteps = 16,
  radius = 0.54
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const evalYHalf = (rho: number) => {
    const rn = rho / radius;
    return (
      0.5 *
      radius *
      Math.sqrt(Math.max(0.0001, 1 - rn * rn)) *
      (0.14 + 1.58 * rn * rn - 0.78 * rn * rn * rn * rn)
    );
  };

  for (let i = 0; i <= profileSteps; i++) {
    const t = i / profileSteps;
    const rho = Math.sin(t * (Math.PI / 2)) * radius;
    const yHalf = i === profileSteps ? 0 : evalYHalf(rho);
    pts.push(new THREE.Vector2(rho, -yHalf));
  }
  for (let i = profileSteps - 1; i >= 0; i--) {
    const t = i / profileSteps;
    const rho = Math.sin(t * (Math.PI / 2)) * radius;
    const yHalf = evalYHalf(rho);
    pts.push(new THREE.Vector2(rho, yHalf));
  }

  const geom = new THREE.LatheGeometry(pts, radialSegments);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Slightly plumper immature erythrocyte (reticulocyte).
 */
export function buildReticulocyteGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const radius = 0.6;
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rho = Math.sin(t * (Math.PI / 2)) * radius;
    const rn = rho / radius;
    const yHalf =
      i === steps
        ? 0
        : 0.52 * radius * Math.sqrt(Math.max(0.0001, 1 - rn * rn)) * (0.42 + 0.75 * rn * rn);
    pts.push(new THREE.Vector2(rho, -yHalf));
  }
  for (let i = steps - 1; i >= 0; i--) {
    const t = i / steps;
    const rho = Math.sin(t * (Math.PI / 2)) * radius;
    const rn = rho / radius;
    const yHalf =
      0.52 * radius * Math.sqrt(Math.max(0.0001, 1 - rn * rn)) * (0.42 + 0.75 * rn * rn);
    pts.push(new THREE.Vector2(rho, yHalf));
  }
  const geom = new THREE.LatheGeometry(pts, 22);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Irregular lenticular platelet fragment (distinct from biconcave RBCs).
 */
export function buildPlateletGeometry(activated = false): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(activated ? 0.24 : 0.21, 1);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const wave =
      1 +
      0.22 * Math.sin(x * 11 + z * 7) +
      (activated ? 0.45 * Math.max(0, Math.cos(x * 16) * Math.sin(z * 16)) : 0);
    pos.setXYZ(i, x * wave * 1.15, y * 0.36, z * wave * 0.92);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Simplified Y-shaped immunoglobulin (antibody) geometry.
 */
export function buildAntibodyGeometry(): THREE.BufferGeometry {
  const stem = new THREE.CylinderGeometry(0.025, 0.028, 0.22, 8);
  stem.translate(0, -0.06, 0);

  const armL = new THREE.CylinderGeometry(0.022, 0.024, 0.18, 8);
  armL.rotateZ(0.65);
  armL.translate(-0.075, 0.09, 0);

  const armR = new THREE.CylinderGeometry(0.022, 0.024, 0.18, 8);
  armR.rotateZ(-0.65);
  armR.translate(0.075, 0.09, 0);

  // Merge geometries manually by copying attributes
  const parts = [stem, armL, armR].map((g) => g.toNonIndexed());
  const totalVerts = parts.reduce((sum, g) => sum + g.attributes.position.count, 0);
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const p of parts) {
    positions.set(p.attributes.position.array as Float32Array, offset * 3);
    normals.set(p.attributes.normal.array as Float32Array, offset * 3);
    offset += p.attributes.position.count;
    p.dispose();
  }
  stem.dispose();
  armL.dispose();
  armR.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return merged;
}

export interface WbcSharedAssets {
  membraneGeom: THREE.SphereGeometry;
  lobeGeom: THREE.SphereGeometry;
  bridgeGeom: THREE.CylinderGeometry;
  kidneyGeom: THREE.TorusGeometry;
  granuleGeom: THREE.SphereGeometry;
  materials: THREE.Material[];
  dispose: () => void;
}

export function createWbcSharedAssets(): WbcSharedAssets {
  const membraneGeom = new THREE.SphereGeometry(0.68, 24, 20);
  const lobeGeom = new THREE.SphereGeometry(0.18, 14, 12);
  const bridgeGeom = new THREE.CylinderGeometry(0.045, 0.045, 0.28, 8);
  const kidneyGeom = new THREE.TorusGeometry(0.24, 0.14, 14, 22, Math.PI * 1.25);
  const granuleGeom = new THREE.SphereGeometry(0.045, 8, 8);

  const materials: THREE.Material[] = [];
  return {
    membraneGeom,
    lobeGeom,
    bridgeGeom,
    kidneyGeom,
    granuleGeom,
    materials,
    dispose: () => {
      membraneGeom.dispose();
      lobeGeom.dispose();
      bridgeGeom.dispose();
      kidneyGeom.dispose();
      granuleGeom.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

const MEMBRANE_COLORS: Record<WbcSubtype, string> = {
  neutrophil: BIOLOGICAL_COLOUR_REGISTRY.neutrophil.membraneHex ?? BIOLOGICAL_COLOUR_REGISTRY.neutrophil.baseHex,
  lymphocyte: BIOLOGICAL_COLOUR_REGISTRY.lymphocyte.membraneHex ?? BIOLOGICAL_COLOUR_REGISTRY.lymphocyte.baseHex,
  monocyte: BIOLOGICAL_COLOUR_REGISTRY.monocyte.membraneHex ?? BIOLOGICAL_COLOUR_REGISTRY.monocyte.baseHex,
  eosinophil: BIOLOGICAL_COLOUR_REGISTRY.eosinophil.membraneHex ?? BIOLOGICAL_COLOUR_REGISTRY.eosinophil.baseHex,
  basophil: BIOLOGICAL_COLOUR_REGISTRY.basophil.membraneHex ?? BIOLOGICAL_COLOUR_REGISTRY.basophil.baseHex,
};

const NUCLEUS_COLORS: Record<WbcSubtype, string> = {
  neutrophil: BIOLOGICAL_COLOUR_REGISTRY.neutrophil.materialHex,
  lymphocyte: BIOLOGICAL_COLOUR_REGISTRY.lymphocyte.materialHex,
  monocyte: BIOLOGICAL_COLOUR_REGISTRY.monocyte.materialHex,
  eosinophil: BIOLOGICAL_COLOUR_REGISTRY.eosinophil.materialHex,
  basophil: BIOLOGICAL_COLOUR_REGISTRY.basophil.materialHex,
};

const GRANULE_COLORS: Record<WbcSubtype, string> = {
  neutrophil: BIOLOGICAL_COLOUR_REGISTRY.neutrophil.granuleHex ?? BIOLOGICAL_COLOUR_REGISTRY.neutrophil.highlightHex,
  lymphocyte: BIOLOGICAL_COLOUR_REGISTRY.lymphocyte.granuleHex ?? BIOLOGICAL_COLOUR_REGISTRY.lymphocyte.highlightHex,
  monocyte: BIOLOGICAL_COLOUR_REGISTRY.monocyte.granuleHex ?? BIOLOGICAL_COLOUR_REGISTRY.monocyte.highlightHex,
  eosinophil: BIOLOGICAL_COLOUR_REGISTRY.eosinophil.granuleHex ?? BIOLOGICAL_COLOUR_REGISTRY.eosinophil.highlightHex,
  basophil: BIOLOGICAL_COLOUR_REGISTRY.basophil.granuleHex ?? BIOLOGICAL_COLOUR_REGISTRY.basophil.highlightHex,
};

/**
 * Build a morphologically distinct 3D leukocyte assembly for each of the 5 WBC subtypes.
 * All materials derive strictly from BIOLOGICAL_COLOUR_REGISTRY for exact legend correspondence.
 */
export function buildWbcSubtypeGroup(
  subtype: WbcSubtype,
  shared: WbcSharedAssets,
  indexTag: number
): THREE.Group {
  const group = new THREE.Group();
  group.userData = { layerKey: subtype, instanceIndex: indexTag };

  const membraneMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(MEMBRANE_COLORS[subtype]),
    transparent: true,
    opacity: 0.34,
    roughness: 0.22,
    metalness: 0.02,
    clearcoat: 0.28,
    clearcoatRoughness: 0.3,
    depthWrite: false,
  });
  const nucleusMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(NUCLEUS_COLORS[subtype]),
    roughness: 0.42,
    metalness: 0.04,
  });
  const granuleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(GRANULE_COLORS[subtype]),
    roughness: 0.32,
    metalness: 0.04,
  });
  shared.materials.push(membraneMat, nucleusMat, granuleMat);

  const membrane = new THREE.Mesh(shared.membraneGeom, membraneMat);
  if (subtype === "monocyte") {
    membrane.scale.setScalar(1.18);
  } else if (subtype === "lymphocyte") {
    membrane.scale.setScalar(0.86);
  }
  membrane.userData = { layerKey: subtype, instanceIndex: indexTag };
  group.add(membrane);

  if (subtype === "neutrophil") {
    // 4-lobed connected polymorphonuclear nucleus
    const lobeCoords: [number, number, number][] = [
      [-0.22, 0.12, 0.06],
      [0.02, 0.24, -0.05],
      [0.24, 0.05, 0.08],
      [0.04, -0.2, -0.04],
    ];
    for (let i = 0; i < lobeCoords.length; i++) {
      const lobe = new THREE.Mesh(shared.lobeGeom, nucleusMat);
      lobe.position.set(...lobeCoords[i]);
      lobe.userData = { layerKey: subtype, instanceIndex: indexTag };
      group.add(lobe);
      if (i > 0) {
        const prev = new THREE.Vector3(...lobeCoords[i - 1]);
        const curr = new THREE.Vector3(...lobeCoords[i]);
        const bridge = new THREE.Mesh(shared.bridgeGeom, nucleusMat);
        bridge.position.copy(prev).lerp(curr, 0.5);
        bridge.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          curr.clone().sub(prev).normalize()
        );
        group.add(bridge);
      }
    }
  } else if (subtype === "lymphocyte") {
    // Large rounded dense nucleus with narrow cytoplasm rim
    const bigNucleus = new THREE.Mesh(shared.lobeGeom, nucleusMat);
    bigNucleus.scale.setScalar(2.35);
    bigNucleus.position.set(0.04, 0, 0);
    bigNucleus.userData = { layerKey: subtype, instanceIndex: indexTag };
    group.add(bigNucleus);
  } else if (subtype === "monocyte") {
    // Characteristic kidney-shaped indented nucleus
    const kidney = new THREE.Mesh(shared.kidneyGeom, nucleusMat);
    kidney.rotation.set(0.4, 0.3, -0.6);
    kidney.userData = { layerKey: subtype, instanceIndex: indexTag };
    group.add(kidney);
  } else if (subtype === "eosinophil") {
    // Bilobed spectacle-shaped nucleus
    const l1 = new THREE.Mesh(shared.lobeGeom, nucleusMat);
    l1.scale.setScalar(1.15);
    l1.position.set(-0.2, 0.04, 0);
    const l2 = new THREE.Mesh(shared.lobeGeom, nucleusMat);
    l2.scale.setScalar(1.15);
    l2.position.set(0.2, -0.04, 0);
    const bridge = new THREE.Mesh(shared.bridgeGeom, nucleusMat);
    bridge.rotation.z = Math.PI / 2;
    group.add(l1, l2, bridge);
  } else if (subtype === "basophil") {
    // S-shaped bilobed nucleus partially obscured by dark granules
    const l1 = new THREE.Mesh(shared.lobeGeom, nucleusMat);
    l1.position.set(-0.14, 0.14, 0);
    const l2 = new THREE.Mesh(shared.lobeGeom, nucleusMat);
    l2.position.set(0.14, -0.14, 0);
    group.add(l1, l2);
  }

  // Cytoplasmic granules (prominent in eosinophils & basophils, subtle in neutrophils)
  const granuleCount =
    subtype === "basophil"
      ? 26
      : subtype === "eosinophil"
        ? 22
        : subtype === "neutrophil"
          ? 14
          : 0;

  for (let g = 0; g < granuleCount; g++) {
    const phi = Math.acos(1 - (2 * (g + 0.5)) / granuleCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * g;
    const rad = subtype === "basophil" ? 0.44 : 0.42;
    const gran = new THREE.Mesh(shared.granuleGeom, granuleMat);
    gran.position.set(
      rad * Math.sin(phi) * Math.cos(theta),
      rad * Math.sin(phi) * Math.sin(theta),
      rad * Math.cos(phi)
    );
    if (subtype === "basophil") gran.scale.setScalar(1.3);
    gran.userData = { layerKey: subtype, instanceIndex: indexTag };
    group.add(gran);
  }

  return group;
}
