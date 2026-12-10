import * as THREE from 'three';

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPresetSpec {
  id: QualityPreset;
  label: string;
  shadowMapSize: number;
  maxPixelRatio: number;
  bloomEnabled: boolean;
  filmEffectsEnabled: boolean;
  envMapIntensity: number;
}

export const QUALITY_PRESET_SPECS: Record<QualityPreset, QualityPresetSpec> = {
  low: {
    id: 'low',
    label: 'Low',
    shadowMapSize: 1024,
    maxPixelRatio: 1.0,
    bloomEnabled: false,
    filmEffectsEnabled: false,
    envMapIntensity: 0.85,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    shadowMapSize: 1536,
    maxPixelRatio: 1.25,
    bloomEnabled: true,
    filmEffectsEnabled: false,
    envMapIntensity: 0.95,
  },
  high: {
    id: 'high',
    label: 'High',
    shadowMapSize: 2048,
    maxPixelRatio: 2.0,
    bloomEnabled: true,
    filmEffectsEnabled: true,
    envMapIntensity: 1.05,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    shadowMapSize: 4096,
    maxPixelRatio: 2.0,
    bloomEnabled: true,
    filmEffectsEnabled: true,
    envMapIntensity: 1.15,
  },
};

export interface RendererBundle {
  renderer: THREE.WebGLRenderer;
  getQualityPreset: () => QualityPreset;
  applyQualityPreset: (preset: QualityPreset, width: number, height: number) => QualityPresetSpec;
  dispose: () => void;
}

/**
 * Configures the realistic physically-based WebGLRenderer (`setupRenderer`):
 * - Antialias enabled
 * - Physically correct lighting (Three.js r160+ physical light units)
 * - ACESFilmicToneMapping with exposure ~0.9
 * - sRGB output color space (THREE.SRGBColorSpace)
 * - devicePixelRatio capped at 2
 * - PCFSoftShadowMap enabled for crisp, soft-edged sun shadows
 */
export function setupRenderer(
  container: HTMLElement,
  width: number,
  height: number,
  initialPreset: QualityPreset = 'high'
): RendererBundle {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true, // Supports Photo Mode PNG screenshot export
  });

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;

  const deviceDpr = Math.min(window.devicePixelRatio || 1, 2);
  const spec = QUALITY_PRESET_SPECS[initialPreset];
  renderer.setPixelRatio(Math.min(deviceDpr, spec.maxPixelRatio));
  renderer.setSize(width, height);

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  renderer.domElement.setAttribute('data-testid', 'neon-coast-canvas');
  container.appendChild(renderer.domElement);

  let currentPreset: QualityPreset = initialPreset;

  const applyQualityPreset = (
    preset: QualityPreset,
    currentWidth: number,
    currentHeight: number
  ): QualityPresetSpec => {
    currentPreset = preset;
    const targetSpec = QUALITY_PRESET_SPECS[preset];
    const cappedDpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(Math.min(cappedDpr, targetSpec.maxPixelRatio));
    renderer.setSize(currentWidth, currentHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.needsUpdate = true;
    return targetSpec;
  };

  return {
    renderer,
    getQualityPreset: () => currentPreset,
    applyQualityPreset,
    dispose: () => {
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
