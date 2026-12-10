import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';
import { CollisionWorld } from './setupCollisions';
import { DifficultyLevel } from './moodConfig';
import { CoverBundle, CoverSpot } from './createCover';
import {
  createEnemyAnimations,
  EnemyAnimationsBundle,
  EnemyAnimPose,
  EnemyArchetype,
  EnemyRigInstance,
} from './createEnemyAnimations';
import { PlayerHealthBundle } from './createPlayerHealth';
import { HitEffectsBundle } from './createHitEffects';
import { WeaponAudioBundle } from './createWeaponAudio';

export type EnemyAIState =
  | 'patrol'
  | 'suspicious'
  | 'alert'
  | 'chase'
  | 'attack'
  | 'take_cover'
  | 'flee'
  | 'dead';

export interface EnemyArchetypeSpec {
  archetype: EnemyArchetype;
  label: string;
  weaponId: 'pistol' | 'smg' | 'shotgun';
  maxHealth: number;
  walkSpeed: number;
  runSpeed: number;
  fireInterval: number;
  baseDamage: number;
  preferredRange: number;
  maxAttackRange: number;
  fleeHealthRatio: number;
}

export const ENEMY_ARCHETYPE_SPECS: Record<
  EnemyArchetype,
  EnemyArchetypeSpec
> = {
  thug: {
    archetype: 'thug',
    label: 'Thug',
    weaponId: 'pistol',
    maxHealth: 60,
    walkSpeed: 2.2,
    runSpeed: 4.3,
    fireInterval: 0.65,
    baseDamage: 8,
    preferredRange: 10.5,
    maxAttackRange: 27,
    fleeHealthRatio: 0.24,
  },
  shooter: {
    archetype: 'shooter',
    label: 'Shooter',
    weaponId: 'smg',
    maxHealth: 85,
    walkSpeed: 2.0,
    runSpeed: 3.8,
    fireInterval: 0.35,
    baseDamage: 6,
    preferredRange: 16.5,
    maxAttackRange: 30,
    fleeHealthRatio: 0.22,
  },
  heavy: {
    archetype: 'heavy',
    label: 'Heavy',
    weaponId: 'shotgun',
    maxHealth: 135,
    walkSpeed: 1.65,
    runSpeed: 2.8,
    fireInterval: 1.15,
    baseDamage: 14,
    preferredRange: 9.5,
    maxAttackRange: 23,
    fleeHealthRatio: 0.14,
  },
};

export interface DifficultyCombatSpec {
  damageMultiplier: number;
  accuracyMultiplier: number;
  reactionDelayMin: number;
  reactionDelayMax: number;
  enemyHealthMultiplier: number;
}

export const DIFFICULTY_COMBAT_SPECS: Record<
  DifficultyLevel,
  DifficultyCombatSpec
> = {
  easy: {
    damageMultiplier: 0.6,
    accuracyMultiplier: 0.68,
    reactionDelayMin: 0.48,
    reactionDelayMax: 0.6,
    enemyHealthMultiplier: 0.8,
  },
  normal: {
    damageMultiplier: 1.0,
    accuracyMultiplier: 1.0,
    reactionDelayMin: 0.35,
    reactionDelayMax: 0.5,
    enemyHealthMultiplier: 1.0,
  },
  hard: {
    damageMultiplier: 1.38,
    accuracyMultiplier: 1.28,
    reactionDelayMin: 0.3,
    reactionDelayMax: 0.38,
    enemyHealthMultiplier: 1.25,
  },
};

export const HEADSHOT_DAMAGE_MULTIPLIER = 2.5;
export const MAX_ACTIVE_ATTACKERS = 6;
export const ENEMY_FADE_OUT_SECONDS = 10.0;
export const ENEMY_RESPAWN_DELAY_SECONDS = 90.0;

export interface EnemyWaypoint {
  x: number;
  z: number;
}

export interface EnemyHotspotGroup {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  waypoints: EnemyWaypoint[];
}

export interface EnemyInstance {
  id: number;
  groupId: string;
  archetype: EnemyArchetype;
  rig: EnemyRigInstance;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  health: number;
  maxHealth: number;
  state: EnemyAIState;
  waypointIndex: number;
  waypoints: EnemyWaypoint[];
  spawnX: number;
  spawnZ: number;
  flankSign: -1 | 0 | 1; // For group flanking when >= 3 squad members engage
  reactionTimer: number; // 0.3-0.6s reaction delay before attacking
  fireCooldown: number;
  staggerTimer: number;
  suspiciousTimer: number;
  investigateX: number;
  investigateZ: number;
  coverSpot: CoverSpot | null;
  coverPhaseTimer: number;
  isCrouchedInCover: boolean;
  isPoppedOut: boolean;
  deathTimer: number; // Counts up after death: 0..10s fade out, 90s respawn out of sight
  isHiddenDead: boolean;
}

export interface EnemyHitTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  height: number;
  radius: number;
}

export interface EnemyAIUpdateContext {
  delta: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerIsDead: boolean;
  isCinematic: boolean;
  isPhotoMode: boolean;
  cameraPos: THREE.Vector3;
  cameraForward: THREE.Vector3;
  collisions: CollisionWorld;
  cover: CoverBundle;
  playerHealth: PlayerHealthBundle;
  hitEffects: HitEffectsBundle;
  audio: WeaponAudioBundle;
  vehicles?: Array<{ x: number; y: number; z: number }>;
}

export interface EnemiesBundle {
  group: THREE.Group;
  enemies: EnemyInstance[];
  hotspots: EnemyHotspotGroup[];
  animations: EnemyAnimationsBundle;
  getHitTargets: () => EnemyHitTarget[];
  applyDamageToEnemy: (
    enemyId: number,
    baseWeaponDamage: number,
    isHeadshot: boolean,
    attackerX: number,
    attackerZ: number
  ) => {
    appliedDamage: number;
    killed: boolean;
    isHeadshot: boolean;
  };
  notifyPlayerShot: (shotOriginX: number, shotOriginZ: number) => void;
  setDifficulty: (difficulty: DifficultyLevel) => void;
  getDifficulty: () => DifficultyLevel;
  setEnabled: (enabled: boolean) => void;
  isEnabled: () => boolean;
  getActiveEnemyCount: () => number;
  getAliveCount: () => number;
  getActiveAttackerCount: () => number;
  getDefeatedCount: () => number;
  resetAllEnemies: () => void;
  _setActiveAttackerCount?: (count: number) => void;
  dispose: () => void;
}

/**
 * Pure helper computing distance-dependent enemy shot hit probability.
 * Imperfect aim at long range that improves at closer range and scales with difficulty.
 */
export function computeEnemyHitProbability(
  distanceOrArchetype: number | EnemyArchetype,
  maxRangeOrDistance: number,
  difficulty: DifficultyLevel = 'normal'
): number {
  const isArchetypeFirst = typeof distanceOrArchetype === 'string';
  const distance = isArchetypeFirst
    ? maxRangeOrDistance
    : distanceOrArchetype;
  const maxRange = isArchetypeFirst
    ? ENEMY_ARCHETYPE_SPECS[distanceOrArchetype].maxAttackRange
    : maxRangeOrDistance;
  const diffSpec = DIFFICULTY_COMBAT_SPECS[difficulty];
  const clampedDist = Math.max(2, Math.min(maxRange, distance));
  const closeness = 1 - (clampedDist - 2) / Math.max(1, maxRange - 2);
  // Base probability ranges from ~0.22 at max range up to ~0.78 at point-blank
  const baseProb = 0.22 + closeness * 0.56;
  return Math.max(0.1, Math.min(0.92, baseProb * diffSpec.accuracyMultiplier));
}

const _resolvedXZ = { x: 0, z: 0 };
const _muzzleVec = new THREE.Vector3();
const _targetVec = new THREE.Vector3();

/**
 * Creates 24 rival gang enemies (`createEnemies`) across 6 city hotspots:
 * - Three archetypes with distinct clothing colors & weapons:
 *   Thugs (crimson jacket, pistols, aggressive),
 *   Shooters (indigo jacket, SMG, mid-range),
 *   Heavies (amber armored vest, shotgun, slower but tougher).
 * - Patrol waypoints, obstacle avoidance, cover usage, group flanking, hit stagger,
 *   headshot multiplier, death fall + 10s fade-out, pickup drops, and 90s out-of-sight respawn.
 */
export function createEnemies(
  scene: THREE.Scene,
  _layout: CityLayoutData,
  collisions: CollisionWorld,
  animationsBundle?: EnemyAnimationsBundle
): EnemiesBundle {
  const animations = animationsBundle ?? createEnemyAnimations();
  const group = new THREE.Group();
  group.name = 'NeonCoastEnemies';
  scene.add(group);

  let enabled = true;
  let currentDifficulty: DifficultyLevel = 'normal';
  let defeatedCount = 0;
  let activeAttackerCount = 0;

  // Define 6 Gang Hotspots (back alleys, the marina, behind the club, parking lots)
  // Each hotspot spawns 4 enemies (total = 24 enemies, within 20-30 range)
  const hotspots: EnemyHotspotGroup[] = [
    {
      id: 'behind_ocean_club',
      name: 'Behind the Ocean Club & North Alley',
      centerX: -3.5,
      centerZ: 20.5,
      waypoints: [
        { x: -4.2, z: 23.5 },
        { x: 5.5, z: 23.5 },
        { x: 5.5, z: 16.5 },
        { x: -4.2, z: 17.5 },
      ],
    },
    {
      id: 'marina_pier',
      name: 'Marina Boardwalk & North Pier',
      centerX: 7.8,
      centerZ: 13.5,
      waypoints: [
        { x: 8.2, z: 21.0 },
        { x: 8.2, z: 7.5 },
        { x: 5.6, z: 8.0 },
        { x: 5.6, z: 19.5 },
      ],
    },
    {
      id: 'midtown_parking_lot',
      name: 'Midtown Parking Lot & Arcade Alley',
      centerX: -25.0,
      centerZ: 18.0,
      waypoints: [
        { x: -24.2, z: 25.0 },
        { x: -27.8, z: 22.0 },
        { x: -27.8, z: 11.5 },
        { x: -24.2, z: 12.5 },
      ],
    },
    {
      id: 'south_club_alley',
      name: 'Behind the South Beach Neon Club',
      centerX: -3.8,
      centerZ: -18.0,
      waypoints: [
        { x: -4.2, z: -12.0 },
        { x: 5.5, z: -14.0 },
        { x: 5.5, z: -24.5 },
        { x: -4.2, z: -24.0 },
      ],
    },
    {
      id: 'west_warehouse_lot',
      name: 'West Boulevard Parking Lot',
      centerX: -46.0,
      centerZ: 3.5,
      waypoints: [
        { x: -44.5, z: 10.5 },
        { x: -48.0, z: 9.0 },
        { x: -48.0, z: -3.5 },
        { x: -44.5, z: -2.5 },
      ],
    },
    {
      id: 'harbor_south_alley',
      name: 'Harbor South Back Alley',
      centerX: -25.0,
      centerZ: -42.0,
      waypoints: [
        { x: -24.2, z: -36.0 },
        { x: -27.8, z: -37.5 },
        { x: -27.8, z: -48.5 },
        { x: -24.2, z: -47.0 },
      ],
    },
  ];

  // 4 members per hotspot: [thug, shooter, thug/shooter, heavy] -> 8 Thugs, 10 Shooters, 6 Heavies = 24 enemies
  const squadComposition: EnemyArchetype[] = [
    'thug',
    'shooter',
    'shooter',
    'heavy',
  ];
  const flankRoles: Array<-1 | 0 | 1> = [-1, 1, -1, 0];

  const enemies: EnemyInstance[] = [];
  const hitTargetsPool: EnemyHitTarget[] = [];
  let nextEnemyId = 1;

  for (let hIdx = 0; hIdx < hotspots.length; hIdx++) {
    const hs = hotspots[hIdx];
    for (let mIdx = 0; mIdx < 4; mIdx++) {
      const archetype =
        mIdx === 2 && hIdx % 2 === 0 ? 'thug' : squadComposition[mIdx];
      const spec = ENEMY_ARCHETYPE_SPECS[archetype];
      const wp = hs.waypoints[mIdx % hs.waypoints.length];

      // Resolve spawn position so no enemy ever starts inside a building or prop
      collisions.resolvePosition(wp.x, wp.z, wp.x, wp.z, _resolvedXZ);
      const sx = _resolvedXZ.x;
      const sz = _resolvedXZ.z;
      const sy = collisions.groundHeightAt(sx, sz);

      const id = nextEnemyId++;
      const rig = animations.createRigForArchetype(archetype, id);
      rig.root.position.set(sx, sy, sz);
      group.add(rig.root);

      const nextWp = hs.waypoints[(mIdx + 1) % hs.waypoints.length];
      const initialYaw = Math.atan2(nextWp.x - sx, nextWp.z - sz);
      rig.root.rotation.y = initialYaw;

      enemies.push({
        id,
        groupId: hs.id,
        archetype,
        rig,
        x: sx,
        y: sy,
        z: sz,
        vx: 0,
        vz: 0,
        yaw: initialYaw,
        health: spec.maxHealth,
        maxHealth: spec.maxHealth,
        state: 'patrol',
        waypointIndex: (mIdx + 1) % hs.waypoints.length,
        waypoints: hs.waypoints,
        spawnX: sx,
        spawnZ: sz,
        flankSign: flankRoles[mIdx],
        reactionTimer: 0.42,
        fireCooldown: 0.3 + mIdx * 0.2,
        staggerTimer: 0,
        suspiciousTimer: 0,
        investigateX: sx,
        investigateZ: sz,
        coverSpot: null,
        coverPhaseTimer: 0,
        isCrouchedInCover: false,
        isPoppedOut: false,
        deathTimer: 0,
        isHiddenDead: false,
      });

      hitTargetsPool.push({
        id,
        x: sx,
        y: sy,
        z: sz,
        height: 1.72,
        radius: 0.42,
      });
    }
  }

  const getHitTargets = (): EnemyHitTarget[] => {
    if (!enabled) {
      hitTargetsPool.length = 0;
      return hitTargetsPool;
    }
    let count = 0;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.state === 'dead' || e.isHiddenDead) continue;
      if (count >= hitTargetsPool.length) {
        hitTargetsPool.push({
          id: e.id,
          x: e.x,
          y: e.y,
          z: e.z,
          height: 1.72,
          radius: 0.42,
        });
      }
      const target = hitTargetsPool[count++];
      target.id = e.id;
      target.x = e.x;
      target.y = e.y;
      target.z = e.z;
      target.height = e.isCrouchedInCover && !e.isPoppedOut ? 1.24 : 1.72;
      target.radius = e.archetype === 'heavy' ? 0.46 : 0.4;
    }
    hitTargetsPool.length = count;
    return hitTargetsPool;
  };

  const getRandomReactionDelay = (): number => {
    const dSpec = DIFFICULTY_COMBAT_SPECS[currentDifficulty];
    return (
      dSpec.reactionDelayMin +
      Math.random() * (dSpec.reactionDelayMax - dSpec.reactionDelayMin)
    );
  };

  const alertGroupSquadmates = (
    groupId: string,
    targetX: number,
    targetZ: number
  ) => {
    for (let i = 0; i < enemies.length; i++) {
      const mate = enemies[i];
      if (mate.groupId !== groupId || mate.state === 'dead') continue;
      if (mate.state === 'patrol' || mate.state === 'suspicious') {
        mate.state = 'alert';
        mate.reactionTimer = getRandomReactionDelay();
        mate.investigateX = targetX;
        mate.investigateZ = targetZ;
      }
    }
  };

  const applyDamageToEnemy = (
    enemyId: number,
    baseWeaponDamage: number,
    isHeadshot: boolean,
    attackerX: number,
    attackerZ: number
  ) => {
    let targetEnemy: EnemyInstance | null = null;
    for (let i = 0; i < enemies.length; i++) {
      if (enemies[i].id === enemyId) {
        targetEnemy = enemies[i];
        break;
      }
    }
    if (!targetEnemy || targetEnemy.state === 'dead') {
      return { appliedDamage: 0, killed: false, isHeadshot };
    }

    const mult = isHeadshot ? HEADSHOT_DAMAGE_MULTIPLIER : 1.0;
    const appliedDamage = Math.round(baseWeaponDamage * mult);
    targetEnemy.health = Math.max(0, targetEnemy.health - appliedDamage);
    targetEnemy.staggerTimer = 0.28; // Stagger on hit

    if (targetEnemy.health <= 0) {
      targetEnemy.state = 'dead';
      targetEnemy.deathTimer = 0;
      targetEnemy.isCrouchedInCover = false;
      targetEnemy.isPoppedOut = false;
      defeatedCount++;
      alertGroupSquadmates(targetEnemy.groupId, attackerX, attackerZ);
      return { appliedDamage, killed: true, isHeadshot };
    }

    // Check low-health flee condition
    const spec = ENEMY_ARCHETYPE_SPECS[targetEnemy.archetype];
    if (targetEnemy.health / targetEnemy.maxHealth <= spec.fleeHealthRatio) {
      targetEnemy.state = 'flee';
      targetEnemy.isCrouchedInCover = false;
      targetEnemy.isPoppedOut = false;
    } else if (
      targetEnemy.state === 'patrol' ||
      targetEnemy.state === 'suspicious'
    ) {
      targetEnemy.state = 'alert';
      targetEnemy.reactionTimer = getRandomReactionDelay();
      targetEnemy.investigateX = attackerX;
      targetEnemy.investigateZ = attackerZ;
      alertGroupSquadmates(targetEnemy.groupId, attackerX, attackerZ);
    }

    return { appliedDamage, killed: false, isHeadshot };
  };

  const notifyPlayerShot = (shotOriginX: number, shotOriginZ: number) => {
    if (!enabled) return;
    const hearingDistSq = 46 * 46;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.state !== 'patrol') continue;
      const dx = shotOriginX - e.x;
      const dz = shotOriginZ - e.z;
      if (dx * dx + dz * dz <= hearingDistSq) {
        e.state = 'suspicious';
        e.suspiciousTimer = 4.0;
        e.investigateX = shotOriginX;
        e.investigateZ = shotOriginZ;
      }
    }
  };

  const resetAllEnemies = () => {
    const diffSpec = DIFFICULTY_COMBAT_SPECS[currentDifficulty];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const spec = ENEMY_ARCHETYPE_SPECS[e.archetype];
      e.x = e.spawnX;
      e.z = e.spawnZ;
      e.y = collisions.groundHeightAt(e.x, e.z);
      e.vx = 0;
      e.vz = 0;
      e.maxHealth = Math.round(
        spec.maxHealth * diffSpec.enemyHealthMultiplier
      );
      e.health = e.maxHealth;
      e.state = 'patrol';
      e.reactionTimer = getRandomReactionDelay();
      e.fireCooldown = 0.4 + (i % 4) * 0.2;
      e.staggerTimer = 0;
      e.suspiciousTimer = 0;
      e.coverSpot = null;
      e.coverPhaseTimer = 0;
      e.isCrouchedInCover = false;
      e.isPoppedOut = false;
      e.deathTimer = 0;
      e.isHiddenDead = false;
      e.rig.root.visible = enabled;
      e.rig.root.position.set(e.x, e.y, e.z);
      animations.resetRigPose(e.rig);
    }
    activeAttackerCount = 0;
  };

  const setDifficulty = (difficulty: DifficultyLevel) => {
    currentDifficulty = difficulty;
    const diffSpec = DIFFICULTY_COMBAT_SPECS[difficulty];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const spec = ENEMY_ARCHETYPE_SPECS[e.archetype];
      const ratio = e.maxHealth > 0 ? e.health / e.maxHealth : 1;
      e.maxHealth = Math.round(
        spec.maxHealth * diffSpec.enemyHealthMultiplier
      );
      if (e.state !== 'dead') {
        e.health = Math.max(1, Math.round(e.maxHealth * ratio));
      }
    }
  };

  const setEnabled = (nextEnabled: boolean) => {
    enabled = nextEnabled;
    group.visible = enabled;
  };

  return {
    group,
    enemies,
    hotspots,
    animations,
    getHitTargets,
    applyDamageToEnemy,
    notifyPlayerShot,
    setDifficulty,
    getDifficulty: () => currentDifficulty,
    setEnabled,
    isEnabled: () => enabled,
    getActiveEnemyCount: () => {
      if (!enabled) return 0;
      let count = 0;
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].state !== 'dead') count++;
      }
      return count;
    },
    getAliveCount: () => {
      if (!enabled) return 0;
      let count = 0;
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].state !== 'dead') count++;
      }
      return count;
    },
    getActiveAttackerCount: () => (enabled ? activeAttackerCount : 0),
    getDefeatedCount: () => defeatedCount,
    resetAllEnemies,
    _setActiveAttackerCount: (count: number) => {
      activeAttackerCount = count;
    },
    dispose: () => {
      animations.dispose();
      if (group.parent) group.parent.remove(group);
    },
  };
}

let aiFrameCounter = 0;
const dropRand = createSeededRandom(2026);

/**
 * Per-frame Enemy AI behavior tree / state machine update (`updateEnemyAI`):
 * - Staggers perception & line-of-sight checks across frames for high performance
 * - Handles states: `patrol`, `suspicious`, `alert` (0.3-0.6s reaction delay),
 *   `take_cover` (crouch behind cover & pop out to shoot), `chase` (with group flanking
 *   when >= 3 squadmates are active), `attack` (capped at 6 concurrent attackers,
 *   distance-based imperfect aim, strict wall/car LOS check), `flee` at low health,
 *   and `dead` (fall animation -> 10s fade-out -> 90s out-of-sight respawn).
 */
export function updateEnemyAI(
  enemiesBundle: EnemiesBundle,
  ctx: EnemyAIUpdateContext
): void {
  if (!enemiesBundle.isEnabled() || ctx.isPhotoMode) {
    return;
  }

  const dt = Math.min(Math.max(ctx.delta, 0.001), 0.1);
  aiFrameCounter = (aiFrameCounter + 1) % 60000;

  const enemies = enemiesBundle.enemies;
  const animations = enemiesBundle.animations;
  const difficulty = enemiesBundle.getDifficulty();
  const diffSpec = DIFFICULTY_COMBAT_SPECS[difficulty];

  const px = ctx.playerX;
  const py = ctx.playerY + 1.35; // Player chest/head LOS height
  const pz = ctx.playerZ;

  // Count active squadmates per group for group flanking (>= 3 active members)
  const groupActiveCounts: Record<string, number> = {};
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (
      e.state === 'alert' ||
      e.state === 'chase' ||
      e.state === 'attack' ||
      e.state === 'take_cover'
    ) {
      groupActiveCounts[e.groupId] = (groupActiveCounts[e.groupId] || 0) + 1;
    }
  }

  // Cap active concurrent attackers at 6 at once so fights stay fair
  let currentAttackers = 0;

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const spec = ENEMY_ARCHETYPE_SPECS[e.archetype];

    const dxToPlayer = px - e.x;
    const dzToPlayer = pz - e.z;
    const distSqToPlayer = dxToPlayer * dxToPlayer + dzToPlayer * dzToPlayer;
    const distToPlayer = Math.sqrt(distSqToPlayer);

    const distToCam = Math.hypot(
      ctx.cameraPos.x - e.x,
      ctx.cameraPos.z - e.z
    );

    // -------------------------------------------------------------------------
    // 1. DEAD STATE: Fall animation (0..0.45s), pickup drop, 10s fade, 90s out-of-sight respawn
    // -------------------------------------------------------------------------
    if (e.state === 'dead') {
      if (e.coverSpot) {
        ctx.cover.releaseCover(e.id);
        e.coverSpot = null;
      }

      const prevDeathTimer = e.deathTimer;
      e.deathTimer += dt;

      // On first frame of death, 50% chance to drop an ammo, health, or armor pickup
      if (prevDeathTimer === 0) {
        const roll = dropRand();
        if (roll < 0.2) {
          ctx.playerHealth.spawnDroppedPickup(e.x, e.y, e.z, 'health');
        } else if (roll < 0.36) {
          ctx.playerHealth.spawnDroppedPickup(e.x, e.y, e.z, 'ammo');
        } else if (roll < 0.5) {
          ctx.playerHealth.spawnDroppedPickup(e.x, e.y, e.z, 'armor');
        }
      }

      if (!e.isHiddenDead) {
        const deathProgress = Math.min(1, e.deathTimer / 0.45);
        // Stay opaque for 7s, then smoothly fade to 0 by 10.0s
        const fadeAlpha =
          e.deathTimer < 7.0
            ? 1.0
            : Math.max(0, 1 - (e.deathTimer - 7.0) / 3.0);

        animations.updateRigAnimation(
          e.rig,
          'dead',
          0,
          dt,
          distToCam,
          0,
          deathProgress,
          fadeAlpha
        );

        if (e.deathTimer >= ENEMY_FADE_OUT_SECONDS) {
          e.isHiddenDead = true;
          e.rig.root.visible = false;
        }
      } else if (e.deathTimer >= ENEMY_RESPAWN_DELAY_SECONDS) {
        // Respawn out of sight after 90 seconds (> 32m away or outside camera FOV / behind building LOS)
        const toSpawnX = e.spawnX - ctx.cameraPos.x;
        const toSpawnZ = e.spawnZ - ctx.cameraPos.z;
        const spawnDist = Math.hypot(toSpawnX, toSpawnZ);
        const camDot =
          spawnDist > 0.1
            ? (toSpawnX / spawnDist) * ctx.cameraForward.x +
              (toSpawnZ / spawnDist) * ctx.cameraForward.z
            : 1;
        const isOutOfSight =
          spawnDist > 34 ||
          camDot < 0.15 ||
          !ctx.cover.checkLineOfSight(
            ctx.cameraPos.x,
            ctx.cameraPos.y,
            ctx.cameraPos.z,
            e.spawnX,
            e.y + 1.4,
            e.spawnZ
          );

        if (isOutOfSight) {
          e.x = e.spawnX;
          e.z = e.spawnZ;
          e.y = ctx.collisions.groundHeightAt(e.x, e.z);
          e.maxHealth = Math.round(
            spec.maxHealth * diffSpec.enemyHealthMultiplier
          );
          e.health = e.maxHealth;
          e.state = 'patrol';
          e.deathTimer = 0;
          e.isHiddenDead = false;
          e.rig.root.visible = true;
          e.rig.root.position.set(e.x, e.y, e.z);
          animations.resetRigPose(e.rig);
        }
      }
      continue;
    }

    // -------------------------------------------------------------------------
    // 2. HIT STAGGER REACTION
    // -------------------------------------------------------------------------
    if (e.fireCooldown > 0) {
      e.fireCooldown = Math.max(0, e.fireCooldown - dt);
    }

    if (e.staggerTimer > 0) {
      e.staggerTimer = Math.max(0, e.staggerTimer - dt);
      const staggerProg = 1 - e.staggerTimer / 0.28;
      animations.updateRigAnimation(
        e.rig,
        'stagger',
        0,
        dt,
        distToCam,
        staggerProg,
        0,
        1
      );
      continue;
    }

    // -------------------------------------------------------------------------
    // 3. STAGGERED PERCEPTION & LINE-OF-SIGHT CHECK (Every 3rd frame per enemy)
    // -------------------------------------------------------------------------
    const isPerceptionFrame = (e.id + aiFrameCounter) % 3 === 0;
    let hasClearLOS = false;

    if (!ctx.playerIsDead && distToPlayer <= 32) {
      // Check 120-degree field-of-view cone when in patrol/suspicious
      const fwdX = Math.sin(e.yaw);
      const fwdZ = Math.cos(e.yaw);
      const dirX = dxToPlayer / Math.max(0.01, distToPlayer);
      const dirZ = dzToPlayer / Math.max(0.01, distToPlayer);
      const fovDot = fwdX * dirX + fwdZ * dirZ;

      const inFOVOrAlreadyAlerted =
        e.state !== 'patrol' || fovDot > -0.22 || distToPlayer < 8.5;

      if (inFOVOrAlreadyAlerted && (isPerceptionFrame || e.state === 'attack')) {
        hasClearLOS = ctx.cover.checkLineOfSight(
          e.x,
          e.y + 1.45,
          e.z,
          px,
          py,
          pz,
          ctx.vehicles,
          e.isPoppedOut
        );

        if (
          hasClearLOS &&
          distToPlayer <= 30 &&
          (e.state === 'patrol' || e.state === 'suspicious')
        ) {
          e.state = 'alert';
          e.reactionTimer =
            diffSpec.reactionDelayMin +
            Math.random() *
              (diffSpec.reactionDelayMax - diffSpec.reactionDelayMin);
          e.investigateX = px;
          e.investigateZ = pz;
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. STATE MACHINE & NAVIGATION STEERING
    // -------------------------------------------------------------------------
    let targetMoveX = e.x;
    let targetMoveZ = e.z;
    let desiredSpeed = 0;
    let lookTargetX = e.x + Math.sin(e.yaw);
    let lookTargetZ = e.z + Math.cos(e.yaw);
    let animPose: EnemyAnimPose = 'patrol';

    // Check low-health flee transition
    if (
      e.state !== 'flee' &&
      e.health / e.maxHealth <= spec.fleeHealthRatio
    ) {
      e.state = 'flee';
      if (e.coverSpot) {
        ctx.cover.releaseCover(e.id);
        e.coverSpot = null;
      }
      e.isCrouchedInCover = false;
      e.isPoppedOut = false;
    }

    if (e.state === 'patrol') {
      const wp = e.waypoints[e.waypointIndex];
      const dxW = wp.x - e.x;
      const dzW = wp.z - e.z;
      const distW = Math.hypot(dxW, dzW);
      if (distW < 1.1) {
        e.waypointIndex = (e.waypointIndex + 1) % e.waypoints.length;
      }
      targetMoveX = wp.x;
      targetMoveZ = wp.z;
      desiredSpeed = spec.walkSpeed;
      lookTargetX = wp.x;
      lookTargetZ = wp.z;
      animPose = 'patrol';
    } else if (e.state === 'suspicious') {
      // Heard a shot or saw something: turn to look and walk slowly toward stimulus
      e.suspiciousTimer -= dt;
      lookTargetX = e.investigateX;
      lookTargetZ = e.investigateZ;
      const distInv = Math.hypot(
        e.investigateX - e.x,
        e.investigateZ - e.z
      );
      if (distInv > 3.5) {
        targetMoveX = e.investigateX;
        targetMoveZ = e.investigateZ;
        desiredSpeed = spec.walkSpeed * 0.75;
      }
      animPose = 'suspicious';
      if (e.suspiciousTimer <= 0) {
        e.state = 'patrol';
      }
    } else if (e.state === 'alert') {
      // 0.3-0.6s reaction delay while turning to face the player
      e.reactionTimer -= dt;
      lookTargetX = px;
      lookTargetZ = pz;
      animPose = 'alert';

      if (e.reactionTimer <= 0) {
        // Shooters and Thugs try to grab nearby cover first if available
        if (e.archetype !== 'heavy') {
          const spot = ctx.cover.findNearestAvailableCover(
            e.id,
            e.x,
            e.z,
            px,
            pz,
            18
          );
          if (spot) {
            e.coverSpot = spot;
            e.state = 'take_cover';
            e.coverPhaseTimer = 1.6;
            e.isCrouchedInCover = false;
            e.isPoppedOut = false;
          } else {
            e.state = 'chase';
          }
        } else {
          e.state = 'chase';
        }
      }
    } else if (e.state === 'take_cover') {
      if (!e.coverSpot || distToPlayer > 36) {
        if (e.coverSpot) {
          ctx.cover.releaseCover(e.id);
          e.coverSpot = null;
        }
        e.isCrouchedInCover = false;
        e.isPoppedOut = false;
        e.state = distToPlayer > 36 ? 'patrol' : 'chase';
      } else {
        const dxC = e.coverSpot.x - e.x;
        const dzC = e.coverSpot.z - e.z;
        const distC = Math.hypot(dxC, dzC);
        lookTargetX = px;
        lookTargetZ = pz;

        if (distC > 0.75) {
          // Sprint to cover spot
          targetMoveX = e.coverSpot.x;
          targetMoveZ = e.coverSpot.z;
          desiredSpeed = spec.runSpeed;
          e.isCrouchedInCover = false;
          e.isPoppedOut = false;
          animPose = 'chase';
        } else {
          // Arrived at cover: alternate between crouching behind cover and popping out to shoot
          e.coverPhaseTimer -= dt;
          if (e.coverPhaseTimer <= 0) {
            e.isPoppedOut = !e.isPoppedOut;
            e.coverPhaseTimer = e.isPoppedOut
              ? 1.35 + (e.id % 3) * 0.25
              : 1.45 + (e.id % 2) * 0.35;
          }
          e.isCrouchedInCover = !e.isPoppedOut;
          animPose = e.isPoppedOut ? 'aim' : 'crouch_cover';

          if (
            e.isPoppedOut &&
            currentAttackers < MAX_ACTIVE_ATTACKERS &&
            distToPlayer <= spec.maxAttackRange
          ) {
            currentAttackers++;
            if (e.fireCooldown <= 0 && !ctx.playerIsDead) {
              const clearShot = ctx.cover.checkLineOfSight(
                e.x,
                e.y + 1.48,
                e.z,
                px,
                py,
                pz,
                ctx.vehicles,
                true // popped out above cover box
              );
              if (clearShot) {
                e.fireCooldown = spec.fireInterval;
                animations.triggerRigMuzzleFlash(e.rig);
                ctx.audio.playShot(spec.weaponId);

                _muzzleVec.set(
                  e.x + Math.sin(e.yaw) * 0.55,
                  e.y + 1.38,
                  e.z + Math.cos(e.yaw) * 0.55
                );
                const hitProb = computeEnemyHitProbability(
                  distToPlayer,
                  spec.maxAttackRange,
                  difficulty
                );
                const didHit = Math.random() < hitProb;
                if (didHit) {
                  _targetVec.set(px, py - 0.15, pz);
                  ctx.playerHealth.applyDamage(
                    Math.round(spec.baseDamage * diffSpec.damageMultiplier),
                    e.x,
                    e.z
                  );
                } else {
                  _targetVec.set(
                    px + (Math.random() - 0.5) * 1.8,
                    py + (Math.random() - 0.5) * 1.1,
                    pz + (Math.random() - 0.5) * 1.8
                  );
                }
                ctx.hitEffects.spawnTracer(_muzzleVec, _targetVec);
              }
            }
          }
        }
      }
    } else if (e.state === 'chase' || e.state === 'attack') {
      lookTargetX = px;
      lookTargetZ = pz;

      if (distToPlayer > 44 || ctx.playerIsDead) {
        e.state = 'patrol';
      } else {
        // Group flanking: if >= 3 squadmates are active and flankSign != 0, offset approach angle
        const squadCount = groupActiveCounts[e.groupId] || 1;
        let destX = px;
        let destZ = pz;
        if (squadCount >= 3 && e.flankSign !== 0 && distToPlayer > 7.0) {
          const angleToEnemy = Math.atan2(e.x - px, e.z - pz);
          const flankAngle = angleToEnemy + e.flankSign * 0.85; // ~48 deg flank arc
          const flankRadius = Math.max(7.5, spec.preferredRange * 0.85);
          destX = px + Math.sin(flankAngle) * flankRadius;
          destZ = pz + Math.cos(flankAngle) * flankRadius;
        }

        const canTakeAttackerSlot = currentAttackers < MAX_ACTIVE_ATTACKERS;
        if (
          distToPlayer <= spec.maxAttackRange &&
          canTakeAttackerSlot &&
          (hasClearLOS ||
            ctx.cover.checkLineOfSight(
              e.x,
              e.y + 1.45,
              e.z,
              px,
              py,
              pz,
              ctx.vehicles
            ))
        ) {
          e.state = 'attack';
          currentAttackers++;

          // Strafe or advance slightly if outside preferred range
          if (distToPlayer > spec.preferredRange + 2.5) {
            targetMoveX = destX;
            targetMoveZ = destZ;
            desiredSpeed = spec.walkSpeed;
          } else {
            desiredSpeed = 0;
          }
          animPose = 'aim';

          if (e.fireCooldown <= 0 && !ctx.playerIsDead) {
            e.fireCooldown = spec.fireInterval;
            animations.triggerRigMuzzleFlash(e.rig);
            ctx.audio.playShot(spec.weaponId);

            _muzzleVec.set(
              e.x + Math.sin(e.yaw) * 0.55,
              e.y + 1.38,
              e.z + Math.cos(e.yaw) * 0.55
            );
            const hitProb = computeEnemyHitProbability(
              distToPlayer,
              spec.maxAttackRange,
              difficulty
            );
            const didHit = Math.random() < hitProb;
            if (didHit) {
              _targetVec.set(px, py - 0.15, pz);
              ctx.playerHealth.applyDamage(
                Math.round(spec.baseDamage * diffSpec.damageMultiplier),
                e.x,
                e.z
              );
            } else {
              _targetVec.set(
                px + (Math.random() - 0.5) * 1.9,
                py + (Math.random() - 0.5) * 1.1,
                pz + (Math.random() - 0.5) * 1.9
              );
            }
            ctx.hitEffects.spawnTracer(_muzzleVec, _targetVec);
          }
        } else {
          e.state = 'chase';
          targetMoveX = destX;
          targetMoveZ = destZ;
          desiredSpeed = spec.runSpeed;
          animPose = 'chase';
        }
      }
    } else if (e.state === 'flee') {
      // Sprint away from the player toward safety
      const awayX = e.x - px;
      const awayZ = e.z - pz;
      const awayLen = Math.max(0.1, Math.hypot(awayX, awayZ));
      targetMoveX = e.x + (awayX / awayLen) * 14;
      targetMoveZ = e.z + (awayZ / awayLen) * 14;
      lookTargetX = targetMoveX;
      lookTargetZ = targetMoveZ;
      desiredSpeed = spec.runSpeed * 1.05;
      animPose = 'flee';

      if (distToPlayer > 36) {
        e.state = 'patrol';
      }
    }

    // -------------------------------------------------------------------------
    // 5. OBSTACLE AVOIDANCE & COLLISION RESOLUTION (Never walk through buildings or cars)
    // -------------------------------------------------------------------------
    let actualSpeed = 0;
    if (desiredSpeed > 0.05) {
      const moveDx = targetMoveX - e.x;
      const moveDz = targetMoveZ - e.z;
      const moveDist = Math.hypot(moveDx, moveDz);
      if (moveDist > 0.25) {
        let dirX = moveDx / moveDist;
        let dirZ = moveDz / moveDist;

        // Simple separation from other nearby living enemies so squads don't stack
        for (let j = 0; j < enemies.length; j++) {
          if (i === j) continue;
          const other = enemies[j];
          if (other.state === 'dead') continue;
          const sepX = e.x - other.x;
          const sepZ = e.z - other.z;
          const sepDistSq = sepX * sepX + sepZ * sepZ;
          if (sepDistSq > 0.001 && sepDistSq < 1.35) {
            const sepDist = Math.sqrt(sepDistSq);
            const push = (1.16 - sepDist) * 1.6;
            dirX += (sepX / sepDist) * push;
            dirZ += (sepZ / sepDist) * push;
          }
        }

        // Vehicle obstacle avoidance (repel from traffic & parked cars)
        if (ctx.vehicles) {
          for (let vIdx = 0; vIdx < ctx.vehicles.length; vIdx++) {
            const car = ctx.vehicles[vIdx];
            const vDx = e.x - car.x;
            const vDz = e.z - car.z;
            if (Math.abs(vDx) < 2.35 && Math.abs(vDz) < 2.35) {
              const vDist = Math.max(0.1, Math.hypot(vDx, vDz));
              if (vDist < 2.35) {
                const push = (2.35 - vDist) * 2.2;
                dirX += (vDx / vDist) * push;
                dirZ += (vDz / vDist) * push;
              }
            }
          }
        }

        const normLen = Math.max(0.01, Math.hypot(dirX, dirZ));
        dirX /= normLen;
        dirZ /= normLen;

        const nextX = e.x + dirX * desiredSpeed * dt;
        const nextZ = e.z + dirZ * desiredSpeed * dt;

        // Resolve against buildings, dumpsters, barriers, palm trunks, lamp posts, and shoreline
        ctx.collisions.resolvePosition(e.x, e.z, nextX, nextZ, _resolvedXZ);

        const movedDist = Math.hypot(_resolvedXZ.x - e.x, _resolvedXZ.z - e.z);
        actualSpeed = movedDist / dt;

        // If blocked by a corner during patrol, advance to next waypoint
        if (actualSpeed < desiredSpeed * 0.2 && e.state === 'patrol') {
          e.waypointIndex = (e.waypointIndex + 1) % e.waypoints.length;
        }

        e.x = _resolvedXZ.x;
        e.z = _resolvedXZ.z;
        e.y = ctx.collisions.groundHeightAt(e.x, e.z);
      }
    }

    // Smooth yaw turn toward lookTarget
    const lookDx = lookTargetX - e.x;
    const lookDz = lookTargetZ - e.z;
    if (lookDx * lookDx + lookDz * lookDz > 0.01) {
      const targetYaw = Math.atan2(lookDx, lookDz);
      let diffYaw = targetYaw - e.yaw;
      while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
      while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
      const turnRate = 1 - Math.exp(-10 * dt);
      e.yaw += diffYaw * turnRate;
    }

    e.rig.root.position.set(e.x, e.y, e.z);
    e.rig.root.rotation.y = e.yaw;

    animations.updateRigAnimation(
      e.rig,
      animPose,
      actualSpeed,
      dt,
      distToCam,
      0,
      0,
      1
    );
  }

  enemiesBundle._setActiveAttackerCount?.(currentAttackers);
}
