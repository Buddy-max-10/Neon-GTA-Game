import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';

export interface StreetLightsBundle {
  group: THREE.Group;
  setTimeOfDay: (timeOfDay: number, neonIntensity: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Adds instanced Art Deco street lamp posts (`createStreetLights`) along the roads
 * with warm pink and teal luminaire bulbs and soft ground light pools that
 * respond dynamically to the Time of Day slider (brighter at night).
 */
export function createStreetLights(
  scene: THREE.Scene,
  layout: CityLayoutData
): StreetLightsBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastStreetLightsLayer';

  const disposables: Array<{ dispose: () => void }> = [];

  const lampCount = layout.lamps.length;

  // 1. Arching Art Deco Cantilever Arm & Lantern Head
  const armGeo = new THREE.BoxGeometry(0.85, 0.08, 0.12);
  armGeo.translate(0.38, 3.42, 0);
  const armMat = new THREE.MeshStandardMaterial({
    color: 0x281e38,
    roughness: 0.35,
    metalness: 0.75,
  });

  // 2. Glowing Warm Pink/Teal Lantern Fixture (HDR emissive controlled by uniform)
  const fixtureGeo = new THREE.BoxGeometry(0.82, 0.16, 0.26);
  fixtureGeo.translate(0.38, 3.36, 0);
  const fixtureMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  });
  const uLampBrightness = { value: 1.15 };
  fixtureMat.onBeforeCompile = (shader) => {
    shader.uniforms.uLampBrightness = uLampBrightness;
    shader.fragmentShader =
      'uniform float uLampBrightness;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb *= uLampBrightness;'
      );
  };

  // 3. Soft Ground Halo Pool beneath each street light (brightens at night)
  const haloGeo = new THREE.CircleGeometry(2.35, 16);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const armInst = new THREE.InstancedMesh(armGeo, armMat, lampCount);
  const fixtureInst = new THREE.InstancedMesh(
    fixtureGeo,
    fixtureMat,
    lampCount
  );
  const haloInst = new THREE.InstancedMesh(haloGeo, haloMat, lampCount);

  armInst.castShadow = true;
  armInst.receiveShadow = true;
  haloInst.visible = false; // Hide artificial pink/teal floor discs in realistic lighting mode

  const warmAmber = '#ffdca8';
  const warmCream = '#ffe8c4';

  layout.lamps.forEach((l, idx) => {
    _dummy.position.set(l.x, 0.3, l.z);
    _dummy.rotation.set(0, l.rotationY, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    armInst.setMatrixAt(idx, _dummy.matrix);
    fixtureInst.setMatrixAt(idx, _dummy.matrix);

    const glowHex = idx % 2 === 0 ? warmAmber : warmCream;
    _color.set(glowHex);
    fixtureInst.setColorAt(idx, _color);

    // Position the warm light pool directly under the cantilevered lamp head
    const poolX = l.x + Math.cos(l.rotationY) * 0.45;
    const poolZ = l.z - Math.sin(l.rotationY) * 0.45;
    const poolY = l.x > layout.coastalRoadX + 1 ? 0.26 : 0.36;
    _dummy.position.set(poolX, poolY, poolZ);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    haloInst.setMatrixAt(idx, _dummy.matrix);
    haloInst.setColorAt(idx, _color);
  });

  [armInst, fixtureInst, haloInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });

  disposables.push(armGeo, armMat, fixtureGeo, fixtureMat, haloGeo, haloMat);
  scene.add(group);

  const setTimeOfDay = (timeOfDay: number, neonIntensity = 0.32) => {
    const t = Math.max(0, Math.min(1, timeOfDay));
    // Street lights stay subtle at golden hour and brighten gently at night (~25% scale)
    const nightMultiplier = 0.35 + t * 0.85;
    uLampBrightness.value = nightMultiplier * neonIntensity;
    haloMat.opacity = 0;
  };

  setTimeOfDay(0.18, 0.32);

  return {
    group,
    setTimeOfDay,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
