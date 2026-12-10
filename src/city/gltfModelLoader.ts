import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

// Official Three.js Examples Repo & CC0 Asset URLs on jsDelivr CDN
export const GLTF_ASSET_URLS = {
  ferrariCar:
    'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/ferrari.glb',
  dracoDecoderPath:
    'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/jsm/libs/draco/gltf/',
  kenneySportsCar:
    'https://cdn.jsdelivr.net/gh/Kenney-CCO/Kenney-CCO.glb@main/sedan-sports.glb',
  palmTree1:
    'https://cdn.jsdelivr.net/gh/trebeljahr/quaternius-showcase@main/public/glb/nature_pack/PalmTree_1.glb',
  palmTree2:
    'https://cdn.jsdelivr.net/gh/trebeljahr/quaternius-showcase@main/public/glb/nature_pack/PalmTree_2.glb',
  pedestrianBeachMan:
    'https://cdn.jsdelivr.net/gh/trebeljahr/quaternius-showcase@main/public/glb/modular_men/Beach.glb',
  pedestrianCasualMan:
    'https://cdn.jsdelivr.net/gh/trebeljahr/quaternius-showcase@main/public/glb/modular_men/Casual.glb',
  pedestrianCasualWoman:
    'https://cdn.jsdelivr.net/gh/trebeljahr/quaternius-showcase@main/public/glb/modular_women/Casual.glb',
  pedestrianSoldier:
    'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Soldier.glb',
} as const;

let sharedGltfLoader: GLTFLoader | null = null;
const gltfPromiseCache = new Map<string, Promise<GLTF>>();

/**
 * Returns a singleton GLTFLoader configured with DRACOLoader for Draco-compressed
 * glTF models (such as the official Three.js examples ferrari.glb).
 */
export function getSharedGLTFLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(GLTF_ASSET_URLS.dracoDecoderPath);
    dracoLoader.setCrossOrigin('anonymous');

    const loader = new GLTFLoader();
    loader.setCrossOrigin('anonymous');
    loader.setDRACOLoader(dracoLoader);
    sharedGltfLoader = loader;
  }
  return sharedGltfLoader;
}

/**
 * Loads a glTF/GLB model by URL with in-memory promise caching.
 * Safe in headless/Node environments where window or Worker may be absent.
 */
export function loadCachedGLTF(url: string): Promise<GLTF> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.reject(
      new Error('GLTFLoader skipped in non-browser environment')
    );
  }
  const existing = gltfPromiseCache.get(url);
  if (existing) {
    return existing;
  }
  const loader = getSharedGLTFLoader();
  const promise = new Promise<GLTF>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => resolve(gltf),
      undefined,
      (err) => reject(err)
    );
  });
  gltfPromiseCache.set(url, promise);
  return promise;
}

/**
 * Merges an array of BufferGeometries (each optionally tagged with a solid vertex color)
 * into a single non-indexed BufferGeometry containing position, normal, and color attributes.
 */
export function mergeGeometriesWithVertexColors(
  parts: Array<{ geometry: THREE.BufferGeometry; color?: THREE.Color }>
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const defaultColor = new THREE.Color(0xffffff);

  for (const part of parts) {
    const nonIndexed = part.geometry.index
      ? part.geometry.toNonIndexed()
      : part.geometry.clone();

    if (!nonIndexed.attributes.normal) {
      nonIndexed.computeVertexNormals();
    }

    const posAttr = nonIndexed.attributes.position;
    const normAttr = nonIndexed.attributes.normal;
    const colAttr = nonIndexed.attributes.color;
    const c = part.color ?? defaultColor;

    for (let i = 0; i < posAttr.count; i++) {
      positions.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
      if (normAttr) {
        normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      } else {
        normals.push(0, 1, 0);
      }
      if (colAttr && !part.color) {
        colors.push(colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i));
      } else {
        colors.push(c.r, c.g, c.b);
      }
    }
    nonIndexed.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export interface WheelOffsetSpec {
  x: number;
  y: number;
  z: number;
  isFront: boolean;
  isLeft: boolean;
}

export interface ExtractedCarGLTFData {
  paintBodyGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  chromeGeo: THREE.BufferGeometry;
  trimInteriorGeo: THREE.BufferGeometry;
  headlightGeo: THREE.BufferGeometry;
  taillightGeo: THREE.BufferGeometry;
  leftWheelTireGeo: THREE.BufferGeometry;
  leftWheelRimGeo: THREE.BufferGeometry;
  rightWheelTireGeo: THREE.BufferGeometry;
  rightWheelRimGeo: THREE.BufferGeometry;
  wheelOffsets: WheelOffsetSpec[];
  wheelRadius: number;
}

let cachedCarDataPromise: Promise<ExtractedCarGLTFData> | null = null;

/**
 * Loads the official Three.js examples `ferrari.glb` (via GLTFLoader + DRACOLoader)
 * and extracts normalized, instancing-ready BufferGeometries for:
 * - Exterior Clearcoat Paint Body
 * - Physical Clearcoat Windshield & Window Glass
 * - Metallic Chrome & Badges
 * - Interior Leather, Carbon Fiber & Dark Trim
 * - Front Headlights & Rear Taillights
 * - Left & Right 3D Wheels (Tire + Alloy Rim/Brake Disc) centered at their axle
 *   so rotating around X spins the wheel without wobble.
 */
export function loadExtractedCarGLTF(): Promise<ExtractedCarGLTFData> {
  if (cachedCarDataPromise) {
    return cachedCarDataPromise;
  }

  cachedCarDataPromise = loadCachedGLTF(GLTF_ASSET_URLS.ferrariCar).then(
    (gltf) => {
      const root = gltf.scene;
      root.updateMatrixWorld(true);

      // ferrari.glb faces -Z in its native coordinates and is ~4.4m long.
      // Rotating by Math.PI around Y and scaling by 0.78 aligns it with our
      // +Z-forward, +Y-up vehicle coordinate system (~3.43m long, 1.35m wide).
      const CAR_SCALE = 0.78;
      const carRootMatrix = new THREE.Matrix4()
        .makeRotationY(Math.PI)
        .multiply(
          new THREE.Matrix4().makeScale(CAR_SCALE, CAR_SCALE, CAR_SCALE)
        );

      const wheelGroupNames = new Set([
        'wheel_fl',
        'wheel_fr',
        'wheel_rl',
        'wheel_rr',
      ]);

      const isInsideWheelGroup = (obj: THREE.Object3D): string | null => {
        let cur: THREE.Object3D | null = obj;
        while (cur) {
          if (wheelGroupNames.has(cur.name)) {
            return cur.name;
          }
          cur = cur.parent;
        }
        return null;
      };

      const paintParts: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const glassParts: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const chromeParts: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const trimParts: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const headlightParts: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const taillightParts: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];

      const leftWheelTires: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const leftWheelRims: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const rightWheelTires: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];
      const rightWheelRims: Array<{
        geometry: THREE.BufferGeometry;
        color?: THREE.Color;
      }> = [];

      const wheelNodes: Record<string, THREE.Object3D> = {};
      root.traverse((obj) => {
        if (wheelGroupNames.has(obj.name)) {
          wheelNodes[obj.name] = obj;
        }
      });

      root.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || !child.geometry) return;

        const wheelName = isInsideWheelGroup(child);
        const mat = Array.isArray(child.material)
          ? child.material[0]
          : child.material;
        const matName = (mat?.name || '').toLowerCase();
        const meshName = (child.name || '').toLowerCase();
        const matColor =
          mat && 'color' in mat && mat.color instanceof THREE.Color
            ? mat.color.clone()
            : new THREE.Color(0xcccccc);

        if (wheelName) {
          // Extract wheel geometry from wheel_fl (becomes left wheel in +Z car space)
          // and wheel_fr (becomes right wheel in +Z car space) centered on its axle!
          if (wheelName !== 'wheel_fl' && wheelName !== 'wheel_fr') return;

          // Keep only the visible outer tire, alloy rim, and center cap; skip hidden inner wheel barrel, lug nuts, and brake caliper
          const isTire = meshName === 'tire' || matName.includes('tire');
          const isRimOrCentre =
            meshName.startsWith('rim_') || meshName === 'centre';
          if (!isTire && !isRimOrCentre) return;

          const wheelNode = wheelNodes[wheelName];
          if (!wheelNode) return;

          // Compute transform from child to wheelNode WITHOUT wheelNode's translation,
          // then apply carRootMatrix (R_y(PI) * S(0.78)) so the wheel is centered at (0,0,0)
          // in the car's +Z-forward coordinate frame.
          const wheelWorldNoTrans = wheelNode.matrixWorld.clone();
          wheelWorldNoTrans.setPosition(0, 0, 0);

          const invWheelWorld = wheelNode.matrixWorld.clone().invert();
          const childRelToWheel = invWheelWorld.multiply(child.matrixWorld);
          const centeredWheelMat = carRootMatrix
            .clone()
            .multiply(wheelWorldNoTrans)
            .multiply(childRelToWheel);

          const g = child.geometry.clone();
          g.applyMatrix4(centeredWheelMat);

          if (wheelName === 'wheel_fl') {
            if (isTire) leftWheelTires.push({ geometry: g, color: new THREE.Color(0x1a1c20) });
            else leftWheelRims.push({ geometry: g, color: matColor });
          } else {
            if (isTire) rightWheelTires.push({ geometry: g, color: new THREE.Color(0x1a1c20) });
            else rightWheelRims.push({ geometry: g, color: matColor });
          }
          return;
        }

        // Skip high-poly internal unseen cabin/undercarriage sub-meshes to keep 90 instanced cars at 60fps
        if (
          meshName === 'interior_light' ||
          meshName.startsWith('steering_') ||
          meshName === 'carpet' ||
          meshName === 'wipers' ||
          meshName === 'brakes' ||
          meshName.startsWith('carbon_fibre')
        ) {
          return;
        }

        // Non-wheel car body & interior mesh
        const g = child.geometry.clone();
        const finalMat = carRootMatrix.clone().multiply(child.matrixWorld);
        g.applyMatrix4(finalMat);

        if (
          meshName === 'body' ||
          matName.includes('body_color')
        ) {
          paintParts.push({ geometry: g, color: new THREE.Color(0xffffff) });
        } else if (
          meshName.includes('glass') ||
          matName.includes('glass_gray')
        ) {
          glassParts.push({ geometry: g, color: new THREE.Color(0xffffff) });
        } else if (
          meshName === 'lights_red' ||
          matName.includes('taillight')
        ) {
          taillightParts.push({ geometry: g, color: new THREE.Color(0xff1e38) });
        } else if (
          meshName === 'lights' ||
          meshName === 'leds' ||
          matName.includes('projector_glass') ||
          matName.includes('turn_signal')
        ) {
          headlightParts.push({ geometry: g, color: new THREE.Color(0xfff4dc) });
        } else if (
          meshName.includes('chrome') ||
          meshName === 'metal' ||
          meshName.includes('yellow_trim') ||
          matName.includes('chrome') ||
          matName.includes('metal_gray')
        ) {
          chromeParts.push({ geometry: g, color: matColor });
        } else {
          trimParts.push({ geometry: g, color: matColor });
        }
      });

      const paintBodyGeo = mergeGeometriesWithVertexColors(paintParts);
      const glassGeo = mergeGeometriesWithVertexColors(glassParts);
      const chromeGeo = mergeGeometriesWithVertexColors(chromeParts);
      const trimInteriorGeo = mergeGeometriesWithVertexColors(trimParts);
      const headlightGeo = mergeGeometriesWithVertexColors(headlightParts);
      const taillightGeo = mergeGeometriesWithVertexColors(taillightParts);
      const leftWheelTireGeo = mergeGeometriesWithVertexColors(leftWheelTires);
      const leftWheelRimGeo = mergeGeometriesWithVertexColors(leftWheelRims);
      const rightWheelTireGeo = mergeGeometriesWithVertexColors(rightWheelTires);
      const rightWheelRimGeo = mergeGeometriesWithVertexColors(rightWheelRims);

      leftWheelTireGeo.computeBoundingBox();
      const tireBox = leftWheelTireGeo.boundingBox;
      const computedWheelRadius = tireBox
        ? Math.max(0.2, (tireBox.max.y - tireBox.min.y) * 0.5)
        : 0.358 * CAR_SCALE;
      const nominalAxleY = 0.358 * CAR_SCALE;
      const bodyYOffset = computedWheelRadius - nominalAxleY;

      if (Math.abs(bodyYOffset) > 0.002) {
        const shiftM = new THREE.Matrix4().makeTranslation(0, bodyYOffset, 0);
        paintBodyGeo.applyMatrix4(shiftM);
        glassGeo.applyMatrix4(shiftM);
        chromeGeo.applyMatrix4(shiftM);
        trimInteriorGeo.applyMatrix4(shiftM);
        headlightGeo.applyMatrix4(shiftM);
        taillightGeo.applyMatrix4(shiftM);
      }

      const wheelOffsets: WheelOffsetSpec[] = [
        // Front Left (+X, +Z in car space)
        {
          x: 0.8425 * CAR_SCALE,
          y: computedWheelRadius,
          z: 1.155 * CAR_SCALE,
          isFront: true,
          isLeft: true,
        },
        // Front Right (-X, +Z in car space)
        {
          x: -0.8287 * CAR_SCALE,
          y: computedWheelRadius,
          z: 1.154 * CAR_SCALE,
          isFront: true,
          isLeft: false,
        },
        // Rear Left (+X, -Z in car space)
        {
          x: 0.821 * CAR_SCALE,
          y: computedWheelRadius,
          z: -1.495 * CAR_SCALE,
          isFront: false,
          isLeft: true,
        },
        // Rear Right (-X, -Z in car space)
        {
          x: -0.824 * CAR_SCALE,
          y: computedWheelRadius,
          z: -1.496 * CAR_SCALE,
          isFront: false,
          isLeft: false,
        },
      ];

      return {
        paintBodyGeo,
        glassGeo,
        chromeGeo,
        trimInteriorGeo,
        headlightGeo,
        taillightGeo,
        leftWheelTireGeo,
        leftWheelRimGeo,
        rightWheelTireGeo,
        rightWheelRimGeo,
        wheelOffsets,
        wheelRadius: computedWheelRadius,
      };
    }
  );

  return cachedCarDataPromise;
}

export interface ExtractedPalmGLTFData {
  trunkGeo: THREE.BufferGeometry;
  frondGeo: THREE.BufferGeometry;
}

/**
 * Loads a Quaternius CC0 PalmTree glTF model (`PalmTree_1.glb` or `PalmTree_2.glb`)
 * and extracts normalized trunk and frond BufferGeometries with ground base at y = 0
 * and total height normalized to ~4.45m.
 */
export async function loadExtractedPalmGLTF(
  url: string
): Promise<ExtractedPalmGLTFData> {
  const gltf = await loadCachedGLTF(url);
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const trunkParts: Array<{
    geometry: THREE.BufferGeometry;
    color?: THREE.Color;
  }> = [];
  const frondParts: Array<{
    geometry: THREE.BufferGeometry;
    color?: THREE.Color;
  }> = [];

  const overallBox = new THREE.Box3();

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.geometry) return;
    const mat = Array.isArray(child.material)
      ? child.material[0]
      : child.material;
    const matName = (mat?.name || '').toLowerCase();

    const g = child.geometry.clone();
    g.applyMatrix4(child.matrixWorld);
    g.computeBoundingBox();
    if (g.boundingBox) {
      overallBox.union(g.boundingBox);
    }

    if (matName.includes('wood') || matName.includes('trunk')) {
      trunkParts.push({
        geometry: g,
        color: new THREE.Color(0x8b684e),
      });
    } else {
      // Slightly vary upper ('Green') vs lower ('DarkGreen') fronds while keeping bright enough
      // for per-instance tropical green tinting via setColorAt
      const shade = matName.includes('dark')
        ? new THREE.Color(0xd2e6d4)
        : new THREE.Color(0xffffff);
      frondParts.push({
        geometry: g,
        color: shade,
      });
    }
  });

  const trunkGeo = mergeGeometriesWithVertexColors(trunkParts);
  const frondGeo = mergeGeometriesWithVertexColors(frondParts);

  // Normalize so trunk root base sits flush at (0, 0, 0) and total palm height is 4.45m.
  // Because PalmTree_2.glb has a curved trunk, compute baseCenterX/Z from the bottom 8% root vertices!
  trunkGeo.computeBoundingBox();
  const tBox = trunkGeo.boundingBox || overallBox;
  const minY = overallBox.min.y;
  const currentHeight = Math.max(0.1, overallBox.max.y - minY);
  const rootCutoffY = minY + currentHeight * 0.08;

  let baseCenterX = (tBox.min.x + tBox.max.x) * 0.5;
  let baseCenterZ = (tBox.min.z + tBox.max.z) * 0.5;
  const trunkPos = trunkGeo.attributes.position;
  if (trunkPos && trunkPos.count > 0) {
    let sumX = 0;
    let sumZ = 0;
    let rootCount = 0;
    for (let i = 0; i < trunkPos.count; i++) {
      const vy = trunkPos.getY(i);
      if (vy <= rootCutoffY) {
        sumX += trunkPos.getX(i);
        sumZ += trunkPos.getZ(i);
        rootCount++;
      }
    }
    if (rootCount > 0) {
      baseCenterX = sumX / rootCount;
      baseCenterZ = sumZ / rootCount;
    }
  }

  const targetScale = 4.45 / currentHeight;

  const normMatrix = new THREE.Matrix4()
    .makeScale(targetScale, targetScale, targetScale)
    .multiply(
      new THREE.Matrix4().makeTranslation(-baseCenterX, -minY, -baseCenterZ)
    );

  trunkGeo.applyMatrix4(normMatrix);
  frondGeo.applyMatrix4(normMatrix);
  trunkGeo.computeBoundingBox();
  trunkGeo.computeBoundingSphere();
  frondGeo.computeBoundingBox();
  frondGeo.computeBoundingSphere();

  return { trunkGeo, frondGeo };
}

export interface ExtractedPedestrianGLTFData {
  apparelGeo: THREE.BufferGeometry;
  bodyBaseGeo: THREE.BufferGeometry;
}

/**
 * Folds horizontal T-pose arms down by 72 degrees around the shoulder pivots (±0.16m, 1.38m)
 * into a natural relaxed walking posture so extracted glTF characters never T-pose.
 */
export function foldTPoseArmsToWalkingPosture(
  geo: THREE.BufferGeometry
): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  if (!pos) return;

  const cosA = Math.cos(1.24); // ~71 deg
  const sinA = Math.sin(1.24);
  const shoulderX = 0.16;
  const shoulderY = 1.37;

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const absX = Math.abs(vx);

    // Arm vertices extend horizontally outside shoulder width above waist height
    if (vy > 1.02 && vy < 1.56 && absX > shoulderX) {
      const signX = Math.sign(vx);
      const dx = absX - shoulderX;
      const dy = vy - shoulderY;

      // Smoothly blend rotation right at the shoulder joint (0..4cm)
      const blend = Math.min(1, dx / 0.045);
      const c = 1 - blend + blend * cosA;
      const s = blend * sinA;

      const rotDx = dx * c + dy * s;
      const rotDy = -dx * s + dy * c;

      pos.setX(i, signX * (shoulderX + rotDx));
      pos.setY(i, shoulderY + rotDy);

      if (norm) {
        const nx = norm.getX(i);
        const ny = norm.getY(i);
        const localNx = nx * signX;
        const rotNx = localNx * c + ny * s;
        const rotNy = -localNx * s + ny * c;
        norm.setX(i, rotNx * signX);
        norm.setY(i, rotNy);
      }
    }
  }
  pos.needsUpdate = true;
  if (norm) norm.needsUpdate = true;
}

/**
 * Loads a human character glTF model (Quaternius CC0 `Beach.glb`, `Casual.glb`,
 * or official Three.js `Soldier.glb`), normalizes height to 1.70m with feet at y = 0
 * facing +Z, folds arms from T-pose into a relaxed walking posture, and splits
 * geometry into tintable apparel (`apparelGeo`) and base body (`bodyBaseGeo`).
 */
export async function loadExtractedPedestrianGLTF(
  url: string,
  rotateY180 = false
): Promise<ExtractedPedestrianGLTFData> {
  const gltf = await loadCachedGLTF(url);
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const apparelParts: Array<{
    geometry: THREE.BufferGeometry;
    color?: THREE.Color;
  }> = [];
  const baseParts: Array<{
    geometry: THREE.BufferGeometry;
    color?: THREE.Color;
  }> = [];
  const overallBox = new THREE.Box3();

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.geometry) return;
    const mat = Array.isArray(child.material)
      ? child.material[0]
      : child.material;
    const matName = (mat?.name || '').toLowerCase();
    const meshName = (child.name || '').toLowerCase();
    const matColor =
      mat && 'color' in mat && mat.color instanceof THREE.Color
        ? mat.color.clone()
        : new THREE.Color(0xd8b094);

    const g = child.geometry.clone();
    g.applyMatrix4(child.matrixWorld);
    if (rotateY180) {
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI));
    }
    g.computeBoundingBox();
    if (g.boundingBox) {
      overallBox.union(g.boundingBox);
    }

    // Separate shirt/torso apparel from skin, hair, eyes, pants, and shoes
    const isShirtOrApparel =
      (meshName.includes('body') && !matName.includes('skin')) ||
      (meshName.includes('vanguard_mesh') && !rotateY180) ||
      matName.includes('purple') ||
      matName.includes('lightbrown') ||
      (meshName.includes('casual_body') && matName.includes('white'));

    if (isShirtOrApparel) {
      apparelParts.push({
        geometry: g,
        color: new THREE.Color(0xffffff),
      });
    } else {
      // Brighten dark glTF linear palette values slightly for golden-hour PBR lighting
      const boosted = matColor.clone();
      if (matName.includes('skin')) {
        boosted.setRGB(
          Math.min(1, matColor.r * 1.35 + 0.12),
          Math.min(1, matColor.g * 1.35 + 0.08),
          Math.min(1, matColor.b * 1.35 + 0.06)
        );
      } else {
        boosted.setRGB(
          Math.min(1, matColor.r * 1.4 + 0.06),
          Math.min(1, matColor.g * 1.4 + 0.06),
          Math.min(1, matColor.b * 1.4 + 0.06)
        );
      }
      baseParts.push({
        geometry: g,
        color: boosted,
      });
    }
  });

  // If a single-material character (like Soldier.glb) had all parts in baseParts,
  // copy torso into apparelParts so per-instance color tinting still works
  if (apparelParts.length === 0 && baseParts.length > 0) {
    apparelParts.push({
      geometry: baseParts[0].geometry.clone(),
      color: new THREE.Color(0xffffff),
    });
  }

  const apparelGeo = mergeGeometriesWithVertexColors(apparelParts);
  const bodyBaseGeo =
    baseParts.length > 0
      ? mergeGeometriesWithVertexColors(baseParts)
      : new THREE.BufferGeometry();

  const centerX = (overallBox.min.x + overallBox.max.x) * 0.5;
  const centerZ = (overallBox.min.z + overallBox.max.z) * 0.5;
  const minY = overallBox.min.y;
  const currentHeight = Math.max(0.1, overallBox.max.y - minY);
  const targetScale = 1.70 / currentHeight;

  const normMatrix = new THREE.Matrix4()
    .makeScale(targetScale, targetScale, targetScale)
    .multiply(
      new THREE.Matrix4().makeTranslation(-centerX, -minY, -centerZ)
    );

  apparelGeo.applyMatrix4(normMatrix);
  foldTPoseArmsToWalkingPosture(apparelGeo);
  apparelGeo.computeBoundingBox();
  apparelGeo.computeBoundingSphere();

  if (bodyBaseGeo.attributes.position) {
    bodyBaseGeo.applyMatrix4(normMatrix);
    foldTPoseArmsToWalkingPosture(bodyBaseGeo);
    bodyBaseGeo.computeBoundingBox();
    bodyBaseGeo.computeBoundingSphere();
  }

  return { apparelGeo, bodyBaseGeo };
}
