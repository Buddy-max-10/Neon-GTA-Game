import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { LightingBundle } from './setupLighting';

export interface EnvironmentBundle {
  sky: Sky;
  updateSunPosition: (sunDirection: THREE.Vector3, timeOfDay: number) => void;
  setEnvMapIntensity: (intensity: number) => void;
  isHdriLoaded: () => boolean;
  dispose: () => void;
}

// Free CC0 Golden-Hour Pure Sky HDRI from Poly Haven (clean coastal horizon without tree silhouettes)
const POLYHAVEN_GOLDEN_HOUR_HDRI_URL =
  'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloppenheim_06_puresky_1k.hdr';

/**
 * Sets up realistic Image-Based Lighting (IBL) and Sky (`setupEnvironment`):
 * 1. Immediately initializes a physical Rayleigh/Mie procedural `Sky` with the
 *    golden-hour sun position and generates a PMREM environment map from it so the
 *    scene has realistic reflections and ambient skylight from frame 0 (and as a
 *    seamless fallback if offline).
 * 2. Asynchronously loads a free CC0 golden-hour sunset HDRI from Poly Haven using
 *    `RGBELoader` and `PMREMGenerator`, applying it to `scene.environment` and
 *    `scene.background` for authentic image-based reflections and skylight.
 */
export function setupEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  lighting: LightingBundle
): EnvironmentBundle {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  // 1. Procedural physical Sky (active immediately and kept as fallback if HDRI fetch fails)
  const sky = new Sky();
  sky.scale.setScalar(1600);
  sky.name = 'NeonCoastPhysicalSky';
  scene.add(sky);

  const skyUniforms = sky.material.uniforms;
  skyUniforms['turbidity'].value = 4.8;
  skyUniforms['rayleigh'].value = 1.65;
  skyUniforms['mieCoefficient'].value = 0.0045;
  skyUniforms['mieDirectionalG'].value = 0.82;
  skyUniforms['sunPosition'].value.copy(lighting.sunDirection);

  // Bake initial procedural sky into a PMREM environment texture for instant IBL
  const fallbackSkyScene = new THREE.Scene();
  const fallbackSkyClone = new Sky();
  fallbackSkyClone.scale.setScalar(100);
  fallbackSkyClone.material.uniforms['turbidity'].value = 4.8;
  fallbackSkyClone.material.uniforms['rayleigh'].value = 1.65;
  fallbackSkyClone.material.uniforms['mieCoefficient'].value = 0.0045;
  fallbackSkyClone.material.uniforms['mieDirectionalG'].value = 0.82;
  fallbackSkyClone.material.uniforms['sunPosition'].value.copy(
    lighting.sunDirection
  );
  fallbackSkyScene.add(fallbackSkyClone);

  let currentEnvRT: THREE.WebGLRenderTarget | null =
    pmremGenerator.fromScene(fallbackSkyScene, 0.04);
  fallbackSkyClone.geometry.dispose();
  fallbackSkyClone.material.dispose();

  scene.environment = currentEnvRT.texture;
  scene.environmentIntensity = 1.05;
  scene.backgroundIntensity = 0.95;

  let hdriLoaded = false;
  let disposed = false;
  let baseEnvIntensity = 1.05;

  // 2. Load CC0 Poly Haven Golden-Hour Sunset HDRI via RGBELoader + PMREMGenerator
  const rgbeLoader = new RGBELoader();
  rgbeLoader.setCrossOrigin('anonymous');
  rgbeLoader.load(
    POLYHAVEN_GOLDEN_HOUR_HDRI_URL,
    (hdrTexture) => {
      if (disposed) {
        hdrTexture.dispose();
        return;
      }
      hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
      const hdriRT = pmremGenerator.fromEquirectangular(hdrTexture);
      hdrTexture.dispose();

      if (currentEnvRT) {
        currentEnvRT.dispose();
      }
      currentEnvRT = hdriRT;
      hdriLoaded = true;

      scene.environment = hdriRT.texture;
      scene.background = hdriRT.texture;
      // Hide procedural sky mesh once real HDRI background is active
      sky.visible = false;
      document.body.setAttribute('data-ibl-source', 'polyhaven-hdri');
    },
    undefined,
    () => {
      // Fallback: keep procedural physical Sky + generated PMREM environment map
      if (!disposed) {
        sky.visible = true;
        document.body.setAttribute('data-ibl-source', 'procedural-sky-fallback');
      }
    }
  );

  const updateSunPosition = (
    sunDirection: THREE.Vector3,
    timeOfDay: number
  ) => {
    const t = Math.max(0, Math.min(1, timeOfDay));
    skyUniforms['sunPosition'].value.copy(sunDirection);
    skyUniforms['turbidity'].value = 4.8 + t * 2.5;
    skyUniforms['rayleigh'].value = 1.65 - t * 0.75;

    // Dim IBL reflections and background smoothly as golden hour transitions to twilight/night
    const timeDim = 1.0 - t * 0.62;
    scene.environmentIntensity = baseEnvIntensity * timeDim;
    scene.backgroundIntensity = 0.95 * timeDim;
  };

  const setEnvMapIntensity = (intensity: number) => {
    baseEnvIntensity = intensity;
    scene.environmentIntensity = intensity;
  };

  return {
    sky,
    updateSunPosition,
    setEnvMapIntensity,
    isHdriLoaded: () => hdriLoaded,
    dispose: () => {
      disposed = true;
      pmremGenerator.dispose();
      if (currentEnvRT) {
        currentEnvRT.dispose();
        currentEnvRT = null;
      }
      scene.remove(sky);
      sky.geometry.dispose();
      sky.material.dispose();
    },
  };
}
