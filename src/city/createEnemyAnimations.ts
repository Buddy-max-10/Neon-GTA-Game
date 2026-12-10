import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { GLTF_ASSET_URLS, loadCachedGLTF } from './gltfModelLoader';

export type EnemyArchetype = 'thug' | 'shooter' | 'heavy';

export type EnemyAnimPose =
  | 'idle'
  | 'patrol'
  | 'suspicious'
  | 'alert'
  | 'chase'
  | 'aim'
  | 'crouch_cover'
  | 'flee'
  | 'stagger'
  | 'dead';

export interface EnemyRigInstance {
  root: THREE.Group;
  hipGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  leftLegGroup: THREE.Group;
  rightLegGroup: THREE.Group;
  weaponMeshGroup: THREE.Group;
  muzzleFlashMesh: THREE.Mesh;
  lodSimpleMesh: THREE.Mesh;
  detailGroup: THREE.Group;
  jacketMat: THREE.MeshStandardMaterial;
  pantsMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  gltfCloneRoot: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  actions: {
    idle: THREE.AnimationAction | null;
    walk: THREE.AnimationAction | null;
    run: THREE.AnimationAction | null;
  };
  rightArmBone: THREE.Bone | null;
  leftArmBone: THREE.Bone | null;
  spineBone: THREE.Bone | null;
  headBone: THREE.Bone | null;
  currentPose: EnemyAnimPose;
  walkCyclePhase: number;
  muzzleFlashTimer: number;
  fadeOpacity: number;
}

export interface EnemyAnimationsBundle {
  createRigForArchetype: (
    archetype: EnemyArchetype,
    seedIndex: number
  ) => EnemyRigInstance;
  updateRigAnimation: (
    rig: EnemyRigInstance,
    pose: EnemyAnimPose,
    moveSpeed: number,
    delta: number,
    distanceToCamera: number,
    staggerProgress: number,
    deathProgress: number,
    fadeAlpha: number
  ) => void;
  triggerRigMuzzleFlash: (rig: EnemyRigInstance) => void;
  resetRigPose: (rig: EnemyRigInstance) => void;
  dispose: () => void;
}

export const ARCHETYPE_CLOTHING_COLORS: Record<
  EnemyArchetype,
  {
    jacketHex: number;
    accentHex: number;
    pantsHex: number;
    scaleX: number;
    scaleY: number;
  }
> = {
  // Thugs (pistols, aggressive): Crimson street jacket & dark charcoal jeans
  thug: {
    jacketHex: 0xd9385a,
    accentHex: 0xf43f5e,
    pantsHex: 0x1e222d,
    scaleX: 1.0,
    scaleY: 1.0,
  },
  // Shooters (SMG, mid-range): Electric violet/indigo tactical jacket & slate cargo pants
  shooter: {
    jacketHex: 0x6d28d9,
    accentHex: 0x38bdf8,
    pantsHex: 0x1e293b,
    scaleX: 1.02,
    scaleY: 1.01,
  },
  // Heavies (shotgun, slower but tougher): Amber/gold armored vest over dark coat
  heavy: {
    jacketHex: 0xd97706,
    accentHex: 0xfacc15,
    pantsHex: 0x171923,
    scaleX: 1.16,
    scaleY: 1.04,
  },
};

/**
 * Builds and manages the enemy animation & character rig system (`createEnemyAnimations`):
 * - Loads rigged CC0 glTF character models (`Soldier.glb` with Idle, Walk, Run clips)
 *   and clones them via `SkeletonUtils.clone`, tinting each enemy by gang archetype
 *   (`thug`, `shooter`, `heavy`).
 * - Provides a detailed 10-part articulated humanoid rig with 3D weapons (Pistol, SMG, Shotgun)
 *   so enemies render immediately on frame 0 and fall back cleanly if glTF loading fails.
 * - Never leaves any character in a T-pose; supports walk, run, suspicious scan, two-handed
 *   weapon aim, cover crouch, hit stagger flinch, and death fall + 10s fade-out.
 * - Uses distance LOD (`> 48m`) and throttled mixer updates for high performance.
 */
export function createEnemyAnimations(): EnemyAnimationsBundle {
  const disposables: Array<{ dispose: () => void }> = [];
  const createdRigs: EnemyRigInstance[] = [];

  // Shared geometries for articulated humanoid rigs & LOD proxy
  const shadowGeo = new THREE.CircleGeometry(0.42, 14);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x090d14,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });

  const legGeo = new THREE.BoxGeometry(0.16, 0.72, 0.18);
  legGeo.translate(0, -0.36, 0);

  const torsoGeo = new THREE.BoxGeometry(0.44, 0.6, 0.25);
  torsoGeo.translate(0, 0.3, 0);

  const vestStripeGeo = new THREE.BoxGeometry(0.46, 0.22, 0.27);
  vestStripeGeo.translate(0, 0.36, 0);

  const headGeo = new THREE.BoxGeometry(0.26, 0.28, 0.26);
  headGeo.translate(0, 0.14, 0);

  const bandanaGeo = new THREE.BoxGeometry(0.28, 0.1, 0.28);
  bandanaGeo.translate(0, 0.23, 0);

  const visorGeo = new THREE.BoxGeometry(0.27, 0.065, 0.05);
  visorGeo.translate(0, 0.16, 0.13);

  const armGeo = new THREE.BoxGeometry(0.135, 0.54, 0.145);
  armGeo.translate(0, -0.24, 0);

  // 3D Weapon geometries for Thug (Pistol), Shooter (SMG), and Heavy (Shotgun)
  const pistolGeo = new THREE.BoxGeometry(0.045, 0.11, 0.22);
  pistolGeo.translate(0, -0.24, 0.14);

  const smgGeo = new THREE.BoxGeometry(0.055, 0.14, 0.38);
  smgGeo.translate(0, -0.24, 0.2);

  const shotgunGeo = new THREE.BoxGeometry(0.06, 0.12, 0.62);
  shotgunGeo.translate(0, -0.24, 0.28);

  const muzzleFlashGeo = new THREE.ConeGeometry(0.075, 0.22, 6);
  muzzleFlashGeo.rotateX(Math.PI / 2);

  // Far-distance (> 48m) simplified LOD silhouette mesh
  const lodSimpleGeo = new THREE.BoxGeometry(0.46, 1.68, 0.3);
  lodSimpleGeo.translate(0, 0.84, 0);

  const gunMetalMat = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    roughness: 0.35,
    metalness: 0.82,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.15,
    metalness: 0.85,
  });
  const muzzleFlashMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    toneMapped: false,
  });

  disposables.push(
    shadowGeo,
    shadowMat,
    legGeo,
    torsoGeo,
    vestStripeGeo,
    headGeo,
    bandanaGeo,
    visorGeo,
    armGeo,
    pistolGeo,
    smgGeo,
    shotgunGeo,
    muzzleFlashGeo,
    lodSimpleGeo,
    gunMetalMat,
    visorMat,
    muzzleFlashMat
  );

  // Asynchronously load rigged Soldier.glb in browser and attach to existing rigs
  let loadedSoldierGLTF: {
    scene: THREE.Group;
    animations: THREE.AnimationClip[];
  } | null = null;

  const attachRiggedGLTFToInstance = (
    rig: EnemyRigInstance,
    archetype: EnemyArchetype
  ) => {
    if (!loadedSoldierGLTF || rig.gltfCloneRoot) return;
    try {
      const clonedScene = SkeletonUtils.clone(
        loadedSoldierGLTF.scene
      ) as THREE.Group;

      // Normalize height & facing (+Z)
      const spec = ARCHETYPE_CLOTHING_COLORS[archetype];
      clonedScene.scale.set(
        0.96 * spec.scaleX,
        0.96 * spec.scaleY,
        0.96 * spec.scaleX
      );
      // Soldier.glb faces -Z natively; rotate 180 deg so it faces +Z like our enemy root
      clonedScene.rotation.y = Math.PI;

      let rightArmBone: THREE.Bone | null = null;
      let leftArmBone: THREE.Bone | null = null;
      let spineBone: THREE.Bone | null = null;
      let headBone: THREE.Bone | null = null;

      clonedScene.traverse((child) => {
        if (child instanceof THREE.Bone) {
          const bName = child.name.toLowerCase();
          if (bName.includes('rightarm') && !bName.includes('fore')) {
            rightArmBone = child;
          } else if (bName.includes('leftarm') && !bName.includes('fore')) {
            leftArmBone = child;
          } else if (bName.includes('spine1') || bName.includes('spine')) {
            if (!spineBone) spineBone = child;
          } else if (bName.includes('head') && !bName.includes('top')) {
            headBone = child;
          }
        }
        if (child instanceof THREE.Mesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          child.frustumCulled = false;
          // Apply archetype clothing tint on top of character texture
          if (child.material) {
            const clonedMat = (
              Array.isArray(child.material)
                ? child.material[0]
                : child.material
            ).clone() as THREE.MeshStandardMaterial;
            const tint = new THREE.Color(spec.jacketHex).lerp(
              new THREE.Color(0xffffff),
              0.38
            );
            if (clonedMat.color) {
              clonedMat.color.copy(tint);
            }
            clonedMat.roughness = 0.68;
            child.material = clonedMat;
            disposables.push(clonedMat);
          }
        }
      });

      const mixer = new THREE.AnimationMixer(clonedScene);
      const clips = loadedSoldierGLTF.animations;
      const idleClip =
        THREE.AnimationClip.findByName(clips, 'Idle') || clips[0] || null;
      const walkClip =
        THREE.AnimationClip.findByName(clips, 'Walk') || clips[3] || idleClip;
      const runClip =
        THREE.AnimationClip.findByName(clips, 'Run') || clips[1] || walkClip;

      const idleAct = idleClip ? mixer.clipAction(idleClip) : null;
      const walkAct = walkClip ? mixer.clipAction(walkClip) : null;
      const runAct = runClip ? mixer.clipAction(runClip) : null;

      if (idleAct) {
        idleAct.play();
        idleAct.setEffectiveWeight(1);
      }
      if (walkAct) {
        walkAct.play();
        walkAct.setEffectiveWeight(0);
      }
      if (runAct) {
        runAct.play();
        runAct.setEffectiveWeight(0);
      }

      // Advance mixer immediately by a tiny step so skeleton binds to Idle pose (never T-pose!)
      mixer.update(0.016);

      rig.gltfCloneRoot = clonedScene;
      rig.mixer = mixer;
      rig.actions = { idle: idleAct, walk: walkAct, run: runAct };
      rig.rightArmBone = rightArmBone;
      rig.leftArmBone = leftArmBone;
      rig.spineBone = spineBone;
      rig.headBone = headBone;
    } catch {
      // Fallback articulated rig remains active if cloning fails
    }
  };

  loadCachedGLTF(GLTF_ASSET_URLS.pedestrianSoldier)
    .then((gltf) => {
      if (gltf && gltf.scene) {
        loadedSoldierGLTF = {
          scene: gltf.scene,
          animations: gltf.animations || [],
        };
      }
    })
    .catch(() => {
      // Automatic fallback to articulated humanoid rig
    });

  const createRigForArchetype = (
    archetype: EnemyArchetype,
    seedIndex: number
  ): EnemyRigInstance => {
    const spec = ARCHETYPE_CLOTHING_COLORS[archetype];
    const root = new THREE.Group();
    root.name = `NeonCoastEnemy_${archetype}_${seedIndex}`;

    const detailGroup = new THREE.Group();
    root.add(detailGroup);

    // Contact shadow disc at ground level
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.set(0, 0.015, 0);
    detailGroup.add(shadowMesh);

    const skinTones = [0xdca48e, 0xc68b69, 0xe2b49a, 0x9c6b4e];
    const skinHex = skinTones[seedIndex % skinTones.length];

    const jacketMat = new THREE.MeshStandardMaterial({
      color: spec.jacketHex,
      roughness: 0.65,
      metalness: 0.12,
      transparent: true,
      opacity: 1,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: spec.accentHex,
      roughness: 0.5,
      metalness: 0.2,
      transparent: true,
      opacity: 1,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: spec.pantsHex,
      roughness: 0.78,
      metalness: 0.05,
      transparent: true,
      opacity: 1,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: skinHex,
      roughness: 0.65,
      metalness: 0.05,
      transparent: true,
      opacity: 1,
    });

    disposables.push(jacketMat, accentMat, pantsMat, skinMat);

    // Hip group allows crouching, stagger, and death fall rotation around ankle/hip
    const hipGroup = new THREE.Group();
    hipGroup.scale.set(spec.scaleX, spec.scaleY, spec.scaleX);
    detailGroup.add(hipGroup);

    // Left & Right Legs (pivoted at Y = 0.72)
    const leftLegGroup = new THREE.Group();
    leftLegGroup.position.set(-0.11, 0.72, 0);
    const leftLegMesh = new THREE.Mesh(legGeo, pantsMat);
    leftLegMesh.castShadow = true;
    leftLegMesh.receiveShadow = true;
    leftLegGroup.add(leftLegMesh);

    const rightLegGroup = new THREE.Group();
    rightLegGroup.position.set(0.11, 0.72, 0);
    const rightLegMesh = new THREE.Mesh(legGeo, pantsMat);
    rightLegMesh.castShadow = true;
    rightLegMesh.receiveShadow = true;
    rightLegGroup.add(rightLegMesh);

    hipGroup.add(leftLegGroup, rightLegGroup);

    // Torso group (pivoted at waist Y = 0.72)
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.72, 0);
    const torsoMesh = new THREE.Mesh(torsoGeo, jacketMat);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    const stripeMesh = new THREE.Mesh(vestStripeGeo, accentMat);
    torsoGroup.add(torsoMesh, stripeMesh);
    hipGroup.add(torsoGroup);

    // Head group (pivoted at neck Y = 0.62 relative to torso)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.62, 0);
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.castShadow = true;
    const bandanaMesh = new THREE.Mesh(bandanaGeo, accentMat);
    const visorMesh = new THREE.Mesh(visorGeo, visorMat);
    headGroup.add(headMesh, bandanaMesh, visorMesh);
    torsoGroup.add(headGroup);

    // Left & Right Arms (pivoted at shoulders Y = 0.54 relative to torso, NEVER T-posed!)
    const leftArmGroup = new THREE.Group();
    leftArmGroup.position.set(-0.29, 0.54, 0);
    const leftArmMesh = new THREE.Mesh(armGeo, jacketMat);
    leftArmMesh.castShadow = true;
    leftArmGroup.add(leftArmMesh);

    const rightArmGroup = new THREE.Group();
    rightArmGroup.position.set(0.29, 0.54, 0);
    const rightArmMesh = new THREE.Mesh(armGeo, jacketMat);
    rightArmMesh.castShadow = true;
    rightArmGroup.add(rightArmMesh);

    // Attach archetype-specific 3D firearm + muzzle flash to right hand
    const weaponMeshGroup = new THREE.Group();
    const wGeo =
      archetype === 'thug'
        ? pistolGeo
        : archetype === 'shooter'
          ? smgGeo
          : shotgunGeo;
    const wMesh = new THREE.Mesh(wGeo, gunMetalMat);
    wMesh.castShadow = true;
    weaponMeshGroup.add(wMesh);

    const muzzleFlashMesh = new THREE.Mesh(muzzleFlashGeo, muzzleFlashMat);
    const flashZ =
      archetype === 'thug' ? 0.3 : archetype === 'shooter' ? 0.45 : 0.64;
    muzzleFlashMesh.position.set(0, -0.22, flashZ);
    muzzleFlashMesh.visible = false;
    weaponMeshGroup.add(muzzleFlashMesh);

    rightArmGroup.add(weaponMeshGroup);
    torsoGroup.add(leftArmGroup, rightArmGroup);

    // Set default ready arm posture immediately (arms folded down/forward, zero T-pose)
    leftArmGroup.rotation.set(-0.35, 0.18, 0.06);
    rightArmGroup.rotation.set(-0.55, -0.12, -0.05);

    // Far-distance (> 48m) simplified LOD silhouette proxy
    const lodSimpleMesh = new THREE.Mesh(lodSimpleGeo, jacketMat);
    lodSimpleMesh.visible = false;
    root.add(lodSimpleMesh);

    const rig: EnemyRigInstance = {
      root,
      hipGroup,
      torsoGroup,
      headGroup,
      leftArmGroup,
      rightArmGroup,
      leftLegGroup,
      rightLegGroup,
      weaponMeshGroup,
      muzzleFlashMesh,
      lodSimpleMesh,
      detailGroup,
      jacketMat,
      pantsMat,
      skinMat,
      gltfCloneRoot: null,
      mixer: null,
      actions: { idle: null, walk: null, run: null },
      rightArmBone: null,
      leftArmBone: null,
      spineBone: null,
      headBone: null,
      currentPose: 'patrol',
      walkCyclePhase: (seedIndex * 1.37) % (Math.PI * 2),
      muzzleFlashTimer: 0,
      fadeOpacity: 1,
    };

    if (loadedSoldierGLTF) {
      attachRiggedGLTFToInstance(rig, archetype);
    }

    createdRigs.push(rig);
    return rig;
  };

  const triggerRigMuzzleFlash = (rig: EnemyRigInstance) => {
    rig.muzzleFlashTimer = 0.065;
    rig.muzzleFlashMesh.visible = true;
    rig.muzzleFlashMesh.rotation.z = Math.random() * Math.PI * 2;
  };

  const resetRigPose = (rig: EnemyRigInstance) => {
    rig.currentPose = 'patrol';
    rig.muzzleFlashTimer = 0;
    rig.muzzleFlashMesh.visible = false;
    rig.fadeOpacity = 1;
    rig.jacketMat.opacity = 1;
    rig.pantsMat.opacity = 1;
    rig.skinMat.opacity = 1;
    rig.hipGroup.position.set(0, 0, 0);
    rig.hipGroup.rotation.set(0, 0, 0);
    rig.torsoGroup.rotation.set(0, 0, 0);
    rig.headGroup.rotation.set(0, 0, 0);
    rig.leftLegGroup.rotation.set(0, 0, 0);
    rig.rightLegGroup.rotation.set(0, 0, 0);
    rig.leftArmGroup.rotation.set(-0.35, 0.18, 0.06);
    rig.rightArmGroup.rotation.set(-0.55, -0.12, -0.05);
  };

  const updateRigAnimation = (
    rig: EnemyRigInstance,
    pose: EnemyAnimPose,
    moveSpeed: number,
    delta: number,
    distanceToCamera: number,
    staggerProgress: number,
    deathProgress: number,
    fadeAlpha: number
  ) => {
    const dt = Math.min(Math.max(delta, 0.001), 0.1);
    rig.currentPose = pose;

    // 1. Muzzle flash decay
    if (rig.muzzleFlashTimer > 0) {
      rig.muzzleFlashTimer = Math.max(0, rig.muzzleFlashTimer - dt);
      rig.muzzleFlashMesh.visible = rig.muzzleFlashTimer > 0;
    } else {
      rig.muzzleFlashMesh.visible = false;
    }

    // 2. Opacity fade-out after death (fades out over 10 seconds)
    if (Math.abs(rig.fadeOpacity - fadeAlpha) > 0.01) {
      rig.fadeOpacity = fadeAlpha;
      rig.jacketMat.opacity = fadeAlpha;
      rig.pantsMat.opacity = fadeAlpha;
      rig.skinMat.opacity = fadeAlpha;
    }

    // 3. Distance LOD check (> 52m uses simplified single-mesh LOD proxy unless dying)
    const useSimpleLOD = distanceToCamera > 52 && pose !== 'dead';
    rig.lodSimpleMesh.visible = useSimpleLOD;
    rig.detailGroup.visible = !useSimpleLOD;
    if (useSimpleLOD) return;

    // 4. Death Fall Animation (smoothly topples backward/sideways onto the ground over 0.45s)
    if (pose === 'dead') {
      const fallT = Math.min(1, Math.max(0, deathProgress));
      // Smooth cubic ease-out fall to horizontal ground posture
      const eased = 1 - Math.pow(1 - fallT, 3);
      rig.hipGroup.rotation.x = -eased * (Math.PI * 0.48);
      rig.hipGroup.position.y = -eased * 0.56;
      rig.hipGroup.position.z = -eased * 0.35;
      rig.torsoGroup.rotation.x = -eased * 0.12;
      rig.leftArmGroup.rotation.set(-0.4 * (1 - eased), 0, -0.35 * eased);
      rig.rightArmGroup.rotation.set(-0.5 * (1 - eased), 0, 0.35 * eased);
      rig.leftLegGroup.rotation.x = 0.15 * eased;
      rig.rightLegGroup.rotation.x = -0.1 * eased;
      return;
    }

    // Reset death fall transforms when alive
    rig.hipGroup.rotation.x = 0;
    rig.hipGroup.position.z = 0;

    // 5. Walk / Run Limb Cycle synced to distance traveled
    if (moveSpeed > 0.15) {
      const cycleFreq = moveSpeed > 3.2 ? 3.2 : 2.5;
      rig.walkCyclePhase += moveSpeed * cycleFreq * dt;
    }
    const legSwing =
      moveSpeed > 0.15
        ? Math.sin(rig.walkCyclePhase) * Math.min(0.65, moveSpeed * 0.15)
        : 0;

    // 6. Crouch Cover vs Standing Hip Height
    const targetHipY = pose === 'crouch_cover' ? -0.44 : 0;
    const damp = 1 - Math.exp(-14 * dt);
    rig.hipGroup.position.y += (targetHipY - rig.hipGroup.position.y) * damp;

    if (pose === 'crouch_cover') {
      rig.leftLegGroup.rotation.x = -0.85;
      rig.rightLegGroup.rotation.x = 0.65;
      rig.torsoGroup.rotation.x = 0.32;
    } else {
      rig.leftLegGroup.rotation.x +=
        (legSwing - rig.leftLegGroup.rotation.x) * damp;
      rig.rightLegGroup.rotation.x +=
        (-legSwing - rig.rightLegGroup.rotation.x) * damp;
      const targetTorsoLean =
        pose === 'chase' || pose === 'flee' ? 0.18 : 0.04;
      rig.torsoGroup.rotation.x +=
        (targetTorsoLean - rig.torsoGroup.rotation.x) * damp;
    }

    // 7. Upper-Body & Arm Posture by AI State
    if (pose === 'stagger') {
      const flinch = Math.sin(staggerProgress * Math.PI);
      rig.torsoGroup.rotation.x = -0.38 * flinch;
      rig.torsoGroup.rotation.z = 0.22 * flinch;
      rig.headGroup.rotation.x = -0.45 * flinch;
      rig.rightArmGroup.rotation.set(-0.95, -0.1, 0.2 * flinch);
      rig.leftArmGroup.rotation.set(-0.85, 0.2, -0.2 * flinch);
      return;
    }

    rig.torsoGroup.rotation.z *= 1 - damp;

    if (pose === 'aim' || pose === 'alert') {
      // Two-handed weapon raised to eye level aimed forward (+Z in local enemy space)
      rig.rightArmGroup.rotation.set(-1.48, -0.14, 0);
      rig.leftArmGroup.rotation.set(-1.42, 0.42, 0);
      rig.headGroup.rotation.set(0, 0, 0);
    } else if (pose === 'suspicious') {
      // Scanning left and right while holding weapon at low-ready
      const scanYaw = Math.sin(performance.now() * 0.0032) * 0.52;
      rig.headGroup.rotation.set(0, scanYaw, 0);
      rig.torsoGroup.rotation.y = scanYaw * 0.35;
      rig.rightArmGroup.rotation.set(-0.92, -0.15, 0);
      rig.leftArmGroup.rotation.set(-0.85, 0.32, 0);
    } else if (pose === 'crouch_cover') {
      // Tucked low behind cover with weapon ready
      rig.rightArmGroup.rotation.set(-1.15, -0.2, 0);
      rig.leftArmGroup.rotation.set(-1.05, 0.35, 0);
      rig.headGroup.rotation.set(-0.15, 0, 0);
    } else {
      // Patrol / Chase / Flee: natural arm swing with weapon held at ready (never T-pose)
      rig.torsoGroup.rotation.y *= 1 - damp;
      rig.headGroup.rotation.set(0, 0, 0);
      rig.rightArmGroup.rotation.set(-0.62 + legSwing * 0.35, -0.14, -0.05);
      rig.leftArmGroup.rotation.set(-0.42 - legSwing * 0.55, 0.18, 0.06);
    }

    // 8. If a glTF AnimationMixer is attached and within 35m, blend skeletal weights
    if (rig.mixer && distanceToCamera < 35) {
      const { idle, walk, run } = rig.actions;
      if (idle && walk && run) {
        if (moveSpeed < 0.2) {
          idle.setEffectiveWeight(1);
          walk.setEffectiveWeight(0);
          run.setEffectiveWeight(0);
        } else if (moveSpeed < 3.3) {
          idle.setEffectiveWeight(0);
          walk.setEffectiveWeight(1);
          run.setEffectiveWeight(0);
        } else {
          idle.setEffectiveWeight(0);
          walk.setEffectiveWeight(0);
          run.setEffectiveWeight(1);
        }
      }
      rig.mixer.update(dt);
    }
  };

  return {
    createRigForArchetype,
    updateRigAnimation,
    triggerRigMuzzleFlash,
    resetRigPose,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      createdRigs.length = 0;
    },
  };
}
