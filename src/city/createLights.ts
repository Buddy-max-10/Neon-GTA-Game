import * as THREE from 'three';
import { createSunsetSkyTexture } from './createTextures';

export interface LightsBundle {
  skyTexture: THREE.CanvasTexture;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  sunGroup: THREE.Group;
  dispose: () => void;
}

/**
 * Sets up the 1980s Tropical-Noir Miami sunset sky gradient, soft distance fog,
 * retro segmented horizon sun, and warm/cool 3-point lighting rig.
 */
export function createLights(
  scene: THREE.Scene,
  isSoftwareGl: boolean
): LightsBundle {
  // 1. Sunset Sky Gradient (Pink, Orange, Purple) as background
  const skyTexture = createSunsetSkyTexture();
  scene.background = skyTexture;

  // Soft distance fog matching the warm pink-coral sunset horizon
  scene.fog = new THREE.FogExp2(0xeb6877, 0.0038);

  // 2. Warm/Cool Color-Temperature Contrast Lighting
  // Cool purple/sky vs warm coral/sand ground hemisphere light
  const hemiLight = new THREE.HemisphereLight(0xff9eb5, 0x3a1c54, 1.35);
  hemiLight.position.set(0, 120, 0);
  scene.add(hemiLight);

  // Warm Golden-Orange Sunset Key Light coming from the low horizon
  const sunLight = new THREE.DirectionalLight(0xff9a52, 2.6);
  sunLight.position.set(-140, 68, -95);
  sunLight.castShadow = !isSoftwareGl;

  if (!isSoftwareGl) {
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 360;
    const d = 135;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
  }
  scene.add(sunLight);

  // Tropical Aqua/Magenta Rim Backlight from the ocean side
  const rimLight = new THREE.DirectionalLight(0x5ce1e6, 1.15);
  rimLight.position.set(160, 45, 80);
  scene.add(rimLight);

  // 3. Composite Multi-Part Retro 1980s Horizon Sunset Disc & Cloud Ribbons
  const sunGroup = new THREE.Group();
  sunGroup.position.set(-230, 58, -155);
  sunGroup.lookAt(0, 15, 0);

  // Primary sun disc
  const sunCanvas = document.createElement('canvas');
  sunCanvas.width = 256;
  sunCanvas.height = 256;
  const sCtx = sunCanvas.getContext('2d')!;
  const sGrad = sCtx.createLinearGradient(0, 0, 0, 256);
  sGrad.addColorStop(0.0, '#fff380');
  sGrad.addColorStop(0.45, '#ff7b42');
  sGrad.addColorStop(1.0, '#ff1e7a');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 256);

  // 1980s synthwave horizontal slice cutouts in the lower half of the sun
  sCtx.globalCompositeOperation = 'destination-out';
  const slices = [148, 168, 186, 202, 216, 229, 240];
  slices.forEach((y, idx) => {
    sCtx.fillRect(0, y, 256, 3 + idx * 1.4);
  });

  const sunTex = new THREE.CanvasTexture(sunCanvas);
  sunTex.colorSpace = THREE.SRGBColorSpace;
  const sunGeo = new THREE.CircleGeometry(46, 48);
  const sunMat = new THREE.MeshBasicMaterial({
    map: sunTex,
    transparent: true,
    fog: false,
    depthWrite: false,
  });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunGroup.add(sunMesh);

  // Secondary read: Soft outer solar halo ring
  const haloGeo = new THREE.RingGeometry(46.5, 62, 48);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xff5e7e,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
    fog: false,
    depthWrite: false,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  sunGroup.add(haloMesh);

  scene.add(sunGroup);

  return {
    skyTexture,
    sunLight,
    hemiLight,
    rimLight,
    sunGroup,
    dispose: () => {
      skyTexture.dispose();
      sunTex.dispose();
      sunGeo.dispose();
      sunMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
    },
  };
}
