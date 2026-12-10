import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';
import { CollisionWorld } from './setupCollisions';
import { PlayerState } from './playerController';

export type PickupKind = 'health' | 'armor' | 'ammo';

export interface CityPickupInstance {
  group: THREE.Group;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  active: boolean;
  isTemporaryDrop: boolean;
  respawnOrExpireTimer: number;
}

export interface PlayerHealthUpdateContext {
  delta: number;
  player: PlayerState;
  hudEnabled: boolean;
  isCinematic: boolean;
  isPhotoMode: boolean;
  onAmmoPickupCollected?: () => void;
  onPlayPickupSound?: () => void;
  onRespawnResetWorld?: () => void;
}

export const HEALTH_REGEN_DELAY_SECONDS = 8.0;

export interface PlayerHealthStateSnapshot {
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  isDead: boolean;
  damageFlashAlpha: number;
  indicatorAlpha: number;
  respawnCount: number;
}

export interface PlayerHealthBundle {
  hudElement: HTMLDivElement;
  damageOverlayElement: HTMLDivElement;
  deathOverlayElement: HTMLDivElement;
  pickupsGroup: THREE.Group;
  getState: () => PlayerHealthStateSnapshot;
  getHealth: () => number;
  getMaxHealth: () => number;
  getArmor: () => number;
  getMaxArmor: () => number;
  getTimeSinceLastDamage: () => number;
  isDead: () => boolean;
  isRegenerating: () => boolean;
  setHealth: (hp: number) => void;
  setArmor: (ar: number) => void;
  applyDamage: (
    rawAmount: number,
    attackerWorldX?: number,
    attackerWorldZ?: number,
    playerX?: number,
    playerZ?: number,
    playerYaw?: number
  ) => boolean;
  heal: (amount: number) => void;
  addArmor: (amount: number) => void;
  spawnDroppedPickup: (
    x: number,
    y: number,
    z: number,
    kind: PickupKind
  ) => void;
  resetPlayerVitals: () => void;
  update: (
    ctxOrDelta: PlayerHealthUpdateContext | number,
    player?: PlayerState,
    hudEnabled?: boolean,
    isCinematic?: boolean,
    isPhotoMode?: boolean,
    onRespawnResetWorld?: () => void,
    onAmmoPickupCollected?: () => void
  ) => void;
  dispose: () => void;
}

/**
 * Pure helper computing damage split between armor and health.
 * Armor absorbs 65% of incoming damage up to available armor capacity.
 */
export function computeArmorHealthDamageSplit(
  rawDamage: number,
  currentHealthOrArmor: number,
  currentArmor?: number
): {
  newHealth: number;
  newArmor: number;
  healthLost: number;
  armorLost: number;
} {
  const currentHealth =
    currentArmor === undefined ? 100 : currentHealthOrArmor;
  const armorVal =
    currentArmor === undefined ? currentHealthOrArmor : currentArmor;
  const dmg = Math.max(0, rawDamage);
  const desiredArmorAbsorb = armorVal > 0 ? dmg * 0.65 : 0;
  const armorLost = Math.min(armorVal, desiredArmorAbsorb);
  const remainingDamage = dmg - armorLost;
  const healthLost = Math.min(currentHealth, remainingDamage);

  return {
    newHealth: Math.max(0, currentHealth - healthLost),
    newArmor: Math.max(0, armorVal - armorLost),
    healthLost,
    armorLost,
  };
}

/**
 * Pure helper computing directional damage angle in degrees (0 = front/top of screen,
 * +90 = right, -90 = left, 180 = behind) from player position & yaw to attacker world XZ.
 */
export function computeDirectionalDamageAngleDeg(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  attackerX: number,
  attackerZ: number
): number {
  const dx = attackerX - playerX;
  const dz = attackerZ - playerZ;
  // Player forward in Neon Coast is (-sin(yaw), -cos(yaw)), right is (cos(yaw), -sin(yaw))
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);

  const forwardDot = dx * fwdX + dz * fwdZ;
  const rightDot = dx * rightX + dz * rightZ;
  return (Math.atan2(rightDot, forwardDot) * 180) / Math.PI;
}

/**
 * Creates the Player Health & Armor subsystem (`createPlayerHealth`):
 * - Bottom-left Health (`0..100`) & Armor (`0..100`) HUD with trailing damage bar
 * - Red screen-edge flash + rotating directional damage indicator pointing toward attacker
 * - Slow health regeneration after 8 seconds without taking damage
 * - Fade-to-black death sequence showing `"Down but not out"`, then respawning at the
 *   starting Ocean Drive boulevard with refilled ammo and reset enemy groups
 * - 12 city health & armor pickups plus dynamic pickups dropped by defeated enemies
 */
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

export function createPlayerHealth(
  container: HTMLElement | null,
  scene: THREE.Scene,
  layout: CityLayoutData,
  collisions: CollisionWorld
): PlayerHealthBundle {
  const maxHealth = 100;
  const maxArmor = 100;
  let health = 100;
  let trailingHealth = 100;
  let armor = 50;
  let timeSinceLastDamage = 10.0;
  let dead = false;
  let deathSeqTimer = 0;
  let respawnExecutedInSeq = false;
  let invulnerableTimer = 0;
  let respawnCount = 0;

  let damageFlashAlpha = 0;
  let indicatorAlpha = 0;
  let lastAttackerX = 0;
  let lastAttackerZ = 0;
  let hasAttackerSource = false;
  let pickupToastTimer = 0;
  let pickupToastText = '';

  const disposables: Array<{ dispose: () => void }> = [];

  // ---------------------------------------------------------------------------
  // 1. Bottom-Left Player Health & Armor HUD (#neon-coast-player-health-hud)
  // ---------------------------------------------------------------------------
  const hud = createSafeElement('div');
  hud.id = 'neon-coast-player-health-hud';
  hud.setAttribute('aria-label', 'Player Health and Armor HUD');
  hud.className =
    'pointer-events-none absolute bottom-6 left-6 z-20 flex flex-col gap-2 rounded-xl border border-white/15 bg-[#121622]/90 px-4 py-3 text-[#f4f6f9] shadow-xl select-none w-56';

  // Pickup notification toast above health bar
  const toastEl = createSafeElement('div');
  toastEl.id = 'neon-coast-health-pickup-toast';
  toastEl.className =
    'text-[10px] font-mono font-bold uppercase tracking-wider text-[#00f5d4] transition-opacity duration-200';
  toastEl.style.display = 'none';
  toastEl.textContent = '+25 HEALTH RESTORED';
  hud.appendChild(toastEl);

  // Armor Row (Top bar: cyan shield)
  const armorSection = createSafeElement('div');
  armorSection.className = 'flex flex-col gap-1';

  const armorHeader = createSafeElement('div');
  armorHeader.className = 'flex items-center justify-between';

  const armorLabelWrap = createSafeElement('div');
  armorLabelWrap.className = 'flex items-center gap-1.5';
  armorLabelWrap.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2L4 5.5V11.5C4 16.8 7.4 21.6 12 23C16.6 21.6 20 16.8 20 11.5V5.5L12 2Z" fill="#00f5d4" fill-opacity="0.25" stroke="#00f5d4" stroke-width="2"/></svg><span class="text-[10px] font-mono font-semibold uppercase tracking-widest text-[#94a3b8]">Armor</span>`;

  const armorValEl = createSafeElement('span');
  armorValEl.id = 'neon-coast-armor-value';
  armorValEl.className =
    'font-mono text-sm font-bold tabular-nums text-[#00f5d4]';
  armorValEl.textContent = '50';

  armorHeader.appendChild(armorLabelWrap);
  armorHeader.appendChild(armorValEl);

  const armorTrack = createSafeElement('div');
  armorTrack.className =
    'h-1.5 w-full overflow-hidden rounded-full bg-white/10';
  const armorFill = createSafeElement('div');
  armorFill.id = 'neon-coast-armor-bar-fill';
  armorFill.className =
    'h-full bg-[#00f5d4] transition-all duration-100';
  armorFill.style.width = '50%';
  armorTrack.appendChild(armorFill);

  armorSection.appendChild(armorHeader);
  armorSection.appendChild(armorTrack);
  hud.appendChild(armorSection);

  // Health Row (Bottom primary bar: emerald / amber / crimson with trailing ghost bar)
  const healthSection = createSafeElement('div');
  healthSection.className = 'flex flex-col gap-1';

  const healthHeader = createSafeElement('div');
  healthHeader.className = 'flex items-center justify-between';

  const healthLabelWrap = createSafeElement('div');
  healthLabelWrap.className = 'flex items-center gap-1.5';
  healthLabelWrap.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 14C20.49 12.54 22 10.79 22 8.5C22 5.46 19.54 3 16.5 3C14.74 3 13.09 3.81 12 5.09C10.91 3.81 9.26 3 7.5 3C4.46 3 2 5.46 2 8.5C2 10.79 3.51 12.54 5 14L12 21L19 14Z" fill="#10b981" fill-opacity="0.3" stroke="#10b981" stroke-width="2"/></svg><span class="text-[10px] font-mono font-semibold uppercase tracking-widest text-[#e2e8f0]">Health</span>`;

  const healthRightWrap = createSafeElement('div');
  healthRightWrap.className = 'flex items-baseline gap-1.5';

  const regenBadge = createSafeElement('span');
  regenBadge.id = 'neon-coast-health-regen-badge';
  regenBadge.className =
    'text-[9px] font-mono font-semibold uppercase tracking-wider text-[#10b981]';
  regenBadge.textContent = 'REGEN';
  regenBadge.style.display = 'none';

  const healthValEl = createSafeElement('span');
  healthValEl.id = 'neon-coast-health-value';
  healthValEl.className =
    'font-mono text-xl font-bold tabular-nums text-[#10b981]';
  healthValEl.textContent = '100';

  healthRightWrap.appendChild(regenBadge);
  healthRightWrap.appendChild(healthValEl);

  healthHeader.appendChild(healthLabelWrap);
  healthHeader.appendChild(healthRightWrap);

  const healthTrack = createSafeElement('div');
  healthTrack.className =
    'relative h-2.5 w-full overflow-hidden rounded-full bg-white/10';

  const healthGhostFill = createSafeElement('div');
  healthGhostFill.className =
    'absolute top-0 left-0 h-full bg-[#fb7185]/60 transition-all duration-150';
  healthGhostFill.style.width = '100%';

  const healthFill = createSafeElement('div');
  healthFill.id = 'neon-coast-health-bar-fill';
  healthFill.className =
    'relative h-full bg-[#10b981] transition-all duration-75';
  healthFill.style.width = '100%';

  healthTrack.appendChild(healthGhostFill);
  healthTrack.appendChild(healthFill);

  healthSection.appendChild(healthHeader);
  healthSection.appendChild(healthTrack);
  hud.appendChild(healthSection);

  // ---------------------------------------------------------------------------
  // 2. Red Screen-Edge Flash & Directional Damage Indicator (#neon-coast-damage-overlay)
  // ---------------------------------------------------------------------------
  const damageOverlay = createSafeElement('div');
  damageOverlay.id = 'neon-coast-damage-overlay';
  damageOverlay.setAttribute('aria-hidden', 'true');
  damageOverlay.className =
    'pointer-events-none absolute inset-0 z-20 overflow-hidden';

  const edgeFlashEl = createSafeElement('div');
  edgeFlashEl.id = 'neon-coast-damage-edge-flash';
  edgeFlashEl.className = 'absolute inset-0 transition-opacity duration-75';
  edgeFlashEl.style.background =
    'radial-gradient(circle at 50% 50%, rgba(225, 29, 72, 0) 48%, rgba(225, 29, 72, 0.55) 85%, rgba(159, 18, 57, 0.85) 100%)';
  edgeFlashEl.style.opacity = '0';
  damageOverlay.appendChild(edgeFlashEl);

  // Directional damage arc indicator centered around crosshair
  const dirPivotEl = createSafeElement('div');
  dirPivotEl.id = 'neon-coast-damage-direction-indicator';
  dirPivotEl.className =
    'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-44 h-44';
  dirPivotEl.style.opacity = '0';
  dirPivotEl.innerHTML = `<svg viewBox="0 0 160 160" class="w-full h-full"><path d="M 52 18 A 68 68 0 0 1 108 18 L 98 28 A 54 54 0 0 0 62 28 Z" fill="#f43f5e"/><polygon points="80,4 72,18 88,18" fill="#ffe4e6"/></svg>`;
  damageOverlay.appendChild(dirPivotEl);

  // ---------------------------------------------------------------------------
  // 3. Death & Respawn Overlay ("Down but not out") (#neon-coast-death-overlay)
  // ---------------------------------------------------------------------------
  const deathOverlay = createSafeElement('div');
  deathOverlay.id = 'neon-coast-death-overlay';
  deathOverlay.setAttribute('role', 'status');
  deathOverlay.setAttribute('aria-live', 'polite');
  deathOverlay.className =
    'pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center bg-black text-center select-none';
  deathOverlay.style.opacity = '0';
  deathOverlay.style.display = 'none';

  const deathTitle = createSafeElement('div');
  deathTitle.id = 'neon-coast-death-message';
  deathTitle.className =
    'text-3xl font-bold tracking-wider uppercase text-[#f43f5e] drop-shadow-md';
  deathTitle.textContent = 'Down but not out';

  const deathSub = createSafeElement('div');
  deathSub.className =
    'mt-2 text-xs font-mono uppercase tracking-widest text-[#cbd5e1]';
  deathSub.textContent =
    'Respawning at Ocean Drive Boulevard · Ammo Refilled';

  deathOverlay.appendChild(deathTitle);
  deathOverlay.appendChild(deathSub);

  if (container) {
    container.appendChild(damageOverlay);
    container.appendChild(hud);
    container.appendChild(deathOverlay);
  }

  // ---------------------------------------------------------------------------
  // 4. 3D Health & Armor Pickups Around the City + Dropped Pickups
  // ---------------------------------------------------------------------------
  const pickupsGroup = new THREE.Group();
  pickupsGroup.name = 'NeonCoastHealthArmorPickups';
  scene.add(pickupsGroup);

  const medkitBoxGeo = new THREE.BoxGeometry(0.46, 0.24, 0.34);
  medkitBoxGeo.translate(0, 0.14, 0);
  const crossHGeo = new THREE.BoxGeometry(0.22, 0.04, 0.07);
  crossHGeo.translate(0, 0.265, 0);
  const crossVGeo = new THREE.BoxGeometry(0.07, 0.04, 0.22);
  crossVGeo.translate(0, 0.265, 0);

  const armorVestGeo = new THREE.BoxGeometry(0.44, 0.42, 0.24);
  armorVestGeo.translate(0, 0.23, 0);
  const armorPlateGeo = new THREE.BoxGeometry(0.32, 0.24, 0.27);
  armorPlateGeo.translate(0, 0.24, 0);

  const ammoDropGeo = new THREE.BoxGeometry(0.42, 0.26, 0.28);
  ammoDropGeo.translate(0, 0.15, 0);

  const ringGeo = new THREE.RingGeometry(0.34, 0.42, 18);
  ringGeo.rotateX(-Math.PI / 2);
  ringGeo.translate(0, 0.02, 0);

  const medkitBodyMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.38,
    metalness: 0.1,
  });
  const medkitCrossMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    toneMapped: false,
  });
  const armorBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.55,
  });
  const armorCyanMat = new THREE.MeshBasicMaterial({
    color: 0x00f5d4,
    toneMapped: false,
  });
  const ammoDropMat = new THREE.MeshStandardMaterial({
    color: 0x365314,
    roughness: 0.55,
    metalness: 0.35,
  });
  const ammoGoldMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    toneMapped: false,
  });

  disposables.push(
    medkitBoxGeo,
    crossHGeo,
    crossVGeo,
    armorVestGeo,
    armorPlateGeo,
    ammoDropGeo,
    ringGeo,
    medkitBodyMat,
    medkitCrossMat,
    armorBodyMat,
    armorCyanMat,
    ammoDropMat,
    ammoGoldMat
  );

  const pickups: CityPickupInstance[] = [];

  const buildPickupMeshGroup = (kind: PickupKind): THREE.Group => {
    const g = new THREE.Group();
    if (kind === 'health') {
      const boxM = new THREE.Mesh(medkitBoxGeo, medkitBodyMat);
      boxM.castShadow = true;
      const c1 = new THREE.Mesh(crossHGeo, medkitCrossMat);
      const c2 = new THREE.Mesh(crossVGeo, medkitCrossMat);
      const ringM = new THREE.Mesh(ringGeo, medkitCrossMat);
      g.add(boxM, c1, c2, ringM);
    } else if (kind === 'armor') {
      const vestM = new THREE.Mesh(armorVestGeo, armorBodyMat);
      vestM.castShadow = true;
      const plateM = new THREE.Mesh(armorPlateGeo, armorCyanMat);
      const ringM = new THREE.Mesh(ringGeo, armorCyanMat);
      g.add(vestM, plateM, ringM);
    } else {
      const ammoM = new THREE.Mesh(ammoDropGeo, ammoDropMat);
      ammoM.castShadow = true;
      const ringM = new THREE.Mesh(ringGeo, ammoGoldMat);
      g.add(ammoM, ringM);
    }
    return g;
  };

  // Place 12 permanent respawning Health & Armor pickups around the city
  const staticPickupSpecs: Array<{ x: number; z: number; kind: PickupKind }> = [
    { x: 6.1, z: 38.0, kind: 'health' },
    { x: -4.2, z: 36.0, kind: 'armor' },
    { x: 7.8, z: 16.0, kind: 'health' },
    { x: 7.8, z: 6.0, kind: 'armor' },
    { x: -24.0, z: 22.0, kind: 'health' },
    { x: -27.0, z: 12.0, kind: 'armor' },
    { x: -4.2, z: -12.0, kind: 'health' },
    { x: 6.1, z: -22.0, kind: 'armor' },
    { x: -44.0, z: 6.0, kind: 'health' },
    { x: -44.0, z: -14.0, kind: 'armor' },
    { x: -24.0, z: -36.0, kind: 'health' },
    { x: 6.1, z: -48.0, kind: 'armor' },
  ];

  for (const sp of staticPickupSpecs) {
    const gy = collisions.groundHeightAt(sp.x, sp.z);
    const pg = buildPickupMeshGroup(sp.kind);
    pg.position.set(sp.x, gy, sp.z);
    pickupsGroup.add(pg);
    pickups.push({
      group: pg,
      kind: sp.kind,
      x: sp.x,
      y: gy,
      z: sp.z,
      active: true,
      isTemporaryDrop: false,
      respawnOrExpireTimer: 0,
    });
  }

  const spawnDroppedPickup = (
    x: number,
    y: number,
    z: number,
    kind: PickupKind
  ) => {
    // Reuse an inactive temporary drop slot if available (zero unbounded growth)
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (p.isTemporaryDrop && !p.active) {
        if (p.group.parent) p.group.parent.remove(p.group);
        const pg = buildPickupMeshGroup(kind);
        pg.position.set(x, y, z);
        pickupsGroup.add(pg);
        p.group = pg;
        p.kind = kind;
        p.x = x;
        p.y = y;
        p.z = z;
        p.active = true;
        p.respawnOrExpireTimer = 35.0;
        return;
      }
    }

    if (pickups.length >= 28) return; // Cap total pickups
    const pg = buildPickupMeshGroup(kind);
    pg.position.set(x, y, z);
    pickupsGroup.add(pg);
    pickups.push({
      group: pg,
      kind,
      x,
      y,
      z,
      active: true,
      isTemporaryDrop: true,
      respawnOrExpireTimer: 35.0,
    });
  };

  const syncHUDVisuals = () => {
    const hpInt = Math.ceil(health);
    const arInt = Math.ceil(armor);
    healthValEl.textContent = String(hpInt);
    armorValEl.textContent = String(arInt);

    healthFill.style.width = `${Math.max(0, Math.min(100, (health / maxHealth) * 100))}%`;
    healthGhostFill.style.width = `${Math.max(0, Math.min(100, (trailingHealth / maxHealth) * 100))}%`;
    armorFill.style.width = `${Math.max(0, Math.min(100, (armor / maxArmor) * 100))}%`;

    // Color shift at low health
    const hpColor =
      health <= 28 ? '#f43f5e' : health <= 55 ? '#f59e0b' : '#10b981';
    healthFill.style.backgroundColor = hpColor;
    healthValEl.style.color = hpColor;

    const isRegen = !dead && timeSinceLastDamage >= 8.0 && health < maxHealth;
    regenBadge.style.display = isRegen ? 'inline' : 'none';
  };

  const resetPlayerVitals = () => {
    health = maxHealth;
    trailingHealth = maxHealth;
    armor = 50;
    timeSinceLastDamage = 10.0;
    dead = false;
    deathSeqTimer = 0;
    respawnExecutedInSeq = false;
    invulnerableTimer = 1.5;
    damageFlashAlpha = 0;
    indicatorAlpha = 0;
    edgeFlashEl.style.opacity = '0';
    dirPivotEl.style.opacity = '0';
    deathOverlay.style.opacity = '0';
    deathOverlay.style.display = 'none';
    syncHUDVisuals();
  };

  const applyDamage = (
    rawAmount: number,
    attackerWorldX?: number,
    attackerWorldZ?: number
  ): boolean => {
    if (dead || invulnerableTimer > 0 || rawAmount <= 0) return dead;

    const split = computeArmorHealthDamageSplit(rawAmount, health, armor);
    health = split.newHealth;
    armor = split.newArmor;
    timeSinceLastDamage = 0;

    damageFlashAlpha = Math.min(0.88, Math.max(damageFlashAlpha, 0.36 + rawAmount / 42));
    edgeFlashEl.style.opacity = damageFlashAlpha.toFixed(2);

    if (attackerWorldX !== undefined && attackerWorldZ !== undefined) {
      lastAttackerX = attackerWorldX;
      lastAttackerZ = attackerWorldZ;
      hasAttackerSource = true;
      indicatorAlpha = 0.95;
    }

    if (health <= 0) {
      health = 0;
      dead = true;
      deathSeqTimer = 0;
      respawnExecutedInSeq = false;
      deathOverlay.style.display = 'flex';
    }

    syncHUDVisuals();
    return dead;
  };

  const heal = (amount: number) => {
    if (dead || amount <= 0) return;
    health = Math.min(maxHealth, health + amount);
    trailingHealth = Math.max(trailingHealth, health);
    syncHUDVisuals();
  };

  const addArmor = (amount: number) => {
    if (dead || amount <= 0) return;
    armor = Math.min(maxArmor, armor + amount);
    syncHUDVisuals();
  };

  const update = (
    ctxOrDelta: PlayerHealthUpdateContext | number,
    playerArg?: PlayerState,
    hudEnabledArg?: boolean,
    isCinematicArg?: boolean,
    isPhotoModeArg?: boolean,
    onRespawnResetWorldArg?: () => void,
    onAmmoPickupCollectedArg?: () => void
  ) => {
    const ctx: PlayerHealthUpdateContext =
      typeof ctxOrDelta === 'number'
        ? {
            delta: ctxOrDelta,
            player: playerArg!,
            hudEnabled: hudEnabledArg ?? true,
            isCinematic: isCinematicArg ?? false,
            isPhotoMode: isPhotoModeArg ?? false,
            onRespawnResetWorld: onRespawnResetWorldArg,
            onAmmoPickupCollected: onAmmoPickupCollectedArg,
          }
        : ctxOrDelta;

    const dt = Math.min(Math.max(ctx.delta, 0.001), 0.1);

    // 1. Visibility of HUD
    const showHUD = ctx.hudEnabled && !ctx.isCinematic && !ctx.isPhotoMode;
    hud.style.display = showHUD ? 'flex' : 'none';
    damageOverlay.style.display =
      !ctx.isCinematic && !ctx.isPhotoMode ? 'block' : 'none';

    if (invulnerableTimer > 0) {
      invulnerableTimer = Math.max(0, invulnerableTimer - dt);
    }

    // 2. Trailing health ghost bar smoothing
    if (trailingHealth > health) {
      trailingHealth = Math.max(health, trailingHealth - 28 * dt);
    } else {
      trailingHealth = health;
    }

    // 3. Decay red screen-edge flash & directional damage indicator
    if (damageFlashAlpha > 0) {
      // Keep subtle low-HP pulse if health is critically low (< 25)
      const minPulse =
        !dead && health > 0 && health < 25
          ? 0.18 + Math.sin(performance.now() * 0.007) * 0.08
          : 0;
      damageFlashAlpha = Math.max(minPulse, damageFlashAlpha - dt * 1.45);
      edgeFlashEl.style.opacity = damageFlashAlpha.toFixed(2);
    }

    if (indicatorAlpha > 0 && hasAttackerSource) {
      indicatorAlpha = Math.max(0, indicatorAlpha - dt * 0.85);
      const angleDeg = computeDirectionalDamageAngleDeg(
        ctx.player.position.x,
        ctx.player.position.z,
        ctx.player.yaw,
        lastAttackerX,
        lastAttackerZ
      );
      dirPivotEl.style.transform = `translate(-50%, -50%) rotate(${angleDeg.toFixed(1)}deg)`;
      dirPivotEl.style.opacity = indicatorAlpha.toFixed(2);
    } else if (indicatorAlpha <= 0) {
      dirPivotEl.style.opacity = '0';
    }

    // 4. Pickup toast timer
    if (pickupToastTimer > 0) {
      pickupToastTimer = Math.max(0, pickupToastTimer - dt);
      toastEl.style.display = pickupToastTimer > 0 ? 'block' : 'none';
      toastEl.textContent = pickupToastText;
    }

    // 5. Death ("Down but not out") fade-to-black & respawn sequence
    if (dead) {
      deathSeqTimer += dt;
      deathOverlay.style.display = 'flex';

      if (deathSeqTimer < 0.65) {
        // Fade to black
        const alpha = Math.min(1, deathSeqTimer / 0.65);
        deathOverlay.style.opacity = alpha.toFixed(2);
      } else if (deathSeqTimer < 1.85) {
        deathOverlay.style.opacity = '1';
        if (!respawnExecutedInSeq && deathSeqTimer >= 1.25) {
          respawnExecutedInSeq = true;
          respawnCount++;
          // Respawn player at the starting Ocean Drive boulevard
          const spawnX = layout.coastalRoadX + layout.roadWidth / 2 - 0.9; // 6.1
          const spawnZ = 55;
          const spawnY = collisions.groundHeightAt(spawnX, spawnZ);
          ctx.player.position.set(spawnX, spawnY, spawnZ);
          ctx.player.velocity.set(0, 0, 0);
          ctx.player.yaw = 0.18;
          ctx.player.pitch = 0.05;
          health = maxHealth;
          trailingHealth = maxHealth;
          armor = 50;
          timeSinceLastDamage = 10.0;
          damageFlashAlpha = 0;
          indicatorAlpha = 0;
          edgeFlashEl.style.opacity = '0';
          dirPivotEl.style.opacity = '0';

          if (ctx.onRespawnResetWorld) {
            ctx.onRespawnResetWorld();
          }
        }
      } else if (deathSeqTimer < 2.45) {
        const fadeOut = 1 - (deathSeqTimer - 1.85) / 0.6;
        deathOverlay.style.opacity = Math.max(0, fadeOut).toFixed(2);
      } else {
        dead = false;
        deathSeqTimer = 0;
        respawnExecutedInSeq = false;
        invulnerableTimer = 1.5;
        deathOverlay.style.opacity = '0';
        deathOverlay.style.display = 'none';
      }

      syncHUDVisuals();
      return;
    }

    // 6. Slow Health Regeneration after 8 seconds without damage
    timeSinceLastDamage += dt;
    if (timeSinceLastDamage >= 8.0 && health < maxHealth) {
      health = Math.min(maxHealth, health + 10.0 * dt);
    }

    // 7. Update & Check Health / Armor / Dropped Ammo Pickups
    const px = ctx.player.position.x;
    const pz = ctx.player.position.z;

    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (!p.active) {
        if (!p.isTemporaryDrop) {
          p.respawnOrExpireTimer -= dt;
          if (p.respawnOrExpireTimer <= 0) {
            p.active = true;
            p.group.visible = true;
          }
        }
        continue;
      }

      p.group.rotation.y += dt * 1.4;

      if (p.isTemporaryDrop) {
        p.respawnOrExpireTimer -= dt;
        if (p.respawnOrExpireTimer <= 0) {
          p.active = false;
          p.group.visible = false;
          continue;
        }
      }

      const dx = p.x - px;
      const dz = p.z - pz;
      if (dx * dx + dz * dz < 4.2) {
        let collected = false;
        if (p.kind === 'health' && health < maxHealth) {
          heal(35);
          pickupToastText = '+35 HEALTH RESTORED';
          collected = true;
        } else if (p.kind === 'armor' && armor < maxArmor) {
          addArmor(40);
          pickupToastText = '+40 ARMOR EQUIPPED';
          collected = true;
        } else if (p.kind === 'ammo' && ctx.onAmmoPickupCollected) {
          ctx.onAmmoPickupCollected();
          pickupToastText = '+AMMO DROP COLLECTED';
          collected = true;
        }

        if (collected) {
          p.active = false;
          p.group.visible = false;
          p.respawnOrExpireTimer = p.isTemporaryDrop ? 0 : 25.0;
          pickupToastTimer = 2.2;
          if (ctx.onPlayPickupSound) {
            ctx.onPlayPickupSound();
          }
        }
      }
    }

    syncHUDVisuals();
  };

  syncHUDVisuals();

  return {
    hudElement: hud,
    damageOverlayElement: damageOverlay,
    deathOverlayElement: deathOverlay,
    pickupsGroup,
    getState: () => ({
      health,
      maxHealth,
      armor,
      maxArmor,
      isDead: dead,
      damageFlashAlpha,
      indicatorAlpha,
      respawnCount,
    }),
    getHealth: () => health,
    getMaxHealth: () => maxHealth,
    getArmor: () => armor,
    getMaxArmor: () => maxArmor,
    getTimeSinceLastDamage: () => timeSinceLastDamage,
    isDead: () => dead,
    isRegenerating: () =>
      !dead && timeSinceLastDamage >= HEALTH_REGEN_DELAY_SECONDS && health < maxHealth,
    setHealth: (hp: number) => {
      health = Math.max(0, Math.min(maxHealth, hp));
      trailingHealth = health;
      if (health <= 0 && !dead) {
        dead = true;
        deathSeqTimer = 0;
        respawnExecutedInSeq = false;
        deathOverlay.style.display = 'flex';
      }
      syncHUDVisuals();
    },
    setArmor: (ar: number) => {
      armor = Math.max(0, Math.min(maxArmor, ar));
      syncHUDVisuals();
    },
    applyDamage,
    heal,
    addArmor,
    spawnDroppedPickup,
    resetPlayerVitals,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      if (container && hud.parentNode === container) container.removeChild(hud);
      if (container && damageOverlay.parentNode === container)
        container.removeChild(damageOverlay);
      if (container && deathOverlay.parentNode === container)
        container.removeChild(deathOverlay);
      if (pickupsGroup.parent) pickupsGroup.parent.remove(pickupsGroup);
    },
  };
}
