/**
 * Heat & Tactical Response System for Neon Coast (`createHeatSystem`, `updateHeat`, `spawnPatrols`).
 * - 0-5 Star Heat meter (0..500 heat points) that rises when the player defeats enemies,
 *   fires near pedestrians (causing them to panic, scream, and scatter), or hits traffic.
 * - Cools down after 20 seconds out of sight, and cools down 2.5x faster if the player
 *   hides in an alley or changes into a different drivable car.
 * - Escalating response levels:
 *   - Level 1-2: Foot patrol responders (Pistols & SMGs).
 *   - Level 3-4: Armored Patrol Cars with flashing red/cyan-blue roof lightbars and
 *     generic tactical stripe markings (no real police logos or names) that chase and
 *     block roads, accompanied by tactical patrol units.
 *   - Level 5: Heavy Response Team armed with Shotguns and Assault Rifles + 4 Armored Patrol Cars.
 * - Procedural Web Audio dual-tone emergency siren and pedestrian panic scream.
 * - Pre-allocated object pools (`MAX_HEAT_CHASERS = 8`, `MAX_PATROL_CARS = 4`) with zero
 *   per-frame allocations and strict building collision clearance so cars/units never
 *   spawn or drive inside buildings.
 */

import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';
import { CollisionWorld } from './setupCollisions';
import { VehicleCollisionWorld } from './setupVehicleCollisions';
import {
  createEnemyAnimations,
  EnemyAnimationsBundle,
  EnemyAnimPose,
  EnemyArchetype,
  EnemyRigInstance,
} from './createEnemyAnimations';
import {
  computeEnemyHitProbability,
  EnemyHitTarget,
  HEADSHOT_DAMAGE_MULTIPLIER,
} from './createEnemies';
import { CoverBundle } from './createCover';
import { PlayerHealthBundle } from './createPlayerHealth';
import { HitEffectsBundle } from './createHitEffects';
import { WeaponAudioBundle, WeaponId } from './createWeaponAudio';
import { DifficultyLevel } from './moodConfig';
import { HeatHUDBundle } from './createHeatHUD';

export const MAX_HEAT_SCORE = 500;
export const HEAT_COOLDOWN_DELAY_SECONDS = 20.0;
export const MAX_HEAT_CHASERS = 8;
export const MAX_PATROL_CARS = 4;
export const MAX_HEAT_CONCURRENT_SHOOTERS = 4;

export type HeatUnitTier = 'patrol_guard' | 'tactical_patrol' | 'heavy_response';

export interface HeatChaserInstance {
  id: number; // 200..207 (distinct from rival gang enemy IDs 0..23)
  active: boolean;
  tier: HeatUnitTier;
  weaponId: WeaponId;
  rig: EnemyRigInstance;
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  maxHealth: number;
  state: 'chase' | 'attack' | 'dead';
  fireCooldown: number;
  staggerTimer: number;
  deathTimer: number;
}

export interface ArmoredPatrolCarInstance {
  id: number; // 300..303
  active: boolean;
  role: 'chaser' | 'roadblock';
  group: THREE.Group;
  redBeaconMat: THREE.MeshBasicMaterial;
  blueBeaconMat: THREE.MeshBasicMaterial;
  beaconLight: THREE.PointLight;
  wheelMeshes: THREE.Mesh[];
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  health: number;
  maxHealth: number;
}

export interface HeatUpdateContext {
  delta: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  playerIsDead: boolean;
  isDriving: boolean;
  activeCarIndex: number;
  isCinematic: boolean;
  isPhotoMode: boolean;
  hudEnabled: boolean;
  difficulty: DifficultyLevel;
  masterVolume: number;
  cameraPos: THREE.Vector3;
  collisions: CollisionWorld;
  vehicleCollisions: VehicleCollisionWorld;
  cover: CoverBundle;
  playerHealth: PlayerHealthBundle;
  hitEffects: HitEffectsBundle;
  weaponAudio: WeaponAudioBundle;
  heatHUD: HeatHUDBundle;
  vehicles?: Array<{ x: number; y: number; z: number }>;
}

export interface HeatSystemBundle {
  group: THREE.Group;
  chasers: HeatChaserInstance[];
  patrolCars: ArmoredPatrolCarInstance[];
  getStars: () => number;
  getHeatScore: () => number;
  setHeatScore: (score: number) => void;
  isInSight: () => boolean;
  getOutOfSightTimer: () => number;
  isCoolingDown: () => boolean;
  isPlayerInAlley: () => boolean;
  isEnabled: () => boolean;
  setEnabled: (enabled: boolean) => void;
  getActiveChaserCount: () => number;
  getActivePatrolCarCount: () => number;
  addHeatFromEnemyDefeat: () => void;
  addHeatFromEnemyHit: () => void;
  addHeatFromShotNearPedestrians: (panickedCount: number) => void;
  addHeatFromTrafficHit: (intensity?: number) => void;
  notifyPlayerChangedCar: (newCarIndex: number) => void;
  resetHeat: () => void;
  getHitTargets: () => EnemyHitTarget[];
  getPatrolCarCenters: () => Array<{ x: number; y: number; z: number }>;
  applyDamageToHeatUnit: (
    unitId: number,
    baseDamage: number,
    isHeadshot: boolean
  ) => { appliedDamage: number; killed: boolean };
  /** Internal sync helper used by spawnPatrols & updateHeat */
  _syncSpawnedUnits: (
    targetChasers: number,
    targetCars: number,
    stars: number,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    collisions: CollisionWorld,
    layout: CityLayoutData
  ) => void;
  dispose: () => void;
}

/**
 * Pure helper mapping continuous heat score (0..500) to 0..5 integer stars.
 */
export function computeHeatStars(heatScore: number): number {
  const s = Math.max(0, Math.min(MAX_HEAT_SCORE, heatScore));
  if (s < 20) return 0;
  if (s < 120) return 1;
  if (s < 220) return 2;
  if (s < 320) return 3;
  if (s < 420) return 4;
  return 5;
}

/**
 * Pure helper determining target active foot chasers and armored patrol cars for a given star level (0..5).
 * - Level 1-2: Foot patrols only (3 at Level 1, 5 at Level 2).
 * - Level 3-4: Armored Patrol Cars (2 at Level 3, 3 at Level 4) + 6 tactical chasers.
 * - Level 5: Heavy Response Team (8 heavy shotgun/rifle units + 4 Armored Patrol Cars).
 */
export function computeTargetPatrolCounts(stars: number): {
  targetChasers: number;
  targetCars: number;
} {
  const clamped = Math.max(0, Math.min(5, Math.floor(stars)));
  if (clamped === 0) return { targetChasers: 0, targetCars: 0 };
  if (clamped === 1) return { targetChasers: 3, targetCars: 0 };
  if (clamped === 2) return { targetChasers: 5, targetCars: 0 };
  if (clamped === 3) return { targetChasers: 6, targetCars: 2 };
  if (clamped === 4) return { targetChasers: 7, targetCars: 3 };
  return { targetChasers: MAX_HEAT_CHASERS, targetCars: MAX_PATROL_CARS };
}

/**
 * Pure helper checking whether a world position `(x, z)` is tucked inside a city alley /
 * narrow interior corridor near buildings and away from the exposed main coastal boulevard.
 */
export function isPositionInAlley(
  x: number,
  z: number,
  layout: CityLayoutData
): boolean {
  // Must be inland of the open Ocean Drive coastal boulevard
  if (x > layout.coastalRoadX - layout.roadWidth * 0.65) {
    return false;
  }

  // Check proximity to surrounding buildings: an alley position is close to at least
  // one building wall (< 4.6m from building footprint edge) without being inside it.
  let nearWalls = 0;
  for (let i = 0; i < layout.buildings.length; i++) {
    const b = layout.buildings[i];
    const hw = b.baseWidth * 0.5;
    const hd = b.baseDepth * 0.5;
    const dx = Math.max(0, Math.abs(x - b.x) - hw);
    const dz = Math.max(0, Math.abs(z - b.z) - hd);
    const edgeDist = Math.hypot(dx, dz);
    if (edgeDist > 0.2 && edgeDist < 4.4) {
      nearWalls++;
      if (nearWalls >= 1) return true;
    }
  }
  return false;
}

/**
 * Pure helper finding a guaranteed building-free road/sidewalk spawn coordinate
 * at `desiredDist` from `(playerX, playerZ)` so patrol cars and chasers NEVER spawn inside buildings.
 */
export function findSafeRoadSpawnPoint(
  playerX: number,
  playerZ: number,
  preferredAngle: number,
  desiredDist: number,
  isVehicle: boolean,
  layout: CityLayoutData,
  collisions: CollisionWorld
): { x: number; z: number; yaw: number } {
  const minX = collisions.bounds.minX + 4;
  const maxX = Math.min(layout.coastalRoadX + 3.5, collisions.bounds.maxX - 4);
  const minZ = collisions.bounds.minZ + 6;
  const maxZ = collisions.bounds.maxZ - 6;

  // Candidate road X corridors (Coastal Road + inland North-South avenues between block columns)
  const roadXs: number[] = [layout.coastalRoadX];
  const cellPitch = layout.blockSize + layout.roadWidth;
  for (let col = 0; col < layout.gridCols; col++) {
    const blockCenterX =
      layout.cityMaxX - layout.blockSize / 2 - col * cellPitch;
    const roadCenterX =
      blockCenterX - layout.blockSize / 2 - layout.roadWidth / 2;
    if (roadCenterX > minX + 2) {
      roadXs.push(roadCenterX);
    }
  }

  const isPointClearOfBuildings = (
    px: number,
    pz: number,
    margin: number
  ): boolean => {
    if (px < minX || px > maxX || pz < minZ || pz > maxZ) return false;
    for (let i = 0; i < layout.buildings.length; i++) {
      const b = layout.buildings[i];
      const hw = b.baseWidth * 0.5 + margin;
      const hd = b.baseDepth * 0.5 + margin;
      if (
        px >= b.x - hw &&
        px <= b.x + hw &&
        pz >= b.z - hd &&
        pz <= b.z + hd
      ) {
        return false;
      }
    }
    return true;
  };

  const margin = isVehicle ? 2.4 : 1.1;

  // 1. Try snapping to the nearest North-South road lane at `desiredDist` along `preferredAngle`
  for (let step = 0; step < 12; step++) {
    const angle = preferredAngle + (step * Math.PI) / 6;
    const rawX = playerX + Math.sin(angle) * desiredDist;
    const rawZ = Math.max(
      minZ,
      Math.min(maxZ, playerZ + Math.cos(angle) * desiredDist)
    );

    // Snap X to nearest road corridor
    let bestRoadX = layout.coastalRoadX;
    let bestRoadDiff = Math.abs(rawX - bestRoadX);
    for (let r = 0; r < roadXs.length; r++) {
      const diff = Math.abs(rawX - roadXs[r]);
      if (diff < bestRoadDiff) {
        bestRoadDiff = diff;
        bestRoadX = roadXs[r];
      }
    }

    const laneOffset = isVehicle
      ? (step % 2 === 0 ? 1 : -1) * 1.85
      : (step % 2 === 0 ? 1 : -1) * (layout.roadWidth * 0.5 + 0.85);
    const candX = bestRoadX + laneOffset;
    const candZ = rawZ;

    if (
      isPointClearOfBuildings(candX, candZ, margin) &&
      Math.hypot(candX - playerX, candZ - playerZ) >= 16
    ) {
      const yawToPlayer = Math.atan2(playerX - candX, playerZ - candZ);
      return { x: candX, z: candZ, yaw: yawToPlayer };
    }
  }

  // 2. Fallback: Coastal Road lane north or south of player (always clear of buildings)
  const fallbackZ =
    playerZ > 0
      ? Math.max(minZ, playerZ - desiredDist)
      : Math.min(maxZ, playerZ + desiredDist);
  const fallbackX = layout.coastalRoadX - 1.8;
  const fallbackYaw = Math.atan2(playerX - fallbackX, playerZ - fallbackZ);
  return { x: fallbackX, z: fallbackZ, yaw: fallbackYaw };
}

/**
 * Spawns and activates pooled foot patrol chasers and armored patrol cars (`spawnPatrols`)
 * according to the current Heat star level (0..5), ensuring all units spawn on valid roads
 * outside buildings and within the pre-allocated object caps.
 */
export function spawnPatrols(
  heatSystem: HeatSystemBundle,
  stars: number,
  playerX: number,
  playerZ: number,
  playerYaw: number,
  collisions: CollisionWorld,
  layout: CityLayoutData
): void {
  const { targetChasers, targetCars } = computeTargetPatrolCounts(stars);
  heatSystem._syncSpawnedUnits(
    targetChasers,
    targetCars,
    stars,
    playerX,
    playerZ,
    playerYaw,
    collisions,
    layout
  );
}

const _resolvedXZ = { x: 0, z: 0 };
const _carColResult = {
  x: 0,
  z: 0,
  vx: 0,
  vz: 0,
  hitNormalX: 0,
  hitNormalZ: 0,
  impactIntensity: 0,
};
const _muzzleVec = new THREE.Vector3();
const _targetVec = new THREE.Vector3();

/**
 * Builds the Heat System (`createHeatSystem`):
 * - Pre-allocates 8 tactical patrol / heavy response humanoid rigs and 4 armored patrol cars
 *   with generic diagonal stripe markings and flashing red/cyan-blue roof lightbars.
 * - Synthesizes procedural Web Audio dual-tone emergency sirens and pedestrian panic screams.
 */
export function createHeatSystem(
  scene: THREE.Scene,
  layout: CityLayoutData,
  collisions: CollisionWorld,
  animationsBundle?: EnemyAnimationsBundle
): HeatSystemBundle {
  const animations = animationsBundle ?? createEnemyAnimations();
  const group = new THREE.Group();
  group.name = 'NeonCoastHeatPatrols';
  scene.add(group);

  const disposables: Array<{ dispose: () => void }> = [];
  const rand = createSeededRandom(2088);

  let enabled = true;
  let heatScore = 0; // 0..500
  let inSight = false;
  let outOfSightTimer = 0;
  let isCoolingDown = false;
  let playerInAlley = false;
  let carChangeBonusTimer = 0;
  let lastKnownCarIndex = -1;
  let pulsePhase = 0;
  let shotHeatCooldown = 0;
  let trafficHeatCooldown = 0;

  // ---------------------------------------------------------------------------
  // 1. Procedural Web Audio Siren & Pedestrian Panic Scream Synthesizer
  // ---------------------------------------------------------------------------
  let audioCtx: AudioContext | null = null;
  let sirenOscA: OscillatorNode | null = null;
  let sirenOscB: OscillatorNode | null = null;
  let sirenGain: GainNode | null = null;
  let audioDisposed = false;

  const ensureAudio = (): AudioContext | null => {
    if (audioDisposed || typeof window === 'undefined') return null;
    if (!audioCtx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        audioCtx = new AudioCtor();
      } catch {
        return null;
      }
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  };

  const playPanicScream = (masterVolume: number) => {
    if (masterVolume <= 0.01) return;
    const ctx = ensureAudio();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Synthesize 2 brief formant-filtered vocal panic shrieks
    for (let v = 0; v < 2; v++) {
      const start = now + v * 0.08;
      const dur = 0.26 + v * 0.06;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const baseFreq = v === 0 ? 740 : 620;
      osc.frequency.setValueAtTime(baseFreq, start);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.42, start + dur * 0.38);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.82, start + dur);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450, start);
      filter.Q.setValueAtTime(3.2, start);

      const gain = ctx.createGain();
      const peak = 0.095 * masterVolume;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    }
  };

  const updateSirenAudio = (
    stars: number,
    closestUnitDist: number,
    masterVolume: number,
    sirenTime: number
  ) => {
    if (!enabled || stars <= 0 || masterVolume <= 0.01) {
      if (sirenGain && audioCtx) {
        sirenGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.08);
      }
      return;
    }

    const ctx = ensureAudio();
    if (!ctx) return;

    if (!sirenOscA || !sirenOscB || !sirenGain) {
      try {
        sirenOscA = ctx.createOscillator();
        sirenOscB = ctx.createOscillator();
        sirenOscA.type = 'triangle';
        sirenOscB.type = 'sine';

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 950;
        filter.Q.value = 1.8;

        sirenGain = ctx.createGain();
        sirenGain.gain.value = 0.0001;

        sirenOscA.connect(filter);
        sirenOscB.connect(filter);
        filter.connect(sirenGain);
        sirenGain.connect(ctx.destination);

        sirenOscA.start();
        sirenOscB.start();
      } catch {
        return;
      }
    }

    const now = ctx.currentTime;
    // Wail cycle at Level 1-2, faster Yelp/Interceptor dual-tone at Level 3-5
    const wailFreq =
      stars >= 3
        ? 640 + Math.sin(sirenTime * 5.8) * 260
        : 560 + Math.sin(sirenTime * 2.2) * 190;
    const yelpHarmonic = wailFreq * 1.33;

    sirenOscA.frequency.setTargetAtTime(wailFreq, now, 0.04);
    sirenOscB.frequency.setTargetAtTime(yelpHarmonic, now, 0.04);

    const distAtten = 1 / (1 + Math.max(0, closestUnitDist - 8) * 0.045);
    const levelBoost = stars >= 3 ? 1.0 : 0.45;
    const targetGain = Math.min(
      0.08,
      0.065 * masterVolume * distAtten * levelBoost
    );
    sirenGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), now, 0.06);
  };

  // ---------------------------------------------------------------------------
  // 2. Pooled Foot Patrol & Heavy Response Units (MAX_HEAT_CHASERS = 8)
  // ---------------------------------------------------------------------------
  const chasers: HeatChaserInstance[] = [];
  const hitTargetsPool: EnemyHitTarget[] = [];

  for (let i = 0; i < MAX_HEAT_CHASERS; i++) {
    const archetype: EnemyArchetype =
      i >= 4 ? 'heavy' : i % 2 === 0 ? 'shooter' : 'thug';
    const rig = animations.createRigForArchetype(archetype, 200 + i);
    // Tint tactical patrol / heavy response units in deep navy-cobalt & slate armor
    rig.jacketMat.color.setHex(i >= 4 ? 0x1e3a8a : 0x1e293b);
    rig.pantsMat.color.setHex(0x0f172a);
    rig.root.visible = false;
    group.add(rig.root);

    chasers.push({
      id: 200 + i,
      active: false,
      tier: 'patrol_guard',
      weaponId: 'pistol',
      rig,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      health: 80,
      maxHealth: 80,
      state: 'chase',
      fireCooldown: 0.4,
      staggerTimer: 0,
      deathTimer: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Pooled Armored Patrol Cars with Generic Markings & Lightbars (MAX_PATROL_CARS = 4)
  // ---------------------------------------------------------------------------
  const patrolCars: ArmoredPatrolCarInstance[] = [];
  const patrolCarCentersPool: Array<{ x: number; y: number; z: number }> = [];

  const bodyGeo = new THREE.BoxGeometry(1.78, 0.62, 3.85);
  bodyGeo.translate(0, 0.46, 0);
  const cabinGeo = new THREE.BoxGeometry(1.54, 0.48, 1.95);
  cabinGeo.translate(0, 0.96, -0.15);
  const ramBumperGeo = new THREE.BoxGeometry(1.86, 0.42, 0.34);
  ramBumperGeo.translate(0, 0.38, 1.98);
  // Generic diagonal tactical stripe along doors (no real police logos or names)
  const doorStripeGeo = new THREE.BoxGeometry(1.81, 0.22, 1.45);
  doorStripeGeo.translate(0, 0.48, 0.05);
  const hoodStripeGeo = new THREE.BoxGeometry(0.92, 0.04, 1.15);
  hoodStripeGeo.translate(0, 0.78, 1.18);
  const lightbarBaseGeo = new THREE.BoxGeometry(1.18, 0.08, 0.28);
  lightbarBaseGeo.translate(0, 1.24, -0.05);
  const beaconPodGeo = new THREE.BoxGeometry(0.48, 0.11, 0.24);
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.26, 12);
  wheelGeo.rotateZ(Math.PI / 2);

  const armoredBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x111827,
    roughness: 0.28,
    metalness: 0.68,
    clearcoat: 0.85,
  });
  const armoredCabinMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e293b,
    roughness: 0.2,
    metalness: 0.45,
    clearcoat: 0.9,
  });
  const genericStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.35,
    metalness: 0.15,
  });
  const ramBumperMat = new THREE.MeshStandardMaterial({
    color: 0x090d16,
    roughness: 0.5,
    metalness: 0.8,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f19,
    roughness: 0.75,
  });

  disposables.push(
    bodyGeo,
    cabinGeo,
    ramBumperGeo,
    doorStripeGeo,
    hoodStripeGeo,
    lightbarBaseGeo,
    beaconPodGeo,
    wheelGeo,
    armoredBodyMat,
    armoredCabinMat,
    genericStripeMat,
    ramBumperMat,
    wheelMat
  );

  for (let cIdx = 0; cIdx < MAX_PATROL_CARS; cIdx++) {
    const carGroup = new THREE.Group();
    carGroup.name = `NeonCoastArmoredPatrolCar_${cIdx}`;
    carGroup.visible = false;

    const chassis = new THREE.Mesh(bodyGeo, armoredBodyMat);
    chassis.castShadow = true;
    chassis.receiveShadow = true;

    const cabin = new THREE.Mesh(cabinGeo, armoredCabinMat);
    cabin.castShadow = true;

    const ramBumper = new THREE.Mesh(ramBumperGeo, ramBumperMat);
    const doorStripe = new THREE.Mesh(doorStripeGeo, genericStripeMat);
    const hoodStripe = new THREE.Mesh(hoodStripeGeo, genericStripeMat);
    const lightbarBase = new THREE.Mesh(lightbarBaseGeo, ramBumperMat);

    const redBeaconMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.2, 0.2, 0.35),
      toneMapped: false,
    });
    const blueBeaconMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.15, 1.4, 2.4),
      toneMapped: false,
    });
    disposables.push(redBeaconMat, blueBeaconMat);

    const leftBeacon = new THREE.Mesh(beaconPodGeo, redBeaconMat);
    leftBeacon.position.set(-0.32, 1.3, -0.05);
    const rightBeacon = new THREE.Mesh(beaconPodGeo, blueBeaconMat);
    rightBeacon.position.set(0.32, 1.3, -0.05);

    const beaconLight = new THREE.PointLight(0xff2a55, 0, 18, 1.6);
    beaconLight.position.set(0, 1.65, -0.05);

    const wheelOffsets = [
      [-0.86, 0.28, 1.22],
      [0.86, 0.28, 1.22],
      [-0.86, 0.28, -1.22],
      [0.86, 0.28, -1.22],
    ];
    const wheelMeshes: THREE.Mesh[] = [];
    for (let w = 0; w < wheelOffsets.length; w++) {
      const wm = new THREE.Mesh(wheelGeo, wheelMat);
      wm.position.set(
        wheelOffsets[w][0],
        wheelOffsets[w][1],
        wheelOffsets[w][2]
      );
      carGroup.add(wm);
      wheelMeshes.push(wm);
    }

    carGroup.add(
      chassis,
      cabin,
      ramBumper,
      doorStripe,
      hoodStripe,
      lightbarBase,
      leftBeacon,
      rightBeacon,
      beaconLight
    );
    group.add(carGroup);

    patrolCars.push({
      id: 300 + cIdx,
      active: false,
      role: cIdx % 2 === 0 ? 'chaser' : 'roadblock',
      group: carGroup,
      redBeaconMat,
      blueBeaconMat,
      beaconLight,
      wheelMeshes,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      health: 240,
      maxHealth: 240,
    });
  }

  // ---------------------------------------------------------------------------
  // 4. Spawn & Level Escalation Logic (`_syncSpawnedUnits`)
  // ---------------------------------------------------------------------------
  const configureChaserForStars = (
    unit: HeatChaserInstance,
    index: number,
    stars: number
  ) => {
    if (stars >= 5) {
      // Level 5: Heavy Response Team with Shotguns and Assault Rifles
      unit.tier = 'heavy_response';
      unit.weaponId = index % 2 === 0 ? 'assault_rifle' : 'shotgun';
      unit.maxHealth = 145;
      unit.health = 145;
      unit.rig.jacketMat.color.setHex(0x1e3a8a); // Heavy cobalt-obsidian tactical vest
    } else if (stars >= 2) {
      // Level 2-4: Tactical Patrol with SMGs and Pistols
      unit.tier = 'tactical_patrol';
      unit.weaponId = index % 2 === 0 ? 'smg' : 'pistol';
      unit.maxHealth = 95;
      unit.health = 95;
      unit.rig.jacketMat.color.setHex(0x1e293b);
    } else {
      // Level 1: Foot Patrol Guards with Pistols
      unit.tier = 'patrol_guard';
      unit.weaponId = 'pistol';
      unit.maxHealth = 70;
      unit.health = 70;
      unit.rig.jacketMat.color.setHex(0x334155);
    }
  };

  const _syncSpawnedUnits = (
    targetChasers: number,
    targetCars: number,
    stars: number,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    colWorld: CollisionWorld,
    cityLayout: CityLayoutData
  ) => {
    if (!enabled || stars <= 0) {
      for (let i = 0; i < chasers.length; i++) {
        chasers[i].active = false;
        chasers[i].rig.root.visible = false;
      }
      for (let i = 0; i < patrolCars.length; i++) {
        patrolCars[i].active = false;
        patrolCars[i].group.visible = false;
        patrolCars[i].beaconLight.intensity = 0;
      }
      return;
    }

    // 1. Sync Armored Patrol Cars (Level 3+)
    for (let c = 0; c < patrolCars.length; c++) {
      const car = patrolCars[c];
      if (c < targetCars) {
        const distFromPlayer = Math.hypot(car.x - playerX, car.z - playerZ);
        if (!car.active || distFromPlayer > 78) {
          car.active = true;
          car.role = c % 2 === 0 ? 'chaser' : 'roadblock';
          car.maxHealth = stars >= 5 ? 300 : 220;
          car.health = car.maxHealth;
          // Roadblock cars spawn ahead of player heading; chasers spawn behind/flank
          const fwdAngle = Math.atan2(-Math.sin(playerYaw), -Math.cos(playerYaw));
          const spawnAngle =
            car.role === 'roadblock'
              ? fwdAngle + (c - 1) * 0.25
              : fwdAngle + Math.PI + (c % 2 === 0 ? 0.45 : -0.45);
          const spawnDist = car.role === 'roadblock' ? 28 : 25;
          const pt = findSafeRoadSpawnPoint(
            playerX,
            playerZ,
            spawnAngle,
            spawnDist,
            true,
            cityLayout,
            colWorld
          );
          car.x = pt.x;
          car.z = pt.z;
          car.y = colWorld.groundHeightAt(car.x, car.z);
          // Roadblock cars park broadside across the lane
          car.yaw =
            car.role === 'roadblock' ? pt.yaw + Math.PI * 0.5 : pt.yaw;
          car.speed = 0;
          car.group.visible = true;
          car.group.position.set(car.x, car.y, car.z);
          car.group.rotation.y = car.yaw;
        }
      } else if (car.active) {
        car.active = false;
        car.group.visible = false;
        car.beaconLight.intensity = 0;
      }
    }

    // 2. Sync Foot Patrol & Heavy Response Chasers
    for (let i = 0; i < chasers.length; i++) {
      const u = chasers[i];
      if (i < targetChasers) {
        const distFromPlayer = Math.hypot(u.x - playerX, u.z - playerZ);
        if (!u.active || distFromPlayer > 68) {
          u.active = true;
          u.state = 'chase';
          u.deathTimer = 0;
          u.staggerTimer = 0;
          u.fireCooldown = 0.35 + (i % 3) * 0.18;
          configureChaserForStars(u, i, stars);

          const angle =
            (i / Math.max(1, targetChasers)) * Math.PI * 2 + rand() * 0.4;
          const pt = findSafeRoadSpawnPoint(
            playerX,
            playerZ,
            angle,
            23 + (i % 3) * 4,
            false,
            cityLayout,
            colWorld
          );
          u.x = pt.x;
          u.z = pt.z;
          u.y = colWorld.groundHeightAt(u.x, u.z);
          u.yaw = pt.yaw;
          u.rig.root.visible = true;
          u.rig.root.position.set(u.x, u.y, u.z);
          u.rig.root.rotation.y = u.yaw;
          animations.resetRigPose(u.rig);
        } else {
          // Upgrade existing active unit tier if heat stars escalated
          const expectedTier: HeatUnitTier =
            stars >= 5
              ? 'heavy_response'
              : stars >= 2
              ? 'tactical_patrol'
              : 'patrol_guard';
          if (u.tier !== expectedTier && u.state !== 'dead') {
            configureChaserForStars(u, i, stars);
          }
        }
      } else if (u.active) {
        u.active = false;
        u.rig.root.visible = false;
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 5. Heat Event Triggers & Damage Handling
  // ---------------------------------------------------------------------------
  const addHeatScore = (points: number) => {
    if (!enabled || points <= 0) return;
    heatScore = Math.min(MAX_HEAT_SCORE, heatScore + points);
    inSight = true;
    outOfSightTimer = 0;
    isCoolingDown = false;
  };

  const addHeatFromEnemyDefeat = () => {
    addHeatScore(75);
  };

  const addHeatFromEnemyHit = () => {
    addHeatScore(16);
  };

  const addHeatFromShotNearPedestrians = (panickedCount: number) => {
    if (!enabled || panickedCount <= 0) return;
    if (shotHeatCooldown <= 0) {
      addHeatScore(36 + Math.min(34, panickedCount * 7));
      shotHeatCooldown = 0.65;
    }
  };

  const addHeatFromTrafficHit = (intensity = 1.0) => {
    if (!enabled) return;
    if (trafficHeatCooldown <= 0) {
      addHeatScore(Math.round(38 * Math.max(0.5, Math.min(2.0, intensity))));
      trafficHeatCooldown = 0.75;
    }
  };

  const notifyPlayerChangedCar = (newCarIndex: number) => {
    if (!enabled) return;
    if (
      lastKnownCarIndex !== -1 &&
      newCarIndex !== lastKnownCarIndex &&
      heatScore > 0
    ) {
      carChangeBonusTimer = 8.0;
      // Changing car drops immediate pursuit heat and accelerates cooldown
      outOfSightTimer = Math.max(
        outOfSightTimer,
        HEAT_COOLDOWN_DELAY_SECONDS * 0.72
      );
      heatScore = Math.max(0, heatScore - 85);
    }
    lastKnownCarIndex = newCarIndex;
  };

  const resetHeat = () => {
    heatScore = 0;
    inSight = false;
    outOfSightTimer = 0;
    isCoolingDown = false;
    carChangeBonusTimer = 0;
    for (let i = 0; i < chasers.length; i++) {
      chasers[i].active = false;
      chasers[i].rig.root.visible = false;
    }
    for (let i = 0; i < patrolCars.length; i++) {
      patrolCars[i].active = false;
      patrolCars[i].group.visible = false;
      patrolCars[i].beaconLight.intensity = 0;
    }
    updateSirenAudio(0, 999, 0, 0);
  };

  const getHitTargets = (): EnemyHitTarget[] => {
    hitTargetsPool.length = 0;
    if (!enabled) return hitTargetsPool;

    for (let i = 0; i < chasers.length; i++) {
      const u = chasers[i];
      if (!u.active || u.state === 'dead') continue;
      hitTargetsPool.push({
        id: u.id,
        x: u.x,
        y: u.y,
        z: u.z,
        height: 1.72,
        radius: u.tier === 'heavy_response' ? 0.46 : 0.4,
      });
    }
    return hitTargetsPool;
  };

  const getPatrolCarCenters = (): Array<{ x: number; y: number; z: number }> => {
    patrolCarCentersPool.length = 0;
    if (!enabled) return patrolCarCentersPool;
    for (let i = 0; i < patrolCars.length; i++) {
      const c = patrolCars[i];
      if (c.active) {
        patrolCarCentersPool.push({ x: c.x, y: c.y, z: c.z });
      }
    }
    return patrolCarCentersPool;
  };

  const applyDamageToHeatUnit = (
    unitId: number,
    baseDamage: number,
    isHeadshot: boolean
  ): { appliedDamage: number; killed: boolean } => {
    if (!enabled) return { appliedDamage: 0, killed: false };

    for (let i = 0; i < chasers.length; i++) {
      const u = chasers[i];
      if (u.id === unitId && u.active && u.state !== 'dead') {
        const mult = isHeadshot ? HEADSHOT_DAMAGE_MULTIPLIER : 1.0;
        const applied = Math.round(baseDamage * mult);
        u.health = Math.max(0, u.health - applied);
        u.staggerTimer = 0.24;
        if (u.health <= 0) {
          u.state = 'dead';
          u.deathTimer = 0;
          // Defeating a patrol responder escalates heat!
          addHeatScore(65);
          return { appliedDamage: applied, killed: true };
        }
        addHeatScore(12);
        return { appliedDamage: applied, killed: false };
      }
    }
    return { appliedDamage: 0, killed: false };
  };

  const bundle: HeatSystemBundle & {
    _internal: {
      layout: CityLayoutData;
      animations: EnemyAnimationsBundle;
      playPanicScream: (vol: number) => void;
      updateSirenAudio: (
        stars: number,
        dist: number,
        vol: number,
        t: number
      ) => void;
      getState: () => {
        enabled: boolean;
        heatScore: number;
        inSight: boolean;
        outOfSightTimer: number;
        isCoolingDown: boolean;
        playerInAlley: boolean;
        carChangeBonusTimer: number;
        pulsePhase: number;
        shotHeatCooldown: number;
        trafficHeatCooldown: number;
      };
      setState: (patch: Partial<{
        heatScore: number;
        inSight: boolean;
        outOfSightTimer: number;
        isCoolingDown: boolean;
        playerInAlley: boolean;
        carChangeBonusTimer: number;
        pulsePhase: number;
        shotHeatCooldown: number;
        trafficHeatCooldown: number;
      }>) => void;
    };
  } = {
    group,
    chasers,
    patrolCars,
    getStars: () => (enabled ? computeHeatStars(heatScore) : 0),
    getHeatScore: () => (enabled ? heatScore : 0),
    setHeatScore: (score: number) => {
      heatScore = Math.max(0, Math.min(MAX_HEAT_SCORE, score));
      if (heatScore <= 0) {
        resetHeat();
      }
    },
    isInSight: () => inSight,
    getOutOfSightTimer: () => outOfSightTimer,
    isCoolingDown: () => isCoolingDown,
    isPlayerInAlley: () => playerInAlley,
    isEnabled: () => enabled,
    setEnabled: (next: boolean) => {
      enabled = next;
      group.visible = enabled;
      if (!enabled) {
        resetHeat();
      }
    },
    getActiveChaserCount: () => {
      if (!enabled) return 0;
      let c = 0;
      for (let i = 0; i < chasers.length; i++) {
        if (chasers[i].active && chasers[i].state !== 'dead') c++;
      }
      return c;
    },
    getActivePatrolCarCount: () => {
      if (!enabled) return 0;
      let c = 0;
      for (let i = 0; i < patrolCars.length; i++) {
        if (patrolCars[i].active) c++;
      }
      return c;
    },
    addHeatFromEnemyDefeat,
    addHeatFromEnemyHit,
    addHeatFromShotNearPedestrians,
    addHeatFromTrafficHit,
    notifyPlayerChangedCar,
    resetHeat,
    getHitTargets,
    getPatrolCarCenters,
    applyDamageToHeatUnit,
    _syncSpawnedUnits,
    dispose: () => {
      audioDisposed = true;
      try {
        sirenOscA?.stop();
        sirenOscB?.stop();
      } catch {
        // Ignore if already stopped
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
      audioCtx = null;
      disposables.forEach((d) => d.dispose());
      if (group.parent) group.parent.remove(group);
    },
    _internal: {
      layout,
      animations,
      playPanicScream,
      updateSirenAudio,
      getState: () => ({
        enabled,
        heatScore,
        inSight,
        outOfSightTimer,
        isCoolingDown,
        playerInAlley,
        carChangeBonusTimer,
        pulsePhase,
        shotHeatCooldown,
        trafficHeatCooldown,
      }),
      setState: (patch) => {
        if (patch.heatScore !== undefined) heatScore = patch.heatScore;
        if (patch.inSight !== undefined) inSight = patch.inSight;
        if (patch.outOfSightTimer !== undefined)
          outOfSightTimer = patch.outOfSightTimer;
        if (patch.isCoolingDown !== undefined)
          isCoolingDown = patch.isCoolingDown;
        if (patch.playerInAlley !== undefined)
          playerInAlley = patch.playerInAlley;
        if (patch.carChangeBonusTimer !== undefined)
          carChangeBonusTimer = patch.carChangeBonusTimer;
        if (patch.pulsePhase !== undefined) pulsePhase = patch.pulsePhase;
        if (patch.shotHeatCooldown !== undefined)
          shotHeatCooldown = patch.shotHeatCooldown;
        if (patch.trafficHeatCooldown !== undefined)
          trafficHeatCooldown = patch.trafficHeatCooldown;
      },
    },
  };

  return bundle;
}

/**
 * Per-frame Heat System update (`updateHeat`):
 * - Evaluates 0-5 star level, spawns/repositions patrol chasers and armored patrol cars (`spawnPatrols`)
 * - Checks 3D line-of-sight from patrol units/cars to player
 * - Advances 20-second out-of-sight cooldown timer (2.5x faster when hiding in an alley or after changing cars)
 * - Drives Armored Patrol Car pursuit & roadblock AI, flashing red/blue lightbars, and procedural Web Audio siren
 * - Drives Foot Patrol & Level 5 Heavy Response Team combat AI
 * - Updates the top-right Heat HUD and subtle high-heat screen pulse (`createHeatHUD`)
 */
export function updateHeat(
  heatSystem: HeatSystemBundle,
  ctx: HeatUpdateContext
): void {
  const internal = (
    heatSystem as HeatSystemBundle & {
      _internal: {
        layout: CityLayoutData;
        animations: EnemyAnimationsBundle;
        playPanicScream: (vol: number) => void;
        updateSirenAudio: (
          stars: number,
          dist: number,
          vol: number,
          t: number
        ) => void;
        getState: () => {
          enabled: boolean;
          heatScore: number;
          inSight: boolean;
          outOfSightTimer: number;
          isCoolingDown: boolean;
          playerInAlley: boolean;
          carChangeBonusTimer: number;
          pulsePhase: number;
          shotHeatCooldown: number;
          trafficHeatCooldown: number;
        };
        setState: (
          patch: Partial<{
            heatScore: number;
            inSight: boolean;
            outOfSightTimer: number;
            isCoolingDown: boolean;
            playerInAlley: boolean;
            carChangeBonusTimer: number;
            pulsePhase: number;
            shotHeatCooldown: number;
            trafficHeatCooldown: number;
          }>
        ) => void;
      };
    }
  )._internal;

  const state = internal.getState();
  const dt = Math.min(Math.max(ctx.delta, 0.001), 0.1);

  if (!state.enabled) {
    ctx.heatHUD.update({
      visible: false,
      stars: 0,
      heatScore: 0,
      inSight: false,
      outOfSightTimer: 0,
      cooldownDelay: HEAT_COOLDOWN_DELAY_SECONDS,
      isCoolingDown: false,
      inAlley: false,
      carChangeBonusTimer: 0,
      activeChasers: 0,
      activePatrolCars: 0,
      pulsePhase: 0,
    });
    return;
  }

  let {
    heatScore,
    outOfSightTimer,
    isCoolingDown,
    carChangeBonusTimer,
    pulsePhase,
    shotHeatCooldown,
    trafficHeatCooldown,
  } = state;

  const timerDt = Math.min(Math.max(ctx.delta, 0.001), 1.0);
  if (shotHeatCooldown > 0) {
    shotHeatCooldown = Math.max(0, shotHeatCooldown - timerDt);
  }
  if (trafficHeatCooldown > 0) {
    trafficHeatCooldown = Math.max(0, trafficHeatCooldown - timerDt);
  }
  if (carChangeBonusTimer > 0) {
    carChangeBonusTimer = Math.max(0, carChangeBonusTimer - timerDt);
  }

  // Trigger panic scream sound if shotHeatCooldown was just set on this frame
  if (shotHeatCooldown > 0.63) {
    internal.playPanicScream(ctx.masterVolume);
  }

  pulsePhase += dt * 11.5;

  const px = ctx.playerX;
  const py = ctx.playerY;
  const pz = ctx.playerZ;
  const inAlley = isPositionInAlley(px, pz, internal.layout);
  const stars = computeHeatStars(heatScore);

  // 1. Spawn or despawn patrol units & armored patrol cars for current star level
  spawnPatrols(
    heatSystem,
    stars,
    px,
    pz,
    ctx.playerYaw,
    ctx.collisions,
    internal.layout
  );

  let anyUnitSeesPlayer = false;
  let closestUnitDist = 999;

  // 2. Update Armored Patrol Cars (Level 3+): Flashing Lightbars, Roadblock & Pursuit AI
  const lightbarRedTurn = Math.sin(pulsePhase * 1.4) >= 0;

  for (let c = 0; c < heatSystem.patrolCars.length; c++) {
    const car = heatSystem.patrolCars[c];
    if (!car.active) continue;

    // Alternating red/cyan-blue roof lightbar flash
    if (lightbarRedTurn) {
      car.redBeaconMat.color.setRGB(2.4, 0.18, 0.35);
      car.blueBeaconMat.color.setRGB(0.05, 0.25, 0.55);
      car.beaconLight.color.setHex(0xff2a55);
    } else {
      car.redBeaconMat.color.setRGB(0.45, 0.06, 0.12);
      car.blueBeaconMat.color.setRGB(0.15, 1.5, 2.5);
      car.beaconLight.color.setHex(0x00d2ff);
    }
    car.beaconLight.intensity = 3.2;

    const dx = px - car.x;
    const dz = pz - car.z;
    const dist = Math.hypot(dx, dz);
    if (dist < closestUnitDist) closestUnitDist = dist;

    // Check line-of-sight from patrol car to player
    if (
      !ctx.playerIsDead &&
      dist <= 36 &&
      ctx.cover.checkLineOfSight(car.x, car.y + 1.3, car.z, px, py, pz)
    ) {
      anyUnitSeesPlayer = true;
    }

    if (!ctx.isPhotoMode && !ctx.playerIsDead) {
      if (car.role === 'chaser') {
        // Chase player along roads, stopping at 9.5m standoff distance
        const targetDist = 9.5;
        if (dist > targetDist) {
          const desiredYaw = Math.atan2(dx, dz);
          let yawDiff = desiredYaw - car.yaw;
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
          car.yaw += yawDiff * Math.min(1, dt * 3.8);

          const maxCarSpeed = stars >= 5 ? 16.5 : 13.5;
          car.speed = Math.min(maxCarSpeed, car.speed + 12 * dt);
        } else {
          car.speed = Math.max(0, car.speed - 18 * dt);
        }
      } else {
        // Roadblock car: hold position blocking the lane, or reposition if player passes far away
        car.speed = Math.max(0, car.speed - 20 * dt);
      }

      if (car.speed > 0.05) {
        const vx = Math.sin(car.yaw) * car.speed;
        const vz = Math.cos(car.yaw) * car.speed;
        const nextX = car.x + vx * dt;
        const nextZ = car.z + vz * dt;

        // Enforce building & ocean collision so patrol cars never enter buildings
        ctx.vehicleCollisions.resolveVehicleMovement(
          car.x,
          car.z,
          nextX,
          nextZ,
          vx,
          vz,
          _carColResult
        );
        car.x = _carColResult.x;
        car.z = _carColResult.z;
        car.y = ctx.collisions.groundHeightAt(car.x, car.z);

        // Rotate wheels
        for (let w = 0; w < car.wheelMeshes.length; w++) {
          car.wheelMeshes[w].rotation.x += car.speed * dt * 2.2;
        }
      }

      car.group.position.set(car.x, car.y, car.z);
      car.group.rotation.y = car.yaw;
    }
  }

  // 3. Update Foot Patrol & Level 5 Heavy Response Chasers
  let activeShooters = 0;
  for (let i = 0; i < heatSystem.chasers.length; i++) {
    const u = heatSystem.chasers[i];
    if (!u.active) continue;

    const distToCam = Math.hypot(
      ctx.cameraPos.x - u.x,
      ctx.cameraPos.z - u.z
    );

    if (u.state === 'dead') {
      u.deathTimer += dt;
      const deathProg = Math.min(1, u.deathTimer / 0.45);
      const fadeAlpha =
        u.deathTimer < 4.0
          ? 1
          : Math.max(0, 1 - (u.deathTimer - 4.0) / 2.0);
      internal.animations.updateRigAnimation(
        u.rig,
        'dead',
        0,
        dt,
        distToCam,
        0,
        deathProg,
        fadeAlpha
      );
      if (u.deathTimer >= 6.0) {
        // Recycle slot for a fresh patrol unit if heat is still active
        u.active = false;
        u.rig.root.visible = false;
      }
      continue;
    }

    if (u.fireCooldown > 0) {
      u.fireCooldown = Math.max(0, u.fireCooldown - dt);
    }

    if (u.staggerTimer > 0) {
      u.staggerTimer = Math.max(0, u.staggerTimer - dt);
      internal.animations.updateRigAnimation(
        u.rig,
        'stagger',
        0,
        dt,
        distToCam,
        1 - u.staggerTimer / 0.24,
        0,
        1
      );
      continue;
    }

    const dx = px - u.x;
    const dz = pz - u.z;
    const dist = Math.hypot(dx, dz);
    if (dist < closestUnitDist) closestUnitDist = dist;

    const hasLOS =
      !ctx.playerIsDead &&
      dist <= 32 &&
      ctx.cover.checkLineOfSight(
        u.x,
        u.y + 1.45,
        u.z,
        px,
        py,
        pz,
        ctx.vehicles
      );

    if (hasLOS) {
      anyUnitSeesPlayer = true;
    }

    const desiredYaw = Math.atan2(dx, dz);
    let yawDiff = desiredYaw - u.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    u.yaw += yawDiff * Math.min(1, dt * 8.5);
    u.rig.root.rotation.y = u.yaw;

    const maxAttackRange =
      u.weaponId === 'assault_rifle'
        ? 30
        : u.weaponId === 'smg'
        ? 24
        : u.weaponId === 'shotgun'
        ? 18
        : 22;
    const preferredStopDist = u.weaponId === 'shotgun' ? 8.5 : 13.5;

    let pose: EnemyAnimPose = 'chase';
    let moveSpeed = 0;

    if (
      hasLOS &&
      dist <= maxAttackRange &&
      activeShooters < MAX_HEAT_CONCURRENT_SHOOTERS
    ) {
      u.state = 'attack';
      activeShooters++;
      pose = 'aim';

      if (dist > preferredStopDist) {
        moveSpeed = 2.4;
      }

      if (u.fireCooldown <= 0 && !ctx.playerIsDead && !ctx.isPhotoMode) {
        u.fireCooldown =
          u.weaponId === 'smg'
            ? 0.24
            : u.weaponId === 'assault_rifle'
            ? 0.28
            : u.weaponId === 'shotgun'
            ? 1.05
            : 0.62;
        internal.animations.triggerRigMuzzleFlash(u.rig);
        ctx.weaponAudio.playShot(u.weaponId);

        _muzzleVec.set(
          u.x + Math.sin(u.yaw) * 0.55,
          u.y + 1.38,
          u.z + Math.cos(u.yaw) * 0.55
        );

        const hitProb = computeEnemyHitProbability(
          dist,
          maxAttackRange,
          ctx.difficulty
        );
        if (Math.random() < hitProb) {
          _targetVec.set(px, py - 0.15, pz);
          const baseDmg =
            u.weaponId === 'shotgun'
              ? 13
              : u.weaponId === 'assault_rifle'
              ? 9
              : 6;
          ctx.playerHealth.applyDamage(baseDmg, u.x, u.z);
        } else {
          _targetVec.set(
            px + (Math.random() - 0.5) * 1.8,
            py + (Math.random() - 0.5) * 1.1,
            pz + (Math.random() - 0.5) * 1.8
          );
        }
        ctx.hitEffects.spawnTracer(_muzzleVec, _targetVec);
      }
    } else {
      u.state = 'chase';
      moveSpeed = u.tier === 'heavy_response' ? 3.8 : 4.5;
      pose = 'chase';
    }

    if (moveSpeed > 0.05 && dist > 3.2 && !ctx.isPhotoMode) {
      const step = Math.min(dist - 2.5, moveSpeed * dt);
      const candX = u.x + (dx / dist) * step;
      const candZ = u.z + (dz / dist) * step;
      ctx.collisions.resolvePosition(u.x, u.z, candX, candZ, _resolvedXZ);
      u.x = _resolvedXZ.x;
      u.z = _resolvedXZ.z;
      u.y = ctx.collisions.groundHeightAt(u.x, u.z);
      u.rig.root.position.set(u.x, u.y, u.z);
    }

    internal.animations.updateRigAnimation(
      u.rig,
      pose,
      moveSpeed,
      dt,
      distToCam,
      0,
      0,
      1
    );
  }

  // 4. Cooldown Logic: 20s out of sight, 2.5x faster in an alley or after changing cars
  let inSightNow = anyUnitSeesPlayer;
  if (heatScore <= 0) {
    inSightNow = false;
    outOfSightTimer = 0;
    isCoolingDown = false;
  } else if (inSightNow) {
    outOfSightTimer = 0;
    isCoolingDown = false;
  } else {
    const fastMultiplier =
      (inAlley ? 2.5 : 1.0) * (carChangeBonusTimer > 0 ? 2.2 : 1.0);
    outOfSightTimer += dt * fastMultiplier;

    if (outOfSightTimer >= HEAT_COOLDOWN_DELAY_SECONDS) {
      isCoolingDown = true;
      const coolRate = 32 * fastMultiplier; // base 32 pts/s, up to 80+ pts/s in alley / new car
      heatScore = Math.max(0, heatScore - coolRate * dt);
      if (heatScore <= 0) {
        heatScore = 0;
        isCoolingDown = false;
        outOfSightTimer = 0;
      }
    }
  }

  const finalStars = computeHeatStars(heatScore);

  // 5. Update Procedural Web Audio Siren
  internal.updateSirenAudio(
    finalStars,
    closestUnitDist,
    ctx.masterVolume,
    pulsePhase * 0.1
  );

  // 6. Save Internal State & Sync Top-Right Heat HUD
  internal.setState({
    heatScore,
    inSight: inSightNow,
    outOfSightTimer,
    isCoolingDown,
    playerInAlley: inAlley,
    carChangeBonusTimer,
    pulsePhase,
    shotHeatCooldown,
    trafficHeatCooldown,
  });

  ctx.heatHUD.update({
    visible: ctx.hudEnabled && !ctx.isCinematic && !ctx.isPhotoMode,
    stars: finalStars,
    heatScore,
    inSight: inSightNow,
    outOfSightTimer,
    cooldownDelay: HEAT_COOLDOWN_DELAY_SECONDS,
    isCoolingDown,
    inAlley,
    carChangeBonusTimer,
    activeChasers: heatSystem.getActiveChaserCount(),
    activePatrolCars: heatSystem.getActivePatrolCarCount(),
    pulsePhase,
  });
}
