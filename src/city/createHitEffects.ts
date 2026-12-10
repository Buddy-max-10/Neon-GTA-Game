/**
 * Pooled, Zero-GC Hit Effects Subsystem (`createHitEffects`):
 * - Short, thin bullet tracers on every 3rd bullet (pooled InstancedMesh, max 16)
 * - Surface-specific impact bursts (dust puffs on concrete, sparks on metal & cars,
 *   wood splinters on palm trees/wood; pooled InstancedMesh, max 120)
 * - Small bullet decals oriented to hit surface normal that fade over 20 seconds
 *   (pooled InstancedMesh, max 48)
 * - Brass shell casings that eject from the weapon and bounce on the ground
 *   (pooled InstancedMesh, max 40)
 */

import * as THREE from 'three';
import { ImpactSurfaceType } from './createWeaponAudio';

export interface HitEffectsBundle {
  group: THREE.Group;
  spawnTracer: (start: THREE.Vector3, end: THREE.Vector3) => void;
  spawnSurfaceImpact: (
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surface: ImpactSurfaceType
  ) => void;
  spawnShellCasing: (
    ejectPos: THREE.Vector3,
    rightDir: THREE.Vector3,
    upDir: THREE.Vector3,
    forwardDir: THREE.Vector3,
    groundY: number
  ) => void;
  getActiveCounts: () => {
    tracers: number;
    particles: number;
    decals: number;
    casings: number;
  };
  update: (delta: number) => void;
  dispose: () => void;
}

const MAX_TRACERS = 16;
const MAX_PARTICLES = 120;
const MAX_DECALS = 48;
const MAX_CASINGS = 40; // Prompt requirement: pooled, max 40
const DECAL_LIFETIME = 20.0; // Prompt requirement: decals fade over 20 seconds

interface TracerSlot {
  active: boolean;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  age: number;
  maxAge: number;
}

interface ParticleSlot {
  active: boolean;
  surface: ImpactSurfaceType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  scale: number;
  age: number;
  maxAge: number;
}

interface DecalSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  baseScale: number;
  age: number;
}

interface CasingSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  groundY: number;
  age: number;
  maxAge: number;
}

// Pre-allocated module-scope math helpers (Zero per-frame allocations)
const _dummy = new THREE.Object3D();
const _vStart = new THREE.Vector3();
const _vEnd = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();

export function createHitEffects(scene: THREE.Scene): HitEffectsBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastWeaponHitEffects';

  const disposables: Array<{ dispose: () => void }> = [];

  // ---------------------------------------------------------------------------
  // 1. Pooled Bullet Tracers (short, thin glowing segment on every 3rd bullet)
  // ---------------------------------------------------------------------------
  const tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6);
  const tracerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.4, 1.25, 0.85),
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const tracerInst = new THREE.InstancedMesh(
    tracerGeo,
    tracerMat,
    MAX_TRACERS
  );
  tracerInst.frustumCulled = false;
  group.add(tracerInst);
  disposables.push(tracerGeo, tracerMat);

  const tracers: TracerSlot[] = Array.from({ length: MAX_TRACERS }, () => ({
    active: false,
    startX: 0,
    startY: 0,
    startZ: 0,
    endX: 0,
    endY: 0,
    endZ: 0,
    age: 0,
    maxAge: 0.085,
  }));
  let nextTracerIdx = 0;

  // ---------------------------------------------------------------------------
  // 2. Pooled Surface Impact Particles (Concrete Dust, Metal Sparks, Wood Splinters)
  // ---------------------------------------------------------------------------
  const particleGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  const particleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.5,
    metalness: 0.2,
  });
  const particleInst = new THREE.InstancedMesh(
    particleGeo,
    particleMat,
    MAX_PARTICLES
  );
  particleInst.frustumCulled = false;
  group.add(particleInst);
  disposables.push(particleGeo, particleMat);

  const particles: ParticleSlot[] = Array.from(
    { length: MAX_PARTICLES },
    () => ({
      active: false,
      surface: 'concrete',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 9.8,
      scale: 1,
      age: 0,
      maxAge: 0.4,
    })
  );
  let nextParticleIdx = 0;

  // ---------------------------------------------------------------------------
  // 3. Pooled Bullet Impact Decals (fade smoothly over 20 seconds)
  // ---------------------------------------------------------------------------
  const decalGeo = new THREE.CircleGeometry(0.065, 10);
  const decalMat = new THREE.MeshBasicMaterial({
    color: 0x16181d,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
  const decalInst = new THREE.InstancedMesh(decalGeo, decalMat, MAX_DECALS);
  decalInst.frustumCulled = false;
  group.add(decalInst);
  disposables.push(decalGeo, decalMat);

  const decals: DecalSlot[] = Array.from({ length: MAX_DECALS }, () => ({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    baseScale: 1,
    age: 0,
  }));
  let nextDecalIdx = 0;

  // ---------------------------------------------------------------------------
  // 4. Pooled Brass Shell Casings (max 40, eject & bounce off ground)
  // ---------------------------------------------------------------------------
  const casingGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.036, 8);
  casingGeo.rotateZ(Math.PI / 2);
  const casingMat = new THREE.MeshStandardMaterial({
    color: 0xe6b85c,
    roughness: 0.24,
    metalness: 0.88,
  });
  const casingInst = new THREE.InstancedMesh(
    casingGeo,
    casingMat,
    MAX_CASINGS
  );
  casingInst.castShadow = false;
  casingInst.receiveShadow = false;
  casingInst.frustumCulled = false;
  group.add(casingInst);
  disposables.push(casingGeo, casingMat);

  const casings: CasingSlot[] = Array.from({ length: MAX_CASINGS }, () => ({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    groundY: 0,
    age: 0,
    maxAge: 6.5,
  }));
  let nextCasingIdx = 0;

  // Initialize all instance matrices to zero scale
  _dummy.position.set(0, -100, 0);
  _dummy.scale.set(0, 0, 0);
  _dummy.updateMatrix();

  for (let i = 0; i < MAX_TRACERS; i++) tracerInst.setMatrixAt(i, _dummy.matrix);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particleInst.setMatrixAt(i, _dummy.matrix);
    particleInst.setColorAt(i, _color.setHex(0xffffff));
  }
  for (let i = 0; i < MAX_DECALS; i++) decalInst.setMatrixAt(i, _dummy.matrix);
  for (let i = 0; i < MAX_CASINGS; i++) casingInst.setMatrixAt(i, _dummy.matrix);

  tracerInst.instanceMatrix.needsUpdate = true;
  particleInst.instanceMatrix.needsUpdate = true;
  if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
  decalInst.instanceMatrix.needsUpdate = true;
  casingInst.instanceMatrix.needsUpdate = true;

  const spawnTracer = (start: THREE.Vector3, end: THREE.Vector3) => {
    const slot = tracers[nextTracerIdx];
    nextTracerIdx = (nextTracerIdx + 1) % MAX_TRACERS;

    slot.active = true;
    slot.startX = start.x;
    slot.startY = start.y;
    slot.startZ = start.z;
    slot.endX = end.x;
    slot.endY = end.y;
    slot.endZ = end.z;
    slot.age = 0;
    slot.maxAge = 0.085;
  };

  const spawnSurfaceImpact = (
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surface: ImpactSurfaceType
  ) => {
    // 1. Spawn small bullet decal oriented to surface normal (fades over 20s)
    const dSlot = decals[nextDecalIdx];
    nextDecalIdx = (nextDecalIdx + 1) % MAX_DECALS;
    dSlot.active = true;
    dSlot.x = point.x + normal.x * 0.016;
    dSlot.y = point.y + normal.y * 0.016;
    dSlot.z = point.z + normal.z * 0.016;
    _quat.setFromUnitVectors(_zAxis, normal);
    dSlot.qx = _quat.x;
    dSlot.qy = _quat.y;
    dSlot.qz = _quat.z;
    dSlot.qw = _quat.w;
    dSlot.baseScale = 0.85 + Math.random() * 0.4;
    dSlot.age = 0;

    // 2. Spawn 8 surface-specific particles (dust puffs / sparks / wood splinters)
    const burstCount = surface === 'metal' || surface === 'car' ? 10 : 8;
    for (let i = 0; i < burstCount; i++) {
      const idx = nextParticleIdx;
      nextParticleIdx = (nextParticleIdx + 1) % MAX_PARTICLES;
      const p = particles[idx];

      p.active = true;
      p.surface = surface;
      p.x = point.x + normal.x * 0.04;
      p.y = point.y + normal.y * 0.04;
      p.z = point.z + normal.z * 0.04;
      p.age = 0;

      const spreadX = (Math.random() - 0.5) * 2.2;
      const spreadY = Math.random() * 1.6;
      const spreadZ = (Math.random() - 0.5) * 2.2;

      if (surface === 'metal' || surface === 'car') {
        // Bright high-speed sparks
        p.vx = normal.x * (3.2 + Math.random() * 3.5) + spreadX * 2.2;
        p.vy = normal.y * (2.8 + Math.random() * 3.0) + spreadY * 2.5;
        p.vz = normal.z * (3.2 + Math.random() * 3.5) + spreadZ * 2.2;
        p.gravity = 16.0;
        p.scale = 0.65 + Math.random() * 0.55;
        p.maxAge = 0.28 + Math.random() * 0.18;
        _color.setHex(Math.random() > 0.35 ? 0xffbe42 : 0xfff0a8);
      } else if (surface === 'wood') {
        // Tumbling brown wood splinters
        p.vx = normal.x * (1.8 + Math.random() * 2.0) + spreadX * 1.3;
        p.vy = normal.y * (1.8 + Math.random() * 2.2) + spreadY * 1.6;
        p.vz = normal.z * (1.8 + Math.random() * 2.0) + spreadZ * 1.3;
        p.gravity = 13.5;
        p.scale = 0.85 + Math.random() * 0.6;
        p.maxAge = 0.36 + Math.random() * 0.2;
        _color.setHex(Math.random() > 0.5 ? 0x9c7248 : 0x735133);
      } else {
        // Expanding concrete dust puff
        p.vx = normal.x * (1.1 + Math.random() * 1.4) + spreadX * 0.85;
        p.vy = normal.y * (0.9 + Math.random() * 1.2) + spreadY * 0.9;
        p.vz = normal.z * (1.1 + Math.random() * 1.4) + spreadZ * 0.85;
        p.gravity = 2.4;
        p.scale = 1.4 + Math.random() * 1.1;
        p.maxAge = 0.45 + Math.random() * 0.25;
        _color.setHex(Math.random() > 0.5 ? 0xc8c4bc : 0xa6a29a);
      }

      particleInst.setColorAt(idx, _color);
    }
    if (particleInst.instanceColor) {
      particleInst.instanceColor.needsUpdate = true;
    }
  };

  const spawnShellCasing = (
    ejectPos: THREE.Vector3,
    rightDir: THREE.Vector3,
    upDir: THREE.Vector3,
    forwardDir: THREE.Vector3,
    groundY: number
  ) => {
    const c = casings[nextCasingIdx];
    nextCasingIdx = (nextCasingIdx + 1) % MAX_CASINGS;

    c.active = true;
    c.x = ejectPos.x;
    c.y = ejectPos.y;
    c.z = ejectPos.z;

    const rightSpeed = 1.85 + Math.random() * 0.85;
    const upSpeed = 1.45 + Math.random() * 0.65;
    const backSpeed = -0.35 + (Math.random() - 0.5) * 0.5;

    c.vx =
      rightDir.x * rightSpeed +
      upDir.x * upSpeed +
      forwardDir.x * backSpeed;
    c.vy =
      rightDir.y * rightSpeed +
      upDir.y * upSpeed +
      forwardDir.y * backSpeed;
    c.vz =
      rightDir.z * rightSpeed +
      upDir.z * upSpeed +
      forwardDir.z * backSpeed;

    c.rx = Math.random() * Math.PI * 2;
    c.ry = Math.random() * Math.PI * 2;
    c.rz = Math.random() * Math.PI * 2;
    c.vrx = (Math.random() - 0.5) * 28;
    c.vry = (Math.random() - 0.5) * 28;
    c.vrz = (Math.random() - 0.5) * 28;
    c.groundY = groundY + 0.015;
    c.age = 0;
    c.maxAge = 6.5;
  };

  const update = (delta: number) => {
    const dt = Math.min(Math.max(delta, 0.001), 0.1);

    // 1. Update short, thin bullet tracers
    let tracersDirty = false;
    for (let i = 0; i < MAX_TRACERS; i++) {
      const t = tracers[i];
      if (!t.active) continue;
      tracersDirty = true;
      t.age += dt;
      if (t.age >= t.maxAge) {
        t.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        tracerInst.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const progress = t.age / t.maxAge;
      _vStart.set(t.startX, t.startY, t.startZ);
      _vEnd.set(t.endX, t.endY, t.endZ);
      _vDir.subVectors(_vEnd, _vStart);
      const totalDist = _vDir.length();

      if (totalDist < 0.2) {
        t.active = false;
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        tracerInst.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      _vDir.divideScalar(totalDist);
      // Short, thin tracer segment (max 4.5m long) darting from muzzle to target
      const segLen = Math.min(4.5, totalDist * 0.45);
      const headDist = Math.min(totalDist, progress * totalDist + segLen * 0.5);
      const tailDist = Math.max(0, headDist - segLen);
      const midDist = (headDist + tailDist) * 0.5;
      const actualLen = Math.max(0.05, headDist - tailDist);

      _vMid.copy(_vStart).addScaledVector(_vDir, midDist);
      _quat.setFromUnitVectors(_upAxis, _vDir);

      _dummy.position.copy(_vMid);
      _dummy.quaternion.copy(_quat);
      _dummy.scale.set(1 - progress * 0.5, actualLen, 1 - progress * 0.5);
      _dummy.updateMatrix();
      tracerInst.setMatrixAt(i, _dummy.matrix);
    }
    if (tracersDirty) {
      tracerInst.instanceMatrix.needsUpdate = true;
    }

    // 2. Update surface impact particles
    let particlesDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      particlesDirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        particleInst.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const lifeRatio = p.age / p.maxAge;
      const s =
        p.surface === 'concrete'
          ? p.scale * (1 + lifeRatio * 1.6) * (1 - lifeRatio * 0.7)
          : p.scale * (1 - lifeRatio);

      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.age * 8, p.age * 11, p.age * 6);
      _dummy.scale.set(
        s,
        s,
        p.surface === 'metal' || p.surface === 'car' ? s * 2.2 : s
      );
      _dummy.updateMatrix();
      particleInst.setMatrixAt(i, _dummy.matrix);
    }
    if (particlesDirty) {
      particleInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Update decals (fade smoothly over 20 seconds)
    let decalsDirty = false;
    for (let i = 0; i < MAX_DECALS; i++) {
      const d = decals[i];
      if (!d.active) continue;
      decalsDirty = true;
      d.age += dt;
      if (d.age >= DECAL_LIFETIME) {
        d.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        decalInst.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      // Smoothly shrink/fade in the final 5 seconds of the 20s lifetime
      const fadeFactor =
        d.age > DECAL_LIFETIME - 5.0
          ? Math.max(0, (DECAL_LIFETIME - d.age) / 5.0)
          : 1.0;
      const s = d.baseScale * fadeFactor;

      _dummy.position.set(d.x, d.y, d.z);
      _dummy.quaternion.set(d.qx, d.qy, d.qz, d.qw);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      decalInst.setMatrixAt(i, _dummy.matrix);
    }
    if (decalsDirty) {
      decalInst.instanceMatrix.needsUpdate = true;
    }

    // 4. Update ejecting & bouncing shell casings (pooled, max 40)
    let casingsDirty = false;
    for (let i = 0; i < MAX_CASINGS; i++) {
      const c = casings[i];
      if (!c.active) continue;
      casingsDirty = true;
      c.age += dt;
      if (c.age >= c.maxAge) {
        c.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        casingInst.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      c.vy -= 14.5 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;

      // Ground bounce physics
      if (c.y <= c.groundY) {
        c.y = c.groundY;
        if (Math.abs(c.vy) > 0.35) {
          c.vy = -c.vy * 0.42;
          c.vx *= 0.68;
          c.vz *= 0.68;
          c.vrx *= 0.6;
          c.vry *= 0.6;
          c.vrz *= 0.6;
        } else {
          c.vy = 0;
          c.vx *= 0.82;
          c.vz *= 0.82;
          c.vrx = 0;
          c.vry = 0;
          c.vrz = 0;
        }
      }

      c.rx += c.vrx * dt;
      c.ry += c.vry * dt;
      c.rz += c.vrz * dt;

      const fadeScale =
        c.age > c.maxAge - 1.0 ? Math.max(0, c.maxAge - c.age) : 1.0;
      _dummy.position.set(c.x, c.y, c.z);
      _dummy.rotation.set(c.rx, c.ry, c.rz);
      _dummy.scale.setScalar(fadeScale);
      _dummy.updateMatrix();
      casingInst.setMatrixAt(i, _dummy.matrix);
    }
    if (casingsDirty) {
      casingInst.instanceMatrix.needsUpdate = true;
    }
  };

  const getActiveCounts = () => {
    let tCount = 0;
    let pCount = 0;
    let dCount = 0;
    let cCount = 0;
    for (let i = 0; i < MAX_TRACERS; i++) if (tracers[i].active) tCount++;
    for (let i = 0; i < MAX_PARTICLES; i++) if (particles[i].active) pCount++;
    for (let i = 0; i < MAX_DECALS; i++) if (decals[i].active) dCount++;
    for (let i = 0; i < MAX_CASINGS; i++) if (casings[i].active) cCount++;
    return {
      tracers: tCount,
      particles: pCount,
      decals: dCount,
      casings: cCount,
    };
  };

  scene.add(group);

  return {
    group,
    spawnTracer,
    spawnSurfaceImpact,
    spawnShellCasing,
    getActiveCounts,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
