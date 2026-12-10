import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';

export interface NeonBundle {
  group: THREE.Group;
  setNeonIntensity: (intensity: number, timeOfDay: number) => void;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

// Strictly Pink and Teal neon palette for the Neon Mood Layer
const NEON_PINK = '#ff2a85';
const NEON_HOT_PINK = '#ff5eae';
const NEON_TEAL = '#00f5d4';
const NEON_AQUA = '#00e5ff';

/**
 * Adds the Neon Mood Layer (`createNeon`) on top of the existing city layout:
 * 1. Emissive pink and teal strips along building edges and rooftops (InstancedMesh).
 * 2. Glowing 3D window grids (random on/off) across building facades using InstancedMesh.
 * 3. Vertical neon signs with abstract geometric shapes (chevrons, rings, diamonds, twin bars — zero readable text).
 * 4. Wet road aesthetic upgrade: makes existing roads dark and glossy (low roughness, slight metalness)
 *    with subtle pink/teal light reflection strips so they reflect the sky and neon colors.
 */
export function createNeon(
  scene: THREE.Scene,
  layout: CityLayoutData
): NeonBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastMoodLayer';

  const disposables: Array<{ dispose: () => void }> = [];
  const rand = createSeededRandom(1988);

  // Shared HDR emissive material driven by uniform uNeonIntensity so sliders & time-of-day
  // adjust all instanced neon strips, window grids, and abstract signs with zero allocations.
  const createEmissiveInstancedMaterial = (baseMultiplier = 1.35) => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    mat.userData.uNeonIntensity = { value: baseMultiplier };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNeonIntensity = mat.userData.uNeonIntensity;
      shader.fragmentShader =
        'uniform float uNeonIntensity;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb *= uNeonIntensity;'
        );
    };
    return mat;
  };

  const stripMat = createEmissiveInstancedMaterial(1.35);
  const windowGridMat = createEmissiveInstancedMaterial(1.15);
  const signMat = createEmissiveInstancedMaterial(1.45);
  disposables.push(stripMat, windowGridMat, signMat);

  // ---------------------------------------------------------------------------
  // 1. Emissive Pink & Teal Strips along Building Edges and Rooftops
  // ---------------------------------------------------------------------------
  const stripTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    ry: number;
    hex: string;
  }> = [];

  const sidewalkTopY = 0.35;

  layout.buildings.forEach((b, idx) => {
    const isPinkPrimary = idx % 2 === 0;
    const primaryNeon = isPinkPrimary ? NEON_PINK : NEON_TEAL;
    const secondaryNeon = isPinkPrimary ? NEON_TEAL : NEON_HOT_PINK;

    const hw = b.baseWidth / 2;
    const hd = b.baseDepth / 2;

    // 4 vertical corner edge strips running up the primary building edges
    const corners = [
      [hw + 0.06, hd + 0.06],
      [-hw - 0.06, hd + 0.06],
      [hw + 0.06, -hd - 0.06],
      [-hw - 0.06, -hd - 0.06],
    ];
    corners.forEach(([cx, cz], cIdx) => {
      stripTransforms.push({
        x: b.x + cx,
        y: sidewalkTopY + b.baseHeight / 2,
        z: b.z + cz,
        sx: 0.14,
        sy: b.baseHeight - 0.2,
        sz: 0.14,
        ry: 0,
        hex: cIdx % 2 === 0 ? primaryNeon : secondaryNeon,
      });
    });

    // Upper stepped-tier rooftop perimeter neon strips (4 edges around the setback roof)
    const stepTopY = sidewalkTopY + b.baseHeight + b.stepHeight;
    const shw = b.stepWidth / 2;
    const shd = b.stepDepth / 2;

    stripTransforms.push(
      {
        x: b.x,
        y: stepTopY,
        z: b.z + shd + 0.07,
        sx: b.stepWidth + 0.2,
        sy: 0.18,
        sz: 0.14,
        ry: 0,
        hex: secondaryNeon,
      },
      {
        x: b.x,
        y: stepTopY,
        z: b.z - shd - 0.07,
        sx: b.stepWidth + 0.2,
        sy: 0.18,
        sz: 0.14,
        ry: 0,
        hex: secondaryNeon,
      },
      {
        x: b.x + shw + 0.07,
        y: stepTopY,
        z: b.z,
        sx: 0.14,
        sy: 0.18,
        sz: b.stepDepth + 0.2,
        ry: 0,
        hex: primaryNeon,
      },
      {
        x: b.x - shw - 0.07,
        y: stepTopY,
        z: b.z,
        sx: 0.14,
        sy: 0.18,
        sz: b.stepDepth + 0.2,
        ry: 0,
        hex: primaryNeon,
      }
    );

    // Crown rooftop cap neon border
    const crownTopY = stepTopY + b.crownHeight;
    stripTransforms.push({
      x: b.x,
      y: crownTopY,
      z: b.z,
      sx: b.crownWidth + 0.22,
      sy: 0.15,
      sz: b.crownDepth + 0.22,
      ry: b.rotationY,
      hex: primaryNeon,
    });
  });

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  disposables.push(boxGeo);

  const stripInst = new THREE.InstancedMesh(
    boxGeo,
    stripMat,
    stripTransforms.length
  );
  stripTransforms.forEach((st, i) => {
    _dummy.position.set(st.x, st.y, st.z);
    _dummy.rotation.set(0, st.ry, 0);
    _dummy.scale.set(st.sx, st.sy, st.sz);
    _dummy.updateMatrix();
    stripInst.setMatrixAt(i, _dummy.matrix);
    _color.set(st.hex);
    stripInst.setColorAt(i, _color);
  });
  stripInst.instanceMatrix.needsUpdate = true;
  if (stripInst.instanceColor) stripInst.instanceColor.needsUpdate = true;
  stripInst.computeBoundingSphere();
  group.add(stripInst);

  // ---------------------------------------------------------------------------
  // 2. Glowing Window Grids (Random On/Off) using InstancedMesh
  // ---------------------------------------------------------------------------
  const windowTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    hex: string;
  }> = [];

  const windowColors = [
    NEON_PINK,
    NEON_TEAL,
    NEON_AQUA,
    NEON_HOT_PINK,
    '#ffb86c', // Warm sunset amber window
  ];

  layout.buildings.forEach((b) => {
    const floorStep = 1.65;
    const numFloors = Math.max(2, Math.floor((b.baseHeight - 1.2) / floorStep));
    const cols = 3;
    const hw = b.baseWidth / 2;
    const hd = b.baseDepth / 2;

    for (let f = 0; f < numFloors; f++) {
      const wy = sidewalkTopY + 1.1 + f * floorStep;

      for (let c = 0; c < cols; c++) {
        const normOffset = (c - 1) * 0.3; // -0.3, 0, +0.3

        // East (+X, ocean-facing) & West (-X) facade window grid cells (random on/off)
        if (rand() > 0.56) {
          windowTransforms.push({
            x: b.x + hw + 0.04,
            y: wy,
            z: b.z + normOffset * b.baseDepth,
            sx: 0.06,
            sy: 0.72,
            sz: b.baseDepth * 0.19,
            hex: windowColors[Math.floor(rand() * windowColors.length)],
          });
        }
        if (rand() > 0.62) {
          windowTransforms.push({
            x: b.x - hw - 0.04,
            y: wy,
            z: b.z + normOffset * b.baseDepth,
            sx: 0.06,
            sy: 0.72,
            sz: b.baseDepth * 0.19,
            hex: windowColors[Math.floor(rand() * windowColors.length)],
          });
        }

        // North (+Z) & South (-Z) facade window grid cells (random on/off)
        if (rand() > 0.58) {
          windowTransforms.push({
            x: b.x + normOffset * b.baseWidth,
            y: wy,
            z: b.z + hd + 0.04,
            sx: b.baseWidth * 0.19,
            sy: 0.72,
            sz: 0.06,
            hex: windowColors[Math.floor(rand() * windowColors.length)],
          });
        }
        if (rand() > 0.62) {
          windowTransforms.push({
            x: b.x + normOffset * b.baseWidth,
            y: wy,
            z: b.z - hd - 0.04,
            sx: b.baseWidth * 0.19,
            sy: 0.72,
            sz: 0.06,
            hex: windowColors[Math.floor(rand() * windowColors.length)],
          });
        }
      }
    }
  });

  const windowInst = new THREE.InstancedMesh(
    boxGeo,
    windowGridMat,
    windowTransforms.length
  );
  windowTransforms.forEach((wt, i) => {
    _dummy.position.set(wt.x, wt.y, wt.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(wt.sx, wt.sy, wt.sz);
    _dummy.updateMatrix();
    windowInst.setMatrixAt(i, _dummy.matrix);
    _color.set(wt.hex);
    windowInst.setColorAt(i, _color);
  });
  windowInst.instanceMatrix.needsUpdate = true;
  if (windowInst.instanceColor) windowInst.instanceColor.needsUpdate = true;
  windowInst.computeBoundingSphere();
  group.add(windowInst);

  // ---------------------------------------------------------------------------
  // 3. Vertical Neon Signs with Abstract Shapes (No Readable Text)
  // ---------------------------------------------------------------------------
  // Select beachfront & avenue buildings for protruding vertical neon blade signs
  const signCandidates = layout.buildings.filter(
    (b, idx) => (b.blockCol <= 2 && idx % 3 === 0) || (b.tier === 'tower' && idx % 2 === 0)
  );

  const backingMat = new THREE.MeshStandardMaterial({
    color: 0x160d24,
    roughness: 0.3,
    metalness: 0.6,
  });
  const ringGeo = new THREE.TorusGeometry(0.45, 0.08, 8, 20);
  const diamondGeo = new THREE.OctahedronGeometry(0.42, 0);
  disposables.push(backingMat, ringGeo, diamondGeo);

  const backingInst = new THREE.InstancedMesh(
    boxGeo,
    backingMat,
    signCandidates.length
  );
  const ringInst = new THREE.InstancedMesh(
    ringGeo,
    signMat,
    signCandidates.length * 2
  );
  const diamondInst = new THREE.InstancedMesh(
    diamondGeo,
    signMat,
    signCandidates.length * 2
  );
  const barSignInst = new THREE.InstancedMesh(
    boxGeo,
    signMat,
    signCandidates.length * 3
  );

  signCandidates.forEach((b, idx) => {
    const signH = Math.min(b.baseHeight * 0.58, 7.5);
    const signY = sidewalkTopY + b.baseHeight * 0.52;
    const signX = b.x + b.baseWidth / 2 + 0.55;
    const signZ = b.z;

    const mainColor = idx % 2 === 0 ? NEON_PINK : NEON_TEAL;
    const accentColor = idx % 2 === 0 ? NEON_TEAL : NEON_HOT_PINK;

    // Dark vertical sign blade backing
    _dummy.position.set(signX, signY, signZ);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(0.85, signH, 0.14);
    _dummy.updateMatrix();
    backingInst.setMatrixAt(idx, _dummy.matrix);

    // Abstract Geometric Motif 1: Vertical glowing neon frame bars
    _dummy.position.set(signX + 0.42, signY, signZ);
    _dummy.scale.set(0.11, signH + 0.2, 0.2);
    _dummy.updateMatrix();
    barSignInst.setMatrixAt(idx * 3, _dummy.matrix);
    _color.set(mainColor);
    barSignInst.setColorAt(idx * 3, _color);

    // Horizontal top & bottom abstract chevron bars
    _dummy.position.set(signX + 0.05, signY + signH * 0.36, signZ);
    _dummy.rotation.set(0, 0, 0.35);
    _dummy.scale.set(0.75, 0.12, 0.22);
    _dummy.updateMatrix();
    barSignInst.setMatrixAt(idx * 3 + 1, _dummy.matrix);
    _color.set(accentColor);
    barSignInst.setColorAt(idx * 3 + 1, _color);

    _dummy.position.set(signX + 0.05, signY - signH * 0.36, signZ);
    _dummy.rotation.set(0, 0, -0.35);
    _dummy.scale.set(0.75, 0.12, 0.22);
    _dummy.updateMatrix();
    barSignInst.setMatrixAt(idx * 3 + 2, _dummy.matrix);
    _color.set(accentColor);
    barSignInst.setColorAt(idx * 3 + 2, _color);

    // Abstract Geometric Motif 2: Stacked Neon Rings
    _dummy.position.set(signX + 0.08, signY + signH * 0.12, signZ + 0.09);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(0.8, 0.8, 0.8);
    _dummy.updateMatrix();
    ringInst.setMatrixAt(idx * 2, _dummy.matrix);
    _color.set(mainColor);
    ringInst.setColorAt(idx * 2, _color);

    _dummy.position.set(signX + 0.08, signY - signH * 0.14, signZ - 0.09);
    _dummy.scale.set(0.65, 0.65, 0.65);
    _dummy.updateMatrix();
    ringInst.setMatrixAt(idx * 2 + 1, _dummy.matrix);
    _color.set(accentColor);
    ringInst.setColorAt(idx * 2 + 1, _color);

    // Abstract Geometric Motif 3: Glowing Diamonds
    _dummy.position.set(signX + 0.12, signY, signZ);
    _dummy.rotation.set(0, Math.PI / 4, Math.PI / 4);
    _dummy.scale.set(0.75, 0.75, 0.45);
    _dummy.updateMatrix();
    diamondInst.setMatrixAt(idx * 2, _dummy.matrix);
    _color.set(accentColor);
    diamondInst.setColorAt(idx * 2, _color);

    _dummy.position.set(signX + 0.12, signY + signH * 0.25, signZ);
    _dummy.scale.set(0.5, 0.5, 0.35);
    _dummy.updateMatrix();
    diamondInst.setMatrixAt(idx * 2 + 1, _dummy.matrix);
    _color.set(mainColor);
    diamondInst.setColorAt(idx * 2 + 1, _color);
  });

  [backingInst, ringInst, diamondInst, barSignInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });

  // Hide full-building corner neon strips so only small, believable neon signs
  // and subtle warm interior windows remain at ~25% intensity
  stripInst.visible = false;

  // ---------------------------------------------------------------------------
  // 4. Realistic Dark Asphalt Roads (reflecting the golden-hour sky & HDRI IBL)
  // ---------------------------------------------------------------------------
  const cityGroup = scene.getObjectByName('NeonCoastCity');
  if (cityGroup) {
    cityGroup.traverse((child) => {
      if (child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh)) {
        const mat = child.material as THREE.MeshStandardMaterial;
        if (mat && mat.map) {
          // Realistic dark charcoal asphalt (no purple-pink wash)
          mat.color.setHex(0x282c32);
          mat.roughness = 0.34;
          mat.metalness = 0.12;
          mat.envMapIntensity = 1.05;
          mat.needsUpdate = true;
        }
      }
    });
  }

  // Subtle road reflection pools (hidden in realistic golden-hour mode to avoid pink/teal wash)
  const sheenCount = 48;
  const sheenGeo = new THREE.PlaneGeometry(3.8, 12);
  sheenGeo.rotateX(-Math.PI / 2);
  const sheenMat = new THREE.MeshStandardMaterial({
    color: 0x20242a,
    emissive: 0xffffff,
    emissiveIntensity: 0.04,
    roughness: 0.22,
    metalness: 0.25,
    envMapIntensity: 0.8,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sheenInst = new THREE.InstancedMesh(sheenGeo, sheenMat, sheenCount);
  sheenInst.visible = false;
  group.add(sheenInst);
  disposables.push(sheenGeo, sheenMat);

  backingInst.castShadow = true;
  backingInst.receiveShadow = true;

  scene.add(group);

  let currentBaseIntensity = 0.32; // ~25% of previous 1.25 stylized neon intensity
  let currentTimeOfDay = 0.18;

  const applyIntensity = (shimmer = 1.0) => {
    const nightBoost = 1.0 + currentTimeOfDay * 0.45;
    const effective = currentBaseIntensity * nightBoost * shimmer;
    // Scaled to ~25% of previous stylized multipliers so only small believable neon signs glow softly
    stripMat.userData.uNeonIntensity.value = effective * 0.32;
    windowGridMat.userData.uNeonIntensity.value = effective * 0.38;
    signMat.userData.uNeonIntensity.value = effective * 0.55;
    sheenMat.emissiveIntensity = 0;
  };

  const setNeonIntensity = (intensity: number, timeOfDay: number) => {
    currentBaseIntensity = intensity;
    currentTimeOfDay = timeOfDay;
    applyIntensity(1.0);
  };

  const update = (elapsedTime: number) => {
    // Subtle neon hum without per-frame allocation
    const shimmer = 0.98 + Math.sin(elapsedTime * 2.0) * 0.02;
    applyIntensity(shimmer);
  };

  setNeonIntensity(currentBaseIntensity, currentTimeOfDay);

  return {
    group,
    setNeonIntensity,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
