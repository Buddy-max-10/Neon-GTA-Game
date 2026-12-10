/**
 * Top-Right 0-5 Star Heat Meter HUD & High-Heat Screen Pulse Overlay (`createHeatHUD`).
 * - Positioned in the top-right quadrant (`top-5 right-[276px]`) immediately beside
 *   the Render & Mood control panel so it never overlaps any existing UI.
 * - Displays 0-5 sculpted SVG stars, active response tier title, heat progress bar,
 *   and evasion/cooldown status badge (20s out-of-sight timer, Alley Cover bonus,
 *   and Vehicle Change fast-cooldown indicator).
 * - Renders a subtle red/cyan-blue emergency screen-edge pulse at high heat (Levels 3-5).
 */

export type HeatCooldownReason = 'none' | 'evading' | 'alley' | 'car_change';

export interface HeatHUDState {
  visible: boolean;
  stars: number; // 0..5 integer star level
  heatScore: number; // 0..500 continuous score (100 per star)
  inSight: boolean;
  outOfSightTimer: number; // 0..20s
  cooldownDelay: number; // 20s base
  isCoolingDown: boolean;
  inAlley: boolean;
  carChangeBonusTimer: number;
  activeChasers: number;
  activePatrolCars: number;
  pulsePhase: number; // radians for siren / emergency light cycle
}

export interface HeatHUDBundle {
  hudElement: HTMLDivElement;
  pulseOverlayElement: HTMLDivElement;
  update: (state: HeatHUDState) => void;
  dispose: () => void;
}

const LEVEL_TITLES: Record<number, string> = {
  0: 'CLEAR · NO PURSUIT',
  1: 'HEAT 1 · PATROL ALERT',
  2: 'HEAT 2 · TACTICAL PURSUIT',
  3: 'HEAT 3 · ARMORED PATROL',
  4: 'HEAT 4 · ROADBLOCK INTERCEPT',
  5: 'HEAT 5 · HEAVY RESPONSE',
};

function createSafeElement<K extends keyof HTMLElementTagNameMap>(
  tag: K
): HTMLElementTagNameMap[K] {
  if (typeof document !== 'undefined') {
    return document.createElement(tag);
  }
  return {
    id: '',
    className: '',
    textContent: '',
    innerHTML: '',
    style: {},
    parentNode: null,
    setAttribute: () => {},
    appendChild: () => {},
    removeChild: () => {},
  } as unknown as HTMLElementTagNameMap[K];
}

export function createHeatHUD(container: HTMLElement | null): HeatHUDBundle {
  const hud = createSafeElement('div');
  hud.id = 'neon-coast-heat-hud';
  hud.setAttribute('aria-label', 'Heat Level HUD');
  hud.className =
    'pointer-events-none absolute top-5 right-[278px] z-20 flex flex-col gap-1.5 rounded-xl border border-white/15 bg-[#121622]/90 px-3.5 py-2.5 text-[#f4f6f9] shadow-xl select-none w-60 transition-opacity duration-200';

  // Top Row: "HEAT LEVEL" label + Cooldown / Pursuit Status Pill
  const headerRow = createSafeElement('div');
  headerRow.className = 'flex items-center justify-between gap-2';

  const titleLabel = createSafeElement('span');
  titleLabel.className =
    'text-[10px] font-mono font-bold uppercase tracking-widest text-[#cbd5e1]';
  titleLabel.textContent = 'HEAT LEVEL';

  const statusBadge = createSafeElement('span');
  statusBadge.id = 'neon-coast-heat-status-badge';
  statusBadge.className =
    'text-[9px] font-mono font-bold uppercase tracking-wider text-[#94a3b8]';
  statusBadge.textContent = 'CALM';

  headerRow.appendChild(titleLabel);
  headerRow.appendChild(statusBadge);
  hud.appendChild(headerRow);

  // Middle Row: 5 Stars
  const starsRow = createSafeElement('div');
  starsRow.id = 'neon-coast-heat-stars-row';
  starsRow.className = 'flex items-center justify-between gap-1 py-0.5';

  const starEls: HTMLDivElement[] = [];
  for (let i = 0; i < 5; i++) {
    const starWrap = createSafeElement('div');
    starWrap.id = `neon-coast-heat-star-${i + 1}`;
    starWrap.setAttribute('data-active', 'false');
    starWrap.className =
      'flex items-center justify-center w-8 h-7 rounded-md border border-white/10 bg-white/5 transition-all duration-150';
    starWrap.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.5L14.9 8.4L21.4 9.3L16.7 13.9L17.8 20.4L12 17.3L6.2 20.4L7.3 13.9L2.6 9.3L9.1 8.4L12 2.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    starWrap.style.color = 'rgba(148, 163, 184, 0.28)';
    starEls.push(starWrap);
    starsRow.appendChild(starWrap);
  }
  hud.appendChild(starsRow);

  // Progress Bar within current star / cooldown progress
  const barTrack = createSafeElement('div');
  barTrack.className =
    'h-1.5 w-full overflow-hidden rounded-full bg-white/10';
  const barFill = createSafeElement('div');
  barFill.id = 'neon-coast-heat-bar-fill';
  barFill.className =
    'h-full bg-[#f59e0b] transition-all duration-100';
  barFill.style.width = '0%';
  barTrack.appendChild(barFill);
  hud.appendChild(barTrack);

  // Bottom Row: Tier Subtitle + Active Unit Counter
  const footerRow = createSafeElement('div');
  footerRow.className = 'flex items-center justify-between gap-1 pt-0.5';

  const tierText = createSafeElement('span');
  tierText.id = 'neon-coast-heat-tier-label';
  tierText.className =
    'text-[9px] font-mono font-semibold uppercase tracking-wider text-[#ffd296] truncate';
  tierText.textContent = LEVEL_TITLES[0];

  const unitsText = createSafeElement('span');
  unitsText.id = 'neon-coast-heat-units-label';
  unitsText.className =
    'text-[9px] font-mono tabular-nums text-[#00f5d4] whitespace-nowrap';
  unitsText.textContent = '';

  footerRow.appendChild(tierText);
  footerRow.appendChild(unitsText);
  hud.appendChild(footerRow);

  // Subtle High-Heat Screen-Edge Pulse Overlay (#neon-coast-heat-pulse-overlay)
  const pulseOverlay = createSafeElement('div');
  pulseOverlay.id = 'neon-coast-heat-pulse-overlay';
  pulseOverlay.setAttribute('aria-hidden', 'true');
  pulseOverlay.className =
    'pointer-events-none absolute inset-0 z-10 overflow-hidden transition-opacity duration-150';
  pulseOverlay.style.opacity = '0';

  if (container) {
    container.appendChild(pulseOverlay);
    container.appendChild(hud);
  }

  const update = (state: HeatHUDState) => {
    hud.style.display = state.visible ? 'flex' : 'none';
    pulseOverlay.style.display = state.visible ? 'block' : 'none';
    if (!state.visible) return;

    const clampedStars = Math.max(0, Math.min(5, Math.floor(state.stars)));
    const flashSirenSide = Math.sin(state.pulsePhase) >= 0;

    // Update 5 Star icons
    for (let i = 0; i < 5; i++) {
      const starEl = starEls[i];
      const isActive = i < clampedStars;
      starEl.setAttribute('data-active', String(isActive));

      if (!isActive) {
        starEl.style.color = 'rgba(148, 163, 184, 0.25)';
        starEl.style.borderColor = 'rgba(255, 255, 255, 0.08)';
        starEl.style.backgroundColor = 'rgba(255, 255, 255, 0.04)';
      } else if (state.isCoolingDown || (!state.inSight && state.outOfSightTimer > 1.5)) {
        // Evasion / Cooldown: gentle alternating cyan-amber blink
        const blinkOn = Math.sin(state.pulsePhase * 0.7 + i * 0.5) >= -0.2;
        starEl.style.color = blinkOn ? '#38bdf8' : '#ffd296';
        starEl.style.borderColor = blinkOn
          ? 'rgba(56, 189, 248, 0.55)'
          : 'rgba(255, 210, 150, 0.35)';
        starEl.style.backgroundColor = 'rgba(56, 189, 248, 0.14)';
      } else if (clampedStars >= 3) {
        // High Heat (Level 3-5): alternate vivid crimson & electric cyan-blue strobe
        const isRed = (i % 2 === 0) === flashSirenSide;
        starEl.style.color = isRed ? '#fb7185' : '#38bdf8';
        starEl.style.borderColor = isRed
          ? 'rgba(251, 113, 133, 0.7)'
          : 'rgba(56, 189, 248, 0.7)';
        starEl.style.backgroundColor = isRed
          ? 'rgba(225, 29, 72, 0.22)'
          : 'rgba(14, 165, 233, 0.22)';
      } else {
        // Heat Level 1-2: warm golden-amber stars
        starEl.style.color = '#fbbf24';
        starEl.style.borderColor = 'rgba(251, 191, 36, 0.65)';
        starEl.style.backgroundColor = 'rgba(245, 158, 11, 0.18)';
      }
    }

    // Update Progress Bar & Status Badge
    const pct = Math.max(0, Math.min(100, (state.heatScore / 500) * 100));
    barFill.style.width = `${pct.toFixed(1)}%`;

    if (clampedStars === 0 && state.heatScore <= 0.5) {
      statusBadge.textContent = 'CALM';
      statusBadge.style.color = '#94a3b8';
      barFill.style.backgroundColor = '#38bdf8';
    } else if (state.carChangeBonusTimer > 0) {
      statusBadge.textContent = 'NEW CAR · FAST COOL';
      statusBadge.style.color = '#00f5d4';
      barFill.style.backgroundColor = '#00f5d4';
    } else if (state.inAlley && !state.inSight) {
      statusBadge.textContent = 'ALLEY HIDING · 2.5x';
      statusBadge.style.color = '#00f5d4';
      barFill.style.backgroundColor = '#00f5d4';
    } else if (state.isCoolingDown) {
      statusBadge.textContent = 'COOLING DOWN';
      statusBadge.style.color = '#38bdf8';
      barFill.style.backgroundColor = '#38bdf8';
    } else if (!state.inSight && state.outOfSightTimer > 0.5) {
      const rem = Math.max(
        1,
        Math.ceil(state.cooldownDelay - state.outOfSightTimer)
      );
      statusBadge.textContent = `EVADING · ${rem}S`;
      statusBadge.style.color = '#fde047';
      barFill.style.backgroundColor = '#fde047';
    } else {
      statusBadge.textContent =
        clampedStars >= 3 ? 'INTERCEPT ACTIVE' : 'IN SIGHT';
      statusBadge.style.color = '#fb7185';
      barFill.style.backgroundColor =
        clampedStars >= 3 ? '#f43f5e' : '#f59e0b';
    }

    tierText.textContent = LEVEL_TITLES[clampedStars] || LEVEL_TITLES[0];

    if (clampedStars > 0) {
      unitsText.textContent =
        state.activePatrolCars > 0
          ? `${state.activePatrolCars} CARS · ${state.activeChasers} UNITS`
          : `${state.activeChasers} UNITS`;
    } else {
      unitsText.textContent = '';
    }

    // Subtle Screen-Edge Emergency Pulse at High Heat (Level 3-5)
    if (clampedStars >= 3) {
      const intensity =
        (clampedStars === 3 ? 0.14 : clampedStars === 4 ? 0.2 : 0.26) *
        (0.65 + 0.35 * Math.abs(Math.sin(state.pulsePhase)));
      const edgeColor = flashSirenSide
        ? 'rgba(244, 63, 94, 0.42)'
        : 'rgba(14, 165, 233, 0.42)';
      pulseOverlay.style.background = `radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 64%, ${edgeColor} 100%)`;
      pulseOverlay.style.opacity = intensity.toFixed(2);
    } else {
      pulseOverlay.style.opacity = '0';
    }
  };

  return {
    hudElement: hud,
    pulseOverlayElement: pulseOverlay,
    update,
    dispose: () => {
      if (container && hud.parentNode === container) {
        container.removeChild(hud);
      }
      if (container && pulseOverlay.parentNode === container) {
        container.removeChild(pulseOverlay);
      }
    },
  };
}
