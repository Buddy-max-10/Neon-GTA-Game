import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export interface PostProcessingBundle {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  setBloomStrength: (strength: number) => void;
  setSize: (width: number, height: number) => void;
  render: () => void;
  dispose: () => void;
}

/**
 * Configures post-processing with `UnrealBloomPass` (`setupPostProcessing`)
 * so the pink and teal neon glows softly and tastefully without blowing out
 * the pastel Art Deco architecture.
 */
export function setupPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  initialBloomStrength = 0.38
): PostProcessingBundle {
  const composer = new EffectComposer(renderer);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Tasteful bloom settings: threshold > 1.0 (1.05) so diffuse road reflections,
  // pastel facades, and sandy beach never bloom, while HDR neon strips and signs
  // (intensity > 1.1) glow softly.
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    initialBloomStrength, // strength (default 0.32)
    0.35, // radius
    1.05 // threshold > 1.0 prevents non-neon specular blowout
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const setBloomStrength = (strength: number) => {
    bloomPass.strength = THREE.MathUtils.clamp(strength, 0, 1.2);
  };

  const setSize = (newWidth: number, newHeight: number) => {
    composer.setSize(newWidth, newHeight);
    bloomPass.resolution.set(newWidth, newHeight);
  };

  const render = () => {
    composer.render();
  };

  return {
    composer,
    bloomPass,
    setBloomStrength,
    setSize,
    render,
    dispose: () => {
      composer.dispose();
      bloomPass.dispose();
      outputPass.dispose();
    },
  };
}
