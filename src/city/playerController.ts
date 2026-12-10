import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CityLayoutData } from './cityGenerator';
import { CollisionWorld } from './setupCollisions';

export type CameraMode = 'first-person' | 'third-person' | 'fly';

export interface PlayerState {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  position: THREE.Vector3; // Foot position on ground
  velocity: THREE.Vector3; // Horizontal + Vertical velocity
  yaw: number;
  pitch: number;
  isGrounded: boolean;
  cameraMode: CameraMode;
  lastWalkMode: 'first-person' | 'third-person';
  headBobEnabled: boolean;
  bobTimer: number;
  smoothedCamPos: THREE.Vector3;
  smoothedLookTarget: THREE.Vector3;
  eyeHeight: number;
  walkSpeed: number;
  runSpeed: number;
  dispose: () => void;
}

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _resolvedXZ = { x: 0, z: 0 };
const _clampedCam = { x: 0, y: 0, z: 0 };

/**
 * Creates the player state and stylized 1980s Miami Vice low-poly character mesh
 * (`createPlayer`) spawned on an open path along Ocean Drive facing the skyline & coast.
 * Default mode on load is `'first-person'` walk mode at eye height `1.7` units.
 */
export function createPlayer(
  scene: THREE.Scene,
  layout: CityLayoutData,
  collisions: CollisionWorld
): PlayerState {
  const group = new THREE.Group();
  group.name = 'NeonCoastPlayerCharacter';

  const disposables: Array<{ dispose: () => void }> = [];

  // Build a composite 8-part stylized low-poly 1980s Miami character for 3rd-person view
  const jacketMat = new THREE.MeshStandardMaterial({
    color: 0xc8bed8, // Soft pastel lavender-cream Miami blazer (stays below bloom threshold)
    roughness: 0.78,
    metalness: 0.05,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: 0x1fb5ad, // Tropical teal undershirt
    roughness: 0.65,
    metalness: 0.05,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x261838, // Dark twilight trousers
    roughness: 0.65,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xdca48e,
    roughness: 0.65,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x1c1026,
    roughness: 0.7,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    roughness: 0.15,
    metalness: 0.85,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0a0e14,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });

  // 1. Contact shadow disc at feet (Y = 0.015)
  const shadowGeo = new THREE.CircleGeometry(0.42, 16);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.set(0, 0.015, 0);
  group.add(shadowMesh);

  // 2. Left & Right Legs (pivoted at hip Y = 0.72)
  const legGeo = new THREE.BoxGeometry(0.17, 0.72, 0.19);
  legGeo.translate(0, -0.36, 0);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.11, 0.72, 0);
  leftLeg.castShadow = true;
  leftLeg.receiveShadow = true;
  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.11, 0.72, 0);
  rightLeg.castShadow = true;
  rightLeg.receiveShadow = true;
  group.add(leftLeg, rightLeg);

  // 3. Torso Blazer & Teal Shirt Collar
  const torsoGeo = new THREE.BoxGeometry(0.44, 0.62, 0.24);
  const torsoMesh = new THREE.Mesh(torsoGeo, jacketMat);
  torsoMesh.position.set(0, 1.04, 0);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  group.add(torsoMesh);

  const shirtGeo = new THREE.BoxGeometry(0.2, 0.58, 0.25);
  const shirtMesh = new THREE.Mesh(shirtGeo, shirtMat);
  shirtMesh.position.set(0, 1.04, 0);
  shirtMesh.castShadow = true;
  shirtMesh.receiveShadow = true;
  group.add(shirtMesh);

  // 4. Left & Right Arms (pivoted at shoulder Y = 1.30)
  const armGeo = new THREE.BoxGeometry(0.14, 0.56, 0.15);
  armGeo.translate(0, -0.26, 0);
  const leftArm = new THREE.Mesh(armGeo, jacketMat);
  leftArm.position.set(-0.3, 1.3, 0);
  leftArm.castShadow = true;
  leftArm.receiveShadow = true;
  const rightArm = new THREE.Mesh(armGeo, jacketMat);
  rightArm.position.set(0.3, 1.3, 0);
  rightArm.castShadow = true;
  rightArm.receiveShadow = true;
  group.add(leftArm, rightArm);

  // 5. Head, Hair & Sunglasses Visor
  const headGeo = new THREE.BoxGeometry(0.28, 0.3, 0.28);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.position.set(0, 1.54, 0);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  group.add(headMesh);

  const hairGeo = new THREE.BoxGeometry(0.31, 0.14, 0.31);
  const hairMesh = new THREE.Mesh(hairGeo, hairMat);
  hairMesh.position.set(0, 1.66, -0.02);
  hairMesh.castShadow = true;
  hairMesh.receiveShadow = true;
  group.add(hairMesh);

  const visorGeo = new THREE.BoxGeometry(0.29, 0.07, 0.06);
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.position.set(0, 1.56, 0.14);
  visorMesh.castShadow = true;
  group.add(visorMesh);

  disposables.push(
    jacketMat,
    shirtMat,
    pantsMat,
    skinMat,
    hairMat,
    visorMat,
    shadowMat,
    shadowGeo,
    legGeo,
    torsoGeo,
    shirtGeo,
    armGeo,
    headGeo,
    hairGeo,
    visorGeo
  );

  // Spawn on the unobstructed Ocean Drive promenade edge (X = 6.1, Z = 55)
  // Looking North-West (-Z, -X) down the palm-lined Ocean Drive boulevard & pastel Art Deco hotels
  const spawnX = layout.coastalRoadX + layout.roadWidth / 2 - 0.9; // X = 6.1 (clear corridor between lamps and road)
  const spawnZ = 55;
  const spawnY = collisions.groundHeightAt(spawnX, spawnZ);

  const position = new THREE.Vector3(spawnX, spawnY, spawnZ);
  group.position.copy(position);
  // Hide character mesh in 1st-person mode (default on load)
  group.visible = false;
  scene.add(group);

  // Initial yaw facing along Ocean Drive toward the glowing Art Deco hotel skyline & horizon sun
  const initialYaw = 0.18; // Looking straight down Ocean Drive toward the skyline
  const initialPitch = 0.05; // Slight upward tilt to frame the tall skyline & large low sun

  const eyeHeight = 1.7;
  const initialEyePos = new THREE.Vector3(
    spawnX,
    spawnY + eyeHeight,
    spawnZ
  );

  return {
    group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    position,
    velocity: new THREE.Vector3(0, 0, 0),
    yaw: initialYaw,
    pitch: initialPitch,
    isGrounded: true,
    cameraMode: 'first-person',
    lastWalkMode: 'first-person',
    headBobEnabled: true,
    bobTimer: 0,
    smoothedCamPos: initialEyePos.clone(),
    smoothedLookTarget: new THREE.Vector3(
      spawnX - Math.sin(initialYaw) * 10,
      spawnY + eyeHeight,
      spawnZ - Math.cos(initialYaw) * 10
    ),
    eyeHeight,
    walkSpeed: 4.0,
    runSpeed: 9.0,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/**
 * Switches camera modes (`toggleCameraMode`):
 * - Pressing `'C'` cycles: `'first-person'` -> `'third-person'` -> `'fly'` -> `'first-person'`
 * - Pressing `'V'` switches quickly between walk (`'first-person'` / `'third-person'`) and `'fly'` mode
 * - Can also accept an explicit target mode from the control panel.
 */
export function toggleCameraMode(
  player: PlayerState,
  camera: THREE.PerspectiveCamera,
  orbitControls: OrbitControls,
  trigger: 'cycle-c' | 'quick-v' | CameraMode
): CameraMode {
  let nextMode: CameraMode = player.cameraMode;

  if (trigger === 'cycle-c') {
    if (player.cameraMode === 'first-person') nextMode = 'third-person';
    else if (player.cameraMode === 'third-person') nextMode = 'fly';
    else nextMode = 'first-person';
  } else if (trigger === 'quick-v') {
    if (player.cameraMode === 'fly') {
      nextMode = player.lastWalkMode;
    } else {
      player.lastWalkMode = player.cameraMode;
      nextMode = 'fly';
    }
  } else {
    nextMode = trigger;
  }

  if (nextMode !== 'fly') {
    player.lastWalkMode = nextMode;
  }

  player.cameraMode = nextMode;
  player.group.visible = nextMode === 'third-person';

  if (nextMode === 'fly') {
    // Release pointer lock if active and enable original free OrbitControls
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    orbitControls.enabled = true;
    // Frame the city panoramically or from elevated vantage
    camera.position.set(72, 34, 96);
    orbitControls.target.set(-18, 10, -8);
    orbitControls.update();
  } else {
    orbitControls.enabled = false;
    // Sync smoothed camera to player immediately so switching modes has zero jump
    const eyeY = player.position.y + player.eyeHeight;
    player.smoothedCamPos.set(player.position.x, eyeY, player.position.z);
  }

  return nextMode;
}

/**
 * Per-frame player controller update (`updatePlayer`):
 * - Handles W/A/S/D walk (4 units/s), Shift run (9 units/s), Space jump, and smooth acceleration/deceleration
 * - Resolves 2D wall-sliding collisions against buildings, palm trunks, lamp posts, and parked props
 * - Enforces ground lock & gravity across sidewalks, roads, seawall, and sloping beach
 * - Applies subtle head-bob (stronger when running, toggleable)
 * - Drives either the 1st-person eye camera (1.7 units) or the smooth 3rd-person follow camera
 */
export function updatePlayer(
  player: PlayerState,
  camera: THREE.PerspectiveCamera,
  collisions: CollisionWorld,
  pressedKeys: Set<string>,
  delta: number
): void {
  if (player.cameraMode === 'fly') {
    return;
  }

  // Optional keyboard look fallback (ArrowLeft/Right/Up/Down when pointer lock isn't active)
  const turnSpeed = 1.65;
  if (pressedKeys.has('ArrowLeft')) player.yaw += turnSpeed * delta;
  if (pressedKeys.has('ArrowRight')) player.yaw -= turnSpeed * delta;
  if (pressedKeys.has('ArrowUp') && !pressedKeys.has('KeyW')) {
    player.pitch = Math.min(1.25, player.pitch + turnSpeed * 0.7 * delta);
  }
  if (pressedKeys.has('ArrowDown') && !pressedKeys.has('KeyS')) {
    player.pitch = Math.max(-1.25, player.pitch - turnSpeed * 0.7 * delta);
  }

  // Forward direction on horizontal plane from player.yaw
  // Convention: yaw = 0 faces -Z; +yaw rotates left toward -X
  _forward.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)).normalize();
  _right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw)).normalize();

  _wishDir.set(0, 0, 0);
  if (pressedKeys.has('KeyW')) _wishDir.add(_forward);
  if (pressedKeys.has('KeyS')) _wishDir.sub(_forward);
  if (pressedKeys.has('KeyD')) _wishDir.add(_right);
  if (pressedKeys.has('KeyA')) _wishDir.sub(_right);

  const isMoving = _wishDir.lengthSq() > 0;
  if (isMoving) {
    _wishDir.normalize();
  }

  const isRunning =
    pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight');
  const targetSpeed = isMoving
    ? isRunning
      ? player.runSpeed
      : player.walkSpeed
    : 0;

  const targetVx = _wishDir.x * targetSpeed;
  const targetVz = _wishDir.z * targetSpeed;

  // Smooth exponential acceleration & deceleration
  const accelRate = isMoving ? 12.0 : 10.5;
  const dampFactor = 1 - Math.exp(-accelRate * delta);
  player.velocity.x += (targetVx - player.velocity.x) * dampFactor;
  player.velocity.z += (targetVz - player.velocity.z) * dampFactor;

  // Horizontal displacement with wall-sliding collision resolution
  const desiredX = player.position.x + player.velocity.x * delta;
  const desiredZ = player.position.z + player.velocity.z * delta;

  collisions.resolvePosition(
    player.position.x,
    player.position.z,
    desiredX,
    desiredZ,
    _resolvedXZ
  );

  player.position.x = _resolvedXZ.x;
  player.position.z = _resolvedXZ.z;

  // Jump & Gravity + Ground Lock
  const groundY = collisions.groundHeightAt(
    player.position.x,
    player.position.z
  );

  if (player.isGrounded && pressedKeys.has('Space')) {
    player.velocity.y = 7.4; // Crisp jump impulse
    player.isGrounded = false;
  }

  if (!player.isGrounded) {
    player.velocity.y -= 20.0 * delta; // Simple gravity
    player.position.y += player.velocity.y * delta;
    if (player.position.y <= groundY) {
      player.position.y = groundY;
      player.velocity.y = 0;
      player.isGrounded = true;
    }
  } else {
    // Smoothly follow ground elevation transitions (road -> sidewalk curb -> beach slope)
    const groundFollow = 1 - Math.exp(-22 * delta);
    player.position.y += (groundY - player.position.y) * groundFollow;
  }

  // Update 3rd-person character mesh position, facing yaw, and limb walk cycle
  const horizSpeed = Math.hypot(player.velocity.x, player.velocity.z);
  player.group.position.copy(player.position);
  // Character model faces +Z in local space, whereas camera forward is (-sin(yaw), -cos(yaw))
  player.group.rotation.y = player.yaw + Math.PI;

  if (horizSpeed > 0.15 && player.isGrounded) {
    const freq = isRunning ? 13.5 : 8.5;
    player.bobTimer += delta * freq;
    const swing = Math.sin(player.bobTimer) * Math.min(1, horizSpeed / 4) * 0.55;
    player.leftLeg.rotation.x = swing;
    player.rightLeg.rotation.x = -swing;
    player.leftArm.rotation.x = -swing * 0.75;
    player.rightArm.rotation.x = swing * 0.75;
  } else {
    const settle = 1 - Math.exp(-12 * delta);
    player.leftLeg.rotation.x *= 1 - settle;
    player.rightLeg.rotation.x *= 1 - settle;
    player.leftArm.rotation.x *= 1 - settle;
    player.rightArm.rotation.x *= 1 - settle;
  }

  // Subtle head-bob calculation (stronger when running, can be toggled off)
  let bobOffsetY = 0;
  let bobOffsetX = 0;
  if (player.headBobEnabled && player.isGrounded && horizSpeed > 0.2) {
    const bobAmp = isRunning ? 0.075 : 0.035;
    const speedRatio = Math.min(1, horizSpeed / player.walkSpeed);
    bobOffsetY = Math.sin(player.bobTimer * 2.0) * bobAmp * speedRatio;
    bobOffsetX = Math.cos(player.bobTimer) * bobAmp * 0.45 * speedRatio;
  }

  const eyeY = player.position.y + player.eyeHeight + bobOffsetY;

  if (player.cameraMode === 'first-person') {
    camera.position.set(
      player.position.x + _right.x * bobOffsetX,
      eyeY,
      player.position.z + _right.z * bobOffsetX
    );

    const cosPitch = Math.cos(player.pitch);
    const lookX = camera.position.x - Math.sin(player.yaw) * cosPitch * 10;
    const lookY = camera.position.y + Math.sin(player.pitch) * 10;
    const lookZ = camera.position.z - Math.cos(player.yaw) * cosPitch * 10;
    camera.lookAt(lookX, lookY, lookZ);
  } else if (player.cameraMode === 'third-person') {
    // Smooth 3rd-person follow camera behind and slightly above the character
    const followDist = 4.6;
    const followHeight = 2.15;
    const desiredCamX =
      player.position.x + Math.sin(player.yaw) * followDist;
    const desiredCamY =
      player.position.y + followHeight - Math.sin(player.pitch) * 1.6;
    const desiredCamZ =
      player.position.z + Math.cos(player.yaw) * followDist;

    // Pull camera in if a building wall is between the player and desired camera offset
    collisions.clampCameraPullIn(
      player.position.x,
      player.position.y + 1.35,
      player.position.z,
      desiredCamX,
      desiredCamY,
      desiredCamZ,
      _clampedCam
    );

    const camSmooth = 1 - Math.exp(-14 * delta);
    player.smoothedCamPos.x +=
      (_clampedCam.x - player.smoothedCamPos.x) * camSmooth;
    player.smoothedCamPos.y +=
      (_clampedCam.y - player.smoothedCamPos.y) * camSmooth;
    player.smoothedCamPos.z +=
      (_clampedCam.z - player.smoothedCamPos.z) * camSmooth;

    camera.position.copy(player.smoothedCamPos);

    const targetLookX = player.position.x - Math.sin(player.yaw) * 6;
    const targetLookY =
      player.position.y + 1.45 + Math.sin(player.pitch) * 2.5 + bobOffsetY * 0.5;
    const targetLookZ = player.position.z - Math.cos(player.yaw) * 6;

    player.smoothedLookTarget.x +=
      (targetLookX - player.smoothedLookTarget.x) * camSmooth;
    player.smoothedLookTarget.y +=
      (targetLookY - player.smoothedLookTarget.y) * camSmooth;
    player.smoothedLookTarget.z +=
      (targetLookZ - player.smoothedLookTarget.z) * camSmooth;

    camera.lookAt(player.smoothedLookTarget);
  }
}
