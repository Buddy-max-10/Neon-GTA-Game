/**
 * Complete Weapon System for Neon Coast (`createWeaponSystem`, `updateWeapons`).
 * - 4 generic weapons: Pistol (1), SMG (2), Shotgun (3), Assault Rifle (4)
 * - Detailed multi-part dark-metal PBR 3D models (barrel, slide, receiver, grip,
 *   detachable magazine, pump forend, sights, stock, muzzle flash) with optional
 *   CC0 glTF model loading via GLTFLoader and automatic procedural fallback.
 * - Semi-auto (Pistol), Full-auto (SMG, Assault Rifle), and Multi-pellet Pump-Action (Shotgun)
 * - Right-mouse Aim Down Sights (FOV zoom, center alignment, tighter spread)
 * - Sprint-fire accuracy penalty when holding Shift while shooting
 * - Recoil that climbs and recovers, walking weapon sway, magazine drop/insert reload animation,
 *   muzzle flash + dynamic PointLight, and wall-proximity pullback to prevent wall/camera clipping
 * - Hitscan raycasting with bullet spread, aim assist option, tracer on every 3rd bullet,
 *   surface-specific impacts (concrete dust, metal/car sparks, wood splinters, 20s decals),
 *   pooled bouncing shell casings (max 40), and city ammo pickup crates.
 */

import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';
import { CollisionWorld } from './setupCollisions';
import { PlayerState } from './playerController';
import {
  ImpactSurfaceType,
  WeaponAudioBundle,
  WeaponId,
} from './createWeaponAudio';
import { CrosshairBundle } from './createCrosshair';
import { AmmoHUDBundle } from './createAmmoHUD';
import { HitEffectsBundle } from './createHitEffects';
import { loadCachedGLTF } from './gltfModelLoader';

export interface WeaponSpec {
  id: WeaponId;
  slot: number; // 1..4
  name: string;
  automatic: boolean;
  fireInterval: number; // seconds between shots (includes pump delay for shotgun)
  pellets: number;
  magazineSize: number;
  initialReserve: number;
  maxReserve: number;
  reloadDuration: number; // seconds
  baseSpread: number; // radians
  adsSpread: number; // radians
  moveSpreadBonus: number; // radians at full walk speed
  sprintSpreadPenalty: number; // extra radians when holding Shift while shooting
  recoilPitchPerShot: number; // radians vertical climb
  recoilYawPerShot: number; // radians max horizontal jitter
  recoilKickZ: number; // viewmodel kickback meters
  adsFov: number; // camera FOV when aiming down sights
  maxRange: number;
  damage: number; // base damage per bullet / pellet
}

export const WEAPON_Order: WeaponId[] = [
  'pistol',
  'smg',
  'shotgun',
  'assault_rifle',
];

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol',
    slot: 1,
    name: 'Pistol',
    automatic: false,
    fireInterval: 0.17,
    pellets: 1,
    magazineSize: 12,
    initialReserve: 72,
    maxReserve: 120,
    reloadDuration: 1.25,
    baseSpread: 0.009,
    adsSpread: 0.0025,
    moveSpreadBonus: 0.014,
    sprintSpreadPenalty: 0.032,
    recoilPitchPerShot: 0.022,
    recoilYawPerShot: 0.005,
    recoilKickZ: 0.042,
    adsFov: 42,
    maxRange: 140,
    damage: 24,
  },
  smg: {
    id: 'smg',
    slot: 2,
    name: 'SMG',
    automatic: true,
    fireInterval: 0.078,
    pellets: 1,
    magazineSize: 32,
    initialReserve: 160,
    maxReserve: 256,
    reloadDuration: 1.5,
    baseSpread: 0.022,
    adsSpread: 0.0085,
    moveSpreadBonus: 0.018,
    sprintSpreadPenalty: 0.038,
    recoilPitchPerShot: 0.013,
    recoilYawPerShot: 0.007,
    recoilKickZ: 0.026,
    adsFov: 43,
    maxRange: 115,
    damage: 18,
  },
  shotgun: {
    id: 'shotgun',
    slot: 3,
    name: 'Shotgun',
    automatic: false,
    fireInterval: 0.78, // Pump delay
    pellets: 8,
    magazineSize: 8,
    initialReserve: 40,
    maxReserve: 64,
    reloadDuration: 1.9,
    baseSpread: 0.056,
    adsSpread: 0.036,
    moveSpreadBonus: 0.02,
    sprintSpreadPenalty: 0.042,
    recoilPitchPerShot: 0.054,
    recoilYawPerShot: 0.012,
    recoilKickZ: 0.075,
    adsFov: 44,
    maxRange: 75,
    damage: 14,
  },
  assault_rifle: {
    id: 'assault_rifle',
    slot: 4,
    name: 'Assault Rifle',
    automatic: true,
    fireInterval: 0.105,
    pellets: 1,
    magazineSize: 30,
    initialReserve: 120,
    maxReserve: 210,
    reloadDuration: 1.7,
    baseSpread: 0.014,
    adsSpread: 0.0038,
    moveSpreadBonus: 0.02,
    sprintSpreadPenalty: 0.042,
    recoilPitchPerShot: 0.02,
    recoilYawPerShot: 0.006,
    recoilKickZ: 0.036,
    adsFov: 38,
    maxRange: 185,
    damage: 28,
  },
};

/**
 * Pure calculation of effective bullet spread angle in radians.
 * Tightens when Aiming Down Sights (ADS), widens with movement speed,
 * applies sprint-fire penalty when holding Shift, and includes accumulated firing bloom.
 */
export function computeEffectiveSpread(
  spec: WeaponSpec,
  isADS: boolean,
  horizSpeed: number,
  isSprinting: boolean,
  firingBloom: number
): number {
  const base = isADS ? spec.adsSpread : spec.baseSpread;
  const speedRatio = Math.min(1.5, Math.max(0, horizSpeed) / 4.0);
  const moveAdd = spec.moveSpreadBonus * speedRatio * (isADS ? 0.55 : 1.0);
  const sprintAdd = isSprinting ? spec.sprintSpreadPenalty : 0;
  return base + moveAdd + sprintAdd + firingBloom * (isADS ? 0.5 : 1.0);
}

export interface HitTargetClassification {
  surface: ImpactSurfaceType;
  isActorOrVehicleHit: boolean;
  isHeadshot: boolean;
}

/**
 * Pure classification of a raycast intersection object into surface category
 * ('concrete' | 'metal' | 'wood' | 'car') and hit-marker category (normal hit vs headshot).
 */
export function classifyHitTarget(
  object: THREE.Object3D | null,
  hitPointY: number,
  groundY: number
): HitTargetClassification {
  let cur: THREE.Object3D | null = object;
  while (cur) {
    const name = cur.name || '';
    if (name === 'NeonCoastPedestriansLayer') {
      const relHeight = hitPointY - groundY;
      return {
        surface: 'concrete',
        isActorOrVehicleHit: true,
        isHeadshot: relHeight >= 1.32,
      };
    }
    if (
      name === 'NeonCoastTrafficLayer' ||
      name === 'NeonCoastDrivableCars' ||
      name === 'FerrariGLTFVisual'
    ) {
      const relHeight = hitPointY - groundY;
      return {
        surface: 'car',
        isActorOrVehicleHit: true,
        isHeadshot: relHeight >= 0.62 && relHeight <= 1.15,
      };
    }
    if (name === 'NeonCoastPalmTreesLayer') {
      return {
        surface: 'wood',
        isActorOrVehicleHit: false,
        isHeadshot: false,
      };
    }
    if (name === 'NeonCoastStreetLightsLayer') {
      return {
        surface: 'metal',
        isActorOrVehicleHit: false,
        isHeadshot: false,
      };
    }
    cur = cur.parent;
  }

  return {
    surface: 'concrete',
    isActorOrVehicleHit: false,
    isHeadshot: false,
  };
}

interface WeaponModelParts {
  root: THREE.Group;
  slideGroup: THREE.Group;
  magazineGroup: THREE.Group;
  pumpGroup: THREE.Group;
  muzzleTipLocal: THREE.Vector3;
  ejectPortLocal: THREE.Vector3;
  muzzleFlashGroup: THREE.Group;
}

interface AmmoCrateInstance {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnTimer: number;
}

export interface WeaponSystemBundle {
  viewmodelRoot: THREE.Group;
  cratesGroup: THREE.Group;
  getCurrentWeaponId: () => WeaponId;
  getCurrentWeaponSpec: () => WeaponSpec;
  getAmmoState: (weaponId?: WeaponId) => { magazine: number; reserve: number };
  isHolstered: () => boolean;
  isReloading: () => boolean;
  isAimingDownSights: () => boolean;
  getTotalShotsFired: () => number;
  switchWeapon: (slotOrId: number | WeaponId) => void;
  cycleWeapon: (direction: 1 | -1) => void;
  toggleHolster: (force?: boolean) => boolean;
  startReload: () => boolean;
  setTriggerHeld: (held: boolean) => void;
  fireSingleTriggerPull: () => void;
  setAimDownSights: (ads: boolean) => void;
  setInfiniteAmmo: (enabled: boolean) => void;
  setRecoilStrength: (strength: number) => void;
  setAimAssist: (enabled: boolean) => void;
  refillAllAmmo: () => void;
  tryLoadCustomWeaponGLTF: (weaponId: WeaponId, url: string) => Promise<boolean>;
  dispose: () => void;
}

export interface WeaponUpdateContext {
  player: PlayerState;
  camera: THREE.PerspectiveCamera;
  collisions: CollisionWorld;
  raycastTargets: THREE.Object3D[];
  pedestrianCenterGetter?: () => Array<{ x: number; y: number; z: number }>;
  vehicleCenterGetter?: () => Array<{ x: number; y: number; z: number }>;
  enemyHitTargetGetter?: () => Array<{
    id: number;
    x: number;
    y: number;
    z: number;
    height: number;
    radius: number;
  }>;
  coverBoxGetter?: () => Array<{
    minX: number;
    minY: number;
    minZ: number;
    maxX: number;
    maxY: number;
    maxZ: number;
    surface: 'metal' | 'concrete' | 'wood';
  }>;
  onEnemyHit?: (
    enemyId: number,
    baseDamage: number,
    isHeadshot: boolean,
    attackerX: number,
    attackerZ: number
  ) => void;
  onPlayerShotFired?: (originX: number, originZ: number) => void;
  onVehicleHit?: (hitX: number, hitZ: number) => void;
  playerIsDead?: boolean;
  pressedKeys: Set<string>;
  isDriving: boolean;
  isCinematic: boolean;
  isPhotoMode: boolean;
  hudEnabled: boolean;
  delta: number;
}

const _aabbHitNormal = new THREE.Vector3();

/**
 * Fast, zero-allocation 3D ray vs Axis-Aligned Bounding Box (AABB) intersection.
 * Returns hit distance `t` in [minT, maxT] and writes outward surface normal to `outNormal`,
 * or returns -1 if no hit.
 */
function intersectRayAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  minT: number,
  maxT: number,
  outNormal: THREE.Vector3
): number {
  let tNear = minT;
  let tFar = maxT;
  let hitAxis = -1;
  let hitSign = 0;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return -1;
  } else {
    const invD = 1 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tNear) {
      tNear = t1;
      hitAxis = 0;
      hitSign = s;
    }
    if (t2 < tFar) tFar = t2;
    if (tNear > tFar) return -1;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return -1;
  } else {
    const invD = 1 / dy;
    let t1 = (minY - oy) * invD;
    let t2 = (maxY - oy) * invD;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tNear) {
      tNear = t1;
      hitAxis = 1;
      hitSign = s;
    }
    if (t2 < tFar) tFar = t2;
    if (tNear > tFar) return -1;
  }

  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return -1;
  } else {
    const invD = 1 / dz;
    let t1 = (minZ - oz) * invD;
    let t2 = (maxZ - oz) * invD;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tNear) {
      tNear = t1;
      hitAxis = 2;
      hitSign = s;
    }
    if (t2 < tFar) tFar = t2;
    if (tNear > tFar) return -1;
  }

  if (hitAxis === -1) return -1;
  outNormal.set(
    hitAxis === 0 ? hitSign : 0,
    hitAxis === 1 ? hitSign : 0,
    hitAxis === 2 ? hitSign : 0
  );
  return tNear;
}

// Pre-allocated math helpers for zero per-frame GC allocations
const _raycaster = new THREE.Raycaster();
const _camPos = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _shotDir = new THREE.Vector3();
const _muzzleWorld = new THREE.Vector3();
const _ejectWorld = new THREE.Vector3();
const _hitPoint = new THREE.Vector3();
const _hitNormal = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _camQuat = new THREE.Quaternion();
const _localOffset = new THREE.Vector3();
const _localEuler = new THREE.Euler();
const _localQuat = new THREE.Quaternion();
const _wallCheckXZ = { x: 0, z: 0 };

/**
 * Builds detailed multi-part procedural 3D weapon models (8–11 parts per weapon:
 * barrel, slide/bolt, receiver, grip, detachable magazine, pump forend, front/rear sights,
 * trigger guard, stock, and star muzzle flash) with dark metal PBR materials.
 */
function buildDetailedWeaponModels(
  disposables: Array<{ dispose: () => void }>
): Record<WeaponId, WeaponModelParts> {
  // Shared Dark Metal & Polymer PBR Materials
  const gunmetalMat = new THREE.MeshPhysicalMaterial({
    color: 0x353c48,
    metalness: 0.86,
    roughness: 0.22,
    clearcoat: 0.4,
    clearcoatRoughness: 0.18,
  });

  const bluedSteelMat = new THREE.MeshPhysicalMaterial({
    color: 0x232832,
    metalness: 0.9,
    roughness: 0.18,
    clearcoat: 0.48,
    clearcoatRoughness: 0.14,
  });

  const mattePolymerMat = new THREE.MeshStandardMaterial({
    color: 0x14161a,
    metalness: 0.12,
    roughness: 0.78,
  });

  const warmWalnutStockMat = new THREE.MeshStandardMaterial({
    color: 0x4b3121,
    metalness: 0.08,
    roughness: 0.62,
  });

  const chromeBoltMat = new THREE.MeshPhysicalMaterial({
    color: 0xb8c0cc,
    metalness: 0.95,
    roughness: 0.14,
  });

  const sightGlowMat = new THREE.MeshBasicMaterial({
    color: 0x00f5d4,
    toneMapped: false,
  });

  const flashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.8, 1.35, 0.55),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  disposables.push(
    gunmetalMat,
    bluedSteelMat,
    mattePolymerMat,
    warmWalnutStockMat,
    chromeBoltMat,
    sightGlowMat,
    flashMat
  );

  const createMuzzleFlashGroup = (tipZ: number, tipY: number) => {
    const fg = new THREE.Group();
    fg.position.set(0, tipY, tipZ);
    fg.visible = false;

    const planeGeo1 = new THREE.PlaneGeometry(0.14, 0.14);
    const planeGeo2 = new THREE.PlaneGeometry(0.14, 0.14);
    planeGeo2.rotateZ(Math.PI / 4);
    const coneGeo = new THREE.ConeGeometry(0.045, 0.16, 6);
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.translate(0, 0, -0.08);

    disposables.push(planeGeo1, planeGeo2, coneGeo);

    const m1 = new THREE.Mesh(planeGeo1, flashMat);
    const m2 = new THREE.Mesh(planeGeo2, flashMat);
    const m3 = new THREE.Mesh(coneGeo, flashMat);
    fg.add(m1, m2, m3);
    return fg;
  };

  // ---------------------------------------------------------------------------
  // 1. PISTOL (Semi-auto tactical sidearm: polymer frame with accessory rail,
  //    serrated dark-steel slide, open ejection port with chrome barrel hood,
  //    backward-raked ergonomic grip, trigger guard + trigger, open U-notch sights)
  // ---------------------------------------------------------------------------
  const buildPistol = (): WeaponModelParts => {
    const root = new THREE.Group();
    root.name = 'Weapon_Pistol';

    // Lower polymer frame + dust cover accessory rail
    const frameGeo = new THREE.BoxGeometry(0.03, 0.022, 0.185);
    frameGeo.translate(0, 0.006, -0.022);
    const frameMesh = new THREE.Mesh(frameGeo, mattePolymerMat);

    // Under-barrel tactical rail module + lens for unmistakable side/front handgun silhouette
    const railModGeo = new THREE.BoxGeometry(0.026, 0.018, 0.056);
    railModGeo.translate(0, -0.009, -0.078);
    const railModMesh = new THREE.Mesh(railModGeo, gunmetalMat);
    const railLensGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.012, 10);
    railLensGeo.rotateX(Math.PI / 2);
    railLensGeo.translate(0, -0.009, -0.108);
    const railLensMesh = new THREE.Mesh(railLensGeo, chromeBoltMat);

    // Chrome barrel & chamber hood visible through open ejection port + protruding threaded muzzle crown
    const barrelGeo = new THREE.CylinderGeometry(0.0078, 0.0078, 0.222, 12);
    barrelGeo.rotateX(Math.PI / 2);
    barrelGeo.translate(0, 0.026, -0.038);
    const barrelMesh = new THREE.Mesh(barrelGeo, chromeBoltMat);

    const muzzleCrownGeo = new THREE.CylinderGeometry(0.0095, 0.0095, 0.022, 12);
    muzzleCrownGeo.rotateX(Math.PI / 2);
    muzzleCrownGeo.translate(0, 0.026, -0.126);
    const muzzleCrownMesh = new THREE.Mesh(muzzleCrownGeo, gunmetalMat);

    // Backward-raked ergonomic textured pistol grip
    const gripGeo = new THREE.BoxGeometry(0.029, 0.105, 0.044);
    gripGeo.rotateX(-0.24);
    gripGeo.translate(0, -0.048, 0.058);
    const gripMesh = new THREE.Mesh(gripGeo, mattePolymerMat);

    // Trigger guard loop + curved trigger
    const guardBottomGeo = new THREE.BoxGeometry(0.01, 0.006, 0.046);
    guardBottomGeo.translate(0, -0.026, 0.004);
    const guardFrontGeo = new THREE.BoxGeometry(0.01, 0.024, 0.007);
    guardFrontGeo.translate(0, -0.014, -0.016);
    const triggerGeo = new THREE.BoxGeometry(0.006, 0.018, 0.008);
    triggerGeo.rotateX(0.3);
    triggerGeo.translate(0, -0.01, 0.012);
    const guardBottomMesh = new THREE.Mesh(guardBottomGeo, mattePolymerMat);
    const guardFrontMesh = new THREE.Mesh(guardFrontGeo, mattePolymerMat);
    const triggerMesh = new THREE.Mesh(triggerGeo, chromeBoltMat);

    // Articulated Dark-Metal Slide + Ejection Port Cutout + Serrations + Open U-Notch Iron Sights
    const slideGroup = new THREE.Group();
    const slideGeo = new THREE.BoxGeometry(0.032, 0.026, 0.19);
    slideGeo.translate(0, 0.027, -0.02);
    const slideMesh = new THREE.Mesh(slideGeo, bluedSteelMat);

    // Visible chrome chamber block in ejection port window + rear slide serration bar
    const chamberPortGeo = new THREE.BoxGeometry(0.0335, 0.014, 0.036);
    chamberPortGeo.translate(0, 0.031, -0.006);
    const chamberPortMesh = new THREE.Mesh(chamberPortGeo, chromeBoltMat);

    const serrationBarGeo = new THREE.BoxGeometry(0.034, 0.018, 0.032);
    serrationBarGeo.translate(0, 0.027, 0.046);
    const serrationBarMesh = new THREE.Mesh(serrationBarGeo, gunmetalMat);

    // Open U-notch rear sight (left & right dark steel posts so you aim between them)
    const rearLeftGeo = new THREE.BoxGeometry(0.007, 0.007, 0.01);
    rearLeftGeo.translate(-0.007, 0.043, 0.064);
    const rearRightGeo = new THREE.BoxGeometry(0.007, 0.007, 0.01);
    rearRightGeo.translate(0.007, 0.043, 0.064);
    const rearLeftMesh = new THREE.Mesh(rearLeftGeo, gunmetalMat);
    const rearRightMesh = new THREE.Mesh(rearRightGeo, gunmetalMat);

    // Dark steel front sight blade + tiny tritium dot
    const frontBladeGeo = new THREE.BoxGeometry(0.004, 0.0075, 0.011);
    frontBladeGeo.translate(0, 0.043, -0.104);
    const frontBladeMesh = new THREE.Mesh(frontBladeGeo, gunmetalMat);

    const frontDotGeo = new THREE.SphereGeometry(0.0018, 6, 6);
    frontDotGeo.translate(0, 0.0445, -0.098);
    const frontDotMesh = new THREE.Mesh(frontDotGeo, sightGlowMat);

    slideGroup.add(
      slideMesh,
      chamberPortMesh,
      serrationBarMesh,
      rearLeftMesh,
      rearRightMesh,
      frontBladeMesh,
      frontDotMesh
    );

    // Detachable Magazine + Baseplate (drops and inserts during reload)
    const magazineGroup = new THREE.Group();
    const magGeo = new THREE.BoxGeometry(0.024, 0.102, 0.036);
    magGeo.rotateX(-0.24);
    magGeo.translate(0, -0.052, 0.058);
    const magBaseGeo = new THREE.BoxGeometry(0.031, 0.01, 0.048);
    magBaseGeo.translate(0, -0.102, 0.07);
    const magMesh = new THREE.Mesh(magGeo, gunmetalMat);
    const magBaseMesh = new THREE.Mesh(magBaseGeo, bluedSteelMat);
    magazineGroup.add(magMesh, magBaseMesh);

    const pumpGroup = new THREE.Group();
    const muzzleFlashGroup = createMuzzleFlashGroup(-0.145, 0.026);

    disposables.push(
      frameGeo,
      railModGeo,
      railLensGeo,
      barrelGeo,
      muzzleCrownGeo,
      gripGeo,
      guardBottomGeo,
      guardFrontGeo,
      triggerGeo,
      slideGeo,
      chamberPortGeo,
      serrationBarGeo,
      rearLeftGeo,
      rearRightGeo,
      frontBladeGeo,
      frontDotGeo,
      magGeo,
      magBaseGeo
    );

    root.add(
      frameMesh,
      railModMesh,
      railLensMesh,
      barrelMesh,
      muzzleCrownMesh,
      gripMesh,
      guardBottomMesh,
      guardFrontMesh,
      triggerMesh,
      slideGroup,
      magazineGroup,
      pumpGroup,
      muzzleFlashGroup
    );

    return {
      root,
      slideGroup,
      magazineGroup,
      pumpGroup,
      muzzleTipLocal: new THREE.Vector3(0, 0.026, -0.15),
      ejectPortLocal: new THREE.Vector3(0.022, 0.032, 0.008),
      muzzleFlashGroup,
    };
  };

  // ---------------------------------------------------------------------------
  // 2. SMG (Compact tactical submachine gun: upper/lower receiver, ventilated
  //    barrel shroud, vertical foregrip, stick magazine, folding stock, reflex sight)
  // ---------------------------------------------------------------------------
  const buildSMG = (): WeaponModelParts => {
    const root = new THREE.Group();
    root.name = 'Weapon_SMG';

    const receiverGeo = new THREE.BoxGeometry(0.038, 0.048, 0.25);
    receiverGeo.translate(0, 0.018, -0.025);
    const receiverMesh = new THREE.Mesh(receiverGeo, gunmetalMat);

    const shroudGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.13, 12);
    shroudGeo.rotateX(Math.PI / 2);
    shroudGeo.translate(0, 0.018, -0.21);
    const shroudMesh = new THREE.Mesh(shroudGeo, mattePolymerMat);

    const barrelGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.22, 12);
    barrelGeo.rotateX(Math.PI / 2);
    barrelGeo.translate(0, 0.018, -0.24);
    const barrelMesh = new THREE.Mesh(barrelGeo, bluedSteelMat);

    // Backward-raked rear pistol grip + forward vertical foregrip
    const gripGeo = new THREE.BoxGeometry(0.028, 0.095, 0.04);
    gripGeo.rotateX(-0.22);
    gripGeo.translate(0, -0.046, 0.065);
    const foregripGeo = new THREE.CylinderGeometry(0.012, 0.011, 0.075, 10);
    foregripGeo.translate(0, -0.038, -0.19);
    const gripMesh = new THREE.Mesh(gripGeo, mattePolymerMat);
    const foregripMesh = new THREE.Mesh(foregripGeo, mattePolymerMat);

    // Twin-strut tactical stock + buttpad
    const strutGeo = new THREE.BoxGeometry(0.028, 0.014, 0.15);
    strutGeo.translate(0, 0.018, 0.17);
    const buttpadGeo = new THREE.BoxGeometry(0.032, 0.075, 0.018);
    buttpadGeo.translate(0, 0.0, 0.245);
    const strutMesh = new THREE.Mesh(strutGeo, gunmetalMat);
    const buttpadMesh = new THREE.Mesh(buttpadGeo, mattePolymerMat);

    // Open-window reflex optic frame + tiny glowing reticle dot
    const opticBaseGeo = new THREE.BoxGeometry(0.026, 0.008, 0.052);
    opticBaseGeo.translate(0, 0.045, 0.015);
    const opticLeftGeo = new THREE.BoxGeometry(0.003, 0.022, 0.036);
    opticLeftGeo.translate(-0.012, 0.058, 0.015);
    const opticRightGeo = new THREE.BoxGeometry(0.003, 0.022, 0.036);
    opticRightGeo.translate(0.012, 0.058, 0.015);
    const opticTopGeo = new THREE.BoxGeometry(0.026, 0.003, 0.036);
    opticTopGeo.translate(0, 0.068, 0.015);
    const opticDotGeo = new THREE.SphereGeometry(0.0016, 6, 6);
    opticDotGeo.translate(0, 0.057, 0.015);

    const opticBaseMesh = new THREE.Mesh(opticBaseGeo, bluedSteelMat);
    const opticLeftMesh = new THREE.Mesh(opticLeftGeo, bluedSteelMat);
    const opticRightMesh = new THREE.Mesh(opticRightGeo, bluedSteelMat);
    const opticTopMesh = new THREE.Mesh(opticTopGeo, bluedSteelMat);
    const opticDotMesh = new THREE.Mesh(opticDotGeo, sightGlowMat);

    // Front iron sight post
    const frontPostGeo = new THREE.BoxGeometry(0.004, 0.016, 0.01);
    frontPostGeo.translate(0, 0.049, -0.14);
    const frontPostMesh = new THREE.Mesh(frontPostGeo, bluedSteelMat);

    // Articulated Bolt / Charging Handle
    const slideGroup = new THREE.Group();
    const boltGeo = new THREE.BoxGeometry(0.041, 0.016, 0.08);
    boltGeo.translate(0, 0.022, -0.02);
    const boltMesh = new THREE.Mesh(boltGeo, chromeBoltMat);
    slideGroup.add(boltMesh);

    // Extended Stick Magazine
    const magazineGroup = new THREE.Group();
    const magGeo = new THREE.BoxGeometry(0.022, 0.145, 0.032);
    magGeo.rotateX(0.12);
    magGeo.translate(0, -0.072, -0.075);
    const magMesh = new THREE.Mesh(magGeo, bluedSteelMat);
    magazineGroup.add(magMesh);

    const pumpGroup = new THREE.Group();
    const muzzleFlashGroup = createMuzzleFlashGroup(-0.34, 0.018);

    disposables.push(
      receiverGeo,
      shroudGeo,
      barrelGeo,
      gripGeo,
      foregripGeo,
      strutGeo,
      buttpadGeo,
      opticBaseGeo,
      opticLeftGeo,
      opticRightGeo,
      opticTopGeo,
      opticDotGeo,
      frontPostGeo,
      boltGeo,
      magGeo
    );

    root.add(
      receiverMesh,
      shroudMesh,
      barrelMesh,
      gripMesh,
      foregripMesh,
      strutMesh,
      buttpadMesh,
      opticBaseMesh,
      opticLeftMesh,
      opticRightMesh,
      opticTopMesh,
      opticDotMesh,
      frontPostMesh,
      slideGroup,
      magazineGroup,
      pumpGroup,
      muzzleFlashGroup
    );

    return {
      root,
      slideGroup,
      magazineGroup,
      pumpGroup,
      muzzleTipLocal: new THREE.Vector3(0, 0.018, -0.345),
      ejectPortLocal: new THREE.Vector3(0.024, 0.024, -0.02),
      muzzleFlashGroup,
    };
  };

  // ---------------------------------------------------------------------------
  // 3. SHOTGUN (Pump-action 12-gauge: steel receiver, over-under barrel & mag tube,
  //    ribbed walnut pump forend, angled walnut stock, ghost-ring & front bead sight)
  // ---------------------------------------------------------------------------
  const buildShotgun = (): WeaponModelParts => {
    const root = new THREE.Group();
    root.name = 'Weapon_Shotgun';

    const receiverGeo = new THREE.BoxGeometry(0.04, 0.052, 0.22);
    receiverGeo.translate(0, 0.014, 0.01);
    const receiverMesh = new THREE.Mesh(receiverGeo, gunmetalMat);

    const barrelGeo = new THREE.CylinderGeometry(0.0125, 0.0125, 0.48, 14);
    barrelGeo.rotateX(Math.PI / 2);
    barrelGeo.translate(0, 0.027, -0.32);
    const barrelMesh = new THREE.Mesh(barrelGeo, bluedSteelMat);

    const magTubeGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.42, 12);
    magTubeGeo.rotateX(Math.PI / 2);
    magTubeGeo.translate(0, 0.002, -0.29);
    const magTubeMesh = new THREE.Mesh(magTubeGeo, gunmetalMat);

    // Angled walnut shoulder stock + pistol grip wrist
    const stockGeo = new THREE.BoxGeometry(0.036, 0.058, 0.24);
    stockGeo.rotateX(-0.16);
    stockGeo.translate(0, -0.022, 0.21);
    const stockMesh = new THREE.Mesh(stockGeo, warmWalnutStockMat);

    // Ghost-ring rear sight posts + front tritium bead
    const rearLeftGeo = new THREE.BoxGeometry(0.005, 0.01, 0.01);
    rearLeftGeo.translate(-0.008, 0.044, 0.08);
    const rearRightGeo = new THREE.BoxGeometry(0.005, 0.01, 0.01);
    rearRightGeo.translate(0.008, 0.044, 0.08);
    const rearLeftMesh = new THREE.Mesh(rearLeftGeo, bluedSteelMat);
    const rearRightMesh = new THREE.Mesh(rearRightGeo, bluedSteelMat);

    const frontBaseGeo = new THREE.BoxGeometry(0.005, 0.008, 0.014);
    frontBaseGeo.translate(0, 0.042, -0.535);
    const frontBeadGeo = new THREE.SphereGeometry(0.0022, 6, 6);
    frontBeadGeo.translate(0, 0.047, -0.535);
    const frontBaseMesh = new THREE.Mesh(frontBaseGeo, bluedSteelMat);
    const frontBeadMesh = new THREE.Mesh(frontBeadGeo, sightGlowMat);

    // Chrome Ejection Bolt
    const slideGroup = new THREE.Group();
    const boltGeo = new THREE.BoxGeometry(0.042, 0.02, 0.08);
    boltGeo.translate(0, 0.02, 0.01);
    const boltMesh = new THREE.Mesh(boltGeo, chromeBoltMat);
    slideGroup.add(boltMesh);

    // Animated Pump Forend (slides back and forth during shotgun pump delay)
    const pumpGroup = new THREE.Group();
    const pumpGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.17, 12);
    pumpGeo.rotateX(Math.PI / 2);
    pumpGeo.translate(0, 0.002, -0.24);
    const pumpMesh = new THREE.Mesh(pumpGeo, warmWalnutStockMat);
    pumpGroup.add(pumpMesh);

    // Under-receiver shell carrier (animates during reload)
    const magazineGroup = new THREE.Group();
    const shellCarrierGeo = new THREE.BoxGeometry(0.028, 0.022, 0.085);
    shellCarrierGeo.translate(0, -0.016, 0.0);
    const shellCarrierMesh = new THREE.Mesh(shellCarrierGeo, chromeBoltMat);
    magazineGroup.add(shellCarrierMesh);

    const muzzleFlashGroup = createMuzzleFlashGroup(-0.56, 0.027);

    disposables.push(
      receiverGeo,
      barrelGeo,
      magTubeGeo,
      stockGeo,
      rearLeftGeo,
      rearRightGeo,
      frontBaseGeo,
      frontBeadGeo,
      boltGeo,
      pumpGeo,
      shellCarrierGeo
    );

    root.add(
      receiverMesh,
      barrelMesh,
      magTubeMesh,
      stockMesh,
      rearLeftMesh,
      rearRightMesh,
      frontBaseMesh,
      frontBeadMesh,
      slideGroup,
      pumpGroup,
      magazineGroup,
      muzzleFlashGroup
    );

    return {
      root,
      slideGroup,
      magazineGroup,
      pumpGroup,
      muzzleTipLocal: new THREE.Vector3(0, 0.027, -0.565),
      ejectPortLocal: new THREE.Vector3(0.025, 0.024, 0.015),
      muzzleFlashGroup,
    };
  };

  // ---------------------------------------------------------------------------
  // 4. ASSAULT RIFLE (Full-auto tactical carbine: upper/lower receiver, quad-rail
  //    handguard, barrel + flash hider, curved 30-rd magazine, telescopic stock,
  //    open-window holographic sight + A-frame front post)
  // ---------------------------------------------------------------------------
  const buildAssaultRifle = (): WeaponModelParts => {
    const root = new THREE.Group();
    root.name = 'Weapon_AssaultRifle';

    const receiverGeo = new THREE.BoxGeometry(0.04, 0.054, 0.24);
    receiverGeo.translate(0, 0.015, -0.01);
    const receiverMesh = new THREE.Mesh(receiverGeo, gunmetalMat);

    const handguardGeo = new THREE.BoxGeometry(0.036, 0.042, 0.22);
    handguardGeo.translate(0, 0.017, -0.24);
    const handguardMesh = new THREE.Mesh(handguardGeo, mattePolymerMat);

    const barrelGeo = new THREE.CylinderGeometry(0.0095, 0.0095, 0.27, 12);
    barrelGeo.rotateX(Math.PI / 2);
    barrelGeo.translate(0, 0.018, -0.4);
    const barrelMesh = new THREE.Mesh(barrelGeo, bluedSteelMat);

    const flashHiderGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.045, 10);
    flashHiderGeo.rotateX(Math.PI / 2);
    flashHiderGeo.translate(0, 0.018, -0.525);
    const flashHiderMesh = new THREE.Mesh(flashHiderGeo, gunmetalMat);

    // Backward-raked ergonomic pistol grip
    const gripGeo = new THREE.BoxGeometry(0.028, 0.098, 0.042);
    gripGeo.rotateX(-0.24);
    gripGeo.translate(0, -0.05, 0.068);
    const gripMesh = new THREE.Mesh(gripGeo, mattePolymerMat);

    // Telescopic buffer tube & tactical stock
    const stockGeo = new THREE.BoxGeometry(0.034, 0.058, 0.21);
    stockGeo.translate(0, 0.008, 0.215);
    const stockMesh = new THREE.Mesh(stockGeo, mattePolymerMat);

    // Open-window holographic sight housing + tiny glowing cyan dot
    const holoBaseGeo = new THREE.BoxGeometry(0.03, 0.009, 0.064);
    holoBaseGeo.translate(0, 0.045, 0.01);
    const holoLeftGeo = new THREE.BoxGeometry(0.0035, 0.024, 0.046);
    holoLeftGeo.translate(-0.0135, 0.059, 0.01);
    const holoRightGeo = new THREE.BoxGeometry(0.0035, 0.024, 0.046);
    holoRightGeo.translate(0.0135, 0.059, 0.01);
    const holoTopGeo = new THREE.BoxGeometry(0.03, 0.0035, 0.046);
    holoTopGeo.translate(0, 0.071, 0.01);
    const holoDotGeo = new THREE.SphereGeometry(0.0016, 6, 6);
    holoDotGeo.translate(0, 0.057, 0.01);

    const holoBaseMesh = new THREE.Mesh(holoBaseGeo, bluedSteelMat);
    const holoLeftMesh = new THREE.Mesh(holoLeftGeo, bluedSteelMat);
    const holoRightMesh = new THREE.Mesh(holoRightGeo, bluedSteelMat);
    const holoTopMesh = new THREE.Mesh(holoTopGeo, bluedSteelMat);
    const holoDotMesh = new THREE.Mesh(holoDotGeo, sightGlowMat);

    // Front A-frame iron sight post
    const frontSightGeo = new THREE.BoxGeometry(0.005, 0.024, 0.016);
    frontSightGeo.translate(0, 0.048, -0.32);
    const frontSightMesh = new THREE.Mesh(frontSightGeo, bluedSteelMat);

    // Articulated Bolt Carrier
    const slideGroup = new THREE.Group();
    const boltGeo = new THREE.BoxGeometry(0.043, 0.018, 0.09);
    boltGeo.translate(0, 0.022, -0.02);
    const boltMesh = new THREE.Mesh(boltGeo, chromeBoltMat);
    slideGroup.add(boltMesh);

    // Curved 30-Round Rifle Magazine (curves forward toward -Z)
    const magazineGroup = new THREE.Group();
    const magUpperGeo = new THREE.BoxGeometry(0.024, 0.082, 0.052);
    magUpperGeo.rotateX(0.12);
    magUpperGeo.translate(0, -0.052, -0.068);
    const magLowerGeo = new THREE.BoxGeometry(0.024, 0.082, 0.052);
    magLowerGeo.rotateX(0.28);
    magLowerGeo.translate(0, -0.118, -0.084);
    const magUpperMesh = new THREE.Mesh(magUpperGeo, bluedSteelMat);
    const magLowerMesh = new THREE.Mesh(magLowerGeo, bluedSteelMat);
    magazineGroup.add(magUpperMesh, magLowerMesh);

    const pumpGroup = new THREE.Group();
    const muzzleFlashGroup = createMuzzleFlashGroup(-0.55, 0.018);

    disposables.push(
      receiverGeo,
      handguardGeo,
      barrelGeo,
      flashHiderGeo,
      gripGeo,
      stockGeo,
      holoBaseGeo,
      holoLeftGeo,
      holoRightGeo,
      holoTopGeo,
      holoDotGeo,
      frontSightGeo,
      boltGeo,
      magUpperGeo,
      magLowerGeo
    );

    root.add(
      receiverMesh,
      handguardMesh,
      barrelMesh,
      flashHiderMesh,
      gripMesh,
      stockMesh,
      holoBaseMesh,
      holoLeftMesh,
      holoRightMesh,
      holoTopMesh,
      holoDotMesh,
      frontSightMesh,
      slideGroup,
      magazineGroup,
      pumpGroup,
      muzzleFlashGroup
    );

    return {
      root,
      slideGroup,
      magazineGroup,
      pumpGroup,
      muzzleTipLocal: new THREE.Vector3(0, 0.018, -0.55),
      ejectPortLocal: new THREE.Vector3(0.025, 0.024, -0.015),
      muzzleFlashGroup,
    };
  };

  return {
    pistol: buildPistol(),
    smg: buildSMG(),
    shotgun: buildShotgun(),
    assault_rifle: buildAssaultRifle(),
  };
}

/**
 * Builds 12 tactical ammo pickup crates around Neon Coast (along Ocean Drive sidewalks,
 * crosswalks, and downtown plazas).
 */
function buildAmmoPickupCrates(
  scene: THREE.Scene,
  layout: CityLayoutData,
  collisions: CollisionWorld,
  disposables: Array<{ dispose: () => void }>
): { cratesGroup: THREE.Group; crates: AmmoCrateInstance[] } {
  const cratesGroup = new THREE.Group();
  cratesGroup.name = 'NeonCoastAmmoCrates';

  const boxGeo = new THREE.BoxGeometry(0.68, 0.38, 0.44);
  boxGeo.translate(0, 0.19, 0);
  const lidGeo = new THREE.BoxGeometry(0.72, 0.07, 0.48);
  lidGeo.translate(0, 0.38, 0);
  const stripeGeo = new THREE.BoxGeometry(0.73, 0.06, 0.16);
  stripeGeo.translate(0, 0.22, 0);
  const ringGeo = new THREE.RingGeometry(0.46, 0.56, 20);
  ringGeo.rotateX(-Math.PI / 2);
  ringGeo.translate(0, 0.02, 0);

  const crateBodyMat = new THREE.MeshStandardMaterial({
    color: 0x263328,
    roughness: 0.65,
    metalness: 0.35,
  });
  const crateLidMat = new THREE.MeshStandardMaterial({
    color: 0x1a2026,
    roughness: 0.45,
    metalness: 0.6,
  });
  const stripeMat = new THREE.MeshBasicMaterial({
    color: 0x00f5d4,
    toneMapped: false,
  });

  disposables.push(
    boxGeo,
    lidGeo,
    stripeGeo,
    ringGeo,
    crateBodyMat,
    crateLidMat,
    stripeMat
  );

  const crateCoords: Array<[number, number]> = [
    [6.1, 46.0], // Directly ahead of player spawn on Ocean Drive promenade
    [6.1, 18.0],
    [6.1, -12.0],
    [6.1, -42.0],
    [-4.3, 48.0],
    [-4.3, 12.0],
    [-4.3, -24.0],
    [-26.0, 36.0],
    [-26.0, 0.0],
    [-26.0, -36.0],
    [-56.0, 20.0],
    [13.5, 28.0], // Beach strip ammo crate
  ];

  const crates: AmmoCrateInstance[] = crateCoords.map(([cx, cz]) => {
    const cy = collisions.groundHeightAt(cx, cz);
    const cg = new THREE.Group();
    cg.position.set(cx, cy, cz);

    const bodyM = new THREE.Mesh(boxGeo, crateBodyMat);
    bodyM.castShadow = true;
    bodyM.receiveShadow = true;
    const lidM = new THREE.Mesh(lidGeo, crateLidMat);
    lidM.castShadow = true;
    const stripeM = new THREE.Mesh(stripeGeo, stripeMat);
    const ringM = new THREE.Mesh(ringGeo, stripeMat);

    cg.add(bodyM, lidM, stripeM, ringM);
    cratesGroup.add(cg);

    return {
      group: cg,
      x: cx,
      y: cy,
      z: cz,
      active: true,
      respawnTimer: 0,
    };
  });

  scene.add(cratesGroup);
  return { cratesGroup, crates };
}

export function createWeaponSystem(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  layout: CityLayoutData,
  collisions: CollisionWorld
): WeaponSystemBundle {
  const disposables: Array<{ dispose: () => void }> = [];

  // Ensure camera near plane is close enough (0.08m) so viewmodel never clips near plane
  if (camera.near > 0.08) {
    camera.near = 0.08;
    camera.updateProjectionMatrix();
  }

  const viewmodelRoot = new THREE.Group();
  viewmodelRoot.name = 'NeonCoastWeaponViewmodel';
  viewmodelRoot.scale.setScalar(0.92);
  scene.add(viewmodelRoot);

  const weaponModels = buildDetailedWeaponModels(disposables);
  WEAPON_Order.forEach((id) => {
    weaponModels[id].root.visible = id === 'pistol';
    viewmodelRoot.add(weaponModels[id].root);
  });

  // Subtle local viewmodel rim/key light so the dark-metal gun surfaces have clear 3D shading gradients
  const viewmodelKeyLight = new THREE.PointLight(0xe2e8f0, 0.75, 1.35, 1.5);
  viewmodelKeyLight.position.set(-0.22, 0.18, -0.16);
  viewmodelRoot.add(viewmodelKeyLight);

  // Dynamic Muzzle Flash PointLight attached to viewmodelRoot
  const muzzleLight = new THREE.PointLight(0xffb84d, 0, 7.5, 2.0);
  muzzleLight.position.set(0, 0.04, -0.45);
  viewmodelRoot.add(muzzleLight);

  // Build 12 Ammo Pickup Crates around the city
  const { cratesGroup, crates } = buildAmmoPickupCrates(
    scene,
    layout,
    collisions,
    disposables
  );

  // Per-weapon ammo state
  const ammoStore: Record<WeaponId, { magazine: number; reserve: number }> = {
    pistol: {
      magazine: WEAPON_SPECS.pistol.magazineSize,
      reserve: WEAPON_SPECS.pistol.initialReserve,
    },
    smg: {
      magazine: WEAPON_SPECS.smg.magazineSize,
      reserve: WEAPON_SPECS.smg.initialReserve,
    },
    shotgun: {
      magazine: WEAPON_SPECS.shotgun.magazineSize,
      reserve: WEAPON_SPECS.shotgun.initialReserve,
    },
    assault_rifle: {
      magazine: WEAPON_SPECS.assault_rifle.magazineSize,
      reserve: WEAPON_SPECS.assault_rifle.initialReserve,
    },
  };

  let currentWeaponId: WeaponId = 'pistol';
  let holstered = false;
  let reloading = false;
  let reloadTimer = 0;
  let reloadStagePlayed = 0; // 0 = none, 1 = magOut, 2 = magIn, 3 = rack
  let fireCooldown = 0;
  let triggerHeld = false;
  let singleTriggerQueued = false;
  let aimingDownSights = false;
  let infiniteAmmo = false;
  let recoilStrength = 1.0;
  let aimAssist = true;
  let totalShotsFired = 0;
  let bulletTracerCounter = 0;
  let muzzleFlashTimer = 0;
  let pumpAnimTimer = 0;
  let pickupMessageTimer = 0;

  // Smooth kinematic states for sway, recoil climb/recovery, ADS blend, and equip transition
  let adsBlend = 0; // 0 = hip, 1 = ADS center
  let holsterBlend = 0; // 0 = drawn, 1 = lowered/holstered
  let recoilKickZ = 0;
  let recoilKickPitch = 0;
  let recoilAccumPitch = 0;
  let recoilAccumYaw = 0;
  let firingBloom = 0;
  let swayTime = 0;

  const resetWeaponAnimTransforms = (id: WeaponId) => {
    const parts = weaponModels[id];
    parts.slideGroup.position.set(0, 0, 0);
    parts.magazineGroup.position.set(0, 0, 0);
    parts.magazineGroup.visible = true;
    parts.pumpGroup.position.set(0, 0, 0);
    parts.muzzleFlashGroup.visible = false;
  };

  const switchWeapon = (slotOrId: number | WeaponId) => {
    let targetId: WeaponId = currentWeaponId;
    if (typeof slotOrId === 'number') {
      const idx = Math.max(0, Math.min(3, slotOrId - 1));
      targetId = WEAPON_Order[idx];
    } else {
      targetId = slotOrId;
    }

    if (targetId === currentWeaponId && !holstered) return;
    resetWeaponAnimTransforms(currentWeaponId);
    currentWeaponId = targetId;
    holstered = false;
    reloading = false;
    reloadTimer = 0;
    reloadStagePlayed = 0;
    fireCooldown = 0;
    holsterBlend = 0;

    WEAPON_Order.forEach((id) => {
      weaponModels[id].root.visible = id === currentWeaponId;
    });
  };

  const cycleWeapon = (direction: 1 | -1) => {
    const curIdx = WEAPON_Order.indexOf(currentWeaponId);
    const nextIdx =
      (curIdx + direction + WEAPON_Order.length) % WEAPON_Order.length;
    switchWeapon(WEAPON_Order[nextIdx]);
  };

  const toggleHolster = (force?: boolean): boolean => {
    const next = force !== undefined ? force : !holstered;
    holstered = next;
    if (holstered) {
      aimingDownSights = false;
      triggerHeld = false;
      reloading = false;
      resetWeaponAnimTransforms(currentWeaponId);
    }
    return holstered;
  };

  const startReload = (): boolean => {
    if (holstered || reloading) return false;
    const spec = WEAPON_SPECS[currentWeaponId];
    const store = ammoStore[currentWeaponId];
    if (store.magazine >= spec.magazineSize) return false;
    if (!infiniteAmmo && store.reserve <= 0) return false;

    reloading = true;
    reloadTimer = 0;
    reloadStagePlayed = 0;
    return true;
  };

  /**
   * Optional CC0 glTF weapon model loader with automatic fallback to the multi-part
   * procedural dark-metal PBR models if loading fails.
   */
  const tryLoadCustomWeaponGLTF = async (
    weaponId: WeaponId,
    url: string
  ): Promise<boolean> => {
    try {
      const gltf = await loadCachedGLTF(url);
      if (!gltf || !gltf.scene) return false;
      const cloned = gltf.scene.clone(true);
      const box = new THREE.Box3().setFromObject(cloned);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(0.01, size.x, size.y, size.z);
      const targetLen = weaponId === 'pistol' ? 0.22 : 0.52;
      cloned.scale.setScalar(targetLen / maxDim);
      const parts = weaponModels[weaponId];
      parts.root.add(cloned);
      return true;
    } catch {
      return false;
    }
  };

  // Attach internal state accessors for `updateWeapons`
  const internalState = {
    get currentWeaponId() {
      return currentWeaponId;
    },
    get holstered() {
      return holstered;
    },
    get reloading() {
      return reloading;
    },
    set reloading(v: boolean) {
      reloading = v;
    },
    get reloadTimer() {
      return reloadTimer;
    },
    set reloadTimer(v: number) {
      reloadTimer = v;
    },
    get reloadStagePlayed() {
      return reloadStagePlayed;
    },
    set reloadStagePlayed(v: number) {
      reloadStagePlayed = v;
    },
    get fireCooldown() {
      return fireCooldown;
    },
    set fireCooldown(v: number) {
      fireCooldown = v;
    },
    get triggerHeld() {
      return triggerHeld;
    },
    get singleTriggerQueued() {
      return singleTriggerQueued;
    },
    set singleTriggerQueued(v: boolean) {
      singleTriggerQueued = v;
    },
    get aimingDownSights() {
      return aimingDownSights;
    },
    get infiniteAmmo() {
      return infiniteAmmo;
    },
    get recoilStrength() {
      return recoilStrength;
    },
    get aimAssist() {
      return aimAssist;
    },
    get totalShotsFired() {
      return totalShotsFired;
    },
    set totalShotsFired(v: number) {
      totalShotsFired = v;
    },
    get bulletTracerCounter() {
      return bulletTracerCounter;
    },
    set bulletTracerCounter(v: number) {
      bulletTracerCounter = v;
    },
    get muzzleFlashTimer() {
      return muzzleFlashTimer;
    },
    set muzzleFlashTimer(v: number) {
      muzzleFlashTimer = v;
    },
    get pumpAnimTimer() {
      return pumpAnimTimer;
    },
    set pumpAnimTimer(v: number) {
      pumpAnimTimer = v;
    },
    get pickupMessageTimer() {
      return pickupMessageTimer;
    },
    set pickupMessageTimer(v: number) {
      pickupMessageTimer = v;
    },
    get adsBlend() {
      return adsBlend;
    },
    set adsBlend(v: number) {
      adsBlend = v;
    },
    get holsterBlend() {
      return holsterBlend;
    },
    set holsterBlend(v: number) {
      holsterBlend = v;
    },
    get recoilKickZ() {
      return recoilKickZ;
    },
    set recoilKickZ(v: number) {
      recoilKickZ = v;
    },
    get recoilKickPitch() {
      return recoilKickPitch;
    },
    set recoilKickPitch(v: number) {
      recoilKickPitch = v;
    },
    get recoilAccumPitch() {
      return recoilAccumPitch;
    },
    set recoilAccumPitch(v: number) {
      recoilAccumPitch = v;
    },
    get recoilAccumYaw() {
      return recoilAccumYaw;
    },
    set recoilAccumYaw(v: number) {
      recoilAccumYaw = v;
    },
    get firingBloom() {
      return firingBloom;
    },
    set firingBloom(v: number) {
      firingBloom = v;
    },
    get swayTime() {
      return swayTime;
    },
    set swayTime(v: number) {
      swayTime = v;
    },
    ammoStore,
    weaponModels,
    muzzleLight,
    crates,
    layout,
    resetWeaponAnimTransforms,
  };

  const bundle: WeaponSystemBundle & { _internal: typeof internalState } = {
    viewmodelRoot,
    cratesGroup,
    getCurrentWeaponId: () => currentWeaponId,
    getCurrentWeaponSpec: () => WEAPON_SPECS[currentWeaponId],
    getAmmoState: (wId = currentWeaponId) => ({
      magazine: ammoStore[wId].magazine,
      reserve: ammoStore[wId].reserve,
    }),
    isHolstered: () => holstered,
    isReloading: () => reloading,
    isAimingDownSights: () => aimingDownSights,
    getTotalShotsFired: () => totalShotsFired,
    switchWeapon,
    cycleWeapon,
    toggleHolster,
    startReload,
    setTriggerHeld: (held: boolean) => {
      triggerHeld = held;
      if (held) {
        singleTriggerQueued = true;
      }
    },
    fireSingleTriggerPull: () => {
      singleTriggerQueued = true;
    },
    setAimDownSights: (ads: boolean) => {
      aimingDownSights = ads;
      adsBlend = ads ? 1 : 0;
    },
    setInfiniteAmmo: (enabled: boolean) => {
      infiniteAmmo = enabled;
    },
    setRecoilStrength: (strength: number) => {
      recoilStrength = Math.max(0, Math.min(2, strength));
    },
    setAimAssist: (enabled: boolean) => {
      aimAssist = enabled;
    },
    refillAllAmmo: () => {
      for (const wKey of WEAPON_Order) {
        const wSpec = WEAPON_SPECS[wKey];
        ammoStore[wKey].magazine = wSpec.magazineSize;
        ammoStore[wKey].reserve = wSpec.initialReserve;
      }
      reloading = false;
      reloadTimer = 0;
      pickupMessageTimer = 2.0;
    },
    tryLoadCustomWeaponGLTF,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
    _internal: internalState,
  };

  return bundle;
}

/**
 * Per-frame weapon system update (`updateWeapons`):
 * Handles firing (semi-auto, full-auto, shotgun pellets + pump delay),
 * recoil climb & recovery, reload magazine animation, ADS FOV zoom,
 * hitscan raycasting with surface impacts/tracers/casings, ammo crate pickups,
 * and synchronization with Crosshair, Ammo HUD, and Web Audio.
 */
export function updateWeapons(
  weaponSystem: WeaponSystemBundle,
  hitEffects: HitEffectsBundle,
  crosshair: CrosshairBundle,
  ammoHUD: AmmoHUDBundle,
  audio: WeaponAudioBundle,
  ctx: WeaponUpdateContext
): void {
  const internal = (
    weaponSystem as WeaponSystemBundle & {
      _internal: Record<string, unknown>;
    }
  )._internal as ReturnType<typeof createWeaponSystem> extends WeaponSystemBundle
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
      any
    : never;

  const dt = Math.min(Math.max(ctx.delta, 0.001), 0.1);
  const spec = weaponSystem.getCurrentWeaponSpec();
  const weaponId = spec.id;
  const parts: WeaponModelParts = internal.weaponModels[weaponId];
  const store: { magazine: number; reserve: number } =
    internal.ammoStore[weaponId];

  // 1. Update pooled hit effects (tracers, particles, 20s decals, 40 bouncing casings)
  hitEffects.update(dt);

  // 2. Animate & check Ammo Pickup Crates around the city
  if (internal.pickupMessageTimer > 0) {
    internal.pickupMessageTimer = Math.max(0, internal.pickupMessageTimer - dt);
  }

  const crates: AmmoCrateInstance[] = internal.crates;
  const px = ctx.player.position.x;
  const pz = ctx.player.position.z;

  for (let i = 0; i < crates.length; i++) {
    const crate = crates[i];
    if (!crate.active) {
      crate.respawnTimer -= dt;
      if (crate.respawnTimer <= 0) {
        crate.active = true;
        crate.group.visible = true;
      }
      continue;
    }

    crate.group.rotation.y += dt * 1.1;

    if (!ctx.isDriving && !ctx.isCinematic && !ctx.isPhotoMode) {
      const dx = crate.x - px;
      const dz = crate.z - pz;
      if (dx * dx + dz * dz < 4.8) {
        // Check if any weapon needs reserve ammo
        let needed = false;
        for (const wKey of WEAPON_Order) {
          const wSpec = WEAPON_SPECS[wKey];
          if (internal.ammoStore[wKey].reserve < wSpec.maxReserve) {
            internal.ammoStore[wKey].reserve = Math.min(
              wSpec.maxReserve,
              internal.ammoStore[wKey].reserve + wSpec.magazineSize * 2
            );
            needed = true;
          }
        }
        if (needed) {
          crate.active = false;
          crate.group.visible = false;
          crate.respawnTimer = 25.0;
          internal.pickupMessageTimer = 2.4;
          audio.playAmmoPickup();
        }
      }
    }
  }

  // 3. Disable weapons while driving, dead, in photo or cinematic mode, or in free-fly orbit mode
  const isWalkMode =
    !ctx.isDriving &&
    !ctx.playerIsDead &&
    !ctx.isCinematic &&
    !ctx.isPhotoMode &&
    ctx.player.cameraMode !== 'fly';

  if (!isWalkMode) {
    weaponSystem.viewmodelRoot.visible = false;
    internal.muzzleLight.intensity = 0;
    crosshair.update(false, 0, false, dt);
    ammoHUD.update({
      visible: false,
      weaponId,
      weaponName: spec.name,
      slotNumber: spec.slot,
      magazineAmmo: store.magazine,
      magazineCapacity: spec.magazineSize,
      reserveAmmo: store.reserve,
      infiniteAmmo: internal.infiniteAmmo,
      isReloading: false,
      reloadProgress: 0,
      isHolstered: internal.holstered,
      isADS: false,
      pickupMessageTimer: 0,
    });
    return;
  }

  // 4. Cooldowns & Muzzle Flash Decay
  const timerDt = Math.min(Math.max(ctx.delta, 0.001), 1.0);
  if (internal.fireCooldown > 0) {
    internal.fireCooldown = Math.max(0, internal.fireCooldown - timerDt);
  }
  if (internal.muzzleFlashTimer > 0) {
    internal.muzzleFlashTimer = Math.max(0, internal.muzzleFlashTimer - dt);
    const flashRatio = internal.muzzleFlashTimer / 0.055;
    internal.muzzleLight.intensity = flashRatio * 2.6;
    parts.muzzleFlashGroup.visible = internal.muzzleFlashTimer > 0;
  } else {
    internal.muzzleLight.intensity = 0;
    parts.muzzleFlashGroup.visible = false;
  }

  // 5. Reload State Machine & Articulated Magazine Drop / Insert Animation
  let reloadProgress = 0;
  if (internal.reloading) {
    internal.reloadTimer += timerDt;
    reloadProgress = Math.min(1, internal.reloadTimer / spec.reloadDuration);

    if (reloadProgress >= 0.05 && internal.reloadStagePlayed < 1) {
      internal.reloadStagePlayed = 1;
      audio.playReload('magOut');
    } else if (reloadProgress >= 0.52 && internal.reloadStagePlayed < 2) {
      internal.reloadStagePlayed = 2;
      audio.playReload('magIn');
    } else if (reloadProgress >= 0.84 && internal.reloadStagePlayed < 3) {
      internal.reloadStagePlayed = 3;
      audio.playReload('rack');
    }

    // Animate magazine drop (0..0.42) and insert (0.42..0.82)
    if (reloadProgress < 0.42) {
      const t = reloadProgress / 0.42;
      parts.magazineGroup.position.set(0, -t * 0.18, t * 0.04);
    } else if (reloadProgress < 0.82) {
      const t = 1 - (reloadProgress - 0.42) / 0.4;
      parts.magazineGroup.position.set(0, -t * 0.18, t * 0.04);
    } else {
      parts.magazineGroup.position.set(0, 0, 0);
      const rackT = Math.sin(((reloadProgress - 0.82) / 0.18) * Math.PI);
      parts.slideGroup.position.z = rackT * 0.038;
    }

    if (internal.reloadTimer >= spec.reloadDuration) {
      const needed = spec.magazineSize - store.magazine;
      if (internal.infiniteAmmo) {
        store.magazine = spec.magazineSize;
      } else {
        const transfer = Math.min(needed, store.reserve);
        store.magazine += transfer;
        store.reserve -= transfer;
      }
      internal.reloading = false;
      internal.reloadTimer = 0;
      internal.reloadStagePlayed = 0;
      internal.resetWeaponAnimTransforms(weaponId);
    }
  }

  // 6. Shotgun Pump-Action Forend Animation
  if (internal.pumpAnimTimer > 0) {
    internal.pumpAnimTimer = Math.max(0, internal.pumpAnimTimer - dt);
    const pumpPhase = 1 - internal.pumpAnimTimer / 0.48;
    if (pumpPhase > 0.25 && pumpPhase < 0.85) {
      const slideBack = Math.sin(((pumpPhase - 0.25) / 0.6) * Math.PI);
      parts.pumpGroup.position.z = slideBack * 0.075;
      parts.slideGroup.position.z = slideBack * 0.035;
    } else {
      parts.pumpGroup.position.z = 0;
    }
  }

  // 7. Compute Effective Spread & Aim Down Sights (ADS) FOV Zoom
  const horizSpeed = Math.hypot(ctx.player.velocity.x, ctx.player.velocity.z);
  const isSprinting =
    Boolean(
      ctx.pressedKeys?.has('ShiftLeft') || ctx.pressedKeys?.has('ShiftRight')
    ) && horizSpeed > 4.5;
  const activeADS =
    internal.aimingDownSights && !internal.holstered && !internal.reloading;

  const targetAdsBlend = activeADS ? 1 : 0;
  internal.adsBlend +=
    (targetAdsBlend - internal.adsBlend) * (1 - Math.exp(-18 * dt));

  const targetHolsterBlend = internal.holstered ? 1 : 0;
  internal.holsterBlend +=
    (targetHolsterBlend - internal.holsterBlend) * (1 - Math.exp(-16 * dt));

  const targetFov = 50 + (spec.adsFov - 50) * internal.adsBlend;
  if (Math.abs(ctx.camera.fov - targetFov) > 0.04) {
    ctx.camera.fov += (targetFov - ctx.camera.fov) * (1 - Math.exp(-18 * dt));
    ctx.camera.updateProjectionMatrix();
  }

  const currentSpread = computeEffectiveSpread(
    spec,
    activeADS,
    horizSpeed,
    isSprinting,
    internal.firingBloom
  );

  // 8. Position Weapon Viewmodel in Camera Space with Anti-Clipping Wall Pullback
  ctx.camera.getWorldPosition(_camPos);
  ctx.camera.getWorldQuaternion(_camQuat);
  ctx.camera.getWorldDirection(_camForward);
  _camRight.set(1, 0, 0).applyQuaternion(_camQuat);
  _camUp.set(0, 1, 0).applyQuaternion(_camQuat);

  // Check if a wall/obstacle is within 0.85m ahead of the camera to prevent wall clipping
  let wallPullback = 0;
  const probeDist = 0.85;
  const probeX = _camPos.x + _camForward.x * probeDist;
  const probeZ = _camPos.z + _camForward.z * probeDist;
  ctx.collisions.resolvePosition(
    _camPos.x,
    _camPos.z,
    probeX,
    probeZ,
    _wallCheckXZ
  );
  const actualDist = Math.hypot(
    _wallCheckXZ.x - _camPos.x,
    _wallCheckXZ.z - _camPos.z
  );
  if (actualDist < probeDist - 0.04) {
    wallPullback = Math.min(1, (probeDist - actualDist) / probeDist);
  }

  // Walking weapon sway
  if (horizSpeed > 0.15 && ctx.player.isGrounded) {
    internal.swayTime += dt * (isSprinting ? 12.5 : 8.2);
  } else {
    internal.swayTime += dt * 1.6;
  }
  const swayAmp =
    (horizSpeed > 0.15 ? 0.0085 : 0.0018) * (1 - internal.adsBlend * 0.75);
  const swayX = Math.cos(internal.swayTime) * swayAmp;
  const swayY = Math.sin(internal.swayTime * 2) * swayAmp * 0.7;

  // Interpolate between hip-fire position (arm's-length lower-right foreground) and center Aim-Down-Sights (ADS) position
  const hipX = 0.142;
  const hipY = -0.112;
  const hipZ = -0.48;
  const adsX = 0.0;
  const adsY = -0.053;
  const adsZ = -0.45;

  const localX =
    hipX + (adsX - hipX) * internal.adsBlend + swayX;
  const localY =
    hipY +
    (adsY - hipY) * internal.adsBlend +
    swayY -
    internal.holsterBlend * 0.32 -
    (internal.reloading ? 0.04 : 0);
  const localZ =
    hipZ +
    (adsZ - hipZ) * internal.adsBlend +
    internal.recoilKickZ +
    wallPullback * 0.18;

  _localOffset.set(localX, localY, localZ).applyQuaternion(_camQuat);
  weaponSystem.viewmodelRoot.position.copy(_camPos).add(_localOffset);

  const hipYawCant = 0.03 * (1 - internal.adsBlend);
  _localEuler.set(
    0.035 * (1 - internal.adsBlend) +
      internal.recoilKickPitch -
      internal.holsterBlend * 0.85 +
      wallPullback * 0.45 +
      (internal.reloading ? 0.28 : 0),
    hipYawCant,
    (internal.reloading ? -0.22 : 0) - swayX * 1.8
  );
  _localQuat.setFromEuler(_localEuler);
  weaponSystem.viewmodelRoot.quaternion.copy(_camQuat).multiply(_localQuat);
  weaponSystem.viewmodelRoot.visible =
    ctx.player.cameraMode === 'first-person' && internal.holsterBlend < 0.96;
  weaponSystem.viewmodelRoot.updateMatrixWorld(true);

  // 9. Firing Logic (Semi-Auto vs Full-Auto vs Shotgun Pump)
  const wantsToFire = spec.automatic
    ? internal.triggerHeld || internal.singleTriggerQueued
    : internal.singleTriggerQueued;

  if (wantsToFire) {
    if (internal.holstered || internal.reloading) {
      internal.singleTriggerQueued = false;
    } else if (internal.fireCooldown <= 0) {
      internal.singleTriggerQueued = false;
      if (store.magazine <= 0 && !internal.infiniteAmmo) {
        // Empty magazine: play dry-fire click and auto-start reload if reserve ammo exists
        audio.playDryFire();
        internal.fireCooldown = 0.25;
        if (store.reserve > 0) {
          weaponSystem.startReload();
        }
      } else {
        // Execute Shot!
        if (!internal.infiniteAmmo) {
          store.magazine = Math.max(0, store.magazine - 1);
        }
        internal.fireCooldown = spec.fireInterval;
        internal.totalShotsFired += 1;
        internal.muzzleFlashTimer = 0.055;
        parts.muzzleFlashGroup.visible = true;
        parts.muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
        parts.slideGroup.position.z = 0.036;

        if (weaponId === 'shotgun') {
          internal.pumpAnimTimer = 0.48;
        }

        // Play weapon-specific procedural Web Audio gunshot
        audio.playShot(weaponId);

        // Notify nearby enemies that a shot was fired
        ctx.onPlayerShotFired?.(_camPos.x, _camPos.z);

        // Compute world-space muzzle tip & ejection port positions
        _muzzleWorld
          .copy(parts.muzzleTipLocal)
          .applyMatrix4(weaponSystem.viewmodelRoot.matrixWorld);
        _ejectWorld
          .copy(parts.ejectPortLocal)
          .applyMatrix4(weaponSystem.viewmodelRoot.matrixWorld);

        const playerGroundY = ctx.collisions.groundHeightAt(px, pz);
        hitEffects.spawnShellCasing(
          _ejectWorld,
          _camRight,
          _camUp,
          _camForward,
          playerGroundY
        );

        // Optional Aim Assist: gently bias base aim ray toward nearest enemy or pedestrian within 3.6 deg cone
        const baseAimDir = _camForward.clone();
        if (internal.aimAssist) {
          let bestDot = Math.cos((3.6 * Math.PI) / 180);
          let lockedEnemy = false;

          if (ctx.enemyHitTargetGetter) {
            const enemies = ctx.enemyHitTargetGetter();
            for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
              const en = enemies[eIdx];
              const dx = en.x - _camPos.x;
              const dy = en.y + en.height * 0.68 - _camPos.y;
              const dz = en.z - _camPos.z;
              const dist = Math.hypot(dx, dy, dz);
              if (dist > 1.2 && dist < spec.maxRange) {
                const dot =
                  (dx * _camForward.x +
                    dy * _camForward.y +
                    dz * _camForward.z) /
                  dist;
                if (dot > bestDot) {
                  bestDot = dot;
                  baseAimDir.set(dx / dist, dy / dist, dz / dist);
                  lockedEnemy = true;
                }
              }
            }
          }

          if (!lockedEnemy && ctx.pedestrianCenterGetter) {
            const centers = ctx.pedestrianCenterGetter();
            for (let c = 0; c < centers.length; c++) {
              const pt = centers[c];
              const dx = pt.x - _camPos.x;
              const dy = pt.y + 1.15 - _camPos.y;
              const dz = pt.z - _camPos.z;
              const dist = Math.hypot(dx, dy, dz);
              if (dist > 1.5 && dist < spec.maxRange) {
                const dot =
                  (dx * _camForward.x +
                    dy * _camForward.y +
                    dz * _camForward.z) /
                  dist;
                if (dot > bestDot) {
                  bestDot = dot;
                  baseAimDir.set(dx / dist, dy / dist, dz / dist);
                }
              }
            }
          }
        }

        // Fire all pellets (1 for Pistol/SMG/Rifle, 8 for Shotgun)
        let anyHit = false;
        let anyHeadshot = false;

        for (let p = 0; p < spec.pellets; p++) {
          internal.bulletTracerCounter += 1;
          const angle = Math.random() * Math.PI * 2;
          const radius = Math.random() * currentSpread;
          const offsetRight = Math.cos(angle) * radius;
          const offsetUp = Math.sin(angle) * radius;

          _shotDir
            .copy(baseAimDir)
            .addScaledVector(_camRight, offsetRight)
            .addScaledVector(_camUp, offsetUp)
            .normalize();

          const ox = _camPos.x;
          const oy = _camPos.y;
          const oz = _camPos.z;
          const dx = _shotDir.x;
          const dy = _shotDir.y;
          const dz = _shotDir.z;

          let bestT = spec.maxRange;
          let foundHit = false;
          let hitSurface: ImpactSurfaceType = 'concrete';
          let hitIsActorOrCar = false;
          let hitIsHeadshot = false;
          let hitEnemyId = -1;
          _hitNormal.set(0, 1, 0);

          // A. Test any lightweight custom meshes in ctx.raycastTargets (e.g. unit test walls)
          if (ctx.raycastTargets && ctx.raycastTargets.length > 0) {
            _raycaster.set(_camPos, _shotDir);
            _raycaster.near = 0.35;
            _raycaster.far = bestT;
            for (let r = 0; r < ctx.raycastTargets.length; r++) {
              const targetObj = ctx.raycastTargets[r];
              if (!targetObj || (targetObj.name && targetObj.name.startsWith('NeonCoast'))) {
                continue;
              }
              const hits = _raycaster.intersectObject(targetObj, true);
              if (hits.length > 0 && hits[0].distance < bestT) {
                const hit = hits[0];
                bestT = hit.distance;
                foundHit = true;
                hitEnemyId = -1;
                if (hit.face) {
                  _normalMatrix.getNormalMatrix(hit.object.matrixWorld);
                  _hitNormal
                    .copy(hit.face.normal)
                    .applyMatrix3(_normalMatrix)
                    .normalize();
                } else {
                  _hitNormal.copy(_shotDir).negate();
                }
                const hitGroundY = ctx.collisions.groundHeightAt(
                  hit.point.x,
                  hit.point.z
                );
                const classification = classifyHitTarget(
                  hit.object,
                  hit.point.y,
                  hitGroundY
                );
                hitSurface = classification.surface;
                hitIsActorOrCar = classification.isActorOrVehicleHit;
                hitIsHeadshot = classification.isHeadshot;
              }
            }
          }

          // B. Analytical Ray vs Building AABBs (concrete)
          const buildings = (internal.layout as CityLayoutData).buildings;
          for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
            const b = buildings[bIdx];
            const hw = b.baseWidth * 0.5;
            const hd = b.baseDepth * 0.5;
            const t = intersectRayAABB(
              ox,
              oy,
              oz,
              dx,
              dy,
              dz,
              b.x - hw,
              0,
              b.z - hd,
              b.x + hw,
              b.totalHeight,
              b.z + hd,
              0.35,
              bestT,
              _aabbHitNormal
            );
            if (t > 0 && t < bestT) {
              bestT = t;
              foundHit = true;
              hitSurface = 'concrete';
              hitIsActorOrCar = false;
              hitIsHeadshot = false;
              hitEnemyId = -1;
              _hitNormal.copy(_aabbHitNormal);
            }
          }

          // B2. Analytical Ray vs Cover Props (Dumpsters -> metal, Concrete Barriers -> concrete)
          if (ctx.coverBoxGetter) {
            const coverBoxes = ctx.coverBoxGetter();
            for (let cbIdx = 0; cbIdx < coverBoxes.length; cbIdx++) {
              const cb = coverBoxes[cbIdx];
              const t = intersectRayAABB(
                ox,
                oy,
                oz,
                dx,
                dy,
                dz,
                cb.minX,
                cb.minY,
                cb.minZ,
                cb.maxX,
                cb.maxY,
                cb.maxZ,
                0.35,
                bestT,
                _aabbHitNormal
              );
              if (t > 0 && t < bestT) {
                bestT = t;
                foundHit = true;
                hitSurface = cb.surface;
                hitIsActorOrCar = false;
                hitIsHeadshot = false;
                hitEnemyId = -1;
                _hitNormal.copy(_aabbHitNormal);
              }
            }
          }

          // C. Analytical Ray vs Palm Tree Trunks (wood) & Street Light Poles (metal)
          const circles = ctx.collisions.circles;
          for (let cIdx = 0; cIdx < circles.length; cIdx++) {
            const c = circles[cIdx];
            const isMetalPole = c.radius <= 0.36;
            const r = isMetalPole ? 0.22 : 0.42;
            const h = isMetalPole ? 6.2 : 7.5;
            const t = intersectRayAABB(
              ox,
              oy,
              oz,
              dx,
              dy,
              dz,
              c.x - r,
              0,
              c.z - r,
              c.x + r,
              h,
              c.z + r,
              0.35,
              bestT,
              _aabbHitNormal
            );
            if (t > 0 && t < bestT) {
              bestT = t;
              foundHit = true;
              hitSurface = isMetalPole ? 'metal' : 'wood';
              hitIsActorOrCar = false;
              hitIsHeadshot = false;
              hitEnemyId = -1;
              _hitNormal.copy(_aabbHitNormal);
            }
          }

          // D. Analytical Ray vs Rival Gang Enemies (body hit vs headshot at relY >= height * 0.76)
          if (ctx.enemyHitTargetGetter) {
            const enemies = ctx.enemyHitTargetGetter();
            for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
              const en = enemies[eIdx];
              const t = intersectRayAABB(
                ox,
                oy,
                oz,
                dx,
                dy,
                dz,
                en.x - en.radius,
                en.y,
                en.z - en.radius,
                en.x + en.radius,
                en.y + en.height,
                en.z + en.radius,
                0.35,
                bestT,
                _aabbHitNormal
              );
              if (t > 0 && t < bestT) {
                bestT = t;
                foundHit = true;
                hitSurface = 'concrete';
                hitIsActorOrCar = true;
                const hitY = oy + dy * t;
                hitIsHeadshot = hitY - en.y >= en.height * 0.76;
                hitEnemyId = en.id;
                _hitNormal.copy(_aabbHitNormal);
              }
            }
          }

          // D2. Analytical Ray vs Pedestrians (body hit vs headshot at relY >= 1.32)
          if (ctx.pedestrianCenterGetter) {
            const peds = ctx.pedestrianCenterGetter();
            for (let pIdx = 0; pIdx < peds.length; pIdx++) {
              const ped = peds[pIdx];
              const t = intersectRayAABB(
                ox,
                oy,
                oz,
                dx,
                dy,
                dz,
                ped.x - 0.38,
                ped.y,
                ped.z - 0.38,
                ped.x + 0.38,
                ped.y + 1.72,
                ped.z + 0.38,
                0.35,
                bestT,
                _aabbHitNormal
              );
              if (t > 0 && t < bestT) {
                bestT = t;
                foundHit = true;
                hitSurface = 'concrete';
                hitIsActorOrCar = true;
                const hitY = oy + dy * t;
                hitIsHeadshot = hitY - ped.y >= 1.32;
                hitEnemyId = -1;
                _hitNormal.copy(_aabbHitNormal);
              }
            }
          }

          // E. Analytical Ray vs Traffic & Drivable Cars (metal/car sparks + hit marker)
          if (ctx.vehicleCenterGetter) {
            const cars = ctx.vehicleCenterGetter();
            for (let vIdx = 0; vIdx < cars.length; vIdx++) {
              const car = cars[vIdx];
              const t = intersectRayAABB(
                ox,
                oy,
                oz,
                dx,
                dy,
                dz,
                car.x - 1.65,
                car.y,
                car.z - 1.65,
                car.x + 1.65,
                car.y + 1.32,
                car.z + 1.65,
                0.35,
                bestT,
                _aabbHitNormal
              );
              if (t > 0 && t < bestT) {
                bestT = t;
                foundHit = true;
                hitSurface = 'car';
                hitIsActorOrCar = true;
                const hitY = oy + dy * t;
                hitIsHeadshot = hitY - car.y >= 0.72 && hitY - car.y <= 1.22;
                hitEnemyId = -1;
                _hitNormal.copy(_aabbHitNormal);
              }
            }
          }

          // F. Analytical Ray vs Ground / Road / Sidewalk / Beach Surface
          if (dy < -1e-4) {
            const approxGroundY = ctx.collisions.groundHeightAt(ox, oz);
            const tGround = (approxGroundY - oy) / dy;
            if (tGround >= 0.35 && tGround < bestT) {
              const gx = ox + dx * tGround;
              const gz = oz + dz * tGround;
              const exactGroundY = ctx.collisions.groundHeightAt(gx, gz);
              const tExact = (exactGroundY - oy) / dy;
              if (tExact >= 0.35 && tExact < bestT) {
                bestT = tExact;
                foundHit = true;
                hitSurface = 'concrete';
                hitIsActorOrCar = false;
                hitIsHeadshot = false;
                hitEnemyId = -1;
                _hitNormal.set(0, 1, 0);
              }
            }
          }

          if (foundHit) {
            _hitPoint.set(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT);

            if (hitEnemyId >= 0) {
              ctx.onEnemyHit?.(
                hitEnemyId,
                spec.damage,
                hitIsHeadshot,
                _camPos.x,
                _camPos.z
              );
            }

            hitEffects.spawnSurfaceImpact(
              _hitPoint,
              _hitNormal,
              hitSurface
            );

            if (p === 0) {
              audio.playImpact(hitSurface, bestT);
              if (hitSurface === 'car') {
                ctx.onVehicleHit?.(_hitPoint.x, _hitPoint.z);
              }
            }

            if (hitIsActorOrCar) {
              anyHit = true;
              if (hitIsHeadshot) {
                anyHeadshot = true;
              }
            }
          } else {
            _hitPoint
              .copy(_camPos)
              .addScaledVector(_shotDir, spec.maxRange * 0.65);
          }

          // Prompt requirement: Short, thin tracers on every 3rd bullet
          if (internal.bulletTracerCounter % 3 === 0) {
            hitEffects.spawnTracer(_muzzleWorld, _hitPoint);
          }
        }

        if (anyHit) {
          crosshair.triggerHitMarker(anyHeadshot ? 'headshot' : 'hit');
        }

        // Apply Recoil Climb (scaled by Recoil Strength slider)
        const rScale = internal.recoilStrength;
        const pitchClimb =
          spec.recoilPitchPerShot * rScale * (activeADS ? 0.72 : 1.0);
        const yawJitter =
          (Math.random() - 0.5) *
          2 *
          spec.recoilYawPerShot *
          rScale *
          (activeADS ? 0.72 : 1.0);

        ctx.player.pitch = Math.min(1.25, ctx.player.pitch + pitchClimb);
        ctx.player.yaw += yawJitter;
        internal.recoilAccumPitch += pitchClimb;
        internal.recoilAccumYaw += yawJitter;

        internal.recoilKickZ = Math.min(
          0.09,
          internal.recoilKickZ + spec.recoilKickZ * (0.5 + 0.5 * rScale)
        );
        internal.recoilKickPitch = Math.min(
          0.22,
          internal.recoilKickPitch + pitchClimb * 2.1
        );
        internal.firingBloom = Math.min(
          0.055,
          internal.firingBloom + spec.baseSpread * 0.65
        );
      }
    }
  }

  // 10. Recoil Recovery & Slide Return
  const recoveryRate = 1 - Math.exp(-10.5 * dt);
  if (internal.fireCooldown <= spec.fireInterval * 0.5) {
    const pitchRecover = internal.recoilAccumPitch * recoveryRate;
    const yawRecover = internal.recoilAccumYaw * recoveryRate;
    ctx.player.pitch = Math.max(-1.25, ctx.player.pitch - pitchRecover);
    ctx.player.yaw -= yawRecover;
    internal.recoilAccumPitch -= pitchRecover;
    internal.recoilAccumYaw -= yawRecover;
  }

  internal.recoilKickZ *= 1 - Math.exp(-18 * dt);
  internal.recoilKickPitch *= 1 - Math.exp(-16 * dt);
  internal.firingBloom *= 1 - Math.exp(-8.5 * dt);

  if (!internal.reloading && internal.pumpAnimTimer <= 0) {
    parts.slideGroup.position.z *= 1 - Math.exp(-24 * dt);
  }

  // 11. Update Dynamic Crosshair & Bottom-Right Ammo HUD
  const showCrosshair =
    ctx.hudEnabled && !internal.holstered && isWalkMode;
  crosshair.update(showCrosshair, currentSpread, activeADS, dt);

  ammoHUD.update({
    visible: ctx.hudEnabled && isWalkMode,
    weaponId,
    weaponName: spec.name,
    slotNumber: spec.slot,
    magazineAmmo: store.magazine,
    magazineCapacity: spec.magazineSize,
    reserveAmmo: store.reserve,
    infiniteAmmo: internal.infiniteAmmo,
    isReloading: internal.reloading,
    reloadProgress,
    isHolstered: internal.holstered,
    isADS: activeADS,
    pickupMessageTimer: internal.pickupMessageTimer,
  });
}
