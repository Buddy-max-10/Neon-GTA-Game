import { DrivingState } from './drivingSystem';

export interface HUDBundle {
  speedometerElement: HTMLElement;
  promptElement: HTMLElement;
  drivingHintElement: HTMLElement;
  triggerDrivingHint: () => void;
  update: (drivingState: DrivingState) => void;
  dispose: () => void;
}

/**
 * Builds the minimal bottom-right Speedometer HUD (`createHUD`),
 * the proximity "Press F to drive" interaction prompt when within 3 units of a car,
 * and the driving controls hint that fades out after 8 seconds when entering a car.
 * The speedometer automatically hides when walking or when the HUD toggle is off.
 */
export function createHUD(container: HTMLElement): HUDBundle {
  // 1. Minimal bottom-right Speedometer (visible only while driving and HUD is enabled)
  const speedo = document.createElement('div');
  speedo.id = 'neon-coast-speedometer';
  speedo.setAttribute('aria-label', 'Vehicle Speedometer');
  speedo.className =
    'pointer-events-none absolute bottom-6 right-6 z-20 flex flex-col items-end rounded-xl border border-white/15 bg-[#160a28]/88 px-4 py-2.5 text-[#fff5f8] shadow-xl select-none transition-opacity duration-200';
  speedo.style.display = 'none';

  const topRow = document.createElement('div');
  topRow.className = 'flex items-baseline gap-1.5';

  const speedVal = document.createElement('span');
  speedVal.id = 'neon-coast-speed-value';
  speedVal.className =
    'font-mono text-3xl font-bold tracking-tight tabular-nums text-[#00f5d4]';
  speedVal.textContent = '0';

  const speedUnit = document.createElement('span');
  speedUnit.className =
    'text-[11px] font-semibold uppercase tracking-widest text-[#ff9ec4]';
  speedUnit.textContent = 'km/h';

  topRow.appendChild(speedVal);
  topRow.appendChild(speedUnit);
  speedo.appendChild(topRow);

  // Subtle status row: Nitro bar & Drift indicator
  const statusRow = document.createElement('div');
  statusRow.className = 'mt-1.5 flex items-center gap-2 w-28';

  const nitroTrack = document.createElement('div');
  nitroTrack.className =
    'h-1.5 flex-1 overflow-hidden rounded-full bg-white/15';

  const nitroFill = document.createElement('div');
  nitroFill.className =
    'h-full bg-gradient-to-r from-[#00f5d4] to-[#ff2a85] transition-all duration-75';
  nitroFill.style.width = '100%';
  nitroTrack.appendChild(nitroFill);

  const badgeEl = document.createElement('span');
  badgeEl.className =
    'text-[9px] font-mono font-bold uppercase tracking-wider text-[#ff2a85]';
  badgeEl.textContent = 'NITRO';

  statusRow.appendChild(nitroTrack);
  statusRow.appendChild(badgeEl);
  speedo.appendChild(statusRow);

  // 2. Proximity Interaction Prompt ("Press F to drive") when walking within 3 units of a car
  const promptEl = document.createElement('div');
  promptEl.id = 'neon-coast-drive-prompt';
  promptEl.setAttribute('role', 'status');
  promptEl.className =
    'pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 z-20 rounded-xl border border-[#00f5d4]/60 bg-[#160a28]/90 px-4 py-1.5 text-xs font-semibold tracking-wide text-[#fff5f8] shadow-lg select-none transition-opacity duration-150';
  promptEl.textContent = 'Press F to drive';
  promptEl.style.display = 'none';

  // 3. Driving Controls Hint bar at the bottom that fades out after 8 seconds on vehicle entry
  const drivingHint = document.createElement('div');
  drivingHint.id = 'neon-coast-driving-hint';
  drivingHint.setAttribute('role', 'status');
  drivingHint.className =
    'pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 z-20 rounded-xl border border-[#ff2a85]/50 bg-[#160a28]/92 px-4 py-2 text-xs text-[#f4dce2] shadow-lg select-none transition-opacity duration-700 opacity-0 whitespace-nowrap';
  drivingHint.textContent =
    'W/S: Accelerate / Brake  ·  A/D: Steer  ·  Space: Handbrake Drift  ·  Shift: Nitro  ·  C: Camera  ·  F: Exit Car';
  drivingHint.style.display = 'none';

  container.appendChild(speedo);
  container.appendChild(promptEl);
  container.appendChild(drivingHint);

  let hintTimer = 0;

  const triggerDrivingHint = () => {
    window.clearTimeout(hintTimer);
    // Hide the initial walk controls hint if it's still visible so they don't overlap
    const walkHint = document.getElementById('neon-coast-controls-hint');
    if (walkHint) {
      walkHint.style.opacity = '0';
    }
    drivingHint.style.display = 'block';
    // Force reflow so opacity transition plays cleanly
    void drivingHint.offsetWidth;
    drivingHint.style.opacity = '1';

    hintTimer = window.setTimeout(() => {
      drivingHint.style.opacity = '0';
    }, 8000);
  };

  let lastSpeedText = '0';
  let lastSpeedoVisible = false;
  let lastPromptVisible = false;

  const update = (drivingState: DrivingState) => {
    // 1. Speedometer visibility: only when driving AND HUD is enabled
    const shouldShowSpeedo = drivingState.isDriving && drivingState.hudEnabled;
    if (shouldShowSpeedo !== lastSpeedoVisible) {
      lastSpeedoVisible = shouldShowSpeedo;
      speedo.style.display = shouldShowSpeedo ? 'flex' : 'none';
    }

    if (shouldShowSpeedo) {
      const sText = String(drivingState.speedKmh);
      if (sText !== lastSpeedText) {
        lastSpeedText = sText;
        speedVal.textContent = sText;
      }
      nitroFill.style.width = `${Math.round(drivingState.nitroCharge * 100)}%`;
      if (drivingState.isDrifting) {
        badgeEl.textContent = 'DRIFT';
        badgeEl.style.color = '#00f5d4';
      } else if (drivingState.isNitroActive) {
        badgeEl.textContent = 'BOOST';
        badgeEl.style.color = '#ff2a85';
      } else {
        badgeEl.textContent = drivingState.nitroEnabled ? 'NITRO' : 'CRUISE';
        badgeEl.style.color = '#ff9ec4';
      }
    }

    // 2. "Press F to drive" prompt visibility: when walking within 3 units of any drivable car
    const shouldShowPrompt =
      !drivingState.isDriving && drivingState.canEnterVehicle;
    if (shouldShowPrompt !== lastPromptVisible) {
      lastPromptVisible = shouldShowPrompt;
      promptEl.style.display = shouldShowPrompt ? 'block' : 'none';
    }

    if (!drivingState.isDriving && drivingHint.style.opacity === '1') {
      drivingHint.style.opacity = '0';
    }
  };

  return {
    speedometerElement: speedo,
    promptElement: promptEl,
    drivingHintElement: drivingHint,
    triggerDrivingHint,
    update,
    dispose: () => {
      window.clearTimeout(hintTimer);
      if (speedo.parentNode === container) container.removeChild(speedo);
      if (promptEl.parentNode === container) container.removeChild(promptEl);
      if (drivingHint.parentNode === container)
        container.removeChild(drivingHint);
    },
  };
}
