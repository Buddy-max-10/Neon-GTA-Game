import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';

export interface BoatsBundle {
  group: THREE.Group;
  setVisible: (visible: boolean) => void;
  setTimeOfDay: (timeOfDay: number) => void;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

interface BoatSpec {
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
  scale: number;
  trimHex: string;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Adds 7 stylized 1980s Miami luxury yachts and speedboats (`createBoats`)
 * cruising slowly on the ocean with V-shaped soft wake trails and
 * glowing navigation/cabin lights that brighten at night.
 */
export function createBoats(
  scene: THREE.Scene,
  layout: CityLayoutData
): BoatsBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastBoatsLayer';

  const disposables: Array<{ dispose: () => void }> = [];

  const shoreEdgeX = layout.beachCenterX + layout.beachWidth / 2 + 8;

  const boats: BoatSpec[] = [
    {
      centerX: shoreEdgeX + 8,
      centerZ: 18,
      radiusX: 4,
      radiusZ: 28,
      speed: 0.14,
      phase: 0.1,
      scale: 1.2,
      trimHex: '#ff2a85',
    },
    {
      centerX: shoreEdgeX + 16,
      centerZ: -15,
      radiusX: 5,
      radiusZ: 34,
      speed: -0.12,
      phase: 0.5,
      scale: 1.38,
      trimHex: '#00f5d4',
    },
    {
      centerX: shoreEdgeX + 11,
      centerZ: 45,
      radiusX: 4,
      radiusZ: 26,
      speed: 0.16,
      phase: 1.1,
      scale: 1.05,
      trimHex: '#ff5eae',
    },
    {
      centerX: shoreEdgeX + 24,
      centerZ: -42,
      radiusX: 6,
      radiusZ: 38,
      speed: 0.11,
      phase: 1.9,
      scale: 1.48,
      trimHex: '#00e5ff',
    },
    {
      centerX: shoreEdgeX + 20,
      centerZ: 5,
      radiusX: 5,
      radiusZ: 32,
      speed: -0.15,
      phase: 2.8,
      scale: 1.15,
      trimHex: '#ff2a85',
    },
    {
      centerX: shoreEdgeX + 32,
      centerZ: -22,
      radiusX: 7,
      radiusZ: 42,
      speed: 0.1,
      phase: 0.3,
      scale: 1.52,
      trimHex: '#00f5d4',
    },
    {
      centerX: shoreEdgeX + 13,
      centerZ: -32,
      radiusX: 4,
      radiusZ: 24,
      speed: -0.17,
      phase: 3.9,
      scale: 1.0,
      trimHex: '#ffd166',
    },
  ];

  const boatCount = boats.length;

  // 1. Sleek Tapered Yacht Hull
  const hullGeo = new THREE.BoxGeometry(2.1, 0.85, 6.4);
  hullGeo.translate(0, 0.35, 0);
  // Taper the bow (+Z) into a sharp yacht prow
  const hPos = hullGeo.attributes.position;
  for (let i = 0; i < hPos.count; i++) {
    const hz = hPos.getZ(i);
    if (hz > 1.5) {
      const factor = 1 - ((hz - 1.5) / 1.7) * 0.82;
      hPos.setX(i, hPos.getX(i) * factor);
      hPos.setY(i, hPos.getY(i) + (hz - 1.5) * 0.12);
    }
  }
  hullGeo.computeVertexNormals();

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xfffdf9,
    roughness: 0.22,
    metalness: 0.3,
  });

  // 2. Upper Bridge Cabin Deck
  const cabinGeo = new THREE.BoxGeometry(1.55, 0.72, 2.8);
  cabinGeo.translate(0, 0.98, -0.4);
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.3,
    metalness: 0.25,
  });

  // 3. Glowing Night Cabin & Navigation Lights Strip
  const lightGeo = new THREE.BoxGeometry(1.64, 0.24, 2.95);
  lightGeo.translate(0, 1.02, -0.4);
  const lightMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  });
  const uBoatLightIntensity = { value: 1.25 };
  lightMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBoatLightIntensity = uBoatLightIntensity;
    shader.fragmentShader =
      'uniform float uBoatLightIntensity;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb *= uBoatLightIntensity;'
      );
  };

  // 4. Soft V-Wake Foam Chevron Arms trailing behind each yacht (2 wake ribbons per boat)
  const wakeGeo = new THREE.BoxGeometry(0.45, 0.05, 6.8);
  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xffeef8,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });

  const hullInst = new THREE.InstancedMesh(hullGeo, hullMat, boatCount);
  const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, boatCount);
  const lightInst = new THREE.InstancedMesh(lightGeo, lightMat, boatCount);
  const wakeInst = new THREE.InstancedMesh(wakeGeo, wakeMat, boatCount * 2);

  [hullInst, cabinInst, lightInst, wakeInst].forEach((inst) => {
    inst.frustumCulled = false;
    group.add(inst);
  });

  boats.forEach((b, idx) => {
    _color.set(b.trimHex);
    lightInst.setColorAt(idx, _color);
  });
  if (lightInst.instanceColor) lightInst.instanceColor.needsUpdate = true;

  disposables.push(
    hullGeo,
    hullMat,
    cabinGeo,
    cabinMat,
    lightGeo,
    lightMat,
    wakeGeo,
    wakeMat
  );

  const setVisible = (visible: boolean) => {
    group.visible = visible;
  };

  const setTimeOfDay = (timeOfDay: number) => {
    const t = Math.max(0, Math.min(1, timeOfDay));
    // Boat cabin & navigation lights brighten significantly at night
    uBoatLightIntensity.value = 0.85 + t * 1.15;
  };

  const update = (elapsedTime: number) => {
    if (!group.visible) return;

    for (let i = 0; i < boatCount; i++) {
      const b = boats[i];
      const angle = b.phase + elapsedTime * b.speed;

      const x = b.centerX + Math.cos(angle) * b.radiusX;
      const z = b.centerZ + Math.sin(angle) * b.radiusZ;

      // Tangent velocity vector for heading
      const vx = -Math.sin(angle) * b.radiusX * b.speed;
      const vz = Math.cos(angle) * b.radiusZ * b.speed;
      const yaw = Math.atan2(vx, vz);

      // Gentle ocean swell pitch and roll
      const bobY = -0.18 + Math.sin(elapsedTime * 1.8 + i) * 0.11;
      const pitch = Math.sin(elapsedTime * 1.6 + i) * 0.04;
      const roll = Math.cos(elapsedTime * 1.3 + i) * 0.05;

      _dummy.position.set(x, bobY, z);
      _dummy.rotation.set(pitch, yaw, roll);
      _dummy.scale.setScalar(b.scale);
      _dummy.updateMatrix();

      hullInst.setMatrixAt(i, _dummy.matrix);
      cabinInst.setMatrixAt(i, _dummy.matrix);
      lightInst.setMatrixAt(i, _dummy.matrix);

      // Left and right V-shaped wake ribbons trailing behind the stern (-Z in local space)
      const pulse = 0.9 + Math.sin(elapsedTime * 3.2 + i) * 0.12;
      const sternDist = 4.6 * b.scale;
      const backX = x - Math.sin(yaw) * sternDist;
      const backZ = z - Math.cos(yaw) * sternDist;

      // Port wake ribbon
      _dummy.position.set(
        backX + Math.cos(yaw) * 1.3 * b.scale,
        -0.14,
        backZ - Math.sin(yaw) * 1.3 * b.scale
      );
      _dummy.rotation.set(0, yaw + 0.24, 0);
      _dummy.scale.set(b.scale * pulse, 1, b.scale);
      _dummy.updateMatrix();
      wakeInst.setMatrixAt(i * 2, _dummy.matrix);

      // Starboard wake ribbon
      _dummy.position.set(
        backX - Math.cos(yaw) * 1.3 * b.scale,
        -0.14,
        backZ + Math.sin(yaw) * 1.3 * b.scale
      );
      _dummy.rotation.set(0, yaw - 0.24, 0);
      _dummy.scale.set(b.scale * pulse, 1, b.scale);
      _dummy.updateMatrix();
      wakeInst.setMatrixAt(i * 2 + 1, _dummy.matrix);
    }

    hullInst.instanceMatrix.needsUpdate = true;
    cabinInst.instanceMatrix.needsUpdate = true;
    lightInst.instanceMatrix.needsUpdate = true;
    wakeInst.instanceMatrix.needsUpdate = true;
  };

  update(0);
  scene.add(group);

  return {
    group,
    setVisible,
    setTimeOfDay,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
