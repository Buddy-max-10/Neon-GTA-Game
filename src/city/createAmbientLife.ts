import * as THREE from 'three';
import { CityLayoutData, createSeededRandom } from './cityGenerator';

export interface AmbientLifeBundle {
  group: THREE.Group;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

interface GullSpec {
  centerX: number;
  centerZ: number;
  altitude: number;
  radius: number;
  speed: number;
  phase: number;
}

interface FireflySpec {
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Adds ambient coastal atmosphere (`createAmbientLife`):
 * 1. Seagulls gliding and flapping gently in thermal circles over the beach and ocean.
 * 2. Faint floating neon light particles drifting near the beachfront & downtown neon zones.
 */
export function createAmbientLife(
  scene: THREE.Scene,
  layout: CityLayoutData
): AmbientLifeBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastAmbientLifeLayer';

  const disposables: Array<{ dispose: () => void }> = [];
  const rand = createSeededRandom(1992);

  // ---------------------------------------------------------------------------
  // 1. Gliding Coastal Seagulls (Instanced left & right wings for gentle flapping)
  // ---------------------------------------------------------------------------
  const gullCount = 18;
  const gulls: GullSpec[] = [];

  for (let i = 0; i < gullCount; i++) {
    gulls.push({
      centerX: layout.coastalRoadX + (rand() - 0.25) * 45,
      centerZ: (rand() - 0.5) * 160,
      altitude: 16 + rand() * 18,
      radius: 14 + rand() * 18,
      speed: (0.28 + rand() * 0.22) * (i % 2 === 0 ? 1 : -1),
      phase: rand() * Math.PI * 2,
    });
  }

  // Swept low-poly wing geometry pivoted at the bird's centerline (x = 0)
  const wingGeo = new THREE.BoxGeometry(0.95, 0.05, 0.32);
  wingGeo.translate(0.46, 0, 0);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xfff5f8,
    emissive: 0xff9ec4,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });

  const leftWingInst = new THREE.InstancedMesh(wingGeo, wingMat, gullCount);
  const rightWingInst = new THREE.InstancedMesh(wingGeo, wingMat, gullCount);
  leftWingInst.frustumCulled = false;
  rightWingInst.frustumCulled = false;

  group.add(leftWingInst, rightWingInst);
  disposables.push(wingGeo, wingMat);

  // ---------------------------------------------------------------------------
  // 2. Faint Floating Light Particles near Neon Areas (Instanced)
  // ---------------------------------------------------------------------------
  const particleCount = 110;
  const particles: FireflySpec[] = [];

  const particleGeo = new THREE.OctahedronGeometry(0.14, 0);
  const particleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    toneMapped: false,
  });

  const particleInst = new THREE.InstancedMesh(
    particleGeo,
    particleMat,
    particleCount
  );
  particleInst.frustumCulled = false;

  const neonColors = ['#ff2a85', '#00f5d4', '#ff5eae', '#00e5ff'];

  for (let i = 0; i < particleCount; i++) {
    // Cluster near building neon facades and Ocean Drive
    const b = layout.buildings[i % layout.buildings.length];
    const angle = rand() * Math.PI * 2;
    const dist = b.baseWidth * 0.6 + rand() * 3.5;

    const spec: FireflySpec = {
      baseX: b.x + Math.cos(angle) * dist,
      baseY: 1.5 + rand() * Math.min(b.baseHeight, 18),
      baseZ: b.z + Math.sin(angle) * dist,
      phase: rand() * Math.PI * 2,
      speed: 0.6 + rand() * 0.9,
    };
    particles.push(spec);

    _color.set(neonColors[i % neonColors.length]);
    particleInst.setColorAt(i, _color);
  }
  if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;

  group.add(particleInst);
  disposables.push(particleGeo, particleMat);

  scene.add(group);

  const update = (elapsedTime: number) => {
    // Update gliding seagulls
    for (let i = 0; i < gullCount; i++) {
      const g = gulls[i];
      const theta = g.phase + elapsedTime * g.speed;
      const gx = g.centerX + Math.cos(theta) * g.radius;
      const gz = g.centerZ + Math.sin(theta) * g.radius;
      const gy = g.altitude + Math.sin(elapsedTime * 1.4 + g.phase) * 1.2;

      const vx = -Math.sin(theta) * g.speed;
      const vz = Math.cos(theta) * g.speed;
      const yaw = Math.atan2(vx, vz);
      const flap = Math.sin(elapsedTime * 5.2 + g.phase) * 0.36;

      // Right wing
      _dummy.position.set(gx, gy, gz);
      _dummy.rotation.set(0, yaw, flap);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      rightWingInst.setMatrixAt(i, _dummy.matrix);

      // Left wing (mirrored by rotating yaw + PI and inverting flap)
      _dummy.rotation.set(0, yaw + Math.PI, flap);
      _dummy.updateMatrix();
      leftWingInst.setMatrixAt(i, _dummy.matrix);
    }
    rightWingInst.instanceMatrix.needsUpdate = true;
    leftWingInst.instanceMatrix.needsUpdate = true;

    // Update floating neon light particles
    for (let i = 0; i < particleCount; i++) {
      const p = particles[i];
      const t = elapsedTime * p.speed + p.phase;
      const px = p.baseX + Math.sin(t) * 0.85;
      const py = p.baseY + Math.cos(t * 0.8) * 1.1;
      const pz = p.baseZ + Math.cos(t * 1.1) * 0.85;
      const pulse = 0.65 + Math.sin(t * 2.2) * 0.35;

      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, t, 0);
      _dummy.scale.setScalar(pulse);
      _dummy.updateMatrix();
      particleInst.setMatrixAt(i, _dummy.matrix);
    }
    particleInst.instanceMatrix.needsUpdate = true;
  };

  update(0);

  return {
    group,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
