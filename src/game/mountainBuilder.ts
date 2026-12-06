import * as THREE from 'three';
import { BiomePalette } from '../data/worldStages';

export interface Mountain3DRig {
  rootGroup: THREE.Group;
  horizonGroup: THREE.Group;
  midgroundGroup: THREE.Group;
  applyBiome: (palette: BiomePalette) => void;
  updateParallax: (travelDist: number, roadCurveOffsetX: number, roadYaw: number) => void;
  dispose: () => void;
}

function hash2(x: number, z: number, seed: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/**
 * Ridged Multifractal Noise — produces sharp, dramatic 3D mountain ridges, canyons, and spurs
 * instead of flat cones.
 */
function ridgedFbm(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq, seed + i * 19.3) * 2 - 1;
    let signal = 1.0 - Math.abs(n);
    signal = signal * signal * weight;
    weight = Math.min(1, Math.max(0, signal * 1.8));
    sum += signal * amp;
    freq *= 2.12;
    amp *= 0.48;
  }
  return sum;
}

interface SculptedPeakSpec {
  seed: number;
  radius: number;
  height: number;
  radialSegs: number;
  heightSegs: number;
  style: 'ridged' | 'volcano' | 'pyramid';
}

interface RecolorableMountainMesh {
  mesh: THREE.Mesh;
  maxHeight: number;
  style: 'ridged' | 'volcano' | 'pyramid';
}

/**
 * Builds a true 3D multi-faceted, eroded mountain mesh with ridges, spurs, gullies,
 * and vertex-color attributes (base foliage -> exposed cliff rock -> snow/summit cap).
 */
function buildSculptedMountainGeometry(spec: SculptedPeakSpec): THREE.BufferGeometry {
  if (spec.style === 'pyramid') {
    // Stepped / weathered 3D limestone pyramid with subtle stone block relief
    const geo = new THREE.ConeGeometry(spec.radius, spec.height, 4, 14, false);
    geo.translate(0, spec.height * 0.5, 0);
    geo.rotateY(Math.PI * 0.25);

    const nonIndexed = geo.toNonIndexed();
    geo.dispose();

    const pos = nonIndexed.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const hNorm = Math.max(0, Math.min(1, vy / spec.height));
      // Subtle stepped limestone tiers + desert erosion
      const tierJitter =
        (valueNoise2D(vx * 0.14, vz * 0.14, spec.seed) - 0.5) * 1.2 * (1 - hNorm * 0.6);
      const stepShelf = Math.sin(hNorm * Math.PI * 18) * 0.35 * (1 - hNorm);
      pos.setX(i, vx + tierJitter + (vx >= 0 ? stepShelf : -stepShelf));
      pos.setZ(i, vz + tierJitter + (vz >= 0 ? stepShelf : -stepShelf));
    }
    nonIndexed.computeVertexNormals();
    const colors = new Float32Array(pos.count * 3);
    nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return nonIndexed;
  }

  // Subdivided polar terrain grid for rich 3D ridges, valleys, and sub-peaks
  const radialSegs = spec.radialSegs;
  const rings = spec.heightSegs;
  const positions: number[] = [];
  const indices: number[] = [];

  // Ring 0 is summit center, rings 1..rings radiate outward to mountain foot
  const ringVerts: Array<Array<[number, number, number]>> = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings; // 0 at summit -> 1 at base skirt
    const row: Array<[number, number, number]> = [];
    for (let a = 0; a < radialSegs; a++) {
      const theta = (a / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Angular ridge lobes (5-7 major mountain arêtes / spurs radiating down slopes)
      const spurWave =
        Math.pow(0.5 + 0.5 * Math.cos(theta * 5 + spec.seed * 2.1), 1.6) * 0.28 +
        Math.pow(0.5 + 0.5 * Math.sin(theta * 3 - spec.seed * 1.4), 1.4) * 0.22;

      const footRadius = spec.radius * t * (0.82 + spurWave * (0.45 + 0.55 * t));
      const wx = cosT * footRadius;
      const wz = sinT * footRadius;

      let wy = 0;
      if (spec.style === 'volcano') {
        // Iconic stratovolcano profile (concave parabolic slopes + sunken summit caldera crater)
        const craterRimT = 0.13;
        if (t < craterRimT) {
          const craterDepth = (1 - t / craterRimT) * spec.height * 0.085;
          wy = spec.height * 0.96 - craterDepth;
        } else {
          const slopeT = (t - craterRimT) / (1 - craterRimT);
          const concaveProfile = Math.pow(1 - slopeT, 1.68);
          const gullyNoise =
            ridgedFbm(wx * 0.038, wz * 0.038, spec.seed, 4) *
            spec.height *
            0.16 *
            Math.sin(slopeT * Math.PI);
          wy = spec.height * 0.96 * concaveProfile + gullyNoise;
        }
      } else {
        // Rugged Alpine / Tropical 3D Mountain Massif with sharp arêtes, twin sub-peaks & deep couloirs
        const baseProfile = Math.pow(1 - t, 1.38);
        const ridgeDetail = ridgedFbm(wx * 0.032, wz * 0.032, spec.seed, 4);
        const cragDetail =
          (valueNoise2D(wx * 0.085, wz * 0.085, spec.seed + 91) - 0.45) * 0.22;
        const spurLift = spurWave * Math.sin(t * Math.PI) * 0.42;

        const combined =
          baseProfile * 0.74 +
          ridgeDetail * 0.36 * (1 - t * 0.65) +
          spurLift * (1 - t * 0.35) +
          cragDetail * (1 - t);

        wy = Math.max(0, combined * spec.height);
      }

      // Smoothly ground the outermost skirt below terrain level (-2.2m) so mountains never float
      if (r === rings) {
        wy = -2.4;
      } else if (r === rings - 1) {
        wy = Math.min(wy, spec.height * 0.08);
      }

      row.push([wx, wy, wz]);
    }
    ringVerts.push(row);
  }

  for (let r = 0; r <= rings; r++) {
    for (let a = 0; a < radialSegs; a++) {
      const [vx, vy, vz] = ringVerts[r][a];
      positions.push(vx, vy, vz);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let a = 0; a < radialSegs; a++) {
      const nextA = (a + 1) % radialSegs;
      const i0 = r * radialSegs + a;
      const i1 = r * radialSegs + nextA;
      const i2 = (r + 1) * radialSegs + a;
      const i3 = (r + 1) * radialSegs + nextA;

      indices.push(i0, i2, i1);
      indices.push(i1, i2, i3);
    }
  }

  const indexedGeo = new THREE.BufferGeometry();
  indexedGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexedGeo.setIndex(indices);

  // Convert to crisp non-indexed facets so directional sunlight carves dramatic 3D shadows across every ridge & cliff face!
  const crispGeo = indexedGeo.toNonIndexed();
  indexedGeo.dispose();
  crispGeo.computeVertexNormals();

  const vertCount = crispGeo.attributes.position.count;
  const colors = new Float32Array(vertCount * 3);
  crispGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return crispGeo;
}

const _cBase = new THREE.Color();
const _cRock = new THREE.Color();
const _cCap = new THREE.Color();
const _cOut = new THREE.Color();

/**
 * Paints realistic 3D elevation + slope-based vertex colors onto a sculpted mountain:
 * - Foothills: lush biome forest / desert sandstone
 * - Steep cliff faces (low normal.y): exposed rugged dark granite / volcanic rock
 * - High peaks & gullies above snowLine: glistening snowcap / alpine glacier / sunlit crest
 */
function paintMountainVertexColors(
  entry: RecolorableMountainMesh,
  palette: BiomePalette
): void {
  const geo = entry.mesh.geometry;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const col = geo.attributes.color as THREE.BufferAttribute;

  _cBase.setHex(palette.mountainColor);
  _cRock.setHex(palette.mountainRockColor);
  _cCap.setHex(palette.mountainCapColor);

  const maxH = Math.max(1, entry.maxHeight);
  const snowLine = palette.snowLine;

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ny = Math.abs(norm.getY(i)); // 1 = flat terrace, 0 = vertical cliff wall

    const hNorm = THREE.MathUtils.clamp(vy / maxH, 0, 1);
    const cliffFactor = THREE.MathUtils.clamp((0.76 - ny) * 2.4, 0, 1);

    // Blend base forest/foothill color into exposed rock by elevation & cliff steepness
    const rockMix = THREE.MathUtils.clamp(hNorm * 0.65 + cliffFactor * 0.72, 0, 1);
    _cOut.copy(_cBase).lerp(_cRock, rockMix);

    // Jagged snowline / summit cap with azimuth streaks down gullies
    const gullyStreak = Math.sin(Math.atan2(vz, vx) * 9 + vx * 0.05) * 0.065;
    const localSnowStart = snowLine + gullyStreak + cliffFactor * 0.14;

    if (hNorm > localSnowStart) {
      const snowMix = THREE.MathUtils.smoothstep(
        hNorm,
        localSnowStart,
        Math.min(1, localSnowStart + 0.16)
      );
      _cOut.lerp(_cCap, snowMix);
    }

    // Subtle ambient occlusion darkening in lower valleys
    const ao = 0.78 + 0.22 * Math.min(1, hNorm * 1.8 + ny * 0.35);
    col.setXYZ(i, _cOut.r * ao, _cOut.g * ao, _cOut.b * ao);
  }
  col.needsUpdate = true;
}

export function createMountain3DRig(
  scene: THREE.Scene,
  initialPalette: BiomePalette
): Mountain3DRig {
  const rootGroup = new THREE.Group();
  const horizonGroup = new THREE.Group();
  const midgroundGroup = new THREE.Group();
  rootGroup.add(horizonGroup, midgroundGroup);
  scene.add(rootGroup);

  // Shared vertex-colored PBR material so sunlight + hemisphere sky light sculpt every 3D ridge
  const mountainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.06,
    flatShading: true,
  });

  const standardEntries: RecolorableMountainMesh[] = [];
  const volcanoEntries: RecolorableMountainMesh[] = [];
  const pyramidEntries: RecolorableMountainMesh[] = [];

  // 1. Standard 3D Mountain Range (Alpine / Tropical / Coastal) — Multi-layered horizon massif
  const horizonSpecs = [
    { x: -185, z: -265, radius: 78, height: 82, seed: 11.4 },
    { x: -102, z: -248, radius: 72, height: 96, seed: 23.8 },
    { x: -24, z: -272, radius: 86, height: 118, seed: 37.2 },
    { x: 58, z: -256, radius: 78, height: 104, seed: 51.9 },
    { x: 142, z: -245, radius: 74, height: 88, seed: 68.3 },
    { x: 215, z: -268, radius: 80, height: 76, seed: 83.7 },
  ];

  horizonSpecs.forEach((cfg) => {
    const geo = buildSculptedMountainGeometry({
      seed: cfg.seed,
      radius: cfg.radius,
      height: cfg.height,
      radialSegs: 28,
      heightSegs: 16,
      style: 'ridged',
    });
    const mesh = new THREE.Mesh(geo, mountainMat);
    mesh.position.set(cfg.x, -1.2, cfg.z);
    mesh.receiveShadow = true;
    horizonGroup.add(mesh);
    standardEntries.push({ mesh, maxHeight: cfg.height, style: 'ridged' });
  });

  // 2. Iconic 3D Stratovolcano Centerpiece + Flanking Ridges (for Sakura / Mount Fuji biome!)
  const fujiGeo = buildSculptedMountainGeometry({
    seed: 108.5,
    radius: 118,
    height: 126,
    radialSegs: 36,
    heightSegs: 20,
    style: 'volcano',
  });
  const fujiMesh = new THREE.Mesh(fujiGeo, mountainMat);
  fujiMesh.position.set(12, -1.2, -268);
  horizonGroup.add(fujiMesh);
  volcanoEntries.push({ mesh: fujiMesh, maxHeight: 126, style: 'volcano' });

  const fujiFlanks = [
    { x: -135, z: -242, radius: 68, height: 64, seed: 14.2 },
    { x: 152, z: -238, radius: 66, height: 60, seed: 29.6 },
  ];
  fujiFlanks.forEach((cfg) => {
    const geo = buildSculptedMountainGeometry({
      seed: cfg.seed,
      radius: cfg.radius,
      height: cfg.height,
      radialSegs: 24,
      heightSegs: 14,
      style: 'ridged',
    });
    const mesh = new THREE.Mesh(geo, mountainMat);
    mesh.position.set(cfg.x, -1.2, cfg.z);
    horizonGroup.add(mesh);
    volcanoEntries.push({ mesh, maxHeight: cfg.height, style: 'ridged' });
  });

  // 3. Desert Giza-style 3D Stepped Pyramids & Rocky Desert Mesas
  const pyramidSpecs = [
    { x: -128, z: -238, radius: 52, height: 58, seed: 5.1, style: 'pyramid' as const },
    { x: -32, z: -258, radius: 74, height: 92, seed: 9.4, style: 'pyramid' as const },
    { x: 66, z: -244, radius: 62, height: 76, seed: 15.8, style: 'pyramid' as const },
    { x: 162, z: -252, radius: 68, height: 52, seed: 22.3, style: 'ridged' as const },
  ];
  pyramidSpecs.forEach((cfg) => {
    const geo = buildSculptedMountainGeometry({
      seed: cfg.seed,
      radius: cfg.radius,
      height: cfg.height,
      radialSegs: 22,
      heightSegs: 14,
      style: cfg.style,
    });
    const mesh = new THREE.Mesh(geo, mountainMat);
    mesh.position.set(cfg.x, -1.2, cfg.z);
    horizonGroup.add(mesh);
    pyramidEntries.push({ mesh, maxHeight: cfg.height, style: cfg.style });
  });

  // 4. Streaming Mid-Ground 3D Valley Foothills & Cliffs (pass alongside the highway for true 3D depth parallax!)
  const FOOTHILL_SPAN_Z = 340;
  const foothillDefs = [
    { side: -1, baseX: 74, zOffset: 0, radius: 38, height: 34, seed: 201 },
    { side: 1, baseX: 78, zOffset: 56, radius: 42, height: 38, seed: 213 },
    { side: -1, baseX: 86, zOffset: 112, radius: 46, height: 44, seed: 227 },
    { side: 1, baseX: 82, zOffset: 168, radius: 40, height: 32, seed: 239 },
    { side: -1, baseX: 72, zOffset: 224, radius: 36, height: 30, seed: 251 },
    { side: 1, baseX: 88, zOffset: 280, radius: 45, height: 41, seed: 269 },
  ];

  const foothills: Array<{
    entry: RecolorableMountainMesh;
    side: number;
    baseX: number;
    zOffset: number;
  }> = foothillDefs.map((f) => {
    const geo = buildSculptedMountainGeometry({
      seed: f.seed,
      radius: f.radius,
      height: f.height,
      radialSegs: 20,
      heightSegs: 12,
      style: 'ridged',
    });
    const mesh = new THREE.Mesh(geo, mountainMat);
    midgroundGroup.add(mesh);
    const entry: RecolorableMountainMesh = {
      mesh,
      maxHeight: f.height,
      style: 'ridged',
    };
    return { entry, side: f.side, baseX: f.baseX, zOffset: f.zOffset };
  });

  // 5. Volumetric 3D Cloud Ring Drifting Around High Mountain Summits
  const cloudGeo = new THREE.DodecahedronGeometry(9, 1);
  cloudGeo.scale(2.4, 0.52, 1.25);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.95,
    metalness: 0,
    transparent: true,
    opacity: 0.58,
    flatShading: true,
  });
  const CLOUD_COUNT = 10;
  const cloudsInstanced = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_COUNT);
  cloudsInstanced.frustumCulled = false;
  horizonGroup.add(cloudsInstanced);

  const cloudDummy = new THREE.Object3D();
  const cloudSeeds = Array.from({ length: CLOUD_COUNT }, (_, i) => ({
    baseX: -175 + i * 38,
    y: 44 + ((i * 17) % 26),
    z: -225 - ((i * 23) % 38),
    scale: 0.75 + ((i * 13) % 45) / 100,
    speed: 1.4 + (i % 3) * 0.6,
  }));

  let activePalette = initialPalette;

  const applyBiome = (palette: BiomePalette) => {
    activePalette = palette;
    const usePyramids = palette.hasPyramids;
    const useFuji = Boolean(palette.isVolcanicFuji);

    standardEntries.forEach((e) => {
      e.mesh.visible = !usePyramids && !useFuji;
      if (e.mesh.visible) paintMountainVertexColors(e, palette);
    });

    volcanoEntries.forEach((e) => {
      e.mesh.visible = useFuji;
      if (e.mesh.visible) paintMountainVertexColors(e, palette);
    });

    pyramidEntries.forEach((e) => {
      e.mesh.visible = usePyramids;
      if (e.mesh.visible) paintMountainVertexColors(e, palette);
    });

    foothills.forEach((f) => {
      // Hide right-hand foothills when coastal ocean is on the right
      f.entry.mesh.visible = !(palette.hasOcean && f.side > 0);
      if (f.entry.mesh.visible) {
        paintMountainVertexColors(f.entry, palette);
      }
    });

    // Tint summit clouds subtly with biome sun/sky warmth
    cloudMat.color.setHex(palette.sunColor).lerp(new THREE.Color(0xffffff), 0.65);
    cloudMat.opacity = usePyramids ? 0.25 : 0.62;
  };

  applyBiome(initialPalette);

  const updateParallax = (
    travelDist: number,
    roadCurveOffsetX: number,
    roadYaw: number
  ) => {
    // Distant horizon massif shifts smoothly with road heading & curve for grand parallax
    horizonGroup.position.x = THREE.MathUtils.clamp(
      roadCurveOffsetX * 0.55 + roadYaw * 42,
      -68,
      68
    );

    // Animate summit clouds drifting gently across 3D mountain peaks
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const c = cloudSeeds[i];
      const driftX = ((c.baseX + travelDist * 0.018 * c.speed + 220) % 440) - 220;
      cloudDummy.position.set(driftX, c.y, c.z);
      cloudDummy.scale.setScalar(c.scale);
      cloudDummy.rotation.set(0, i * 0.5, 0);
      cloudDummy.updateMatrix();
      cloudsInstanced.setMatrixAt(i, cloudDummy.matrix);
    }
    cloudsInstanced.instanceMatrix.needsUpdate = true;

    // Stream mid-ground 3D valley foothills past the player at realistic mid-distance speed
    for (let i = 0; i < foothills.length; i++) {
      const fh = foothills[i];
      if (!fh.entry.mesh.visible) continue;
      // Move slower than roadside trees (0.42x travel speed) so they feel massive & genuinely 3D!
      const rawZ =
        ((fh.zOffset + travelDist * 0.42) % FOOTHILL_SPAN_Z) - FOOTHILL_SPAN_Z + 35;
      const curveFollowX = roadCurveOffsetX * Math.min(1, Math.max(0, -rawZ / 240));
      fh.entry.mesh.position.set(
        curveFollowX + fh.side * fh.baseX,
        -1.6,
        rawZ
      );
    }
  };

  const dispose = () => {
    [...standardEntries, ...volcanoEntries, ...pyramidEntries].forEach((e) => {
      e.mesh.geometry.dispose();
    });
    foothills.forEach((f) => f.entry.mesh.geometry.dispose());
    mountainMat.dispose();
    cloudGeo.dispose();
    cloudMat.dispose();
    cloudsInstanced.dispose();
  };

  return {
    rootGroup,
    horizonGroup,
    midgroundGroup,
    applyBiome,
    updateParallax,
    dispose,
  };
}
