import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export type ColorGradePreset = 'neon-sunset' | 'midnight-teal' | 'warm-retro';

export interface FilmEffectsSettings {
  enabled: boolean;
  grainStrength: number; // 0.0 to 0.35 (default 0.06)
  vignetteStrength: number; // 0.0 to 1.0 (default 0.32)
  dofStrength: number; // 0.0 to 1.0 (default 0.0)
  focusDistance: number; // 5 to 160 units (default 48)
  chromaticAberration: number; // 0.0 to 1.0 (default 0.18)
  anamorphicFlare: number; // 0.0 to 1.0 (default 0.28)
  colorGrade: ColorGradePreset; // default 'neon-sunset'
}

export const DEFAULT_FILM_EFFECTS_SETTINGS: FilmEffectsSettings = {
  enabled: true,
  grainStrength: 0.03,
  vignetteStrength: 0.22,
  dofStrength: 0.0,
  focusDistance: 48.0,
  chromaticAberration: 0.08,
  anamorphicFlare: 0.12,
  colorGrade: 'neon-sunset',
};

export interface FilmEffectsBundle {
  pass: ShaderPass;
  settings: FilmEffectsSettings;
  updateSettings: (partial: Partial<FilmEffectsSettings>) => void;
  update: (elapsedTime: number) => void;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

const COLOR_GRADE_INDEX: Record<ColorGradePreset, number> = {
  'neon-sunset': 0,
  'midnight-teal': 1,
  'warm-retro': 2,
};

/**
 * Single-pass GLSL shader combining:
 * 1. Subtle radial chromatic aberration
 * 2. Depth-of-field focal plane blur
 * 3. Horizontal cyan/pink anamorphic lens flare on bright light sources
 * 4. 3-mode color grading (Neon Sunset, Midnight Teal, Warm Retro)
 * 5. Cinema elliptical vignette
 * 6. Animated 35mm film grain
 * Appended to the existing EffectComposer so all effects run in a single post-processing chain.
 */
const FilmEffectsShader = {
  name: 'NeonCoastFilmEffectsShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1440, 900) },
    uTime: { value: 0.0 },
    uEnabled: { value: 1.0 },
    uGrainStrength: { value: DEFAULT_FILM_EFFECTS_SETTINGS.grainStrength },
    uVignetteStrength: {
      value: DEFAULT_FILM_EFFECTS_SETTINGS.vignetteStrength,
    },
    uDofStrength: { value: DEFAULT_FILM_EFFECTS_SETTINGS.dofStrength },
    uFocusDistance: { value: DEFAULT_FILM_EFFECTS_SETTINGS.focusDistance },
    uChromaticAberration: {
      value: DEFAULT_FILM_EFFECTS_SETTINGS.chromaticAberration,
    },
    uAnamorphicFlare: { value: DEFAULT_FILM_EFFECTS_SETTINGS.anamorphicFlare },
    uColorGrade: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uEnabled;
    uniform float uGrainStrength;
    uniform float uVignetteStrength;
    uniform float uDofStrength;
    uniform float uFocusDistance;
    uniform float uChromaticAberration;
    uniform float uAnamorphicFlare;
    uniform int uColorGrade;

    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 baseTex = texture2D(tDiffuse, vUv);
      if (uEnabled < 0.5) {
        gl_FragColor = baseTex;
        return;
      }

      vec2 centered = vUv - 0.5;
      float radialDist = length(centered);

      // 1. Subtle Radial Chromatic Aberration
      vec2 caOffset = centered * (uChromaticAberration * 0.0045 * radialDist);
      vec3 col;
      col.r = texture2D(tDiffuse, clamp(vUv + caOffset, 0.001, 0.999)).r;
      col.g = baseTex.g;
      col.b = texture2D(tDiffuse, clamp(vUv - caOffset, 0.001, 0.999)).b;

      // 2. Depth-of-Field Bokeh Approximation around Focus Distance
      if (uDofStrength > 0.005) {
        // Map focusDistance (5..160 units) to vertical screen focal horizonband (0.28..0.68)
        float focalY = clamp(0.28 + (uFocusDistance / 160.0) * 0.40, 0.22, 0.78);
        float defocus = abs(vUv.y - focalY) * 1.45 + radialDist * 0.35;
        float blurAmount = smoothstep(0.08, 0.55, defocus) * uDofStrength;

        if (blurAmount > 0.01) {
          vec2 texel = (1.0 / max(uResolution, vec2(320.0))) * (blurAmount * 5.5);
          vec3 acc = col * 0.24;
          acc += texture2D(tDiffuse, clamp(vUv + vec2( 1.0,  0.0) * texel, 0.001, 0.999)).rgb * 0.12;
          acc += texture2D(tDiffuse, clamp(vUv + vec2(-1.0,  0.0) * texel, 0.001, 0.999)).rgb * 0.12;
          acc += texture2D(tDiffuse, clamp(vUv + vec2( 0.0,  1.0) * texel, 0.001, 0.999)).rgb * 0.12;
          acc += texture2D(tDiffuse, clamp(vUv + vec2( 0.0, -1.0) * texel, 0.001, 0.999)).rgb * 0.12;
          acc += texture2D(tDiffuse, clamp(vUv + vec2( 0.7,  0.7) * texel, 0.001, 0.999)).rgb * 0.07;
          acc += texture2D(tDiffuse, clamp(vUv + vec2(-0.7,  0.7) * texel, 0.001, 0.999)).rgb * 0.07;
          acc += texture2D(tDiffuse, clamp(vUv + vec2( 0.7, -0.7) * texel, 0.001, 0.999)).rgb * 0.07;
          acc += texture2D(tDiffuse, clamp(vUv + vec2(-0.7, -0.7) * texel, 0.001, 0.999)).rgb * 0.07;
          col = mix(col, acc, clamp(blurAmount * 1.15, 0.0, 0.92));
        }
      }

      // 3. Anamorphic-Style Horizontal Lens Flare on Bright Lights
      if (uAnamorphicFlare > 0.005) {
        float stepX = 1.0 / max(uResolution.x, 640.0);
        vec3 streak = vec3(0.0);
        for (int i = 1; i <= 5; i++) {
          float fi = float(i);
          float offset = fi * stepX * 9.5;
          float weight = (6.0 - fi) / 15.0;
          vec3 sL = texture2D(tDiffuse, clamp(vUv - vec2(offset, 0.0), 0.001, 0.999)).rgb;
          vec3 sR = texture2D(tDiffuse, clamp(vUv + vec2(offset, 0.0), 0.001, 0.999)).rgb;
          float lumaL = dot(sL, vec3(0.299, 0.587, 0.114));
          float lumaR = dot(sR, vec3(0.299, 0.587, 0.114));
          streak += max(vec3(0.0), sL * smoothstep(0.76, 0.98, lumaL)) * weight;
          streak += max(vec3(0.0), sR * smoothstep(0.76, 0.98, lumaR)) * weight;
        }
        // Tint anamorphic horizontal streak in electric cyan-pink
        vec3 anamorphicTint = vec3(0.35, 0.88, 1.0) * streak.b + vec3(1.0, 0.32, 0.75) * streak.r;
        col += anamorphicTint * (uAnamorphicFlare * 0.28);
      }

      // 4. Color Grading Presets (0 = Neon Sunset, 1 = Midnight Teal, 2 = Warm Retro)
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      if (uColorGrade == 1) {
        // Midnight Teal: cool deep teal shadows + crisp neon magenta-cyan highlights
        vec3 shadowTint = vec3(0.03, 0.12, 0.18);
        vec3 highlightTint = vec3(0.86, 0.98, 1.06);
        col = mix(col + shadowTint * (1.0 - luma) * 0.45, col * highlightTint, smoothstep(0.15, 0.85, luma));
        col.b = min(1.0, col.b * 1.08 + 0.02);
        col.r *= 0.93;
      } else if (uColorGrade == 2) {
        // Warm Retro: 1980s analog amber-gold highlights & warm vintage shadows
        vec3 warmFilter = vec3(1.08, 0.97, 0.82);
        col *= warmFilter;
        col = mix(vec3(luma), col, 0.92);
        col += vec3(0.035, 0.018, -0.01) * (1.0 - luma);
      } else {
        // Neon Sunset (default): subtle tropical-noir magenta/teal contrast enhancement
        col.r = min(1.0, col.r * 1.02);
        col.b = min(1.0, col.b * 1.02);
      }

      // 5. Cinema Elliptical Vignette
      if (uVignetteStrength > 0.005) {
        vec2 vigUv = centered * vec2(1.18, 1.0);
        float vig = smoothstep(0.82, 0.28, length(vigUv));
        col *= mix(1.0, vig, uVignetteStrength * 0.85);
      }

      // 6. Subtle Animated 35mm Film Grain
      if (uGrainStrength > 0.002) {
        float noise = hash12(vUv * uResolution + vec2(uTime * 67.3, uTime * 41.7)) - 0.5;
        // Weight grain primarily in midtones so deep blacks don't wash out
        float midtoneMask = smoothstep(0.02, 0.25, luma) * (1.0 - smoothstep(0.82, 1.0, luma) * 0.5);
        col += vec3(noise * uGrainStrength * (0.45 + 0.55 * midtoneMask));
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), baseTex.a);
    }
  `,
};

/**
 * Adds film effects (`setupFilmEffects`) to the existing single post-processing chain:
 * - Film grain
 * - Vignette
 * - Depth of field (focus distance + strength)
 * - Subtle chromatic aberration
 * - Anamorphic-style horizontal lens flare on bright lights
 * - Color-grade selector (Neon Sunset, Midnight Teal, Warm Retro)
 */
export function setupFilmEffects(
  composer: EffectComposer,
  width: number,
  height: number,
  initialSettings: FilmEffectsSettings = DEFAULT_FILM_EFFECTS_SETTINGS
): FilmEffectsBundle {
  const settings: FilmEffectsSettings = { ...initialSettings };
  const pass = new ShaderPass(FilmEffectsShader);
  pass.uniforms.uResolution.value.set(width, height);

  const syncUniforms = () => {
    pass.uniforms.uEnabled.value = settings.enabled ? 1.0 : 0.0;
    pass.uniforms.uGrainStrength.value = settings.grainStrength;
    pass.uniforms.uVignetteStrength.value = settings.vignetteStrength;
    pass.uniforms.uDofStrength.value = settings.dofStrength;
    pass.uniforms.uFocusDistance.value = settings.focusDistance;
    pass.uniforms.uChromaticAberration.value = settings.chromaticAberration;
    pass.uniforms.uAnamorphicFlare.value = settings.anamorphicFlare;
    pass.uniforms.uColorGrade.value = COLOR_GRADE_INDEX[settings.colorGrade];
  };

  syncUniforms();
  composer.addPass(pass);

  return {
    pass,
    settings,
    updateSettings: (partial: Partial<FilmEffectsSettings>) => {
      Object.assign(settings, partial);
      syncUniforms();
    },
    update: (elapsedTime: number) => {
      pass.uniforms.uTime.value = elapsedTime % 100.0;
    },
    setSize: (newW: number, newH: number) => {
      pass.uniforms.uResolution.value.set(newW, newH);
    },
    dispose: () => {
      pass.dispose();
    },
  };
}
