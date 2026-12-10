import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';
import { PBRMaterialsBundle } from './createPBRMaterials';

export interface RoadDetailsBundle {
  group: THREE.Group;
  counts: {
    curbsAndGutters: number;
    laneMarkings: number;
    crosswalkStripes: number;
    manholes: number;
    puddles: number;
    cracksAndPatches: number;
    oilAndTireMarks: number;
    sandAndLeafDecals: number;
    streetSigns: number;
    trafficLights: number;
    fireHydrants: number;
    parkingMeters: number;
    trashBins: number;
    busStops: number;
    wireSegments: number;
  };
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Generates procedural alpha-masked decal textures for:
 * - Organic reflective water puddles
 * - Branched asphalt tar cracks & repair patches
 * - Oil stains & rubber tire wear tracks
 * - Windblown coastal sand drifts & fallen palm leaf litter
 * - Cast-iron waffle manhole cover albedo & normal
 */
function createDecalTextures(anisotropy = 16) {
  const rand = createSeededRandom(8812);

  // 1. Organic Feathered Puddle Mask Texture (zero hard polygon border)
  const puddleCanvas = document.createElement('canvas');
  puddleCanvas.width = 256;
  puddleCanvas.height = 256;
  const pCtx = puddleCanvas.getContext('2d')!;
  pCtx.clearRect(0, 0, 256, 256);
  const puddleLobes = [
    { cx: 128, cy: 128, r: 96 },
    { cx: 96, cy: 116, r: 68 },
    { cx: 158, cy: 138, r: 72 },
  ];
  puddleLobes.forEach((lobe) => {
    const pGrad = pCtx.createRadialGradient(
      lobe.cx,
      lobe.cy,
      8,
      lobe.cx,
      lobe.cy,
      lobe.r
    );
    pGrad.addColorStop(0.0, 'rgba(12, 16, 22, 0.72)');
    pGrad.addColorStop(0.55, 'rgba(14, 19, 26, 0.52)');
    pGrad.addColorStop(0.82, 'rgba(16, 22, 30, 0.18)');
    pGrad.addColorStop(1.0, 'rgba(16, 22, 30, 0.0)');
    pCtx.fillStyle = pGrad;
    pCtx.beginPath();
    pCtx.arc(lobe.cx, lobe.cy, lobe.r, 0, Math.PI * 2);
    pCtx.fill();
  });

  // 2. Asphalt Cracks & Tar Patch Decal Texture
  const crackCanvas = document.createElement('canvas');
  crackCanvas.width = 256;
  crackCanvas.height = 256;
  const cCtx = crackCanvas.getContext('2d')!;
  cCtx.clearRect(0, 0, 256, 256);

  // Subtle dark bitumen repair patch with feathered radial falloff
  const patchGrad = cCtx.createRadialGradient(128, 128, 22, 128, 128, 108);
  patchGrad.addColorStop(0.0, 'rgba(16, 18, 22, 0.48)');
  patchGrad.addColorStop(0.7, 'rgba(18, 20, 24, 0.26)');
  patchGrad.addColorStop(1.0, 'rgba(18, 20, 24, 0.0)');
  cCtx.fillStyle = patchGrad;
  cCtx.fillRect(20, 28, 216, 200);

  // Branched tar-sealed cracks
  cCtx.strokeStyle = 'rgba(10, 11, 14, 0.85)';
  cCtx.lineWidth = 2.2;
  for (let b = 0; b < 5; b++) {
    let cx = 30 + rand() * 36;
    let cy = 44 + rand() * 168;
    cCtx.beginPath();
    cCtx.moveTo(cx, cy);
    for (let s = 0; s < 9; s++) {
      cx += 18 + rand() * 14;
      cy += (rand() - 0.5) * 26;
      cCtx.lineTo(cx, cy);
    }
    cCtx.stroke();
  }

  // 3. Oil Stain & Dual Tire Track Decal Texture
  const oilCanvas = document.createElement('canvas');
  oilCanvas.width = 256;
  oilCanvas.height = 256;
  const oCtx = oilCanvas.getContext('2d')!;
  oCtx.clearRect(0, 0, 256, 256);

  // Twin parallel rubber tire tracks
  oCtx.fillStyle = 'rgba(15, 16, 19, 0.36)';
  for (let y = 16; y < 240; y += 6) {
    oCtx.fillRect(58, y, 22, 4);
    oCtx.fillRect(176, y, 22, 4);
  }
  // Center engine oil drip blotch
  const oGrad = oCtx.createRadialGradient(128, 128, 6, 128, 128, 54);
  oGrad.addColorStop(0, 'rgba(10, 11, 14, 0.68)');
  oGrad.addColorStop(0.6, 'rgba(16, 18, 22, 0.32)');
  oGrad.addColorStop(1, 'rgba(16, 18, 22, 0.0)');
  oCtx.fillStyle = oGrad;
  oCtx.beginPath();
  oCtx.arc(128, 128, 54, 0, Math.PI * 2);
  oCtx.fill();

  // 4. Coastal Windblown Sand & Fallen Leaves Decal Texture
  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = 256;
  sandCanvas.height = 256;
  const sCtx = sandCanvas.getContext('2d')!;
  sCtx.clearRect(0, 0, 256, 256);

  const sGrad = sCtx.createRadialGradient(128, 128, 12, 128, 128, 112);
  sGrad.addColorStop(0, 'rgba(214, 190, 152, 0.52)');
  sGrad.addColorStop(0.6, 'rgba(206, 182, 144, 0.26)');
  sGrad.addColorStop(1, 'rgba(206, 182, 144, 0.0)');
  sCtx.fillStyle = sGrad;
  sCtx.beginPath();
  sCtx.arc(128, 128, 112, 0, Math.PI * 2);
  sCtx.fill();

  // Scattered dried palm frond & sea-grape leaves
  const leafColors = ['#5c703e', '#78643a', '#486236', '#8c7344'];
  for (let l = 0; l < 28; l++) {
    const lx = 44 + rand() * 168;
    const ly = 44 + rand() * 168;
    const la = rand() * Math.PI * 2;
    sCtx.save();
    sCtx.translate(lx, ly);
    sCtx.rotate(la);
    sCtx.fillStyle = leafColors[l % leafColors.length];
    sCtx.fillRect(-5, -1.5, 10, 3);
    sCtx.restore();
  }

  // 5. Cast-Iron Manhole Cover Texture
  const mhCanvas = document.createElement('canvas');
  mhCanvas.width = 128;
  mhCanvas.height = 128;
  const mCtx = mhCanvas.getContext('2d')!;
  mCtx.fillStyle = '#3a3d42';
  mCtx.fillRect(0, 0, 128, 128);
  mCtx.strokeStyle = '#222528';
  mCtx.lineWidth = 6;
  mCtx.beginPath();
  mCtx.arc(64, 64, 56, 0, Math.PI * 2);
  mCtx.stroke();
  mCtx.beginPath();
  mCtx.arc(64, 64, 38, 0, Math.PI * 2);
  mCtx.stroke();
  // Waffle grid bars
  mCtx.lineWidth = 3;
  for (let i = 20; i <= 108; i += 14) {
    mCtx.beginPath();
    mCtx.moveTo(i, 20);
    mCtx.lineTo(i, 108);
    mCtx.stroke();
    mCtx.beginPath();
    mCtx.moveTo(20, i);
    mCtx.lineTo(108, i);
    mCtx.stroke();
  }

  const wrapTex = (canvas: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return t;
  };

  return {
    puddleTex: wrapTex(puddleCanvas),
    crackTex: wrapTex(crackCanvas),
    oilTex: wrapTex(oilCanvas),
    sandLeafTex: wrapTex(sandCanvas),
    manholeTex: wrapTex(mhCanvas),
  };
}

/**
 * Adds realistic road details, 3D curbs & gutters, lane markings, crosswalks, manholes,
 * street props (street signs, traffic lights, fire hydrants, parking meters, trash bins,
 * bus stops, overhead utility wires), and surface decals (cracks, tar patches, oil stains,
 * tire marks, reflective puddles, and beach sand/leaf drifts) (`createRoadDetails`).
 * All repeated geometry uses InstancedMesh or batched LineSegments with zero per-frame allocations.
 */
export function createRoadDetails(
  scene: THREE.Scene,
  layout: CityLayoutData,
  pbrBundle: PBRMaterialsBundle
): RoadDetailsBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastRoadDetails';

  const disposables: Array<{ dispose: () => void }> = [];
  const rand = createSeededRandom(9204);
  const anisotropy = pbrBundle.anisotropy;

  const { puddleTex, crackTex, oilTex, sandLeafTex, manholeTex } =
    createDecalTextures(anisotropy);
  disposables.push(puddleTex, crackTex, oilTex, sandLeafTex, manholeTex);

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  unitBoxGeo.translate(0, 0.5, 0);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  planeGeo.rotateX(-Math.PI / 2);
  disposables.push(unitBoxGeo, planeGeo);

  // ---------------------------------------------------------------------------
  // 1. 3D Raised Curbs with Height & Concrete Storm Gutters around Every Block
  // ---------------------------------------------------------------------------
  const curbTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
  }> = [];
  const gutterTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
  }> = [];

  layout.sidewalks.forEach((sw) => {
    const hw = sw.width / 2;
    const hd = sw.depth / 2;
    const curbW = 0.28;
    const curbH = 0.35;
    const gutW = 0.52;

    // 4 raised granite/concrete curb edges around each sidewalk block
    curbTransforms.push(
      { x: sw.x, y: 0, z: sw.z + hd + curbW / 2, sx: sw.width + curbW * 2, sy: curbH, sz: curbW },
      { x: sw.x, y: 0, z: sw.z - hd - curbW / 2, sx: sw.width + curbW * 2, sy: curbH, sz: curbW },
      { x: sw.x + hw + curbW / 2, y: 0, z: sw.z, sx: curbW, sy: curbH, sz: sw.depth },
      { x: sw.x - hw - curbW / 2, y: 0, z: sw.z, sx: curbW, sy: curbH, sz: sw.depth }
    );

    // 4 concrete drainage gutter aprons just outside the curb on the road surface
    gutterTransforms.push(
      { x: sw.x, y: 0.014, z: sw.z + hd + curbW + gutW / 2, sx: sw.width + 1.0, sz: gutW },
      { x: sw.x, y: 0.014, z: sw.z - hd - curbW - gutW / 2, sx: sw.width + 1.0, sz: gutW },
      { x: sw.x + hw + curbW + gutW / 2, y: 0.014, z: sw.z, sx: gutW, sz: sw.depth + 1.0 },
      { x: sw.x - hw - curbW - gutW / 2, y: 0.014, z: sw.z, sx: gutW, sz: sw.depth + 1.0 }
    );
  });

  const curbMat = new THREE.MeshStandardMaterial({
    color: 0xc2bcb2,
    map: pbrBundle.textures.concrete.map,
    normalMap: pbrBundle.textures.concrete.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.78,
    metalness: 0.05,
  });
  const gutterMat = new THREE.MeshStandardMaterial({
    color: 0x8e8a83,
    roughness: 0.68,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(curbMat, gutterMat);

  const curbInst = new THREE.InstancedMesh(
    unitBoxGeo,
    curbMat,
    curbTransforms.length
  );
  const gutterInst = new THREE.InstancedMesh(
    planeGeo,
    gutterMat,
    gutterTransforms.length
  );
  curbInst.castShadow = true;
  curbInst.receiveShadow = true;
  gutterInst.receiveShadow = true;

  curbTransforms.forEach((ct, i) => {
    _dummy.position.set(ct.x, ct.y, ct.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(ct.sx, ct.sy, ct.sz);
    _dummy.updateMatrix();
    curbInst.setMatrixAt(i, _dummy.matrix);
  });
  gutterTransforms.forEach((gt, i) => {
    _dummy.position.set(gt.x, gt.y, gt.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(gt.sx, 1, gt.sz);
    _dummy.updateMatrix();
    gutterInst.setMatrixAt(i, _dummy.matrix);
  });
  curbInst.instanceMatrix.needsUpdate = true;
  gutterInst.instanceMatrix.needsUpdate = true;
  curbInst.computeBoundingSphere();
  gutterInst.computeBoundingSphere();
  group.add(curbInst, gutterInst);

  // ---------------------------------------------------------------------------
  // 2. Lane Markings (Double Yellow Centerlines + White Lane Dashes) & Crosswalks
  // ---------------------------------------------------------------------------
  const cellSpan = layout.blockSize + layout.roadWidth; // 32m
  const totalRows = layout.gridRows; // 6
  const halfDepthZ = (totalRows * cellSpan) / 2;

  // Avenue X coordinates (North-South roads)
  const avenueXs: number[] = [layout.coastalRoadX];
  for (let c = 0; c < layout.gridCols - 1; c++) {
    const blockCenterX = -10 - c * cellSpan - layout.blockSize / 2;
    avenueXs.push(blockCenterX - layout.blockSize / 2 - layout.roadWidth / 2);
  }

  // Cross-street Z coordinates (East-West roads between rows)
  const crossStreetZs: number[] = [];
  for (let r = 0; r < totalRows - 1; r++) {
    const blockCenterZ =
      -halfDepthZ + r * cellSpan + layout.blockSize / 2 + layout.roadWidth / 2;
    crossStreetZs.push(
      blockCenterZ + layout.blockSize / 2 + layout.roadWidth / 2
    );
  }

  const laneMarkTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
    isYellow: boolean;
  }> = [];

  // Populate double-yellow centerlines and white lane dashes along each North-South avenue
  avenueXs.forEach((ax) => {
    const baseY = ax === layout.coastalRoadX ? 0.036 : 0.016;
    for (let r = 0; r < totalRows; r++) {
      const segMinZ =
        -halfDepthZ + r * cellSpan + layout.roadWidth / 2 + 1.2;
      const segMaxZ = segMinZ + layout.blockSize - 2.4;
      const segLen = segMaxZ - segMinZ;
      const segMidZ = (segMinZ + segMaxZ) / 2;

      // Double yellow centerline pair
      laneMarkTransforms.push(
        { x: ax - 0.14, y: baseY, z: segMidZ, sx: 0.13, sz: segLen, isYellow: true },
        { x: ax + 0.14, y: baseY, z: segMidZ, sx: 0.13, sz: segLen, isYellow: true }
      );

      // White dashed lane dividers & shoulder lines
      for (let z = segMinZ + 2.0; z <= segMaxZ - 2.0; z += 5.0) {
        laneMarkTransforms.push(
          { x: ax - 2.6, y: baseY, z, sx: 0.13, sz: 2.2, isYellow: false },
          { x: ax + 2.6, y: baseY, z, sx: 0.13, sz: 2.2, isYellow: false }
        );
      }
    }
  });

  // Populate East-West cross-street centerlines
  crossStreetZs.forEach((cz) => {
    for (let c = 0; c < layout.gridCols; c++) {
      const blockCenterX = -10 - c * cellSpan - layout.blockSize / 2;
      laneMarkTransforms.push(
        {
          x: blockCenterX,
          y: 0.016,
          z: cz - 0.14,
          sx: layout.blockSize - 2.4,
          sz: 0.13,
          isYellow: true,
        },
        {
          x: blockCenterX,
          y: 0.016,
          z: cz + 0.14,
          sx: layout.blockSize - 2.4,
          sz: 0.13,
          isYellow: true,
        }
      );
    }
  });

  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.65,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposables.push(paintMat);

  const laneMarkInst = new THREE.InstancedMesh(
    planeGeo,
    paintMat,
    laneMarkTransforms.length
  );
  laneMarkInst.receiveShadow = true;

  laneMarkTransforms.forEach((lm, i) => {
    _dummy.position.set(lm.x, lm.y, lm.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(lm.sx, 1, lm.sz);
    _dummy.updateMatrix();
    laneMarkInst.setMatrixAt(i, _dummy.matrix);
    _color.set(lm.isYellow ? '#d9a12b' : '#dcd8d0'); // Weathered traffic yellow & road white
    laneMarkInst.setColorAt(i, _color);
  });
  laneMarkInst.instanceMatrix.needsUpdate = true;
  if (laneMarkInst.instanceColor) laneMarkInst.instanceColor.needsUpdate = true;
  laneMarkInst.computeBoundingSphere();
  group.add(laneMarkInst);

  // Zebra-Stripe Crosswalks at Every Intersection
  const crosswalkTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
  }> = [];

  avenueXs.forEach((ax) => {
    const baseY = ax === layout.coastalRoadX ? 0.038 : 0.018;
    crossStreetZs.forEach((cz) => {
      // North & South crosswalks across the avenue
      for (const offsetZ of [-5.8, 5.8]) {
        for (let s = -3.6; s <= 3.6; s += 0.9) {
          crosswalkTransforms.push({
            x: ax + s,
            y: baseY,
            z: cz + offsetZ,
            sx: 0.45,
            sz: 2.3,
          });
        }
      }
      // West crosswalk across the cross-street
      for (let s = -3.6; s <= 3.6; s += 0.9) {
        crosswalkTransforms.push({
          x: ax - 5.8,
          y: 0.018,
          z: cz + s,
          sx: 2.3,
          sz: 0.45,
        });
      }
    });
  });

  const crosswalkInst = new THREE.InstancedMesh(
    planeGeo,
    paintMat,
    crosswalkTransforms.length
  );
  crosswalkInst.receiveShadow = true;
  _color.set('#dad6ce');
  crosswalkTransforms.forEach((cw, i) => {
    _dummy.position.set(cw.x, cw.y, cw.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(cw.sx, 1, cw.sz);
    _dummy.updateMatrix();
    crosswalkInst.setMatrixAt(i, _dummy.matrix);
    crosswalkInst.setColorAt(i, _color);
  });
  crosswalkInst.instanceMatrix.needsUpdate = true;
  if (crosswalkInst.instanceColor)
    crosswalkInst.instanceColor.needsUpdate = true;
  crosswalkInst.computeBoundingSphere();
  group.add(crosswalkInst);

  // ---------------------------------------------------------------------------
  // 3. Cast-Iron Manholes along Avenues & Intersections
  // ---------------------------------------------------------------------------
  const manholePositions: Array<{ x: number; y: number; z: number }> = [];
  avenueXs.forEach((ax) => {
    const baseY = ax === layout.coastalRoadX ? 0.04 : 0.02;
    for (let z = layout.cityMinZ + 18; z <= layout.cityMaxZ - 18; z += 22) {
      manholePositions.push({
        x: ax + (rand() - 0.5) * 2.2,
        y: baseY,
        z,
      });
    }
  });

  const manholeGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.02, 16);
  const manholeMat = new THREE.MeshStandardMaterial({
    map: manholeTex,
    roughness: 0.52,
    metalness: 0.78,
  });
  disposables.push(manholeGeo, manholeMat);

  const manholeInst = new THREE.InstancedMesh(
    manholeGeo,
    manholeMat,
    manholePositions.length
  );
  manholeInst.receiveShadow = true;
  manholePositions.forEach((mp, i) => {
    _dummy.position.set(mp.x, mp.y, mp.z);
    _dummy.rotation.set(0, i * 0.9, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    manholeInst.setMatrixAt(i, _dummy.matrix);
  });
  manholeInst.instanceMatrix.needsUpdate = true;
  manholeInst.computeBoundingSphere();
  group.add(manholeInst);

  // ---------------------------------------------------------------------------
  // 4. Decal-Style Road Surface Variation:
  //    - Reflective Water Puddles (low roughness clearcoat)
  //    - Asphalt Cracks & Patched Tar Sections (matte roughness)
  //    - Oil Stains & Rubber Tire Tracks
  //    - Windblown Coastal Sand & Leaf Litter near Beach Streets
  // ---------------------------------------------------------------------------
  const puddleTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
    ry: number;
  }> = [];
  const crackTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
    ry: number;
  }> = [];
  const oilTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
    ry: number;
  }> = [];
  const sandLeafTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sz: number;
    ry: number;
  }> = [];

  avenueXs.forEach((ax, aIdx) => {
    const baseY = ax === layout.coastalRoadX ? 0.037 : 0.017;
    for (let z = layout.cityMinZ + 12; z <= layout.cityMaxZ - 12; z += 13.5) {
      // Reflective puddles near gutters and road depressions
      if (rand() > 0.45) {
        puddleTransforms.push({
          x: ax + (rand() > 0.5 ? 2.55 : -2.55) + (rand() - 0.5) * 0.85,
          y: baseY + 0.003,
          z: z + (rand() - 0.5) * 3.0,
          sx: 2.1 + rand() * 2.0,
          sz: 2.8 + rand() * 3.6,
          ry: rand() * Math.PI * 2,
        });
      }

      // Asphalt cracks and tar repair patches
      if (rand() > 0.35) {
        crackTransforms.push({
          x: ax + (rand() - 0.5) * 4.8,
          y: baseY + 0.001,
          z: z + (rand() - 0.5) * 4.0,
          sx: 2.4 + rand() * 2.4,
          sz: 2.8 + rand() * 3.4,
          ry: (Math.floor(rand() * 4) * Math.PI) / 2,
        });
      }

      // Oil stains & tire marks along driving lanes
      if (rand() > 0.35) {
        oilTransforms.push({
          x: ax + (rand() > 0.5 ? 2.1 : -2.1),
          y: baseY + 0.002,
          z: z + (rand() - 0.5) * 2.5,
          sx: 1.9,
          sz: 5.5 + rand() * 3.5,
          ry: 0,
        });
      }

      // Windblown beach sand & fallen palm leaves along Ocean Drive & first inland street
      if (aIdx <= 1 && rand() > 0.35) {
        sandLeafTransforms.push({
          x: ax + (aIdx === 0 ? 3.25 : -3.1) + (rand() - 0.5) * 1.1,
          y: baseY + 0.004,
          z: z + (rand() - 0.5) * 3.2,
          sx: 2.2 + rand() * 1.8,
          sz: 3.0 + rand() * 3.2,
          ry: rand() * Math.PI * 2,
        });
      }
    }
  });

  // Reflective Puddle Material (mirror-like wet roughness 0.03 vs matte dry asphalt)
  const puddleMat = new THREE.MeshPhysicalMaterial({
    color: 0x10161e,
    map: puddleTex,
    transparent: true,
    opacity: 0.78,
    roughness: 0.03,
    metalness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const crackMat = new THREE.MeshStandardMaterial({
    map: crackTex,
    transparent: true,
    roughness: 0.88,
    metalness: 0.04,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const oilMat = new THREE.MeshStandardMaterial({
    map: oilTex,
    transparent: true,
    roughness: 0.38,
    metalness: 0.15,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const sandLeafMat = new THREE.MeshStandardMaterial({
    map: sandLeafTex,
    transparent: true,
    roughness: 0.92,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  disposables.push(puddleMat, crackMat, oilMat, sandLeafMat);

  const buildDecalInst = (
    list: typeof puddleTransforms,
    mat: THREE.Material
  ) => {
    const inst = new THREE.InstancedMesh(planeGeo, mat, list.length);
    inst.receiveShadow = true;
    list.forEach((item, i) => {
      _dummy.position.set(item.x, item.y, item.z);
      _dummy.rotation.set(0, item.ry, 0);
      _dummy.scale.set(item.sx, 1, item.sz);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
    return inst;
  };

  buildDecalInst(puddleTransforms, puddleMat);
  buildDecalInst(crackTransforms, crackMat);
  buildDecalInst(oilTransforms, oilMat);
  buildDecalInst(sandLeafTransforms, sandLeafMat);

  // ---------------------------------------------------------------------------
  // 5. Small Believable Street Details (Instanced Props):
  //    - Street Signs (Post + Octagonal Red Stop / Yellow Warning / Green Blade)
  //    - Traffic Lights (Cantilever Pole + Signal Head + Red/Amber/Green Lenses)
  //    - Fire Hydrants (Cast-Iron Red/Yellow Hydrants)
  //    - Parking Meters (Galvanized Curbside Meters)
  //    - Trash Bins (Slatted Municipal Waste Bins)
  //    - Bus Stops (Glass & Steel Transit Shelters with Bench)
  //    - Overhead Utility Wires Sagging Between Poles
  // ---------------------------------------------------------------------------
  const signPositions: Array<{ x: number; z: number; ry: number; color: string }> =
    [];
  const trafficLightPositions: Array<{ x: number; z: number; ry: number }> = [];
  const hydrantPositions: Array<{ x: number; z: number; color: string }> = [];
  const meterPositions: Array<{ x: number; z: number }> = [];
  const trashBinPositions: Array<{ x: number; z: number }> = [];
  const busStopPositions: Array<{ x: number; z: number; ry: number }> = [];

  const sidewalkY = 0.35;

  layout.sidewalks.forEach((sw, idx) => {
    const hw = sw.width / 2 - 0.65;
    const hd = sw.depth / 2 - 0.65;

    // Street signs at NE and SW block corners
    signPositions.push(
      {
        x: sw.x + hw,
        z: sw.z + hd,
        ry: 0,
        color: idx % 2 === 0 ? '#b82828' : '#d99b26', // Stop red or Warning amber
      },
      {
        x: sw.x - hw,
        z: sw.z - hd,
        ry: Math.PI,
        color: '#246b45', // Green street name sign
      }
    );

    // Traffic lights at main avenue intersection corners
    if (sw.col <= 3) {
      trafficLightPositions.push({
        x: sw.x + hw - 0.2,
        z: sw.z - hd + 0.2,
        ry: 0,
      });
    }

    // Fire hydrants along block perimeters
    hydrantPositions.push({
      x: sw.x + hw,
      z: sw.z + 2.8,
      color: idx % 3 === 0 ? '#d99b26' : '#b82c28',
    });

    // Trash bins near corners
    trashBinPositions.push(
      { x: sw.x + hw - 0.4, z: sw.z + hd - 1.4 },
      { x: sw.x - hw + 0.4, z: sw.z - hd + 1.4 }
    );

    // Curbside parking meters spaced every 5.5m along the block edge
    for (let mz = -hd + 3.5; mz <= hd - 3.5; mz += 5.5) {
      meterPositions.push({ x: sw.x + hw + 0.15, z: sw.z + mz });
    }

    // Bus stop shelters along Ocean Drive (col 0) and mid-town avenue (col 2)
    if ((sw.col === 0 || sw.col === 2) && sw.row % 2 === 0) {
      busStopPositions.push({
        x: sw.x + hw - 0.75,
        z: sw.z - 2.2,
        ry: 0,
      });
    }
  });

  const metalPoleMat = new THREE.MeshStandardMaterial({
    color: 0x4a5058,
    roughness: 0.42,
    metalness: 0.78,
  });
  const coloredPropMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.48,
    metalness: 0.25,
  });
  disposables.push(metalPoleMat, coloredPropMat);

  // 5A. Street Signs (Galvanized Post + Colored Sign Plate)
  const signPostGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.35, 6);
  signPostGeo.translate(0, 1.175, 0);
  const signPlateGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.03, 8);
  signPlateGeo.rotateX(Math.PI / 2);
  signPlateGeo.translate(0, 2.22, 0.03);
  disposables.push(signPostGeo, signPlateGeo);

  const signPostInst = new THREE.InstancedMesh(
    signPostGeo,
    metalPoleMat,
    signPositions.length
  );
  const signPlateInst = new THREE.InstancedMesh(
    signPlateGeo,
    coloredPropMat,
    signPositions.length
  );
  signPostInst.castShadow = true;
  signPlateInst.castShadow = true;

  signPositions.forEach((sp, i) => {
    _dummy.position.set(sp.x, sidewalkY, sp.z);
    _dummy.rotation.set(0, sp.ry, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    signPostInst.setMatrixAt(i, _dummy.matrix);
    signPlateInst.setMatrixAt(i, _dummy.matrix);
    _color.set(sp.color);
    signPlateInst.setColorAt(i, _color);
  });
  signPostInst.instanceMatrix.needsUpdate = true;
  signPlateInst.instanceMatrix.needsUpdate = true;
  if (signPlateInst.instanceColor)
    signPlateInst.instanceColor.needsUpdate = true;
  signPostInst.computeBoundingSphere();
  signPlateInst.computeBoundingSphere();
  group.add(signPostInst, signPlateInst);

  // 5B. Traffic Lights (Mast + Cantilever Boom + Signal Head Box + Glowing Lenses)
  const tlPoleGeo = new THREE.CylinderGeometry(0.09, 0.12, 4.8, 8);
  tlPoleGeo.translate(0, 2.4, 0);
  const tlArmGeo = new THREE.BoxGeometry(3.4, 0.1, 0.1);
  tlArmGeo.translate(1.65, 4.65, 0);
  const tlHeadGeo = new THREE.BoxGeometry(0.32, 0.88, 0.28);
  tlHeadGeo.translate(3.15, 4.35, 0);
  const tlLensGeo = new THREE.BoxGeometry(0.18, 0.18, 0.31);
  tlLensGeo.translate(3.15, 4.35, 0);

  const tlHeadMat = new THREE.MeshStandardMaterial({
    color: 0x22262a,
    roughness: 0.5,
    metalness: 0.5,
  });
  const tlLensMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  });
  disposables.push(
    tlPoleGeo,
    tlArmGeo,
    tlHeadGeo,
    tlLensGeo,
    tlHeadMat,
    tlLensMat
  );

  const tlPoleInst = new THREE.InstancedMesh(
    tlPoleGeo,
    metalPoleMat,
    trafficLightPositions.length
  );
  const tlArmInst = new THREE.InstancedMesh(
    tlArmGeo,
    metalPoleMat,
    trafficLightPositions.length
  );
  const tlHeadInst = new THREE.InstancedMesh(
    tlHeadGeo,
    tlHeadMat,
    trafficLightPositions.length
  );
  const tlLensInst = new THREE.InstancedMesh(
    tlLensGeo,
    tlLensMat,
    trafficLightPositions.length
  );
  tlPoleInst.castShadow = true;
  tlArmInst.castShadow = true;
  tlHeadInst.castShadow = true;

  const signalColors = ['#2ec474', '#e8a828', '#d93838']; // Green, Amber, Red
  trafficLightPositions.forEach((tp, i) => {
    _dummy.position.set(tp.x, sidewalkY, tp.z);
    _dummy.rotation.set(0, tp.ry, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    tlPoleInst.setMatrixAt(i, _dummy.matrix);
    tlArmInst.setMatrixAt(i, _dummy.matrix);
    tlHeadInst.setMatrixAt(i, _dummy.matrix);
    tlLensInst.setMatrixAt(i, _dummy.matrix);
    _color.set(signalColors[i % signalColors.length]);
    tlLensInst.setColorAt(i, _color);
  });
  [tlPoleInst, tlArmInst, tlHeadInst, tlLensInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });

  // 5C. Fire Hydrants
  const hydrantGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.68, 8);
  hydrantGeo.translate(0, 0.34, 0);
  disposables.push(hydrantGeo);

  const hydrantInst = new THREE.InstancedMesh(
    hydrantGeo,
    coloredPropMat,
    hydrantPositions.length
  );
  hydrantInst.castShadow = true;
  hydrantInst.receiveShadow = true;
  hydrantPositions.forEach((hp, i) => {
    _dummy.position.set(hp.x, sidewalkY, hp.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    hydrantInst.setMatrixAt(i, _dummy.matrix);
    _color.set(hp.color);
    hydrantInst.setColorAt(i, _color);
  });
  hydrantInst.instanceMatrix.needsUpdate = true;
  if (hydrantInst.instanceColor) hydrantInst.instanceColor.needsUpdate = true;
  hydrantInst.computeBoundingSphere();
  group.add(hydrantInst);

  // 5D. Curbside Parking Meters
  const meterGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.18, 6);
  meterGeo.translate(0, 0.59, 0);
  disposables.push(meterGeo);

  const meterInst = new THREE.InstancedMesh(
    meterGeo,
    metalPoleMat,
    meterPositions.length
  );
  meterInst.castShadow = true;
  meterPositions.forEach((mp, i) => {
    _dummy.position.set(mp.x, sidewalkY, mp.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    meterInst.setMatrixAt(i, _dummy.matrix);
  });
  meterInst.instanceMatrix.needsUpdate = true;
  meterInst.computeBoundingSphere();
  group.add(meterInst);

  // 5E. Municipal Trash Bins
  const binGeo = new THREE.CylinderGeometry(0.24, 0.21, 0.82, 8);
  binGeo.translate(0, 0.41, 0);
  const binMat = new THREE.MeshStandardMaterial({
    color: 0x2c3e35,
    roughness: 0.65,
    metalness: 0.35,
  });
  disposables.push(binGeo, binMat);

  const binInst = new THREE.InstancedMesh(
    binGeo,
    binMat,
    trashBinPositions.length
  );
  binInst.castShadow = true;
  binInst.receiveShadow = true;
  trashBinPositions.forEach((bp, i) => {
    _dummy.position.set(bp.x, sidewalkY, bp.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    binInst.setMatrixAt(i, _dummy.matrix);
  });
  binInst.instanceMatrix.needsUpdate = true;
  binInst.computeBoundingSphere();
  group.add(binInst);

  // 5F. Bus Stop Shelters (Steel Roof Canopy + Glass Back Wall + Passenger Bench)
  const busRoofGeo = new THREE.BoxGeometry(1.45, 0.12, 3.6);
  busRoofGeo.translate(0, 2.45, 0);
  const busGlassGeo = new THREE.BoxGeometry(0.08, 2.35, 3.4);
  busGlassGeo.translate(-0.58, 1.22, 0);
  const busBenchGeo = new THREE.BoxGeometry(0.48, 0.45, 2.2);
  busBenchGeo.translate(-0.25, 0.25, 0);

  const busGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x243442,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.62,
  });
  disposables.push(busRoofGeo, busGlassGeo, busBenchGeo, busGlassMat);

  const busRoofInst = new THREE.InstancedMesh(
    busRoofGeo,
    metalPoleMat,
    busStopPositions.length
  );
  const busGlassInst = new THREE.InstancedMesh(
    busGlassGeo,
    busGlassMat,
    busStopPositions.length
  );
  const busBenchInst = new THREE.InstancedMesh(
    busBenchGeo,
    metalPoleMat,
    busStopPositions.length
  );
  busRoofInst.castShadow = true;
  busRoofInst.receiveShadow = true;
  busBenchInst.castShadow = true;

  busStopPositions.forEach((bs, i) => {
    _dummy.position.set(bs.x, sidewalkY, bs.z);
    _dummy.rotation.set(0, bs.ry, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    busRoofInst.setMatrixAt(i, _dummy.matrix);
    busGlassInst.setMatrixAt(i, _dummy.matrix);
    busBenchInst.setMatrixAt(i, _dummy.matrix);
  });
  [busRoofInst, busGlassInst, busBenchInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });

  // 5G. Overhead Catenary Wires Sagging Between Street Poles
  const wireVertices: number[] = [];
  let wireSegmentCount = 0;

  // Group lamps by approximate X column and connect consecutive Z poles with sagging catenary cables
  const lampsByCol = new Map<number, Array<{ x: number; z: number }>>();
  layout.lamps.forEach((l) => {
    const colKey = Math.round(l.x / 4) * 4;
    let list = lampsByCol.get(colKey);
    if (!list) {
      list = [];
      lampsByCol.set(colKey, list);
    }
    list.push({ x: l.x, z: l.z });
  });

  lampsByCol.forEach((poleList) => {
    poleList.sort((a, b) => a.z - b.z);
    for (let i = 0; i < poleList.length - 1; i++) {
      const p0 = poleList[i];
      const p1 = poleList[i + 1];
      const dist = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      if (dist > 34) continue;

      const steps = 6;
      const attachY = 3.55;
      const sagAmp = 0.36;

      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const x0 = p0.x + (p1.x - p0.x) * t0;
        const z0 = p0.z + (p1.z - p0.z) * t0;
        const y0 = attachY - Math.sin(t0 * Math.PI) * sagAmp;

        const x1 = p0.x + (p1.x - p0.x) * t1;
        const z1 = p0.z + (p1.z - p0.z) * t1;
        const y1 = attachY - Math.sin(t1 * Math.PI) * sagAmp;

        wireVertices.push(x0, y0, z0, x1, y1, z1);
        wireSegmentCount++;
      }
    }
  });

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(wireVertices, 3)
  );
  const wireMat = new THREE.LineBasicMaterial({
    color: 0x1e2228,
    transparent: true,
    opacity: 0.72,
  });
  const wireLines = new THREE.LineSegments(wireGeo, wireMat);
  group.add(wireLines);
  disposables.push(wireGeo, wireMat);

  scene.add(group);

  document.body.setAttribute(
    'data-road-details',
    String(
      curbTransforms.length +
        laneMarkTransforms.length +
        crosswalkTransforms.length +
        manholePositions.length
    )
  );
  document.body.setAttribute(
    'data-street-props',
    String(
      signPositions.length +
        trafficLightPositions.length +
        hydrantPositions.length +
        meterPositions.length +
        trashBinPositions.length +
        busStopPositions.length
    )
  );
  document.body.setAttribute(
    'data-road-decals',
    String(
      puddleTransforms.length +
        crackTransforms.length +
        oilTransforms.length +
        sandLeafTransforms.length
    )
  );

  return {
    group,
    counts: {
      curbsAndGutters: curbTransforms.length + gutterTransforms.length,
      laneMarkings: laneMarkTransforms.length,
      crosswalkStripes: crosswalkTransforms.length,
      manholes: manholePositions.length,
      puddles: puddleTransforms.length,
      cracksAndPatches: crackTransforms.length,
      oilAndTireMarks: oilTransforms.length,
      sandAndLeafDecals: sandLeafTransforms.length,
      streetSigns: signPositions.length,
      trafficLights: trafficLightPositions.length,
      fireHydrants: hydrantPositions.length,
      parkingMeters: meterPositions.length,
      trashBins: trashBinPositions.length,
      busStops: busStopPositions.length,
      wireSegments: wireSegmentCount,
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      scene.remove(group);
    },
  };
}
