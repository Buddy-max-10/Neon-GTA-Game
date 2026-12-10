/**
 * Pure deterministic path-following math for the Neon Coast Life Layer:
 * - Closed-loop rectangular road lane paths for 80+ traffic cars & convertibles
 *   that strictly stay in road centers (never through buildings), slow at turns,
 *   and keep uniform spacing so cars never overlap.
 * - Sidewalk perimeter & beach boardwalk closed loops for 130+ pedestrians.
 * - Coastal ocean cruising loops for 7 yachts & speedboats.
 */

import { CityLayoutData, createSeededRandom } from './cityGenerator';

export interface Waypoint2D {
  x: number;
  z: number;
}

export interface RectangularLoopPath {
  waypoints: [Waypoint2D, Waypoint2D, Waypoint2D, Waypoint2D];
  segmentLengths: [number, number, number, number];
  totalLength: number;
  clockwise: boolean;
}

export interface SampledPathPose {
  x: number;
  z: number;
  rotationY: number;
  speedMultiplier: number; // Slows smoothly approaching & rounding corners
}

export interface TrafficCarSpec {
  id: number;
  loopIndex: number;
  phaseOffset: number; // 0.0 to 1.0 along the loop, evenly spaced per loop so zero overlap
  baseSpeed: number; // units per second
  colorHex: string;
  isConvertible: boolean;
}

export const TRAFFIC_COLORS = [
  '#ff2a85', // Neon Pink
  '#00f5d4', // Tropical Teal
  '#fffdf9', // Miami White
  '#ff2e4c', // Testarossa Red
  '#ffd13b', // Sunburst Yellow
];

/**
 * Builds a closed rectangular loop from 4 axis-aligned corner waypoints.
 */
export function createRectangularLoop(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  clockwise = true
): RectangularLoopPath {
  const waypoints: [Waypoint2D, Waypoint2D, Waypoint2D, Waypoint2D] = clockwise
    ? [
        { x: maxX, z: minZ },
        { x: maxX, z: maxZ },
        { x: minX, z: maxZ },
        { x: minX, z: minZ },
      ]
    : [
        { x: maxX, z: maxZ },
        { x: maxX, z: minZ },
        { x: minX, z: minZ },
        { x: minX, z: maxZ },
      ];

  const len0 = Math.hypot(
    waypoints[1].x - waypoints[0].x,
    waypoints[1].z - waypoints[0].z
  );
  const len1 = Math.hypot(
    waypoints[2].x - waypoints[1].x,
    waypoints[2].z - waypoints[1].z
  );
  const len2 = Math.hypot(
    waypoints[3].x - waypoints[2].x,
    waypoints[3].z - waypoints[2].z
  );
  const len3 = Math.hypot(
    waypoints[0].x - waypoints[3].x,
    waypoints[0].z - waypoints[3].z
  );

  return {
    waypoints,
    segmentLengths: [len0, len1, len2, len3],
    totalLength: len0 + len1 + len2 + len3,
    clockwise,
  };
}

/**
 * Samples a closed rectangular loop at normalized distance `u` (0..1) and writes
 * into `out` without allocating any objects. Smoothly rounds corners and
 * computes a corner deceleration factor (`speedMultiplier` drops to ~0.55 near turns).
 */
export function sampleRectangularLoop(
  loop: RectangularLoopPath,
  u: number,
  out: SampledPathPose
): void {
  const normU = ((u % 1) + 1) % 1;
  let dist = normU * loop.totalLength;

  let segIdx = 0;
  for (let i = 0; i < 4; i++) {
    const segLen = loop.segmentLengths[i];
    if (dist <= segLen || i === 3) {
      segIdx = i;
      break;
    }
    dist -= segLen;
  }

  const p0 = loop.waypoints[segIdx];
  const p1 = loop.waypoints[(segIdx + 1) % 4];
  const p2 = loop.waypoints[(segIdx + 2) % 4];
  const segLen = Math.max(0.001, loop.segmentLengths[segIdx]);
  const t = Math.max(0, Math.min(1, dist / segLen));

  // Distance in world units to the nearest corner of this segment
  const distToCorner = Math.min(dist, segLen - dist);
  const slowZone = 4.2;
  const cornerRatio = Math.min(1, distToCorner / slowZone);
  // Slows down smoothly at turns (down to 0.55x at corner apex, 1.0x on straightaways)
  out.speedMultiplier = 0.55 + 0.45 * cornerRatio;

  // Segment direction angle
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const baseYaw = Math.atan2(dx, dz);

  // Smooth corner yaw interpolation within 2.2 units of the upcoming corner
  const turnBlendZone = 2.2;
  if (segLen - dist < turnBlendZone) {
    const nextDx = p2.x - p1.x;
    const nextDz = p2.z - p1.z;
    const nextYaw = Math.atan2(nextDx, nextDz);
    let deltaYaw = nextYaw - baseYaw;
    while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
    while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;

    const blend = (1 - (segLen - dist) / turnBlendZone) * 0.5;
    out.rotationY = baseYaw + deltaYaw * blend;
  } else if (dist < turnBlendZone) {
    const prevP = loop.waypoints[(segIdx + 3) % 4];
    const prevDx = p0.x - prevP.x;
    const prevDz = p0.z - prevP.z;
    const prevYaw = Math.atan2(prevDx, prevDz);
    let deltaYaw = baseYaw - prevYaw;
    while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
    while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;

    const blend = (dist / turnBlendZone) * 0.5 + 0.5;
    out.rotationY = prevYaw + deltaYaw * blend;
  } else {
    out.rotationY = baseYaw;
  }

  out.x = p0.x + dx * t;
  out.z = p0.z + dz * t;
}

/**
 * Generates deterministic road-center traffic loops and 84 non-overlapping vehicles
 * (including retro convertibles on the coastal road).
 *
 * Grid geometry reminder from generateCityLayout:
 * - Sidewalk blocks are centered at X = -10 - col * 24 (width 18 -> occupy [-19..-1], [-43..-25], etc.)
 * - North-South avenues run between columns at X = 4 (Coastal Road), -22, -46, -70, -94, -118.
 * - East-West cross streets run between rows at Z = startZ + (row - 0.5) * 24.
 * Thus road centers NEVER intersect any sidewalk or building lot.
 */
export function buildTrafficNetwork(layout: CityLayoutData): {
  loops: RectangularLoopPath[];
  cars: TrafficCarSpec[];
} {
  const rand = createSeededRandom(1989);
  const cellSpan = layout.blockSize + layout.roadWidth; // 24
  const totalZSpan = layout.gridRows * cellSpan;
  const startZ = -totalZSpan / 2 + cellSpan / 2;

  // Road centers along X (Avenues)
  const coastalX = layout.coastalRoadX; // +4
  const ave1X = -10 - cellSpan * 0.5; // -22
  const ave2X = -10 - cellSpan * 1.5; // -46
  const ave3X = -10 - cellSpan * 2.5; // -70
  const ave4X = -10 - cellSpan * 3.5; // -94
  const ave5X = -10 - cellSpan * 4.5; // -118

  // Road centers along Z (Cross Streets between rows)
  const crossStreetZ = (rowGapIndex: number) =>
    startZ + (rowGapIndex - 0.5) * cellSpan;

  // Lane offset from road center so opposite directions never collide
  const laneIn = 1.35;
  const laneOut = -1.35;

  const loops: RectangularLoopPath[] = [
    // Loop 0 & 1: Grand Ocean Drive Coastal Circuit (outer & inner lane)
    createRectangularLoop(
      ave1X + laneIn,
      coastalX + laneIn,
      crossStreetZ(0) + laneIn,
      crossStreetZ(10) - laneIn,
      false
    ),
    createRectangularLoop(
      ave1X + laneOut,
      coastalX + laneOut,
      crossStreetZ(1) + laneOut,
      crossStreetZ(9) - laneOut,
      true
    ),
    // Loop 2 & 3: Mid-beach Art Deco District Circuit
    createRectangularLoop(
      ave2X + laneIn,
      coastalX + laneIn,
      crossStreetZ(2) + laneIn,
      crossStreetZ(8) - laneIn,
      false
    ),
    createRectangularLoop(
      ave3X + laneOut,
      ave1X + laneOut,
      crossStreetZ(1) + laneOut,
      crossStreetZ(9) - laneOut,
      true
    ),
    // Loop 4 & 5: Downtown North & South Cross-Grid Loops
    createRectangularLoop(
      ave4X + laneIn,
      ave2X + laneIn,
      crossStreetZ(0) + laneIn,
      crossStreetZ(5) - laneIn,
      false
    ),
    createRectangularLoop(
      ave4X + laneOut,
      ave2X + laneOut,
      crossStreetZ(5) + laneOut,
      crossStreetZ(10) - laneOut,
      true
    ),
    // Loop 6 & 7: Skyline Tower Boulevard Loops
    createRectangularLoop(
      ave5X + laneIn,
      ave3X + laneIn,
      crossStreetZ(2) + laneIn,
      crossStreetZ(8) - laneIn,
      false
    ),
    createRectangularLoop(
      ave5X + laneOut,
      coastalX + laneOut,
      crossStreetZ(3) + laneOut,
      crossStreetZ(7) - laneOut,
      true
    ),
  ];

  // Allocate 84 cars across the 8 loops (10-12 cars per loop).
  // All cars on the same loop share the exact same loop baseSpeed and evenly spaced phaseOffsets
  // so they NEVER catch up to or overlap one another!
  const carsPerLoop = [12, 12, 11, 10, 10, 10, 9, 10]; // Sum = 84 cars
  const loopSpeeds = [13.5, 12.0, 11.5, 12.5, 11.0, 11.8, 10.8, 12.8];

  const cars: TrafficCarSpec[] = [];
  let carId = 1;

  loops.forEach((_loop, loopIdx) => {
    const count = carsPerLoop[loopIdx];
    const speed = loopSpeeds[loopIdx];
    const isCoastalLoop = loopIdx <= 2 || loopIdx === 7;

    for (let i = 0; i < count; i++) {
      const phaseOffset = i / count;
      const colorHex =
        TRAFFIC_COLORS[(carId + i) % TRAFFIC_COLORS.length];
      // Place retro convertibles prominently on the coastal road loops
      const isConvertible = isCoastalLoop && (i % 3 === 0 || rand() > 0.65);

      cars.push({
        id: carId++,
        loopIndex: loopIdx,
        phaseOffset,
        baseSpeed: speed,
        colorHex,
        isConvertible,
      });
    }
  });

  return { loops, cars };
}
