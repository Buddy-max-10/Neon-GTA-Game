import * as THREE from 'three';

export interface PhotoModeSettings {
  fov: number; // 25 to 90 deg
  focusDistance: number; // 5 to 160 units
  dofStrength: number; // 0.0 to 1.0
  exposure: number; // 0.4 to 2.0
  timeOfDay: number; // 0.0 to 1.0
}

export interface PhotoModeCallbacks {
  onSettingsChange: (settings: PhotoModeSettings) => void;
  onSaveScreenshot: () => void;
  onTogglePhotoMode?: (isActive: boolean) => void;
}

export interface PhotoModeBundle {
  readonly isActive: boolean;
  element: HTMLElement;
  settings: PhotoModeSettings;
  toggle: (forceState?: boolean) => boolean;
  syncFromCameraAndMood: (fov: number, timeOfDay: number, dofStrength: number, focusDistance: number, exposure: number) => void;
  updateCameraMovement: (
    camera: THREE.PerspectiveCamera,
    pressedKeys: Set<string>,
    delta: number
  ) => void;
  onMouseLook: (movementX: number, movementY: number) => void;
  dispose: () => void;
}

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Creates the Photo Mode subsystem (`createPhotoMode`):
 * - Press P to pause the world (traffic, pedestrians, boats, waves, wind, driving)
 *   and free-move the camera with WASD, mouse look, and Q/E for down/up.
 * - Provides sliders for Field of View, Focus Distance, Depth-of-Field Strength,
 *   Exposure, and Time of Day.
 * - Includes a "Save screenshot" button that exports a high-resolution PNG.
 */
export function createPhotoMode(
  container: HTMLElement,
  camera: THREE.PerspectiveCamera,
  callbacks: PhotoModeCallbacks,
  initialTimeOfDay = 0.25
): PhotoModeBundle {
  let isActive = false;

  const settings: PhotoModeSettings = {
    fov: 50,
    focusDistance: 48,
    dofStrength: 0.25,
    exposure: 0.9,
    timeOfDay: initialTimeOfDay,
  };

  let photoYaw = 0;
  let photoPitch = 0;

  // Compact Photo Mode overlay card at bottom-left
  const panel = document.createElement('aside');
  panel.id = 'neon-coast-photo-panel';
  panel.setAttribute('aria-label', 'Photo Mode Controls');
  panel.className =
    'pointer-events-auto absolute bottom-6 left-6 z-20 w-72 rounded-xl border border-[#00f5d4]/50 bg-[#160a28]/92 p-3.5 text-xs text-[#fff5f8] shadow-2xl select-none';
  panel.style.display = 'none';

  // Header
  const header = document.createElement('div');
  header.className =
    'flex items-center justify-between pb-2 mb-2.5 border-b border-white/10';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'flex items-center gap-2';

  const badge = document.createElement('span');
  badge.className =
    'rounded bg-[#00f5d4]/20 border border-[#00f5d4]/60 px-1.5 py-0.5 text-[10px] font-mono font-bold uppercase text-[#00f5d4]';
  badge.textContent = 'PAUSED';

  const title = document.createElement('span');
  title.className =
    'text-xs font-semibold tracking-wider uppercase text-[#ff9ec4]';
  title.textContent = 'Photo Mode';

  titleWrap.appendChild(badge);
  titleWrap.appendChild(title);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Exit Photo Mode');
  closeBtn.className =
    'rounded px-2 py-0.5 text-[11px] font-medium text-[#a0e7e5] hover:bg-white/10 cursor-pointer';
  closeBtn.textContent = 'Resume (P)';

  header.appendChild(titleWrap);
  header.appendChild(closeBtn);
  panel.appendChild(header);

  const hint = document.createElement('div');
  hint.className = 'mb-2.5 text-[11px] text-[#f4dce2]/80';
  hint.textContent = 'WASD: Move  ·  Q/E: Down/Up  ·  Drag / Mouse: Look';
  panel.appendChild(hint);

  const slidersContainer = document.createElement('div');
  slidersContainer.className = 'flex flex-col gap-2';

  interface PhotoSliderSpec {
    key: keyof PhotoModeSettings;
    label: string;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
  }

  const specs: PhotoSliderSpec[] = [
    {
      key: 'fov',
      label: 'Field of View',
      min: 25,
      max: 90,
      step: 1,
      format: (v) => `${Math.round(v)}°`,
    },
    {
      key: 'focusDistance',
      label: 'Focus Distance',
      min: 5,
      max: 160,
      step: 1,
      format: (v) => `${Math.round(v)}m`,
    },
    {
      key: 'dofStrength',
      label: 'Depth-of-Field Strength',
      min: 0,
      max: 1,
      step: 0.02,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'exposure',
      label: 'Exposure',
      min: 0.4,
      max: 2.0,
      step: 0.02,
      format: (v) => v.toFixed(2),
    },
    {
      key: 'timeOfDay',
      label: 'Time of Day',
      min: 0,
      max: 1,
      step: 0.01,
      format: (v) => (v < 0.35 ? 'Sunset' : v < 0.7 ? 'Dusk' : 'Night'),
    },
  ];

  const inputElements: Partial<Record<keyof PhotoModeSettings, HTMLInputElement>> = {};
  const valueElements: Partial<Record<keyof PhotoModeSettings, HTMLSpanElement>> = {};

  specs.forEach((spec) => {
    const row = document.createElement('div');
    row.className = 'flex flex-col gap-0.5';

    const labelRow = document.createElement('div');
    labelRow.className = 'flex items-center justify-between';

    const labelEl = document.createElement('label');
    const inputId = `neon-coast-photo-${spec.key}`;
    labelEl.htmlFor = inputId;
    labelEl.className = 'text-[11px] font-medium text-[#f4dce2]';
    labelEl.textContent = spec.label;

    const valEl = document.createElement('span');
    valEl.className = 'text-[11px] font-mono tabular-nums text-[#00f5d4]';
    valEl.textContent = spec.format(settings[spec.key]);

    labelRow.appendChild(labelEl);
    labelRow.appendChild(valEl);

    const input = document.createElement('input');
    input.id = inputId;
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.value = String(settings[spec.key]);
    input.setAttribute('aria-label', `Photo ${spec.label}`);
    input.className =
      'w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-[#00f5d4] cursor-pointer';

    input.addEventListener('input', () => {
      const numVal = parseFloat(input.value);
      settings[spec.key] = numVal;
      valEl.textContent = spec.format(numVal);
      if (spec.key === 'fov') {
        camera.fov = numVal;
        camera.updateProjectionMatrix();
      }
      callbacks.onSettingsChange({ ...settings });
    });

    inputElements[spec.key] = input;
    valueElements[spec.key] = valEl;

    row.appendChild(labelRow);
    row.appendChild(input);
    slidersContainer.appendChild(row);
  });

  panel.appendChild(slidersContainer);

  // Save Screenshot Button
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.id = 'neon-coast-save-screenshot-btn';
  saveBtn.setAttribute('aria-label', 'Save screenshot');
  saveBtn.className =
    'mt-3 w-full rounded-lg bg-gradient-to-r from-[#ff2a85] to-[#ff6b4a] py-2 text-xs font-semibold tracking-wide text-white shadow-md hover:brightness-110 active:scale-[0.99] transition-all cursor-pointer';
  saveBtn.textContent = 'Save screenshot (PNG)';

  saveBtn.addEventListener('click', () => {
    callbacks.onSaveScreenshot();
    saveBtn.textContent = 'Saved PNG!';
    window.setTimeout(() => {
      saveBtn.textContent = 'Save screenshot (PNG)';
    }, 1500);
  });

  panel.appendChild(saveBtn);
  container.appendChild(panel);

  const syncFromCameraAndMood = (
    fov: number,
    timeOfDay: number,
    dofStrength: number,
    focusDistance: number,
    exposure: number
  ) => {
    settings.fov = Math.round(fov);
    settings.timeOfDay = timeOfDay;
    settings.dofStrength = dofStrength;
    settings.focusDistance = focusDistance;
    settings.exposure = exposure;

    specs.forEach((spec) => {
      const inp = inputElements[spec.key];
      const val = valueElements[spec.key];
      if (inp) inp.value = String(settings[spec.key]);
      if (val) val.textContent = spec.format(settings[spec.key]);
    });
  };

  const toggle = (forceState?: boolean): boolean => {
    const next = forceState !== undefined ? forceState : !isActive;
    if (next === isActive) return isActive;
    isActive = next;

    if (isActive) {
      // Extract current camera orientation into YXZ euler angles
      _euler.setFromQuaternion(camera.quaternion, 'YXZ');
      photoYaw = _euler.y;
      photoPitch = _euler.x;
      panel.style.display = 'block';
    } else {
      panel.style.display = 'none';
    }

    if (callbacks.onTogglePhotoMode) {
      callbacks.onTogglePhotoMode(isActive);
    }
    return isActive;
  };

  closeBtn.addEventListener('click', () => {
    toggle(false);
  });

  const onMouseLook = (movementX: number, movementY: number) => {
    if (!isActive) return;
    const sensitivity = 0.0024;
    photoYaw -= movementX * sensitivity;
    photoPitch = Math.max(
      -1.45,
      Math.min(1.45, photoPitch - movementY * sensitivity)
    );
    _euler.set(photoPitch, photoYaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(_euler);
  };

  const updateCameraMovement = (
    cam: THREE.PerspectiveCamera,
    pressedKeys: Set<string>,
    delta: number
  ) => {
    if (!isActive) return;
    const dt = Math.min(Math.max(delta, 0.001), 0.1);

    // Arrow key rotation support in Photo Mode
    const arrowLookRate = 1.65 * dt;
    let rotated = false;
    if (pressedKeys.has('ArrowLeft')) {
      photoYaw += arrowLookRate;
      rotated = true;
    }
    if (pressedKeys.has('ArrowRight')) {
      photoYaw -= arrowLookRate;
      rotated = true;
    }
    if (pressedKeys.has('ArrowUp')) {
      photoPitch = Math.min(1.45, photoPitch + arrowLookRate * 0.7);
      rotated = true;
    }
    if (pressedKeys.has('ArrowDown')) {
      photoPitch = Math.max(-1.45, photoPitch - arrowLookRate * 0.7);
      rotated = true;
    }
    if (rotated) {
      _euler.set(photoPitch, photoYaw, 0, 'YXZ');
      cam.quaternion.setFromEuler(_euler);
    }

    // Free camera translation: WASD + Q/E for Down/Up
    _forward.set(0, 0, -1).applyQuaternion(cam.quaternion);
    _right.set(1, 0, 0).applyQuaternion(cam.quaternion);

    _move.set(0, 0, 0);
    if (pressedKeys.has('KeyW')) _move.add(_forward);
    if (pressedKeys.has('KeyS')) _move.sub(_forward);
    if (pressedKeys.has('KeyD')) _move.add(_right);
    if (pressedKeys.has('KeyA')) _move.sub(_right);
    if (pressedKeys.has('KeyE')) _move.y += 1;
    if (pressedKeys.has('KeyQ')) _move.y -= 1;

    if (_move.lengthSq() > 0) {
      const speed =
        pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight')
          ? 42.0
          : 18.0;
      _move.normalize().multiplyScalar(speed * dt);
      cam.position.add(_move);
      cam.position.y = Math.max(0.6, cam.position.y);
    }
  };

  return {
    get isActive() {
      return isActive;
    },
    element: panel,
    settings,
    toggle,
    syncFromCameraAndMood,
    updateCameraMovement,
    onMouseLook,
    dispose: () => {
      if (panel.parentNode === container) {
        container.removeChild(panel);
      }
    },
  };
}
