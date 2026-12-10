/**
 * Pure deterministic mood & time-of-day interpolation math for Neon Coast.
 * Upgraded for realistic golden-hour sunlight, cool slate-blue shadows,
 * soft ambient bounce, and believable 25% neon sign intensity without per-frame allocations.
 */

import { QualityPreset } from './setupRenderer';

export type CameraModeSetting =
  | 'first-person'
  | 'third-person'
  | 'chase'
  | 'hood'
  | 'fly';

export type DifficultyLevel = 'easy' | 'normal' | 'hard';

export interface MoodSettings {
  qualityPreset: QualityPreset; // 'low' | 'medium' | 'high' | 'ultra' (default 'high')
  bloomStrength: number; // 0.0 to 1.0 (default 0.18, subtle realistic bloom)
  fogDensity: number; // 0.0005 to 0.009 (default 0.0018, realistic atmospheric haze)
  neonIntensity: number; // 0.05 to 1.2 (default 0.32 = ~25% of stylized 1.25)
  timeOfDay: number; // 0.0 (golden hour sunset) to 1.0 (night)
  trafficDensity: number; // 0.0 to 1.0 (default 1.0 = 84 cars)
  pedestriansEnabled: boolean; // default true
  boatsEnabled: boolean; // default true
  cameraMode: CameraModeSetting; // default 'first-person' (Walk mode on load)
  headBobEnabled: boolean; // default true
  hudEnabled: boolean; // default true
  driftAssistEnabled: boolean; // default true
  nitroEnabled: boolean; // default true
  infiniteAmmo: boolean; // default false
  recoilStrength: number; // 0.0 to 2.0 (default 1.0)
  aimAssist: boolean; // default true
  masterVolume: number; // 0.0 to 1.0 (default 0.75)
  difficulty: DifficultyLevel; // 'easy' | 'normal' | 'hard' (default 'normal')
  enemiesEnabled: boolean; // default true
  heatEnabled: boolean; // default true
}

export const DEFAULT_MOOD_SETTINGS: MoodSettings = {
  qualityPreset: 'high',
  bloomStrength: 0.18,
  fogDensity: 0.0018,
  neonIntensity: 0.32, // 25% of previous 1.25 stylized neon intensity
  timeOfDay: 0.18, // Warm low-angle golden hour
  trafficDensity: 1.0,
  pedestriansEnabled: true,
  boatsEnabled: true,
  cameraMode: 'first-person',
  headBobEnabled: true,
  hudEnabled: true,
  driftAssistEnabled: true,
  nitroEnabled: true,
  infiniteAmmo: false,
  recoilStrength: 1.0,
  aimAssist: true,
  masterVolume: 0.75,
  difficulty: 'normal',
  enemiesEnabled: true,
  heatEnabled: true,
};

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface ComputedTimeOfDayState {
  skyTop: RGB;
  skyMid: RGB;
  skyHorizon: RGB;
  fogColor: RGB;
  sunColor: RGB;
  sunIntensity: number;
  hemiSkyColor: RGB;
  hemiGroundColor: RGB;
  hemiIntensity: number;
  rimIntensity: number;
  effectiveNeonBrightness: number;
  sunElevationOffset: number;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRGB(a: RGB, b: RGB, t: number): RGB {
  return {
    r: lerpNum(a.r, b.r, t),
    g: lerpNum(a.g, b.g, t),
    b: lerpNum(a.b, b.b, t),
  };
}

// Golden-Hour Sunset palette (t = 0): Realistic azure zenith, warm golden horizon, cool blue shadows
const SUNSET_TOP: RGB = { r: 0.22, g: 0.38, b: 0.62 }; // Deep coastal azure sky zenith
const SUNSET_MID: RGB = { r: 0.76, g: 0.72, b: 0.74 }; // Soft warm golden-amber mid sky
const SUNSET_HORIZON: RGB = { r: 0.98, g: 0.78, b: 0.56 }; // Warm golden-hour horizon
const SUNSET_FOG: RGB = { r: 0.78, g: 0.81, b: 0.85 }; // Realistic warm-cool coastal haze
const SUNSET_SUN: RGB = { r: 1.0, g: 0.82, b: 0.59 }; // Low-angle golden-hour sunlight (#ffd296)
const SUNSET_HEMI_SKY: RGB = { r: 1.0, g: 0.90, b: 0.78 }; // Warm skylight bounce
const SUNSET_HEMI_GROUND: RGB = { r: 0.20, g: 0.28, b: 0.40 }; // Cool slate-blue shadow fill (#324766)

// Night palette (t = 1): Realistic deep twilight slate-blue sky and cool blue shadows
const NIGHT_TOP: RGB = { r: 0.04, g: 0.07, b: 0.14 }; // Deep midnight slate blue
const NIGHT_MID: RGB = { r: 0.08, g: 0.13, b: 0.22 }; // Cool twilight blue
const NIGHT_HORIZON: RGB = { r: 0.16, g: 0.22, b: 0.32 }; // Coastal night horizon
const NIGHT_FOG: RGB = { r: 0.09, g: 0.13, b: 0.20 }; // Cool blue night haze
const NIGHT_SUN: RGB = { r: 0.52, g: 0.66, b: 0.88 }; // Cool moonlight directional fill
const NIGHT_HEMI_SKY: RGB = { r: 0.24, g: 0.34, b: 0.50 };
const NIGHT_HEMI_GROUND: RGB = { r: 0.08, g: 0.12, b: 0.20 };

/**
 * Pure calculation of realistic golden-hour to twilight sky colors, directional
 * sun intensity, cool-blue hemisphere shadow fill, and subtle neon sign brightness.
 */
export function computeTimeOfDayState(
  timeOfDay: number,
  userNeonIntensity: number
): ComputedTimeOfDayState {
  const t = Math.max(0, Math.min(1, timeOfDay));

  const skyTop = lerpRGB(SUNSET_TOP, NIGHT_TOP, t);
  const skyMid = lerpRGB(SUNSET_MID, NIGHT_MID, t);
  const skyHorizon = lerpRGB(SUNSET_HORIZON, NIGHT_HORIZON, t);
  const fogColor = lerpRGB(SUNSET_FOG, NIGHT_FOG, t);
  const sunColor = lerpRGB(SUNSET_SUN, NIGHT_SUN, t);
  const hemiSkyColor = lerpRGB(SUNSET_HEMI_SKY, NIGHT_HEMI_SKY, t);
  const hemiGroundColor = lerpRGB(SUNSET_HEMI_GROUND, NIGHT_HEMI_GROUND, t);

  // Physical directional sun intensity (golden hour 2.85 -> moonlight 0.45)
  const sunIntensity = lerpNum(2.85, 0.45, t);
  const hemiIntensity = lerpNum(0.88, 0.42, t);
  const rimIntensity = lerpNum(0.45, 0.28, t);

  // At night (t -> 1), small neon signs brighten subtly while staying believable (~25% scale)
  const nightNeonBoost = 1.0 + t * 0.45;
  const effectiveNeonBrightness = userNeonIntensity * nightNeonBoost;

  // Lower the horizon sun as time progresses toward night
  const sunElevationOffset = -t * 22;

  return {
    skyTop,
    skyMid,
    skyHorizon,
    fogColor,
    sunColor,
    sunIntensity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
    rimIntensity,
    effectiveNeonBrightness,
    sunElevationOffset,
  };
}
