import {
  CinematicPresetId,
  PRESET_NAMES,
} from './createCameraPaths';
import {
  ColorGradePreset,
  DEFAULT_FILM_EFFECTS_SETTINGS,
  FilmEffectsSettings,
} from './setupFilmEffects';
import { WeatherMode } from './createWeather';

export interface RecordingToolsCallbacks {
  onToggleCinematicMode: () => void;
  onSelectPreset: (preset: CinematicPresetId) => void;
  onStartAutoSequence: () => void;
  onCameraSpeedChange: (speed: number) => void;
  onTogglePhotoMode: () => void;
  onFilmEffectsChange: (settings: FilmEffectsSettings) => void;
  onWeatherChange: (mode: WeatherMode) => void;
  onHighQualityChange: (highQuality: boolean) => void;
  onFrame16x9Change?: (locked: boolean) => void;
}

export interface RecordingToolsBundle {
  recDotElement: HTMLElement;
  frameMaskTop: HTMLElement;
  frameMaskBottom: HTMLElement;
  frameMaskLeft: HTMLElement;
  frameMaskRight: HTMLElement;
  readonly is16x9Locked: boolean;
  readonly isCursorHidden: boolean;
  readonly isRecDotVisible: boolean;
  readonly isHighQuality: boolean;
  syncPresetUI: (preset: CinematicPresetId, isAuto: boolean) => void;
  syncWeatherUI: (mode: WeatherMode) => void;
  syncFilmEffectsUI: (partial: Partial<FilmEffectsSettings>) => void;
  update16x9FrameMasks: (viewportW: number, viewportH: number) => void;
  dispose: () => void;
}

/**
 * Builds the Recording Tools, Film Effects, Weather, and Cinematic Preset controls
 * (`createRecordingTools`), appending them cleanly into the collapsible top-right
 * control panel and managing the 16:9 frame lock, cursor visibility, tiny red
 * recording dot, high-quality recording mode, and cinematic auto-sequence (presets 1-5).
 */
export function createRecordingTools(
  container: HTMLElement,
  controlPanelElement: HTMLElement,
  callbacks: RecordingToolsCallbacks
): RecordingToolsBundle {
  let is16x9Locked = false;
  let isCursorHidden = false;
  let isRecDotVisible = false;
  let isHighQuality = false;
  let weatherMode: WeatherMode = 'clear';
  let activePreset: CinematicPresetId = 1;
  let isAutoSequence = false;
  let cameraSpeed = 1.0;

  const filmState: FilmEffectsSettings = {
    ...DEFAULT_FILM_EFFECTS_SETTINGS,
  };

  // 1. Tiny Red Recording Dot (top-left beside title, can be hidden anytime)
  const recDot = document.createElement('div');
  recDot.id = 'neon-coast-rec-dot';
  recDot.setAttribute('aria-label', 'Recording Indicator');
  recDot.className =
    'pointer-events-none absolute top-4 left-3 z-20 h-2.5 w-2.5 rounded-full bg-[#ff1e42] shadow-[0_0_10px_#ff1e42] animate-pulse';
  recDot.style.display = 'none';
  container.appendChild(recDot);

  // 2. 16:9 Frame Lock masks (top/bottom or left/right matte bars)
  const createMask = (id: string) => {
    const m = document.createElement('div');
    m.id = id;
    m.className = 'pointer-events-none absolute z-20 bg-black';
    m.style.display = 'none';
    container.appendChild(m);
    return m;
  };
  const frameMaskTop = createMask('neon-coast-16x9-top');
  const frameMaskBottom = createMask('neon-coast-16x9-bottom');
  const frameMaskLeft = createMask('neon-coast-16x9-left');
  const frameMaskRight = createMask('neon-coast-16x9-right');

  const update16x9FrameMasks = (viewportW: number, viewportH: number) => {
    if (!is16x9Locked) {
      frameMaskTop.style.display = 'none';
      frameMaskBottom.style.display = 'none';
      frameMaskLeft.style.display = 'none';
      frameMaskRight.style.display = 'none';
      return;
    }

    const targetRatio = 16 / 9;
    const currentRatio = viewportW / Math.max(1, viewportH);

    if (currentRatio > targetRatio + 0.01) {
      // Pillarbox left & right
      const targetW = viewportH * targetRatio;
      const sideBar = Math.max(0, Math.round((viewportW - targetW) / 2));
      frameMaskLeft.style.display = 'block';
      frameMaskLeft.style.top = '0';
      frameMaskLeft.style.bottom = '0';
      frameMaskLeft.style.left = '0';
      frameMaskLeft.style.width = `${sideBar}px`;

      frameMaskRight.style.display = 'block';
      frameMaskRight.style.top = '0';
      frameMaskRight.style.bottom = '0';
      frameMaskRight.style.right = '0';
      frameMaskRight.style.width = `${sideBar}px`;

      frameMaskTop.style.display = 'none';
      frameMaskBottom.style.display = 'none';
    } else if (currentRatio < targetRatio - 0.01) {
      // Letterbox top & bottom
      const targetH = viewportW / targetRatio;
      const vertBar = Math.max(18, Math.round((viewportH - targetH) / 2));
      frameMaskTop.style.display = 'block';
      frameMaskTop.style.top = '0';
      frameMaskTop.style.left = '0';
      frameMaskTop.style.right = '0';
      frameMaskTop.style.height = `${vertBar}px`;

      frameMaskBottom.style.display = 'block';
      frameMaskBottom.style.bottom = '0';
      frameMaskBottom.style.left = '0';
      frameMaskBottom.style.right = '0';
      frameMaskBottom.style.height = `${vertBar}px`;

      frameMaskLeft.style.display = 'none';
      frameMaskRight.style.display = 'none';
    } else {
      // Exact 16:9 viewport: show a subtle 2px 16:9 broadcast safe-frame border
      frameMaskTop.style.display = 'block';
      frameMaskTop.style.top = '0';
      frameMaskTop.style.left = '0';
      frameMaskTop.style.right = '0';
      frameMaskTop.style.height = '2px';

      frameMaskBottom.style.display = 'block';
      frameMaskBottom.style.bottom = '0';
      frameMaskBottom.style.left = '0';
      frameMaskBottom.style.right = '0';
      frameMaskBottom.style.height = '2px';

      frameMaskLeft.style.display = 'none';
      frameMaskRight.style.display = 'none';
    }
  };

  // Make the existing control panel scrollable so adding Cinema, Film, Weather & Recording
  // controls never overflows the viewport height
  controlPanelElement.id = 'neon-coast-controls-panel';
  const panelBody = controlPanelElement.querySelector('div:nth-child(2)') as HTMLElement | null;
  if (panelBody) {
    panelBody.classList.add('max-h-[78vh]', 'overflow-y-auto');
  }

  const targetContainer = panelBody || controlPanelElement;

  const sectionDivider = document.createElement('div');
  sectionDivider.className = 'my-1 h-[1px] bg-white/10';
  targetContainer.appendChild(sectionDivider);

  // Section Header: Cinema & Director Suite
  const sectionTitle = document.createElement('div');
  sectionTitle.className =
    'text-[10px] font-semibold tracking-wider uppercase text-[#ff9ec4] pt-0.5';
  sectionTitle.textContent = 'Cinema, Film & Weather';
  targetContainer.appendChild(sectionTitle);

  // Quick Mode Buttons: Cinematic (Tab) & Photo Mode (P)
  const quickModesRow = document.createElement('div');
  quickModesRow.className = 'grid grid-cols-2 gap-1.5';

  const cinemaBtn = document.createElement('button');
  cinemaBtn.type = 'button';
  cinemaBtn.id = 'neon-coast-cinematic-btn';
  cinemaBtn.setAttribute('aria-label', 'Toggle Cinematic Mode');
  cinemaBtn.className =
    'rounded-lg px-2 py-1.5 text-[11px] font-semibold bg-[#00f5d4]/15 border border-[#00f5d4]/60 text-[#00f5d4] hover:bg-[#00f5d4]/25 transition-colors cursor-pointer whitespace-nowrap';
  cinemaBtn.textContent = 'Cinema (Tab)';
  cinemaBtn.addEventListener('click', () => {
    callbacks.onToggleCinematicMode();
  });

  const photoBtn = document.createElement('button');
  photoBtn.type = 'button';
  photoBtn.id = 'neon-coast-photo-btn';
  photoBtn.setAttribute('aria-label', 'Toggle Photo Mode');
  photoBtn.className =
    'rounded-lg px-2 py-1.5 text-[11px] font-semibold bg-[#ff2a85]/20 border border-[#ff2a85]/60 text-[#fff5f8] hover:bg-[#ff2a85]/30 transition-colors cursor-pointer whitespace-nowrap';
  photoBtn.textContent = 'Photo Mode (P)';
  photoBtn.addEventListener('click', () => {
    callbacks.onTogglePhotoMode();
  });

  quickModesRow.appendChild(cinemaBtn);
  quickModesRow.appendChild(photoBtn);
  targetContainer.appendChild(quickModesRow);

  // Camera Presets 1-6 Grid
  const presetsLabel = document.createElement('div');
  presetsLabel.className = 'flex items-center justify-between text-[11px] text-[#f4dce2]';
  presetsLabel.innerHTML = '<span>Camera Presets (1-6)</span>';
  targetContainer.appendChild(presetsLabel);

  const presetsGrid = document.createElement('div');
  presetsGrid.className = 'grid grid-cols-6 gap-1';
  const presetBtns: Partial<Record<CinematicPresetId, HTMLButtonElement>> = {};

  ([1, 2, 3, 4, 5, 6] as CinematicPresetId[]).forEach((pid) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `neon-coast-preset-${pid}`;
    btn.title = PRESET_NAMES[pid];
    btn.setAttribute('aria-label', `Camera Preset ${pid}`);
    btn.textContent = String(pid);
    btn.addEventListener('click', () => {
      callbacks.onSelectPreset(pid);
    });
    presetBtns[pid] = btn;
    presetsGrid.appendChild(btn);
  });
  targetContainer.appendChild(presetsGrid);

  // Cinematic Auto-Sequence Button (plays 1 to 5 in order, ~6s each)
  const autoSeqBtn = document.createElement('button');
  autoSeqBtn.type = 'button';
  autoSeqBtn.id = 'neon-coast-auto-sequence-btn';
  autoSeqBtn.setAttribute('aria-label', 'Cinematic Auto-Sequence');
  autoSeqBtn.addEventListener('click', () => {
    callbacks.onStartAutoSequence();
  });
  targetContainer.appendChild(autoSeqBtn);

  const syncPresetUI = (preset: CinematicPresetId, isAuto: boolean) => {
    activePreset = preset;
    isAutoSequence = isAuto;
    ([1, 2, 3, 4, 5, 6] as CinematicPresetId[]).forEach((pid) => {
      const b = presetBtns[pid];
      if (!b) return;
      const isSelected = pid === activePreset;
      b.className = isSelected
        ? 'rounded py-1 text-[11px] font-bold bg-[#00f5d4]/30 border border-[#00f5d4] text-[#fff5f8] cursor-pointer'
        : 'rounded py-1 text-[11px] font-medium bg-white/5 border border-white/15 text-[#f4dce2]/75 hover:bg-white/10 cursor-pointer';
    });

    autoSeqBtn.textContent = isAutoSequence
      ? `Auto-Sequence Active (Shot ${activePreset}/5)`
      : 'Cinematic Auto-Sequence (1-5)';
    autoSeqBtn.className = isAutoSequence
      ? 'w-full rounded-lg py-1.5 text-[11px] font-semibold bg-[#00f5d4]/25 border border-[#00f5d4] text-[#00f5d4] cursor-pointer'
      : 'w-full rounded-lg py-1.5 text-[11px] font-semibold bg-white/10 border border-white/20 text-[#fff5f8] hover:bg-white/15 cursor-pointer';
  };
  syncPresetUI(1, false);

  // Camera Speed Slider (0.2x to 2.5x)
  const speedRow = document.createElement('div');
  speedRow.className = 'flex flex-col gap-0.5';
  const speedHeader = document.createElement('div');
  speedHeader.className = 'flex items-center justify-between';
  const speedLabel = document.createElement('label');
  speedLabel.htmlFor = 'neon-coast-slider-cameraSpeed';
  speedLabel.className = 'text-[11px] font-medium text-[#f4dce2]';
  speedLabel.textContent = 'Camera Speed';
  const speedVal = document.createElement('span');
  speedVal.className = 'text-[11px] font-mono text-[#00f5d4]';
  speedVal.textContent = '1.0x';
  speedHeader.appendChild(speedLabel);
  speedHeader.appendChild(speedVal);

  const speedInput = document.createElement('input');
  speedInput.id = 'neon-coast-slider-cameraSpeed';
  speedInput.type = 'range';
  speedInput.min = '0.2';
  speedInput.max = '2.5';
  speedInput.step = '0.1';
  speedInput.value = String(cameraSpeed);
  speedInput.setAttribute('aria-label', 'Camera Speed');
  speedInput.className =
    'w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-[#00f5d4] cursor-pointer';
  speedInput.addEventListener('input', () => {
    cameraSpeed = parseFloat(speedInput.value);
    speedVal.textContent = `${cameraSpeed.toFixed(1)}x`;
    callbacks.onCameraSpeedChange(cameraSpeed);
  });
  speedRow.appendChild(speedHeader);
  speedRow.appendChild(speedInput);
  targetContainer.appendChild(speedRow);

  // Weather Selector (Calm / Clear vs Rain)
  const weatherBtn = document.createElement('button');
  weatherBtn.type = 'button';
  weatherBtn.id = 'neon-coast-weather-toggle';
  weatherBtn.setAttribute('aria-label', 'Weather Toggle');

  const syncWeatherUI = (mode: WeatherMode) => {
    weatherMode = mode;
    const isRain = weatherMode === 'rain';
    weatherBtn.setAttribute('aria-pressed', String(isRain));
    weatherBtn.textContent = isRain
      ? 'Weather: Rain (Wet Neon)'
      : 'Weather: Calm / Clear';
    weatherBtn.className = isRain
      ? 'w-full rounded-lg py-1.5 text-[11px] font-semibold bg-[#00f5d4]/25 border border-[#00f5d4]/80 text-[#fff5f8] cursor-pointer'
      : 'w-full rounded-lg py-1.5 text-[11px] font-medium bg-white/5 border border-white/15 text-[#f4dce2] hover:bg-white/10 cursor-pointer';
  };
  syncWeatherUI('clear');

  weatherBtn.addEventListener('click', () => {
    const next: WeatherMode = weatherMode === 'clear' ? 'rain' : 'clear';
    syncWeatherUI(next);
    callbacks.onWeatherChange(next);
  });
  targetContainer.appendChild(weatherBtn);

  // Color Grade Selector (Neon Sunset, Midnight Teal, Warm Retro)
  const gradeRow = document.createElement('div');
  gradeRow.className = 'flex items-center justify-between gap-2';
  const gradeLabel = document.createElement('label');
  gradeLabel.htmlFor = 'neon-coast-color-grade';
  gradeLabel.className = 'text-[11px] font-medium text-[#f4dce2]';
  gradeLabel.textContent = 'Color Grade';

  const gradeSelect = document.createElement('select');
  gradeSelect.id = 'neon-coast-color-grade';
  gradeSelect.setAttribute('aria-label', 'Color Grade');
  gradeSelect.className =
    'rounded-lg border border-white/20 bg-[#1e0e36] px-2 py-1 text-[11px] font-medium text-[#00f5d4] cursor-pointer';

  const gradeOptions: Array<{ value: ColorGradePreset; label: string }> = [
    { value: 'neon-sunset', label: 'Neon Sunset' },
    { value: 'midnight-teal', label: 'Midnight Teal' },
    { value: 'warm-retro', label: 'Warm Retro' },
  ];
  gradeOptions.forEach((opt) => {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    gradeSelect.appendChild(o);
  });

  gradeSelect.addEventListener('change', () => {
    filmState.colorGrade = gradeSelect.value as ColorGradePreset;
    callbacks.onFilmEffectsChange({ ...filmState });
  });

  gradeRow.appendChild(gradeLabel);
  gradeRow.appendChild(gradeSelect);
  targetContainer.appendChild(gradeRow);

  // Film Effects Master Toggle
  const filmToggleBtn = document.createElement('button');
  filmToggleBtn.type = 'button';
  filmToggleBtn.id = 'neon-coast-toggle-filmEffects';
  filmToggleBtn.setAttribute('aria-label', 'Film Effects Toggle');
  const syncFilmMasterBtn = () => {
    filmToggleBtn.setAttribute('aria-pressed', String(filmState.enabled));
    filmToggleBtn.textContent = `Film Effects: ${filmState.enabled ? 'On' : 'Off'}`;
    filmToggleBtn.className = filmState.enabled
      ? 'w-full rounded-lg py-1.5 text-[11px] font-semibold bg-[#ff2a85]/25 border border-[#ff2a85]/70 text-[#fff5f8] cursor-pointer'
      : 'w-full rounded-lg py-1.5 text-[11px] font-medium bg-white/5 border border-white/15 text-[#f4dce2]/60 cursor-pointer';
  };
  syncFilmMasterBtn();
  filmToggleBtn.addEventListener('click', () => {
    filmState.enabled = !filmState.enabled;
    syncFilmMasterBtn();
    callbacks.onFilmEffectsChange({ ...filmState });
  });
  targetContainer.appendChild(filmToggleBtn);

  // Film Effect Strength Sliders (Film Grain, Vignette, Depth of Field, Chromatic Aberration, Anamorphic Flare)
  type FilmNumericKey =
    | 'grainStrength'
    | 'vignetteStrength'
    | 'dofStrength'
    | 'chromaticAberration'
    | 'anamorphicFlare';

  const filmSliders: Array<{
    key: FilmNumericKey;
    label: string;
    min: number;
    max: number;
    step: number;
  }> = [
    { key: 'grainStrength', label: 'Film Grain', min: 0, max: 0.25, step: 0.01 },
    { key: 'vignetteStrength', label: 'Vignette', min: 0, max: 1.0, step: 0.05 },
    { key: 'dofStrength', label: 'Depth of Field', min: 0, max: 1.0, step: 0.05 },
    {
      key: 'chromaticAberration',
      label: 'Chromatic Aberration',
      min: 0,
      max: 1.0,
      step: 0.05,
    },
    {
      key: 'anamorphicFlare',
      label: 'Anamorphic Lens Flare',
      min: 0,
      max: 1.0,
      step: 0.05,
    },
  ];

  const filmInputs: Partial<Record<FilmNumericKey, HTMLInputElement>> = {};
  const filmVals: Partial<Record<FilmNumericKey, HTMLSpanElement>> = {};

  filmSliders.forEach((spec) => {
    const row = document.createElement('div');
    row.className = 'flex flex-col gap-0.5';

    const hdr = document.createElement('div');
    hdr.className = 'flex items-center justify-between';

    const lbl = document.createElement('label');
    const id = `neon-coast-film-${spec.key}`;
    lbl.htmlFor = id;
    lbl.className = 'text-[11px] font-medium text-[#f4dce2]';
    lbl.textContent = spec.label;

    const val = document.createElement('span');
    val.className = 'text-[11px] font-mono text-[#00f5d4]';
    val.textContent = `${Math.round((filmState[spec.key] / spec.max) * 100)}%`;

    hdr.appendChild(lbl);
    hdr.appendChild(val);

    const inp = document.createElement('input');
    inp.id = id;
    inp.type = 'range';
    inp.min = String(spec.min);
    inp.max = String(spec.max);
    inp.step = String(spec.step);
    inp.value = String(filmState[spec.key]);
    inp.setAttribute('aria-label', spec.label);
    inp.className =
      'w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-[#ff2a85] cursor-pointer';

    inp.addEventListener('input', () => {
      filmState[spec.key] = parseFloat(inp.value);
      val.textContent = `${Math.round((filmState[spec.key] / spec.max) * 100)}%`;
      callbacks.onFilmEffectsChange({ ...filmState });
    });

    filmInputs[spec.key] = inp;
    filmVals[spec.key] = val;

    row.appendChild(hdr);
    row.appendChild(inp);
    targetContainer.appendChild(row);
  });

  const syncFilmEffectsUI = (partial: Partial<FilmEffectsSettings>) => {
    Object.assign(filmState, partial);
    syncFilmMasterBtn();
    gradeSelect.value = filmState.colorGrade;
    filmSliders.forEach((spec) => {
      const inp = filmInputs[spec.key];
      const val = filmVals[spec.key];
      if (inp) inp.value = String(filmState[spec.key]);
      if (val) {
        val.textContent = `${Math.round((filmState[spec.key] / spec.max) * 100)}%`;
      }
    });
  };

  // Recording Tools Toggles: 16:9 Frame, Hide Cursor, Rec Dot, High Quality
  const recHeader = document.createElement('div');
  recHeader.className =
    'text-[10px] font-semibold tracking-wider uppercase text-[#ff9ec4] pt-1';
  recHeader.textContent = 'Recording Tools';
  targetContainer.appendChild(recHeader);

  const recGrid = document.createElement('div');
  recGrid.className = 'grid grid-cols-2 gap-1.5';

  const makeRecToggle = (
    id: string,
    label: string,
    getVal: () => boolean,
    onToggle: (next: boolean) => void
  ) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.setAttribute('aria-label', `${label} Toggle`);

    const sync = () => {
      const active = getVal();
      btn.setAttribute('aria-pressed', String(active));
      btn.textContent = `${label}: ${active ? 'On' : 'Off'}`;
      btn.className = active
        ? 'rounded-lg px-2 py-1.5 text-[11px] font-semibold bg-[#00f5d4]/25 border border-[#00f5d4]/70 text-[#fff5f8] cursor-pointer whitespace-nowrap'
        : 'rounded-lg px-2 py-1.5 text-[11px] font-medium bg-white/5 border border-white/15 text-[#f4dce2]/70 hover:bg-white/10 cursor-pointer whitespace-nowrap';
    };
    sync();

    btn.addEventListener('click', () => {
      onToggle(!getVal());
      sync();
    });

    return btn;
  };

  recGrid.appendChild(
    makeRecToggle(
      'neon-coast-toggle-16x9',
      '16:9 Frame',
      () => is16x9Locked,
      (next) => {
        is16x9Locked = next;
        update16x9FrameMasks(
          container.clientWidth || window.innerWidth,
          container.clientHeight || window.innerHeight
        );
        if (callbacks.onFrame16x9Change) {
          callbacks.onFrame16x9Change(is16x9Locked);
        }
      }
    )
  );

  recGrid.appendChild(
    makeRecToggle(
      'neon-coast-toggle-hideCursor',
      'Hide Cursor',
      () => isCursorHidden,
      (next) => {
        isCursorHidden = next;
        container.style.cursor = isCursorHidden ? 'none' : '';
      }
    )
  );

  recGrid.appendChild(
    makeRecToggle(
      'neon-coast-toggle-recDot',
      'Rec Dot',
      () => isRecDotVisible,
      (next) => {
        isRecDotVisible = next;
        recDot.style.display = isRecDotVisible ? 'block' : 'none';
      }
    )
  );

  recGrid.appendChild(
    makeRecToggle(
      'neon-coast-toggle-highQuality',
      'High Quality',
      () => isHighQuality,
      (next) => {
        isHighQuality = next;
        callbacks.onHighQualityChange(isHighQuality);
      }
    )
  );

  targetContainer.appendChild(recGrid);

  return {
    recDotElement: recDot,
    frameMaskTop,
    frameMaskBottom,
    frameMaskLeft,
    frameMaskRight,
    get is16x9Locked() {
      return is16x9Locked;
    },
    get isCursorHidden() {
      return isCursorHidden;
    },
    get isRecDotVisible() {
      return isRecDotVisible;
    },
    get isHighQuality() {
      return isHighQuality;
    },
    syncPresetUI,
    syncWeatherUI,
    syncFilmEffectsUI,
    update16x9FrameMasks,
    dispose: () => {
      [
        recDot,
        frameMaskTop,
        frameMaskBottom,
        frameMaskLeft,
        frameMaskRight,
      ].forEach((el) => {
        if (el.parentNode === container) {
          container.removeChild(el);
        }
      });
    },
  };
}
