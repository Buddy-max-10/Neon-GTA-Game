import {
  CameraModeSetting,
  DEFAULT_MOOD_SETTINGS,
  DifficultyLevel,
  MoodSettings,
} from './moodConfig';
import { QUALITY_PRESET_SPECS, QualityPreset } from './setupRenderer';

export interface ControlsCallbacks {
  onChange: (settings: MoodSettings) => void;
  onCameraModeCycle?: () => void;
}

export interface ControlsBundle {
  element: HTMLElement;
  getSettings: () => MoodSettings;
  setCameraMode: (mode: CameraModeSetting) => void;
  setQualityPreset: (preset: QualityPreset) => void;
  dispose: () => void;
}

const MODE_LABELS: Record<CameraModeSetting, string> = {
  'first-person': 'Walk (1st Person)',
  'third-person': 'Walk (3rd Person)',
  chase: 'Drive (Chase)',
  hood: 'Drive (Hood)',
  fly: 'Free Fly (Orbit)',
};

const PRESET_ORDER: QualityPreset[] = ['low', 'medium', 'high', 'ultra'];
const DIFFICULTY_ORDER: DifficultyLevel[] = ['easy', 'normal', 'hard'];
const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
};

/**
 * Builds the collapsible top-right control panel (`createControls`) with:
 * - Quality Presets selector (`Low`, `Medium`, `High`, `Ultra`, default `High`)
 *   that adjusts shadow map size, pixel ratio, and post-processing effects
 * - Camera Mode indicator button
 * - Sliders for Bloom Strength, Fog Density, Neon Intensity (~25% realistic scale),
 *   Time of Day (Golden Hour to Night), Traffic Density, Recoil Strength, and Master Volume
 * - Difficulty selector (`Easy`, `Normal`, `Hard`)
 * - Toggles for Pedestrians, Boats, Head-Bob, HUD, Drift Assist, Nitro,
 *   Infinite Ammo, Aim Assist, and Enemies On/Off
 */
export function createControls(
  container: HTMLElement,
  callbacks: ControlsCallbacks,
  initialSettings: MoodSettings = DEFAULT_MOOD_SETTINGS
): ControlsBundle {
  const state: MoodSettings = { ...initialSettings };
  let isCollapsed = false;

  const panel = document.createElement('aside');
  panel.id = 'neon-coast-controls-panel';
  panel.setAttribute('aria-label', 'Atmosphere Controls');
  panel.className =
    'pointer-events-auto absolute top-5 right-6 z-20 w-64 rounded-xl border border-white/15 bg-[#121622]/90 text-[#f4f6f9] shadow-xl select-none transition-all duration-150';

  // Header bar with Collapse/Expand toggle button
  const header = document.createElement('div');
  header.className =
    'flex items-center justify-between px-3.5 py-2.5 border-b border-white/10';

  const title = document.createElement('span');
  title.className =
    'text-xs font-semibold tracking-wider uppercase text-[#ffd296]';
  title.textContent = 'Render & Mood';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('aria-label', 'Toggle Mood Controls');
  toggleBtn.setAttribute('aria-expanded', 'true');
  toggleBtn.className =
    'rounded px-2 py-0.5 text-xs font-medium text-[#a0e7e5] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#00f5d4] transition-colors cursor-pointer';
  toggleBtn.textContent = 'Hide';

  header.appendChild(title);
  header.appendChild(toggleBtn);
  panel.appendChild(header);

  // Body container
  const body = document.createElement('div');
  body.className =
    'flex flex-col gap-2.5 p-3.5 text-xs max-h-[calc(100vh-205px)] overflow-y-auto';

  // 1. Quality Preset Selector (Low / Medium / High / Ultra, default High)
  const qualitySection = document.createElement('div');
  qualitySection.className = 'flex flex-col gap-1';

  const qualityHeader = document.createElement('div');
  qualityHeader.className = 'flex items-center justify-between';

  const qualityLabel = document.createElement('span');
  qualityLabel.className = 'text-[11px] font-medium text-[#e2e8f0]';
  qualityLabel.textContent = 'Quality Preset';

  const qualitySpecInfo = document.createElement('span');
  qualitySpecInfo.id = 'neon-coast-quality-spec-label';
  qualitySpecInfo.className = 'text-[10px] font-mono text-[#ffd296]';
  qualitySpecInfo.textContent = `${QUALITY_PRESET_SPECS[state.qualityPreset].shadowMapSize}px`;

  qualityHeader.appendChild(qualityLabel);
  qualityHeader.appendChild(qualitySpecInfo);
  qualitySection.appendChild(qualityHeader);

  const presetBtnRow = document.createElement('div');
  presetBtnRow.className = 'grid grid-cols-4 gap-1';

  const presetButtons: Record<QualityPreset, HTMLButtonElement> = {} as Record<
    QualityPreset,
    HTMLButtonElement
  >;

  const syncQualityPresetButtons = () => {
    qualitySpecInfo.textContent = `${QUALITY_PRESET_SPECS[state.qualityPreset].shadowMapSize}px`;
    PRESET_ORDER.forEach((p) => {
      const btn = presetButtons[p];
      if (!btn) return;
      const active = state.qualityPreset === p;
      btn.setAttribute('aria-pressed', String(active));
      btn.className = active
        ? 'rounded-md py-1 text-[11px] font-semibold bg-[#ffd296]/25 border border-[#ffd296] text-[#fff8ee] transition-colors cursor-pointer'
        : 'rounded-md py-1 text-[11px] font-medium bg-white/5 border border-white/10 text-[#cbd5e1] hover:bg-white/10 transition-colors cursor-pointer';
    });
  };

  PRESET_ORDER.forEach((presetKey) => {
    const spec = QUALITY_PRESET_SPECS[presetKey];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `neon-coast-quality-${presetKey}`;
    btn.setAttribute('aria-label', `Quality Preset ${spec.label}`);
    btn.textContent = spec.label;
    btn.addEventListener('click', () => {
      state.qualityPreset = presetKey;
      syncQualityPresetButtons();
      callbacks.onChange({ ...state });
    });
    presetButtons[presetKey] = btn;
    presetBtnRow.appendChild(btn);
  });

  syncQualityPresetButtons();
  qualitySection.appendChild(presetBtnRow);
  body.appendChild(qualitySection);

  // 2. Camera Mode Indicator Row (clickable to cycle camera mode)
  const modeRow = document.createElement('div');
  modeRow.className =
    'flex items-center justify-between rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5';

  const modeLabel = document.createElement('span');
  modeLabel.className = 'text-[11px] font-medium text-[#e2e8f0]';
  modeLabel.textContent = 'Mode';

  const modeValueBtn = document.createElement('button');
  modeValueBtn.type = 'button';
  modeValueBtn.id = 'neon-coast-camera-mode-indicator';
  modeValueBtn.setAttribute('aria-label', 'Camera Mode Indicator');
  modeValueBtn.className =
    'text-[11px] font-mono font-semibold text-[#00f5d4] hover:text-[#ffd296] transition-colors cursor-pointer whitespace-nowrap';
  modeValueBtn.textContent = MODE_LABELS[state.cameraMode];

  modeValueBtn.addEventListener('click', () => {
    if (callbacks.onCameraModeCycle) {
      callbacks.onCameraModeCycle();
    }
  });

  modeRow.appendChild(modeLabel);
  modeRow.appendChild(modeValueBtn);
  body.appendChild(modeRow);

  type NumericSettingKey =
    | 'bloomStrength'
    | 'fogDensity'
    | 'neonIntensity'
    | 'timeOfDay'
    | 'trafficDensity'
    | 'recoilStrength'
    | 'masterVolume';

  interface SliderSpec {
    key: NumericSettingKey;
    label: string;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
  }

  const sliderSpecs: SliderSpec[] = [
    {
      key: 'bloomStrength',
      label: 'Bloom Strength',
      min: 0,
      max: 1.0,
      step: 0.02,
      format: (v) => v.toFixed(2),
    },
    {
      key: 'fogDensity',
      label: 'Fog Density',
      min: 0.0004,
      max: 0.008,
      step: 0.0002,
      format: (v) => (v * 1000).toFixed(1),
    },
    {
      key: 'neonIntensity',
      label: 'Neon Intensity',
      min: 0.05,
      max: 1.2,
      step: 0.02,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'timeOfDay',
      label: 'Time of Day',
      min: 0,
      max: 1,
      step: 0.01,
      format: (v) => (v < 0.35 ? 'Golden Hour' : v < 0.7 ? 'Dusk' : 'Night'),
    },
    {
      key: 'trafficDensity',
      label: 'Traffic Density',
      min: 0,
      max: 1,
      step: 0.05,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'recoilStrength',
      label: 'Recoil Strength',
      min: 0,
      max: 2,
      step: 0.05,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'masterVolume',
      label: 'Master Volume',
      min: 0,
      max: 1,
      step: 0.05,
      format: (v) => `${Math.round(v * 100)}%`,
    },
  ];

  sliderSpecs.forEach((spec) => {
    const row = document.createElement('div');
    row.className = 'flex flex-col gap-1';

    const labelRow = document.createElement('div');
    labelRow.className = 'flex items-center justify-between';

    const labelEl = document.createElement('label');
    const inputId = `neon-coast-slider-${spec.key}`;
    labelEl.htmlFor = inputId;
    labelEl.className = 'text-[11px] font-medium text-[#e2e8f0]';
    labelEl.textContent = spec.label;

    const valEl = document.createElement('span');
    valEl.className = 'text-[11px] font-mono tabular-nums text-[#ffd296]';
    valEl.textContent = spec.format(state[spec.key]);

    labelRow.appendChild(labelEl);
    labelRow.appendChild(valEl);

    const input = document.createElement('input');
    input.id = inputId;
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.value = String(state[spec.key]);
    input.setAttribute('aria-label', spec.label);
    input.className =
      'w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-[#ffd296] cursor-pointer';

    input.addEventListener('input', () => {
      const numVal = parseFloat(input.value);
      state[spec.key] = numVal;
      valEl.textContent = spec.format(numVal);
      callbacks.onChange({ ...state });
    });

    row.appendChild(labelRow);
    row.appendChild(input);
    body.appendChild(row);
  });

  // 3. Difficulty Selector (Easy / Normal / Hard)
  const difficultySection = document.createElement('div');
  difficultySection.className = 'flex flex-col gap-1 pt-0.5';

  const difficultyHeader = document.createElement('div');
  difficultyHeader.className = 'flex items-center justify-between';

  const difficultyLabel = document.createElement('span');
  difficultyLabel.className = 'text-[11px] font-medium text-[#e2e8f0]';
  difficultyLabel.textContent = 'Difficulty';

  const difficultyValueLabel = document.createElement('span');
  difficultyValueLabel.id = 'neon-coast-difficulty-label';
  difficultyValueLabel.className = 'text-[10px] font-mono text-[#00f5d4]';
  difficultyValueLabel.textContent = DIFFICULTY_LABELS[state.difficulty];

  difficultyHeader.appendChild(difficultyLabel);
  difficultyHeader.appendChild(difficultyValueLabel);
  difficultySection.appendChild(difficultyHeader);

  const difficultyBtnRow = document.createElement('div');
  difficultyBtnRow.className = 'grid grid-cols-3 gap-1';

  const difficultyButtons: Record<DifficultyLevel, HTMLButtonElement> =
    {} as Record<DifficultyLevel, HTMLButtonElement>;

  const syncDifficultyButtons = () => {
    difficultyValueLabel.textContent = DIFFICULTY_LABELS[state.difficulty];
    DIFFICULTY_ORDER.forEach((d) => {
      const btn = difficultyButtons[d];
      if (!btn) return;
      const active = state.difficulty === d;
      btn.setAttribute('aria-pressed', String(active));
      btn.className = active
        ? 'rounded-md py-1 text-[11px] font-semibold bg-[#00f5d4]/20 border border-[#00f5d4] text-[#fff8ee] transition-colors cursor-pointer'
        : 'rounded-md py-1 text-[11px] font-medium bg-white/5 border border-white/10 text-[#cbd5e1] hover:bg-white/10 transition-colors cursor-pointer';
    });
  };

  DIFFICULTY_ORDER.forEach((diffKey) => {
    const labelText = DIFFICULTY_LABELS[diffKey];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `neon-coast-difficulty-${diffKey}`;
    btn.setAttribute('aria-label', `Difficulty ${labelText}`);
    btn.textContent = labelText;
    btn.addEventListener('click', () => {
      state.difficulty = diffKey;
      syncDifficultyButtons();
      callbacks.onChange({ ...state });
    });
    difficultyButtons[diffKey] = btn;
    difficultyBtnRow.appendChild(btn);
  });

  syncDifficultyButtons();
  difficultySection.appendChild(difficultyBtnRow);
  body.appendChild(difficultySection);

  // Divider before Life, Player, Driving, Weapon & Enemy toggles
  const divider = document.createElement('div');
  divider.className = 'my-0.5 h-[1px] bg-white/10';
  body.appendChild(divider);

  // Pedestrians, Boats, Head-Bob, HUD, Drift Assist, Nitro, Infinite Ammo, Aim Assist, and Enemies toggles
  const togglesRow = document.createElement('div');
  togglesRow.className = 'grid grid-cols-2 gap-1.5 pt-0.5';

  type ToggleSettingKey =
    | 'pedestriansEnabled'
    | 'boatsEnabled'
    | 'headBobEnabled'
    | 'hudEnabled'
    | 'driftAssistEnabled'
    | 'nitroEnabled'
    | 'infiniteAmmo'
    | 'aimAssist'
    | 'enemiesEnabled'
    | 'heatEnabled';

  const createToggleButton = (
    key: ToggleSettingKey,
    labelText: string,
    fullWidth = false
  ) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `neon-coast-toggle-${key}`;
    btn.setAttribute('aria-label', `${labelText} Toggle`);

    const syncVisual = () => {
      const active = state[key];
      btn.setAttribute('aria-pressed', String(active));
      btn.textContent = `${labelText}: ${active ? 'On' : 'Off'}`;
      const spanClass = fullWidth ? 'col-span-2 ' : '';
      btn.className = active
        ? `${spanClass}rounded-lg px-2 py-1.5 text-[11px] font-semibold bg-[#ffd296]/20 border border-[#ffd296]/70 text-[#fff8ee] hover:bg-[#ffd296]/30 transition-colors cursor-pointer whitespace-nowrap`
        : `${spanClass}rounded-lg px-2 py-1.5 text-[11px] font-medium bg-white/5 border border-white/15 text-[#cbd5e1]/60 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap`;
    };

    syncVisual();

    btn.addEventListener('click', () => {
      state[key] = !state[key];
      syncVisual();
      callbacks.onChange({ ...state });
    });

    return btn;
  };

  togglesRow.appendChild(
    createToggleButton('pedestriansEnabled', 'Pedestrians')
  );
  togglesRow.appendChild(createToggleButton('boatsEnabled', 'Boats'));
  togglesRow.appendChild(createToggleButton('headBobEnabled', 'Head-Bob'));
  togglesRow.appendChild(createToggleButton('hudEnabled', 'HUD'));
  togglesRow.appendChild(
    createToggleButton('driftAssistEnabled', 'Drift Assist')
  );
  togglesRow.appendChild(createToggleButton('nitroEnabled', 'Nitro'));
  togglesRow.appendChild(
    createToggleButton('infiniteAmmo', 'Infinite Ammo')
  );
  togglesRow.appendChild(createToggleButton('aimAssist', 'Aim Assist'));
  togglesRow.appendChild(
    createToggleButton('enemiesEnabled', 'Enemies')
  );
  togglesRow.appendChild(
    createToggleButton('heatEnabled', 'Heat')
  );
  body.appendChild(togglesRow);

  panel.appendChild(body);

  toggleBtn.addEventListener('click', () => {
    isCollapsed = !isCollapsed;
    toggleBtn.setAttribute('aria-expanded', String(!isCollapsed));
    toggleBtn.textContent = isCollapsed ? 'Show' : 'Hide';
    if (isCollapsed) {
      body.style.display = 'none';
      header.classList.remove('border-b');
    } else {
      body.style.display = 'flex';
      header.classList.add('border-b');
    }
  });

  // Small on-screen controls hint at the bottom that fades out after 8 seconds
  const hintBar = document.createElement('div');
  hintBar.id = 'neon-coast-controls-hint';
  hintBar.setAttribute('role', 'status');
  hintBar.className =
    'pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 z-20 rounded-xl border border-white/15 bg-[#121622]/90 px-4 py-2 text-xs text-[#e2e8f0] shadow-lg select-none transition-opacity duration-700 opacity-100 whitespace-nowrap';
  hintBar.textContent =
    'WASD: Walk  ·  Shift: Run  ·  Space: Jump  ·  Click: Mouse Look (Esc to release)  ·  C: Camera Mode  ·  V: Walk / Fly';

  container.appendChild(panel);
  container.appendChild(hintBar);

  const fadeTimer = window.setTimeout(() => {
    hintBar.style.opacity = '0';
  }, 8000);

  const setCameraMode = (mode: CameraModeSetting) => {
    state.cameraMode = mode;
    modeValueBtn.textContent = MODE_LABELS[mode];
  };

  const setQualityPreset = (preset: QualityPreset) => {
    state.qualityPreset = preset;
    syncQualityPresetButtons();
  };

  return {
    element: panel,
    getSettings: () => ({ ...state }),
    setCameraMode,
    setQualityPreset,
    dispose: () => {
      window.clearTimeout(fadeTimer);
      if (panel.parentNode === container) {
        container.removeChild(panel);
      }
      if (hintBar.parentNode === container) {
        container.removeChild(hintBar);
      }
    },
  };
}
