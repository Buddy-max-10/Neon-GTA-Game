import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CityLayoutData } from './cityGenerator';
import { PlayerState } from './playerController';
import { CollisionWorld } from './setupCollisions';
import {
  VehicleCollisionResult,
  VehicleCollisionWorld,
} from './setupVehicleCollisions';
import { loadExtractedCarGLTF } from './gltfModelLoader';

export type DriveCameraMode = 'chase' | 'hood' | 'fly';

export interface DrivableCarInstance {
  id: number;
  name: string;
  isConvertible: boolean;
  group: THREE.Group;
  wheelMeshes: THREE.Object3D[];
  brakeLightMesh: THREE.Mesh;
  brakeLightMat: THREE.MeshBasicMaterial;
  headlightConeMesh: THREE.Mesh;
  nitroGlowMesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number; // Car body heading in radians (0 = facing +Z, PI = facing -Z)
  speed: number; // Signed forward speed along heading (units/s, max ~40)
  steerAngle: number;
}

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  initialScale: number;
}

interface SkidMark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  age: number;
}

export interface DrivingState {
  group: THREE.Group;
  cars: DrivableCarInstance[];
  isDriving: boolean;
  activeCarIndex: number;
  nearestCarIndex: number;
  nearestCarDistance: number;
  canEnterVehicle: boolean;
  driveCameraMode: DriveCameraMode;
  lastDriveView: 'chase' | 'hood';
  smoothedChaseYaw: number;
  smoothedCamPos: THREE.Vector3;
  smoothedLookTarget: THREE.Vector3;
  cameraShake: number;
  shakeTimer: number;
  speedUnitsPerSec: number;
  speedKmh: number;
  isDrifting: boolean;
  isNitroActive: boolean;
  nitroCharge: number; // 0.0 to 1.0
  driftAssistEnabled: boolean;
  nitroEnabled: boolean;
  hudEnabled: boolean;
  headlightSpot: THREE.SpotLight;
  onEnterVehicleCallback?: () => void;
  dispose: () => void;
}

const _colResult: VehicleCollisionResult = {
  x: 0,
  z: 0,
  vx: 0,
  vz: 0,
  hitNormalX: 0,
  hitNormalZ: 0,
  impactIntensity: 0,
};

const _dummy = new THREE.Object3D();
const _exitPos = { x: 0, z: 0 };
const _clampedCam = { x: 0, y: 0, z: 0 };

/**
 * Builds the player's drivable cars near the starting point and along Ocean Drive
 * (`createPlayerCar`).
 * - Asynchronously upgrades each drivable vehicle with the official Three.js examples
 *   `ferrari.glb` model (loaded via GLTFLoader + DRACOLoader) featuring clearcoat
 *   `MeshPhysicalMaterial` automotive paint and glass and 4 rotating/steering 3D wheels.
 * - Falls back seamlessly to the primitive cars while loading or if glTF loading fails.
 */
export function createPlayerCar(
  scene: THREE.Scene,
  layout: CityLayoutData,
  vehicleCollisions: VehicleCollisionWorld
): DrivingState {
  const group = new THREE.Group();
  group.name = 'NeonCoastDrivableCars';

  const disposables: Array<{ dispose: () => void }> = [];
  let disposed = false;

  // Shared geometries for the primitive fallback drivable cars
  const chassisGeo = new THREE.BoxGeometry(1.52, 0.44, 3.35);
  chassisGeo.translate(0, 0.34, 0);

  const stripeGeo = new THREE.BoxGeometry(1.56, 0.08, 3.38);
  stripeGeo.translate(0, 0.36, 0);

  const windshieldGeo = new THREE.BoxGeometry(1.36, 0.34, 0.12);
  windshieldGeo.rotateX(-0.45);
  windshieldGeo.translate(0, 0.66, 0.55);

  const coupeRoofGeo = new THREE.BoxGeometry(1.26, 0.34, 1.45);
  coupeRoofGeo.translate(0, 0.68, -0.15);

  const seatGeo = new THREE.BoxGeometry(1.18, 0.28, 0.65);
  seatGeo.translate(0, 0.46, -0.2);

  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.22, 12);
  wheelGeo.rotateZ(Math.PI / 2);

  const headlightBarGeo = new THREE.BoxGeometry(1.32, 0.13, 0.1);
  headlightBarGeo.translate(0, 0.36, 1.68);

  const brakeLightBarGeo = new THREE.BoxGeometry(1.38, 0.14, 0.1);
  brakeLightBarGeo.translate(0, 0.38, -1.68);

  // Twin volumetric headlight cones projecting forward from front bumper onto the wet road
  const coneLeftGeo = new THREE.ConeGeometry(0.72, 7.2, 12, 1, true);
  coneLeftGeo.rotateX(-Math.PI / 2 - 0.035);
  coneLeftGeo.translate(-0.5, 0.2, 5.32);

  const coneRightGeo = new THREE.ConeGeometry(0.72, 7.2, 12, 1, true);
  coneRightGeo.rotateX(-Math.PI / 2 - 0.035);
  coneRightGeo.translate(0.5, 0.2, 5.32);

  const nitroExhaustGeo = new THREE.BoxGeometry(0.75, 0.12, 0.45);
  nitroExhaustGeo.translate(0, 0.24, -1.88);

  const darkTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0x160c24,
    roughness: 0.22,
    metalness: 0.6,
    clearcoat: 0.9,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x84c4dc,
    roughness: 0.04,
    metalness: 0.15,
    transparent: true,
    opacity: 0.52,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.8,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0xc29eb4,
    roughness: 0.78,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x120b1d,
    roughness: 0.75,
  });
  const headlightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.55, 1.48, 1.35),
    toneMapped: false,
  });
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffe8b3,
    transparent: true,
    opacity: 0.015,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const nitroMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.2, 1.85, 1.95),
    toneMapped: false,
  });

  disposables.push(
    chassisGeo,
    stripeGeo,
    windshieldGeo,
    coupeRoofGeo,
    seatGeo,
    wheelGeo,
    headlightBarGeo,
    brakeLightBarGeo,
    coneLeftGeo,
    coneRightGeo,
    nitroExhaustGeo,
    darkTrimMat,
    glassMat,
    leatherMat,
    wheelMat,
    headlightMat,
    coneMat,
    nitroMat
  );

  const specs = [
    {
      name: 'Miami Vice Convertible',
      isConvertible: true,
      x: 4.75,
      z: 53.3,
      yaw: Math.PI, // Facing North (-Z) down Ocean Drive
      bodyHex: 0xff4d94, // Hot Flamingo Pink
      accentHex: 0x00f5d4, // Neon Teal side strake
    },
    {
      name: 'Sunset Strip Roadster',
      isConvertible: true,
      x: 4.75,
      z: 22.0,
      yaw: Math.PI,
      bodyHex: 0x00e5ff, // Electric Cyan
      accentHex: 0xff2a85,
    },
    {
      name: 'Ocean Drive Coupe',
      isConvertible: false,
      x: -4.15,
      z: 36.0,
      yaw: 0,
      bodyHex: 0xfff5f8, // Pearl White
      accentHex: 0xff2a85,
    },
    {
      name: 'Palms Boulevard Spider',
      isConvertible: true,
      x: 4.75,
      z: -16.0,
      yaw: Math.PI,
      bodyHex: 0xffbe0b, // Sunset Gold
      accentHex: 0x00f5d4,
    },
    {
      name: 'Deco District GT',
      isConvertible: false,
      x: -22.5,
      z: 40.0,
      yaw: Math.PI,
      bodyHex: 0xc77dff, // Neon Violet
      accentHex: 0x00f5d4,
    },
    {
      name: 'Starlight Cruiser',
      isConvertible: true,
      x: 4.75,
      z: -52.0,
      yaw: Math.PI,
      bodyHex: 0xff5c8a,
      accentHex: 0xfff5f8,
    },
  ];

  const cars: DrivableCarInstance[] = [];
  const fallbackCarVisualGroups: THREE.Group[] = [];
  const carPaintMats: THREE.MeshPhysicalMaterial[] = [];

  specs.forEach((spec, idx) => {
    const carGroup = new THREE.Group();
    const groundY = vehicleCollisions.groundHeightAt(spec.x, spec.z);
    carGroup.position.set(spec.x, groundY, spec.z);
    carGroup.rotation.y = spec.yaw;

    const fallbackVisualGroup = new THREE.Group();
    carGroup.add(fallbackVisualGroup);
    fallbackCarVisualGroups.push(fallbackVisualGroup);

    // Physical clearcoat automotive paint material
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: spec.bodyHex,
      roughness: 0.16,
      metalness: 0.74,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.65,
    });
    carPaintMats.push(bodyMat);

    const accentMat = new THREE.MeshStandardMaterial({
      color: spec.accentHex,
      emissive: spec.accentHex,
      emissiveIntensity: 0.18,
      roughness: 0.3,
      metalness: 0.5,
    });
    const brakeLightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.08, 0.08, 0.18),
      toneMapped: false,
    });
    disposables.push(bodyMat, accentMat, brakeLightMat);

    const chassisMesh = new THREE.Mesh(chassisGeo, bodyMat);
    chassisMesh.castShadow = true;
    chassisMesh.receiveShadow = true;
    const stripeMesh = new THREE.Mesh(stripeGeo, accentMat);
    stripeMesh.castShadow = true;
    stripeMesh.receiveShadow = true;
    const headlightMesh = new THREE.Mesh(headlightBarGeo, headlightMat);
    const brakeLightMesh = new THREE.Mesh(brakeLightBarGeo, brakeLightMat);

    fallbackVisualGroup.add(
      chassisMesh,
      stripeMesh,
      headlightMesh,
      brakeLightMesh
    );

    if (spec.isConvertible) {
      const windshieldMesh = new THREE.Mesh(windshieldGeo, glassMat);
      windshieldMesh.castShadow = true;
      const seatMesh = new THREE.Mesh(seatGeo, leatherMat);
      seatMesh.castShadow = true;
      seatMesh.receiveShadow = true;
      fallbackVisualGroup.add(windshieldMesh, seatMesh);
    } else {
      const roofMesh = new THREE.Mesh(coupeRoofGeo, darkTrimMat);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      fallbackVisualGroup.add(roofMesh);
    }

    const wheelOffsets = [
      [-0.76, 0.24, 1.05],
      [0.76, 0.24, 1.05],
      [-0.76, 0.24, -1.05],
      [0.76, 0.24, -1.05],
    ];
    const wheelMeshes: THREE.Object3D[] = [];
    for (const [wx, wy, wz] of wheelOffsets) {
      const wMesh = new THREE.Mesh(wheelGeo, wheelMat);
      wMesh.position.set(wx, wy, wz);
      wMesh.rotation.order = 'YXZ';
      wMesh.castShadow = true;
      wMesh.receiveShadow = true;
      fallbackVisualGroup.add(wMesh);
      wheelMeshes.push(wMesh);
    }

    // Headlight volumetric cones group
    const coneHolder = new THREE.Mesh(coneLeftGeo, coneMat);
    const coneRight = new THREE.Mesh(coneRightGeo, coneMat);
    coneHolder.add(coneRight);
    carGroup.add(coneHolder);

    // Nitro exhaust glow bar (hidden unless nitro is active)
    const nitroGlowMesh = new THREE.Mesh(nitroExhaustGeo, nitroMat);
    nitroGlowMesh.visible = false;
    carGroup.add(nitroGlowMesh);

    group.add(carGroup);

    cars.push({
      id: idx,
      name: spec.name,
      isConvertible: spec.isConvertible,
      group: carGroup,
      wheelMeshes,
      brakeLightMesh,
      brakeLightMat,
      headlightConeMesh: coneHolder,
      nitroGlowMesh,
      x: spec.x,
      y: groundY,
      z: spec.z,
      vx: 0,
      vz: 0,
      yaw: spec.yaw,
      speed: 0,
      steerAngle: 0,
    });
  });

  if (typeof document !== 'undefined') {
    document.body.setAttribute('data-player-car-gltf', 'fallback');
  }

  // Upgrade all 6 drivable cars with the official Three.js examples `ferrari.glb`
  loadExtractedCarGLTF()
    .then((carData) => {
      if (disposed) return;

      const sharedChromeMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        vertexColors: true,
        metalness: 0.9,
        roughness: 0.14,
        clearcoat: 0.85,
        envMapIntensity: 1.6,
      });
      const sharedTrimMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.5,
        metalness: 0.25,
      });
      const sharedTireMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.08,
      });

      disposables.push(sharedChromeMat, sharedTrimMat, sharedTireMat);

      cars.forEach((carInstance, idx) => {
        const gltfVisualGroup = new THREE.Group();
        gltfVisualGroup.name = 'FerrariGLTFVisual';

        const paintMesh = new THREE.Mesh(
          carData.paintBodyGeo,
          carPaintMats[idx]
        );
        paintMesh.castShadow = true;
        paintMesh.receiveShadow = true;

        const glassMesh = new THREE.Mesh(carData.glassGeo, glassMat);
        if (carInstance.isConvertible) {
          glassMesh.scale.set(1, 0.88, 1);
        }
        glassMesh.castShadow = false;
        glassMesh.receiveShadow = true;

        const chromeMesh = new THREE.Mesh(
          carData.chromeGeo,
          sharedChromeMat
        );
        chromeMesh.castShadow = false;
        chromeMesh.receiveShadow = true;

        const trimMesh = new THREE.Mesh(
          carData.trimInteriorGeo,
          sharedTrimMat
        );
        trimMesh.castShadow = false;
        trimMesh.receiveShadow = true;

        const headMesh = new THREE.Mesh(carData.headlightGeo, headlightMat);
        const tailMesh = new THREE.Mesh(
          carData.taillightGeo,
          carInstance.brakeLightMat
        );

        gltfVisualGroup.add(
          paintMesh,
          glassMesh,
          chromeMesh,
          trimMesh,
          headMesh,
          tailMesh
        );

        // 4 rotating & front-steering 3D wheels
        const newWheelPivots: THREE.Object3D[] = [];
        carData.wheelOffsets.forEach((wo) => {
          const wheelPivot = new THREE.Group();
          wheelPivot.position.set(wo.x, wo.y, wo.z);
          wheelPivot.rotation.order = 'YXZ';

          const tireMesh = new THREE.Mesh(
            wo.isLeft ? carData.leftWheelTireGeo : carData.rightWheelTireGeo,
            sharedTireMat
          );
          const rimMesh = new THREE.Mesh(
            wo.isLeft ? carData.leftWheelRimGeo : carData.rightWheelRimGeo,
            sharedChromeMat
          );
          tireMesh.castShadow = true;
          tireMesh.receiveShadow = true;
          rimMesh.castShadow = false;
          rimMesh.receiveShadow = true;

          wheelPivot.add(tireMesh, rimMesh);
          gltfVisualGroup.add(wheelPivot);
          newWheelPivots.push(wheelPivot);
        });

        fallbackCarVisualGroups[idx].visible = false;
        carInstance.group.add(gltfVisualGroup);
        carInstance.wheelMeshes = newWheelPivots;
        carInstance.brakeLightMesh = tailMesh;
      });

      if (typeof document !== 'undefined') {
        document.body.setAttribute('data-player-car-gltf', 'loaded');
      }
    })
    .catch(() => {
      // Keep fallback primitive cars seamlessly on load failure
    });

  // Real dynamic SpotLight attached to the active car's headlights (balanced so it never blows out sidewalks)
  const headlightSpot = new THREE.SpotLight(0xffe8b8, 0.85, 24, Math.PI / 5.2, 0.65, 1.4);
  headlightSpot.position.set(cars[0].x, cars[0].y + 0.65, cars[0].z);
  headlightSpot.target.position.set(
    cars[0].x + Math.sin(cars[0].yaw) * 12,
    cars[0].y,
    cars[0].z + Math.cos(cars[0].yaw) * 12
  );
  group.add(headlightSpot);
  group.add(headlightSpot.target);

  // Instanced Tire Smoke (64 particles) & Skid Marks (64 marks) during drifts
  const SMOKE_COUNT = 64;
  const smokeGeo = new THREE.DodecahedronGeometry(0.26, 0);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xf4dce8,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const smokeInst = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_COUNT);
  smokeInst.frustumCulled = false;

  const SKID_COUNT = 64;
  const skidGeo = new THREE.PlaneGeometry(0.24, 0.85);
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = new THREE.MeshBasicMaterial({
    color: 0x09040e,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const skidInst = new THREE.InstancedMesh(skidGeo, skidMat, SKID_COUNT);
  skidInst.frustumCulled = false;

  disposables.push(smokeGeo, smokeMat, skidGeo, skidMat);

  const smokePool: SmokeParticle[] = [];
  const skidPool: SkidMark[] = [];

  _dummy.position.set(0, -100, 0);
  _dummy.scale.set(0.001, 0.001, 0.001);
  _dummy.updateMatrix();

  for (let i = 0; i < SMOKE_COUNT; i++) {
    smokePool.push({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 0.65,
      initialScale: 0.6,
    });
    smokeInst.setMatrixAt(i, _dummy.matrix);
  }
  for (let i = 0; i < SKID_COUNT; i++) {
    skidPool.push({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      yaw: 0,
      age: 0,
    });
    skidInst.setMatrixAt(i, _dummy.matrix);
  }
  smokeInst.instanceMatrix.needsUpdate = true;
  skidInst.instanceMatrix.needsUpdate = true;

  group.add(smokeInst, skidInst);
  scene.add(group);

  let smokeCursor = 0;
  let skidCursor = 0;
  let emitAccumulator = 0;

  const state: DrivingState = {
    group,
    cars,
    isDriving: false,
    activeCarIndex: 0,
    nearestCarIndex: 0,
    nearestCarDistance: 2.2,
    canEnterVehicle: true,
    driveCameraMode: 'chase',
    lastDriveView: 'chase',
    smoothedChaseYaw: cars[0].yaw,
    smoothedCamPos: new THREE.Vector3(cars[0].x, cars[0].y + 2.6, cars[0].z + 7),
    smoothedLookTarget: new THREE.Vector3(cars[0].x, cars[0].y + 0.9, cars[0].z - 4),
    cameraShake: 0,
    shakeTimer: 0,
    speedUnitsPerSec: 0,
    speedKmh: 0,
    isDrifting: false,
    isNitroActive: false,
    nitroCharge: 1.0,
    driftAssistEnabled: true,
    nitroEnabled: true,
    hudEnabled: true,
    headlightSpot,
    dispose: () => {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };

  // Attach internal particle emitter helper onto state for updateDriving
  (state as unknown as {
    _updateParticles: (dt: number, car: DrivableCarInstance, emit: boolean) => void;
  })._updateParticles = (dt: number, car: DrivableCarInstance, emit: boolean) => {
    if (emit) {
      emitAccumulator += dt;
      if (emitAccumulator >= 0.028) {
        emitAccumulator = 0;
        const sinY = Math.sin(car.yaw);
        const cosY = Math.cos(car.yaw);
        // Rear axle world position (-1.15 along local forward)
        const rearX = car.x - sinY * 1.15;
        const rearZ = car.z - cosY * 1.15;
        // Lateral vector (+X in local car space)
        const latX = cosY * 0.64;
        const latZ = -sinY * 0.64;

        for (const side of [-1, 1]) {
          const wx = rearX + latX * side;
          const wz = rearZ + latZ * side;

          const p = smokePool[smokeCursor];
          smokeCursor = (smokeCursor + 1) % SMOKE_COUNT;
          p.active = true;
          p.x = wx;
          p.y = car.y + 0.18;
          p.z = wz;
          p.vx = -car.vx * 0.15 + (Math.sin(smokeCursor * 3.1) * 0.8);
          p.vy = 0.65 + (smokeCursor % 3) * 0.2;
          p.vz = -car.vz * 0.15 + (Math.cos(smokeCursor * 2.7) * 0.8);
          p.age = 0;
          p.maxAge = 0.55;
          p.initialScale = 0.65;

          const sk = skidPool[skidCursor];
          skidCursor = (skidCursor + 1) % SKID_COUNT;
          sk.active = true;
          sk.x = wx;
          sk.y = car.y + 0.022;
          sk.z = wz;
          sk.yaw = car.yaw;
          sk.age = 0;
        }
      }
    }

    let smokeDirty = false;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const p = smokePool[i];
      if (!p.active) continue;
      smokeDirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0.001, 0.001, 0.001);
        _dummy.updateMatrix();
        smokeInst.setMatrixAt(i, _dummy.matrix);
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const t = p.age / p.maxAge;
        const s = p.initialScale * (1 + t * 1.85) * (1 - t * 0.7);
        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(p.age * 2, p.age * 3, 0);
        _dummy.scale.set(s, s * 0.75, s);
        _dummy.updateMatrix();
        smokeInst.setMatrixAt(i, _dummy.matrix);
      }
    }
    if (smokeDirty) smokeInst.instanceMatrix.needsUpdate = true;

    let skidDirty = false;
    for (let i = 0; i < SKID_COUNT; i++) {
      const sk = skidPool[i];
      if (!sk.active) continue;
      skidDirty = true;
      sk.age += dt;
      if (sk.age >= 4.5) {
        sk.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0.001, 0.001, 0.001);
        _dummy.updateMatrix();
        skidInst.setMatrixAt(i, _dummy.matrix);
      } else {
        const shrink = sk.age > 3.5 ? 1 - (sk.age - 3.5) : 1;
        _dummy.position.set(sk.x, sk.y, sk.z);
        _dummy.rotation.set(0, sk.yaw, 0);
        _dummy.scale.set(shrink, 1, shrink);
        _dummy.updateMatrix();
        skidInst.setMatrixAt(i, _dummy.matrix);
      }
    }
    if (skidDirty) skidInst.instanceMatrix.needsUpdate = true;
  };

  return state;
}

/**
 * Toggles entering or exiting a drivable vehicle (`enterExitVehicle`) when pressing F:
 * - On foot within 3 units of a drivable car: hides the player, enters the car,
 *   switches camera to chase view, and triggers the 8-second driving controls hint.
 * - While driving: exits the car, places the player safely beside the driver door
 *   in walk mode, and restores walk camera mode.
 */
export function enterExitVehicle(
  drivingState: DrivingState,
  player: PlayerState,
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  playerCollisions: CollisionWorld
): boolean {
  if (!drivingState.isDriving) {
    if (!drivingState.canEnterVehicle) {
      return false;
    }

    const car = drivingState.cars[drivingState.nearestCarIndex];
    drivingState.isDriving = true;
    drivingState.activeCarIndex = drivingState.nearestCarIndex;
    drivingState.driveCameraMode = 'chase';
    drivingState.lastDriveView = 'chase';
    drivingState.smoothedChaseYaw = car.yaw;

    // Hide on-foot player mesh and disable OrbitControls
    player.group.visible = false;
    controls.enabled = false;

    // Snap chase camera smoothly behind the vehicle
    const sinY = Math.sin(car.yaw);
    const cosY = Math.cos(car.yaw);
    drivingState.smoothedCamPos.set(
      car.x - sinY * 6.8,
      car.y + 2.45,
      car.z - cosY * 6.8
    );
    drivingState.smoothedLookTarget.set(
      car.x + sinY * 4.5,
      car.y + 0.85,
      car.z + cosY * 4.5
    );
    camera.position.copy(drivingState.smoothedCamPos);
    camera.lookAt(drivingState.smoothedLookTarget);

    if (drivingState.onEnterVehicleCallback) {
      drivingState.onEnterVehicleCallback();
    }
    return true;
  } else {
    // Exit current vehicle and place player beside the driver door
    const car = drivingState.cars[drivingState.activeCarIndex];
    drivingState.isDriving = false;
    drivingState.isDrifting = false;
    drivingState.isNitroActive = false;
    drivingState.speedUnitsPerSec = 0;
    drivingState.speedKmh = 0;
    car.nitroGlowMesh.visible = false;

    // Driver-side offset (+X in car local space = cos(yaw), -sin(yaw))
    const sideOffsetX = Math.cos(car.yaw) * 1.95;
    const sideOffsetZ = -Math.sin(car.yaw) * 1.95;
    const desiredExitX = car.x + sideOffsetX;
    const desiredExitZ = car.z + sideOffsetZ;

    playerCollisions.resolvePosition(
      car.x,
      car.z,
      desiredExitX,
      desiredExitZ,
      _exitPos
    );

    const exitY = playerCollisions.groundHeightAt(_exitPos.x, _exitPos.z);
    player.position.set(_exitPos.x, exitY, _exitPos.z);
    player.velocity.set(0, 0, 0);
    player.isGrounded = true;
    // Align player look yaw with car forward direction
    // Note: player forward is (-sin(player.yaw), -cos(player.yaw)) whereas car forward is (+sin(car.yaw), +cos(car.yaw))
    player.yaw = car.yaw + Math.PI;
    player.pitch = 0.04;
    player.group.position.copy(player.position);

    // Restore player walk camera mode & default 50 deg FOV
    player.cameraMode = player.lastWalkMode;
    player.group.visible = player.cameraMode === 'third-person';
    controls.enabled = false;
    camera.fov = 50;
    camera.updateProjectionMatrix();

    return true;
  }
}

/**
 * Updates vehicle proximity detection, arcade driving physics, drift & nitro handling,
 * building/prop/shoreline collision bounce/slide, tire smoke instancing, and
 * chase / hood / fly camera tracking (`updateDriving`).
 * Zero per-frame heap allocations.
 */
export function updateDriving(
  drivingState: DrivingState,
  player: PlayerState,
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  vehicleCollisions: VehicleCollisionWorld,
  pressedKeys: Set<string>,
  delta: number
): void {
  const dt = Math.min(Math.max(delta, 0.001), 0.1);
  const particleUpdater = (
    drivingState as unknown as {
      _updateParticles: (
        dt: number,
        car: DrivableCarInstance,
        emit: boolean
      ) => void;
    }
  )._updateParticles;

  if (!drivingState.isDriving) {
    // Check distance from walking player to all drivable cars
    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < drivingState.cars.length; i++) {
      const c = drivingState.cars[i];
      const dx = player.position.x - c.x;
      const dz = player.position.z - c.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    const bestDist = Math.sqrt(bestDistSq);
    drivingState.nearestCarIndex = bestIdx;
    drivingState.nearestCarDistance = bestDist;
    drivingState.canEnterVehicle = bestDist <= 3.0;

    // Coast any rolling car to a stop and update particles
    const activeCar = drivingState.cars[drivingState.activeCarIndex];
    if (Math.abs(activeCar.speed) > 0.05) {
      activeCar.speed *= Math.exp(-5.0 * dt);
      activeCar.vx *= Math.exp(-5.0 * dt);
      activeCar.vz *= Math.exp(-5.0 * dt);
    } else {
      activeCar.speed = 0;
      activeCar.vx = 0;
      activeCar.vz = 0;
    }
    particleUpdater(dt, activeCar, false);
    return;
  }

  const car = drivingState.cars[drivingState.activeCarIndex];

  // 1. Read driving inputs
  const throttleInput =
    (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp') ? 1 : 0) -
    (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown') ? 1 : 0);
  const steerInput =
    (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft') ? 1 : 0) -
    (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight') ? 1 : 0);
  const handbrake = pressedKeys.has('Space');
  const wantsNitro =
    drivingState.nitroEnabled &&
    (pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight')) &&
    throttleInput > 0;

  // 2. Nitro boost management
  if (wantsNitro && drivingState.nitroCharge > 0.08) {
    drivingState.isNitroActive = true;
    drivingState.nitroCharge = Math.max(
      0,
      drivingState.nitroCharge - dt * 0.42
    );
  } else {
    drivingState.isNitroActive = false;
    if (!pressedKeys.has('ShiftLeft') && !pressedKeys.has('ShiftRight')) {
      drivingState.nitroCharge = Math.min(
        1.0,
        drivingState.nitroCharge + dt * 0.25
      );
    }
  }
  car.nitroGlowMesh.visible = drivingState.isNitroActive;

  // 3. Longitudinal arcade acceleration, braking, reverse & coasting
  const maxForwardSpeed = drivingState.isNitroActive ? 47.0 : 40.0;
  const maxReverseSpeed = -14.0;
  const accelRate = drivingState.isNitroActive ? 38.0 : 23.0;
  const brakeRate = 42.0;
  const reverseAccelRate = 16.0;
  const naturalDragRate = 7.5;

  let isBraking = false;

  if (throttleInput > 0) {
    if (car.speed < 0) {
      car.speed += brakeRate * dt;
      isBraking = true;
    } else {
      car.speed = Math.min(maxForwardSpeed, car.speed + accelRate * dt);
    }
  } else if (throttleInput < 0) {
    if (car.speed > 0.5) {
      car.speed = Math.max(0, car.speed - brakeRate * dt);
      isBraking = true;
    } else {
      car.speed = Math.max(
        maxReverseSpeed,
        car.speed - reverseAccelRate * dt
      );
    }
  } else {
    // Natural coasting slowdown when no throttle/brake key is pressed
    if (Math.abs(car.speed) > naturalDragRate * dt) {
      car.speed -= Math.sign(car.speed) * naturalDragRate * dt;
    } else {
      car.speed = 0;
    }
  }

  if (handbrake) {
    isBraking = true;
    const hbDecel = throttleInput > 0 ? 11.0 : 28.0;
    if (Math.abs(car.speed) > hbDecel * dt) {
      car.speed -= Math.sign(car.speed) * hbDecel * dt;
    } else {
      car.speed = 0;
    }
  }

  // Update HDR brake lights (bright crimson glow when braking or handbraking)
  if (isBraking) {
    car.brakeLightMat.color.setRGB(2.6, 0.12, 0.32);
  } else {
    car.brakeLightMat.color.setRGB(1.25, 0.08, 0.22);
  }

  // 4. Arcade steering with high-speed reduction & controlled drift
  const absSpeed = Math.abs(car.speed);
  const speedRatio = Math.min(1, absSpeed / 40.0);
  // Smoothly smooth steering input
  const steerBlend = 1 - Math.exp(-14.0 * dt);
  car.steerAngle += (steerInput - car.steerAngle) * steerBlend;

  if (absSpeed > 0.15) {
    const dirSign = car.speed >= 0 ? 1 : -1;
    // Steering rate reduces smoothly at high speed so car never spins uncontrollably
    const highSpeedReduction = 1.0 / (1.0 + speedRatio * 1.25);
    const lowSpeedRamp = Math.min(1.0, absSpeed / 3.2);
    const driftTurnBoost = handbrake ? 1.28 : 1.0;
    const baseTurnRate = 2.35;

    const yawDelta =
      car.steerAngle *
      baseTurnRate *
      highSpeedReduction *
      lowSpeedRamp *
      driftTurnBoost *
      dirSign *
      dt;
    car.yaw += yawDelta;
  }

  // 5. Lateral grip & drift vector blending
  const forwardX = Math.sin(car.yaw);
  const forwardZ = Math.cos(car.yaw);
  const targetVx = forwardX * car.speed;
  const targetVz = forwardZ * car.speed;

  // Drift Assist stabilizes slip recovery; handbrake loosens rear grip for stylish drifts
  const baseGrip = drivingState.driftAssistEnabled ? 10.5 : 6.8;
  const driftGrip = drivingState.driftAssistEnabled ? 2.8 : 1.85;
  const gripRate = handbrake ? driftGrip : baseGrip;
  const gripAlpha = 1 - Math.exp(-gripRate * dt);

  car.vx += (targetVx - car.vx) * gripAlpha;
  car.vz += (targetVz - car.vz) * gripAlpha;

  // Compute lateral slip speed to detect active drifting
  const lateralX = Math.cos(car.yaw);
  const lateralZ = -Math.sin(car.yaw);
  const lateralSlipSpeed = Math.abs(car.vx * lateralX + car.vz * lateralZ);
  drivingState.isDrifting =
    (handbrake && absSpeed > 5.0) ||
    (lateralSlipSpeed > 3.2 && absSpeed > 10.0);

  // 6. Move vehicle & resolve building/palm/lamp/shoreline collisions
  const oldX = car.x;
  const oldZ = car.z;
  const desiredX = oldX + car.vx * dt;
  const desiredZ = oldZ + car.vz * dt;

  vehicleCollisions.resolveVehicleMovement(
    oldX,
    oldZ,
    desiredX,
    desiredZ,
    car.vx,
    car.vz,
    _colResult
  );

  car.x = _colResult.x;
  car.z = _colResult.z;
  car.vx = _colResult.vx;
  car.vz = _colResult.vz;

  // Re-project forward speed after impact bounce/slide
  if (_colResult.impactIntensity > 0) {
    car.speed = car.vx * forwardX + car.vz * forwardZ;
    if (_colResult.impactIntensity > 4.0) {
      const shakeKick = Math.min(0.65, _colResult.impactIntensity * 0.022);
      drivingState.cameraShake = Math.max(drivingState.cameraShake, shakeKick);
    }
  }

  // Lock car to road, sidewalk, or beach surface elevation
  car.y = vehicleCollisions.groundHeightAt(car.x, car.z);

  // Subtle body roll when cornering & pitch on acceleration/braking
  const bodyRoll = -car.steerAngle * speedRatio * (handbrake ? 0.085 : 0.05);
  const bodyPitch = isBraking ? 0.025 : throttleInput > 0 ? -0.02 : 0;

  car.group.position.set(car.x, car.y, car.z);
  car.group.rotation.set(bodyPitch, car.yaw, bodyRoll);

  // Spin wheels around X axle and turn front wheels around vertical Y kingpin
  const wheelSpin = car.speed * dt * 3.2;
  for (let w = 0; w < car.wheelMeshes.length; w++) {
    const wm = car.wheelMeshes[w];
    wm.rotation.x += wheelSpin;
    if (w < 2) {
      wm.rotation.y = car.steerAngle * 0.42;
    }
  }

  // Update dynamic headlight spotlight position & target
  drivingState.headlightSpot.position.set(
    car.x + forwardX * 1.4,
    car.y + 0.65,
    car.z + forwardZ * 1.4
  );
  drivingState.headlightSpot.target.position.set(
    car.x + forwardX * 14.0,
    car.y,
    car.z + forwardZ * 14.0
  );

  // Sync hidden player position with the car so spatial queries & minimap stay unified
  player.position.set(car.x, car.y, car.z);

  // Compute display speed (max 40 u/s -> ~160 km/h, 47 u/s with nitro -> ~188 km/h)
  const actualSpeed = Math.hypot(car.vx, car.vz);
  drivingState.speedUnitsPerSec = actualSpeed;
  drivingState.speedKmh = Math.round(actualSpeed * 4.0);

  // Emit tire smoke & skid marks during drifts or hard braking at speed
  const shouldEmitSmoke =
    drivingState.isDrifting || (isBraking && actualSpeed > 12.0);
  particleUpdater(dt, car, shouldEmitSmoke);

  // 7. Decay camera impact shake
  if (drivingState.cameraShake > 0.001) {
    drivingState.shakeTimer += dt * 42.0;
    drivingState.cameraShake *= Math.exp(-8.5 * dt);
  } else {
    drivingState.cameraShake = 0;
  }
  const shakeOffsetX =
    Math.sin(drivingState.shakeTimer * 1.7) * drivingState.cameraShake;
  const shakeOffsetY =
    Math.cos(drivingState.shakeTimer * 2.3) * drivingState.cameraShake * 0.7;

  // 8. Update Driving Camera ('chase', 'hood', or 'fly')
  if (drivingState.driveCameraMode === 'fly') {
    controls.enabled = true;
    return;
  }
  controls.enabled = false;

  // Dynamic FOV widening with speed (50 deg at rest -> up to 66 deg at high speed/nitro)
  const targetFov =
    50 +
    Math.min(13, (actualSpeed / 40.0) * 12.5) +
    (drivingState.isNitroActive ? 3.5 : 0);
  camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-8.0 * dt));
  camera.updateProjectionMatrix();

  if (drivingState.driveCameraMode === 'chase') {
    // Shortest-angle lerp on chase yaw so camera lags slightly around turns and drifts
    let yawDiff = car.yaw - drivingState.smoothedChaseYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const yawLag = 1 - Math.exp(-6.5 * dt);
    drivingState.smoothedChaseYaw += yawDiff * yawLag;

    const chaseSin = Math.sin(drivingState.smoothedChaseYaw);
    const chaseCos = Math.cos(drivingState.smoothedChaseYaw);

    const followDist = 6.6 + speedRatio * 1.1;
    const followHeight = 2.4 + speedRatio * 0.25;

    const desiredCamX = car.x - chaseSin * followDist;
    const desiredCamY = car.y + followHeight;
    const desiredCamZ = car.z - chaseCos * followDist;

    // Prevent chase camera from clipping inside building walls
    let finalCamX = desiredCamX;
    let finalCamY = desiredCamY;
    let finalCamZ = desiredCamZ;
    for (let i = 0; i < vehicleCollisions.boxes.length; i++) {
      const b = vehicleCollisions.boxes[i];
      if (
        finalCamX >= b.minX - 0.4 &&
        finalCamX <= b.maxX + 0.4 &&
        finalCamZ >= b.minZ - 0.4 &&
        finalCamZ <= b.maxZ + 0.4
      ) {
        finalCamX = car.x - chaseSin * 3.2;
        finalCamY = car.y + 2.8;
        finalCamZ = car.z - chaseCos * 3.2;
        break;
      }
    }

    const posLerp = 1 - Math.exp(-11.0 * dt);
    drivingState.smoothedCamPos.x +=
      (finalCamX - drivingState.smoothedCamPos.x) * posLerp;
    drivingState.smoothedCamPos.y +=
      (finalCamY - drivingState.smoothedCamPos.y) * posLerp;
    drivingState.smoothedCamPos.z +=
      (finalCamZ - drivingState.smoothedCamPos.z) * posLerp;

    const targetLookX = car.x + forwardX * 4.8;
    const targetLookY = car.y + 0.85;
    const targetLookZ = car.z + forwardZ * 4.8;
    const lookLerp = 1 - Math.exp(-15.0 * dt);
    drivingState.smoothedLookTarget.x +=
      (targetLookX - drivingState.smoothedLookTarget.x) * lookLerp;
    drivingState.smoothedLookTarget.y +=
      (targetLookY - drivingState.smoothedLookTarget.y) * lookLerp;
    drivingState.smoothedLookTarget.z +=
      (targetLookZ - drivingState.smoothedLookTarget.z) * lookLerp;

    camera.position.set(
      drivingState.smoothedCamPos.x + shakeOffsetX,
      drivingState.smoothedCamPos.y + shakeOffsetY,
      drivingState.smoothedCamPos.z
    );
    camera.lookAt(
      drivingState.smoothedLookTarget.x + shakeOffsetX * 0.5,
      drivingState.smoothedLookTarget.y + shakeOffsetY * 0.5,
      drivingState.smoothedLookTarget.z
    );
  } else if (drivingState.driveCameraMode === 'hood') {
    // Hood view: mounted above the front hood looking down the road
    const hoodX = car.x + forwardX * 0.55 + shakeOffsetX * 0.5;
    const hoodY = car.y + 1.08 + shakeOffsetY * 0.5;
    const hoodZ = car.z + forwardZ * 0.55;

    camera.position.set(hoodX, hoodY, hoodZ);
    camera.lookAt(
      car.x + forwardX * 18.0 + shakeOffsetX,
      car.y + 0.95 + bodyPitch * 4.0 + shakeOffsetY,
      car.z + forwardZ * 18.0
    );
  }
}

/**
 * Cycles driving camera mode when pressing C while inside a vehicle:
 * 'chase' -> 'hood' -> 'fly' -> 'chase'
 */
export function cycleDrivingCameraMode(
  drivingState: DrivingState,
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  action: 'cycle-c' | 'quick-v' = 'cycle-c'
): DriveCameraMode {
  const car = drivingState.cars[drivingState.activeCarIndex];
  let nextMode: DriveCameraMode;

  if (action === 'quick-v') {
    nextMode =
      drivingState.driveCameraMode === 'fly'
        ? drivingState.lastDriveView
        : 'fly';
  } else {
    if (drivingState.driveCameraMode === 'chase') {
      nextMode = 'hood';
    } else if (drivingState.driveCameraMode === 'hood') {
      nextMode = 'fly';
    } else {
      nextMode = 'chase';
    }
  }

  drivingState.driveCameraMode = nextMode;
  if (nextMode === 'chase' || nextMode === 'hood') {
    drivingState.lastDriveView = nextMode;
    controls.enabled = false;
  } else {
    controls.enabled = true;
    controls.target.set(car.x, car.y + 1.0, car.z);
    camera.position.set(car.x + 18, car.y + 14, car.z + 22);
    controls.update();
  }

  return nextMode;
}
