import * as THREE from 'three';
import { LightsBundle } from './createLights';
import { computeTimeOfDayState } from './moodConfig';

export interface SkyBundle {
  skyDome: THREE.Mesh;
  setTimeOfDay: (timeOfDay: number, neonIntensity: number) => void;
  setFogDensity: (density: number) => void;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

/**
 * Replaces the static background with an animated gradient sky dome (`createSky`)
 * featuring an orange horizon, pink middle, and deep purple top, a large low sun
 * with a slow subtle color shift, and exponential purple-pink fog (`THREE.FogExp2`).
 * Coordinates sky, light colors, and ocean sunset reflections as Time of Day shifts.
 */
export function createSky(
  scene: THREE.Scene,
  lightsBundle: LightsBundle
): SkyBundle {
  // 1. Animated Gradient Sky Dome (Orange horizon, Pink middle, Deep Purple top)
  const domeGeo = new THREE.SphereGeometry(520, 48, 32);

  const domeUniforms = {
    uTopColor: { value: new THREE.Color(0x240d42) }, // Deep purple top
    uMidColor: { value: new THREE.Color(0xe0477a) }, // Pink middle
    uHorizonColor: { value: new THREE.Color(0xff8c3d) }, // Orange horizon
    uSunDir: {
      value: new THREE.Vector3(-230, 42, -155).normalize(),
    },
    uTime: { value: 0 },
  };

  const domeMat = new THREE.ShaderMaterial({
    uniforms: domeUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldPos;

      void main() {
        vec3 dir = normalize(vWorldPos);
        // Elevation from horizon (0.0) to camera upper view
        float h = clamp(dir.y, 0.0, 1.0);

        // Slow subtle color shift breath
        float shift = sin(uTime * 0.4 + dir.z * 2.5) * 0.022;
        float hShifted = clamp(h + shift, 0.0, 1.0);

        // 3-stop smooth gradient scaled for horizon camera angles:
        // Orange Horizon (0.0 - 0.11) -> Pink Middle (0.11 - 0.25) -> Deep Purple Top (0.25+)
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.12, hShifted));
        col = mix(col, uTopColor, smoothstep(0.11, 0.34, hShifted));

        // Large warm solar glow around the low sun direction
        float sunDot = max(dot(dir, uSunDir), 0.0);
        vec3 sunGlow = mix(uMidColor, uHorizonColor, 0.75) * pow(sunDot, 10.0) * 0.35;
        col += sunGlow;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(domeGeo, domeMat);
  skyDome.name = 'NeonCoastSkyDome';
  scene.add(skyDome);

  // Clear flat texture background so the 3D animated sky dome is the background
  scene.background = new THREE.Color(0x240d42);

  // 2. Make the low horizon sun larger and lower on the horizon
  lightsBundle.sunGroup.position.set(-230, 44, -155);
  lightsBundle.sunGroup.scale.setScalar(1.38);
  lightsBundle.sunGroup.lookAt(0, 12, 0);

  // 3. Exponential fog tinted purple-pink so distant buildings fade softly
  let fogDensity = 0.0042;
  const fogColor = new THREE.Color(0xb8427a);
  scene.fog = new THREE.FogExp2(fogColor, fogDensity);

  // 4. Enhance Ocean with soft reflection of the sunset colors
  const oceanGroup = scene.getObjectByName('NeonCoastOcean');
  let oceanMat: THREE.MeshPhysicalMaterial | null = null;
  if (oceanGroup) {
    oceanGroup.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        child.material instanceof THREE.MeshPhysicalMaterial
      ) {
        oceanMat = child.material;
        oceanMat.color.setHex(0x1f5f78);
        oceanMat.emissive.setHex(0x6b244e); // Soft sunset pink-orange-violet sheen on water
        oceanMat.emissiveIntensity = 0.45;
        oceanMat.roughness = 0.12;
        oceanMat.metalness = 0.75;
        oceanMat.clearcoat = 1.0;
        oceanMat.clearcoatRoughness = 0.1;
      }
    });
  }

  let currentTimeOfDay = 0.25;
  let currentNeonIntensity = 1.25;

  const setTimeOfDay = (timeOfDay: number, neonIntensity: number) => {
    currentTimeOfDay = timeOfDay;
    currentNeonIntensity = neonIntensity;

    const state = computeTimeOfDayState(currentTimeOfDay, currentNeonIntensity);

    domeUniforms.uTopColor.value.setRGB(
      state.skyTop.r,
      state.skyTop.g,
      state.skyTop.b
    );
    domeUniforms.uMidColor.value.setRGB(
      state.skyMid.r,
      state.skyMid.g,
      state.skyMid.b
    );
    domeUniforms.uHorizonColor.value.setRGB(
      state.skyHorizon.r,
      state.skyHorizon.g,
      state.skyHorizon.b
    );

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.setRGB(
        state.fogColor.r,
        state.fogColor.g,
        state.fogColor.b
      );
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.setRGB(
        state.fogColor.r,
        state.fogColor.g,
        state.fogColor.b
      );
    }

    // Shift directional sun light and hemisphere light together
    lightsBundle.sunLight.color.setRGB(
      state.sunColor.r,
      state.sunColor.g,
      state.sunColor.b
    );
    lightsBundle.sunLight.intensity = state.sunIntensity;

    lightsBundle.hemiLight.color.setRGB(
      state.hemiSkyColor.r,
      state.hemiSkyColor.g,
      state.hemiSkyColor.b
    );
    lightsBundle.hemiLight.groundColor.setRGB(
      state.hemiGroundColor.r,
      state.hemiGroundColor.g,
      state.hemiGroundColor.b
    );
    lightsBundle.hemiLight.intensity = state.hemiIntensity;
    lightsBundle.rimLight.intensity = state.rimIntensity;

    // Sink the large low sun smoothly toward the horizon as night approaches
    lightsBundle.sunGroup.position.y = 44 + state.sunElevationOffset;
    lightsBundle.sunGroup.lookAt(0, 12, 0);
    domeUniforms.uSunDir.value
      .copy(lightsBundle.sunGroup.position)
      .normalize();

    // Shift ocean sunset reflection tint with time of day
    if (oceanMat) {
      oceanMat.emissive.setRGB(
        state.skyMid.r * 0.55,
        state.skyHorizon.g * 0.35,
        state.skyMid.b * 0.65
      );
      oceanMat.emissiveIntensity = 0.42 * (1 - currentTimeOfDay * 0.35);
    }
  };

  const setFogDensity = (density: number) => {
    fogDensity = density;
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = fogDensity;
    }
  };

  const update = (elapsedTime: number) => {
    domeUniforms.uTime.value = elapsedTime;
  };

  setTimeOfDay(currentTimeOfDay, currentNeonIntensity);

  return {
    skyDome,
    setTimeOfDay,
    setFogDensity,
    update,
    dispose: () => {
      domeGeo.dispose();
      domeMat.dispose();
    },
  };
}
