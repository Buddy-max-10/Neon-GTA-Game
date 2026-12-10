import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';
import {
  createRectangularLoop,
  RectangularLoopPath,
  SampledPathPose,
  sampleRectangularLoop,
} from './lifePaths';
import {
  ExtractedPedestrianGLTFData,
  GLTF_ASSET_URLS,
  loadExtractedPedestrianGLTF,
} from './gltfModelLoader';

export interface PedestriansBundle {
  group: THREE.Group;
  setVisible: (visible: boolean) => void;
  getActivePositions: () => Array<{ x: number; y: number; z: number }>;
  triggerPanicNear: (
    originX: number,
    originZ: number,
    radius?: number
  ) => number;
  getPanickingCount: () => number;
  update: (
    elapsedTime: number,
    playerCarPos?: { x: number; z: number }
  ) => void;
  dispose: () => void;
}

interface WalkerSpec {
  loopIndex: number;
  phaseOffset: number;
  speed: number;
  baseY: number;
  shirtHex: string;
  stridePhase: number;
  variantIndex: number;
  variantLocalIndex: number;
  panicTimer: number;
  scatterOffsetX: number;
  scatterOffsetZ: number;
  scatterVelX: number;
  scatterVelZ: number;
  extraLoopAdvance: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _pose: SampledPathPose = {
  x: 0,
  z: 0,
  rotationY: 0,
  speedMultiplier: 1,
};

/**
 * Adds 136 pedestrians (`createPedestrians`) strolling along sidewalk block
 * perimeters and the beach promenade strip:
 * - Asynchronously loads real glTF human character models (`Beach.glb`,
 *   `modular_men/Casual.glb`, `modular_women/Casual.glb`, and official Three.js
 *   `Soldier.glb` via GLTFLoader), normalizes height to 1.70m with feet at y = 0,
 *   folds arms into a natural walking posture, and instances them across all 136
 *   walkers with varied outfit colors and a GPU vertex-shader walking stride animation.
 * - Falls back automatically to the primitive capsule/sphere walkers while loading
 *   or if the glTF models fail to load.
 */
export function createPedestrians(
  scene: THREE.Scene,
  layout: CityLayoutData
): PedestriansBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastPedestriansLayer';

  const disposables: Array<{ dispose: () => void }> = [];
  let disposed = false;
  const rand = createSeededRandom(1991);

  const loops: RectangularLoopPath[] = [];
  const loopElevations: number[] = [];

  // 1. Sidewalk perimeter loops around beachfront & mid-rise city blocks
  layout.sidewalks.forEach((sw) => {
    if (sw.col <= 3) {
      const margin = sw.width / 2 - 0.55;
      loops.push(
        createRectangularLoop(
          sw.x - margin,
          sw.x + margin,
          sw.z - margin,
          sw.z + margin,
          (sw.col + sw.row) % 2 === 0
        )
      );
      loopElevations.push(0.36);
    }
  });

  // 2. Beach promenade & upper sand boardwalk loops
  const minZ = layout.cityMinZ + 14;
  const maxZ = layout.cityMaxZ - 14;
  const seawallX = layout.coastalRoadX + layout.roadWidth / 2 + 1.6;
  const beachWalkX = layout.beachCenterX - 3.2;

  loops.push(
    createRectangularLoop(seawallX - 0.7, seawallX + 0.7, minZ, maxZ, true),
    createRectangularLoop(
      beachWalkX - 1.5,
      beachWalkX + 1.5,
      minZ + 10,
      maxZ - 10,
      false
    )
  );
  loopElevations.push(0.35, 0.14);

  const walkerColors = [
    '#e85d75',
    '#2ec4b6',
    '#f4f1de',
    '#e9c46a',
    '#8ecae6',
    '#95d5b2',
    '#f28482',
    '#b5838d',
  ];

  const totalWalkers = 136;
  const walkers: WalkerSpec[] = [];
  const variantCounts = [0, 0, 0, 0];

  for (let i = 0; i < totalWalkers; i++) {
    const isBeachWalker = i < 36;
    const loopIndex = isBeachWalker
      ? loops.length - 1 - (i % 2)
      : i % (loops.length - 2);
    const variantIndex = isBeachWalker ? i % 3 : i % 4;
    const variantLocalIndex = variantCounts[variantIndex]++;

    walkers.push({
      loopIndex,
      phaseOffset: rand(),
      speed: 1.35 + rand() * 0.85,
      baseY: loopElevations[loopIndex],
      shirtHex: walkerColors[i % walkerColors.length],
      stridePhase: rand() * Math.PI * 2,
      variantIndex,
      variantLocalIndex,
      panicTimer: 0,
      scatterOffsetX: 0,
      scatterOffsetZ: 0,
      scatterVelX: 0,
      scatterVelZ: 0,
      extraLoopAdvance: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // 1. Primitive Fallback Instanced Pedestrians (Torso Capsule + Head Sphere)
  // ---------------------------------------------------------------------------
  const torsoGeo = new THREE.CapsuleGeometry(0.22, 0.48, 4, 6);
  torsoGeo.translate(0, 0.46, 0);
  const torsoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
  });

  const headGeo = new THREE.SphereGeometry(0.16, 6, 6);
  headGeo.translate(0, 0.92, 0);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffdfd3,
    roughness: 0.55,
  });

  const torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, totalWalkers);
  const headInst = new THREE.InstancedMesh(headGeo, headMat, totalWalkers);
  torsoInst.castShadow = true;
  torsoInst.receiveShadow = true;
  headInst.castShadow = true;
  headInst.receiveShadow = true;
  torsoInst.frustumCulled = false;
  headInst.frustumCulled = false;

  walkers.forEach((w, idx) => {
    _color.set(w.shirtHex);
    torsoInst.setColorAt(idx, _color);
  });
  if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;

  group.add(torsoInst, headInst);
  disposables.push(torsoGeo, torsoMat, headGeo, headMat);

  if (typeof document !== 'undefined') {
    document.body.setAttribute('data-pedestrians-gltf', 'fallback');
  }

  // ---------------------------------------------------------------------------
  // 2. Real glTF Instanced Pedestrians with GPU Walking Stride Animation
  // ---------------------------------------------------------------------------
  const uWalkTime = { value: 0 };

  const injectWalkingStrideShader = (mat: THREE.MeshStandardMaterial) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWalkTime = uWalkTime;
      shader.vertexShader =
        'uniform float uWalkTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float walkPhase = instanceMatrix[3][0] * 0.75 + instanceMatrix[3][2] * 0.75;
          float strideCycle = sin(uWalkTime * 6.8 + walkPhase);
          // Alternate left/right leg swing below hip height (y < 0.86m)
          if (position.y < 0.86 && abs(position.x) > 0.015) {
            float legSign = sign(position.x);
            float legFactor = clamp((0.86 - position.y) / 0.86, 0.0, 1.0);
            transformed.z += strideCycle * legSign * legFactor * 0.24;
            transformed.y += max(0.0, -strideCycle * legSign) * legFactor * 0.06;
          }
          // Counter-swing lowered arms outside torso width (abs(x) > 0.16m, 0.72m < y < 1.38m)
          if (position.y >= 0.72 && position.y < 1.38 && abs(position.x) > 0.165) {
            float armSign = sign(position.x);
            float armFactor = clamp((1.38 - position.y) / 0.62, 0.0, 1.0);
            transformed.z -= strideCycle * armSign * armFactor * 0.20;
          }
          `
        );
    };
  };

  interface GLTFVariantMeshes {
    apparelInst: THREE.InstancedMesh;
    bodyBaseInst: THREE.InstancedMesh | null;
  }

  let gltfLoaded = false;
  const gltfVariants: GLTFVariantMeshes[] = [];

  Promise.all([
    loadExtractedPedestrianGLTF(GLTF_ASSET_URLS.pedestrianBeachMan, false),
    loadExtractedPedestrianGLTF(GLTF_ASSET_URLS.pedestrianCasualMan, false),
    loadExtractedPedestrianGLTF(GLTF_ASSET_URLS.pedestrianCasualWoman, false),
    loadExtractedPedestrianGLTF(GLTF_ASSET_URLS.pedestrianSoldier, true),
  ])
    .then((loadedModels: ExtractedPedestrianGLTFData[]) => {
      if (disposed) return;

      const apparelMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.65,
        metalness: 0.05,
      });
      injectWalkingStrideShader(apparelMat);

      const baseMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.58,
        metalness: 0.06,
      });
      injectWalkingStrideShader(baseMat);

      disposables.push(apparelMat, baseMat);

      loadedModels.forEach((modelData, vIdx) => {
        const count = variantCounts[vIdx];
        const apparelInst = new THREE.InstancedMesh(
          modelData.apparelGeo,
          apparelMat,
          count
        );
        apparelInst.castShadow = true;
        apparelInst.receiveShadow = true;
        apparelInst.frustumCulled = false;
        group.add(apparelInst);

        let bodyBaseInst: THREE.InstancedMesh | null = null;
        if (
          modelData.bodyBaseGeo.attributes.position &&
          modelData.bodyBaseGeo.attributes.position.count > 0
        ) {
          bodyBaseInst = new THREE.InstancedMesh(
            modelData.bodyBaseGeo,
            baseMat,
            count
          );
          bodyBaseInst.castShadow = true;
          bodyBaseInst.receiveShadow = true;
          bodyBaseInst.frustumCulled = false;
          group.add(bodyBaseInst);
        }

        gltfVariants.push({ apparelInst, bodyBaseInst });
      });

      // Tint each pedestrian's shirt/apparel with their assigned color
      walkers.forEach((w) => {
        const vm = gltfVariants[w.variantIndex];
        if (vm) {
          _color.set(w.shirtHex);
          vm.apparelInst.setColorAt(w.variantLocalIndex, _color);
        }
      });
      gltfVariants.forEach((vm) => {
        if (vm.apparelInst.instanceColor) {
          vm.apparelInst.instanceColor.needsUpdate = true;
        }
      });

      // Hide fallback primitive capsule/sphere meshes
      torsoInst.visible = false;
      headInst.visible = false;
      gltfLoaded = true;
      update(uWalkTime.value);

      if (typeof document !== 'undefined') {
        document.body.setAttribute('data-pedestrians-gltf', 'loaded');
      }
    })
    .catch(() => {
      // Keep fallback primitive pedestrians seamlessly if glTF loading fails
    });

  const setVisible = (visible: boolean) => {
    group.visible = visible;
  };

  const walkerPositions: Array<{ x: number; y: number; z: number }> = walkers.map(
    (w) => ({ x: 0, y: w.baseY, z: 0 })
  );

  let lastElapsedTime = 0;

  /**
   * Triggers panic & scatter on all pedestrians within `radius` (default 28m) of `(originX, originZ)`.
   * Panicked pedestrians flee away from the shot origin at sprint speed for ~7.5 seconds.
   * Returns the number of pedestrians within range that panicked.
   */
  const triggerPanicNear = (
    originX: number,
    originZ: number,
    radius = 28
  ): number => {
    if (!group.visible) return 0;
    const rSq = radius * radius;
    let affected = 0;

    for (let i = 0; i < totalWalkers; i++) {
      const pos = walkerPositions[i];
      const dx = pos.x - originX;
      const dz = pos.z - originZ;
      const distSq = dx * dx + dz * dz;
      if (distSq <= rSq) {
        const w = walkers[i];
        const dist = Math.max(0.25, Math.sqrt(distSq));
        const awayX = dx / dist;
        const awayZ = dz / dist;
        w.panicTimer = 7.5;
        w.scatterVelX = awayX * 2.2;
        w.scatterVelZ = awayZ * 2.2;
        affected++;
      }
    }

    return affected;
  };

  const getPanickingCount = (): number => {
    if (!group.visible) return 0;
    let count = 0;
    for (let i = 0; i < totalWalkers; i++) {
      if (walkers[i].panicTimer > 0) count++;
    }
    return count;
  };

  const update = (
    elapsedTime: number,
    playerCarPos?: { x: number; z: number }
  ) => {
    if (!group.visible) return;
    const dt = Math.min(0.1, Math.max(0, elapsedTime - lastElapsedTime));
    lastElapsedTime = elapsedTime;
    uWalkTime.value = elapsedTime;

    for (let i = 0; i < totalWalkers; i++) {
      const w = walkers[i];
      const loop = loops[w.loopIndex];

      if (w.panicTimer > 0) {
        w.panicTimer = Math.max(0, w.panicTimer - dt);
        // Sprint along path at 2.6x speed while panicking and scatter outward
        w.extraLoopAdvance += dt * w.speed * 1.65;
        w.scatterOffsetX = Math.max(
          -1.8,
          Math.min(1.8, w.scatterOffsetX + w.scatterVelX * dt)
        );
        w.scatterOffsetZ = Math.max(
          -1.8,
          Math.min(1.8, w.scatterOffsetZ + w.scatterVelZ * dt)
        );
        w.scatterVelX *= Math.exp(-1.5 * dt);
        w.scatterVelZ *= Math.exp(-1.5 * dt);
      } else if (
        Math.abs(w.scatterOffsetX) > 0.005 ||
        Math.abs(w.scatterOffsetZ) > 0.005
      ) {
        // Return smoothly to sidewalk loop after panic subsides
        const recover = Math.exp(-1.8 * dt);
        w.scatterOffsetX *= recover;
        w.scatterOffsetZ *= recover;
      }

      const u =
        (w.phaseOffset +
          ((elapsedTime * w.speed + w.extraLoopAdvance) / loop.totalLength)) %
        1.0;

      sampleRectangularLoop(loop, u, _pose);

      let wx = _pose.x + w.scatterOffsetX;
      let wz = _pose.z + w.scatterOffsetZ;
      let rotY = _pose.rotationY;

      if (w.panicTimer > 0 && Math.hypot(w.scatterVelX, w.scatterVelZ) > 0.35) {
        rotY = Math.atan2(w.scatterVelX, w.scatterVelZ);
      }

      // Step out of the way if the player's car is nearby
      if (playerCarPos) {
        const dx = wx - playerCarPos.x;
        const dz = wz - playerCarPos.z;
        const distSq = dx * dx + dz * dz;
        const evadeRadius = 5.2;
        if (distSq < evadeRadius * evadeRadius && distSq > 1e-5) {
          const dist = Math.sqrt(distSq);
          const push = (1 - dist / evadeRadius) * 2.4;
          wx += (dx / dist) * push;
          wz += (dz / dist) * push;
        }
      }

      // Gentle walking bob (faster when panicking/fleeing)
      const freq = w.panicTimer > 0 ? 15.5 : 7.5;
      const bob =
        Math.abs(Math.sin(elapsedTime * freq + w.stridePhase)) *
        (w.panicTimer > 0 ? 0.058 : 0.032);
      const swayRoll =
        Math.sin(elapsedTime * freq + w.stridePhase) *
        (w.panicTimer > 0 ? 0.065 : 0.035);

      walkerPositions[i].x = wx;
      walkerPositions[i].y = w.baseY;
      walkerPositions[i].z = wz;

      _dummy.position.set(wx, w.baseY + bob, wz);
      _dummy.rotation.set(0, rotY, swayRoll);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();

      if (gltfLoaded) {
        const vm = gltfVariants[w.variantIndex];
        if (vm) {
          vm.apparelInst.setMatrixAt(w.variantLocalIndex, _dummy.matrix);
          if (vm.bodyBaseInst) {
            vm.bodyBaseInst.setMatrixAt(w.variantLocalIndex, _dummy.matrix);
          }
        }
      } else {
        torsoInst.setMatrixAt(i, _dummy.matrix);
        headInst.setMatrixAt(i, _dummy.matrix);
      }
    }

    if (gltfLoaded) {
      for (let v = 0; v < gltfVariants.length; v++) {
        gltfVariants[v].apparelInst.instanceMatrix.needsUpdate = true;
        if (gltfVariants[v].bodyBaseInst) {
          gltfVariants[v].bodyBaseInst!.instanceMatrix.needsUpdate = true;
        }
      }
    } else {
      torsoInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
    }
  };

  update(0);
  scene.add(group);

  return {
    group,
    setVisible,
    getActivePositions: () => (group.visible ? walkerPositions : []),
    triggerPanicNear,
    getPanickingCount,
    update,
    dispose: () => {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };
}
