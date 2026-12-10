import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';

export type PBRSurfaceType =
  | 'asphalt'
  | 'concrete'
  | 'stucco'
  | 'brick'
  | 'sand';

export interface PBRTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
}

export interface PBRMaterialsBundle {
  textures: Record<PBRSurfaceType, PBRTextureSet>;
  asphaltMaterial: THREE.MeshStandardMaterial;
  coastalAsphaltMaterial: THREE.MeshStandardMaterial;
  concreteSidewalkMaterial: THREE.MeshStandardMaterial;
  concreteInnerPlazaMaterial: THREE.MeshStandardMaterial;
  stuccoWallMaterial: THREE.MeshStandardMaterial;
  brickWallMaterial: THREE.MeshStandardMaterial;
  sandBeachMaterial: THREE.MeshStandardMaterial;
  grimeTexture: THREE.CanvasTexture;
  anisotropy: number;
  dispose: () => void;
}

interface PolyHavenTextureURLs {
  diff: string;
  nor: string;
  rough: string;
  ao: string;
}

// Free CC0 1K PBR Texture Sets from Poly Haven CDN
const POLYHAVEN_PBR_SETS: Record<PBRSurfaceType, PolyHavenTextureURLs> = {
  asphalt: {
    diff: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_diff_1k.jpg',
    nor: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_nor_gl_1k.jpg',
    rough:
      'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_rough_1k.jpg',
    ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_ao_1k.jpg',
  },
  concrete: {
    diff: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_layers_02/concrete_layers_02_diff_1k.jpg',
    nor: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_layers_02/concrete_layers_02_nor_gl_1k.jpg',
    rough:
      'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_layers_02/concrete_layers_02_rough_1k.jpg',
    ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_layers_02/concrete_layers_02_ao_1k.jpg',
  },
  stucco: {
    diff: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/plastered_wall_02/plastered_wall_02_diff_1k.jpg',
    nor: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/plastered_wall_02/plastered_wall_02_nor_gl_1k.jpg',
    rough:
      'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/plastered_wall_02/plastered_wall_02_rough_1k.jpg',
    ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/plastered_wall_02/plastered_wall_02_ao_1k.jpg',
  },
  brick: {
    diff: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/red_brick_03/red_brick_03_diff_1k.jpg',
    nor: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/red_brick_03/red_brick_03_nor_gl_1k.jpg',
    rough:
      'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/red_brick_03/red_brick_03_rough_1k.jpg',
    ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/red_brick_03/red_brick_03_ao_1k.jpg',
  },
  sand: {
    diff: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/coast_sand_01/coast_sand_01_diff_1k.jpg',
    nor: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/coast_sand_01/coast_sand_01_nor_gl_1k.jpg',
    rough:
      'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/coast_sand_01/coast_sand_01_rough_1k.jpg',
    ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/coast_sand_01/coast_sand_01_ao_1k.jpg',
  },
};

function configureTexture(
  tex: THREE.Texture,
  isColor: boolean,
  anisotropy = 16,
  repeatX = 1,
  repeatY = 1
): THREE.Texture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a complete procedural 1K-grade PBR texture set (Albedo, tangent-space Normal map,
 * Roughness map with dry/wet/worn micro-variation, and Ambient Occlusion map) for a surface type.
 * Used immediately on load and as a rock-solid fallback if Poly Haven network fetch fails.
 */
export function generateProceduralPBRSet(
  surface: PBRSurfaceType,
  anisotropy = 16,
  size = 512
): PBRTextureSet {
  const rand = createSeededRandom(
    surface === 'asphalt'
      ? 4101
      : surface === 'concrete'
        ? 4202
        : surface === 'stucco'
          ? 4303
          : surface === 'brick'
            ? 4404
            : 4505
  );

  const heightField = new Float32Array(size * size);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const diffCtx = diffCanvas.getContext('2d')!;
  const diffImg = diffCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = size;
  aoCanvas.height = size;
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoImg = aoCtx.createImageData(size, size);

  // Tileable multi-octave value noise helper
  const grid = 32;
  const noiseTable = new Float32Array(grid * grid);
  for (let i = 0; i < noiseTable.length; i++) {
    noiseTable[i] = rand();
  }
  const sampleTileNoise = (u: number, v: number, freq: number): number => {
    const fx = (((u * freq) % grid) + grid) % grid;
    const fy = (((v * freq) % grid) + grid) % grid;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = (x0 + 1) % grid;
    const y1 = (y0 + 1) % grid;
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const n00 = noiseTable[y0 * grid + x0];
    const n10 = noiseTable[y0 * grid + x1];
    const n01 = noiseTable[y1 * grid + x0];
    const n11 = noiseTable[y1 * grid + x1];
    return (n00 * (1 - sx) + n10 * sx) * (1 - sy) + (n01 * (1 - sx) + n11 * sx) * sy;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      const nCoarse = sampleTileNoise(u, v, 8);
      const nMed = sampleTileNoise(u, v, 24);
      const nFine = rand();
      const fbm = nCoarse * 0.5 + nMed * 0.32 + nFine * 0.18;

      let r = 128;
      let g = 128;
      let b = 128;
      let rough = 200;
      let ao = 235;
      let h = fbm;

      if (surface === 'asphalt') {
        // Dark worn aggregate asphalt with tar patches, micro-stones, and wet/dry roughness contrast
        const patchMask = nCoarse > 0.66 ? 0.82 : 1.0;
        const pebble = (nFine - 0.5) * 26;
        const base = (38 + nMed * 16) * patchMask + pebble;
        r = Math.max(18, Math.min(82, base));
        g = Math.max(20, Math.min(84, base + 1));
        b = Math.max(23, Math.min(90, base + 4));

        // Wet patches reflect (roughness ~ 45/255 = 0.18), dry aggregate does not (~225/255 = 0.88)
        const wetZone = sampleTileNoise(u + 0.3, v + 0.1, 6);
        rough = wetZone > 0.72 ? 48 + nFine * 25 : 195 + nMed * 45;
        ao = Math.round(185 + fbm * 68);
        h = fbm * 0.75 + (nFine - 0.5) * 0.25;
      } else if (surface === 'concrete') {
        // Troweled sidewalk concrete slabs with expansion joints, water stains, and pores
        const jointX = x % 128 < 3 ? 0.65 : 1.0;
        const jointY = y % 128 < 3 ? 0.65 : 1.0;
        const joint = Math.min(jointX, jointY);
        const grime = 0.86 + nCoarse * 0.18;
        const base = (205 + (nMed - 0.5) * 24 + (nFine - 0.5) * 14) * grime * joint;
        r = Math.max(90, Math.min(245, base + 4));
        g = Math.max(88, Math.min(242, base));
        b = Math.max(82, Math.min(235, base - 6));
        rough = Math.round(180 + nCoarse * 55);
        ao = joint < 1.0 ? 120 : Math.round(210 + nMed * 42);
        h = joint < 1.0 ? 0.15 : 0.5 + fbm * 0.35;
      } else if (surface === 'stucco') {
        // Weathered coastal plaster/stucco with subtle trowel swirls and damp streaks
        const streak = sampleTileNoise(u * 2.5, v * 0.5, 10);
        const base = 224 + (nMed - 0.5) * 20 + (nFine - 0.5) * 14 - (1 - streak) * 18;
        r = Math.max(150, Math.min(252, base));
        g = Math.max(148, Math.min(250, base - 2));
        b = Math.max(144, Math.min(246, base - 5));
        rough = Math.round(190 + fbm * 52);
        ao = Math.round(205 + fbm * 48);
        h = fbm * 0.85;
      } else if (surface === 'brick') {
        // Running-bond weathered coastal brick & mortar joints
        const rowH = 32;
        const brickW = 64;
        const row = Math.floor(y / rowH);
        const offsetX = (row % 2) * (brickW / 2);
        const bx = (x + offsetX) % brickW;
        const by = y % rowH;
        const isMortar = bx < 4 || by < 4;

        if (isMortar) {
          const mVal = 175 + (nFine - 0.5) * 24;
          r = mVal;
          g = mVal - 4;
          b = mVal - 10;
          rough = 235;
          ao = 140;
          h = 0.18;
        } else {
          const brickSeed = ((row * 37 + Math.floor((x + offsetX) / brickW) * 19) % 17) / 17;
          const wear = (nCoarse - 0.5) * 28 + (brickSeed - 0.5) * 32;
          r = Math.max(95, Math.min(225, 168 + wear + (nFine - 0.5) * 14));
          g = Math.max(65, Math.min(185, 106 + wear * 0.7 + (nFine - 0.5) * 12));
          b = Math.max(55, Math.min(165, 88 + wear * 0.5 + (nFine - 0.5) * 10));
          rough = Math.round(195 + nMed * 48);
          ao = Math.round(200 + nMed * 50);
          h = 0.65 + fbm * 0.3;
        }
      } else {
        // Coastal beach sand with wind-rippled micro-dunes & shell speckles
        const ripple = Math.sin(v * Math.PI * 16 + nCoarse * 2.2) * 0.5 + 0.5;
        const speckle = (nFine - 0.5) * 24;
        const base = 216 + ripple * 16 + speckle;
        r = Math.max(150, Math.min(250, base + 8));
        g = Math.max(135, Math.min(238, base - 6));
        b = Math.max(105, Math.min(210, base - 32));
        rough = Math.round(205 + (1 - ripple) * 38);
        ao = Math.round(210 + ripple * 42);
        h = ripple * 0.65 + nFine * 0.25;
      }

      heightField[idx] = h;

      diffImg.data[p] = r;
      diffImg.data[p + 1] = g;
      diffImg.data[p + 2] = b;
      diffImg.data[p + 3] = 255;

      roughImg.data[p] = rough;
      roughImg.data[p + 1] = rough;
      roughImg.data[p + 2] = rough;
      roughImg.data[p + 3] = 255;

      aoImg.data[p] = ao;
      aoImg.data[p + 1] = ao;
      aoImg.data[p + 2] = ao;
      aoImg.data[p + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  // Derive tangent-space Normal Map from heightField via central differences
  const norCanvas = document.createElement('canvas');
  norCanvas.width = size;
  norCanvas.height = size;
  const norCtx = norCanvas.getContext('2d')!;
  const norImg = norCtx.createImageData(size, size);
  const strength = surface === 'brick' ? 3.2 : surface === 'asphalt' ? 2.6 : 2.1;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dX = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
      const dY = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;
      const invLen = 1 / Math.hypot(dX, dY, 1.0);

      const nx = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      const ny = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      const nz = Math.round((1.0 * invLen * 0.5 + 0.5) * 255);

      const p = (y * size + x) * 4;
      norImg.data[p] = nx;
      norImg.data[p + 1] = ny;
      norImg.data[p + 2] = nz;
      norImg.data[p + 3] = 255;
    }
  }
  norCtx.putImageData(norImg, 0, 0);

  const map = configureTexture(new THREE.CanvasTexture(diffCanvas), true, anisotropy);
  const normalMap = configureTexture(
    new THREE.CanvasTexture(norCanvas),
    false,
    anisotropy
  );
  const roughnessMap = configureTexture(
    new THREE.CanvasTexture(roughCanvas),
    false,
    anisotropy
  );
  const aoMap = configureTexture(new THREE.CanvasTexture(aoCanvas), false, anisotropy);

  return { map, normalMap, roughnessMap, aoMap };
}

/**
 * Generates a tileable procedural grime & weathering dirt overlay texture
 * (vertical rainwater streaks, ground-level splash staining, and crevice soot).
 */
export function generateWeatheringGrimeTexture(
  anisotropy = 16,
  size = 512
): THREE.CanvasTexture {
  const rand = createSeededRandom(5519);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // Vertical rain-drip weathering streaks from roof and window sills
  for (let i = 0; i < 180; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size * 0.7);
    const len = 30 + Math.floor(rand() * 140);
    const w = 1 + Math.floor(rand() * 4);
    const grad = ctx.createLinearGradient(0, y, 0, y + len);
    grad.addColorStop(0, 'rgba(62, 54, 48, 0.24)');
    grad.addColorStop(1, 'rgba(62, 54, 48, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, len);
  }

  // Lower facade splash dirt and ambient ground grime
  const baseGrad = ctx.createLinearGradient(0, size * 0.68, 0, size);
  baseGrad.addColorStop(0, 'rgba(48, 42, 38, 0.0)');
  baseGrad.addColorStop(1, 'rgba(48, 42, 38, 0.34)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, size * 0.68, size, size * 0.32);

  const tex = new THREE.CanvasTexture(canvas);
  configureTexture(tex, true, anisotropy, 1, 1);
  return tex;
}

/**
 * Clones a PBRTextureSet with specific real-world UV repeat scales so different meshes
 * can tile the same underlying GPU texture image without stretching.
 */
function clonePBRSetWithRepeat(
  base: PBRTextureSet,
  repeatX: number,
  repeatY: number,
  anisotropy: number
): PBRTextureSet {
  const cloneTex = (t: THREE.Texture, isColor: boolean) => {
    const c = t.clone();
    c.image = t.image;
    return configureTexture(c, isColor, anisotropy, repeatX, repeatY);
  };
  return {
    map: cloneTex(base.map, true),
    normalMap: cloneTex(base.normalMap, false),
    roughnessMap: cloneTex(base.roughnessMap, false),
    aoMap: cloneTex(base.aoMap, false),
  };
}

/**
 * Loads CC0 1K PBR texture sets (color, normal, roughness, ambient occlusion) from Poly Haven
 * for asphalt, concrete sidewalk, plaster/stucco walls, brick, and sand (`createPBRMaterials`),
 * with immediate procedural noise + normal + roughness + AO fallback textures, real-world UV repeat
 * scaling, mipmaps enabled, and anisotropic filtering 16.
 */
export function createPBRMaterials(
  scene: THREE.Scene,
  layout: CityLayoutData,
  maxHardwareAnisotropy = 16
): PBRMaterialsBundle {
  const anisotropy = Math.min(16, Math.max(4, maxHardwareAnisotropy));
  const disposables: Array<{ dispose: () => void }> = [];
  let disposed = false;

  // 1. Initialize immediate 1K-grade procedural fallback PBR sets for all 5 surface types
  const textures: Record<PBRSurfaceType, PBRTextureSet> = {
    asphalt: generateProceduralPBRSet('asphalt', anisotropy, 512),
    concrete: generateProceduralPBRSet('concrete', anisotropy, 512),
    stucco: generateProceduralPBRSet('stucco', anisotropy, 512),
    brick: generateProceduralPBRSet('brick', anisotropy, 512),
    sand: generateProceduralPBRSet('sand', anisotropy, 512),
  };

  Object.values(textures).forEach((set) => {
    disposables.push(set.map, set.normalMap, set.roughnessMap, set.aoMap);
  });

  const grimeTexture = generateWeatheringGrimeTexture(anisotropy, 512);
  disposables.push(grimeTexture);

  // 2. Compute real-world UV repeat scales for city surfaces so textures never stretch
  const totalWidthX = layout.cityMaxX - layout.cityMinX + 40;
  const totalDepthZ = layout.cityMaxZ - layout.cityMinZ + 320;

  // Asphalt road network: 1 tile = 6m x 6m
  const roadAsphaltSet = clonePBRSetWithRepeat(
    textures.asphalt,
    Math.round(totalWidthX / 6),
    Math.round(totalDepthZ / 6),
    anisotropy
  );
  // Coastal Ocean Drive boulevard strip: 11.5m wide x 520m long -> repeat (2, 86)
  const coastalAsphaltSet = clonePBRSetWithRepeat(
    textures.asphalt,
    2,
    Math.round(totalDepthZ / 6),
    anisotropy
  );
  // Concrete sidewalk block: ~22m x 22m -> repeat (6, 6)
  const sidewalkSet = clonePBRSetWithRepeat(
    textures.concrete,
    6,
    6,
    anisotropy
  );
  // Beach sand strip: ~26m wide x 520m long -> repeat (6, 86)
  const beachSandSet = clonePBRSetWithRepeat(
    textures.sand,
    6,
    Math.round(totalDepthZ / 6),
    anisotropy
  );

  [roadAsphaltSet, coastalAsphaltSet, sidewalkSet, beachSandSet].forEach(
    (s) => {
      disposables.push(s.map, s.normalMap, s.roughnessMap, s.aoMap);
    }
  );

  // 3. Create Physically-Based MeshStandardMaterials with Normal, Roughness & AO maps
  const asphaltMaterial = new THREE.MeshStandardMaterial({
    color: 0x363a40,
    map: roadAsphaltSet.map,
    normalMap: roadAsphaltSet.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: roadAsphaltSet.roughnessMap,
    roughness: 0.92,
    aoMap: roadAsphaltSet.aoMap,
    aoMapIntensity: 0.65,
    metalness: 0.08,
    envMapIntensity: 0.95,
  });

  const coastalAsphaltMaterial = new THREE.MeshStandardMaterial({
    color: 0x34383e,
    map: coastalAsphaltSet.map,
    normalMap: coastalAsphaltSet.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: coastalAsphaltSet.roughnessMap,
    roughness: 0.88,
    aoMap: coastalAsphaltSet.aoMap,
    aoMapIntensity: 0.65,
    metalness: 0.1,
    envMapIntensity: 1.05,
  });

  const concreteSidewalkMaterial = new THREE.MeshStandardMaterial({
    color: 0xd6d1c7,
    map: sidewalkSet.map,
    normalMap: sidewalkSet.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: sidewalkSet.roughnessMap,
    roughness: 0.86,
    aoMap: sidewalkSet.aoMap,
    aoMapIntensity: 0.55,
    metalness: 0.04,
  });

  const concreteInnerPlazaMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2ddd3,
    map: sidewalkSet.map,
    normalMap: sidewalkSet.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: sidewalkSet.roughnessMap,
    roughness: 0.78,
    aoMap: sidewalkSet.aoMap,
    aoMapIntensity: 0.5,
    metalness: 0.05,
  });

  const stuccoWallMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.stucco.map,
    normalMap: textures.stucco.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: textures.stucco.roughnessMap,
    roughness: 0.84,
    aoMap: textures.stucco.aoMap,
    aoMapIntensity: 0.6,
    metalness: 0.05,
  });

  const brickWallMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.brick.map,
    normalMap: textures.brick.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.brick.roughnessMap,
    roughness: 0.88,
    aoMap: textures.brick.aoMap,
    aoMapIntensity: 0.7,
    metalness: 0.04,
  });

  const sandBeachMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2cca8,
    map: beachSandSet.map,
    normalMap: beachSandSet.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: beachSandSet.roughnessMap,
    roughness: 0.9,
    aoMap: beachSandSet.aoMap,
    aoMapIntensity: 0.5,
    metalness: 0.02,
  });

  disposables.push(
    asphaltMaterial,
    coastalAsphaltMaterial,
    concreteSidewalkMaterial,
    concreteInnerPlazaMaterial,
    stuccoWallMaterial,
    brickWallMaterial,
    sandBeachMaterial
  );

  // 4. Upgrade existing road, sidewalk, seawall, and beach meshes in the scene
  const cityGroup = scene.getObjectByName('NeonCoastCity');
  if (cityGroup) {
    let roadMeshIdx = 0;
    let swInstIdx = 0;
    cityGroup.traverse((child) => {
      if (child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh)) {
        const mat = child.material as THREE.MeshStandardMaterial;
        if (mat && mat.map) {
          if (roadMeshIdx === 0) {
            child.material = asphaltMaterial;
          } else {
            child.material = coastalAsphaltMaterial;
          }
          roadMeshIdx++;
        }
      } else if (
        child instanceof THREE.InstancedMesh &&
        child.count === layout.sidewalks.length
      ) {
        if (swInstIdx === 0) {
          child.material = concreteSidewalkMaterial;
        } else {
          child.material = concreteInnerPlazaMaterial;
        }
        swInstIdx++;
      }
    });
  }

  const oceanGroup = scene.getObjectByName('NeonCoastOcean');
  if (oceanGroup) {
    oceanGroup.traverse((child) => {
      if (child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh)) {
        // Beach mesh sits at x ~ layout.beachCenterX + 1.0
        if (Math.abs(child.position.x - (layout.beachCenterX + 1.0)) < 0.5) {
          child.material = sandBeachMaterial;
        } else if (child.position.y > 0.1) {
          // Promenade seawall
          child.material = concreteSidewalkMaterial;
        }
      }
    });
  }

  // 5. Asynchronously load CC0 Poly Haven 1K PBR Texture Sets (Color, Normal, Roughness, AO)
  // and hot-swap images into our configured textures if network fetch succeeds
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');

  const dependentClones: Record<PBRSurfaceType, PBRTextureSet[]> = {
    asphalt: [textures.asphalt, roadAsphaltSet, coastalAsphaltSet],
    concrete: [textures.concrete, sidewalkSet],
    stucco: [textures.stucco],
    brick: [textures.brick],
    sand: [textures.sand, beachSandSet],
  };

  let loadedCount = 0;

  (Object.keys(POLYHAVEN_PBR_SETS) as PBRSurfaceType[]).forEach((surfaceKey) => {
    const urls = POLYHAVEN_PBR_SETS[surfaceKey];
    const targetSets = dependentClones[surfaceKey];

    const loadMapChannel = (
      url: string,
      channel: keyof PBRTextureSet,
      isColor: boolean
    ) => {
      loader.load(
        url,
        (loadedTex) => {
          if (disposed) {
            loadedTex.dispose();
            return;
          }
          const baseTex = textures[surfaceKey][channel];
          const canvas = baseTex.image as HTMLCanvasElement | undefined;
          if (
            canvas &&
            typeof canvas.getContext === 'function' &&
            loadedTex.image
          ) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(
                loadedTex.image as CanvasImageSource,
                0,
                0,
                canvas.width,
                canvas.height
              );
            }
          }
          targetSets.forEach((set) => {
            const targetTex = set[channel];
            targetTex.needsUpdate = true;
          });
          loadedTex.dispose();
          loadedCount++;
          document.body.setAttribute(
            'data-pbr-loaded-count',
            String(loadedCount)
          );
        },
        undefined,
        () => {
          // Keep procedural fallback texture seamlessly on network error
        }
      );
    };

    loadMapChannel(urls.diff, 'map', true);
    loadMapChannel(urls.nor, 'normalMap', false);
    loadMapChannel(urls.rough, 'roughnessMap', false);
    loadMapChannel(urls.ao, 'aoMap', false);
  });

  document.body.setAttribute('data-pbr-anisotropy', String(anisotropy));

  return {
    textures,
    asphaltMaterial,
    coastalAsphaltMaterial,
    concreteSidewalkMaterial,
    concreteInnerPlazaMaterial,
    stuccoWallMaterial,
    brickWallMaterial,
    sandBeachMaterial,
    grimeTexture,
    anisotropy,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
