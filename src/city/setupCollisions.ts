/**
 * Pure deterministic collision detection, wall-sliding resolution, and ground height
 * calculations (`setupCollisions`) for the Neon Coast player controller.
 * Zero per-frame heap allocations.
 */

import { CityLayoutData, createSeededRandom } from './cityGenerator';

export interface AABB2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CircleCollider2D {
  x: number;
  z: number;
  radius: number;
}

export interface CollisionWorld {
  boxes: AABB2D[];
  circles: CircleCollider2D[];
  bounds: AABB2D;
  sidewalks: AABB2D[];
  coastalRoadX: number;
  roadWidth: number;
  beachCenterX: number;
  beachWidth: number;
  playerRadius: number;
  resolvePosition: (
    oldX: number,
    oldZ: number,
    desiredX: number,
    desiredZ: number,
    outXZ: { x: number; z: number }
  ) => void;
  groundHeightAt: (x: number, z: number) => number;
  clampCameraPullIn: (
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    camX: number,
    camY: number,
    camZ: number,
    outCam: { x: number; y: number; z: number }
  ) => void;
}

/**
 * Builds the 2D collision world (`setupCollisions`) containing:
 * - Building AABBs
 * -Lifeguard tower & beach lounger AABBs
 * - Palm tree trunk & street lamp post circular colliders (including boulevard palms)
 * - World perimeter & shallow-water shoreline boundary (keeps player out of deep ocean)
 */
export function setupCollisions(layout: CityLayoutData): CollisionWorld {
  const boxes: AABB2D[] = [];
  const circles: CircleCollider2D[] = [];
  const sidewalks: AABB2D[] = [];

  // 1. Sidewalk elevation footprints (for groundHeightAt)
  for (const sw of layout.sidewalks) {
    sidewalks.push({
      minX: sw.x - sw.width / 2,
      maxX: sw.x + sw.width / 2,
      minZ: sw.z - sw.depth / 2,
      maxZ: sw.z + sw.depth / 2,
    });
  }

  // 2. Building AABBs (with slight margin for neon fins)
  for (const b of layout.buildings) {
    const hw = b.baseWidth / 2 + 0.12;
    const hd = b.baseDepth / 2 + 0.12;
    boxes.push({
      minX: b.x - hw,
      maxX: b.x + hw,
      minZ: b.z - hd,
      maxZ: b.z + hd,
    });
  }

  // 3. Lifeguard towers on the beach strip (from createOcean)
  const standPositionsZ = [-65, -20, 25, 70];
  const standX = layout.beachCenterX + 1.8;
  for (const sz of standPositionsZ) {
    boxes.push({
      minX: standX - 1.35,
      maxX: standX + 1.35,
      minZ: sz - 1.35,
      maxZ: sz + 1.35,
    });
  }

  // 4. Parked beach umbrellas & loungers (from createOcean)
  const umbrellaCount = 36;
  const minUmbrellaZ = layout.cityMinZ + 12;
  const maxUmbrellaZ = layout.cityMaxZ - 12;
  for (let i = 0; i < umbrellaCount; i++) {
    const t = i / umbrellaCount;
    const z = minUmbrellaZ + t * (maxUmbrellaZ - minUmbrellaZ);
    const x = layout.beachCenterX - 1.5 + Math.sin(i * 2.3) * 3.2;
    circles.push({ x, z, radius: 0.35 });
    boxes.push({
      minX: x + 0.5 - 0.65,
      maxX: x + 0.5 + 0.65,
      minZ: z + 0.9 - 0.45,
      maxZ: z + 0.9 + 0.45,
    });
  }

  // 5. Base city palm trunks & street lamp posts (from generateCityLayout)
  for (const p of layout.palms) {
    circles.push({
      x: p.x,
      z: p.z,
      radius: 0.28 * p.scale,
    });
  }
  for (const l of layout.lamps) {
    circles.push({
      x: l.x,
      z: l.z,
      radius: 0.18,
    });
  }

  // 6. Extra boulevard palm trunks (from createPalmTrees, deterministic seed 1990)
  const rand = createSeededRandom(1990);
  const cellSpan = layout.blockSize + layout.roadWidth;
  const minZ = layout.cityMinZ + 8;
  const maxZ = layout.cityMaxZ - 8;
  for (let z = minZ; z <= maxZ; z += 7.5) {
    const z1 = z + (rand() - 0.5) * 0.8;
    const s1 = 0.95 + rand() * 0.35;
    rand(); // rotY
    circles.push({
      x: layout.coastalRoadX - layout.roadWidth / 2 - 0.85,
      z: z1,
      radius: 0.26 * s1,
    });

    const z2 = z + 3.5 + (rand() - 0.5) * 0.8;
    const s2 = 1.0 + rand() * 0.38;
    rand(); // rotY
    circles.push({
      x: layout.coastalRoadX + layout.roadWidth / 2 + 2.4,
      z: z2,
      radius: 0.26 * s2,
    });

    for (let col = 1; col <= 3; col++) {
      if (rand() > 0.35) {
        const aveX = -10 - col * cellSpan + layout.blockSize / 2 - 0.75;
        const z3 = z + (rand() - 0.5) * 1.2;
        const s3 = 0.85 + rand() * 0.3;
        rand();
        circles.push({
          x: aveX,
          z: z3,
          radius: 0.25 * s3,
        });
      }
    }
  }

  // 7. City bounds & shoreline limit (prevent walking into deep ocean)
  const shorelineMaxX = layout.beachCenterX + layout.beachWidth / 2 - 1.5;
  const bounds: AABB2D = {
    minX: layout.cityMinX + 2,
    maxX: shorelineMaxX,
    minZ: layout.cityMinZ + 2,
    maxZ: layout.cityMaxZ - 2,
  };

  const playerRadius = 0.42;

  /**
   * Resolves 2D circle-vs-AABB and circle-vs-circle collisions with smooth sliding
   * along walls (never sticking).
   */
  const pushOutFromWorld = (
    pos: { x: number; z: number },
    oldX: number,
    oldZ: number
  ) => {
    // Clamp to city & shoreline bounds
    if (pos.x < bounds.minX) pos.x = bounds.minX;
    if (pos.x > bounds.maxX) pos.x = bounds.maxX;
    if (pos.z < bounds.minZ) pos.z = bounds.minZ;
    if (pos.z > bounds.maxZ) pos.z = bounds.maxZ;

    // Resolve against AABB boxes (buildings, lifeguard towers, loungers)
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      // Broadphase check
      if (
        pos.x + playerRadius < b.minX ||
        pos.x - playerRadius > b.maxX ||
        pos.z + playerRadius < b.minZ ||
        pos.z - playerRadius > b.maxZ
      ) {
        continue;
      }

      // Closest point on AABB to player circle center
      const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < playerRadius * playerRadius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const overlap = playerRadius - dist;
          pos.x += (dx / dist) * overlap;
          pos.z += (dz / dist) * overlap;
        } else {
          // Player center is inside the box: prefer pushing back toward the face entered from (oldX, oldZ)
          const cameFromRight = oldX >= b.maxX;
          const cameFromLeft = oldX <= b.minX;
          const cameFromBottom = oldZ >= b.maxZ;
          const cameFromTop = oldZ <= b.minZ;

          if (cameFromRight && !cameFromTop && !cameFromBottom) {
            pos.x = b.maxX + playerRadius;
          } else if (cameFromLeft && !cameFromTop && !cameFromBottom) {
            pos.x = b.minX - playerRadius;
          } else if (cameFromBottom && !cameFromLeft && !cameFromRight) {
            pos.z = b.maxZ + playerRadius;
          } else if (cameFromTop && !cameFromLeft && !cameFromRight) {
            pos.z = b.minZ - playerRadius;
          } else {
            const penLeft = pos.x - b.minX + playerRadius;
            const penRight = b.maxX - pos.x + playerRadius;
            const penTop = pos.z - b.minZ + playerRadius;
            const penBottom = b.maxZ - pos.z + playerRadius;
            const minPen = Math.min(penLeft, penRight, penTop, penBottom);
            if (minPen === penRight) pos.x = b.maxX + playerRadius;
            else if (minPen === penLeft) pos.x = b.minX - playerRadius;
            else if (minPen === penBottom) pos.z = b.maxZ + playerRadius;
            else pos.z = b.minZ - playerRadius;
          }
        }
      }
    }

    // Resolve against circular colliders (palm trunks, lamp posts, parasols)
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      const minDist = playerRadius + c.radius;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      if (Math.abs(dx) > minDist || Math.abs(dz) > minDist) continue;

      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          const overlap = minDist - dist;
          pos.x += (dx / dist) * overlap;
          pos.z += (dz / dist) * overlap;
        } else {
          pos.x += minDist;
        }
      }
    }

    // Re-clamp to world bounds
    if (pos.x < bounds.minX) pos.x = bounds.minX;
    if (pos.x > bounds.maxX) pos.x = bounds.maxX;
    if (pos.z < bounds.minZ) pos.z = bounds.minZ;
    if (pos.z > bounds.maxZ) pos.z = bounds.maxZ;
  };

  const resolvePosition = (
    oldX: number,
    oldZ: number,
    desiredX: number,
    desiredZ: number,
    outXZ: { x: number; z: number }
  ) => {
    outXZ.x = desiredX;
    outXZ.z = desiredZ;
    // Two iterations ensure clean corner sliding when wedged between two colliders
    pushOutFromWorld(outXZ, oldX, oldZ);
    pushOutFromWorld(outXZ, outXZ.x, outXZ.z);
  };

  /**
   * Computes exact ground elevation Y at world `(x, z)` across sidewalks, roads,
   * the coastal promenade seawall, and the gently sloping sandy beach strip.
   */
  const groundHeightAt = (x: number, z: number): number => {
    // 1. Check raised terrazzo sidewalk blocks (top at Y = 0.35)
    for (let i = 0; i < sidewalks.length; i++) {
      const sw = sidewalks[i];
      if (x >= sw.minX && x <= sw.maxX && z >= sw.minZ && z <= sw.maxZ) {
        return 0.35;
      }
    }

    // 2. Check coastal promenade seawall walk (X in [7.0 .. 10.2], top at Y = 0.35)
    const seawallMinX = layout.coastalRoadX + layout.roadWidth / 2;
    const seawallMaxX = seawallMinX + 3.2;
    if (x >= seawallMinX && x <= seawallMaxX) {
      return 0.35;
    }

    // 3. Check sloping sandy beach strip (X > seawallMaxX)
    if (x > seawallMaxX) {
      const beachSpan = layout.beachWidth + 2;
      const beachStart = layout.beachCenterX + 1.0 - beachSpan / 2;
      const normalizedX = Math.max(
        0,
        Math.min(1, (x - beachStart) / beachSpan)
      );
      const duneWave = Math.sin(z * 0.07) * 0.06 * (1 - normalizedX);
      return 0.145 - normalizedX * 0.34 + duneWave;
    }

    // 4. Check Ocean Drive coastal road surface (Y = 0.025)
    if (
      x >= layout.coastalRoadX - layout.roadWidth / 2 - 0.75 &&
      x <= seawallMinX
    ) {
      return 0.025;
    }

    // 5. Default inland road surface (Y = 0.0)
    return 0.0;
  };

  /**
   * Pulls the 3rd-person follow camera forward if the line of sight from the player
   * anchor to the desired camera position clips inside any building AABB.
   */
  const clampCameraPullIn = (
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    camX: number,
    camY: number,
    camZ: number,
    outCam: { x: number; y: number; z: number }
  ) => {
    let minT = 1.0;
    const dx = camX - anchorX;
    const dz = camZ - anchorZ;

    // Sample 12 steps along the camera ray against expanded building AABBs
    const camMargin = 0.45;
    for (let s = 1; s <= 12; s++) {
      const t = s / 12;
      const sx = anchorX + dx * t;
      const sz = anchorZ + dz * t;

      let hit = false;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (
          sx >= b.minX - camMargin &&
          sx <= b.maxX + camMargin &&
          sz >= b.minZ - camMargin &&
          sz <= b.maxZ + camMargin
        ) {
          hit = true;
          break;
        }
      }
      if (hit) {
        minT = Math.max(0.18, (s - 1) / 12);
        break;
      }
    }

    outCam.x = anchorX + dx * minT;
    outCam.y = Math.max(groundHeightAt(outCam.x, anchorZ + dz * minT) + 0.5, anchorY + (camY - anchorY) * minT);
    outCam.z = anchorZ + dz * minT;
  };

  return {
    boxes,
    circles,
    bounds,
    sidewalks,
    coastalRoadX: layout.coastalRoadX,
    roadWidth: layout.roadWidth,
    beachCenterX: layout.beachCenterX,
    beachWidth: layout.beachWidth,
    playerRadius,
    resolvePosition,
    groundHeightAt,
    clampCameraPullIn,
  };
}
