import * as THREE from 'three';
import { CarFinish } from '../data/worldStages';

export interface PlayerCarRig {
  group: THREE.Group;
  bodyMaterial: THREE.MeshPhysicalMaterial;
  tailLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  caliperMaterial: THREE.MeshStandardMaterial;
  wheelMeshes: THREE.Group[];
  frontWheelPivots: THREE.Group[];
  nitroFlames: THREE.Mesh[];
  updateFinish: (finish: CarFinish) => void;
  dispose: () => void;
}

export interface TrafficVehicleRig {
  group: THREE.Group;
  tailMat: THREE.MeshStandardMaterial;
  colorHex: number;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.3)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildWheel(
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  caliperMat: THREE.Material,
  isLeft: boolean
): { pivot: THREE.Group; spinGroup: THREE.Group } {
  const pivot = new THREE.Group();
  const spinGroup = new THREE.Group();

  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  spinGroup.add(tire);

  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.29, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  spinGroup.add(rim);

  // 5-spoke star accent on outside face
  const spokeGeo = new THREE.BoxGeometry(0.03, 0.42, 0.045);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.x = isLeft ? -0.14 : 0.14;
    spoke.rotation.x = (i * Math.PI) / 3;
    spinGroup.add(spoke);
  }

  // Brake caliper (does not spin)
  const caliperGeo = new THREE.BoxGeometry(0.14, 0.18, 0.12);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(isLeft ? 0.03 : -0.03, 0.06, 0.16);
  pivot.add(caliper);

  pivot.add(spinGroup);
  return { pivot, spinGroup };
}

export function createGrandTourerCar(
  initialFinish: CarFinish,
  shadowTexture: THREE.Texture,
  isSoftwareGl: boolean
): PlayerCarRig {
  const group = new THREE.Group();

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(initialFinish.hex),
    metalness: initialFinish.metalness,
    roughness: initialFinish.roughness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x161b22,
    metalness: 0.35,
    roughness: 0.55,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.16,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    metalness: 0.1,
    roughness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: isSoftwareGl ? 0.85 : 0.78,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111317,
    metalness: 0.05,
    roughness: 0.85,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.9,
    roughness: 0.22,
  });

  const caliperMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.4,
    roughness: 0.35,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });

  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  // 1. Primary sculpted body silhouette (ExtrudeGeometry side profile extruded across width)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.25, 0.22);
  hullShape.lineTo(2.25, 0.22);
  hullShape.lineTo(2.32, 0.44);
  hullShape.lineTo(2.05, 0.68);
  hullShape.lineTo(1.05, 0.82);
  hullShape.lineTo(-1.1, 0.86);
  hullShape.lineTo(-2.12, 0.78);
  hullShape.lineTo(-2.3, 0.48);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.09,
    bevelSegments: 3,
  });
  hullGeo.center();
  // Rotate so length is along Z (-Z is forward) and width along X
  hullGeo.rotateY(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, bodyMaterial);
  hullMesh.position.y = 0.56;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  group.add(hullMesh);

  // 2. Sculpted Greenhouse / Cabin Canopy
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.15, 0);
  cabinShape.lineTo(1.05, 0);
  cabinShape.lineTo(0.45, 0.44);
  cabinShape.lineTo(-0.55, 0.44);
  cabinShape.closePath();

  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: 1.32,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  cabinGeo.center();
  cabinGeo.rotateY(Math.PI / 2);
  const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
  cabinMesh.position.set(0, 1.02, 0.12);
  cabinMesh.castShadow = true;
  group.add(cabinMesh);

  // Roof cap painted panel
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 1.0), bodyMaterial);
  roofCap.position.set(0, 1.24, 0.14);
  group.add(roofCap);

  // 3. Carbon Front Splitter & Rear Diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.07, 0.45), carbonMat);
  splitter.position.set(0, 0.24, -2.18);
  group.add(splitter);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.16, 0.35), carbonMat);
  diffuser.position.set(0, 0.28, 2.18);
  group.add(diffuser);

  // Side Skirts
  const skirtGeo = new THREE.BoxGeometry(0.1, 0.09, 2.3);
  const skirtL = new THREE.Mesh(skirtGeo, carbonMat);
  skirtL.position.set(-0.98, 0.25, 0);
  const skirtR = new THREE.Mesh(skirtGeo, carbonMat);
  skirtR.position.set(0.98, 0.25, 0);
  group.add(skirtL, skirtR);

  // 4. GT Rear Wing Spoiler + Struts
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.06, 0.34), carbonMat);
  wingBlade.position.set(0, 1.15, 2.12);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = true;
  group.add(wingBlade);

  const strutGeo = new THREE.BoxGeometry(0.06, 0.28, 0.16);
  const strutL = new THREE.Mesh(strutGeo, carbonMat);
  strutL.position.set(-0.56, 1.0, 2.1);
  const strutR = new THREE.Mesh(strutGeo, carbonMat);
  strutR.position.set(0.56, 1.0, 2.1);
  group.add(strutL, strutR);

  // 5. Side Mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.22, 0.1, 0.16);
  const mirrorL = new THREE.Mesh(mirrorGeo, bodyMaterial);
  mirrorL.position.set(-1.02, 0.94, -0.45);
  const mirrorR = new THREE.Mesh(mirrorGeo, bodyMaterial);
  mirrorR.position.set(1.02, 0.94, -0.45);
  group.add(mirrorL, mirrorR);

  // 6. Front Grille & LED Headlights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.22, 0.1), carbonMat);
  grille.position.set(0, 0.44, -2.35);
  group.add(grille);

  const headGeo = new THREE.BoxGeometry(0.36, 0.08, 0.12);
  const headL = new THREE.Mesh(headGeo, headlightMat);
  headL.position.set(-0.68, 0.6, -2.3);
  const headR = new THREE.Mesh(headGeo, headlightMat);
  headR.position.set(0.68, 0.6, -2.3);
  group.add(headL, headR);

  // 7. Full-width LED Tail-light bar
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.09, 0.08), tailLightMaterial);
  tailBar.position.set(0, 0.72, 2.33);
  group.add(tailBar);

  // 8. Twin Chrome Exhausts & Nitro Flames
  const exhaustGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.22, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exL = new THREE.Mesh(exhaustGeo, chromeMat);
  exL.position.set(-0.52, 0.3, 2.34);
  const exR = new THREE.Mesh(exhaustGeo, chromeMat);
  exR.position.set(0.52, 0.3, 2.34);
  group.add(exL, exR);

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
  });
  const flameGeo = new THREE.ConeGeometry(0.09, 0.75, 10);
  flameGeo.rotateX(Math.PI / 2);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.52, 0.3, 2.75);
  flameL.visible = false;
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameR.position.set(0.52, 0.3, 2.75);
  flameR.visible = false;
  group.add(flameL, flameR);

  // 9. Four Independent Wheels (Front steer pivots + spin)
  const wheelOffsets: Array<{ x: number; z: number; isFront: boolean; isLeft: boolean }> = [
    { x: -0.94, z: -1.42, isFront: true, isLeft: true },
    { x: 0.94, z: -1.42, isFront: true, isLeft: false },
    { x: -0.96, z: 1.4, isFront: false, isLeft: true },
    { x: 0.96, z: 1.4, isFront: false, isLeft: false },
  ];

  const wheelMeshes: THREE.Group[] = [];
  const frontWheelPivots: THREE.Group[] = [];

  wheelOffsets.forEach((wo) => {
    const { pivot, spinGroup } = buildWheel(tireMat, rimMat, caliperMaterial, wo.isLeft);
    pivot.position.set(wo.x, 0.36, wo.z);
    group.add(pivot);
    wheelMeshes.push(spinGroup);
    if (wo.isFront) {
      frontWheelPivots.push(pivot);
    }
  });

  // 10. Grounded Contact Shadow Plane (y = 0.02, depthWrite: false)
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 5.4),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  group.add(shadowPlane);

  const updateFinish = (finish: CarFinish) => {
    bodyMaterial.color.set(finish.hex);
    bodyMaterial.metalness = finish.metalness;
    bodyMaterial.roughness = finish.roughness;
    bodyMaterial.needsUpdate = true;
  };

  const dispose = () => {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material.dispose();
        }
      }
    });
  };

  return {
    group,
    bodyMaterial,
    tailLightMaterial,
    headlightMaterial: headlightMat,
    caliperMaterial,
    wheelMeshes,
    frontWheelPivots,
    nitroFlames: [flameL, flameR],
    updateFinish,
    dispose,
  };
}

export function createTrafficVehicle(
  colorHex: number,
  isSuv: boolean,
  shadowTexture: THREE.Texture
): TrafficVehicleRig {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.6,
    roughness: 0.32,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.2,
    roughness: 0.15,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xb91c1c,
    emissiveIntensity: 1.2,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfef08a,
    emissiveIntensity: 1.1,
  });

  const bodyH = isSuv ? 0.72 : 0.56;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.88, bodyH, 4.2), bodyMat);
  body.position.y = 0.36 + bodyH / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const cabinH = isSuv ? 0.58 : 0.46;
  const cabinLen = isSuv ? 2.5 : 1.95;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, cabinH, cabinLen), cabinMat);
  cabin.position.set(0, 0.36 + bodyH + cabinH / 2 - 0.04, 0.18);
  cabin.castShadow = true;
  group.add(cabin);

  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wPositions = [
    [-0.9, 0.34, -1.3],
    [0.9, 0.34, -1.3],
    [-0.9, 0.34, 1.3],
    [0.9, 0.34, 1.3],
  ];
  wPositions.forEach(([x, y, z]) => {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(x, y, z);
    group.add(w);
  });

  const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.06), tailMat);
  tailL.position.set(-0.62, 0.62, 2.11);
  const tailR = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.06), tailMat);
  tailR.position.set(0.62, 0.62, 2.11);
  group.add(tailL, tailR);

  const headL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.06), headMat);
  headL.position.set(-0.62, 0.56, -2.11);
  const headR = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.06), headMat);
  headR.position.set(0.62, 0.56, -2.11);
  group.add(headL, headR);

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 4.8),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  group.add(shadowPlane);

  return { group, tailMat, colorHex };
}
