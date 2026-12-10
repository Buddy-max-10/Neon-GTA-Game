import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';
import {
  createArtDecoWindowTexture,
  createRoadTexture,
} from './createTextures';

export interface CityBundle {
  group: THREE.Group;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Procedurally constructs the entire "Neon Coast" 3D city using InstancedMesh
 * batches for 60fps performance:
 * - Road grid + Ocean Drive coastal boulevard
 * - Sidewalk blocks with bevelled Art Deco curbs
 * - Multi-part Art Deco buildings (Primary Pastel Body, Stepped Upper Tier,
 *   Penthouse Crown, Vertical Neon Fin Pillars, Glowing Rooftop Neon Ring, Spire)
 * - Multi-part Tropical Palm Trees (Curved Trunk + 6-Frond Crown)
 * - Street Lamps & Animated 1980s Retro Cruising Vehicles
 */
export function createCity(
  scene: THREE.Scene,
  layout: CityLayoutData,
  maxAnisotropy = 4
): CityBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastCity';

  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Road Surface Base & Coastal Road ("Ocean Drive")
  const roadTex = createRoadTexture(maxAnisotropy);
  const totalWidthX = layout.cityMaxX - layout.cityMinX + 40;
  const totalDepthZ = layout.cityMaxZ - layout.cityMinZ + 320;
  roadTex.repeat.set(totalWidthX / 12, totalDepthZ / 12);

  const roadBaseGeo = new THREE.PlaneGeometry(totalWidthX, totalDepthZ);
  roadBaseGeo.rotateX(-Math.PI / 2);
  const roadBaseMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: 0.48,
    metalness: 0.18,
  });
  const roadBaseMesh = new THREE.Mesh(roadBaseGeo, roadBaseMat);
  roadBaseMesh.position.set(
    (layout.cityMinX + layout.cityMaxX) / 2 - 12,
    0.0,
    0
  );
  roadBaseMesh.receiveShadow = true;
  group.add(roadBaseMesh);
  disposables.push(roadTex, roadBaseGeo, roadBaseMat);

  // Dedicated Coastal Road Strip along the beach ("Ocean Drive") raised by +0.025 on Y
  const coastalRoadGeo = new THREE.PlaneGeometry(
    layout.roadWidth + 1.5,
    totalDepthZ
  );
  coastalRoadGeo.rotateX(-Math.PI / 2);
  const coastalRoadTex = createRoadTexture(maxAnisotropy);
  coastalRoadTex.repeat.set(1, totalDepthZ / 14);
  const coastalRoadMat = new THREE.MeshStandardMaterial({
    map: coastalRoadTex,
    roughness: 0.32,
    metalness: 0.28,
  });
  const coastalRoadMesh = new THREE.Mesh(coastalRoadGeo, coastalRoadMat);
  coastalRoadMesh.position.set(layout.coastalRoadX, 0.025, 0);
  coastalRoadMesh.receiveShadow = true;
  group.add(coastalRoadMesh);
  disposables.push(coastalRoadGeo, coastalRoadTex, coastalRoadMat);

  // Neon median divider reflector along Ocean Drive (reduced to 25% realistic amber glow)
  const medianGeo = new THREE.BoxGeometry(0.16, 0.04, totalDepthZ - 40);
  const medianMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    emissive: 0xd99b26,
    emissiveIntensity: 0.25,
    roughness: 0.35,
    metalness: 0.2,
  });
  const medianMesh = new THREE.Mesh(medianGeo, medianMat);
  medianMesh.position.set(
    layout.coastalRoadX - layout.roadWidth / 2 - 0.2,
    0.04,
    0
  );
  medianMesh.receiveShadow = true;
  group.add(medianMesh);
  disposables.push(medianGeo, medianMat);

  // 2. Instanced Sidewalk Blocks (Warm Coastal Limestone & Travertine Plazas)
  const swCount = layout.sidewalks.length;
  const swGeo = new THREE.BoxGeometry(1, 0.32, 1);
  swGeo.translate(0, 0.16, 0); // Pivot at bottom center (Y = 0)
  const swMat = new THREE.MeshStandardMaterial({
    color: 0xd8d3cb, // Realistic warm limestone sidewalk concrete
    roughness: 0.78,
    metalness: 0.04,
  });
  const swInst = new THREE.InstancedMesh(swGeo, swMat, swCount);
  swInst.castShadow = true;
  swInst.receiveShadow = true;

  // Inner terrazzo courtyard trim per sidewalk block
  const innerSwGeo = new THREE.BoxGeometry(1, 0.36, 1);
  innerSwGeo.translate(0, 0.18, 0);
  const innerSwMat = new THREE.MeshStandardMaterial({
    color: 0xe6e1d8,
    roughness: 0.65,
    metalness: 0.06,
  });
  const innerSwInst = new THREE.InstancedMesh(innerSwGeo, innerSwMat, swCount);
  innerSwInst.castShadow = true;
  innerSwInst.receiveShadow = true;

  layout.sidewalks.forEach((sw, idx) => {
    _dummy.position.set(sw.x, 0, sw.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(sw.width, 1, sw.depth);
    _dummy.updateMatrix();
    swInst.setMatrixAt(idx, _dummy.matrix);

    _dummy.scale.set(sw.width - 1.2, 1, sw.depth - 1.2);
    _dummy.updateMatrix();
    innerSwInst.setMatrixAt(idx, _dummy.matrix);
  });
  swInst.instanceMatrix.needsUpdate = true;
  innerSwInst.instanceMatrix.needsUpdate = true;
  swInst.computeBoundingSphere();
  innerSwInst.computeBoundingSphere();
  group.add(swInst, innerSwInst);
  disposables.push(swGeo, swMat, innerSwGeo, innerSwMat);

  // 3. Instanced Multi-Part Art Deco Buildings
  // Each building is composed of 5 distinct coordinated instanced parts:
  // Part A: Primary Pastel Facade Tower Body (with procedural Art Deco window & emissive texture)
  // Part B: Secondary Stepped Art Deco Setback Tier
  // Part C: Cream Art Deco Penthouse Ziggurat Crown
  // Part D: Subtle Architectural Cornice Trim + Vertical Fin (~25% emissive accent)
  // Part E: Rooftop Brushed-Metal Spire Antenna
  const bCount = layout.buildings.length;
  const { map: winMap, emissiveMap: winEmissive, roughnessMap: winRough } =
    createArtDecoWindowTexture(maxAnisotropy);
  disposables.push(winMap, winEmissive, winRough);

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  unitBoxGeo.translate(0, 0.5, 0); // Bottom-center pivot so height scales upward cleanly

  const primaryMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, // Tinted per instance with pastelHex
    map: winMap,
    emissive: 0xffcfa0,
    emissiveMap: winEmissive,
    emissiveIntensity: 0.22, // Reduced to ~25% of previous 0.85 for realistic golden-hour lighting
    roughnessMap: winRough,
    roughness: 0.68,
    metalness: 0.12,
  });

  const stepMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, // Tinted per instance with pastelHex
    map: winMap,
    emissive: 0xffcfa0,
    emissiveMap: winEmissive,
    emissiveIntensity: 0.18, // Reduced to ~25% of previous 0.75
    roughness: 0.48,
    metalness: 0.18,
  });

  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, // Tinted per instance with warm Art Deco trimHex
    roughness: 0.42,
    metalness: 0.24,
  });

  // Replaced unlit MeshBasicMaterial with physically lit MeshStandardMaterial at 25% emissive intensity
  const neonMat = new THREE.MeshStandardMaterial({
    color: 0xf4efe6,
    emissive: 0xffd2a6,
    emissiveIntensity: 0.18,
    roughness: 0.35,
    metalness: 0.3,
  });

  const spireGeo = new THREE.CylinderGeometry(0.06, 0.22, 1, 8);
  spireGeo.translate(0, 0.5, 0);
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0xd8dce2,
    emissive: 0xffb380,
    emissiveIntensity: 0.12,
    roughness: 0.24,
    metalness: 0.82,
  });

  const primaryInst = new THREE.InstancedMesh(unitBoxGeo, primaryMat, bCount);
  const stepInst = new THREE.InstancedMesh(unitBoxGeo, stepMat, bCount);
  const crownInst = new THREE.InstancedMesh(unitBoxGeo, crownMat, bCount);
  // 2 architectural accents per building: 1 horizontal roof cornice band + 1 vertical Art Deco fin
  const neonInst = new THREE.InstancedMesh(unitBoxGeo, neonMat, bCount * 2);
  const spireInst = new THREE.InstancedMesh(spireGeo, spireMat, bCount);

  primaryInst.castShadow = true;
  primaryInst.receiveShadow = true;
  stepInst.castShadow = true;
  stepInst.receiveShadow = true;
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  neonInst.castShadow = true;
  neonInst.receiveShadow = true;
  spireInst.castShadow = true;
  spireInst.receiveShadow = true;

  const sidewalkTopY = 0.35;

  layout.buildings.forEach((b, idx) => {
    // Part A: Primary Pastel Body
    _dummy.position.set(b.x, sidewalkTopY, b.z);
    _dummy.rotation.set(0, b.rotationY, 0);
    _dummy.scale.set(b.baseWidth, b.baseHeight, b.baseDepth);
    _dummy.updateMatrix();
    primaryInst.setMatrixAt(idx, _dummy.matrix);
    _color.set(b.pastelHex);
    primaryInst.setColorAt(idx, _color);

    // Part B: Secondary Stepped Tier
    const stepY = sidewalkTopY + b.baseHeight;
    _dummy.position.set(b.x, stepY, b.z);
    _dummy.scale.set(b.stepWidth, b.stepHeight, b.stepDepth);
    _dummy.updateMatrix();
    stepInst.setMatrixAt(idx, _dummy.matrix);
    stepInst.setColorAt(idx, _color);

    // Part C: Art Deco Crown
    const crownY = stepY + b.stepHeight;
    _dummy.position.set(b.x, crownY, b.z);
    _dummy.scale.set(b.crownWidth, b.crownHeight, b.crownDepth);
    _dummy.updateMatrix();
    crownInst.setMatrixAt(idx, _dummy.matrix);
    _color.set(b.trimHex);
    crownInst.setColorAt(idx, _color);

    // Part D1: Architectural Roof Trim Collar
    _dummy.position.set(b.x, stepY - 0.22, b.z);
    _dummy.scale.set(b.baseWidth + 0.16, 0.22, b.baseDepth + 0.16);
    _dummy.updateMatrix();
    neonInst.setMatrixAt(idx * 2, _dummy.matrix);
    _color.set(b.trimHex);
    neonInst.setColorAt(idx * 2, _color);

    // Part D2: Vertical Art Deco Central Fin along the coastal/front facade
    _dummy.position.set(b.x, sidewalkTopY + 0.4, b.z);
    _dummy.scale.set(b.baseWidth + 0.22, b.baseHeight + b.stepHeight * 0.75, 0.28);
    _dummy.updateMatrix();
    neonInst.setMatrixAt(idx * 2 + 1, _dummy.matrix);
    neonInst.setColorAt(idx * 2 + 1, _color);

    // Part E: Rooftop Spire
    const spireY = crownY + b.crownHeight;
    _dummy.position.set(b.x, spireY, b.z);
    _dummy.scale.set(
      1,
      Math.max(0.01, b.spireHeight),
      1
    );
    _dummy.updateMatrix();
    spireInst.setMatrixAt(idx, _dummy.matrix);
  });

  [primaryInst, stepInst, crownInst, neonInst, spireInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });
  disposables.push(
    unitBoxGeo,
    primaryMat,
    stepMat,
    crownMat,
    neonMat,
    spireGeo,
    spireMat
  );

  // 4. Instanced Multi-Part Tropical Palm Trees (Trunk + 6 Lush Fronds per tree)
  const palmCount = layout.palms.length;
  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.24, 4.2, 7, 4);
  trunkGeo.translate(0, 2.1, 0);
  // Curve the palm trunk slightly for natural tropical silhouette
  const tPos = trunkGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const py = tPos.getY(i);
    const bend = Math.pow(py / 4.2, 2) * 0.55;
    tPos.setX(i, tPos.getX(i) + bend);
  }
  trunkGeo.computeVertexNormals();

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x6e5240,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });

  // Build a composite 6-frond tropical palm canopy geometry
  const frondShapeGeo = new THREE.ConeGeometry(0.45, 2.3, 4);
  frondShapeGeo.rotateX(Math.PI / 2);
  frondShapeGeo.translate(0, 0, 1.15);
  // Droop the tip of the frond
  const fPos = frondShapeGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const fz = fPos.getZ(i);
    if (fz > 1.2) {
      fPos.setY(i, fPos.getY(i) - (fz - 1.2) * 0.45);
    }
  }
  frondShapeGeo.computeVertexNormals();

  const frondMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.04,
    flatShading: true,
  });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);
  const frondsPerPalm = 6;
  const frondInst = new THREE.InstancedMesh(
    frondShapeGeo,
    frondMat,
    palmCount * frondsPerPalm
  );
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;
  frondInst.castShadow = true;
  frondInst.receiveShadow = true;

  const palmTints = ['#2d6a3e', '#3a7d44', '#4a8c50', '#346e42'];

  layout.palms.forEach((p, idx) => {
    const baseY = p.x > layout.coastalRoadX + 3 ? 0.05 : 0.34;
    _dummy.position.set(p.x, baseY, p.z);
    _dummy.rotation.set(0, p.rotationY, 0);
    _dummy.scale.setScalar(p.scale);
    _dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, _dummy.matrix);

    // Top of the curved trunk in world space
    const tipX = p.x + Math.cos(p.rotationY) * 0.55 * p.scale;
    const tipZ = p.z - Math.sin(p.rotationY) * 0.55 * p.scale;
    const tipY = baseY + 4.15 * p.scale;

    _color.set(palmTints[idx % palmTints.length]);

    for (let f = 0; f < frondsPerPalm; f++) {
      const angle = p.rotationY + (f * Math.PI * 2) / frondsPerPalm;
      _dummy.position.set(tipX, tipY, tipZ);
      _dummy.rotation.set(0.28 + (f % 2) * 0.12, angle, 0);
      _dummy.scale.setScalar(p.scale * (0.9 + (f % 3) * 0.08));
      _dummy.updateMatrix();
      frondInst.setMatrixAt(idx * frondsPerPalm + f, _dummy.matrix);
      frondInst.setColorAt(idx * frondsPerPalm + f, _color);
    }
  });

  trunkInst.instanceMatrix.needsUpdate = true;
  frondInst.instanceMatrix.needsUpdate = true;
  if (frondInst.instanceColor) frondInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  frondInst.computeBoundingSphere();
  group.add(trunkInst, frondInst);
  disposables.push(trunkGeo, trunkMat, frondShapeGeo, frondMat);

  // 5. Instanced Street Lamps (Pole + Warm Luminaire Bar)
  const lampCount = layout.lamps.length;
  const lampPoleGeo = new THREE.CylinderGeometry(0.05, 0.08, 3.4, 6);
  lampPoleGeo.translate(0, 1.7, 0);
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x2b3038,
    roughness: 0.42,
    metalness: 0.72,
  });

  const lampBulbGeo = new THREE.BoxGeometry(0.75, 0.14, 0.22);
  lampBulbGeo.translate(0.25, 3.4, 0);
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff5e4,
    emissive: 0xffd296,
    emissiveIntensity: 0.42, // Reduced to ~25% of previous 1.8
    roughness: 0.18,
  });

  const lampPoleInst = new THREE.InstancedMesh(
    lampPoleGeo,
    lampPoleMat,
    lampCount
  );
  const lampBulbInst = new THREE.InstancedMesh(
    lampBulbGeo,
    lampBulbMat,
    lampCount
  );
  lampPoleInst.castShadow = true;
  lampPoleInst.receiveShadow = true;

  layout.lamps.forEach((l, idx) => {
    _dummy.position.set(l.x, 0.3, l.z);
    _dummy.rotation.set(0, l.rotationY, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    lampPoleInst.setMatrixAt(idx, _dummy.matrix);
    lampBulbInst.setMatrixAt(idx, _dummy.matrix);
    _color.set(0xffe4bc);
    lampBulbInst.setColorAt(idx, _color);
  });

  lampPoleInst.instanceMatrix.needsUpdate = true;
  lampBulbInst.instanceMatrix.needsUpdate = true;
  if (lampBulbInst.instanceColor) lampBulbInst.instanceColor.needsUpdate = true;
  lampPoleInst.computeBoundingSphere();
  lampBulbInst.computeBoundingSphere();
  group.add(lampPoleInst, lampBulbInst);
  disposables.push(lampPoleGeo, lampPoleMat, lampBulbGeo, lampBulbMat);

  // 6. Instanced Multi-Part 1980s Cruising Sports Cars (Lower Wedge Hull + Glass Canopy + Tail Strip)
  const vCount = layout.vehicles.length;
  const carHullGeo = new THREE.BoxGeometry(1.45, 0.46, 3.2);
  carHullGeo.translate(0, 0.32, 0);
  const carHullMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.24,
    metalness: 0.48,
  });

  const carCabinGeo = new THREE.BoxGeometry(1.22, 0.36, 1.5);
  carCabinGeo.translate(0, 0.68, -0.15);
  const carCabinMat = new THREE.MeshStandardMaterial({
    color: 0x1a2028,
    roughness: 0.14,
    metalness: 0.8,
  });

  const carLightGeo = new THREE.BoxGeometry(1.38, 0.14, 3.28);
  carLightGeo.translate(0, 0.34, 0);
  const carLightMat = new THREE.MeshStandardMaterial({
    color: 0xd92638,
    emissive: 0xd92638,
    emissiveIntensity: 0.45, // Reduced to ~25% of previous 1.9
    roughness: 0.25,
  });

  const carHullInst = new THREE.InstancedMesh(carHullGeo, carHullMat, vCount);
  const carCabinInst = new THREE.InstancedMesh(carCabinGeo, carCabinMat, vCount);
  const carLightInst = new THREE.InstancedMesh(carLightGeo, carLightMat, vCount);

  carHullInst.castShadow = true;
  carHullInst.receiveShadow = true;
  carCabinInst.castShadow = true;
  carCabinInst.receiveShadow = true;
  carLightInst.castShadow = true;

  carHullInst.frustumCulled = false;
  carCabinInst.frustumCulled = false;
  carLightInst.frustumCulled = false;

  layout.vehicles.forEach((v, idx) => {
    _color.set(v.bodyHex);
    carHullInst.setColorAt(idx, _color);
    _color.set(v.neonAccentHex);
    carLightInst.setColorAt(idx, _color);
  });
  if (carHullInst.instanceColor) carHullInst.instanceColor.needsUpdate = true;
  if (carLightInst.instanceColor) carLightInst.instanceColor.needsUpdate = true;

  group.add(carHullInst, carCabinInst, carLightInst);
  disposables.push(
    carHullGeo,
    carHullMat,
    carCabinGeo,
    carCabinMat,
    carLightGeo,
    carLightMat
  );

  // Update vehicle positions along avenues
  const minZ = layout.cityMinZ - 20;
  const maxZ = layout.cityMaxZ + 20;
  const spanZ = maxZ - minZ;

  const update = (elapsedTime: number) => {
    layout.vehicles.forEach((v, idx) => {
      const rawZ = v.startZ + elapsedTime * v.speed * v.direction;
      const wrappedZ = ((((rawZ - minZ) % spanZ) + spanZ) % spanZ) + minZ;
      const rotY = v.direction === 1 ? 0 : Math.PI;

      _dummy.position.set(v.laneX, 0.04, wrappedZ);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();

      carHullInst.setMatrixAt(idx, _dummy.matrix);
      carCabinInst.setMatrixAt(idx, _dummy.matrix);
      carLightInst.setMatrixAt(idx, _dummy.matrix);
    });
    carHullInst.instanceMatrix.needsUpdate = true;
    carCabinInst.instanceMatrix.needsUpdate = true;
    carLightInst.instanceMatrix.needsUpdate = true;
  };

  // Run initial frame transform setup
  update(0);

  scene.add(group);

  return {
    group,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
