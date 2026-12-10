import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';
import {
  buildTrafficNetwork,
  SampledPathPose,
  sampleRectangularLoop,
} from './lifePaths';
import {
  ExtractedCarGLTFData,
  loadExtractedCarGLTF,
} from './gltfModelLoader';

export interface TrafficBundle {
  group: THREE.Group;
  setTrafficDensity: (densityRatio: number) => void;
  getActiveCarCount: () => number;
  getCarPose: (carIndex: number, outPose: SampledPathPose) => void;
  update: (
    elapsedTime: number,
    playerCarPos?: { x: number; z: number }
  ) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _wheelDummy = new THREE.Object3D();
const _color = new THREE.Color();
const _pose: SampledPathPose = {
  x: 0,
  z: 0,
  rotationY: 0,
  speedMultiplier: 1,
};

/**
 * Adds 84 traffic cars (`createTraffic`) driving along road lanes using InstancedMesh:
 * - Asynchronously loads the official Three.js examples `ferrari.glb` (via GLTFLoader + DRACOLoader)
 *   and instances its exterior body (MeshPhysicalMaterial with clearcoat and varied colors),
 *   windshield/window glass (MeshPhysicalMaterial with clearcoat), chrome, interior trim,
 *   glowing headlights/taillights, and 4 rotating 3D wheels per car.
 * - Falls back automatically to the primitive 1980s car InstancedMeshes while loading
 *   or if the glTF model fails to load.
 */
export function createTraffic(
  scene: THREE.Scene,
  layout: CityLayoutData
): TrafficBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastTrafficLayer';

  const disposables: Array<{ dispose: () => void }> = [];
  let disposed = false;

  // Hide the initial 24 static straight-line placeholder vehicles from createCity
  const existingCity = scene.getObjectByName('NeonCoastCity');
  if (existingCity) {
    existingCity.traverse((child) => {
      if (
        child instanceof THREE.InstancedMesh &&
        child.count === layout.vehicles.length
      ) {
        child.visible = false;
      }
    });
  }

  const { loops, cars } = buildTrafficNetwork(layout);
  const totalCars = cars.length; // 84 cars

  // ---------------------------------------------------------------------------
  // 1. Primitive Fallback Instanced Meshes (active immediately & on load error)
  // ---------------------------------------------------------------------------
  const bodyGeo = new THREE.BoxGeometry(1.38, 0.42, 3.0);
  bodyGeo.translate(0, 0.3, 0);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.18,
    metalness: 0.68,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });

  const cabinGeo = new THREE.BoxGeometry(1.16, 0.34, 1.35);
  cabinGeo.translate(0, 0.64, -0.15);
  const cabinMat = new THREE.MeshPhysicalMaterial({
    color: 0x162230,
    roughness: 0.06,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
  });

  const headlightGeo = new THREE.BoxGeometry(1.18, 0.14, 0.12);
  headlightGeo.translate(0, 0.34, 1.51);
  const headlightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.15, 1.1, 0.98),
    toneMapped: false,
  });

  const taillightGeo = new THREE.BoxGeometry(1.24, 0.14, 0.12);
  taillightGeo.translate(0, 0.36, -1.51);
  const taillightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.2, 0.12, 0.18),
    toneMapped: false,
  });

  const wheelGeo = new THREE.BoxGeometry(1.48, 0.28, 1.9);
  wheelGeo.translate(0, 0.16, 0);
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x181a1f,
    roughness: 0.78,
  });

  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, totalCars);
  const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, totalCars);
  const headlightInst = new THREE.InstancedMesh(
    headlightGeo,
    headlightMat,
    totalCars
  );
  const taillightInst = new THREE.InstancedMesh(
    taillightGeo,
    taillightMat,
    totalCars
  );
  const wheelInst = new THREE.InstancedMesh(wheelGeo, wheelMat, totalCars);

  const fallbackMeshes = [
    bodyInst,
    cabinInst,
    headlightInst,
    taillightInst,
    wheelInst,
  ];

  bodyInst.castShadow = true;
  bodyInst.receiveShadow = true;
  cabinInst.castShadow = true;
  cabinInst.receiveShadow = true;
  wheelInst.castShadow = true;
  wheelInst.receiveShadow = true;

  fallbackMeshes.forEach((inst) => {
    inst.frustumCulled = false;
    group.add(inst);
  });

  cars.forEach((car, idx) => {
    _color.set(car.colorHex);
    bodyInst.setColorAt(idx, _color);
  });
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;

  disposables.push(
    bodyGeo,
    bodyMat,
    cabinGeo,
    cabinMat,
    headlightGeo,
    headlightMat,
    taillightGeo,
    taillightMat,
    wheelGeo,
    wheelMat
  );

  // ---------------------------------------------------------------------------
  // 2. Real glTF Instanced Traffic Cars (loaded via GLTFLoader + DRACOLoader)
  // ---------------------------------------------------------------------------
  let gltfLoaded = false;
  let gltfCarData: ExtractedCarGLTFData | null = null;
  let gltfPaintInst: THREE.InstancedMesh | null = null;
  let gltfGlassInst: THREE.InstancedMesh | null = null;
  let gltfChromeInst: THREE.InstancedMesh | null = null;
  let gltfTrimInst: THREE.InstancedMesh | null = null;
  let gltfHeadlightInst: THREE.InstancedMesh | null = null;
  let gltfTaillightInst: THREE.InstancedMesh | null = null;
  let gltfLeftTireInst: THREE.InstancedMesh | null = null;
  let gltfLeftRimInst: THREE.InstancedMesh | null = null;
  let gltfRightTireInst: THREE.InstancedMesh | null = null;
  let gltfRightRimInst: THREE.InstancedMesh | null = null;

  // Per-car cumulative wheel spin angle (radians) so wheels rotate accurately
  const carWheelSpin = new Float32Array(totalCars);

  // Per-car normalized progress along its loop
  const carProgress = new Float64Array(totalCars);
  for (let i = 0; i < totalCars; i++) {
    carProgress[i] = cars[i].phaseOffset;
  }
  let lastElapsed = 0;
  let activeCarCount = totalCars;

  const syncInstanceCounts = () => {
    if (!gltfLoaded) {
      fallbackMeshes.forEach((m) => {
        m.count = activeCarCount;
      });
    } else {
      if (gltfPaintInst) gltfPaintInst.count = activeCarCount;
      if (gltfGlassInst) gltfGlassInst.count = activeCarCount;
      if (gltfChromeInst) gltfChromeInst.count = activeCarCount;
      if (gltfTrimInst) gltfTrimInst.count = activeCarCount;
      if (gltfHeadlightInst) gltfHeadlightInst.count = activeCarCount;
      if (gltfTaillightInst) gltfTaillightInst.count = activeCarCount;
      const wheelPairCount = activeCarCount * 2;
      if (gltfLeftTireInst) gltfLeftTireInst.count = wheelPairCount;
      if (gltfLeftRimInst) gltfLeftRimInst.count = wheelPairCount;
      if (gltfRightTireInst) gltfRightTireInst.count = wheelPairCount;
      if (gltfRightRimInst) gltfRightRimInst.count = wheelPairCount;
    }
  };

  if (typeof document !== 'undefined') {
    document.body.setAttribute('data-traffic-gltf', 'fallback');
  }

  loadExtractedCarGLTF()
    .then((carData) => {
      if (disposed) return;
      gltfCarData = carData;

      // Clearcoat Automotive Paint Material (MeshPhysicalMaterial)
      const paintMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        metalness: 0.72,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.6,
      });

      // Clearcoat Automotive Glass Material (MeshPhysicalMaterial)
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0x8cb8d0,
        metalness: 0.15,
        roughness: 0.04,
        transparent: true,
        opacity: 0.52,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        envMapIntensity: 1.8,
      });

      // Chrome & Alloy Rim Material (MeshPhysicalMaterial)
      const chromeMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        vertexColors: true,
        metalness: 0.88,
        roughness: 0.16,
        clearcoat: 0.8,
        envMapIntensity: 1.5,
      });

      // Dark Trim, Grills & Leather Interior Material
      const trimMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.52,
        metalness: 0.25,
      });

      // Rubber Tire Material
      const tireMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.08,
      });

      disposables.push(paintMat, glassMat, chromeMat, trimMat, tireMat);

      gltfPaintInst = new THREE.InstancedMesh(
        carData.paintBodyGeo,
        paintMat,
        totalCars
      );
      gltfGlassInst = new THREE.InstancedMesh(
        carData.glassGeo,
        glassMat,
        totalCars
      );
      gltfChromeInst = new THREE.InstancedMesh(
        carData.chromeGeo,
        chromeMat,
        totalCars
      );
      gltfTrimInst = new THREE.InstancedMesh(
        carData.trimInteriorGeo,
        trimMat,
        totalCars
      );
      gltfHeadlightInst = new THREE.InstancedMesh(
        carData.headlightGeo,
        headlightMat,
        totalCars
      );
      gltfTaillightInst = new THREE.InstancedMesh(
        carData.taillightGeo,
        taillightMat,
        totalCars
      );

      // 2 left wheels (FL, RL) and 2 right wheels (FR, RR) per car -> totalCars * 2 instances each
      gltfLeftTireInst = new THREE.InstancedMesh(
        carData.leftWheelTireGeo,
        tireMat,
        totalCars * 2
      );
      gltfLeftRimInst = new THREE.InstancedMesh(
        carData.leftWheelRimGeo,
        chromeMat,
        totalCars * 2
      );
      gltfRightTireInst = new THREE.InstancedMesh(
        carData.rightWheelTireGeo,
        tireMat,
        totalCars * 2
      );
      gltfRightRimInst = new THREE.InstancedMesh(
        carData.rightWheelRimGeo,
        chromeMat,
        totalCars * 2
      );

      // Apply varied paint colors across all 84 traffic cars
      cars.forEach((car, idx) => {
        _color.set(car.colorHex);
        gltfPaintInst!.setColorAt(idx, _color);
      });
      if (gltfPaintInst.instanceColor) {
        gltfPaintInst.instanceColor.needsUpdate = true;
      }

      const allGltfInsts = [
        gltfPaintInst,
        gltfGlassInst,
        gltfChromeInst,
        gltfTrimInst,
        gltfHeadlightInst,
        gltfTaillightInst,
        gltfLeftTireInst,
        gltfLeftRimInst,
        gltfRightTireInst,
        gltfRightRimInst,
      ];

      allGltfInsts.forEach((inst) => {
        inst.castShadow = inst === gltfPaintInst;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        group.add(inst);
      });

      // Hide fallback primitive meshes and switch to real glTF instanced cars
      fallbackMeshes.forEach((m) => {
        m.visible = false;
      });
      gltfLoaded = true;
      syncInstanceCounts();
      updateMatricesForCurrentPoses();

      if (typeof document !== 'undefined') {
        document.body.setAttribute('data-traffic-gltf', 'loaded');
      }
    })
    .catch(() => {
      // Keep fallback primitive cars seamlessly if glTF loading fails
    });

  const setTrafficDensity = (densityRatio: number) => {
    const clamped = Math.max(0, Math.min(1, densityRatio));
    activeCarCount = Math.round(clamped * totalCars);
    syncInstanceCounts();
  };

  const updateMatricesForCurrentPoses = () => {
    for (let i = 0; i < activeCarCount; i++) {
      const car = cars[i];
      const loop = loops[car.loopIndex];
      sampleRectangularLoop(loop, carProgress[i], _pose);

      _dummy.position.set(_pose.x, 0.03, _pose.z);
      _dummy.rotation.set(0, _pose.rotationY, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();

      if (gltfLoaded && gltfCarData) {
        gltfPaintInst!.setMatrixAt(i, _dummy.matrix);
        gltfChromeInst!.setMatrixAt(i, _dummy.matrix);
        gltfTrimInst!.setMatrixAt(i, _dummy.matrix);
        gltfHeadlightInst!.setMatrixAt(i, _dummy.matrix);
        gltfTaillightInst!.setMatrixAt(i, _dummy.matrix);

        if (car.isConvertible) {
          // Open-top convertible variant: slightly lower raked sport windshield
          _dummy.scale.set(1, 0.88, 1);
          _dummy.updateMatrix();
          gltfGlassInst!.setMatrixAt(i, _dummy.matrix);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
        } else {
          gltfGlassInst!.setMatrixAt(i, _dummy.matrix);
        }

        // Compute rotating 3D wheel matrices for all 4 wheels of car i
        const sinY = Math.sin(_pose.rotationY);
        const cosY = Math.cos(_pose.rotationY);
        const spin = carWheelSpin[i];

        let leftSlot = i * 2;
        let rightSlot = i * 2;

        for (let w = 0; w < 4; w++) {
          const wo = gltfCarData.wheelOffsets[w];
          const wx = _pose.x + wo.x * cosY + wo.z * sinY;
          const wy = 0.03 + wo.y;
          const wz = _pose.z - wo.x * sinY + wo.z * cosY;

          _wheelDummy.position.set(wx, wy, wz);
          _wheelDummy.rotation.order = 'YXZ';
          _wheelDummy.rotation.set(spin, _pose.rotationY, 0);
          _wheelDummy.scale.set(1, 1, 1);
          _wheelDummy.updateMatrix();

          if (wo.isLeft) {
            gltfLeftTireInst!.setMatrixAt(leftSlot, _wheelDummy.matrix);
            gltfLeftRimInst!.setMatrixAt(leftSlot, _wheelDummy.matrix);
            leftSlot++;
          } else {
            gltfRightTireInst!.setMatrixAt(rightSlot, _wheelDummy.matrix);
            gltfRightRimInst!.setMatrixAt(rightSlot, _wheelDummy.matrix);
            rightSlot++;
          }
        }
      } else {
        bodyInst.setMatrixAt(i, _dummy.matrix);
        headlightInst.setMatrixAt(i, _dummy.matrix);
        taillightInst.setMatrixAt(i, _dummy.matrix);
        wheelInst.setMatrixAt(i, _dummy.matrix);

        if (car.isConvertible) {
          _dummy.position.set(
            _pose.x + Math.sin(_pose.rotationY) * 0.42,
            -0.08,
            _pose.z + Math.cos(_pose.rotationY) * 0.42
          );
          _dummy.rotation.set(-0.28, _pose.rotationY, 0);
          _dummy.scale.set(0.96, 0.55, 0.28);
          _dummy.updateMatrix();
        }
        cabinInst.setMatrixAt(i, _dummy.matrix);
      }
    }

    if (gltfLoaded) {
      gltfPaintInst!.instanceMatrix.needsUpdate = true;
      gltfGlassInst!.instanceMatrix.needsUpdate = true;
      gltfChromeInst!.instanceMatrix.needsUpdate = true;
      gltfTrimInst!.instanceMatrix.needsUpdate = true;
      gltfHeadlightInst!.instanceMatrix.needsUpdate = true;
      gltfTaillightInst!.instanceMatrix.needsUpdate = true;
      gltfLeftTireInst!.instanceMatrix.needsUpdate = true;
      gltfLeftRimInst!.instanceMatrix.needsUpdate = true;
      gltfRightTireInst!.instanceMatrix.needsUpdate = true;
      gltfRightRimInst!.instanceMatrix.needsUpdate = true;
    } else {
      bodyInst.instanceMatrix.needsUpdate = true;
      cabinInst.instanceMatrix.needsUpdate = true;
      headlightInst.instanceMatrix.needsUpdate = true;
      taillightInst.instanceMatrix.needsUpdate = true;
      wheelInst.instanceMatrix.needsUpdate = true;
    }
  };

  const update = (
    elapsedTime: number,
    playerCarPos?: { x: number; z: number }
  ) => {
    const dt = Math.max(0, Math.min(0.1, elapsedTime - lastElapsed));
    lastElapsed = elapsedTime;
    const wheelRadius = gltfCarData ? gltfCarData.wheelRadius : 0.28;

    for (let i = 0; i < activeCarCount; i++) {
      const car = cars[i];
      const loop = loops[car.loopIndex];

      sampleRectangularLoop(loop, carProgress[i], _pose);

      let speedFactor = 1.0;
      if (playerCarPos) {
        const dx = playerCarPos.x - _pose.x;
        const dz = playerCarPos.z - _pose.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < 110.0) {
          const sinY = Math.sin(_pose.rotationY);
          const cosY = Math.cos(_pose.rotationY);
          const forwardDist = dx * sinY + dz * cosY;
          const lateralDist = Math.abs(dx * cosY - dz * sinY);

          if (forwardDist > -1.2 && forwardDist < 10.5 && lateralDist < 3.6) {
            if (forwardDist < 4.8) {
              speedFactor = 0.0;
            } else {
              speedFactor = Math.max(0, (forwardDist - 4.8) / 5.7);
            }
          }
        }
      }

      const distanceTraveled = dt * 12.0 * speedFactor * _pose.speedMultiplier;
      const stepU = ((dt * 12.0 * speedFactor) / loop.totalLength) % 1.0;
      carProgress[i] = (carProgress[i] + stepU) % 1.0;
      carWheelSpin[i] =
        (carWheelSpin[i] + distanceTraveled / wheelRadius) % (Math.PI * 200);
    }

    updateMatricesForCurrentPoses();
  };

  const getCarPose = (carIndex: number, outPose: SampledPathPose) => {
    const count = Math.max(1, activeCarCount);
    const idx = ((carIndex % count) + count) % count;
    const car = cars[idx];
    const loop = loops[car.loopIndex];
    sampleRectangularLoop(loop, carProgress[idx], outPose);
  };

  update(0);
  scene.add(group);

  return {
    group,
    setTrafficDensity,
    getActiveCarCount: () => activeCarCount,
    getCarPose,
    update,
    dispose: () => {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };
}
