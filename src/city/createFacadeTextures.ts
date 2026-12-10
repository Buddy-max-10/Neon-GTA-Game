import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';
import { PBRMaterialsBundle } from './createPBRMaterials';

export type FacadeStyleId =
  | 'stucco-deco'
  | 'heritage-brick'
  | 'travertine-ribbon'
  | 'concrete-curtain';

export interface FacadeTextureSet {
  styleId: FacadeStyleId;
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  material: THREE.MeshStandardMaterial;
}

export interface FacadeDetailsBundle {
  group: THREE.Group;
  facadeSets: FacadeTextureSet[];
  counts: {
    balconies: number;
    acUnits: number;
    waterTanks: number;
    antennas: number;
    awnings: number;
    shopfronts: number;
  };
  setTimeOfDay: (timeOfDay: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

// Realistic architectural facade palettes (weathered coastal stucco, warm limestone, brick, travertine, slate)
const REALISTIC_ARCHITECTURAL_PALETTES: Record<FacadeStyleId, string[]> = {
  'stucco-deco': [
    '#e4d5c8', // Warm sun-bleached coastal stucco
    '#dfd8ce', // Weathered travertine cream
    '#d8c8be', // Dusty coral-sandstone plaster
    '#cad4d0', // Sea-salt sage stucco
    '#e0d2c2', // Pale ochre plaster
  ],
  'heritage-brick': [
    '#b8735c', // Weathered terracotta brick
    '#9e5e4b', // Aged coastal red-brown brick
    '#c48c74', // Sun-faded salmon brick
    '#8f6858', // Dark kiln brown-red brick
    '#b07d62', // Warm clay masonry
  ],
  'travertine-ribbon': [
    '#d5cec4', // Honed Roman travertine
    '#c8c2b8', // Warm architectural limestone
    '#dcd4c8', // Sandblasted cream stone
    '#bfc6c8', // Cool coastal slate-stone
  ],
  'concrete-curtain': [
    '#b8bec4', // Board-formed architectural concrete
    '#aeb4ba', // Precast warm gray concrete
    '#c5c2bc', // Light aggregate concrete
    '#9fa6ad', // Deep structural concrete
  ],
};

function configureCanvasTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedurally generates a complete 1K (512x1024) PBR facade texture suite for one of 4 distinct
 * architectural styles, including:
 * - Wall surface grain (stucco plaster, running-bond brick, travertine stone, or architectural concrete)
 * - Distinct window grid geometry with mullions, recessed frames, and lintels
 * - Reflective dark window glass (low roughness 0.08 so scene.environment reflects crisply)
 * - Subtle dirt, sill rain streaks, and ground-level weathering grime
 * - Sparse warm interior rooms at dusk (~16% lit in warm 2800K amber, ~84% unlit)
 */
export function buildFacadeStyleTextureSet(
  styleId: FacadeStyleId,
  anisotropy = 16,
  seed = 7001
): FacadeTextureSet {
  const rand = createSeededRandom(seed);
  const W = 512;
  const H = 1024;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = W;
  diffCanvas.height = H;
  const ctx = diffCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rCtx = roughCanvas.getContext('2d')!;

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = W;
  aoCanvas.height = H;
  const aoCtx = aoCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = W;
  emCanvas.height = H;
  const eCtx = emCanvas.getContext('2d')!;

  const norCanvas = document.createElement('canvas');
  norCanvas.width = W;
  norCanvas.height = H;
  const nCtx = norCanvas.getContext('2d')!;

  // 1. Base Wall Surface (Albedos kept neutral-warm so per-instance architectural tint blends naturally)
  ctx.fillStyle = '#e8e4dc';
  ctx.fillRect(0, 0, W, H);

  // Wall base roughness is matte (0.82 - 0.88 -> #d4d4d4 to #e2e2e2)
  rCtx.fillStyle = '#dadada';
  rCtx.fillRect(0, 0, W, H);

  aoCtx.fillStyle = '#f2f2f2';
  aoCtx.fillRect(0, 0, W, H);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, W, H);

  // Flat normal map base (128, 128, 255)
  nCtx.fillStyle = 'rgb(128, 128, 255)';
  nCtx.fillRect(0, 0, W, H);

  // 2. Add style-specific wall masonry/plaster texture & normal relief
  if (styleId === 'heritage-brick') {
    const courseH = 16;
    const brickW = 36;
    for (let y = 0; y < H; y += courseH) {
      const row = Math.floor(y / courseH);
      const offset = (row % 2) * (brickW / 2);
      // Mortar horizontal line
      ctx.fillStyle = '#bfb8ae';
      ctx.fillRect(0, y, W, 2);
      aoCtx.fillStyle = '#b0b0b0';
      aoCtx.fillRect(0, y, W, 2);
      nCtx.fillStyle = 'rgb(128, 102, 245)';
      nCtx.fillRect(0, y, W, 2);

      for (let x = -offset; x < W; x += brickW) {
        // Mortar vertical joint
        ctx.fillStyle = '#bfb8ae';
        ctx.fillRect(x, y, 2, courseH);
        // Individual brick tone variation
        const shade = Math.floor(210 + (rand() - 0.5) * 34);
        ctx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 14})`;
        ctx.fillRect(x + 2, y + 2, brickW - 2, courseH - 2);
      }
    }
  } else if (styleId === 'stucco-deco') {
    // Fluted Art Deco vertical pilasters and subtle plaster grain
    for (let i = 0; i < 1800; i++) {
      const gx = Math.floor(rand() * W);
      const gy = Math.floor(rand() * H);
      const gv = Math.floor(220 + (rand() - 0.5) * 26);
      ctx.fillStyle = `rgb(${gv}, ${gv - 2}, ${gv - 5})`;
      ctx.fillRect(gx, gy, 4, 4);
    }
    for (let x = 0; x < W; x += 64) {
      ctx.fillStyle = '#dcd6cc';
      ctx.fillRect(x, 0, 10, H);
      nCtx.fillStyle = 'rgb(154, 128, 248)';
      nCtx.fillRect(x, 0, 4, H);
      nCtx.fillStyle = 'rgb(102, 128, 248)';
      nCtx.fillRect(x + 6, 0, 4, H);
    }
  } else if (styleId === 'travertine-ribbon') {
    // Ashlar travertine stone blocks with fine joints
    const blockH = 32;
    const blockW = 64;
    for (let y = 0; y < H; y += blockH) {
      ctx.fillStyle = '#c8c2b8';
      ctx.fillRect(0, y, W, 2);
      for (let x = 0; x < W; x += blockW) {
        const tone = Math.floor(225 + (rand() - 0.5) * 20);
        ctx.fillStyle = `rgb(${tone}, ${tone - 3}, ${tone - 8})`;
        ctx.fillRect(x + 2, y + 2, blockW - 2, blockH - 2);
      }
    }
  } else {
    // Board-formed architectural concrete panels with form-tie holes
    const panelH = 64;
    const panelW = 64;
    for (let y = 0; y < H; y += panelH) {
      ctx.fillStyle = '#c2c5c8';
      ctx.fillRect(0, y, W, 2);
      for (let x = 0; x < W; x += panelW) {
        const tone = Math.floor(218 + (rand() - 0.5) * 18);
        ctx.fillStyle = `rgb(${tone}, ${tone}, ${tone + 2})`;
        ctx.fillRect(x + 2, y + 2, panelW - 2, panelH - 2);
      }
    }
  }

  // 3. Window Grid Configurations (distinct proportions per style)
  const floors =
    styleId === 'concrete-curtain'
      ? 16
      : styleId === 'travertine-ribbon'
        ? 14
        : styleId === 'heritage-brick'
          ? 12
          : 14;
  const bays =
    styleId === 'travertine-ribbon'
      ? 3
      : styleId === 'concrete-curtain'
        ? 6
        : 4;

  const floorH = H / floors;
  const bayW = W / bays;

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;

    // Horizontal stone cornice / spandrel ledge between floors
    ctx.fillStyle = '#cfc9be';
    ctx.fillRect(0, fy, W, 5);
    aoCtx.fillStyle = '#8e8e8e';
    aoCtx.fillRect(0, fy + 5, W, 4);
    nCtx.fillStyle = 'rgb(128, 92, 240)';
    nCtx.fillRect(0, fy, W, 5);

    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      const padX =
        styleId === 'travertine-ribbon'
          ? 10
          : styleId === 'concrete-curtain'
            ? 7
            : 14;
      const padY = styleId === 'concrete-curtain' ? 9 : 12;

      const wx = Math.round(bx + padX);
      const wy = Math.round(fy + padY);
      const ww = Math.round(bayW - padX * 2);
      const wh = Math.round(floorH - padY * 1.75);

      // Recessed window reveal & sill frame
      ctx.fillStyle = '#5c5852';
      ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      // Ambient occlusion inside window recess
      aoCtx.fillStyle = '#787878';
      aoCtx.fillRect(wx - 3, wy - 3, ww + 6, 5);
      aoCtx.fillRect(wx - 3, wy - 3, 5, wh + 6);

      // Normal map bevel around window frame
      nCtx.fillStyle = 'rgb(92, 128, 240)';
      nCtx.fillRect(wx - 3, wy - 3, 3, wh + 6);
      nCtx.fillStyle = 'rgb(164, 128, 240)';
      nCtx.fillRect(wx + ww, wy - 3, 3, wh + 6);
      nCtx.fillStyle = 'rgb(128, 92, 240)';
      nCtx.fillRect(wx - 3, wy - 3, ww + 6, 3);

      // Reflective Window Glass Pane (most unlit, dark architectural blue-charcoal glass)
      const isWarmLit = rand() < 0.16; // Only ~16% of windows lit with warm interiors at dusk; 84% unlit!
      if (isWarmLit) {
        // Warm tungsten/amber interior room with curtain/blind variation
        const warmColors = ['#e8b878', '#d99e5b', '#f2cc94', '#cfa068'];
        const chosen = warmColors[Math.floor(rand() * warmColors.length)];
        ctx.fillStyle = '#3d352e';
        ctx.fillRect(wx, wy, ww, wh);
        eCtx.fillStyle = chosen;
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        // Half-drawn venetian blind or interior partition shadow in lit room
        const blindH = Math.floor((wh - 4) * (0.25 + rand() * 0.35));
        eCtx.fillStyle = 'rgba(28, 22, 18, 0.55)';
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, blindH);
      } else {
        // Unlit reflective glass pane with subtle interior depth gradient
        const gGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        gGrad.addColorStop(0, '#1c2632');
        gGrad.addColorStop(0.55, '#263342');
        gGrad.addColorStop(1, '#18202a');
        ctx.fillStyle = gGrad;
        ctx.fillRect(wx, wy, ww, wh);
      }

      // Glossy low roughness on glass (18/255 ~ 0.07 roughness) so envMap reflects sky & skyline!
      rCtx.fillStyle = '#141414';
      rCtx.fillRect(wx, wy, ww, wh);

      // Interior window mullions / casement dividers (matte frame bars over glass)
      ctx.fillStyle = '#45423e';
      rCtx.fillStyle = '#b0b0b0';
      if (styleId === 'heritage-brick' || styleId === 'stucco-deco') {
        // Vertical center mullion + horizontal transom bar
        ctx.fillRect(wx + Math.floor(ww / 2) - 1, wy, 2, wh);
        ctx.fillRect(wx, wy + Math.floor(wh * 0.48), ww, 2);
        rCtx.fillRect(wx + Math.floor(ww / 2) - 1, wy, 2, wh);
        rCtx.fillRect(wx, wy + Math.floor(wh * 0.48), ww, 2);
      } else if (styleId === 'travertine-ribbon') {
        // 3-pane ribbon casement mullions
        const third = Math.floor(ww / 3);
        ctx.fillRect(wx + third, wy, 2, wh);
        ctx.fillRect(wx + third * 2, wy, 2, wh);
        rCtx.fillRect(wx + third, wy, 2, wh);
        rCtx.fillRect(wx + third * 2, wy, 2, wh);
      }

      // Subtle rain-drip dirt streaks below window sills
      const streakLen = 10 + Math.floor(rand() * 18);
      const sGrad = ctx.createLinearGradient(0, wy + wh + 2, 0, wy + wh + 2 + streakLen);
      sGrad.addColorStop(0, 'rgba(55, 48, 42, 0.28)');
      sGrad.addColorStop(1, 'rgba(55, 48, 42, 0.0)');
      ctx.fillStyle = sGrad;
      ctx.fillRect(wx - 2, wy + wh + 2, 5, streakLen);
      ctx.fillRect(wx + ww - 3, wy + wh + 2, 5, streakLen);
    }
  }

  // 4. Procedural Weathering & Grime Pass (rooftop soot, vertical rain streaks, ground-level splash grime)
  const topGrime = ctx.createLinearGradient(0, 0, 0, 85);
  topGrime.addColorStop(0, 'rgba(42, 38, 34, 0.35)');
  topGrime.addColorStop(1, 'rgba(42, 38, 34, 0.0)');
  ctx.fillStyle = topGrime;
  ctx.fillRect(0, 0, W, 85);

  const bottomGrime = ctx.createLinearGradient(0, H - 150, 0, H);
  bottomGrime.addColorStop(0, 'rgba(38, 34, 30, 0.0)');
  bottomGrime.addColorStop(1, 'rgba(38, 34, 30, 0.42)');
  ctx.fillStyle = bottomGrime;
  ctx.fillRect(0, H - 150, W, 150);

  aoCtx.fillStyle = bottomGrime;
  aoCtx.fillRect(0, H - 150, W, 150);

  for (let s = 0; s < 95; s++) {
    const sx = Math.floor(rand() * W);
    const sy = Math.floor(rand() * (H - 120));
    const slen = 40 + Math.floor(rand() * 130);
    const sg = ctx.createLinearGradient(0, sy, 0, sy + slen);
    sg.addColorStop(0, 'rgba(52, 46, 40, 0.18)');
    sg.addColorStop(1, 'rgba(52, 46, 40, 0.0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sx, sy, 2 + Math.floor(rand() * 3), slen);
  }

  const map = configureCanvasTex(diffCanvas, true, anisotropy);
  const normalMap = configureCanvasTex(norCanvas, false, anisotropy);
  const roughnessMap = configureCanvasTex(roughCanvas, false, anisotropy);
  const aoMap = configureCanvasTex(aoCanvas, false, anisotropy);
  const emissiveMap = configureCanvasTex(emCanvas, true, anisotropy);

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap,
    roughness: 0.95, // Modulated by roughnessMap (0.07 on glass, 0.85 on walls)
    metalness: 0.12,
    aoMap,
    aoMapIntensity: 0.65,
    emissive: 0xffc88a,
    emissiveMap,
    emissiveIntensity: 0.24, // Subtle warm interior glow at dusk
    envMapIntensity: 1.4, // Strong crisp reflections on the low-roughness window glass panes
  });

  return {
    styleId,
    map,
    normalMap,
    roughnessMap,
    aoMap,
    emissiveMap,
    material,
  };
}

/**
 * Upgrades all buildings with distinct materials, varied facade window grids, weathering grime,
 * reflective glass windows with sparse warm interiors, balconies, rooftop HVAC/AC units,
 * water tanks, antennas, storefront awnings, and ground-floor glass shopfronts (`createFacadeTextures`).
 */
export function createFacadeTextures(
  scene: THREE.Scene,
  layout: CityLayoutData,
  pbrBundle: PBRMaterialsBundle
): FacadeDetailsBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastBuildingDetails';

  const disposables: Array<{ dispose: () => void }> = [];
  const anisotropy = pbrBundle.anisotropy;
  const rand = createSeededRandom(7742);

  // 1. Build 4 distinct architectural facade texture sets & PBR materials
  const styleOrder: FacadeStyleId[] = [
    'stucco-deco',
    'heritage-brick',
    'travertine-ribbon',
    'concrete-curtain',
  ];
  const facadeSets: FacadeTextureSet[] = styleOrder.map((styleId, idx) =>
    buildFacadeStyleTextureSet(styleId, anisotropy, 7100 + idx * 137)
  );
  facadeSets.forEach((fs) => {
    disposables.push(
      fs.map,
      fs.normalMap,
      fs.roughnessMap,
      fs.aoMap,
      fs.emissiveMap,
      fs.material
    );
  });

  // Hide the uniform single-material building body/step/neon InstancedMeshes in NeonCoastCity
  // and replace them with our 4 multi-material architectural facade batches
  const cityGroup = scene.getObjectByName('NeonCoastCity');
  const bCount = layout.buildings.length;
  if (cityGroup) {
    cityGroup.traverse((child) => {
      if (child instanceof THREE.InstancedMesh) {
        if (child.count === bCount || child.count === bCount * 2) {
          child.visible = false;
        }
      }
    });
  }

  // Also tone down the old 3D glowing neon window grid in NeonCoastMoodLayer so most windows stay unlit
  const neonGroup = scene.getObjectByName('NeonCoastMoodLayer');
  if (neonGroup) {
    neonGroup.traverse((child) => {
      if (child instanceof THREE.InstancedMesh && child.count > 600) {
        child.visible = false;
      }
    });
  }

  // 2. Partition all buildings across the 4 architectural styles with weathered realistic colors
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  unitBoxGeo.translate(0, 0.5, 0);
  // Copy uv to uv2 so aoMap works cleanly on Three.js r160+ BoxGeometry
  if (unitBoxGeo.attributes.uv && !unitBoxGeo.attributes.uv1) {
    unitBoxGeo.setAttribute('uv1', unitBoxGeo.attributes.uv);
  }
  disposables.push(unitBoxGeo);

  const buckets: Array<
    Array<{
      b: (typeof layout.buildings)[number];
      tintHex: string;
    }>
  > = [[], [], [], []];

  layout.buildings.forEach((b, idx) => {
    // Assign style based on building tier and deterministic hash so neighboring buildings always vary
    let styleIdx = (idx * 3 + b.blockCol * 5 + b.blockRow * 7) % 4;
    if (b.tier === 'beachfront' && styleIdx === 3) {
      styleIdx = idx % 2 === 0 ? 0 : 2; // Beachfront favors Stucco Art Deco & Travertine
    } else if (b.tier === 'tower' && styleIdx === 1) {
      styleIdx = 3; // Tall towers favor Architectural Concrete/Glass or Travertine Ribbon
    }
    const styleId = styleOrder[styleIdx];
    const palette = REALISTIC_ARCHITECTURAL_PALETTES[styleId];
    const tintHex = palette[(idx * 7 + b.blockRow * 3) % palette.length];
    buckets[styleIdx].push({ b, tintHex });
  });

  const sidewalkTopY = 0.35;

  // Create primary & stepped setback InstancedMeshes for each of the 4 architectural families
  buckets.forEach((items, sIdx) => {
    if (items.length === 0) return;
    const fSet = facadeSets[sIdx];
    const primaryInst = new THREE.InstancedMesh(
      unitBoxGeo,
      fSet.material,
      items.length
    );
    const stepInst = new THREE.InstancedMesh(
      unitBoxGeo,
      fSet.material,
      items.length
    );
    primaryInst.castShadow = true;
    primaryInst.receiveShadow = true;
    stepInst.castShadow = true;
    stepInst.receiveShadow = true;

    items.forEach(({ b, tintHex }, i) => {
      _dummy.position.set(b.x, sidewalkTopY, b.z);
      _dummy.rotation.set(0, b.rotationY, 0);
      _dummy.scale.set(b.baseWidth, b.baseHeight, b.baseDepth);
      _dummy.updateMatrix();
      primaryInst.setMatrixAt(i, _dummy.matrix);
      _color.set(tintHex);
      primaryInst.setColorAt(i, _color);

      const stepY = sidewalkTopY + b.baseHeight;
      _dummy.position.set(b.x, stepY, b.z);
      _dummy.scale.set(b.stepWidth, b.stepHeight, b.stepDepth);
      _dummy.updateMatrix();
      stepInst.setMatrixAt(i, _dummy.matrix);
      stepInst.setColorAt(i, _color);
    });

    primaryInst.instanceMatrix.needsUpdate = true;
    stepInst.instanceMatrix.needsUpdate = true;
    if (primaryInst.instanceColor) primaryInst.instanceColor.needsUpdate = true;
    if (stepInst.instanceColor) stepInst.instanceColor.needsUpdate = true;
    primaryInst.computeBoundingSphere();
    stepInst.computeBoundingSphere();
    group.add(primaryInst, stepInst);
  });

  // Architectural Stone Penthouse Crowns & Parapet Caps
  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xd8d0c4,
    map: pbrBundle.textures.concrete.map,
    normalMap: pbrBundle.textures.concrete.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: pbrBundle.textures.concrete.roughnessMap,
    roughness: 0.78,
    metalness: 0.08,
  });
  disposables.push(crownMat);

  const crownInst = new THREE.InstancedMesh(unitBoxGeo, crownMat, bCount);
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  layout.buildings.forEach((b, idx) => {
    const crownY = sidewalkTopY + b.baseHeight + b.stepHeight;
    _dummy.position.set(b.x, crownY, b.z);
    _dummy.rotation.set(0, b.rotationY, 0);
    _dummy.scale.set(b.crownWidth, b.crownHeight, b.crownDepth);
    _dummy.updateMatrix();
    crownInst.setMatrixAt(idx, _dummy.matrix);
  });
  crownInst.instanceMatrix.needsUpdate = true;
  crownInst.computeBoundingSphere();
  group.add(crownInst);

  // ---------------------------------------------------------------------------
  // 3. Instanced Ground-Floor Shopfronts with Reflective Physical Glass & Frames
  // ---------------------------------------------------------------------------
  const shopfrontTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    frameHex: string;
  }> = [];

  const awningTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    hex: string;
  }> = [];

  const awningPalette = [
    '#8c3b32', // Classic terracotta canvas
    '#24485c', // Coastal navy canvas
    '#2d543e', // Forest green canvas
    '#b88446', // Ochre gold stripe
    '#6e3b4b', // Deep burgundy canvas
  ];

  const framePalette = ['#2c3036', '#3d352e', '#4a525a', '#523e32'];

  layout.buildings.forEach((b, idx) => {
    const shopH = Math.min(2.85, b.baseHeight * 0.34);
    const frameHex = framePalette[idx % framePalette.length];
    const awningHex = awningPalette[(idx * 3) % awningPalette.length];

    // Add ground-floor commercial shopfront + reflective display window on street-facing sides
    // East (+X) and West (-X) street frontages
    const eastX = b.x + b.baseWidth / 2 + 0.06;
    const westX = b.x - b.baseWidth / 2 - 0.06;

    shopfrontTransforms.push({
      x: eastX,
      y: sidewalkTopY + 0.08,
      z: b.z,
      sx: 0.14,
      sy: shopH,
      sz: b.baseDepth * 0.82,
      frameHex,
    });

    awningTransforms.push({
      x: eastX + 0.42,
      y: sidewalkTopY + shopH + 0.12,
      z: b.z,
      sx: 0.92,
      sy: 0.28,
      sz: b.baseDepth * 0.84,
      hex: awningHex,
    });

    if (idx % 2 === 0) {
      shopfrontTransforms.push({
        x: westX,
        y: sidewalkTopY + 0.08,
        z: b.z,
        sx: 0.14,
        sy: shopH,
        sz: b.baseDepth * 0.78,
        frameHex,
      });

      awningTransforms.push({
        x: westX - 0.42,
        y: sidewalkTopY + shopH + 0.12,
        z: b.z,
        sx: 0.92,
        sy: 0.28,
        sz: b.baseDepth * 0.8,
        hex: awningHex,
      });
    }
  });

  // Reflective Shopfront Glass Material (env map reflection + subtle warm dusk interior)
  const shopGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a2632,
    emissive: 0xd9a066,
    emissiveIntensity: 0.14,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.55,
  });
  const shopFrameMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.48,
    metalness: 0.62,
  });
  disposables.push(shopGlassMat, shopFrameMat);

  const shopGlassInst = new THREE.InstancedMesh(
    unitBoxGeo,
    shopGlassMat,
    shopfrontTransforms.length
  );
  const shopFrameInst = new THREE.InstancedMesh(
    unitBoxGeo,
    shopFrameMat,
    shopfrontTransforms.length
  );
  shopFrameInst.castShadow = true;
  shopFrameInst.receiveShadow = true;
  shopGlassInst.receiveShadow = true;

  shopfrontTransforms.forEach((st, i) => {
    // Outer metallic shopfront mullion casing
    _dummy.position.set(st.x, st.y, st.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(st.sx, st.sy, st.sz);
    _dummy.updateMatrix();
    shopFrameInst.setMatrixAt(i, _dummy.matrix);
    _color.set(st.frameHex);
    shopFrameInst.setColorAt(i, _color);

    // Recessed reflective display glass pane
    _dummy.position.set(st.x, st.y + 0.18, st.z);
    _dummy.scale.set(st.sx + 0.04, st.sy - 0.34, st.sz - 0.45);
    _dummy.updateMatrix();
    shopGlassInst.setMatrixAt(i, _dummy.matrix);
  });
  shopFrameInst.instanceMatrix.needsUpdate = true;
  if (shopFrameInst.instanceColor) shopFrameInst.instanceColor.needsUpdate = true;
  shopGlassInst.instanceMatrix.needsUpdate = true;
  shopFrameInst.computeBoundingSphere();
  shopGlassInst.computeBoundingSphere();
  group.add(shopFrameInst, shopGlassInst);

  // Sloped Storefront Awnings
  const awningGeo = new THREE.BoxGeometry(1, 1, 1);
  // Slant top face of awning downward outward
  const aPos = awningGeo.attributes.position;
  for (let i = 0; i < aPos.count; i++) {
    if (aPos.getY(i) > 0 && aPos.getX(i) > 0) {
      aPos.setY(i, -0.35);
    }
  }
  awningGeo.computeVertexNormals();
  const awningMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.05,
  });
  disposables.push(awningGeo, awningMat);

  const awningInst = new THREE.InstancedMesh(
    awningGeo,
    awningMat,
    awningTransforms.length
  );
  awningInst.castShadow = true;
  awningInst.receiveShadow = true;

  awningTransforms.forEach((at, i) => {
    _dummy.position.set(at.x, at.y, at.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(at.sx, at.sy, at.sz);
    _dummy.updateMatrix();
    awningInst.setMatrixAt(i, _dummy.matrix);
    _color.set(at.hex);
    awningInst.setColorAt(i, _color);
  });
  awningInst.instanceMatrix.needsUpdate = true;
  if (awningInst.instanceColor) awningInst.instanceColor.needsUpdate = true;
  awningInst.computeBoundingSphere();
  group.add(awningInst);

  // ---------------------------------------------------------------------------
  // 4. Instanced Upper-Floor Architectural Balconies (Slab + Balustrade Railing)
  // ---------------------------------------------------------------------------
  const balconyTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
  }> = [];

  layout.buildings.forEach((b, idx) => {
    if (idx % 3 === 2) return; // Vary which buildings have projecting balconies
    const startY = sidewalkTopY + 4.2;
    const maxY = sidewalkTopY + b.baseHeight - 1.8;
    const stepY = 3.2;

    for (let y = startY; y <= maxY; y += stepY) {
      // East facade balconies
      balconyTransforms.push({
        x: b.x + b.baseWidth / 2 + 0.48,
        y,
        z: b.z - b.baseDepth * 0.22,
        sx: 0.95,
        sz: b.baseDepth * 0.34,
      });
      if (b.baseDepth > 7.5) {
        balconyTransforms.push({
          x: b.x + b.baseWidth / 2 + 0.48,
          y,
          z: b.z + b.baseDepth * 0.22,
          sx: 0.95,
          sz: b.baseDepth * 0.34,
        });
      }
    }
  });

  const balconySlabMat = new THREE.MeshStandardMaterial({
    color: 0xd4cdc3,
    roughness: 0.78,
    metalness: 0.08,
  });
  const balconyRailMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b4856,
    roughness: 0.18,
    metalness: 0.45,
    clearcoat: 0.8,
  });
  disposables.push(balconySlabMat, balconyRailMat);

  const balconySlabInst = new THREE.InstancedMesh(
    unitBoxGeo,
    balconySlabMat,
    balconyTransforms.length
  );
  const balconyRailInst = new THREE.InstancedMesh(
    unitBoxGeo,
    balconyRailMat,
    balconyTransforms.length
  );
  balconySlabInst.castShadow = true;
  balconySlabInst.receiveShadow = true;
  balconyRailInst.castShadow = true;
  balconyRailInst.receiveShadow = true;

  balconyTransforms.forEach((bt, i) => {
    // Concrete floor slab
    _dummy.position.set(bt.x, bt.y, bt.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(bt.sx, 0.16, bt.sz);
    _dummy.updateMatrix();
    balconySlabInst.setMatrixAt(i, _dummy.matrix);

    // Front glass/steel balustrade railing
    _dummy.position.set(bt.x + bt.sx * 0.42, bt.y + 0.16, bt.z);
    _dummy.scale.set(0.08, 0.72, bt.sz);
    _dummy.updateMatrix();
    balconyRailInst.setMatrixAt(i, _dummy.matrix);
  });
  balconySlabInst.instanceMatrix.needsUpdate = true;
  balconyRailInst.instanceMatrix.needsUpdate = true;
  balconySlabInst.computeBoundingSphere();
  balconyRailInst.computeBoundingSphere();
  group.add(balconySlabInst, balconyRailInst);

  // ---------------------------------------------------------------------------
  // 5. Instanced Rooftop Details: HVAC/AC Units, Water Tanks, and Antennas
  // ---------------------------------------------------------------------------
  const acTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
  }> = [];
  const tankTransforms: Array<{
    x: number;
    y: number;
    z: number;
    scale: number;
  }> = [];
  const antennaTransforms: Array<{
    x: number;
    y: number;
    z: number;
    h: number;
  }> = [];

  layout.buildings.forEach((b, idx) => {
    const stepRoofY = sidewalkTopY + b.baseHeight + b.stepHeight;
    const crownRoofY = stepRoofY + b.crownHeight;

    // 1 to 2 HVAC/AC chiller units per building roof
    const ac1X = b.x + (rand() - 0.5) * (b.stepWidth * 0.45);
    const ac1Z = b.z + (rand() - 0.5) * (b.stepDepth * 0.45);
    acTransforms.push({
      x: ac1X,
      y: stepRoofY,
      z: ac1Z,
      sx: 1.1 + rand() * 0.7,
      sy: 0.75 + rand() * 0.45,
      sz: 0.9 + rand() * 0.6,
    });

    if (b.stepWidth > 5.2) {
      acTransforms.push({
        x: b.x - (ac1X - b.x) * 0.8,
        y: stepRoofY,
        z: b.z - (ac1Z - b.z) * 0.8,
        sx: 0.95,
        sy: 0.68,
        sz: 1.25,
      });
    }

    // Elevated cylindrical rooftop water tanks on mid-rise and brick/downtown buildings
    if (idx % 3 === 0 && b.stepWidth > 4.2) {
      tankTransforms.push({
        x: b.x + b.stepWidth * 0.24,
        y: stepRoofY,
        z: b.z - b.stepDepth * 0.22,
        scale: 0.85 + (idx % 3) * 0.15,
      });
    }

    // Rooftop communications antennas & masts
    if (idx % 2 === 0) {
      antennaTransforms.push({
        x: b.x - b.crownWidth * 0.25,
        y: crownRoofY,
        z: b.z + b.crownDepth * 0.25,
        h: 2.2 + rand() * 3.4,
      });
    }
  });

  // HVAC/AC Chiller Boxes + Dark Fan Grille Discs
  const acBodyMat = new THREE.MeshStandardMaterial({
    color: 0x9aa0a6,
    roughness: 0.62,
    metalness: 0.45,
  });
  const acFanGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.06, 12);
  const acFanMat = new THREE.MeshStandardMaterial({
    color: 0x22262a,
    roughness: 0.75,
    metalness: 0.6,
  });
  disposables.push(acBodyMat, acFanGeo, acFanMat);

  const acBodyInst = new THREE.InstancedMesh(
    unitBoxGeo,
    acBodyMat,
    acTransforms.length
  );
  const acFanInst = new THREE.InstancedMesh(
    acFanGeo,
    acFanMat,
    acTransforms.length
  );
  acBodyInst.castShadow = true;
  acBodyInst.receiveShadow = true;

  acTransforms.forEach((ac, i) => {
    _dummy.position.set(ac.x, ac.y, ac.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(ac.sx, ac.sy, ac.sz);
    _dummy.updateMatrix();
    acBodyInst.setMatrixAt(i, _dummy.matrix);

    _dummy.position.set(ac.x, ac.y + ac.sy + 0.02, ac.z);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    acFanInst.setMatrixAt(i, _dummy.matrix);
  });
  acBodyInst.instanceMatrix.needsUpdate = true;
  acFanInst.instanceMatrix.needsUpdate = true;
  acBodyInst.computeBoundingSphere();
  acFanInst.computeBoundingSphere();
  group.add(acBodyInst, acFanInst);

  // Rooftop Water Tanks (Stilts + Cedar/Steel Barrel + Conical Cap)
  const tankBarrelGeo = new THREE.CylinderGeometry(0.75, 0.75, 1.55, 12);
  tankBarrelGeo.translate(0, 1.45, 0);
  const tankBarrelMat = new THREE.MeshStandardMaterial({
    color: 0x6e5442, // Weathered cedar timber water tank
    roughness: 0.85,
    metalness: 0.12,
  });

  const tankRoofGeo = new THREE.ConeGeometry(0.84, 0.55, 12);
  tankRoofGeo.translate(0, 2.48, 0);
  const tankLegGeo = new THREE.CylinderGeometry(0.18, 0.45, 0.72, 6);
  tankLegGeo.translate(0, 0.36, 0);
  const tankMetalMat = new THREE.MeshStandardMaterial({
    color: 0x3b4046,
    roughness: 0.55,
    metalness: 0.72,
  });
  disposables.push(
    tankBarrelGeo,
    tankBarrelMat,
    tankRoofGeo,
    tankLegGeo,
    tankMetalMat
  );

  const tankBarrelInst = new THREE.InstancedMesh(
    tankBarrelGeo,
    tankBarrelMat,
    tankTransforms.length
  );
  const tankRoofInst = new THREE.InstancedMesh(
    tankRoofGeo,
    tankMetalMat,
    tankTransforms.length
  );
  const tankLegInst = new THREE.InstancedMesh(
    tankLegGeo,
    tankMetalMat,
    tankTransforms.length
  );
  tankBarrelInst.castShadow = true;
  tankBarrelInst.receiveShadow = true;
  tankRoofInst.castShadow = true;
  tankLegInst.castShadow = true;

  tankTransforms.forEach((tk, i) => {
    _dummy.position.set(tk.x, tk.y, tk.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.setScalar(tk.scale);
    _dummy.updateMatrix();
    tankBarrelInst.setMatrixAt(i, _dummy.matrix);
    tankRoofInst.setMatrixAt(i, _dummy.matrix);
    tankLegInst.setMatrixAt(i, _dummy.matrix);
  });
  tankBarrelInst.instanceMatrix.needsUpdate = true;
  tankRoofInst.instanceMatrix.needsUpdate = true;
  tankLegInst.instanceMatrix.needsUpdate = true;
  tankBarrelInst.computeBoundingSphere();
  tankRoofInst.computeBoundingSphere();
  tankLegInst.computeBoundingSphere();
  group.add(tankBarrelInst, tankRoofInst, tankLegInst);

  // Rooftop Communications Antennas
  const antGeo = new THREE.CylinderGeometry(0.03, 0.07, 1, 6);
  antGeo.translate(0, 0.5, 0);
  const antCrossGeo = new THREE.BoxGeometry(0.95, 0.04, 0.04);
  antCrossGeo.translate(0, 0.82, 0);
  disposables.push(antGeo, antCrossGeo);

  const antMastInst = new THREE.InstancedMesh(
    antGeo,
    tankMetalMat,
    antennaTransforms.length
  );
  const antCrossInst = new THREE.InstancedMesh(
    antCrossGeo,
    tankMetalMat,
    antennaTransforms.length
  );
  antMastInst.castShadow = true;

  antennaTransforms.forEach((at, i) => {
    _dummy.position.set(at.x, at.y, at.z);
    _dummy.rotation.set(0, i * 0.7, 0);
    _dummy.scale.set(1, at.h, 1);
    _dummy.updateMatrix();
    antMastInst.setMatrixAt(i, _dummy.matrix);

    _dummy.position.set(at.x, at.y + at.h * 0.82, at.z);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    antCrossInst.setMatrixAt(i, _dummy.matrix);
  });
  antMastInst.instanceMatrix.needsUpdate = true;
  antCrossInst.instanceMatrix.needsUpdate = true;
  antMastInst.computeBoundingSphere();
  antCrossInst.computeBoundingSphere();
  group.add(antMastInst, antCrossInst);

  scene.add(group);

  const setTimeOfDay = (timeOfDay: number) => {
    const t = Math.max(0, Math.min(1, timeOfDay));
    // Sparse warm interiors glow subtly at golden hour (0.18) and brighten gently at dusk/night (0.52)
    const warmInteriorLevel = 0.16 + t * 0.42;
    facadeSets.forEach((fs) => {
      fs.material.emissiveIntensity = warmInteriorLevel;
    });
    shopGlassMat.emissiveIntensity = 0.12 + t * 0.34;
  };

  document.body.setAttribute(
    'data-facade-styles',
    String(facadeSets.length)
  );
  document.body.setAttribute(
    'data-rooftop-props',
    String(
      acTransforms.length + tankTransforms.length + antennaTransforms.length
    )
  );

  return {
    group,
    facadeSets,
    counts: {
      balconies: balconyTransforms.length,
      acUnits: acTransforms.length,
      waterTanks: tankTransforms.length,
      antennas: antennaTransforms.length,
      awnings: awningTransforms.length,
      shopfronts: shopfrontTransforms.length,
    },
    setTimeOfDay,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      scene.remove(group);
    },
  };
}
