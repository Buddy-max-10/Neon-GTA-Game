import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';

export interface OceanBundle {
  group: THREE.Group;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Builds the procedural coastal shoreline:
 * - Multi-layered sandy beach strip with warm coral-gold sand dunes
 * - Animated low-poly stylized ocean with sunset shimmer & shoreline foam
 * - Instanced beachfront pastel parasols and Art Deco lifeguard towers
 */
export function createOcean(
  scene: THREE.Scene,
  layout: CityLayoutData
): OceanBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastOcean';

  const disposables: Array<{ dispose: () => void }> = [];
  const totalZLength = (layout.cityMaxZ - layout.cityMinZ) + 320;

  // 1. Promenade Sea-Wall Walk (Disjoint Y = 0.24 to prevent Z-fighting)
  const seawallWidth = 3.2;
  const seawallX = layout.coastalRoadX + layout.roadWidth / 2 + seawallWidth / 2;
  const seawallGeo = new THREE.BoxGeometry(seawallWidth, 0.42, totalZLength);
  const seawallMat = new THREE.MeshStandardMaterial({
    color: 0xdcd7cf,
    roughness: 0.74,
    metalness: 0.04,
  });
  const seawallMesh = new THREE.Mesh(seawallGeo, seawallMat);
  seawallMesh.position.set(seawallX, 0.14, 0);
  seawallMesh.castShadow = true;
  seawallMesh.receiveShadow = true;
  group.add(seawallMesh);
  disposables.push(seawallGeo, seawallMat);

  // 2. Warm Coastal Sandy Beach Strip (sloping gently into the surf, strictly below seawall top)
  const beachGeo = new THREE.BoxGeometry(
    layout.beachWidth + 2,
    0.45,
    totalZLength,
    12,
    1,
    48
  );
  // Sculpt gentle dune undulation and shoreline slope
  const beachPos = beachGeo.attributes.position;
  for (let i = 0; i < beachPos.count; i++) {
    const vx = beachPos.getX(i);
    const vy = beachPos.getY(i);
    const vz = beachPos.getZ(i);
    if (vy > 0) {
      // Slope downward toward the ocean (+X)
      const normalizedX =
        (vx + (layout.beachWidth + 2) / 2) / (layout.beachWidth + 2);
      const duneWave = Math.sin(vz * 0.07) * 0.06 * (1 - normalizedX);
      beachPos.setY(i, vy - normalizedX * 0.34 + duneWave);
    }
  }
  beachGeo.computeVertexNormals();

  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xe3cba8, // Realistic warm golden coastal sand
    roughness: 0.88,
    metalness: 0.03,
    flatShading: true,
  });
  const beachMesh = new THREE.Mesh(beachGeo, beachMat);
  beachMesh.position.set(layout.beachCenterX + 1.0, -0.08, 0);
  beachMesh.receiveShadow = true;
  group.add(beachMesh);
  disposables.push(beachGeo, beachMat);

  // Wet sand tidal reflection band right along the surf line
  const wetSandWidth = 6.5;
  const shorelineX = layout.beachCenterX + layout.beachWidth / 2 - 0.5;
  const wetSandGeo = new THREE.PlaneGeometry(wetSandWidth, totalZLength);
  wetSandGeo.rotateX(-Math.PI / 2);
  const wetSandMat = new THREE.MeshStandardMaterial({
    color: 0xb89c7d,
    roughness: 0.24,
    metalness: 0.18,
  });
  const wetSandMesh = new THREE.Mesh(wetSandGeo, wetSandMat);
  wetSandMesh.position.set(shorelineX, -0.14, 0);
  wetSandMesh.receiveShadow = true;
  group.add(wetSandMesh);
  disposables.push(wetSandGeo, wetSandMat);

  // 3. Realistic Coastal Ocean with Physical Clearcoat & IBL Sky Reflections
  const oceanDepthZ = totalZLength + 180;
  const oceanGeo = new THREE.PlaneGeometry(
    layout.oceanWidth,
    oceanDepthZ,
    56,
    72
  );
  oceanGeo.rotateX(-Math.PI / 2);

  // Store initial X/Z coordinates for deterministic wave animation
  const posAttr = oceanGeo.attributes.position;
  const vertexCount = posAttr.count;
  const baseXZ = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i++) {
    baseXZ[i * 2] = posAttr.getX(i);
    baseXZ[i * 2 + 1] = posAttr.getZ(i);
  }

  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f4c64, // Realistic deep Atlantic turquoise-blue water
    emissive: 0x051824, // Subtle deep water scatter (no purple wash)
    emissiveIntensity: 0.12,
    roughness: 0.14,
    metalness: 0.15,
    clearcoat: 0.95,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.35,
    flatShading: true,
  });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(layout.oceanCenterX, -0.22, 0);
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);
  disposables.push(oceanGeo, oceanMat);

  // 4. Animated Shoreline Surf Foam Ribbon (Instanced low-poly foam crests)
  const foamCount = 64;
  const foamGeo = new THREE.BoxGeometry(0.95, 0.08, 4.8);
  const foamMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7f9,
    emissive: 0xd8e2eb,
    emissiveIntensity: 0.08,
    roughness: 0.48,
    transparent: true,
    opacity: 0.82,
  });
  const foamInstanced = new THREE.InstancedMesh(foamGeo, foamMat, foamCount);
  foamInstanced.receiveShadow = true;
  const foamStartZ = -totalZLength * 0.42;
  const foamStepZ = (totalZLength * 0.84) / foamCount;

  for (let i = 0; i < foamCount; i++) {
    const z = foamStartZ + i * foamStepZ;
    _dummy.position.set(shorelineX + 1.8, -0.14, z);
    _dummy.rotation.set(0, Math.sin(i * 0.7) * 0.08, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    foamInstanced.setMatrixAt(i, _dummy.matrix);
  }
  foamInstanced.instanceMatrix.needsUpdate = true;
  foamInstanced.computeBoundingSphere();
  group.add(foamInstanced);
  disposables.push(foamGeo, foamMat);

  // 5. Composite Multi-Part Beachfront Props: Pastel Umbrellas & Loungers (Instanced)
  const umbrellaCount = 36;
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.9, 6);
  poleGeo.translate(0, 0.95, 0);
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0xfffdf9,
    roughness: 0.5,
    metalness: 0.3,
  });

  const canopyGeo = new THREE.ConeGeometry(1.35, 0.65, 8);
  canopyGeo.translate(0, 1.95, 0);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.6,
    metalness: 0.05,
    flatShading: true,
  });

  const loungerGeo = new THREE.BoxGeometry(1.3, 0.22, 0.75);
  loungerGeo.translate(0, 0.11, 0);
  const loungerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.65,
  });

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, umbrellaCount);
  const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, umbrellaCount);
  const loungerInst = new THREE.InstancedMesh(loungerGeo, loungerMat, umbrellaCount);

  poleInst.castShadow = true;
  poleInst.receiveShadow = true;
  canopyInst.castShadow = true;
  canopyInst.receiveShadow = true;
  loungerInst.castShadow = true;
  loungerInst.receiveShadow = true;

  const umbrellaColors = ['#FF6B8B', '#4DEEEA', '#FFB86C', '#E0BBE4', '#B4F8C8'];
  const minZ = layout.cityMinZ + 12;
  const maxZ = layout.cityMaxZ - 12;

  for (let i = 0; i < umbrellaCount; i++) {
    const t = i / umbrellaCount;
    const z = minZ + t * (maxZ - minZ);
    const x = layout.beachCenterX - 1.5 + Math.sin(i * 2.3) * 3.2;

    _dummy.position.set(x, 0.05, z);
    _dummy.rotation.set(0.06, (i * 1.1) % (Math.PI * 2), -0.08);
    _dummy.scale.setScalar(0.9 + (i % 3) * 0.1);
    _dummy.updateMatrix();

    poleInst.setMatrixAt(i, _dummy.matrix);
    canopyInst.setMatrixAt(i, _dummy.matrix);

    _color.set(umbrellaColors[i % umbrellaColors.length]);
    canopyInst.setColorAt(i, _color);

    // Place beach lounger next to the parasol
    _dummy.position.set(x + 0.5, 0.02, z + 0.9);
    _dummy.rotation.set(0, 0.2, -0.06);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    loungerInst.setMatrixAt(i, _dummy.matrix);
    loungerInst.setColorAt(i, _color);
  }

  poleInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  loungerInst.instanceMatrix.needsUpdate = true;
  if (loungerInst.instanceColor) loungerInst.instanceColor.needsUpdate = true;

  poleInst.computeBoundingSphere();
  canopyInst.computeBoundingSphere();
  loungerInst.computeBoundingSphere();

  group.add(poleInst, canopyInst, loungerInst);
  disposables.push(poleGeo, poleMat, canopyGeo, canopyMat, loungerGeo, loungerMat);

  // 6. Iconic Art Deco Lifeguard Stands (Composite 5-part THREE.Group structures)
  const standPositionsZ = [-65, -20, 25, 70];
  standPositionsZ.forEach((sz, idx) => {
    const stand = new THREE.Group();
    const standX = layout.beachCenterX + 1.8;
    stand.position.set(standX, 0.02, sz);

    const standColor = umbrellaColors[idx % umbrellaColors.length];

    // Part 1: 4 angled timber stilts
    const stiltGeo = new THREE.BoxGeometry(0.22, 2.2, 0.22);
    const stiltMat = new THREE.MeshStandardMaterial({
      color: 0xfff8f0,
      roughness: 0.75,
    });
    const offsets = [
      [-0.85, -0.85],
      [0.85, -0.85],
      [-0.85, 0.85],
      [0.85, 0.85],
    ];
    offsets.forEach(([ox, oz]) => {
      const stilt = new THREE.Mesh(stiltGeo, stiltMat);
      stilt.position.set(ox, 1.1, oz);
      stand.add(stilt);
    });

    // Part 2: Elevated observation deck platform
    const deckGeo = new THREE.BoxGeometry(2.6, 0.22, 2.6);
    const deckMesh = new THREE.Mesh(deckGeo, stiltMat);
    deckMesh.position.set(0, 2.2, 0);
    stand.add(deckMesh);

    // Part 3: Pastel Art Deco cabin body
    const cabinGeo = new THREE.BoxGeometry(1.9, 1.85, 1.9);
    const cabinMat = new THREE.MeshStandardMaterial({
      color: standColor,
      roughness: 0.55,
    });
    const cabinMesh = new THREE.Mesh(cabinGeo, cabinMat);
    cabinMesh.position.set(0, 3.2, -0.15);
    cabinMesh.castShadow = true;
    stand.add(cabinMesh);

    // Part 4: Circular Art Deco porthole window
    const portGeo = new THREE.CylinderGeometry(0.42, 0.42, 2.02, 16);
    portGeo.rotateZ(Math.PI / 2);
    const portMat = new THREE.MeshStandardMaterial({
      color: 0x241936,
      emissive: 0xffb86c,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    const portMesh = new THREE.Mesh(portGeo, portMat);
    portMesh.position.set(0, 3.3, -0.15);
    stand.add(portMesh);

    // Part 5: Stepped overhang roof with neon trim
    const roofGeo = new THREE.BoxGeometry(2.5, 0.24, 2.7);
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0xfff8f0,
      emissive: standColor,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.set(0, 4.22, 0);
    stand.add(roofMesh);

    group.add(stand);
    disposables.push(stiltGeo, stiltMat, deckGeo, cabinGeo, cabinMat, portGeo, portMat, roofGeo, roofMat);
  });

  scene.add(group);

  // Wave & Surf Animation function called each frame
  const update = (elapsedTime: number) => {
    for (let i = 0; i < vertexCount; i++) {
      const vx = baseXZ[i * 2];
      const vz = baseXZ[i * 2 + 1];

      // Distance from beach edge
      const distFromShore = vx + layout.oceanWidth / 2;
      const shoreAmp = THREE.MathUtils.clamp(distFromShore / 25, 0.15, 1.0);

      const wave1 = Math.sin(vx * 0.16 - elapsedTime * 1.8 + vz * 0.05) * 0.42;
      const wave2 = Math.cos(vz * 0.12 + elapsedTime * 1.35) * 0.24;
      posAttr.setY(i, (wave1 + wave2) * shoreAmp);
    }
    posAttr.needsUpdate = true;
    oceanGeo.computeVertexNormals();

    // Animate shoreline foam pulsing back and forth
    for (let i = 0; i < foamCount; i++) {
      const z = foamStartZ + i * foamStepZ;
      const surge = Math.sin(elapsedTime * 2.1 + i * 0.45) * 0.85;
      _dummy.position.set(shorelineX + 1.6 + surge, -0.14, z);
      _dummy.rotation.set(0, Math.sin(i * 0.7) * 0.08, 0);
      const scaleX = 0.75 + Math.cos(elapsedTime * 2.1 + i * 0.45) * 0.35;
      _dummy.scale.set(scaleX, 1, 1);
      _dummy.updateMatrix();
      foamInstanced.setMatrixAt(i, _dummy.matrix);
    }
    foamInstanced.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
