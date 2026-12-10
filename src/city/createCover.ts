import * as THREE from 'three';
import { CityLayoutData } from './cityGenerator';
import { CollisionWorld } from './setupCollisions';

export type CoverType = 'dumpster' | 'barrier' | 'car' | 'wall';

export interface CoverSpot {
  id: number;
  x: number; // Position where the enemy stands/crouches behind cover
  y: number;
  z: number;
  objectX: number; // Center of the physical obstacle providing cover
  objectZ: number;
  normalX: number; // Outward normal pointing from obstacle toward the safe cover stand point
  normalZ: number;
  crouchHeight: number;
  type: CoverType;
  occupiedByEnemyId: number | null;
}

export interface CoverBox3D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  surface: 'metal' | 'concrete' | 'wood';
}

export interface CoverBundle {
  group: THREE.Group;
  spots: CoverSpot[];
  coverBoxes: CoverBox3D[];
  findNearestAvailableCover: (
    enemyId: number,
    ex: number,
    ez: number,
    threatX: number,
    threatZ: number,
    maxSearchDist?: number
  ) => CoverSpot | null;
  releaseCover: (enemyId: number) => void;
  resetAllReservations: () => void;
  checkLineOfSight: (
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    vehicles?: Array<{ x: number; y: number; z: number }>,
    ignoreCoverBoxes?: boolean
  ) => boolean;
  dispose: () => void;
}

/**
 * Analytical 3D ray-segment vs AABB intersection check (zero allocations).
 * Returns true if the segment from O to T (length dist) intersects the box within [minT, maxT].
 */
export function segmentIntersectsAABB(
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
  maxT: number
): boolean {
  let tmin = minT;
  let tmax = maxT;

  if (Math.abs(dx) < 1e-7) {
    if (ox < minX || ox > maxX) return false;
  } else {
    const invX = 1 / dx;
    let t1 = (minX - ox) * invX;
    let t2 = (maxX - ox) * invX;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  if (Math.abs(dy) < 1e-7) {
    if (oy < minY || oy > maxY) return false;
  } else {
    const invY = 1 / dy;
    let t1 = (minY - oy) * invY;
    let t2 = (maxY - oy) * invY;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-7) {
    if (oz < minZ || oz > maxZ) return false;
  } else {
    const invZ = 1 / dz;
    let t1 = (minZ - oz) * invZ;
    let t2 = (maxZ - oz) * invZ;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  return tmax >= tmin && tmin <= maxT && tmax >= minT;
}

/**
 * Creates tactical cover objects (`createCover`) around Neon Coast enemy hotspots
 * (painted steel dumpsters, concrete barriers, wall corners, and parked car cover points)
 * plus zero-allocation cover reservation and 3D Line-of-Sight raycast helpers.
 */
export function createCover(
  scene: THREE.Scene,
  layout: CityLayoutData,
  collisions: CollisionWorld
): CoverBundle {
  const group = new THREE.Group();
  group.name = 'NeonCoastTacticalCover';

  const disposables: Array<{ dispose: () => void }> = [];
  const spots: CoverSpot[] = [];
  const coverBoxes: CoverBox3D[] = [];
  let nextSpotId = 1;

  // Shared PBR materials for dumpsters and concrete barriers
  const dumpsterBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1d3b32,
    roughness: 0.62,
    metalness: 0.45,
  });
  const dumpsterLidMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    roughness: 0.75,
    metalness: 0.25,
  });
  const concreteBarrierMat = new THREE.MeshStandardMaterial({
    color: 0x8e939c,
    roughness: 0.86,
    metalness: 0.05,
  });
  const reflectStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.35,
    metalness: 0.2,
  });

  const dumpsterBodyGeo = new THREE.BoxGeometry(1.75, 1.12, 1.05);
  dumpsterBodyGeo.translate(0, 0.56, 0);
  const dumpsterLidGeo = new THREE.BoxGeometry(1.82, 0.12, 1.12);
  dumpsterLidGeo.translate(0, 1.14, 0);
  const dumpsterRibGeo = new THREE.BoxGeometry(1.79, 0.85, 0.08);
  dumpsterRibGeo.translate(0, 0.52, 0);

  const barrierBaseGeo = new THREE.BoxGeometry(2.1, 0.96, 0.56);
  barrierBaseGeo.translate(0, 0.48, 0);
  const barrierStripeGeo = new THREE.BoxGeometry(1.9, 0.14, 0.58);
  barrierStripeGeo.translate(0, 0.72, 0);

  disposables.push(
    dumpsterBodyMat,
    dumpsterLidMat,
    concreteBarrierMat,
    reflectStripeMat,
    dumpsterBodyGeo,
    dumpsterLidGeo,
    dumpsterRibGeo,
    barrierBaseGeo,
    barrierStripeGeo
  );

  const registerCoverSpotsAroundBox = (
    cx: number,
    cz: number,
    halfW: number,
    halfD: number,
    crouchHeight: number,
    type: CoverType
  ) => {
    const standMargin = 0.72;
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [nx, nz] of dirs) {
      const sx = cx + nx * (halfW + standMargin);
      const sz = cz + nz * (halfD + standMargin);
      // Verify the stand point is not inside a building AABB
      let blocked = false;
      for (let i = 0; i < layout.buildings.length; i++) {
        const b = layout.buildings[i];
        const bhw = b.baseWidth * 0.5 + 0.45;
        const bhd = b.baseDepth * 0.5 + 0.45;
        if (
          sx >= b.x - bhw &&
          sx <= b.x + bhw &&
          sz >= b.z - bhd &&
          sz <= b.z + bhd
        ) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        spots.push({
          id: nextSpotId++,
          x: sx,
          y: collisions.groundHeightAt(sx, sz),
          z: sz,
          objectX: cx,
          objectZ: cz,
          normalX: nx,
          normalZ: nz,
          crouchHeight,
          type,
          occupiedByEnemyId: null,
        });
      }
    }
  };

  // 1. Place Dumpsters & Concrete Barriers around the 6 Gang Hotspots
  interface PropPlacement {
    x: number;
    z: number;
    rotY: number;
    kind: 'dumpster' | 'barrier';
  }

  const propPlacements: PropPlacement[] = [
    // Hotspot 1: Ocean Club Back Alley & Promenade North (near x = -7..4, z = 32..46)
    { x: -3.8, z: 41.5, rotY: 0, kind: 'dumpster' },
    { x: -3.8, z: 33.0, rotY: Math.PI * 0.5, kind: 'barrier' },
    { x: 5.8, z: 35.5, rotY: 0, kind: 'barrier' },

    // Hotspot 2: Marina Boardwalk & Pier (x = 6..10, z = 6..22)
    { x: 7.4, z: 19.5, rotY: Math.PI * 0.5, kind: 'barrier' },
    { x: 7.4, z: 10.5, rotY: 0, kind: 'dumpster' },
    { x: -3.8, z: 15.0, rotY: 0, kind: 'barrier' },

    // Hotspot 3: Midtown Parking Lot & Arcade Alley (x = -29..-22, z = 12..28)
    { x: -24.5, z: 24.0, rotY: 0, kind: 'dumpster' },
    { x: -27.5, z: 16.5, rotY: Math.PI * 0.5, kind: 'barrier' },
    { x: -22.5, z: 13.0, rotY: 0, kind: 'barrier' },

    // Hotspot 4: South Beach Neon Club Courtyard (x = -12..-3, z = -26..-10)
    { x: -3.8, z: -14.0, rotY: 0, kind: 'dumpster' },
    { x: -3.8, z: -23.0, rotY: Math.PI * 0.5, kind: 'barrier' },
    { x: 5.8, z: -18.5, rotY: 0, kind: 'barrier' },

    // Hotspot 5: West Boulevard Warehouse Lot (x = -50..-42, z = -6..12)
    { x: -45.0, z: 8.5, rotY: 0, kind: 'dumpster' },
    { x: -48.0, z: -1.5, rotY: Math.PI * 0.5, kind: 'barrier' },

    // Hotspot 6: Harbor South Alley & Plaza (x = -29..-22, z = -52..-36)
    { x: -24.5, z: -39.0, rotY: 0, kind: 'dumpster' },
    { x: -27.5, z: -47.0, rotY: Math.PI * 0.5, kind: 'barrier' },
  ];

  for (const p of propPlacements) {
    const gy = collisions.groundHeightAt(p.x, p.z);
    const propGroup = new THREE.Group();
    propGroup.position.set(p.x, gy, p.z);
    propGroup.rotation.y = p.rotY;

    const isRotated = Math.abs(Math.sin(p.rotY)) > 0.7;

    if (p.kind === 'dumpster') {
      const bodyM = new THREE.Mesh(dumpsterBodyGeo, dumpsterBodyMat);
      bodyM.castShadow = true;
      bodyM.receiveShadow = true;
      const lidM = new THREE.Mesh(dumpsterLidGeo, dumpsterLidMat);
      lidM.castShadow = true;
      const rib1 = new THREE.Mesh(dumpsterRibGeo, dumpsterLidMat);
      rib1.position.z = -0.3;
      const rib2 = new THREE.Mesh(dumpsterRibGeo, dumpsterLidMat);
      rib2.position.z = 0.3;
      propGroup.add(bodyM, lidM, rib1, rib2);

      const hw = isRotated ? 0.55 : 0.9;
      const hd = isRotated ? 0.9 : 0.55;
      collisions.boxes.push({
        minX: p.x - hw,
        maxX: p.x + hw,
        minZ: p.z - hd,
        maxZ: p.z + hd,
      });
      coverBoxes.push({
        minX: p.x - hw,
        maxX: p.x + hw,
        minY: gy,
        maxY: gy + 1.22,
        minZ: p.z - hd,
        maxZ: p.z + hd,
        surface: 'metal',
      });
      registerCoverSpotsAroundBox(p.x, p.z, hw, hd, 1.15, 'dumpster');
    } else {
      const baseM = new THREE.Mesh(barrierBaseGeo, concreteBarrierMat);
      baseM.castShadow = true;
      baseM.receiveShadow = true;
      const stripeM = new THREE.Mesh(barrierStripeGeo, reflectStripeMat);
      propGroup.add(baseM, stripeM);

      const hw = isRotated ? 0.32 : 1.08;
      const hd = isRotated ? 1.08 : 0.32;
      collisions.boxes.push({
        minX: p.x - hw,
        maxX: p.x + hw,
        minZ: p.z - hd,
        maxZ: p.z + hd,
      });
      coverBoxes.push({
        minX: p.x - hw,
        maxX: p.x + hw,
        minY: gy,
        maxY: gy + 0.98,
        minZ: p.z - hd,
        maxZ: p.z + hd,
        surface: 'concrete',
      });
      registerCoverSpotsAroundBox(p.x, p.z, hw, hd, 0.98, 'barrier');
    }

    group.add(propGroup);
  }

  // 2. Register Building Corner Wall Cover Spots (so enemies can also peek around alley building corners)
  for (let i = 0; i < layout.buildings.length; i += 2) {
    const b = layout.buildings[i];
    const hw = b.baseWidth * 0.5 + 0.85;
    const hd = b.baseDepth * 0.5 + 0.85;
    const corners: Array<[number, number, number, number]> = [
      [b.x + hw, b.z + hd - 1.1, 1, 0],
      [b.x - hw, b.z - hd + 1.1, -1, 0],
    ];
    for (const [cx, cz, nx, nz] of corners) {
      if (
        cx > collisions.bounds.minX + 1 &&
        cx < collisions.bounds.maxX - 1 &&
        cz > collisions.bounds.minZ + 1 &&
        cz < collisions.bounds.maxZ - 1
      ) {
        spots.push({
          id: nextSpotId++,
          x: cx,
          y: collisions.groundHeightAt(cx, cz),
          z: cz,
          objectX: b.x,
          objectZ: b.z,
          normalX: nx,
          normalZ: nz,
          crouchHeight: 1.4,
          type: 'wall',
          occupiedByEnemyId: null,
        });
      }
    }
  }

  // 3. Register Parked Retro Cars as Tactical Cover Spots
  for (let i = 0; i < layout.vehicles.length; i++) {
    const c = layout.vehicles[i];
    registerCoverSpotsAroundBox(c.laneX, c.startZ, 1.15, 1.75, 1.12, 'car');
  }

  scene.add(group);

  const releaseCover = (enemyId: number) => {
    for (let i = 0; i < spots.length; i++) {
      if (spots[i].occupiedByEnemyId === enemyId) {
        spots[i].occupiedByEnemyId = null;
      }
    }
  };

  const resetAllReservations = () => {
    for (let i = 0; i < spots.length; i++) {
      spots[i].occupiedByEnemyId = null;
    }
  };

  /**
   * Finds the nearest tactical cover spot within `maxSearchDist` where the physical cover
   * obstacle sits between the stand position and the threat (`threatX, threatZ`).
   */
  const findNearestAvailableCover = (
    enemyId: number,
    ex: number,
    ez: number,
    threatX: number,
    threatZ: number,
    maxSearchDist = 20
  ): CoverSpot | null => {
    let bestSpot: CoverSpot | null = null;
    let bestScore = Infinity;
    const maxDistSq = maxSearchDist * maxSearchDist;

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (
        s.occupiedByEnemyId !== null &&
        s.occupiedByEnemyId !== enemyId
      ) {
        continue;
      }

      const dxE = s.x - ex;
      const dzE = s.z - ez;
      const distSqToEnemy = dxE * dxE + dzE * dzE;
      if (distSqToEnemy > maxDistSq) continue;

      // Keep a comfortable combat distance from the threat (at least 4.5m away)
      const dxT = s.x - threatX;
      const dzT = s.z - threatZ;
      const distSqToThreat = dxT * dxT + dzT * dzT;
      if (distSqToThreat < 20.25) continue;

      // Vector from threat to cover obstacle center
      const toObjX = s.objectX - threatX;
      const toObjZ = s.objectZ - threatZ;
      const toObjLen = Math.hypot(toObjX, toObjZ);
      if (toObjLen < 0.5) continue;

      // Cover normal points from obstacle to stand point; should align with (obstacle - threat)
      // so the obstacle is directly between the threat and the enemy!
      const alignDot =
        (toObjX / toObjLen) * s.normalX + (toObjZ / toObjLen) * s.normalZ;
      if (alignDot < 0.25) continue;

      const score = Math.sqrt(distSqToEnemy) - alignDot * 3.5;
      if (score < bestScore) {
        bestScore = score;
        bestSpot = s;
      }
    }

    if (bestSpot) {
      releaseCover(enemyId);
      bestSpot.occupiedByEnemyId = enemyId;
    }
    return bestSpot;
  };

  /**
   * Checks 3D line-of-sight between `(ox, oy, oz)` and `(tx, ty, tz)` against
   * all city building AABBs, cover obstacles, and vehicles.
   * Returns `true` if line-of-sight is clear, `false` if blocked by a wall, car, or cover.
   */
  const checkLineOfSight = (
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    vehicles?: Array<{ x: number; y: number; z: number }>,
    ignoreCoverBoxes = false
  ): boolean => {
    const vx = tx - ox;
    const vy = ty - oy;
    const vz = tz - oz;
    const dist = Math.hypot(vx, vy, vz);
    if (dist < 0.25) return true;

    const invDist = 1 / dist;
    const dx = vx * invDist;
    const dy = vy * invDist;
    const dz = vz * invDist;

    // 1. Check against all 72 Buildings
    const buildings = layout.buildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const hw = b.baseWidth * 0.5;
      const hd = b.baseDepth * 0.5;
      if (
        segmentIntersectsAABB(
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
          0.15,
          dist - 0.15
        )
      ) {
        return false;
      }
    }

    // 2. Check against tactical cover boxes (dumpsters, barriers) unless ignored
    if (!ignoreCoverBoxes) {
      for (let i = 0; i < coverBoxes.length; i++) {
        const cb = coverBoxes[i];
        if (
          segmentIntersectsAABB(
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
            dist - 0.35
          )
        ) {
          return false;
        }
      }
    }

    // 3. Check against traffic & drivable cars
    if (vehicles) {
      for (let i = 0; i < vehicles.length; i++) {
        const car = vehicles[i];
        if (
          segmentIntersectsAABB(
            ox,
            oy,
            oz,
            dx,
            dy,
            dz,
            car.x - 1.5,
            car.y,
            car.z - 1.5,
            car.x + 1.5,
            car.y + 1.25,
            car.z + 1.5,
            0.4,
            dist - 0.4
          )
        ) {
          return false;
        }
      }
    }

    return true;
  };

  return {
    group,
    spots,
    coverBoxes,
    findNearestAvailableCover,
    releaseCover,
    resetAllReservations,
    checkLineOfSight,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      if (group.parent) {
        group.parent.remove(group);
      }
    },
  };
}
