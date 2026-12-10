import * as THREE from 'three';
import {
  CameraPathsState,
  CinematicPresetId,
} from './createCameraPaths';
import { SampledPathPose } from './lifePaths';

export interface CinematicModeBundle {
  readonly isActive: boolean;
  readonly isAutoSequence: boolean;
  readonly activePreset: CinematicPresetId;
  topLetterbox: HTMLElement;
  bottomLetterbox: HTMLElement;
  toggle: (forceState?: boolean) => boolean;
  selectPreset: (preset: CinematicPresetId) => void;
  startAutoSequence: () => void;
  stopAutoSequence: () => void;
  update: (
    camera: THREE.PerspectiveCamera,
    delta: number,
    playerCarPos: { x: number; y: number; z: number; yaw: number },
    getTrafficCarPose?: (index: number, out: SampledPathPose) => void
  ) => void;
  updateLetterboxSize: (viewportW: number, viewportH: number) => void;
  dispose: () => void;
}

/**
 * Creates the Cinematic Mode controller (`createCinematicMode`):
 * - Press Tab to toggle Cinematic Mode on/off.
 * - When ON: hides ALL UI (HUD, minimap, control panel, corner title, hints, cursor)
 *   and displays 2.39:1 cinema letterbox bars over the 3D viewport.
 * - Press 1-6 to switch between the 6 eased spline camera presets.
 * - Supports Cinematic Auto-Sequence playing presets 1 to 5 in order (6 seconds each).
 */
export function createCinematicMode(
  container: HTMLElement,
  cameraPaths: CameraPathsState,
  onStateChange?: (isActive: boolean, preset: CinematicPresetId, isAuto: boolean) => void
): CinematicModeBundle {
  let isActive = false;
  let isAutoSequence = false;
  let autoSequenceTimer = 0;
  const AUTO_STEP_DURATION = 6.0; // 6 seconds per preset (1 -> 2 -> 3 -> 4 -> 5)

  // Create 2.39:1 Anamorphic Cinema Letterbox Bars
  const topBar = document.createElement('div');
  topBar.id = 'neon-coast-letterbox-top';
  topBar.className =
    'pointer-events-none absolute top-0 left-0 right-0 z-30 bg-black transition-all duration-300';
  topBar.style.height = '0px';
  topBar.style.display = 'none';

  const bottomBar = document.createElement('div');
  bottomBar.id = 'neon-coast-letterbox-bottom';
  bottomBar.className =
    'pointer-events-none absolute bottom-0 left-0 right-0 z-30 bg-black transition-all duration-300';
  bottomBar.style.height = '0px';
  bottomBar.style.display = 'none';

  container.appendChild(topBar);
  container.appendChild(bottomBar);

  let currentBarHeight = 68;

  const updateLetterboxSize = (viewportW: number, viewportH: number) => {
    // 2.39:1 anamorphic widescreen target height
    const targetScopeH = viewportW / 2.39;
    const rawBar = Math.max(52, Math.round((viewportH - targetScopeH) / 2));
    currentBarHeight = Math.min(Math.round(viewportH * 0.22), rawBar);
    if (isActive) {
      topBar.style.height = `${currentBarHeight}px`;
      bottomBar.style.height = `${currentBarHeight}px`;
    }
  };

  updateLetterboxSize(
    container.clientWidth || window.innerWidth,
    container.clientHeight || window.innerHeight
  );

  const setAllUIVisible = (visible: boolean) => {
    // Hide/show top-left NEON COAST title header in App.tsx
    const appHeaders = document.querySelectorAll('main > header');
    appHeaders.forEach((h) => {
      (h as HTMLElement).style.display = visible ? '' : 'none';
    });

    // Hide/show all UI overlays inside the viewport container
    const uiIds = [
      'neon-coast-controls-panel',
      'neon-coast-minimap',
      'neon-coast-speedometer',
      'neon-coast-drive-prompt',
      'neon-coast-controls-hint',
      'neon-coast-driving-hint',
      'neon-coast-photo-panel',
      'neon-coast-rec-dot',
      'neon-coast-crosshair',
      'neon-coast-hit-marker',
      'neon-coast-ammo-hud',
      'neon-coast-player-health-hud',
      'neon-coast-damage-overlay',
      'neon-coast-heat-hud',
      'neon-coast-heat-pulse-overlay',
    ];
    for (const id of uiIds) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (!visible) {
        el.setAttribute('data-pre-cinematic-display', el.style.display || '');
        el.style.display = 'none';
      } else {
        const prev = el.getAttribute('data-pre-cinematic-display');
        if (prev !== null) {
          el.style.display = prev;
          el.removeAttribute('data-pre-cinematic-display');
        } else if (id === 'neon-coast-controls-panel') {
          el.style.display = '';
        }
      }
    }

    // Hide mouse cursor in cinematic mode
    container.style.cursor = visible ? '' : 'none';
    document.body.style.cursor = visible ? '' : 'none';
  };

  const applyCinematicVisuals = (active: boolean) => {
    if (active) {
      topBar.style.display = 'block';
      bottomBar.style.display = 'block';
      updateLetterboxSize(
        container.clientWidth || window.innerWidth,
        container.clientHeight || window.innerHeight
      );
      setAllUIVisible(false);
    } else {
      topBar.style.height = '0px';
      bottomBar.style.height = '0px';
      topBar.style.display = 'none';
      bottomBar.style.display = 'none';
      setAllUIVisible(true);
    }
  };

  const toggle = (forceState?: boolean): boolean => {
    const next = forceState !== undefined ? forceState : !isActive;
    if (next === isActive) return isActive;

    isActive = next;
    if (!isActive) {
      isAutoSequence = false;
      autoSequenceTimer = 0;
    } else {
      // Reset current spline shot smoothly on entering cinematic mode
      cameraPaths.setPreset(cameraPaths.activePreset);
    }

    applyCinematicVisuals(isActive);
    if (onStateChange) {
      onStateChange(isActive, cameraPaths.activePreset, isAutoSequence);
    }
    return isActive;
  };

  const selectPreset = (preset: CinematicPresetId) => {
    isAutoSequence = false;
    autoSequenceTimer = 0;
    cameraPaths.setPreset(preset);
    if (onStateChange) {
      onStateChange(isActive, cameraPaths.activePreset, isAutoSequence);
    }
  };

  const startAutoSequence = () => {
    isAutoSequence = true;
    autoSequenceTimer = 0;
    cameraPaths.setPreset(1);
    if (!isActive) {
      isActive = true;
      applyCinematicVisuals(true);
    }
    if (onStateChange) {
      onStateChange(isActive, 1, true);
    }
  };

  const stopAutoSequence = () => {
    isAutoSequence = false;
    autoSequenceTimer = 0;
    if (onStateChange) {
      onStateChange(isActive, cameraPaths.activePreset, false);
    }
  };

  const update = (
    camera: THREE.PerspectiveCamera,
    delta: number,
    playerCarPos: { x: number; y: number; z: number; yaw: number },
    getTrafficCarPose?: (index: number, out: SampledPathPose) => void
  ) => {
    if (!isActive) return;

    const dt = Math.min(Math.max(delta, 0.001), 0.1);
    if (isAutoSequence) {
      autoSequenceTimer += dt;
      if (autoSequenceTimer >= AUTO_STEP_DURATION) {
        autoSequenceTimer = 0;
        // Cycle presets 1 -> 2 -> 3 -> 4 -> 5 in order
        const current = cameraPaths.activePreset;
        const nextPreset = (current >= 5 ? 1 : current + 1) as CinematicPresetId;
        cameraPaths.setPreset(nextPreset);
        if (onStateChange) {
          onStateChange(isActive, nextPreset, isAutoSequence);
        }
      }
    }

    cameraPaths.updateCamera(camera, dt, playerCarPos, getTrafficCarPose);
  };

  return {
    get isActive() {
      return isActive;
    },
    get isAutoSequence() {
      return isAutoSequence;
    },
    get activePreset() {
      return cameraPaths.activePreset;
    },
    topLetterbox: topBar,
    bottomLetterbox: bottomBar,
    toggle,
    selectPreset,
    startAutoSequence,
    stopAutoSequence,
    update,
    updateLetterboxSize,
    dispose: () => {
      if (topBar.parentNode === container) container.removeChild(topBar);
      if (bottomBar.parentNode === container) container.removeChild(bottomBar);
      container.style.cursor = '';
      document.body.style.cursor = '';
    },
  };
}
