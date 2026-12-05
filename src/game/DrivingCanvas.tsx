import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BIOME_PALETTES,
  BiomeId,
  CarFinish,
} from '../data/worldStages';
import {
  createContactShadowTexture,
  createGrandTourerCar,
  createTrafficVehicle,
  PlayerCarRig,
} from './carBuilder';
import {
  createWorldScenery,
  ROAD_WIDTH,
  RoadSample,
  sampleCurvatureAtProgress,
  SceneryRig,
} from './worldScenery';
import { drivingAudio } from '../audio/drivingAudio';

export type GameModeState =
  | 'TITLE_MENU'
  | 'PLAYING'
  | 'PAUSED'
  | 'LEG_COMPLETE'
  | 'TOUR_COMPLETE'
  | 'GAME_OVER';

export type CameraViewMode = 'chase' | 'hood';

export interface TouchControlState {
  left: boolean;
  right: boolean;
  steerAxis: number | null;
  throttle: boolean;
  brake: boolean;
  boost: boolean;
}

export interface DrivingTelemetry {
  speedKmh: number;
  gear: number;
  progress01: number;
  lateralOffsetNormalized: number;
  fuel: number;
  nitro: number;
  integrity: number;
  score: number;
  nearMisses: number;
  isBoosting: boolean;
  steerNormalized: number;
  impactFlash: number;
  eventBanner: string | null;
}

interface DrivingCanvasProps {
  gameState: GameModeState;
  biome: BiomeId;
  carFinish: CarFinish;
  cameraMode: CameraViewMode;
  routeCurvatures: number[];
  routeHeadingsRad: number[];
  legSimulationMeters: number;
  runSessionKey: number;
  touchControlsRef: React.MutableRefObject<TouchControlState>;
  onTelemetry: (telemetry: DrivingTelemetry) => void;
  onLegComplete: (finalScore: number, nearMisses: number) => void;
  onGameOver: (reason: 'fuel' | 'damage', finalScore: number) => void;
  onWebGlError?: () => void;
}

interface TrafficUnit {
  mesh: THREE.Group;
  tailMat: THREE.MeshStandardMaterial;
  colorHex: number;
  laneX: number;
  z: number;
  speedMs: number;
  nearMissed: boolean;
  hitCooldown: number;
  crashed: boolean;
  crashTimer: number;
  vx: number;
  forwardSurge: number;
  rotY: number;
  angularVelY: number;
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
  bounceY: number;
  bounceVy: number;
  smokeAccum: number;
}

interface PickupUnit {
  mesh: THREE.Group;
  laneX: number;
  z: number;
  kind: 'fuel' | 'nitro';
}

const LANE_CENTERS = [-4.1, 0, 4.1];
const TRAFFIC_COLORS = [0x334155, 0x0f766e, 0xca8a04, 0x475569, 0x7c2d12, 0x1e40af, 0x64748b];

// Reusable math helpers outside render loop (zero GC)
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _chasePos = new THREE.Vector3();
const _hoodPos = new THREE.Vector3();
const _chaseLook = new THREE.Vector3();
const _hoodLook = new THREE.Vector3();
const _debrisDummy = new THREE.Object3D();
const _smokeDummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _roadSample: RoadSample = { x: 0, y: 0, yaw: 0 };
const _roadLookChase: RoadSample = { x: 0, y: 0, yaw: 0 };
const _roadLookHood: RoadSample = { x: 0, y: 0, yaw: 0 };
const _titleCurvatures = [0.06];
const _titleHeadings = [0];

export const DrivingCanvas: React.FC<DrivingCanvasProps> = ({
  gameState,
  biome,
  carFinish,
  cameraMode,
  routeCurvatures,
  routeHeadingsRad,
  legSimulationMeters,
  runSessionKey,
  touchControlsRef,
  onTelemetry,
  onLegComplete,
  onGameOver,
  onWebGlError,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Refs bridging React props to the isolated 60fps Three.js loop
  const gameStateRef = useRef<GameModeState>(gameState);
  const biomeRef = useRef<BiomeId>(biome);
  const carFinishRef = useRef<CarFinish>(carFinish);
  const cameraModeRef = useRef<CameraViewMode>(cameraMode);
  const routeCurvaturesRef = useRef<number[]>(routeCurvatures);
  const routeHeadingsRadRef = useRef<number[]>(routeHeadingsRad);
  const legMetersRef = useRef<number>(legSimulationMeters);
  const callbacksRef = useRef({ onTelemetry, onLegComplete, onGameOver, onWebGlError });

  const carRigRef = useRef<PlayerCarRig | null>(null);
  const sceneryRigRef = useRef<SceneryRig | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);

  // Simulation state ref (reset on runSessionKey change)
  const simRef = useRef({
    travelDist: 0,
    speedMs: 0,
    playerX: 0,
    steerAngle: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    fuel: 100,
    nitro: 65,
    integrity: 100,
    score: 0,
    nearMisses: 0,
    curvature: 0,
    hillPhase: 0,
    hitstopRemaining: 0,
    shakeIntensity: 0,
    knockbackVx: 0,
    impactYaw: 0,
    impactYawVel: 0,
    bounceY: 0,
    bounceVy: 0,
    impactPitch: 0,
    impactPitchVel: 0,
    impactRoll: 0,
    impactRollVel: 0,
    impactFlash: 0,
    camPunchZ: 0,
    camFovPunch: 0,
    headlightFlicker: 0,
    damageSmokeAccum: 0,
    fatalCrashTimer: 0,
    lastScrapeSoundTime: -10,
    eventBanner: null as string | null,
    eventTimer: 0,
    lastHudEmit: 0,
    finishedTriggered: false,
    showcaseAngle: 0.4,
    cameraBlend: 0,
    camLookX: 0,
    camLookY: 1.15,
    camLookZ: -14,
  });

  const resetEntitiesRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    gameStateRef.current = gameState;
    if (gameState !== 'PLAYING') {
      drivingAudio.updateEngine(0, false, false, false);
    }
  }, [gameState]);

  useEffect(() => {
    biomeRef.current = biome;
    const palette = BIOME_PALETTES[biome];
    if (sceneryRigRef.current) {
      sceneryRigRef.current.applyBiome(palette);
    }
    if (hemiLightRef.current) {
      hemiLightRef.current.color.setHex(palette.hemiSky);
      hemiLightRef.current.groundColor.setHex(palette.hemiGround);
    }
    if (dirLightRef.current) {
      dirLightRef.current.color.setHex(palette.sunColor);
      dirLightRef.current.intensity = palette.sunIntensity;
    }
  }, [biome]);

  useEffect(() => {
    carFinishRef.current = carFinish;
    carRigRef.current?.updateFinish(carFinish);
  }, [carFinish]);

  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);

  useEffect(() => {
    routeCurvaturesRef.current = routeCurvatures;
  }, [routeCurvatures]);

  useEffect(() => {
    routeHeadingsRadRef.current = routeHeadingsRad;
  }, [routeHeadingsRad]);

  useEffect(() => {
    legMetersRef.current = legSimulationMeters;
  }, [legSimulationMeters]);

  useEffect(() => {
    callbacksRef.current = { onTelemetry, onLegComplete, onGameOver, onWebGlError };
  }, [onTelemetry, onLegComplete, onGameOver, onWebGlError]);

  // Reset simulation cleanly when starting a new run or leg
  useEffect(() => {
    const s = simRef.current;
    s.travelDist = 0;
    s.speedMs = 0;
    s.playerX = 0;
    s.steerAngle = 0;
    s.bodyRoll = 0;
    s.bodyPitch = 0;
    s.fuel = 100;
    s.nitro = 65;
    s.integrity = 100;
    s.score = 0;
    s.nearMisses = 0;
    s.curvature = 0;
    s.hillPhase = 0;
    s.hitstopRemaining = 0;
    s.shakeIntensity = 0;
    s.knockbackVx = 0;
    s.impactYaw = 0;
    s.impactYawVel = 0;
    s.bounceY = 0;
    s.bounceVy = 0;
    s.impactPitch = 0;
    s.impactPitchVel = 0;
    s.impactRoll = 0;
    s.impactRollVel = 0;
    s.impactFlash = 0;
    s.camPunchZ = 0;
    s.camFovPunch = 0;
    s.headlightFlicker = 0;
    s.damageSmokeAccum = 0;
    s.fatalCrashTimer = 0;
    s.lastScrapeSoundTime = -10;
    s.eventBanner = null;
    s.eventTimer = 0;
    s.finishedTriggered = false;
    s.cameraBlend = cameraModeRef.current === 'hood' ? 1 : 0;
    s.camLookX = 0;
    s.camLookY = 1.15;
    s.camLookZ = cameraModeRef.current === 'hood' ? -35 : -14;
    resetEntitiesRef.current?.();
  }, [runSessionKey]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Probe Software WebGL (SwiftShader / llvmpipe / WARP)
    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      callbacksRef.current.onWebGlError?.();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      callbacksRef.current.onWebGlError?.();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    // 2. Scene, Camera, Environment Map
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      60,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.2,
      450
    );

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3. Three-Point / Outdoor Lighting Rig
    const initPalette = BIOME_PALETTES[biomeRef.current];
    const hemiLight = new THREE.HemisphereLight(
      initPalette.hemiSky,
      initPalette.hemiGround,
      0.85
    );
    hemiLight.position.set(0, 50, 0);
    scene.add(hemiLight);
    hemiLightRef.current = hemiLight;

    const dirLight = new THREE.DirectionalLight(initPalette.sunColor, initPalette.sunIntensity);
    dirLight.position.set(28, 42, 24);
    dirLight.castShadow = !isSoftwareGl;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 140;
    const d = 26;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.normalBias = 0.02;
    scene.add(dirLight);
    hemiLightRef.current = hemiLight;
    dirLightRef.current = dirLight;

    // 4. Build Scenery & Player Grand Tourer Car
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const sceneryRig = createWorldScenery(scene, initPalette, maxAnisotropy);
    sceneryRigRef.current = sceneryRig;

    const shadowTexture = createContactShadowTexture();
    const carRig = createGrandTourerCar(carFinishRef.current, shadowTexture, isSoftwareGl);
    scene.add(carRig.group);
    carRigRef.current = carRig;

    // 5. Traffic Pool (7 composite vehicles with crash kinematics)
    const trafficPool: TrafficUnit[] = TRAFFIC_COLORS.map((col, idx) => {
      const rig = createTrafficVehicle(col, idx % 3 === 0, shadowTexture);
      scene.add(rig.group);
      return {
        mesh: rig.group,
        tailMat: rig.tailMat,
        colorHex: rig.colorHex,
        laneX: LANE_CENTERS[idx % 3],
        z: -55 - idx * 34,
        speedMs: 18 + (idx % 4) * 3.5,
        nearMissed: false,
        hitCooldown: 0,
        crashed: false,
        crashTimer: 0,
        vx: 0,
        forwardSurge: 0,
        rotY: 0,
        angularVelY: 0,
        pitch: 0,
        pitchVel: 0,
        roll: 0,
        rollVel: 0,
        bounceY: 0,
        bounceVy: 0,
        smokeAccum: 0,
      };
    });

    // 6. Pickups Pool (4 glowing Fuel & Nitro orbs)
    const pickupGeo = new THREE.OctahedronGeometry(0.65, 0);
    const ringGeo = new THREE.TorusGeometry(0.9, 0.06, 8, 24);
    ringGeo.rotateX(Math.PI / 2);
    const fuelMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    const nitroMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    const pickupPool: PickupUnit[] = Array.from({ length: 4 }, (_, idx) => {
      const kind: 'fuel' | 'nitro' = idx % 2 === 0 ? 'fuel' : 'nitro';
      const g = new THREE.Group();
      const core = new THREE.Mesh(pickupGeo, kind === 'fuel' ? fuelMat : nitroMat);
      core.position.y = 1.05;
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.25;
      g.add(core, ring);
      scene.add(g);
      return {
        mesh: g,
        laneX: LANE_CENTERS[(idx + 1) % 3],
        z: -48 - idx * 62,
        kind,
      };
    });

    // 7A. Pooled Spark Particles for collisions & barrier scrapes
    const SPARK_COUNT = 48;
    const sparkPositions = new Float32Array(SPARK_COUNT * 3);
    const sparkVelocities = Array.from({ length: SPARK_COUNT }, () => new THREE.Vector3());
    const sparkLives = new Float32Array(SPARK_COUNT);
    let sparkCursor = 0;
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xfbbf24,
      size: 0.34,
      transparent: true,
      opacity: 0,
    });
    const sparksPoints = new THREE.Points(sparkGeo, sparkMat);
    sparksPoints.frustumCulled = false;
    scene.add(sparksPoints);

    const triggerSparks = (
      originX: number,
      originY: number,
      originZ: number,
      spreadX: number,
      count: number,
      intensity: number
    ) => {
      for (let i = 0; i < count; i++) {
        const idx = sparkCursor;
        sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
        sparkLives[idx] = 0.32 + Math.random() * 0.28;
        sparkPositions[idx * 3] = originX + (Math.random() - 0.5) * 0.7;
        sparkPositions[idx * 3 + 1] = originY + Math.random() * 0.45;
        sparkPositions[idx * 3 + 2] = originZ + (Math.random() - 0.5) * 0.7;
        sparkVelocities[idx].set(
          (Math.random() - 0.5) * spreadX * intensity,
          (2.5 + Math.random() * 7.5) * intensity,
          (Math.random() - 0.3) * 14 * intensity
        );
      }
      sparkGeo.attributes.position.needsUpdate = true;
    };

    // 7B. Pooled 3D Debris Shards (InstancedMesh: bumpers, metal panels, tail-light lenses)
    const DEBRIS_COUNT = 28;
    const debrisGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.45,
      roughness: 0.38,
    });
    const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_COUNT);
    debrisMesh.frustumCulled = false;
    scene.add(debrisMesh);

    const debrisPos = Array.from({ length: DEBRIS_COUNT }, () => new THREE.Vector3());
    const debrisVel = Array.from({ length: DEBRIS_COUNT }, () => new THREE.Vector3());
    const debrisRot = Array.from({ length: DEBRIS_COUNT }, () => new THREE.Vector3());
    const debrisAngVel = Array.from({ length: DEBRIS_COUNT }, () => new THREE.Vector3());
    const debrisScale = Array.from({ length: DEBRIS_COUNT }, () => new THREE.Vector3(1, 1, 1));
    const debrisLife = new Float32Array(DEBRIS_COUNT);
    let debrisCursor = 0;

    for (let i = 0; i < DEBRIS_COUNT; i++) {
      _debrisDummy.scale.set(0, 0, 0);
      _debrisDummy.updateMatrix();
      debrisMesh.setMatrixAt(i, _debrisDummy.matrix);
      debrisMesh.setColorAt(i, _tmpColor.setHex(0x1e293b));
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;

    const triggerDebris = (
      originX: number,
      originZ: number,
      trafficColorHex: number,
      playerColorHex: string,
      pushDir: number,
      intensity: number
    ) => {
      const count = 16;
      const playerHexNum = parseInt(playerColorHex.replace('#', ''), 16) || 0xef4444;
      for (let i = 0; i < count; i++) {
        const idx = debrisCursor;
        debrisCursor = (debrisCursor + 1) % DEBRIS_COUNT;
        debrisLife[idx] = 0.85 + Math.random() * 0.55;
        debrisPos[idx].set(
          originX + (Math.random() - 0.5) * 0.9,
          0.55 + Math.random() * 0.55,
          originZ + (Math.random() - 0.5) * 1.1
        );
        debrisVel[idx].set(
          pushDir * (2 + Math.random() * 6) + (Math.random() - 0.5) * 9 * intensity,
          (4.5 + Math.random() * 7.5) * intensity,
          (Math.random() - 0.2) * 12 * intensity
        );
        debrisRot[idx].set(
          Math.random() * Math.PI,
          Math.random() * Math.PI,
          Math.random() * Math.PI
        );
        debrisAngVel[idx].set(
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18
        );
        debrisScale[idx].set(
          0.8 + Math.random() * 1.4,
          0.25 + Math.random() * 0.45,
          0.7 + Math.random() * 1.2
        );

        const colorPick = i % 5;
        if (colorPick === 0) _tmpColor.setHex(trafficColorHex);
        else if (colorPick === 1) _tmpColor.setHex(playerHexNum);
        else if (colorPick === 2) _tmpColor.setHex(0x1e293b);
        else if (colorPick === 3) _tmpColor.setHex(0xcbd5e1);
        else _tmpColor.setHex(0xef4444);
        debrisMesh.setColorAt(idx, _tmpColor);
      }
      if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
    };

    // 7C. Pooled Volumetric Smoke Puffs (InstancedMesh: tire skid + engine damage smoke)
    const SMOKE_COUNT = 36;
    const smokeGeo = new THREE.IcosahedronGeometry(0.34, 1);
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_COUNT);
    smokeMesh.frustumCulled = false;
    scene.add(smokeMesh);

    const smokePos = Array.from({ length: SMOKE_COUNT }, () => new THREE.Vector3());
    const smokeVel = Array.from({ length: SMOKE_COUNT }, () => new THREE.Vector3());
    const smokeLife = new Float32Array(SMOKE_COUNT);
    const smokeMaxLife = new Float32Array(SMOKE_COUNT);
    const smokeBaseScale = new Float32Array(SMOKE_COUNT);
    let smokeCursor = 0;

    for (let i = 0; i < SMOKE_COUNT; i++) {
      _smokeDummy.scale.set(0, 0, 0);
      _smokeDummy.updateMatrix();
      smokeMesh.setMatrixAt(i, _smokeDummy.matrix);
      smokeMesh.setColorAt(i, _tmpColor.setHex(0xd1d5db));
    }
    smokeMesh.instanceMatrix.needsUpdate = true;
    if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;

    const spawnSmokePuff = (
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      baseScale: number,
      maxLife: number,
      shadeHex: number
    ) => {
      const idx = smokeCursor;
      smokeCursor = (smokeCursor + 1) % SMOKE_COUNT;
      smokePos[idx].set(x, y, z);
      smokeVel[idx].set(vx, vy, vz);
      smokeLife[idx] = maxLife;
      smokeMaxLife[idx] = maxLife;
      smokeBaseScale[idx] = baseScale;
      _tmpColor.setHex(shadeHex);
      smokeMesh.setColorAt(idx, _tmpColor);
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
    };

    resetEntitiesRef.current = () => {
      trafficPool.forEach((t, idx) => {
        t.laneX = LANE_CENTERS[idx % 3];
        t.z = -55 - idx * 34;
        t.speedMs = 18 + (idx % 4) * 3.5;
        t.nearMissed = false;
        t.hitCooldown = 0;
        t.crashed = false;
        t.crashTimer = 0;
        t.vx = 0;
        t.forwardSurge = 0;
        t.rotY = 0;
        t.angularVelY = 0;
        t.pitch = 0;
        t.pitchVel = 0;
        t.roll = 0;
        t.rollVel = 0;
        t.bounceY = 0;
        t.bounceVy = 0;
        t.smokeAccum = 0;
        t.tailMat.emissiveIntensity = 1.2;
        t.mesh.rotation.set(0, 0, 0);
      });
      pickupPool.forEach((p, idx) => {
        p.laneX = LANE_CENTERS[(idx + 1) % 3];
        p.z = -48 - idx * 62;
      });
      for (let i = 0; i < SPARK_COUNT; i++) {
        sparkLives[i] = 0;
        sparkPositions[i * 3 + 1] = -20;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkMat.opacity = 0;

      for (let i = 0; i < DEBRIS_COUNT; i++) {
        debrisLife[i] = 0;
        _debrisDummy.scale.set(0, 0, 0);
        _debrisDummy.updateMatrix();
        debrisMesh.setMatrixAt(i, _debrisDummy.matrix);
      }
      debrisMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < SMOKE_COUNT; i++) {
        smokeLife[i] = 0;
        _smokeDummy.scale.set(0, 0, 0);
        _smokeDummy.updateMatrix();
        smokeMesh.setMatrixAt(i, _smokeDummy.matrix);
      }
      smokeMesh.instanceMatrix.needsUpdate = true;
      carRig.headlightMaterial.emissiveIntensity = 2.2;
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // 8. Input Handling (held keys + window blur safety)
    const heldKeys: Record<string, boolean> = {};
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      heldKeys[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys[e.code] = false;
    };
    const onWindowBlur = () => {
      Object.keys(heldKeys).forEach((k) => {
        heldKeys[k] = false;
      });
      touchControlsRef.current = {
        left: false,
        right: false,
        steerAxis: null,
        throttle: false,
        brake: false,
        boost: false,
      };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    // 9. Resize Observer
    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    };
    window.addEventListener('resize', onResize);

    // 10. Game Loop with Software-WebGL Pacing
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.elapsedTime;
      const mode = gameStateRef.current;
      const s = simRef.current;

      if (mode === 'TITLE_MENU') {
        // Cinematic showcase orbit around the parked Grand Tourer
        s.showcaseAngle += dt * 0.22;
        const radius = 6.8;
        camera.position.set(
          Math.sin(s.showcaseAngle) * radius,
          2.1 + Math.sin(elapsed * 0.5) * 0.2,
          Math.cos(s.showcaseAngle) * radius
        );
        camera.fov = THREE.MathUtils.damp(camera.fov, 52, 4, dt);
        camera.updateProjectionMatrix();
        camera.lookAt(0, 0.75, 0);

        carRig.group.visible = true;
        carRig.group.position.set(0, 0, 0);
        carRig.group.rotation.set(0, 0, 0);
        carRig.headlightMaterial.emissiveIntensity = 2.2;
        carRig.nitroFlames.forEach((f) => (f.visible = false));
        sceneryRig.updateRibbonAndScenery(
          0,
          _titleCurvatures,
          _titleHeadings,
          0,
          2000,
          1.2,
          0.5
        );
        trafficPool.forEach((t, idx) => {
          t.mesh.visible = false;
          t.z = -55 - idx * 34;
        });
        pickupPool.forEach((p) => (p.mesh.visible = false));
        sparksPoints.visible = false;
        debrisMesh.visible = false;
        smokeMesh.visible = false;
      } else if (mode === 'PLAYING') {
        sparksPoints.visible = true;
        debrisMesh.visible = true;
        smokeMesh.visible = true;

        // Simulation Hitstop on heavy collision
        if (s.hitstopRemaining > 0) {
          s.hitstopRemaining -= dt;
        } else {
          const isFatalSpinout = s.fatalCrashTimer > 0;
          const touch = touchControlsRef.current;
          const gas = !isFatalSpinout && (heldKeys['KeyW'] || heldKeys['ArrowUp'] || touch.throttle);
          const brake = isFatalSpinout || heldKeys['KeyS'] || heldKeys['ArrowDown'] || touch.brake;
          const left = !isFatalSpinout && (heldKeys['KeyA'] || heldKeys['ArrowLeft'] || touch.left);
          const right = !isFatalSpinout && (heldKeys['KeyD'] || heldKeys['ArrowRight'] || touch.right);
          const wantsBoost =
            !isFatalSpinout &&
            (heldKeys['ShiftLeft'] ||
              heldKeys['ShiftRight'] ||
              heldKeys['Space'] ||
              touch.boost);

          const canBoost = wantsBoost && s.nitro > 2 && s.speedMs > 12;
          if (canBoost) {
            s.nitro = Math.max(0, s.nitro - dt * 26);
          } else {
            s.nitro = Math.min(100, s.nitro + dt * 3.5);
          }

          // Longitudinal dynamics (m/s)
          const topSpeed = canBoost ? 84 : 66; // ~302 km/h turbo, ~237 km/h normal
          if (isFatalSpinout) {
            s.speedMs = Math.max(0, s.speedMs - 38 * dt);
          } else if (gas) {
            const accel = canBoost ? 46 : 26;
            s.speedMs = Math.min(topSpeed, s.speedMs + accel * dt);
          } else if (brake) {
            s.speedMs = Math.max(0, s.speedMs - 52 * dt);
          } else {
            // Natural rolling drag + gentle cruise coasting
            s.speedMs = Math.max(0, s.speedMs - 11 * dt);
          }

          // Steering dynamics (supports keyboard digital or proportional steering wheel)
          const kbSteer = (left ? -1 : 0) + (right ? 1 : 0);
          const wheelSteer =
            !isFatalSpinout && touch.steerAxis !== null
              ? THREE.MathUtils.clamp(touch.steerAxis, -1, 1)
              : 0;
          const steerInput = kbSteer !== 0 ? kbSteer : wheelSteer;
          s.steerAngle = THREE.MathUtils.damp(s.steerAngle, steerInput * 0.42, 10, dt);

          const lateralGrip = 11.5 * Math.min(1, s.speedMs / 16 + 0.15);
          s.playerX += (steerInput * lateralGrip + s.knockbackVx) * dt;
          s.knockbackVx *= Math.exp(-5.4 * dt);

          // Road edge rumble, guardrail scrape sparks & barrier bounce
          const maxLateral = ROAD_WIDTH / 2 - 1.25;
          if (Math.abs(s.playerX) > maxLateral) {
            const sideSign = Math.sign(s.playerX);
            const impactLatSpeed = Math.abs(s.knockbackVx) + (Math.abs(steerInput) > 0.25 ? 4 : 0);
            s.playerX = sideSign * maxLateral;
            s.speedMs = Math.max(10, s.speedMs - 20 * dt);
            s.shakeIntensity = Math.max(s.shakeIntensity, 0.12);

            if (impactLatSpeed > 3.2) {
              s.knockbackVx = -sideSign * Math.min(7.5, impactLatSpeed * 0.58);
              s.impactRollVel += sideSign * 1.4;
              triggerSparks(s.playerX + sideSign * 0.85, 0.35, -0.4, 5, 6, 0.75);
              if (elapsed - s.lastScrapeSoundTime > 0.22) {
                s.lastScrapeSoundTime = elapsed;
                drivingAudio.playScrape();
              }
            }
          }

          // Player car spring-damper suspension recoil & yaw recovery
          s.bounceVy -= 28 * dt;
          s.bounceY += s.bounceVy * dt;
          if (s.bounceY < 0) {
            s.bounceY = 0;
            if (Math.abs(s.bounceVy) > 0.9) {
              s.bounceVy = -s.bounceVy * 0.32;
            } else {
              s.bounceVy = 0;
            }
          }
          s.impactPitchVel += (-62 * s.impactPitch - 9.5 * s.impactPitchVel) * dt;
          s.impactPitch += s.impactPitchVel * dt;
          s.impactRollVel += (-58 * s.impactRoll - 9.0 * s.impactRollVel) * dt;
          s.impactRoll += s.impactRollVel * dt;
          s.impactYawVel += (-42 * s.impactYaw - 6.8 * s.impactYawVel) * dt;
          s.impactYaw += s.impactYawVel * dt;
          s.impactFlash = Math.max(0, s.impactFlash - dt * 2.4);

          if (s.headlightFlicker > 0) {
            s.headlightFlicker = Math.max(0, s.headlightFlicker - dt);
            const strobe = Math.sin(elapsed * 58) > 0 ? 2.4 : 0.35;
            carRig.headlightMaterial.emissiveIntensity = strobe;
          } else {
            carRig.headlightMaterial.emissiveIntensity = s.integrity < 35 ? 1.4 : 2.2;
          }

          // Advance along world leg
          s.travelDist += s.speedMs * dt;
          const progress01 = Math.min(1, s.travelDist / legMetersRef.current);

          // Sample real mini-map route curvature right under the car at current progress
          const curvArr = routeCurvaturesRef.current;
          const headArr = routeHeadingsRadRef.current;
          const targetCurve =
            curvArr.length > 0
              ? sampleCurvatureAtProgress(curvArr, progress01)
              : Math.sin(s.travelDist * 0.008) * 0.22;
          s.curvature = THREE.MathUtils.damp(s.curvature, targetCurve, 5.5, dt);

          // Responsive centrifugal pull on curves so player genuinely steers along the mini-map bends!
          // Right turn (+curvature) pushes car outward toward left shoulder (-X) unless countered by right steering (+X).
          s.playerX -= s.curvature * (s.speedMs / 66) * 7.2 * dt;
          s.playerX = THREE.MathUtils.clamp(s.playerX, -maxLateral, maxLateral);

          s.hillPhase += s.speedMs * 0.015 * dt;

          // Score & Fuel consumption
          if (!isFatalSpinout) {
            s.score += Math.round(s.speedMs * dt * (canBoost ? 2.2 : 1.2));
            s.fuel = Math.max(0, s.fuel - (0.35 + (s.speedMs / 66) * 0.95) * dt);
          }

          // Car visual kinematics (wheels, suspension bounce, yaw fishtail, roll, pitch)
          const wheelSpin = s.speedMs * dt * 2.4;
          carRig.wheelMeshes.forEach((w) => {
            w.rotation.x -= wheelSpin;
          });
          carRig.frontWheelPivots.forEach((p) => {
            p.rotation.y = -s.steerAngle * 0.75;
          });

          s.bodyRoll = THREE.MathUtils.damp(s.bodyRoll, -steerInput * 0.065, 9, dt);
          const targetPitch = brake ? 0.045 : gas ? (canBoost ? -0.04 : -0.022) : 0;
          s.bodyPitch = THREE.MathUtils.damp(s.bodyPitch, targetPitch, 8, dt);

          carRig.group.position.set(s.playerX, s.bounceY, 0);
          carRig.group.rotation.set(
            s.bodyPitch + s.impactPitch,
            -s.steerAngle * 0.28 + s.impactYaw,
            s.bodyRoll + s.impactRoll
          );
          carRig.tailLightMaterial.emissiveIntensity = brake ? 3.8 : 1.3;
          carRig.nitroFlames.forEach((flame, idx) => {
            flame.visible = canBoost;
            if (canBoost) {
              const pulse = 0.85 + Math.sin(elapsed * 42 + idx) * 0.25;
              flame.scale.set(1, 1, pulse);
            }
          });

          // Continuous hood damage smoke when integrity < 55% or during fatal spinout
          if (s.integrity < 55 || isFatalSpinout) {
            const severity = isFatalSpinout ? 1.5 : (55 - s.integrity) / 55;
            s.damageSmokeAccum += dt * (4 + severity * 14);
            while (s.damageSmokeAccum >= 1) {
              s.damageSmokeAccum -= 1;
              const shade = s.integrity < 25 || isFatalSpinout ? 0x1f2937 : 0x64748b;
              spawnSmokePuff(
                s.playerX + (Math.random() - 0.5) * 0.55,
                0.85 + s.bounceY,
                -1.65,
                (Math.random() - 0.5) * 1.4,
                1.4 + Math.random() * 1.3,
                1.5,
                0.55 + severity * 0.45,
                0.75 + Math.random() * 0.35,
                shade
              );
            }
          }

          // Update Road Ribbon & Biome Scenery along the true mini-map route curvatures & headings
          sceneryRig.updateRibbonAndScenery(
            s.travelDist,
            curvArr,
            headArr,
            progress01,
            legMetersRef.current,
            1.35,
            s.hillPhase
          );

          // Update Traffic Vehicles (including active spin-out & crash physics)
          trafficPool.forEach((t, idx) => {
            t.mesh.visible = true;
            if (t.hitCooldown > 0) t.hitCooldown -= dt;

            if (t.crashed) {
              t.crashTimer -= dt;
              t.laneX += t.vx * dt;
              t.vx *= Math.exp(-2.6 * dt);
              t.forwardSurge *= Math.exp(-3.1 * dt);
              t.speedMs = Math.max(4, t.speedMs - 14 * dt);

              t.rotY += t.angularVelY * dt;
              t.angularVelY *= Math.exp(-2.0 * dt);

              // Spring-damper suspension & bounce for crashed car
              t.bounceVy -= 26 * dt;
              t.bounceY += t.bounceVy * dt;
              if (t.bounceY < 0) {
                t.bounceY = 0;
                t.bounceVy = Math.abs(t.bounceVy) > 0.8 ? -t.bounceVy * 0.34 : 0;
              }
              t.pitchVel += (-52 * t.pitch - 8.5 * t.pitchVel) * dt;
              t.pitch += t.pitchVel * dt;
              t.rollVel += (-52 * t.roll - 8.5 * t.rollVel) * dt;
              t.roll += t.rollVel * dt;

              // Guardrail bounce if knocked past road edge
              const trafficEdge = ROAD_WIDTH / 2 + 0.6;
              if (Math.abs(t.laneX) > trafficEdge) {
                const edgeSign = Math.sign(t.laneX);
                t.laneX = edgeSign * trafficEdge;
                t.vx = -t.vx * 0.45;
                t.angularVelY *= -0.6;
              }

              // Flash brake/hazard lights while spinning out
              t.tailMat.emissiveIntensity = Math.sin(elapsed * 26 + idx) > 0 ? 4.2 : 0.8;

              // Emit tire skid smoke while spinning out near player
              if (t.crashTimer > 0.4 && Math.abs(t.z) < 42) {
                t.smokeAccum += dt * 16;
                while (t.smokeAccum >= 1) {
                  t.smokeAccum -= 1;
                  sceneryRig.sampleRoad(t.z, _roadSample);
                  spawnSmokePuff(
                    _roadSample.x + t.laneX + (Math.random() - 0.5) * 1.1,
                    _roadSample.y + 0.28 + t.bounceY,
                    t.z + (Math.random() - 0.5) * 1.4,
                    (Math.random() - 0.5) * 1.8,
                    1.1 + Math.random() * 1.1,
                    0,
                    0.72,
                    0.65,
                    0xe2e8f0
                  );
                }
              }
            } else {
              t.tailMat.emissiveIntensity = 1.2;
            }

            // Relative movement along Z (-Z is forward)
            t.z += (s.speedMs - (t.speedMs + t.forwardSurge)) * dt;
            if (t.z > 22 || (t.crashed && t.crashTimer <= 0 && t.z > 12)) {
              t.z = -225 - Math.random() * 45;
              t.laneX = LANE_CENTERS[(Math.floor(Math.random() * 3) + idx) % 3];
              t.speedMs = 17 + Math.random() * 14;
              t.nearMissed = false;
              t.crashed = false;
              t.crashTimer = 0;
              t.vx = 0;
              t.forwardSurge = 0;
              t.rotY = 0;
              t.angularVelY = 0;
              t.pitch = 0;
              t.pitchVel = 0;
              t.roll = 0;
              t.rollVel = 0;
              t.bounceY = 0;
              t.bounceVy = 0;
              t.smokeAccum = 0;
            } else if (t.z < -275) {
              t.z = -220;
            }

            sceneryRig.sampleRoad(t.z, _roadSample);
            t.mesh.position.set(_roadSample.x + t.laneX, _roadSample.y + t.bounceY, t.z);
            t.mesh.rotation.set(
              t.pitch,
              _roadSample.yaw + t.rotY,
              t.roll
            );

            // Collision & Near-Miss Checks near player Z = 0
            const dz = Math.abs(t.z);
            const dx = Math.abs(t.laneX - s.playerX);

            if (dz < 3.85 && dx < 1.75 && t.hitCooldown <= 0 && !isFatalSpinout) {
              const relSpeed = Math.max(10, s.speedMs - t.speedMs);
              const impactStrength = THREE.MathUtils.clamp(relSpeed / 46, 0.45, 1.35);
              const dxSigned = t.laneX - s.playerX;
              const pushDir =
                Math.abs(dxSigned) < 0.25 ? (s.playerX >= 0 ? -1 : 1) : Math.sign(dxSigned);
              const isRearEnd = t.z < -0.55 && Math.abs(dxSigned) < 1.2;

              // Traffic vehicle spinout & shunt impulse
              t.hitCooldown = 1.15;
              t.crashed = true;
              t.crashTimer = 2.8;
              t.forwardSurge = isRearEnd ? 18 + relSpeed * 0.65 : 8 + relSpeed * 0.28;
              t.vx = pushDir * (isRearEnd ? 6.5 + 5.5 * impactStrength : 10.5 + 7.2 * impactStrength);
              t.angularVelY = -pushDir * (2.9 + 3.6 * impactStrength);
              t.pitchVel = -2.4 * impactStrength;
              t.rollVel = pushDir * (3.4 * impactStrength);
              t.bounceVy = 2.5 + 1.8 * impactStrength;

              // Player car suspension recoil, lateral deflection & camera punch
              s.hitstopRemaining = 0.055 * Math.min(1.2, impactStrength);
              s.shakeIntensity = Math.min(0.85, 0.42 + 0.28 * impactStrength);
              s.camPunchZ = 0.65 + 0.35 * impactStrength;
              s.camFovPunch = -5.5 * impactStrength;
              s.impactFlash = 1.0;
              s.headlightFlicker = 0.7;
              s.knockbackVx = -pushDir * (6.8 + 5.2 * impactStrength);
              s.impactYawVel = pushDir * (2.4 + 1.8 * impactStrength);
              s.impactPitchVel = 2.8 * impactStrength;
              s.impactRollVel = -pushDir * (3.6 * impactStrength);
              s.bounceVy = 2.2 + 1.6 * impactStrength;

              s.speedMs = Math.max(10, s.speedMs * (isRearEnd ? 0.42 : 0.56));
              const damageAmt = Math.round(14 + 5 * impactStrength);
              s.integrity = Math.max(0, s.integrity - damageAmt);
              s.eventBanner = `Tabrakan! -${damageAmt}% Kondisi Mobil`;
              s.eventTimer = 1.8;
              s.lastHudEmit = 0; // Immediate HUD flash feedback

              const impactX = (s.playerX + t.laneX) * 0.5;
              const impactZ = t.z * 0.5;
              triggerSparks(impactX, 0.65, impactZ, 16, 26, impactStrength);
              triggerDebris(
                impactX,
                impactZ,
                t.colorHex,
                carFinishRef.current.hex,
                pushDir,
                impactStrength
              );
              for (let k = 0; k < 5; k++) {
                spawnSmokePuff(
                  impactX + (Math.random() - 0.5) * 1.1,
                  0.55 + Math.random() * 0.35,
                  impactZ + (Math.random() - 0.5) * 1.0,
                  (Math.random() - 0.5) * 4.5,
                  1.8 + Math.random() * 1.8,
                  (Math.random() - 0.5) * 3,
                  0.85 + Math.random() * 0.4,
                  0.7 + Math.random() * 0.3,
                  0xe2e8f0
                );
              }
              drivingAudio.playCollision(impactStrength);

              if (s.integrity <= 0 && !s.finishedTriggered && s.fatalCrashTimer <= 0) {
                s.fatalCrashTimer = 0.85;
                s.impactYawVel += pushDir * 3.8;
                s.eventBanner = 'Kerusakan Kritis!';
              }
            } else if (!t.crashed && !t.nearMissed && t.z > 1.2 && t.z < 5.5 && dx < 2.95 && s.speedMs > 30) {
              t.nearMissed = true;
              s.nearMisses += 1;
              s.score += 150;
              s.nitro = Math.min(100, s.nitro + 12);
              s.eventBanner = 'Salip Tipis! +150 Poin · +12% Nitro';
              s.eventTimer = 1.5;
              drivingAudio.playNearMiss();
            }
          });

          // Update Fuel / Nitro Pickups
          pickupPool.forEach((p, idx) => {
            p.mesh.visible = true;
            p.z += s.speedMs * dt;
            if (p.z > 16) {
              p.z = -230 - idx * 35;
              p.laneX = LANE_CENTERS[Math.floor(Math.random() * 3)];
            }
            sceneryRig.sampleRoad(p.z, _roadSample);
            p.mesh.position.set(_roadSample.x + p.laneX, _roadSample.y, p.z);
            p.mesh.children[0].rotation.y += dt * 2.6;

            if (!isFatalSpinout && Math.abs(p.z) < 2.6 && Math.abs(p.laneX - s.playerX) < 1.85) {
              if (p.kind === 'fuel') {
                s.fuel = Math.min(100, s.fuel + 24);
                s.eventBanner = 'Bensin Terisi +24% · +100 Poin';
              } else {
                s.nitro = Math.min(100, s.nitro + 28);
                s.eventBanner = 'Nitro Penuh +28% · +100 Poin';
              }
              s.score += 100;
              s.eventTimer = 1.4;
              p.z = -245 - Math.random() * 50;
              p.laneX = LANE_CENTERS[Math.floor(Math.random() * 3)];
              drivingAudio.playPickup();
            }
          });

          // Audio engine update
          const speedKmh = Math.round(s.speedMs * 3.6);
          drivingAudio.updateEngine(speedKmh, gas, canBoost, !isFatalSpinout);

          // Check Leg Complete or Game Over (let fatal crash animation play out first)
          if (!s.finishedTriggered) {
            if (s.fatalCrashTimer > 0) {
              s.fatalCrashTimer -= dt;
              if (s.fatalCrashTimer <= 0) {
                s.finishedTriggered = true;
                drivingAudio.updateEngine(0, false, false, false);
                callbacksRef.current.onGameOver('damage', s.score);
              }
            } else if (progress01 >= 1) {
              s.finishedTriggered = true;
              drivingAudio.updateEngine(0, false, false, false);
              drivingAudio.playStageComplete();
              callbacksRef.current.onLegComplete(s.score, s.nearMisses);
            } else if (s.fuel <= 0) {
              s.finishedTriggered = true;
              drivingAudio.updateEngine(0, false, false, false);
              callbacksRef.current.onGameOver('fuel', s.score);
            }
          }
        }

        // Update Pooled Spark Particles (gravity + asphalt bounce + speed streaming)
        let maxSparkLife = 0;
        for (let i = 0; i < SPARK_COUNT; i++) {
          if (sparkLives[i] > 0) {
            sparkLives[i] = Math.max(0, sparkLives[i] - dt);
            if (sparkLives[i] > maxSparkLife) maxSparkLife = sparkLives[i];
            sparkVelocities[i].y -= 24 * dt;
            sparkPositions[i * 3] += sparkVelocities[i].x * dt;
            sparkPositions[i * 3 + 1] += sparkVelocities[i].y * dt;
            sparkPositions[i * 3 + 2] += (sparkVelocities[i].z + s.speedMs * 0.55) * dt;
            if (sparkPositions[i * 3 + 1] <= 0.06) {
              sparkPositions[i * 3 + 1] = 0.06;
              sparkVelocities[i].y = Math.abs(sparkVelocities[i].y) * 0.42;
              sparkVelocities[i].x *= 0.82;
            }
          } else {
            sparkPositions[i * 3 + 1] = -20;
          }
        }
        sparkMat.opacity = Math.min(1, maxSparkLife / 0.35);
        sparkGeo.attributes.position.needsUpdate = true;

        // Update Pooled 3D Debris Shards (3D tumble + gravity + road bounce)
        for (let i = 0; i < DEBRIS_COUNT; i++) {
          if (debrisLife[i] > 0) {
            debrisLife[i] = Math.max(0, debrisLife[i] - dt);
            debrisVel[i].y -= 25 * dt;
            debrisPos[i].x += debrisVel[i].x * dt;
            debrisPos[i].y += debrisVel[i].y * dt;
            debrisPos[i].z += (debrisVel[i].z + s.speedMs * 0.62) * dt;

            sceneryRig.sampleRoad(debrisPos[i].z, _roadSample);
            const floorY = _roadSample.y + 0.06;
            if (debrisPos[i].y <= floorY) {
              debrisPos[i].y = floorY;
              debrisVel[i].y = Math.abs(debrisVel[i].y) * 0.42;
              debrisVel[i].x *= 0.78;
              debrisVel[i].z *= 0.78;
              debrisAngVel[i].multiplyScalar(0.76);
            }

            debrisRot[i].x += debrisAngVel[i].x * dt;
            debrisRot[i].y += debrisAngVel[i].y * dt;
            debrisRot[i].z += debrisAngVel[i].z * dt;

            const fadeScale = Math.min(1, debrisLife[i] * 3.5);
            _debrisDummy.position.copy(debrisPos[i]);
            _debrisDummy.rotation.set(debrisRot[i].x, debrisRot[i].y, debrisRot[i].z);
            _debrisDummy.scale.set(
              debrisScale[i].x * fadeScale,
              debrisScale[i].y * fadeScale,
              debrisScale[i].z * fadeScale
            );
          } else {
            _debrisDummy.scale.set(0, 0, 0);
          }
          _debrisDummy.updateMatrix();
          debrisMesh.setMatrixAt(i, _debrisDummy.matrix);
        }
        debrisMesh.instanceMatrix.needsUpdate = true;

        // Update Pooled Volumetric Smoke Puffs
        for (let i = 0; i < SMOKE_COUNT; i++) {
          if (smokeLife[i] > 0) {
            smokeLife[i] = Math.max(0, smokeLife[i] - dt);
            const ratio = smokeMaxLife[i] > 0 ? smokeLife[i] / smokeMaxLife[i] : 0;
            smokePos[i].x += smokeVel[i].x * dt;
            smokePos[i].y += smokeVel[i].y * dt;
            smokePos[i].z += (smokeVel[i].z + s.speedMs * 0.68) * dt;

            const envelope = Math.sin(ratio * Math.PI);
            const expansion = 0.7 + (1 - ratio) * 1.9;
            const sc = smokeBaseScale[i] * expansion * envelope;
            _smokeDummy.position.copy(smokePos[i]);
            _smokeDummy.rotation.set(ratio * 2.1, ratio * 1.7, 0);
            _smokeDummy.scale.set(sc, sc * 0.82, sc);
          } else {
            _smokeDummy.scale.set(0, 0, 0);
          }
          _smokeDummy.updateMatrix();
          smokeMesh.setMatrixAt(i, _smokeDummy.matrix);
        }
        smokeMesh.instanceMatrix.needsUpdate = true;

        // Camera Choreography (Smooth Chase <-> Hood Transition + Impact Recoil + Shake + Dynamic FOV)
        s.shakeIntensity = THREE.MathUtils.damp(s.shakeIntensity, 0, 8, dt);
        s.camPunchZ = THREE.MathUtils.damp(s.camPunchZ, 0, 9, dt);
        s.camFovPunch = THREE.MathUtils.damp(s.camFovPunch, 0, 8, dt);

        const shakeX = (Math.random() - 0.5) * s.shakeIntensity;
        const shakeY = (Math.random() - 0.5) * s.shakeIntensity * 0.7;

        const speedNorm = Math.min(1, s.speedMs / 75);
        const targetBlend = cameraModeRef.current === 'hood' ? 1 : 0;
        s.cameraBlend = THREE.MathUtils.damp(s.cameraBlend, targetBlend, 7.5, dt);
        const t = THREE.MathUtils.smoothstep(s.cameraBlend, 0, 1);

        // Keep car visible while camera glides over the roof, hide cleanly at full hood view
        carRig.group.visible = s.cameraBlend < 0.88;

        _chasePos.set(
          s.playerX * 0.85 + shakeX,
          3.1 + shakeY + s.bounceY * 0.25,
          7.6 + speedNorm * 0.8 - s.camPunchZ
        );
        _hoodPos.set(
          s.playerX + shakeX * 0.45,
          1.42 + shakeY * 0.4 + s.bounceY * 0.45,
          -0.6 - s.camPunchZ * 0.35
        );

        // Subtle upward arc during mid-transition so camera sweeps cleanly over the cabin
        const roofArcY = Math.sin(t * Math.PI) * 0.6;
        _camTargetPos.lerpVectors(_chasePos, _hoodPos, t);
        _camTargetPos.y += roofArcY;

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 12, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 12, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 12, dt);

        sceneryRig.sampleRoad(-14, _roadLookChase);
        sceneryRig.sampleRoad(-35, _roadLookHood);
        _chaseLook.set(
          s.playerX * 0.65 + _roadLookChase.x * 0.85 + s.impactYaw * 2.5,
          1.15 + _roadLookChase.y * 0.5,
          -14
        );
        _hoodLook.set(
          s.playerX + _roadLookHood.x * 0.65 + s.impactYaw * 6.0,
          1.15 + _roadLookHood.y * 0.5,
          -35
        );
        _camLookAt.lerpVectors(_chaseLook, _hoodLook, t);

        s.camLookX = THREE.MathUtils.damp(s.camLookX, _camLookAt.x, 12, dt);
        s.camLookY = THREE.MathUtils.damp(s.camLookY, _camLookAt.y, 12, dt);
        s.camLookZ = THREE.MathUtils.damp(s.camLookZ, _camLookAt.z, 12, dt);
        camera.lookAt(s.camLookX, s.camLookY, s.camLookZ);

        const chaseFov = 58 + speedNorm * 16;
        const hoodFov = 68 + speedNorm * 14;
        const targetFov = THREE.MathUtils.lerp(chaseFov, hoodFov, t) + s.camFovPunch;
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();

        if (s.eventTimer > 0) {
          s.eventTimer -= dt;
          if (s.eventTimer <= 0) s.eventBanner = null;
        }

        // Emit HUD telemetry at ~15Hz (or immediately on collision) so React stays responsive
        if (elapsed - s.lastHudEmit > 0.065) {
          s.lastHudEmit = elapsed;
          const speedKmh = Math.round(s.speedMs * 3.6);
          const gear = speedKmh === 0 ? 1 : Math.min(6, Math.max(1, Math.ceil(speedKmh / 45)));
          const maxLat = ROAD_WIDTH / 2 - 1.25;
          callbacksRef.current.onTelemetry({
            speedKmh,
            gear,
            progress01: Math.min(1, s.travelDist / legMetersRef.current),
            lateralOffsetNormalized: THREE.MathUtils.clamp(s.playerX / maxLat, -1, 1),
            fuel: Math.round(s.fuel),
            nitro: Math.round(s.nitro),
            integrity: Math.round(s.integrity),
            score: s.score,
            nearMisses: s.nearMisses,
            isBoosting: carRig.nitroFlames[0].visible,
            steerNormalized: THREE.MathUtils.clamp(s.steerAngle / 0.42, -1, 1),
            impactFlash: s.impactFlash,
            eventBanner: s.eventBanner,
          });
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

      carRig.dispose();
      sceneryRig.dispose();
      shadowTexture.dispose();
      pickupGeo.dispose();
      ringGeo.dispose();
      fuelMat.dispose();
      nitroMat.dispose();
      ringMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      debrisGeo.dispose();
      debrisMat.dispose();
      debrisMesh.dispose();
      smokeGeo.dispose();
      smokeMat.dispose();
      smokeMesh.dispose();
      trafficPool.forEach((t) => {
        t.mesh.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
            else m.material.dispose();
          }
        });
      });

      if (scene.environment) scene.environment.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [touchControlsRef]);

  return <div ref={mountRef} className="w-full h-full relative" />;
};
