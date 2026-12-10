import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';
import {
  GLTF_ASSET_URLS,
  loadExtractedPalmGLTF,
} from './gltfModelLoader';

export interface PalmTreesBundle {
  group: THREE.Group;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Adds instanced palm trees (`createPalmTrees`) lining the beach strip, Ocean Drive,
 * and city boulevards, with a gentle GPU vertex-shader wind sway animation:
 * - Asynchronously loads real CC0 glTF palm tree models (`PalmTree_1.glb` and `PalmTree_2.glb`
 *   from Quaternius Nature Pack on jsDelivr via GLTFLoader) and instances their
 *   trunks and frond canopies with per-tree scale/rotation/tint variation and wind sway.
 * - Falls back automatically to the procedural curved-trunk & 7-frond InstancedMeshes
 *   while loading or if the glTF models fail to load.
 */
export function createPalmTrees(
  scene: THREE.Scene,
  layout: CityLayoutData
): PalmTreesBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastPalmTreesLayer';

  const disposables: Array<{ dispose: () => void }> = [];
  let disposed = false;
  const rand = createSeededRandom(1990);

  // Hide the legacy primitive palm tree InstancedMeshes in NeonCoastCity so all
  // city & beach palm trees are rendered uniformly by createPalmTrees (glTF + fallback)
  const cityGroup = scene.getObjectByName('NeonCoastCity');
  if (cityGroup) {
    cityGroup.traverse((child) => {
      if (
        child instanceof THREE.InstancedMesh &&
        (child.count === layout.palms.length ||
          child.count === layout.palms.length * 6)
      ) {
        child.visible = false;
      }
    });
  }

  // Combine boulevard median/sidewalk palms + beach strip palms from layout.palms
  const allPalms: Array<{
    x: number;
    y: number;
    z: number;
    scale: number;
    rotY: number;
  }> = [];

  const cellSpan = layout.blockSize + layout.roadWidth;
  const minZ = layout.cityMinZ + 8;
  const maxZ = layout.cityMaxZ - 8;

  // 1. Line Ocean Drive (both sides of the coastal road) and inland avenues
  for (let z = minZ; z <= maxZ; z += 7.5) {
    allPalms.push({
      x: layout.coastalRoadX - layout.roadWidth / 2 - 0.85,
      y: 0.34,
      z: z + (rand() - 0.5) * 0.8,
      scale: 0.95 + rand() * 0.35,
      rotY: rand() * Math.PI * 2,
    });

    allPalms.push({
      x: layout.coastalRoadX + layout.roadWidth / 2 + 2.4,
      y: 0.25,
      z: z + 3.5 + (rand() - 0.5) * 0.8,
      scale: 1.0 + rand() * 0.38,
      rotY: rand() * Math.PI * 2,
    });

    for (let col = 1; col <= 3; col++) {
      if (rand() > 0.35) {
        const aveX = -10 - col * cellSpan + layout.blockSize / 2 - 0.75;
        allPalms.push({
          x: aveX,
          y: 0.34,
          z: z + (rand() - 0.5) * 1.2,
          scale: 0.85 + rand() * 0.3,
          rotY: rand() * Math.PI * 2,
        });
      }
    }
  }

  // 2. Include beach & non-overlapping coastal palms from layout.palms
  layout.palms.forEach((lp) => {
    const tooClose = allPalms.some(
      (ep) => Math.hypot(ep.x - lp.x, ep.z - lp.z) < 2.2
    );
    if (tooClose) return;
    const isBeach = lp.x > layout.coastalRoadX + 5;
    allPalms.push({
      x: lp.x,
      y: isBeach ? 0.14 : 0.34,
      z: lp.z,
      scale: lp.scale,
      rotY: lp.rotationY,
    });
  });

  const palmCount = allPalms.length;

  // Shared wind time uniform for gentle tropical breeze sway
  const uWindTime = { value: 0 };

  const injectWindSway = (
    mat: THREE.MeshStandardMaterial,
    amplitude: number
  ) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = uWindTime;
      shader.vertexShader =
        'uniform float uWindTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float swayPhase = instanceMatrix[3][0] * 0.15 + instanceMatrix[3][2] * 0.12;
          float heightFactor = clamp(position.y / 4.2, 0.0, 1.5);
          transformed.x += sin(uWindTime * 1.85 + swayPhase) * ${amplitude.toFixed(3)} * heightFactor;
          transformed.z += cos(uWindTime * 1.45 + swayPhase) * ${(amplitude * 0.75).toFixed(3)} * heightFactor;
          `
        );
    };
  };

  // ---------------------------------------------------------------------------
  // 1. Procedural Fallback Instanced Palm Trees (Curved Trunk + 7 Arching Fronds)
  // ---------------------------------------------------------------------------
  const trunkGeo = new THREE.CylinderGeometry(0.1, 0.23, 4.4, 7, 5);
  trunkGeo.translate(0, 2.2, 0);
  const tPos = trunkGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const py = tPos.getY(i);
    const bend = Math.pow(py / 4.4, 2) * 0.52;
    tPos.setX(i, tPos.getX(i) + bend);
  }
  trunkGeo.computeVertexNormals();

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x6e5340,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });
  injectWindSway(trunkMat, 0.16);

  const frondGeo = new THREE.ConeGeometry(0.42, 2.35, 4);
  frondGeo.rotateX(Math.PI / 2);
  frondGeo.translate(0, 0, 1.15);
  const fPos = frondGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const fz = fPos.getZ(i);
    if (fz > 1.1) {
      fPos.setY(i, fPos.getY(i) - (fz - 1.1) * 0.48);
    }
  }
  frondGeo.computeVertexNormals();

  const frondMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.58,
    metalness: 0.04,
    flatShading: true,
  });
  injectWindSway(frondMat, 0.32);

  const frondsPerPalm = 7;
  const fallbackTrunkInst = new THREE.InstancedMesh(
    trunkGeo,
    trunkMat,
    palmCount
  );
  const fallbackFrondInst = new THREE.InstancedMesh(
    frondGeo,
    frondMat,
    palmCount * frondsPerPalm
  );

  fallbackTrunkInst.castShadow = true;
  fallbackTrunkInst.receiveShadow = true;
  fallbackFrondInst.castShadow = true;
  fallbackFrondInst.receiveShadow = true;

  const frondColors = ['#357a46', '#428a4f', '#4e9658', '#3b7e49'];

  allPalms.forEach((p, idx) => {
    _dummy.position.set(p.x, p.y, p.z);
    _dummy.rotation.set(0, p.rotY, 0);
    _dummy.scale.setScalar(p.scale);
    _dummy.updateMatrix();
    fallbackTrunkInst.setMatrixAt(idx, _dummy.matrix);

    const tipX = p.x + Math.cos(p.rotY) * 0.52 * p.scale;
    const tipZ = p.z - Math.sin(p.rotY) * 0.52 * p.scale;
    const tipY = p.y + 4.32 * p.scale;

    _color.set(frondColors[idx % frondColors.length]);

    for (let f = 0; f < frondsPerPalm; f++) {
      const angle = p.rotY + (f * Math.PI * 2) / frondsPerPalm;
      _dummy.position.set(tipX, tipY, tipZ);
      _dummy.rotation.set(0.26 + (f % 2) * 0.14, angle, 0);
      _dummy.scale.setScalar(p.scale * (0.92 + (f % 3) * 0.08));
      _dummy.updateMatrix();
      fallbackFrondInst.setMatrixAt(idx * frondsPerPalm + f, _dummy.matrix);
      fallbackFrondInst.setColorAt(idx * frondsPerPalm + f, _color);
    }
  });

  fallbackTrunkInst.instanceMatrix.needsUpdate = true;
  fallbackFrondInst.instanceMatrix.needsUpdate = true;
  if (fallbackFrondInst.instanceColor) {
    fallbackFrondInst.instanceColor.needsUpdate = true;
  }
  fallbackTrunkInst.computeBoundingSphere();
  fallbackFrondInst.computeBoundingSphere();

  group.add(fallbackTrunkInst, fallbackFrondInst);
  disposables.push(trunkGeo, trunkMat, frondGeo, frondMat);

  if (typeof document !== 'undefined') {
    document.body.setAttribute('data-palms-gltf', 'fallback');
  }

  // ---------------------------------------------------------------------------
  // 2. Real CC0 glTF Instanced Palm Trees (Quaternius PalmTree_1.glb & PalmTree_2.glb)
  // ---------------------------------------------------------------------------
  Promise.all([
    loadExtractedPalmGLTF(GLTF_ASSET_URLS.palmTree1),
    loadExtractedPalmGLTF(GLTF_ASSET_URLS.palmTree2),
  ])
    .then((palmVariants) => {
      if (disposed) return;

      const gltfTrunkMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.04,
      });
      injectWindSway(gltfTrunkMat, 0.16);

      const gltfFrondMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.54,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });
      injectWindSway(gltfFrondMat, 0.28);

      disposables.push(gltfTrunkMat, gltfFrondMat);

      const variantBuckets: Array<Array<(typeof allPalms)[number]>> = [[], []];
      const beachBoundaryX = layout.coastalRoadX + layout.roadWidth / 2 + 1.5;
      allPalms.forEach((p, idx) => {
        // Upright PalmTree_1.glb along city sidewalks; leaning PalmTree_2.glb on the beach strip
        const isBeachStrip = p.x > beachBoundaryX;
        const vIdx = isBeachStrip && idx % 2 === 1 ? 1 : 0;
        variantBuckets[vIdx].push(p);
      });

      variantBuckets.forEach((bucket, vIdx) => {
        if (bucket.length === 0) return;
        const variantData = palmVariants[vIdx];

        const tInst = new THREE.InstancedMesh(
          variantData.trunkGeo,
          gltfTrunkMat,
          bucket.length
        );
        const fInst = new THREE.InstancedMesh(
          variantData.frondGeo,
          gltfFrondMat,
          bucket.length
        );

        tInst.castShadow = true;
        tInst.receiveShadow = true;
        fInst.castShadow = true;
        fInst.receiveShadow = true;

        bucket.forEach((p, bIdx) => {
          _dummy.position.set(p.x, p.y, p.z);
          _dummy.rotation.set(0, p.rotY, 0);
          _dummy.scale.setScalar(p.scale);
          _dummy.updateMatrix();

          tInst.setMatrixAt(bIdx, _dummy.matrix);
          fInst.setMatrixAt(bIdx, _dummy.matrix);

          _color.set(frondColors[(bIdx + vIdx) % frondColors.length]);
          fInst.setColorAt(bIdx, _color);
        });

        tInst.instanceMatrix.needsUpdate = true;
        fInst.instanceMatrix.needsUpdate = true;
        if (fInst.instanceColor) fInst.instanceColor.needsUpdate = true;
        tInst.computeBoundingSphere();
        fInst.computeBoundingSphere();

        group.add(tInst, fInst);
      });

      // Hide fallback primitive palms once real glTF palms are ready
      fallbackTrunkInst.visible = false;
      fallbackFrondInst.visible = false;

      if (typeof document !== 'undefined') {
        document.body.setAttribute('data-palms-gltf', 'loaded');
      }
    })
    .catch(() => {
      // Keep fallback primitive palm trees seamlessly if glTF loading fails
    });

  scene.add(group);

  const update = (elapsedTime: number) => {
    uWindTime.value = elapsedTime;
  };

  return {
    group,
    update,
    dispose: () => {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };
}
