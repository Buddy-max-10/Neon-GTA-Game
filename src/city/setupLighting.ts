import * as THREE from 'three';
import { computeTimeOfDayState } from './moodConfig';

export interface LightingBundle {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  ambientLight: THREE.AmbientLight;
  rimLight: THREE.DirectionalLight;
  sunGroup: THREE.Group;
  sunDirection: THREE.Vector3;
  updateShadowCamera: (focusPosition: THREE.Vector3) => void;
  setShadowMapSize: (size: number) => void;
  setTimeOfDay: (timeOfDay: number, neonIntensity?: number) => void;
  setFogDensity: (density: number) => void;
  dispose: () => void;
}

const _sunOffset = new THREE.Vector3(62, 36, -54);
const _snappedFocus = new THREE.Vector3();

/**
 * Sets up realistic golden-hour sun and cool-blue shadow lighting (`setupLighting`):
 * - One primary DirectionalLight with soft PCF shadow maps (2048-4096)
 * - Shadow camera fitted tightly around the player (frustum d = 46 units) and snapped
 *   to shadow texel increments so shadows stay razor-sharp without swimming
 * - Warm low-angle golden-hour sunlight (#ffd296) paired with cool slate-blue shadows
 *   (#324766) and soft ambient bounce
 */
export function setupLighting(
  scene: THREE.Scene,
  initialShadowMapSize = 2048
): LightingBundle {
  // 1. Realistic atmospheric distance haze (warm golden-grey haze at golden hour -> cool slate-blue at night)
  const fog = new THREE.FogExp2(0xc8ced8, 0.0018);
  scene.fog = fog;

  // 2. Hemisphere Light: Warm golden-sky upper bounce + Cool slate-blue ground/shadow fill
  const hemiLight = new THREE.HemisphereLight(0xffe6c8, 0x2c4260, 0.72);
  hemiLight.position.set(0, 120, 0);
  scene.add(hemiLight);

  // 3. Soft Ambient Bounce Fill so shadowed crevices have realistic cool-blue indirect light
  const ambientLight = new THREE.AmbientLight(0x425872, 0.28);
  scene.add(ambientLight);

  // 4. Primary Golden-Hour Sun DirectionalLight with tight player-fitted PCF shadow map
  const sunLight = new THREE.DirectionalLight(0xffcf92, 3.4);
  sunLight.position.copy(_sunOffset);
  sunLight.castShadow = true;

  const frustumHalfSize = 46; // Tightly fitted around player so 2048-4096 map yields crisp shadows
  sunLight.shadow.mapSize.set(initialShadowMapSize, initialShadowMapSize);
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 210;
  sunLight.shadow.camera.left = -frustumHalfSize;
  sunLight.shadow.camera.right = frustumHalfSize;
  sunLight.shadow.camera.top = frustumHalfSize;
  sunLight.shadow.camera.bottom = -frustumHalfSize;
  sunLight.shadow.bias = -0.0003;
  sunLight.shadow.normalBias = 0.014;
  sunLight.shadow.radius = 1.25;

  scene.add(sunLight);
  scene.add(sunLight.target);

  // 5. Subtle Cool Sky Back-Rim Fill Light (replaces the old aqua neon rim light)
  const rimLight = new THREE.DirectionalLight(0x6e94bc, 0.35);
  rimLight.position.set(-85, 42, 65);
  scene.add(rimLight);

  // Empty group retained for backwards compatibility with any code referencing sunGroup
  const sunGroup = new THREE.Group();
  sunGroup.visible = false;
  scene.add(sunGroup);

  const sunDirection = _sunOffset.clone().normalize();
  let currentShadowSize = initialShadowMapSize;

  /**
   * Keeps the directional light's shadow camera tightly fitted around the player or active camera,
   * snapping to world-space texel increments to prevent sub-texel shadow shimmering.
   */
  const updateShadowCamera = (focusPosition: THREE.Vector3) => {
    const texelWorldSize = (frustumHalfSize * 2) / currentShadowSize;
    _snappedFocus.set(
      Math.round(focusPosition.x / texelWorldSize) * texelWorldSize,
      0,
      Math.round(focusPosition.z / texelWorldSize) * texelWorldSize
    );

    sunLight.target.position.copy(_snappedFocus);
    sunLight.target.updateMatrixWorld();

    sunLight.position.set(
      _snappedFocus.x + _sunOffset.x,
      _sunOffset.y,
      _snappedFocus.z + _sunOffset.z
    );
  };

  /**
   * Dynamically resizes the PCF shadow map when switching Quality Presets (Low/Medium/High/Ultra).
   */
  const setShadowMapSize = (size: number) => {
    if (currentShadowSize === size) return;
    currentShadowSize = size;
    sunLight.shadow.mapSize.set(size, size);
    if (sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
      sunLight.shadow.map = null;
    }
    sunLight.shadow.needsUpdate = true;
  };

  /**
   * Smoothly transitions sun elevation, golden-hour warmth, cool blue shadow fill,
   * and atmospheric haze from Golden Hour (t = 0) to Twilight/Night (t = 1).
   */
  const setTimeOfDay = (timeOfDay: number, neonIntensity = 0.32) => {
    const state = computeTimeOfDayState(timeOfDay, neonIntensity);

    // Update sun elevation and golden-hour direction
    const sunY = Math.max(8, 36 + state.sunElevationOffset);
    _sunOffset.set(62, sunY, -54);
    sunDirection.copy(_sunOffset).normalize();

    sunLight.color.setRGB(state.sunColor.r, state.sunColor.g, state.sunColor.b);
    sunLight.intensity = state.sunIntensity * 1.18;

    hemiLight.color.setRGB(
      state.hemiSkyColor.r,
      state.hemiSkyColor.g,
      state.hemiSkyColor.b
    );
    hemiLight.groundColor.setRGB(
      state.hemiGroundColor.r,
      state.hemiGroundColor.g,
      state.hemiGroundColor.b
    );
    hemiLight.intensity = state.hemiIntensity * 0.82;

    rimLight.intensity = state.rimIntensity;

    fog.color.setRGB(state.fogColor.r, state.fogColor.g, state.fogColor.b);
  };

  const setFogDensity = (density: number) => {
    fog.density = density;
  };

  return {
    sunLight,
    hemiLight,
    ambientLight,
    rimLight,
    sunGroup,
    sunDirection,
    updateShadowCamera,
    setShadowMapSize,
    setTimeOfDay,
    setFogDensity,
    dispose: () => {
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
      }
      scene.remove(sunLight, sunLight.target, hemiLight, ambientLight, rimLight, sunGroup);
    },
  };
}
