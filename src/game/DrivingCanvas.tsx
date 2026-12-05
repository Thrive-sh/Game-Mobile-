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
  sampleRoadCenter,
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
  throttle: boolean;
  brake: boolean;
  boost: boolean;
}

export interface DrivingTelemetry {
  speedKmh: number;
  gear: number;
  progress01: number;
  fuel: number;
  nitro: number;
  integrity: number;
  score: number;
  nearMisses: number;
  isBoosting: boolean;
  eventBanner: string | null;
}

interface DrivingCanvasProps {
  gameState: GameModeState;
  biome: BiomeId;
  carFinish: CarFinish;
  cameraMode: CameraViewMode;
  routeCurvatures: number[];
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
  laneX: number;
  z: number;
  speedMs: number;
  nearMissed: boolean;
  hitCooldown: number;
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

export const DrivingCanvas: React.FC<DrivingCanvasProps> = ({
  gameState,
  biome,
  carFinish,
  cameraMode,
  routeCurvatures,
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
    eventBanner: null as string | null,
    eventTimer: 0,
    lastHudEmit: 0,
    finishedTriggered: false,
    showcaseAngle: 0.4,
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
    s.eventBanner = null;
    s.eventTimer = 0;
    s.finishedTriggered = false;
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

    // 5. Traffic Pool (7 composite vehicles)
    const trafficPool: TrafficUnit[] = TRAFFIC_COLORS.map((col, idx) => {
      const mesh = createTrafficVehicle(col, idx % 3 === 0, shadowTexture);
      scene.add(mesh);
      return {
        mesh,
        laneX: LANE_CENTERS[idx % 3],
        z: -55 - idx * 34,
        speedMs: 18 + (idx % 4) * 3.5,
        nearMissed: false,
        hitCooldown: 0,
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

    // 7. Pooled Spark Particles for collisions
    const SPARK_COUNT = 28;
    const sparkPositions = new Float32Array(SPARK_COUNT * 3);
    const sparkVelocities = Array.from({ length: SPARK_COUNT }, () => new THREE.Vector3());
    let sparkLife = 0;
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xfbbf24,
      size: 0.35,
      transparent: true,
      opacity: 0,
    });
    const sparksPoints = new THREE.Points(sparkGeo, sparkMat);
    sparksPoints.frustumCulled = false;
    scene.add(sparksPoints);

    const triggerSparks = (originX: number, originZ: number) => {
      sparkLife = 0.45;
      for (let i = 0; i < SPARK_COUNT; i++) {
        sparkPositions[i * 3] = originX + (Math.random() - 0.5) * 0.6;
        sparkPositions[i * 3 + 1] = 0.6 + Math.random() * 0.5;
        sparkPositions[i * 3 + 2] = originZ + (Math.random() - 0.5) * 0.6;
        sparkVelocities[i].set(
          (Math.random() - 0.5) * 14,
          3 + Math.random() * 7,
          (Math.random() - 0.5) * 12
        );
      }
      sparkGeo.attributes.position.needsUpdate = true;
    };

    resetEntitiesRef.current = () => {
      trafficPool.forEach((t, idx) => {
        t.laneX = LANE_CENTERS[idx % 3];
        t.z = -55 - idx * 34;
        t.nearMissed = false;
        t.hitCooldown = 0;
      });
      pickupPool.forEach((p, idx) => {
        p.laneX = LANE_CENTERS[(idx + 1) % 3];
        p.z = -48 - idx * 62;
      });
      sparkLife = 0;
      sparkMat.opacity = 0;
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

        carRig.group.position.set(0, 0, 0);
        carRig.group.rotation.set(0, 0, 0);
        carRig.nitroFlames.forEach((f) => (f.visible = false));
        sceneryRig.updateRibbonAndScenery(0, 0.06, 1.2, 0.5);
        trafficPool.forEach((t, idx) => {
          t.mesh.visible = false;
          t.z = -55 - idx * 34;
        });
        pickupPool.forEach((p) => (p.mesh.visible = false));
      } else if (mode === 'PLAYING') {
        // Simulation Hitstop on heavy collision
        if (s.hitstopRemaining > 0) {
          s.hitstopRemaining -= dt;
        } else {
          const touch = touchControlsRef.current;
          const gas = heldKeys['KeyW'] || heldKeys['ArrowUp'] || touch.throttle;
          const brake = heldKeys['KeyS'] || heldKeys['ArrowDown'] || touch.brake;
          const left = heldKeys['KeyA'] || heldKeys['ArrowLeft'] || touch.left;
          const right = heldKeys['KeyD'] || heldKeys['ArrowRight'] || touch.right;
          const wantsBoost =
            heldKeys['ShiftLeft'] ||
            heldKeys['ShiftRight'] ||
            heldKeys['Space'] ||
            touch.boost;

          const canBoost = wantsBoost && s.nitro > 2 && s.speedMs > 12;
          if (canBoost) {
            s.nitro = Math.max(0, s.nitro - dt * 26);
          } else {
            s.nitro = Math.min(100, s.nitro + dt * 3.5);
          }

          // Longitudinal dynamics (m/s)
          const topSpeed = canBoost ? 84 : 66; // ~302 km/h turbo, ~237 km/h normal
          if (gas) {
            const accel = canBoost ? 46 : 26;
            s.speedMs = Math.min(topSpeed, s.speedMs + accel * dt);
          } else if (brake) {
            s.speedMs = Math.max(0, s.speedMs - 52 * dt);
          } else {
            // Natural rolling drag + gentle cruise coasting
            s.speedMs = Math.max(0, s.speedMs - 11 * dt);
          }

          // Steering dynamics
          const steerInput = (left ? -1 : 0) + (right ? 1 : 0);
          s.steerAngle = THREE.MathUtils.damp(s.steerAngle, steerInput * 0.42, 10, dt);

          const lateralGrip = 11.5 * Math.min(1, s.speedMs / 16 + 0.15);
          s.playerX += steerInput * lateralGrip * dt;

          // Road edge rumble & barrier clamp
          const maxLateral = ROAD_WIDTH / 2 - 1.25;
          if (Math.abs(s.playerX) > maxLateral) {
            s.playerX = Math.sign(s.playerX) * maxLateral;
            s.speedMs = Math.max(10, s.speedMs - 18 * dt);
            s.shakeIntensity = Math.max(s.shakeIntensity, 0.08);
          }

          // Advance along world leg
          s.travelDist += s.speedMs * dt;
          const progress01 = Math.min(1, s.travelDist / legMetersRef.current);

          // Sample real Google Maps route curvature based on progress
          const curvArr = routeCurvaturesRef.current;
          let targetCurve = Math.sin(s.travelDist * 0.008) * 0.28;
          if (curvArr.length > 0) {
            const idxF = progress01 * (curvArr.length - 1);
            const i0 = Math.floor(idxF);
            const i1 = Math.min(curvArr.length - 1, i0 + 1);
            const frac = idxF - i0;
            targetCurve = THREE.MathUtils.lerp(curvArr[i0], curvArr[i1], frac);
          }
          s.curvature = THREE.MathUtils.damp(s.curvature, targetCurve, 2.2, dt);

          // Gentle centrifugal drift on sharp road curves
          s.playerX -= s.curvature * (s.speedMs / 66) * 4.5 * dt;
          s.playerX = THREE.MathUtils.clamp(s.playerX, -maxLateral, maxLateral);

          s.hillPhase += s.speedMs * 0.015 * dt;

          // Score & Fuel consumption
          s.score += Math.round(s.speedMs * dt * (canBoost ? 2.2 : 1.2));
          s.fuel = Math.max(0, s.fuel - (0.35 + (s.speedMs / 66) * 0.95) * dt);

          // Car visual kinematics (wheels, roll, pitch, tail lights, nitro flames)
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

          carRig.group.position.set(s.playerX, 0, 0);
          carRig.group.rotation.set(s.bodyPitch, -s.steerAngle * 0.28, s.bodyRoll);
          carRig.tailLightMaterial.emissiveIntensity = brake ? 3.8 : 1.3;
          carRig.nitroFlames.forEach((flame, idx) => {
            flame.visible = canBoost;
            if (canBoost) {
              const pulse = 0.85 + Math.sin(elapsed * 42 + idx) * 0.25;
              flame.scale.set(1, 1, pulse);
            }
          });

          // Update Road Ribbon & Biome Scenery
          sceneryRig.updateRibbonAndScenery(s.travelDist, s.curvature, 1.35, s.hillPhase);

          // Update Traffic Vehicles
          trafficPool.forEach((t, idx) => {
            t.mesh.visible = true;
            if (t.hitCooldown > 0) t.hitCooldown -= dt;

            // Relative movement along Z
            t.z += (s.speedMs - t.speedMs) * dt;
            if (t.z > 22) {
              t.z = -225 - Math.random() * 45;
              t.laneX = LANE_CENTERS[(Math.floor(Math.random() * 3) + idx) % 3];
              t.speedMs = 17 + Math.random() * 14;
              t.nearMissed = false;
            } else if (t.z < -275) {
              t.z = -220;
            }

            const roadPos = sampleRoadCenter(t.z, s.curvature, 1.35, s.hillPhase);
            t.mesh.position.set(roadPos.x + t.laneX, roadPos.y, t.z);
            t.mesh.rotation.y = -s.curvature * t.z * 0.0022;

            // Collision & Near-Miss Checks near player Z = 0
            const dz = Math.abs(t.z);
            const dx = Math.abs(t.laneX - s.playerX);

            if (dz < 3.8 && dx < 1.72 && t.hitCooldown <= 0) {
              // Heavy impact!
              t.hitCooldown = 1.1;
              s.hitstopRemaining = 0.045;
              s.shakeIntensity = 0.48;
              s.speedMs = Math.max(12, s.speedMs * 0.45);
              s.integrity = Math.max(0, s.integrity - 18);
              s.eventBanner = 'Tabrakan! -18% Kondisi Mobil';
              s.eventTimer = 1.8;
              triggerSparks((s.playerX + t.laneX) * 0.5, 0);
              drivingAudio.playCollision();
            } else if (!t.nearMissed && t.z > 1.2 && t.z < 5.5 && dx < 2.95 && s.speedMs > 30) {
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
            const roadPos = sampleRoadCenter(p.z, s.curvature, 1.35, s.hillPhase);
            p.mesh.position.set(roadPos.x + p.laneX, roadPos.y, p.z);
            p.mesh.children[0].rotation.y += dt * 2.6;

            if (Math.abs(p.z) < 2.6 && Math.abs(p.laneX - s.playerX) < 1.85) {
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
          drivingAudio.updateEngine(speedKmh, gas, canBoost, true);

          // Check Leg Complete or Game Over
          if (!s.finishedTriggered) {
            if (progress01 >= 1) {
              s.finishedTriggered = true;
              drivingAudio.updateEngine(0, false, false, false);
              drivingAudio.playStageComplete();
              callbacksRef.current.onLegComplete(s.score, s.nearMisses);
            } else if (s.fuel <= 0) {
              s.finishedTriggered = true;
              drivingAudio.updateEngine(0, false, false, false);
              callbacksRef.current.onGameOver('fuel', s.score);
            } else if (s.integrity <= 0) {
              s.finishedTriggered = true;
              drivingAudio.updateEngine(0, false, false, false);
              callbacksRef.current.onGameOver('damage', s.score);
            }
          }
        }

        // Spark particle animation
        if (sparkLife > 0) {
          sparkLife = Math.max(0, sparkLife - dt);
          sparkMat.opacity = sparkLife / 0.45;
          for (let i = 0; i < SPARK_COUNT; i++) {
            sparkVelocities[i].y -= 18 * dt;
            sparkPositions[i * 3] += sparkVelocities[i].x * dt;
            sparkPositions[i * 3 + 1] = Math.max(0.05, sparkPositions[i * 3 + 1] + sparkVelocities[i].y * dt);
            sparkPositions[i * 3 + 2] += sparkVelocities[i].z * dt;
          }
          sparkGeo.attributes.position.needsUpdate = true;
        }

        // Camera Choreography (Chase vs Hood + Shake + Dynamic FOV)
        s.shakeIntensity = THREE.MathUtils.damp(s.shakeIntensity, 0, 8, dt);
        const shakeX = (Math.random() - 0.5) * s.shakeIntensity;
        const shakeY = (Math.random() - 0.5) * s.shakeIntensity * 0.7;

        const speedNorm = Math.min(1, s.speedMs / 75);
        if (cameraModeRef.current === 'hood') {
          carRig.group.visible = false;
          _camTargetPos.set(s.playerX + shakeX * 0.4, 1.38 + shakeY * 0.4, -0.55);
          _camLookAt.set(s.playerX + s.curvature * 14, 1.15, -35);
          camera.position.copy(_camTargetPos);
          camera.lookAt(_camLookAt);
          const targetFov = 68 + speedNorm * 14;
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
          camera.updateProjectionMatrix();
        } else {
          carRig.group.visible = true;
          _camTargetPos.set(s.playerX * 0.85 + shakeX, 3.1 + shakeY, 7.6 + speedNorm * 0.8);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 9, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 9, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 9, dt);

          _camLookAt.set(s.playerX * 0.65 + s.curvature * 5, 1.15, -14);
          camera.lookAt(_camLookAt);

          const targetFov = 58 + speedNorm * 16;
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
          camera.updateProjectionMatrix();
        }

        if (s.eventTimer > 0) {
          s.eventTimer -= dt;
          if (s.eventTimer <= 0) s.eventBanner = null;
        }

        // Emit HUD telemetry at ~15Hz so React never re-renders 60 times/sec
        if (elapsed - s.lastHudEmit > 0.065) {
          s.lastHudEmit = elapsed;
          const speedKmh = Math.round(s.speedMs * 3.6);
          const gear = speedKmh === 0 ? 1 : Math.min(6, Math.max(1, Math.ceil(speedKmh / 45)));
          callbacksRef.current.onTelemetry({
            speedKmh,
            gear,
            progress01: Math.min(1, s.travelDist / legMetersRef.current),
            fuel: Math.round(s.fuel),
            nitro: Math.round(s.nitro),
            integrity: Math.round(s.integrity),
            score: s.score,
            nearMisses: s.nearMisses,
            isBoosting: carRig.nitroFlames[0].visible,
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
