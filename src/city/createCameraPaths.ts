import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';
import { SampledPathPose } from './lifePaths';

export type CinematicPresetId = 1 | 2 | 3 | 4 | 5 | 6;

export interface CameraPathsState {
  activePreset: CinematicPresetId;
  cameraSpeed: number; // 0.2 to 2.5 (default 1.0)
  presetElapsed: number;
  trackedTrafficIndex: number;
  setPreset: (preset: CinematicPresetId) => void;
  setCameraSpeed: (speed: number) => void;
  updateCamera: (
    camera: THREE.PerspectiveCamera,
    delta: number,
    playerCarPos: { x: number; y: number; z: number; yaw: number },
    getTrafficCarPose?: (index: number, out: SampledPathPose) => void
  ) => void;
}

export const PRESET_NAMES: Record<CinematicPresetId, string> = {
  1: '1: High Drone Sweep',
  2: '2: Street Traffic Track',
  3: '3: Player Car Orbit',
  4: '4: Beachfront Push-In',
  5: '5: Rooftop Street Reveal',
  6: '6: Boulevard Handheld Walk',
};

/**
 * Pure non-linear smooth cubic easing (0 -> 1 -> 0 or 0 -> 1 with zero velocity at endpoints).
 * Never uses raw linear interpolation.
 */
export function easeInOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
}

/**
 * Ping-pong smooth cycle in [0..1] using cosine easing so looping spline shots
 * glide seamlessly back and forth or around closed splines without any hard snap.
 */
export function smoothPingPong(elapsed: number, duration: number): number {
  const phase = (elapsed % (duration * 2)) / duration;
  const raw = phase <= 1.0 ? phase : 2.0 - phase;
  return easeInOutCubic(raw);
}

const _camPos = new THREE.Vector3();
const _lookPos = new THREE.Vector3();
const _smoothedPos = new THREE.Vector3();
const _smoothedLook = new THREE.Vector3();
const _trafficPose: SampledPathPose = {
  x: 0,
  z: 0,
  rotationY: 0,
  speedMultiplier: 1,
};

/**
 * Creates spline/curve camera paths (`createCameraPaths`) for Cinematic Presets 1–6:
 * 1 = High drone sweep over the whole city toward the sunset
 * 2 = Low street-level tracking shot following a random traffic car
 * 3 = Slow orbit around the player's car
 * 4 = Beachfront push-in toward the skyline
 * 5 = Rooftop reveal that rises and tilts down to the neon street
 * 6 = First-person walk down the boulevard with gentle handheld shake
 */
export function createCameraPaths(
  _layout: CityLayoutData
): CameraPathsState {
  // Preset 1: High Drone Sweep over the whole city toward the glowing sunset
  const dronePositionCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(64, 42, 88),
      new THREE.Vector3(36, 36, 40),
      new THREE.Vector3(14, 30, -12),
      new THREE.Vector3(-12, 34, -58),
      new THREE.Vector3(-34, 40, -82),
    ],
    false,
    'catmullrom',
    0.5
  );
  const droneLookCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-18, 14, 15),
      new THREE.Vector3(-24, 16, -20),
      new THREE.Vector3(-32, 18, -65),
      new THREE.Vector3(-42, 22, -120),
    ],
    false,
    'catmullrom',
    0.5
  );

  // Preset 4: Beachfront Push-In from over the ocean waves toward the Art Deco skyline
  const beachPushPosCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(68, 9.5, 46),
      new THREE.Vector3(44, 6.8, 34),
      new THREE.Vector3(24, 4.6, 22),
      new THREE.Vector3(9.5, 3.4, 12),
    ],
    false,
    'catmullrom',
    0.5
  );
  const beachPushLookCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-14, 12, 18),
      new THREE.Vector3(-18, 14, 10),
      new THREE.Vector3(-22, 15, 2),
      new THREE.Vector3(-26, 16, -6),
    ],
    false,
    'catmullrom',
    0.5
  );

  // Preset 5: Rooftop Reveal rising past an Art Deco hotel crown & tilting down to the neon street
  const rooftopPosCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-11.5, 7.5, 30),
      new THREE.Vector3(-8.2, 14.5, 28),
      new THREE.Vector3(-4.8, 21.0, 25),
      new THREE.Vector3(-2.2, 23.5, 21),
    ],
    false,
    'catmullrom',
    0.5
  );
  const rooftopLookCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-12.0, 12.5, 10),
      new THREE.Vector3(-4.0, 14.0, 4),
      new THREE.Vector3(1.5, 5.5, -8),
      new THREE.Vector3(2.0, 0.8, -18),
    ],
    false,
    'catmullrom',
    0.5
  );

  // Preset 6: First-person boulevard walk spline along the palm-lined promenade
  const boulevardWalkPosCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(6.1, 2.05, 62),
      new THREE.Vector3(6.15, 2.05, 36),
      new THREE.Vector3(6.05, 2.05, 10),
      new THREE.Vector3(6.1, 2.05, -18),
      new THREE.Vector3(6.1, 2.05, -45),
    ],
    false,
    'catmullrom',
    0.5
  );
  const boulevardWalkLookCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(2.2, 2.8, 38),
      new THREE.Vector3(1.8, 3.2, 12),
      new THREE.Vector3(1.5, 3.0, -14),
      new THREE.Vector3(1.8, 2.9, -42),
      new THREE.Vector3(2.0, 3.1, -70),
    ],
    false,
    'catmullrom',
    0.5
  );

  let activePreset: CinematicPresetId = 1;
  let cameraSpeed = 1.0;
  let presetElapsed = 0;
  let trackedTrafficIndex = 4; // Coastal road cruiser by default
  let needsSnap = true;

  const setPreset = (preset: CinematicPresetId) => {
    activePreset = preset;
    presetElapsed = 0;
    needsSnap = true;
    if (preset === 2) {
      // Pick a scenic coastal/boulevard traffic car deterministically or cycled
      trackedTrafficIndex = (trackedTrafficIndex + 7) % 36;
    }
  };

  const setCameraSpeed = (speed: number) => {
    cameraSpeed = Math.max(0.2, Math.min(2.5, speed));
  };

  const updateCamera = (
    camera: THREE.PerspectiveCamera,
    delta: number,
    playerCarPos: { x: number; y: number; z: number; yaw: number },
    getTrafficCarPose?: (index: number, out: SampledPathPose) => void
  ) => {
    const dt = Math.min(Math.max(delta, 0.001), 0.1);
    presetElapsed += dt * cameraSpeed;

    if (activePreset === 1) {
      // 1 = High drone sweep over the whole city toward the sunset (16s eased sweep)
      const u = smoothPingPong(presetElapsed, 16.0);
      dronePositionCurve.getPointAt(u, _camPos);
      droneLookCurve.getPointAt(u, _lookPos);
    } else if (activePreset === 2) {
      // 2 = Low street-level tracking shot following a live traffic car
      if (getTrafficCarPose) {
        getTrafficCarPose(trackedTrafficIndex, _trafficPose);
      } else {
        _trafficPose.x = 2.8;
        _trafficPose.z = 30 - ((presetElapsed * 10) % 90);
        _trafficPose.rotationY = Math.PI;
      }

      const sinY = Math.sin(_trafficPose.rotationY);
      const cosY = Math.cos(_trafficPose.rotationY);
      // Smooth eased lateral & distance sway around the moving traffic car
      const swayAngle = Math.sin(presetElapsed * 0.55) * 0.42;
      const trackSin = Math.sin(_trafficPose.rotationY + swayAngle);
      const trackCos = Math.cos(_trafficPose.rotationY + swayAngle);
      const dist = 5.4 + Math.cos(presetElapsed * 0.45) * 0.85;

      _camPos.set(
        _trafficPose.x - trackSin * dist,
        1.32 + Math.sin(presetElapsed * 0.7) * 0.18,
        _trafficPose.z - trackCos * dist
      );
      _lookPos.set(
        _trafficPose.x + sinY * 4.5,
        0.95,
        _trafficPose.z + cosY * 4.5
      );
    } else if (activePreset === 3) {
      // 3 = Slow orbit around the player's car with smooth vertical spline oscillation
      const orbitPhase = (presetElapsed * 0.38) % (Math.PI * 2);
      // Add gentle non-linear speed modulation around the orbit
      const easedAngle =
        orbitPhase + Math.sin(orbitPhase * 2.0) * 0.14 + playerCarPos.yaw;
      const radius = 6.8 + Math.sin(presetElapsed * 0.5) * 0.75;
      const height = 2.15 + (Math.sin(presetElapsed * 0.45) * 0.5 + 0.5) * 1.35;

      _camPos.set(
        playerCarPos.x + Math.sin(easedAngle) * radius,
        playerCarPos.y + height,
        playerCarPos.z + Math.cos(easedAngle) * radius
      );
      _lookPos.set(playerCarPos.x, playerCarPos.y + 0.85, playerCarPos.z);
    } else if (activePreset === 4) {
      // 4 = Beachfront push-in toward the skyline (12s eased push-in)
      const u = smoothPingPong(presetElapsed, 12.0);
      beachPushPosCurve.getPointAt(u, _camPos);
      beachPushLookCurve.getPointAt(u, _lookPos);
    } else if (activePreset === 5) {
      // 5 = Rooftop reveal that rises and tilts down to the neon street (11s eased crane shot)
      const u = smoothPingPong(presetElapsed, 11.0);
      rooftopPosCurve.getPointAt(u, _camPos);
      rooftopLookCurve.getPointAt(u, _lookPos);
    } else {
      // 6 = First-person walk down the boulevard with gentle handheld shake (18s eased stroll)
      const u = smoothPingPong(presetElapsed, 18.0);
      boulevardWalkPosCurve.getPointAt(u, _camPos);
      boulevardWalkLookCurve.getPointAt(u, _lookPos);

      // Organic multi-frequency handheld breathing & footstep sway
      const t = presetElapsed * 3.8;
      const handheldX = Math.cos(t * 0.5) * 0.065 + Math.sin(t * 1.3) * 0.02;
      const handheldY = Math.abs(Math.sin(t)) * 0.055 + Math.cos(t * 0.7) * 0.018;
      _camPos.x += handheldX;
      _camPos.y += handheldY;
      _lookPos.x += handheldX * 2.2;
      _lookPos.y += handheldY * 1.8;
    }

    if (needsSnap) {
      needsSnap = false;
      _smoothedPos.copy(_camPos);
      _smoothedLook.copy(_lookPos);
    } else {
      const damping = 1 - Math.exp(-8.5 * dt);
      _smoothedPos.lerp(_camPos, damping);
      _smoothedLook.lerp(_lookPos, damping);
    }

    camera.position.copy(_smoothedPos);
    camera.lookAt(_smoothedLook);
  };

  return {
    get activePreset() {
      return activePreset;
    },
    get cameraSpeed() {
      return cameraSpeed;
    },
    get presetElapsed() {
      return presetElapsed;
    },
    get trackedTrafficIndex() {
      return trackedTrafficIndex;
    },
    setPreset,
    setCameraSpeed,
    updateCamera,
  };
}
