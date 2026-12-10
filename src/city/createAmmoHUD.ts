/**
 * Bottom-right Weapon & Ammo HUD (`createAmmoHUD`).
 * Displays the active weapon name (Pistol, SMG, Shotgun, Assault Rifle),
 * weapon slot indicators (1-4), magazine / reserve ammo count in tabular numerals,
 * reload/holster status, and temporary ammo pickup notification.
 */

import { WeaponId } from './createWeaponAudio';

export interface AmmoHUDStateSnapshot {
  visible: boolean;
  weaponId: WeaponId;
  weaponName: string;
  slotNumber: number; // 1..4
  magazineAmmo: number;
  magazineCapacity: number;
  reserveAmmo: number;
  infiniteAmmo: boolean;
  isReloading: boolean;
  reloadProgress: number; // 0..1
  isHolstered: boolean;
  isADS: boolean;
  pickupMessageTimer: number;
}

export interface AmmoHUDBundle {
  element: HTMLElement;
  update: (state: AmmoHUDStateSnapshot) => void;
  dispose: () => void;
}

const SLOT_DEFS: Array<{ slot: number; id: WeaponId; shortLabel: string }> = [
  { slot: 1, id: 'pistol', shortLabel: '1 Pistol' },
  { slot: 2, id: 'smg', shortLabel: '2 SMG' },
  { slot: 3, id: 'shotgun', shortLabel: '3 Shotgun' },
  { slot: 4, id: 'assault_rifle', shortLabel: '4 Rifle' },
];

export function createAmmoHUD(container: HTMLElement): AmmoHUDBundle {
  const hud = document.createElement('div');
  hud.id = 'neon-coast-ammo-hud';
  hud.setAttribute('aria-label', 'Weapon Ammo HUD');
  hud.className =
    'pointer-events-none absolute bottom-6 right-6 z-20 flex flex-col items-end rounded-xl border border-white/15 bg-[#121622]/90 px-4 py-2.5 text-[#f4f6f9] shadow-xl select-none transition-opacity duration-150';

  // Top row: 1-4 slot indicator strip
  const slotRow = document.createElement('div');
  slotRow.className = 'flex items-center gap-1.5 mb-1.5';

  const slotEls: Record<WeaponId, HTMLSpanElement> = {} as Record<
    WeaponId,
    HTMLSpanElement
  >;

  SLOT_DEFS.forEach((def) => {
    const pill = document.createElement('span');
    pill.className =
      'rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold whitespace-nowrap transition-colors';
    pill.textContent = def.shortLabel;
    slotEls[def.id] = pill;
    slotRow.appendChild(pill);
  });
  hud.appendChild(slotRow);

  // Middle row: Weapon Name + Status tag
  const titleRow = document.createElement('div');
  titleRow.className = 'flex items-center justify-end gap-2 w-full';

  const statusTag = document.createElement('span');
  statusTag.id = 'neon-coast-weapon-status';
  statusTag.className =
    'text-[10px] font-mono font-semibold uppercase tracking-wider text-[#00f5d4]';
  statusTag.textContent = '';

  const weaponNameEl = document.createElement('span');
  weaponNameEl.id = 'neon-coast-weapon-name';
  weaponNameEl.className =
    'text-xs font-bold uppercase tracking-widest text-[#ffd296]';
  weaponNameEl.textContent = 'Pistol';

  titleRow.appendChild(statusTag);
  titleRow.appendChild(weaponNameEl);
  hud.appendChild(titleRow);

  // Bottom row: Magazine / Reserve ammo readout
  const ammoRow = document.createElement('div');
  ammoRow.className = 'mt-0.5 flex items-baseline gap-1.5';

  const magValEl = document.createElement('span');
  magValEl.id = 'neon-coast-ammo-mag';
  magValEl.className =
    'font-mono text-3xl font-bold tracking-tight tabular-nums text-[#00f5d4]';
  magValEl.textContent = '12';

  const sepEl = document.createElement('span');
  sepEl.className = 'font-mono text-lg font-medium text-white/40';
  sepEl.textContent = '/';

  const reserveValEl = document.createElement('span');
  reserveValEl.id = 'neon-coast-ammo-reserve';
  reserveValEl.className =
    'font-mono text-base font-semibold tabular-nums text-[#cbd5e1]';
  reserveValEl.textContent = '72';

  ammoRow.appendChild(magValEl);
  ammoRow.appendChild(sepEl);
  ammoRow.appendChild(reserveValEl);
  hud.appendChild(ammoRow);

  // Reload progress bar
  const reloadTrack = document.createElement('div');
  reloadTrack.className =
    'mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/15';
  reloadTrack.style.display = 'none';

  const reloadFill = document.createElement('div');
  reloadFill.className = 'h-full bg-[#ffd296] transition-none';
  reloadFill.style.width = '0%';
  reloadTrack.appendChild(reloadFill);
  hud.appendChild(reloadTrack);

  container.appendChild(hud);

  let lastVisible = true;
  let lastWeaponId: WeaponId | null = null;
  let lastMagText = '';
  let lastReserveText = '';
  let lastStatusText = '';

  const update = (state: AmmoHUDStateSnapshot) => {
    if (state.visible !== lastVisible) {
      lastVisible = state.visible;
      hud.style.display = state.visible ? 'flex' : 'none';
    }
    if (!state.visible) return;

    if (state.weaponId !== lastWeaponId) {
      lastWeaponId = state.weaponId;
      weaponNameEl.textContent = state.weaponName;
      SLOT_DEFS.forEach((def) => {
        const el = slotEls[def.id];
        if (def.id === state.weaponId) {
          el.className =
            'rounded px-1.5 py-0.5 text-[10px] font-mono font-bold bg-[#ffd296]/25 border border-[#ffd296] text-[#fff8ee] whitespace-nowrap';
        } else {
          el.className =
            'rounded px-1.5 py-0.5 text-[10px] font-mono font-medium bg-white/5 border border-white/10 text-[#cbd5e1]/65 whitespace-nowrap';
        }
      });
    }

    const magText = String(state.magazineAmmo);
    if (magText !== lastMagText) {
      lastMagText = magText;
      magValEl.textContent = magText;
      const isLow =
        state.magazineAmmo <= Math.max(2, Math.floor(state.magazineCapacity * 0.25));
      magValEl.style.color =
        state.magazineAmmo === 0
          ? '#ff4d6d'
          : isLow
            ? '#ffd296'
            : '#00f5d4';
    }

    const resText = state.infiniteAmmo ? '∞' : String(state.reserveAmmo);
    if (resText !== lastReserveText) {
      lastReserveText = resText;
      reserveValEl.textContent = resText;
    }

    let statusText = '';
    if (state.pickupMessageTimer > 0) {
      statusText = '+AMMO RESUPPLIED';
    } else if (state.isHolstered) {
      statusText = 'HOLSTERED [H]';
    } else if (state.isReloading) {
      statusText = 'RELOADING...';
    } else if (state.magazineAmmo === 0) {
      statusText =
        state.reserveAmmo > 0 || state.infiniteAmmo ? 'PRESS R' : 'NO AMMO';
    } else if (state.isADS) {
      statusText = 'ADS';
    }

    if (statusText !== lastStatusText) {
      lastStatusText = statusText;
      statusTag.textContent = statusText;
    }

    if (state.isReloading) {
      reloadTrack.style.display = 'block';
      reloadFill.style.width = `${Math.round(state.reloadProgress * 100)}%`;
    } else {
      reloadTrack.style.display = 'none';
    }
  };

  return {
    element: hud,
    update,
    dispose: () => {
      if (hud.parentNode === container) {
        container.removeChild(hud);
      }
    },
  };
}
