/**
 * Pure deterministic vehicle collision detection, bounce/slide impact resolution,
 * and surface elevation lock (`setupVehicleCollisions`) for the Neon Coast driving system.
 * Zero per-frame heap allocations.
 */

import { CityLayoutData } from './cityGenerator';
import { AABB2D, CircleCollider2D, setupCollisions } from './setupCollisions';

export interface VehicleCollisionResult {
  x: number;
  z: number;
  vx: number;
  vz: number;
  hitNormalX: number;
  hitNormalZ: number;
  impactIntensity: number; // 0 = no hit, >0 = impact speed along normal for camera shake
}

export interface VehicleCollisionWorld {
  boxes: AABB2D[];
  circles: CircleCollider2D[];
  bounds: AABB2D;
  carRadius: number;
  groundHeightAt: (x: number, z: number) => number;
  resolveVehicleMovement: (
    oldX: number,
    oldZ: number,
    desiredX: number,
    desiredZ: number,
    vx: number,
    vz: number,
    out: VehicleCollisionResult
  ) => void;
}

/**
 * Builds the 2D collision world for drivable vehicles (`setupVehicleCollisions`).
 * Prevents driving through buildings, palm trunks, lamp posts, or deep ocean water.
 * Computes bounce/slide velocity response and impact intensity for camera shake.
 */
export function setupVehicleCollisions(
  layout: CityLayoutData
): VehicleCollisionWorld {
  const baseWorld = setupCollisions(layout);
  const { boxes, circles, groundHeightAt } = baseWorld;

  // Keep vehicle strictly within city roads, sidewalks, and sandy beach (out of deep ocean)
  const shorelineMaxX = layout.beachCenterX + layout.beachWidth / 2 - 2.2;
  const bounds: AABB2D = {
    minX: layout.cityMinX + 2.5,
    maxX: shorelineMaxX,
    minZ: layout.cityMinZ + 2.5,
    maxZ: layout.cityMaxZ - 2.5,
  };

  // Bounding radius representing the stylized 1980s convertible / coupe chassis
  const carRadius = 1.15;

  const resolveSinglePass = (
    pos: { x: number; z: number },
    oldX: number,
    oldZ: number,
    normalAcc: { nx: number; nz: number; hit: boolean }
  ) => {
    // 1. World & Ocean Shoreline Bounds
    if (pos.x < bounds.minX) {
      pos.x = bounds.minX;
      normalAcc.nx += 1;
      normalAcc.hit = true;
    } else if (pos.x > bounds.maxX) {
      pos.x = bounds.maxX;
      normalAcc.nx -= 1;
      normalAcc.hit = true;
    }
    if (pos.z < bounds.minZ) {
      pos.z = bounds.minZ;
      normalAcc.nz += 1;
      normalAcc.hit = true;
    } else if (pos.z > bounds.maxZ) {
      pos.z = bounds.maxZ;
      normalAcc.nz -= 1;
      normalAcc.hit = true;
    }

    // 2. Building, Lifeguard Tower & Lounger AABBs
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (
        pos.x + carRadius < b.minX ||
        pos.x - carRadius > b.maxX ||
        pos.z + carRadius < b.minZ ||
        pos.z - carRadius > b.maxZ
      ) {
        continue;
      }

      const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < carRadius * carRadius) {
        normalAcc.hit = true;
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = carRadius - dist;
          pos.x += nx * overlap;
          pos.z += nz * overlap;
          normalAcc.nx += nx;
          normalAcc.nz += nz;
        } else {
          // Deep penetration fallback: push back toward entry face
          const cameFromRight = oldX >= b.maxX;
          const cameFromLeft = oldX <= b.minX;
          const cameFromBottom = oldZ >= b.maxZ;
          const cameFromTop = oldZ <= b.minZ;

          if (cameFromRight && !cameFromTop && !cameFromBottom) {
            pos.x = b.maxX + carRadius;
            normalAcc.nx += 1;
          } else if (cameFromLeft && !cameFromTop && !cameFromBottom) {
            pos.x = b.minX - carRadius;
            normalAcc.nx -= 1;
          } else if (cameFromBottom && !cameFromLeft && !cameFromRight) {
            pos.z = b.maxZ + carRadius;
            normalAcc.nz += 1;
          } else if (cameFromTop && !cameFromLeft && !cameFromRight) {
            pos.z = b.minZ - carRadius;
            normalAcc.nz -= 1;
          } else {
            const penLeft = pos.x - b.minX + carRadius;
            const penRight = b.maxX - pos.x + carRadius;
            const penTop = pos.z - b.minZ + carRadius;
            const penBottom = b.maxZ - pos.z + carRadius;
            const minPen = Math.min(penLeft, penRight, penTop, penBottom);
            if (minPen === penRight) {
              pos.x = b.maxX + carRadius;
              normalAcc.nx += 1;
            } else if (minPen === penLeft) {
              pos.x = b.minX - carRadius;
              normalAcc.nx -= 1;
            } else if (minPen === penBottom) {
              pos.z = b.maxZ + carRadius;
              normalAcc.nz += 1;
            } else {
              pos.z = b.minZ - carRadius;
              normalAcc.nz -= 1;
            }
          }
        }
      }
    }

    // 3. Palm Trunks, Street Lamp Posts & Beach Parasols
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      const minDist = carRadius + c.radius;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      if (Math.abs(dx) > minDist || Math.abs(dz) > minDist) continue;

      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        normalAcc.hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          pos.x += nx * overlap;
          pos.z += nz * overlap;
          normalAcc.nx += nx;
          normalAcc.nz += nz;
        } else {
          pos.x += minDist;
          normalAcc.nx += 1;
        }
      }
    }
  };

  const _tempPos = { x: 0, z: 0 };
  const _normalAcc = { nx: 0, nz: 0, hit: false };

  const resolveVehicleMovement = (
    oldX: number,
    oldZ: number,
    desiredX: number,
    desiredZ: number,
    vx: number,
    vz: number,
    out: VehicleCollisionResult
  ) => {
    _tempPos.x = desiredX;
    _tempPos.z = desiredZ;
    _normalAcc.nx = 0;
    _normalAcc.nz = 0;
    _normalAcc.hit = false;

    // Two sub-iterations prevent tunneling or getting wedged in corners at 40 u/s
    resolveSinglePass(_tempPos, oldX, oldZ, _normalAcc);
    resolveSinglePass(_tempPos, _tempPos.x, _tempPos.z, _normalAcc);

    out.x = _tempPos.x;
    out.z = _tempPos.z;
    out.vx = vx;
    out.vz = vz;
    out.hitNormalX = 0;
    out.hitNormalZ = 0;
    out.impactIntensity = 0;

    if (_normalAcc.hit) {
      const nLen = Math.hypot(_normalAcc.nx, _normalAcc.nz);
      if (nLen > 1e-5) {
        const nx = _normalAcc.nx / nLen;
        const nz = _normalAcc.nz / nLen;
        out.hitNormalX = nx;
        out.hitNormalZ = nz;

        // Project velocity onto collision normal
        const vDotN = vx * nx + vz * nz;
        if (vDotN < 0) {
          const impactSpeed = -vDotN;
          out.impactIntensity = impactSpeed;

          // Bounce slightly on hard impact (> 12 u/s), otherwise smooth wall slide
          const restitution = impactSpeed > 12 ? 0.22 : 0.05;
          out.vx = (vx - (1 + restitution) * vDotN * nx) * 0.86;
          out.vz = (vz - (1 + restitution) * vDotN * nz) * 0.86;
        }
      }
    }
  };

  return {
    boxes,
    circles,
    bounds,
    carRadius,
    groundHeightAt,
    resolveVehicleMovement,
  };
}
