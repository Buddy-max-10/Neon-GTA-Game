import * as THREE from 'three';
import { createSeededRandom } from './cityGenerator';

export type WeatherMode = 'clear' | 'rain';

export interface WeatherBundle {
  group: THREE.Group;
  readonly mode: WeatherMode;
  readonly wetNeonBoost: number;
  setWeatherMode: (mode: WeatherMode) => void;
  toggleWeather: () => WeatherMode;
  getEffectiveFogDensity: (baseFogDensity: number, elapsedTime: number) => number;
  update: (elapsedTime: number, cameraPos: THREE.Vector3) => void;
  dispose: () => void;
}

interface RainDropSeed {
  offsetX: number; // -38 to +38 around camera
  offsetY: number; // 0 to 32 above camera
  offsetZ: number; // -38 to +38 around camera
  speed: number;
  lengthScale: number;
}

const _dummy = new THREE.Object3D();

/**
 * Creates the procedural Weather subsystem (`createWeather`):
 * - Calm / Clear ('clear') vs Tropical Noir Rain ('rain') toggle
 * - 1,100 instanced falling rain streaks around the active camera (zero per-frame allocations)
 * - Extra wet-road reflections (lowers road roughness & boosts metalness in rain)
 * - Wet-atmosphere neon glow boost (+18% during rain)
 * - Light atmospheric fog variation for mood
 */
export function createWeather(scene: THREE.Scene): WeatherBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastWeatherLayer';

  const RAIN_COUNT = 1100;
  const rand = createSeededRandom(1994);

  // Slender elongated rain streak geometry
  const rainGeo = new THREE.BoxGeometry(0.022, 0.95, 0.022);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xb8f2ff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainInst.frustumCulled = false;
  group.add(rainInst);

  const drops: RainDropSeed[] = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    drops.push({
      offsetX: (rand() - 0.5) * 76,
      offsetY: rand() * 34,
      offsetZ: (rand() - 0.5) * 76,
      speed: 32 + rand() * 14,
      lengthScale: 0.75 + rand() * 0.65,
    });
  }

  let mode: WeatherMode = 'clear';
  let wetNeonBoost = 1.0;
  group.visible = false;
  scene.add(group);

  // Locate road materials in NeonCoastCity to boost wet reflections during rain
  const applyRoadWetness = (isRain: boolean) => {
    const cityGroup = scene.getObjectByName('NeonCoastCity');
    if (!cityGroup) return;

    let meshIdx = 0;
    cityGroup.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        !(child instanceof THREE.InstancedMesh) &&
        child.material instanceof THREE.MeshStandardMaterial &&
        child.material.map
      ) {
        if (meshIdx === 0) {
          // Base road grid
          child.material.roughness = isRain ? 0.15 : 0.48;
          child.material.metalness = isRain ? 0.54 : 0.18;
        } else if (meshIdx === 1) {
          // Ocean Drive coastal road
          child.material.roughness = isRain ? 0.09 : 0.32;
          child.material.metalness = isRain ? 0.64 : 0.28;
        }
        meshIdx++;
      }
    });
  };

  const setWeatherMode = (newMode: WeatherMode) => {
    mode = newMode;
    const isRain = mode === 'rain';
    group.visible = isRain;
    wetNeonBoost = isRain ? 1.18 : 1.0;
    applyRoadWetness(isRain);
  };

  const toggleWeather = (): WeatherMode => {
    const next: WeatherMode = mode === 'clear' ? 'rain' : 'clear';
    setWeatherMode(next);
    return next;
  };

  const getEffectiveFogDensity = (
    baseFogDensity: number,
    elapsedTime: number
  ): number => {
    // Subtle mood fog breathing + slightly mistier horizon during rain
    const rainMultiplier = mode === 'rain' ? 1.14 : 1.0;
    const variation =
      1.0 +
      Math.sin(elapsedTime * 0.35) * (mode === 'rain' ? 0.065 : 0.025);
    return baseFogDensity * rainMultiplier * variation;
  };

  const update = (elapsedTime: number, cameraPos: THREE.Vector3) => {
    if (mode !== 'rain' || !group.visible) return;

    const boxSpanXZ = 76;
    const halfSpanXZ = 38;
    const boxHeight = 32;

    for (let i = 0; i < RAIN_COUNT; i++) {
      const d = drops[i];

      // Wrap raindrops in a moving 3D volume centered on the camera
      const fallDist = elapsedTime * d.speed;
      const windDriftX = elapsedTime * 2.8;

      let localX = ((d.offsetX + windDriftX - cameraPos.x) % boxSpanXZ);
      if (localX < -halfSpanXZ) localX += boxSpanXZ;
      if (localX > halfSpanXZ) localX -= boxSpanXZ;

      let localZ = ((d.offsetZ - cameraPos.z) % boxSpanXZ);
      if (localZ < -halfSpanXZ) localZ += boxSpanXZ;
      if (localZ > halfSpanXZ) localZ -= boxSpanXZ;

      let localY = (d.offsetY - (fallDist % boxHeight));
      if (localY < 0) localY += boxHeight;

      const worldX = cameraPos.x + localX;
      const worldY = Math.max(0.2, cameraPos.y - 6.0 + localY);
      const worldZ = cameraPos.z + localZ;

      _dummy.position.set(worldX, worldY, worldZ);
      // Slight coastal breeze slant
      _dummy.rotation.set(0.03, 0, -0.07);
      _dummy.scale.set(1, d.lengthScale, 1);
      _dummy.updateMatrix();
      rainInst.setMatrixAt(i, _dummy.matrix);
    }

    rainInst.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    get mode() {
      return mode;
    },
    get wetNeonBoost() {
      return wetNeonBoost;
    },
    setWeatherMode,
    toggleWeather,
    getEffectiveFogDensity,
    update,
    dispose: () => {
      rainGeo.dispose();
      rainMat.dispose();
    },
  };
}
