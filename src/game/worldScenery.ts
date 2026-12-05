import * as THREE from 'three';
import { BiomePalette } from '../data/worldStages';

export function createAsphaltRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Base dark asphalt
  ctx.fillStyle = '#1e2430';
  ctx.fillRect(0, 0, 512, 1024);

  // Subtle asphalt grain noise
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 1024;
    const v = 26 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 10})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Rumble curbs on far left & right edges
  const curbWidth = 22;
  const stripeH = 64;
  for (let y = 0; y < 1024; y += stripeH) {
    const isRed = (y / stripeH) % 2 === 0;
    ctx.fillStyle = isRed ? '#dc2626' : '#f1f5f9';
    ctx.fillRect(0, y, curbWidth, stripeH);
    ctx.fillRect(512 - curbWidth, y, curbWidth, stripeH);
  }

  // Solid outer shoulder lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(30, 0, 8, 1024);
  ctx.fillRect(512 - 38, 0, 8, 1024);

  // 3-lane highway dashed dividers (2 interior lane lines)
  const lanePositions = [512 * 0.36, 512 * 0.64];
  ctx.fillStyle = '#f8fafc';
  for (let y = 24; y < 1024; y += 128) {
    lanePositions.forEach((lx) => {
      ctx.fillRect(lx - 4, y, 8, 64);
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createGroundTexture(baseColorHex: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const c = new THREE.Color(baseColorHex);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);

  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i++) {
    const delta = Math.floor((Math.random() - 0.5) * 26);
    ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, r + delta))},${Math.max(
      0,
      Math.min(255, g + delta)
    )},${Math.max(0, Math.min(255, b + delta))})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(24, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const ROAD_WIDTH = 13.5;
export const ROAD_LENGTH = 260;
export const ROAD_SEGMENTS = 52;

const ROAD_Z_MAX = 20;
const TABLE_STEP = 5;
const TABLE_COUNT = 57; // spans z from +20 down to -260
const ORIGIN_IDX = 4; // z = 20 - 4*5 = 0

export interface RoadSample {
  x: number;
  y: number;
  yaw: number;
}

export function sampleCurvatureAtProgress(curvatures: number[], progress01: number): number {
  if (curvatures.length === 0) return 0;
  if (curvatures.length === 1) return curvatures[0];
  const p = Math.max(0, Math.min(1, progress01));
  const idxF = p * (curvatures.length - 1);
  const i0 = Math.floor(idxF);
  const i1 = Math.min(curvatures.length - 1, i0 + 1);
  const frac = idxF - i0;
  return curvatures[i0] + (curvatures[i1] - curvatures[i0]) * frac;
}

export function sampleHeadingAtProgress(headingsRad: number[], progress01: number): number {
  if (headingsRad.length === 0) return 0;
  if (headingsRad.length === 1) return headingsRad[0];
  const p = Math.max(0, Math.min(1, progress01));
  const idxF = p * (headingsRad.length - 1);
  const i0 = Math.floor(idxF);
  const i1 = Math.min(headingsRad.length - 1, i0 + 1);
  const frac = idxF - i0;
  return headingsRad[i0] + (headingsRad[i1] - headingsRad[i0]) * frac;
}

export interface SceneryRig {
  roadMesh: THREE.Mesh;
  groundMesh: THREE.Mesh;
  oceanMesh: THREE.Mesh;
  roadTexture: THREE.CanvasTexture;
  treesInstanced: THREE.InstancedMesh;
  trunksInstanced: THREE.InstancedMesh;
  postsInstanced: THREE.InstancedMesh;
  chevronsInstanced: THREE.InstancedMesh;
  mountainsGroup: THREE.Group;
  applyBiome: (palette: BiomePalette) => void;
  sampleRoad: (z: number, out: RoadSample) => void;
  updateRibbonAndScenery: (
    travelDist: number,
    curvatures: number[],
    headingsRad: number[],
    progress01: number,
    legSimMeters: number,
    hillAmp: number,
    hillPhase: number
  ) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _roadTmp: RoadSample = { x: 0, y: 0, yaw: 0 };

export function createWorldScenery(
  scene: THREE.Scene,
  initialPalette: BiomePalette,
  maxAnisotropy: number
): SceneryRig {
  // 1. Deformable 3D Road Ribbon (z from +18 behind camera down to -242 ahead)
  const roadGeo = new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_LENGTH, 1, ROAD_SEGMENTS);
  roadGeo.rotateX(-Math.PI / 2);
  // Shift so z spans [+18, -242]
  roadGeo.translate(0, 0, -ROAD_LENGTH / 2 + 18);

  const roadTexture = createAsphaltRoadTexture(maxAnisotropy);
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTexture,
    roughness: 0.72,
    metalness: 0.08,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // 2. Expansive Ground Terrain Plane (sits at y = -0.06 below road so zero Z-fighting)
  const groundGeo = new THREE.PlaneGeometry(520, 420, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundTex = createGroundTexture(initialPalette.groundColor);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.94,
    metalness: 0.02,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(0, -0.18, -110);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // 3. Coastal Ocean Plane (visible in coastal biome)
  const oceanGeo = new THREE.PlaneGeometry(300, 420);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e4d7a,
    roughness: 0.16,
    metalness: 0.25,
    clearcoat: 0.9,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(162, -0.12, -110);
  oceanMesh.visible = initialPalette.hasOcean;
  scene.add(oceanMesh);

  // 4. Instanced Roadside Foliage (60 trees/palms along left & right edges)
  const TREE_COUNT = 64;
  const crownGeo = new THREE.ConeGeometry(1.75, 4.4, 7);
  crownGeo.translate(0, 3.7, 0);
  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
  });
  const treesInstanced = new THREE.InstancedMesh(crownGeo, crownMat, TREE_COUNT);
  treesInstanced.castShadow = true;
  treesInstanced.frustumCulled = false;

  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 2.2, 6);
  trunkGeo.translate(0, 1.1, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x5c4033,
    roughness: 0.92,
  });
  const trunksInstanced = new THREE.InstancedMesh(trunkGeo, trunkMat, TREE_COUNT);
  trunksInstanced.frustumCulled = false;

  // Deterministic per-tree offsets & scale variation
  const treeSeeds = Array.from({ length: TREE_COUNT }, (_, i) => ({
    side: i % 2 === 0 ? -1 : 1,
    lateralOffset: 10.5 + ((i * 37) % 28),
    scale: 0.82 + ((i * 19) % 35) / 100,
    zSpacing: (ROAD_LENGTH / TREE_COUNT) * i,
    tintShift: ((i * 13) % 20) / 100 - 0.1,
  }));

  scene.add(treesInstanced, trunksInstanced);

  // 5. Instanced Roadside Reflector Posts (44 posts along road curbs)
  const POST_COUNT = 44;
  const postGeo = new THREE.BoxGeometry(0.16, 0.95, 0.16);
  postGeo.translate(0, 0.475, 0);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.45,
    roughness: 0.4,
  });
  const postsInstanced = new THREE.InstancedMesh(postGeo, postMat, POST_COUNT);
  postsInstanced.frustumCulled = false;
  scene.add(postsInstanced);

  // 5B. Instanced Curve Chevron Warning Signs (placed automatically on the outside of sharp bends!)
  const CHEVRON_COUNT = 16;
  const chevronCanvas = document.createElement('canvas');
  chevronCanvas.width = 128;
  chevronCanvas.height = 128;
  const cCtx = chevronCanvas.getContext('2d')!;
  cCtx.fillStyle = '#f59e0b';
  cCtx.fillRect(0, 0, 128, 128);
  cCtx.fillStyle = '#0f172a';
  cCtx.beginPath();
  cCtx.moveTo(34, 18);
  cCtx.lineTo(84, 64);
  cCtx.lineTo(34, 110);
  cCtx.lineTo(58, 110);
  cCtx.lineTo(106, 64);
  cCtx.lineTo(58, 18);
  cCtx.closePath();
  cCtx.fill();
  const chevronTex = new THREE.CanvasTexture(chevronCanvas);
  chevronTex.colorSpace = THREE.SRGBColorSpace;

  const chevronGeo = new THREE.BoxGeometry(0.95, 0.95, 0.08);
  chevronGeo.translate(0, 1.45, 0);
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    emissive: 0xf59e0b,
    emissiveMap: chevronTex,
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });
  const chevronsInstanced = new THREE.InstancedMesh(chevronGeo, chevronMat, CHEVRON_COUNT);
  chevronsInstanced.frustumCulled = false;
  scene.add(chevronsInstanced);

  // 6. Horizon Mountains / Landmarks Group
  const mountainsGroup = new THREE.Group();
  const peakGeo = new THREE.ConeGeometry(34, 48, 5);
  const peakMat = new THREE.MeshStandardMaterial({
    color: initialPalette.mountainColor,
    roughness: 0.92,
    flatShading: true,
  });

  const peakConfigs = [
    { x: -95, z: -215, s: 1.35 },
    { x: -40, z: -230, s: 1.05 },
    { x: 25, z: -238, s: 1.5 },
    { x: 88, z: -220, s: 1.2 },
    { x: 145, z: -210, s: 0.95 },
  ];
  peakConfigs.forEach((p) => {
    const m = new THREE.Mesh(peakGeo, peakMat);
    m.position.set(p.x, (48 * p.s) / 2 - 2, p.z);
    m.scale.setScalar(p.s);
    m.rotation.y = p.x * 0.05;
    mountainsGroup.add(m);
  });
  scene.add(mountainsGroup);

  let activePalette = initialPalette;

  const applyBiome = (palette: BiomePalette) => {
    activePalette = palette;
    scene.background = new THREE.Color(palette.skyColor);
    scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);

    // Refresh ground texture color
    const newGroundTex = createGroundTexture(palette.groundColor);
    groundMat.map?.dispose();
    groundMat.map = newGroundTex;
    groundMat.needsUpdate = true;

    oceanMesh.visible = palette.hasOcean;
    peakMat.color.setHex(palette.mountainColor);

    // Update tree tint colors across primary/secondary palette
    for (let i = 0; i < TREE_COUNT; i++) {
      const baseHex = i % 3 === 0 ? palette.foliageSecondary : palette.foliagePrimary;
      _color.setHex(baseHex);
      _color.offsetHSL(0, 0, treeSeeds[i].tintShift * 0.4);
      treesInstanced.setColorAt(i, _color);
    }
    if (treesInstanced.instanceColor) {
      treesInstanced.instanceColor.needsUpdate = true;
    }

    // In desert biome make peaks pyramid-shaped 4-sided
    mountainsGroup.children.forEach((child, idx) => {
      const mesh = child as THREE.Mesh;
      mesh.rotation.y = palette.hasPyramids ? Math.PI / 4 : idx * 0.6;
    });
  };

  applyBiome(initialPalette);

  const posAttr = roadGeo.attributes.position as THREE.BufferAttribute;
  // Store base Z positions for each vertex once
  const baseZ = new Float32Array(posAttr.count);
  const baseX = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    baseX[i] = posAttr.getX(i);
    baseZ[i] = posAttr.getZ(i);
  }

  // Pre-allocated lookup tables along road Z [+20 .. -260] (zero GC)
  const tableX = new Float32Array(TABLE_COUNT);
  const tableY = new Float32Array(TABLE_COUNT);
  const tableYaw = new Float32Array(TABLE_COUNT);

  const sampleRoad = (z: number, out: RoadSample) => {
    const fIdx = (ROAD_Z_MAX - z) / TABLE_STEP;
    const i0 = Math.max(0, Math.min(TABLE_COUNT - 2, Math.floor(fIdx)));
    const frac = Math.max(0, Math.min(1, fIdx - i0));
    out.x = tableX[i0] + (tableX[i0 + 1] - tableX[i0]) * frac;
    out.y = tableY[i0] + (tableY[i0 + 1] - tableY[i0]) * frac;
    out.yaw = tableYaw[i0] + (tableYaw[i0 + 1] - tableYaw[i0]) * frac;
  };

  const updateRibbonAndScenery = (
    travelDist: number,
    curvatures: number[],
    headingsRad: number[],
    progress01: number,
    legSimMeters: number,
    hillAmp: number,
    hillPhase: number
  ) => {
    // Scroll asphalt texture UV smoothly with travel distance
    roadTexture.offset.y = -(travelDist * 0.065) % 1;
    groundTex.offset.y = -(travelDist * 0.025) % 1;

    // Integrate upcoming route geometry along the 3D road ribbon (z = 0 ahead to -260)
    // Uses direct map heading differences blended with local curvature so every bend on the
    // mini-map matches 1:1 in direction (left/right), timing, and turn sharpness on the 3D road!
    const safeLegM = Math.max(400, legSimMeters);
    const h0 = sampleHeadingAtProgress(headingsRad, progress01);

    tableX[ORIGIN_IDX] = 0;
    tableY[ORIGIN_IDX] = 0;
    tableYaw[ORIGIN_IDX] = 0;

    let theta = 0;
    let x = 0;
    for (let idx = ORIGIN_IDX + 1; idx < TABLE_COUNT; idx++) {
      const distMid = (idx - ORIGIN_IDX - 0.5) * TABLE_STEP;
      const pAhead = Math.min(1, Math.max(0, progress01 + distMid / safeLegM));
      const k = sampleCurvatureAtProgress(curvatures, pAhead);

      if (headingsRad.length >= 4) {
        // True geographic heading delta relative to player's current map tangent
        const rawDelta = sampleHeadingAtProgress(headingsRad, pAhead) - h0;
        const targetTheta = THREE.MathUtils.clamp(
          rawDelta * 0.85 + k * 0.38,
          -0.78,
          0.78
        );
        theta = THREE.MathUtils.lerp(theta, targetTheta, 0.42);
      } else {
        theta = THREE.MathUtils.clamp(theta + k * 0.0095 * TABLE_STEP, -0.78, 0.78);
      }
      x += Math.sin(theta) * TABLE_STEP;

      const dist = (idx - ORIGIN_IDX) * TABLE_STEP;
      const ramp = 1 - Math.exp(-dist * 0.025);
      const y = (Math.sin(dist * 0.035 + hillPhase) - Math.sin(hillPhase)) * hillAmp * ramp;

      tableX[idx] = x;
      tableY[idx] = y;
      tableYaw[idx] = -theta;
    }

    // Integrate smoothly behind car (z = +5 .. +20)
    let thetaBack = 0;
    let xBack = 0;
    for (let idx = ORIGIN_IDX - 1; idx >= 0; idx--) {
      const distBack = (ORIGIN_IDX - idx - 0.5) * TABLE_STEP;
      const pBehind = Math.min(1, Math.max(0, progress01 - distBack / safeLegM));
      const k = sampleCurvatureAtProgress(curvatures, pBehind);

      if (headingsRad.length >= 4) {
        const rawDeltaBack = sampleHeadingAtProgress(headingsRad, pBehind) - h0;
        thetaBack = THREE.MathUtils.clamp(rawDeltaBack * 0.85, -0.45, 0.45);
      } else {
        thetaBack = THREE.MathUtils.clamp(thetaBack - k * 0.0095 * TABLE_STEP, -0.45, 0.45);
      }
      xBack -= Math.sin(thetaBack) * TABLE_STEP;

      tableX[idx] = xBack;
      tableY[idx] = 0;
      tableYaw[idx] = -thetaBack;
    }

    // Deform road ribbon vertices in-place (zero GC)
    for (let i = 0; i < posAttr.count; i++) {
      sampleRoad(baseZ[i], _roadTmp);
      posAttr.setX(i, baseX[i] + _roadTmp.x);
      posAttr.setY(i, _roadTmp.y);
    }
    posAttr.needsUpdate = true;
    roadGeo.computeVertexNormals();

    // Update instanced trees wrapping seamlessly every ROAD_LENGTH
    for (let i = 0; i < TREE_COUNT; i++) {
      const seed = treeSeeds[i];
      // Skip right-side trees if coastal ocean is on the right
      const side = activePalette.hasOcean && seed.side > 0 ? -1 : seed.side;
      const rawZ = ((seed.zSpacing + travelDist) % ROAD_LENGTH) - ROAD_LENGTH + 18;
      sampleRoad(rawZ, _roadTmp);
      const px = _roadTmp.x + side * seed.lateralOffset;

      _dummy.position.set(px, _roadTmp.y - 0.12, rawZ);
      _dummy.scale.setScalar(seed.scale);
      _dummy.rotation.set(0, i * 0.7, 0);
      _dummy.updateMatrix();
      treesInstanced.setMatrixAt(i, _dummy.matrix);
      trunksInstanced.setMatrixAt(i, _dummy.matrix);
    }
    treesInstanced.instanceMatrix.needsUpdate = true;
    trunksInstanced.instanceMatrix.needsUpdate = true;

    // Update roadside reflector posts
    const postStep = ROAD_LENGTH / (POST_COUNT / 2);
    for (let i = 0; i < POST_COUNT; i++) {
      const pairIdx = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const rawZ = ((pairIdx * postStep + travelDist) % ROAD_LENGTH) - ROAD_LENGTH + 18;
      sampleRoad(rawZ, _roadTmp);
      _dummy.position.set(_roadTmp.x + side * (ROAD_WIDTH / 2 + 0.35), _roadTmp.y, rawZ);
      _dummy.scale.setScalar(1);
      _dummy.rotation.set(0, _roadTmp.yaw, 0);
      _dummy.updateMatrix();
      postsInstanced.setMatrixAt(i, _dummy.matrix);
    }
    postsInstanced.instanceMatrix.needsUpdate = true;

    // Place Curve Chevron Warning Signs automatically on the outer shoulder of upcoming bends!
    const chevronSpacing = ROAD_LENGTH / CHEVRON_COUNT;
    for (let i = 0; i < CHEVRON_COUNT; i++) {
      const rawZ = ((i * chevronSpacing + travelDist) % ROAD_LENGTH) - ROAD_LENGTH + 18;
      const distAhead = Math.max(0, -rawZ);
      const pAtSign = Math.min(1, Math.max(0, progress01 + distAhead / safeLegM));
      const localK = sampleCurvatureAtProgress(curvatures, pAtSign);

      if (Math.abs(localK) > 0.22 && rawZ < 8) {
        // Right turn (+localK) -> outer edge is LEFT (-1); Left turn (-localK) -> outer edge is RIGHT (+1)
        const outerSide = localK > 0 ? -1 : 1;
        sampleRoad(rawZ, _roadTmp);
        _dummy.position.set(
          _roadTmp.x + outerSide * (ROAD_WIDTH / 2 + 1.05),
          _roadTmp.y,
          rawZ
        );
        // Flip X scale when pointing left (-localK) since canvas chevron arrow points right by default
        _dummy.scale.set(localK > 0 ? 1 : -1, 1, 1);
        _dummy.rotation.set(0, _roadTmp.yaw, 0);
      } else {
        _dummy.position.set(0, -20, 0);
        _dummy.scale.set(0, 0, 0);
      }
      _dummy.updateMatrix();
      chevronsInstanced.setMatrixAt(i, _dummy.matrix);
    }
    chevronsInstanced.instanceMatrix.needsUpdate = true;

    // Gently shift mountain parallax with distant road curve
    mountainsGroup.position.x = THREE.MathUtils.clamp(tableX[TABLE_COUNT - 1] * 0.45, -45, 45);
  };

  const dispose = () => {
    roadGeo.dispose();
    roadMat.dispose();
    roadTexture.dispose();
    groundGeo.dispose();
    groundMat.dispose();
    groundTex.dispose();
    oceanGeo.dispose();
    oceanMat.dispose();
    crownGeo.dispose();
    crownMat.dispose();
    trunkGeo.dispose();
    trunkMat.dispose();
    postGeo.dispose();
    postMat.dispose();
    chevronGeo.dispose();
    chevronMat.dispose();
    chevronTex.dispose();
    chevronsInstanced.dispose();
    peakGeo.dispose();
    peakMat.dispose();
  };

  return {
    roadMesh,
    groundMesh,
    oceanMesh,
    roadTexture,
    treesInstanced,
    trunksInstanced,
    postsInstanced,
    chevronsInstanced,
    mountainsGroup,
    applyBiome,
    sampleRoad,
    updateRibbonAndScenery,
    dispose,
  };
}
