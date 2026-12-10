/**
 * Pure deterministic procedural planning & zoning logic for Neon Coast.
 * Generates the 1980s Tropical-Noir Miami coastal city layout, building tiers,
 * pastel art-deco colors, palm tree positions, and retro cruising vehicles.
 */

export type ZoneTier = 'beachfront' | 'midrise' | 'tower';

export interface BuildingInstance {
  id: number;
  blockCol: number;
  blockRow: number;
  tier: ZoneTier;
  x: number;
  z: number;
  baseWidth: number;
  baseDepth: number;
  baseHeight: number;
  stepWidth: number;
  stepDepth: number;
  stepHeight: number;
  crownWidth: number;
  crownDepth: number;
  crownHeight: number;
  spireHeight: number;
  totalHeight: number;
  pastelHex: string;
  trimHex: string;
  neonHex: string;
  rotationY: number;
}

export interface SidewalkBlock {
  col: number;
  row: number;
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface PalmInstance {
  x: number;
  z: number;
  scale: number;
  rotationY: number;
  leanAngle: number;
}

export interface StreetLampInstance {
  x: number;
  z: number;
  rotationY: number;
  neonHex: string;
}

export interface VehicleInstance {
  id: number;
  laneX: number;
  startZ: number;
  speed: number;
  direction: 1 | -1;
  bodyHex: string;
  neonAccentHex: string;
}

export interface CityLayoutData {
  gridCols: number;
  gridRows: number;
  blockSize: number;
  roadWidth: number;
  coastalRoadX: number;
  beachCenterX: number;
  beachWidth: number;
  oceanCenterX: number;
  oceanWidth: number;
  cityMinX: number;
  cityMaxX: number;
  cityMinZ: number;
  cityMaxZ: number;
  sidewalks: SidewalkBlock[];
  buildings: BuildingInstance[];
  palms: PalmInstance[];
  lamps: StreetLampInstance[];
  vehicles: VehicleInstance[];
}

// 1980s Miami Art Deco Pastel Palette (No default gray look!)
export const PASTEL_PALETTE = [
  '#FF9AA2', // Flamingo Coral Pink
  '#FFB7B2', // Sunset Peach
  '#FFDAC1', // Tropical Apricot Cream
  '#A0E7E5', // South Beach Turquoise
  '#B4F8C8', // Seafoam Mint
  '#E0BBE4', // Art Deco Lavender
  '#FBE7C6', // Sunlit Sand Vanilla
  '#95E1D3', // Biscayne Aqua
  '#F38181', // Hibiscus Rose
  '#C7CEEA', // Twilight Periwinkle
];

export const TRIM_PALETTE = [
  '#FFFDF9', // Warm Art Deco Cream White
  '#FFE6EB', // Soft Rose Trim
  '#E6FFF9', // Mint White Trim
  '#FFF5D6', // Champagne Trim
];

export const NEON_PALETTE = [
  '#FF2A85', // Electric Hot Magenta
  '#00F0FF', // Neon Cyan
  '#FF8A00', // Sunset Tangerine Neon
  '#B942FF', // Tropical Violet Neon
];

/**
 * Deterministic pseudo-random generator (Mulberry32) so tests and scene renders
 * are 100% reproducible.
 */
export function createSeededRandom(seed: number): () => number {
  let a = seed;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Classifies a city block column into an architectural height tier.
 * Col 0 is closest to the ocean/beachfront; higher columns go inland toward downtown.
 */
export function getZoneTierForColumn(col: number, randVal: number): ZoneTier {
  if (col <= 1) {
    return 'beachfront';
  }
  if (col >= 4 && randVal > 0.42) {
    return 'tower';
  }
  return 'midrise';
}

/**
 * Generates the complete procedural city grid, buildings, palms, lamps, and coastal layout.
 */
export function generateCityLayout(seed = 1986): CityLayoutData {
  const rand = createSeededRandom(seed);

  const gridCols = 6; // X direction (Col 0 = Ocean Drive beachfront -> Col 5 = Downtown)
  const gridRows = 10; // Z direction (Along the coastline)
  const blockSize = 18;
  const roadWidth = 6;
  const cellSpan = blockSize + roadWidth;

  // Center Z around 0
  const totalZSpan = gridRows * cellSpan;
  const startZ = -totalZSpan / 2 + cellSpan / 2;

  // X coordinates:
  // City blocks run from X = -12 (Col 0) back to X = -12 - 5 * 24 = -132
  // Coastal road ("Ocean Drive") runs at X = +4
  // Beach strip runs from X = +9 to X = +33 (center +21, width 24)
  // Ocean extends from X = +33 out to X = +293 (center +163, width 260)
  const firstBlockX = -10;
  const coastalRoadX = 4;
  const beachWidth = 24;
  const beachCenterX = coastalRoadX + roadWidth / 2 + beachWidth / 2 + 1;
  const oceanWidth = 280;
  const oceanCenterX = beachCenterX + beachWidth / 2 + oceanWidth / 2 - 2;

  const sidewalks: SidewalkBlock[] = [];
  const buildings: BuildingInstance[] = [];
  const palms: PalmInstance[] = [];
  const lamps: StreetLampInstance[] = [];
  const vehicles: VehicleInstance[] = [];

  let buildingId = 1;

  for (let col = 0; col < gridCols; col++) {
    const blockX = firstBlockX - col * cellSpan;

    for (let row = 0; row < gridRows; row++) {
      const blockZ = startZ + row * cellSpan;

      sidewalks.push({
        col,
        row,
        x: blockX,
        z: blockZ,
        width: blockSize,
        depth: blockSize,
      });

      // Subdivide each city block into 2 or 4 building lots
      const isLandmarkBlock = col >= 4 && (row === 3 || row === 5 || row === 6) && rand() > 0.25;
      const lotsPerAxis = isLandmarkBlock ? 1 : 2;
      const lotSpan = (blockSize - 2.4) / lotsPerAxis;

      for (let lx = 0; lx < lotsPerAxis; lx++) {
        for (let lz = 0; lz < lotsPerAxis; lz++) {
          const offsetX =
            lotsPerAxis === 1 ? 0 : (lx - 0.5) * lotSpan;
          const offsetZ =
            lotsPerAxis === 1 ? 0 : (lz - 0.5) * lotSpan;

          const bx = blockX + offsetX;
          const bz = blockZ + offsetZ;

          const tierRoll = rand();
          const tier: ZoneTier = isLandmarkBlock
            ? 'tower'
            : getZoneTierForColumn(col, tierRoll);

          let baseWidth = lotSpan * (0.76 + rand() * 0.16);
          let baseDepth = lotSpan * (0.76 + rand() * 0.16);
          let baseHeight = 5;
          let stepHeight = 2;
          let crownHeight = 1.5;
          let spireHeight = 0;

          if (tier === 'beachfront') {
            // Low-rise Art Deco boutique hotels along Ocean Drive (4.5 to 11 units)
            baseHeight = 3.8 + rand() * 4.5;
            stepHeight = 1.4 + rand() * 1.8;
            crownHeight = 0.8 + rand() * 1.2;
            spireHeight = rand() > 0.35 ? 1.8 + rand() * 2.2 : 0;
          } else if (tier === 'midrise') {
            // Mid-rise downtown buildings (13 to 26 units)
            baseHeight = 10 + rand() * 9;
            stepHeight = 3.2 + rand() * 3.5;
            crownHeight = 1.6 + rand() * 2.0;
            spireHeight = rand() > 0.4 ? 2.5 + rand() * 3.5 : 0;
          } else {
            // Tall skyline towers (32 to 56 units)
            baseWidth = Math.max(baseWidth, 7.2);
            baseDepth = Math.max(baseDepth, 7.2);
            baseHeight = 25 + rand() * 18;
            stepHeight = 5.5 + rand() * 5.0;
            crownHeight = 2.8 + rand() * 3.0;
            spireHeight = 5.0 + rand() * 5.5;
          }

          const stepWidth = baseWidth * 0.76;
          const stepDepth = baseDepth * 0.76;
          const crownWidth = stepWidth * 0.65;
          const crownDepth = stepDepth * 0.65;
          const totalHeight = baseHeight + stepHeight + crownHeight + spireHeight;

          const pastelHex =
            PASTEL_PALETTE[Math.floor(rand() * PASTEL_PALETTE.length)];
          const trimHex =
            TRIM_PALETTE[Math.floor(rand() * TRIM_PALETTE.length)];
          const neonHex =
            NEON_PALETTE[Math.floor(rand() * NEON_PALETTE.length)];

          buildings.push({
            id: buildingId++,
            blockCol: col,
            blockRow: row,
            tier,
            x: bx,
            z: bz,
            baseWidth,
            baseDepth,
            baseHeight,
            stepWidth,
            stepDepth,
            stepHeight,
            crownWidth,
            crownDepth,
            crownHeight,
            spireHeight,
            totalHeight,
            pastelHex,
            trimHex,
            neonHex,
            rotationY: (Math.floor(rand() * 4) * Math.PI) / 2,
          });
        }
      }

      // Add corner palm trees & neon street lamps around the block perimeter
      const cornerOffset = blockSize / 2 - 0.7;
      const corners = [
        [blockX + cornerOffset, blockZ + cornerOffset],
        [blockX - cornerOffset, blockZ - cornerOffset],
      ];
      for (const [cx, cz] of corners) {
        if (rand() > 0.25) {
          palms.push({
            x: cx,
            z: cz,
            scale: 0.85 + rand() * 0.35,
            rotationY: rand() * Math.PI * 2,
            leanAngle: 0.08 + rand() * 0.12,
          });
        }
        lamps.push({
          x: cx,
          z: cz + (rand() > 0.5 ? 1.2 : -1.2),
          rotationY: col === 0 ? 0 : Math.PI / 2,
          neonHex: NEON_PALETTE[(col + row) % NEON_PALETTE.length],
        });
      }
    }
  }

  // Add lush beachfront palm promenade along Ocean Drive and the sandy beach strip
  const promenadeMinZ = startZ - cellSpan * 0.5;
  const promenadeMaxZ = startZ + (gridRows - 0.5) * cellSpan;
  for (let z = promenadeMinZ; z <= promenadeMaxZ; z += 5.5) {
    // Promenade palms between coastal road and beach
    palms.push({
      x: coastalRoadX + roadWidth / 2 + 1.6 + (rand() - 0.5) * 0.8,
      z: z + (rand() - 0.5) * 1.2,
      scale: 0.95 + rand() * 0.4,
      rotationY: rand() * Math.PI * 2,
      leanAngle: 0.12 + rand() * 0.14,
    });

    // Second row of palms casually clustered on the upper sandy beach
    if (rand() > 0.28) {
      palms.push({
        x: beachCenterX - beachWidth * 0.22 + (rand() - 0.5) * 3.5,
        z: z + 2.2 + (rand() - 0.5) * 1.8,
        scale: 0.85 + rand() * 0.45,
        rotationY: rand() * Math.PI * 2,
        leanAngle: 0.15 + rand() * 0.15,
      });
    }

    // Coastal boulevard neon lamps
    lamps.push({
      x: coastalRoadX + roadWidth / 2 + 0.6,
      z,
      rotationY: Math.PI,
      neonHex: NEON_PALETTE[Math.abs(Math.round(z)) % NEON_PALETTE.length],
    });
  }

  // Add retro 1980s cruising cars along Ocean Drive and the avenues
  const carColors = ['#FFF8F0', '#FF4D8D', '#00E5FF', '#FFB84D', '#D9B3FF'];
  const avenuesX = [
    coastalRoadX,
    firstBlockX - cellSpan * 0.5,
    firstBlockX - cellSpan * 1.5,
    firstBlockX - cellSpan * 2.5,
  ];
  let vehicleId = 1;
  for (const ax of avenuesX) {
    for (let i = 0; i < 6; i++) {
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = dir === 1 ? 1.4 : -1.4;
      vehicles.push({
        id: vehicleId++,
        laneX: ax + laneOffset,
        startZ: promenadeMinZ + (i / 6) * (promenadeMaxZ - promenadeMinZ),
        speed: 11 + rand() * 8,
        direction: dir,
        bodyHex: carColors[Math.floor(rand() * carColors.length)],
        neonAccentHex: NEON_PALETTE[i % NEON_PALETTE.length],
      });
    }
  }

  const cityMinX = firstBlockX - (gridCols - 1) * cellSpan - blockSize / 2 - roadWidth;
  const cityMaxX = coastalRoadX + roadWidth / 2;
  const cityMinZ = startZ - blockSize / 2 - roadWidth;
  const cityMaxZ = startZ + (gridRows - 1) * cellSpan + blockSize / 2 + roadWidth;

  return {
    gridCols,
    gridRows,
    blockSize,
    roadWidth,
    coastalRoadX,
    beachCenterX,
    beachWidth,
    oceanCenterX,
    oceanWidth,
    cityMinX,
    cityMaxX,
    cityMinZ,
    cityMaxZ,
    sidewalks,
    buildings,
    palms,
    lamps,
    vehicles,
  };
}
