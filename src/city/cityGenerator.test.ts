import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateCityLayout,
  getZoneTierForColumn,
  PASTEL_PALETTE,
  NEON_PALETTE,
} from './cityGenerator';
import {
  computeTimeOfDayState,
  DEFAULT_MOOD_SETTINGS,
} from './moodConfig';
import {
  buildTrafficNetwork,
  sampleRectangularLoop,
  SampledPathPose,
  TRAFFIC_COLORS,
} from './lifePaths';
import { setupCollisions } from './setupCollisions';
import {
  setupVehicleCollisions,
  VehicleCollisionResult,
} from './setupVehicleCollisions';
import * as THREE from 'three';
import {
  CinematicPresetId,
  createCameraPaths,
  easeInOutCubic,
} from './createCameraPaths';

test('getZoneTierForColumn assigns low-rise beachfront near coast and towers inland', () => {
  assert.equal(getZoneTierForColumn(0, 0.9), 'beachfront');
  assert.equal(getZoneTierForColumn(1, 0.1), 'beachfront');
  assert.equal(getZoneTierForColumn(2, 0.8), 'midrise');
  assert.equal(getZoneTierForColumn(4, 0.8), 'tower');
  assert.equal(getZoneTierForColumn(5, 0.2), 'midrise');
});

test('generateCityLayout is deterministic and populates all required spatial zones', () => {
  const layoutA = generateCityLayout(1986);
  const layoutB = generateCityLayout(1986);

  assert.equal(layoutA.buildings.length, layoutB.buildings.length);
  assert.ok(layoutA.buildings.length >= 120, 'Should generate a dense procedural city grid');
  assert.equal(layoutA.sidewalks.length, layoutA.gridCols * layoutA.gridRows);
  assert.ok(layoutA.palms.length >= 80, 'Should generate tropical palm trees');
  assert.ok(layoutA.vehicles.length >= 16, 'Should generate coastal cruising vehicles');

  // Verify coastal ordering: City Blocks < Coastal Road < Beach Strip < Ocean
  assert.ok(
    layoutA.cityMaxX <= layoutA.beachCenterX - layoutA.beachWidth / 2 + 2,
    'Coastal road should border the beach strip'
  );
  assert.ok(
    layoutA.coastalRoadX < layoutA.beachCenterX,
    'Coastal road must sit between the city blocks and the beach'
  );
  assert.ok(
    layoutA.beachCenterX < layoutA.oceanCenterX,
    'Beach strip must sit between the coastal road and the ocean'
  );
});

test('generateCityLayout includes all three height tiers and strictly uses pastel art-deco colors', () => {
  const layout = generateCityLayout(1986);

  const beachfront = layout.buildings.filter((b) => b.tier === 'beachfront');
  const midrise = layout.buildings.filter((b) => b.tier === 'midrise');
  const towers = layout.buildings.filter((b) => b.tier === 'tower');

  assert.ok(beachfront.length > 0, 'Must include low-rise beachfront buildings');
  assert.ok(midrise.length > 0, 'Must include mid-rise downtown buildings');
  assert.ok(towers.length >= 4, 'Must include tall skyline towers');

  const avgBeachHeight =
    beachfront.reduce((acc, b) => acc + b.totalHeight, 0) / beachfront.length;
  const avgMidHeight =
    midrise.reduce((acc, b) => acc + b.totalHeight, 0) / midrise.length;
  const avgTowerHeight =
    towers.reduce((acc, b) => acc + b.totalHeight, 0) / towers.length;

  assert.ok(
    avgBeachHeight < avgMidHeight && avgMidHeight < avgTowerHeight,
    `Tier heights should progress cleanly: beach(${avgBeachHeight}) < mid(${avgMidHeight}) < tower(${avgTowerHeight})`
  );

  for (const b of layout.buildings) {
    assert.ok(
      PASTEL_PALETTE.includes(b.pastelHex),
      `Building color ${b.pastelHex} must be from the pastel art-deco palette`
    );
    assert.ok(
      NEON_PALETTE.includes(b.neonHex),
      `Neon trim color ${b.neonHex} must be from the 1980s neon palette`
    );
  }
});

test('computeTimeOfDayState shifts sky, light color, and neon brightness together from sunset to night', () => {
  const sunset = computeTimeOfDayState(0.0, DEFAULT_MOOD_SETTINGS.neonIntensity);
  const night = computeTimeOfDayState(1.0, DEFAULT_MOOD_SETTINGS.neonIntensity);

  assert.ok(
    night.sunIntensity < sunset.sunIntensity,
    'Sun directional light should dim from sunset to night'
  );
  assert.ok(
    night.effectiveNeonBrightness > sunset.effectiveNeonBrightness,
    'Neon brightness should increase automatically as time shifts toward night'
  );
  assert.ok(
    night.skyHorizon.r < sunset.skyHorizon.r,
    'Sky horizon color should darken from warm orange at sunset to deep violet-pink at night'
  );
  assert.ok(
    night.sunElevationOffset < sunset.sunElevationOffset,
    'Low horizon sun should sink lower as time shifts toward night'
  );
});

test('buildTrafficNetwork generates 60-100 non-overlapping cars that stay on roads and slow at turns', () => {
  const layout = generateCityLayout(1986);
  const { loops, cars } = buildTrafficNetwork(layout);

  assert.ok(
    cars.length >= 60 && cars.length <= 100,
    `Expected 60-100 cars, got ${cars.length}`
  );

  const convertibles = cars.filter((c) => c.isConvertible);
  assert.ok(convertibles.length >= 6, 'Should include retro convertibles on coastal road');
  for (const c of cars) {
    assert.ok(TRAFFIC_COLORS.includes(c.colorHex));
  }

  const pose: SampledPathPose = { x: 0, z: 0, rotationY: 0, speedMultiplier: 1 };

  sampleRectangularLoop(loops[0], 0.0, pose);
  const cornerSpeed = pose.speedMultiplier;
  sampleRectangularLoop(loops[0], 0.15, pose);
  const straightSpeed = pose.speedMultiplier;
  assert.ok(
    cornerSpeed < straightSpeed,
    `Cars must slow down at turns (${cornerSpeed} < ${straightSpeed})`
  );

  for (const loop of loops) {
    for (let s = 0; s < 100; s++) {
      sampleRectangularLoop(loop, s / 100, pose);
      for (const sw of layout.sidewalks) {
        const insideX = Math.abs(pose.x - sw.x) < sw.width / 2 - 0.1;
        const insideZ = Math.abs(pose.z - sw.z) < sw.depth / 2 - 0.1;
        assert.equal(
          insideX && insideZ,
          false,
          `Traffic path point (${pose.x}, ${pose.z}) must never drive through block (${sw.x}, ${sw.z})`
        );
      }
    }
  }
});

test('setupCollisions enforces building wall sliding, shoreline bounds, and ground surface heights', () => {
  const layout = generateCityLayout(1986);
  const collisions = setupCollisions(layout);

  // 1. Ground height checks across sidewalk, road, and sloping beach
  const sw = layout.sidewalks[0];
  assert.equal(
    collisions.groundHeightAt(sw.x, sw.z),
    0.35,
    'Sidewalk surface height must be 0.35'
  );
  assert.equal(
    collisions.groundHeightAt(layout.coastalRoadX, 0),
    0.025,
    'Coastal road surface height must be 0.025'
  );
  const beachY = collisions.groundHeightAt(layout.beachCenterX, 0);
  assert.ok(
    beachY < 0.25 && beachY > -0.25,
    `Beach surface height (${beachY}) should slope gently between seawall and water`
  );

  // 2. Building collision & wall sliding (moving diagonally into a building slides along its face)
  const b = layout.buildings[0];
  const outsideX = b.x + b.baseWidth / 2 + 1.0;
  const startZ = b.z;
  const desiredInsideX = b.x; // Deep inside building X
  const desiredSlideZ = b.z + 1.5; // Sliding along Z
  const out = { x: 0, z: 0 };

  collisions.resolvePosition(
    outsideX,
    startZ,
    desiredInsideX,
    desiredSlideZ,
    out
  );

  const minAllowedX = b.x + b.baseWidth / 2 + 0.12 + collisions.playerRadius - 1e-4;
  assert.ok(
    out.x >= minAllowedX,
    `Player must not penetrate building AABB (${out.x} >= ${minAllowedX})`
  );
  assert.ok(
    Math.abs(out.z - desiredSlideZ) < 0.01,
    `Player must slide smoothly along building wall in Z (${out.z} === ${desiredSlideZ})`
  );

  // 3. Deep ocean boundary clamp
  collisions.resolvePosition(10, 0, 500, 0, out);
  assert.ok(
    out.x <= collisions.bounds.maxX,
    `Player must be kept out of deep ocean (${out.x} <= ${collisions.bounds.maxX})`
  );
});

test('setupVehicleCollisions prevents driving through buildings or ocean and computes impact intensity', () => {
  const layout = generateCityLayout(1986);
  const vWorld = setupVehicleCollisions(layout);

  // Building 0 is at (subCol=0, subRow=0), so its west (-X) face borders the open avenue
  const b = layout.buildings[0];
  const startX = b.x - b.baseWidth / 2 - 2.0;
  const startZ = b.z;
  const desiredX = b.x; // Driving straight into the street-facing west wall of building 0
  const desiredZ = b.z + 1.2;

  const result: VehicleCollisionResult = {
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    hitNormalX: 0,
    hitNormalZ: 0,
    impactIntensity: 0,
  };

  vWorld.resolveVehicleMovement(
    startX,
    startZ,
    desiredX,
    desiredZ,
    24.0, // Fast eastward velocity into the building's west wall
    10.0, // North/South sliding component
    result
  );

  const maxAllowedX = b.x - b.baseWidth / 2 - 0.12 - vWorld.carRadius + 1e-4;
  assert.ok(
    result.x <= maxAllowedX,
    `Car must not drive through building (${result.x} <= ${maxAllowedX})`
  );
  assert.ok(
    result.impactIntensity > 15.0,
    `Hard impact must report impactIntensity > 15 for camera shake (got ${result.impactIntensity})`
  );
  assert.ok(
    result.vx <= 0,
    `Inward velocity must bounce/cancel on impact (got vx=${result.vx})`
  );

  // Ocean boundary test
  vWorld.resolveVehicleMovement(15, 0, 400, 0, 35, 0, result);
  assert.ok(
    result.x <= vWorld.bounds.maxX,
    `Car must not drive into deep ocean (${result.x} <= ${vWorld.bounds.maxX})`
  );
});

test('createCameraPaths uses non-linear cubic easing and smoothly evaluates all 6 spline presets', () => {
  // 1. Verify non-linear cubic easing (slow ease-in at t=0.25, exact midpoint at t=0.5, slow ease-out at t=0.75)
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
  assert.ok(
    easeInOutCubic(0.25) < 0.15,
    'Ease-in at t=0.25 must be slower than linear'
  );
  assert.ok(
    easeInOutCubic(0.75) > 0.85,
    'Ease-out at t=0.75 must decelerate smoothly'
  );

  // 2. Verify all 6 camera presets advance smoothly without NaNs or abrupt jumps
  const layout = generateCityLayout(1986);
  const paths = createCameraPaths(layout);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 900);
  const carPos = { x: 4.75, y: 0.03, z: 53.3, yaw: Math.PI };

  for (const preset of [1, 2, 3, 4, 5, 6] as CinematicPresetId[]) {
    paths.setPreset(preset);
    paths.updateCamera(camera, 0.016, carPos);
    const p0 = camera.position.clone();

    paths.updateCamera(camera, 0.05, carPos);
    const p1 = camera.position.clone();

    const stepDist = p0.distanceTo(p1);
    assert.ok(
      Number.isFinite(stepDist) && stepDist > 0 && stepDist < 5.0,
      `Preset ${preset} must move smoothly along spline (stepDist=${stepDist})`
    );
  }
});

test('setupLighting and QUALITY_PRESET_SPECS configure High preset default, 25% neon intensity, and player-fitted shadow camera', async () => {
  const { QUALITY_PRESET_SPECS } = await import('./setupRenderer');
  const { setupLighting } = await import('./setupLighting');

  // 1. Default preset is 'high' (2048 shadow map, maxPixelRatio 2.0) and neonIntensity is ~25% of previous 1.25
  assert.equal(DEFAULT_MOOD_SETTINGS.qualityPreset, 'high');
  assert.equal(QUALITY_PRESET_SPECS.high.shadowMapSize, 2048);
  assert.equal(QUALITY_PRESET_SPECS.ultra.shadowMapSize, 4096);
  assert.equal(QUALITY_PRESET_SPECS.high.maxPixelRatio, 2.0);
  assert.ok(
    DEFAULT_MOOD_SETTINGS.neonIntensity <= 0.35,
    `Default neonIntensity (${DEFAULT_MOOD_SETTINGS.neonIntensity}) should be ~25% of previous stylized 1.25`
  );

  // 2. Verify setupLighting creates a golden-hour DirectionalLight with tight shadow camera that tracks the player
  const scene = new THREE.Scene();
  const lighting = setupLighting(scene, QUALITY_PRESET_SPECS.high.shadowMapSize);

  assert.equal(lighting.sunLight.castShadow, true);
  assert.equal(lighting.sunLight.shadow.mapSize.width, 2048);
  assert.ok(
    lighting.sunLight.shadow.camera.right <= 60,
    'Shadow camera frustum must be tightly fitted around the player for sharp shadows'
  );

  const playerPos = new THREE.Vector3(6.1, 0.35, 55.0);
  lighting.updateShadowCamera(playerPos);
  assert.ok(
    Math.abs(lighting.sunLight.target.position.x - playerPos.x) < 1.0 &&
      Math.abs(lighting.sunLight.target.position.z - playerPos.z) < 1.0,
    'DirectionalLight shadow target must track the player position closely'
  );

  lighting.setShadowMapSize(QUALITY_PRESET_SPECS.ultra.shadowMapSize);
  assert.equal(lighting.sunLight.shadow.mapSize.width, 4096);
  lighting.dispose();
});

test('createPBRMaterials, createFacadeTextures, and createRoadDetails generate 4 architectural families, rooftop props, road markings, decals, and street props', async () => {
  // Install a lightweight Node test shim for document.createElement('canvas')
  const prevDoc = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).document = {
    body: {
      setAttribute: () => {},
    },
    createElement: (tag: string) => {
      if (tag === 'canvas') {
        const baseCtx: Record<string, unknown> = {
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          lineCap: 'round',
          createLinearGradient: () => ({ addColorStop: () => {} }),
          createRadialGradient: () => ({ addColorStop: () => {} }),
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          }),
          createImageData: (w: number, h: number) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData: () => {},
        };
        const ctxProxy = new Proxy(baseCtx, {
          get(target, prop: string) {
            if (prop in target) return target[prop];
            return () => {};
          },
        });
        return {
          width: 64,
          height: 64,
          getContext: () => ctxProxy,
        };
      }
      return {};
    },
  };

  try {
    const { generateProceduralPBRSet } = await import('./createPBRMaterials');
    const { createFacadeTextures } = await import('./createFacadeTextures');
    const { createRoadDetails } = await import('./createRoadDetails');

    const layout = generateCityLayout(1986);
    const scene = new THREE.Scene();

    // Build mock PBR bundle using small 32x32 procedural sets for fast unit test execution
    const asphalt = generateProceduralPBRSet('asphalt', 16, 32);
    const concrete = generateProceduralPBRSet('concrete', 16, 32);
    const stucco = generateProceduralPBRSet('stucco', 16, 32);
    const brick = generateProceduralPBRSet('brick', 16, 32);
    const sand = generateProceduralPBRSet('sand', 16, 32);

    assert.equal(asphalt.map.anisotropy, 16);
    assert.equal(asphalt.normalMap.wrapS, THREE.RepeatWrapping);
    assert.equal(brick.roughnessMap.generateMipmaps, true);

    const mockPbrBundle = {
      anisotropy: 16,
      textures: { asphalt, concrete, stucco, brick, sand },
      grimeTexture: asphalt.aoMap as THREE.CanvasTexture,
      asphaltMaterial: new THREE.MeshStandardMaterial(),
      coastalAsphaltMaterial: new THREE.MeshStandardMaterial(),
      concreteSidewalkMaterial: new THREE.MeshStandardMaterial(),
      concreteInnerPlazaMaterial: new THREE.MeshStandardMaterial(),
      stuccoWallMaterial: new THREE.MeshStandardMaterial(),
      brickWallMaterial: new THREE.MeshStandardMaterial(),
      sandBeachMaterial: new THREE.MeshStandardMaterial(),
      dispose: () => {},
    };

    const facadeBundle = createFacadeTextures(scene, layout, mockPbrBundle);
    assert.equal(
      facadeBundle.facadeSets.length,
      4,
      'Must partition buildings into 4 distinct architectural facade families'
    );
    assert.ok(
      facadeBundle.counts.balconies > 0 &&
        facadeBundle.counts.acUnits > 0 &&
        facadeBundle.counts.waterTanks > 0 &&
        facadeBundle.counts.antennas > 0 &&
        facadeBundle.counts.awnings > 0 &&
        facadeBundle.counts.shopfronts > 0,
      `Must populate instanced balconies, rooftop AC units, water tanks, antennas, awnings, and shopfronts`
    );

    const roadDetailsBundle = createRoadDetails(scene, layout, mockPbrBundle);
    assert.ok(
      roadDetailsBundle.counts.curbsAndGutters >= 200,
      'Must populate raised 3D curbs and storm gutters around all city blocks'
    );
    assert.ok(
      roadDetailsBundle.counts.laneMarkings >= 200 &&
        roadDetailsBundle.counts.crosswalkStripes >= 100 &&
        roadDetailsBundle.counts.manholes >= 20,
      'Must populate lane markings, zebra crosswalks, and cast-iron manholes'
    );
    assert.ok(
      roadDetailsBundle.counts.streetSigns > 0 &&
        roadDetailsBundle.counts.trafficLights > 0 &&
        roadDetailsBundle.counts.fireHydrants > 0 &&
        roadDetailsBundle.counts.parkingMeters > 0 &&
        roadDetailsBundle.counts.trashBins > 0 &&
        roadDetailsBundle.counts.busStops > 0 &&
        roadDetailsBundle.counts.wireSegments > 0,
      'Must populate street signs, traffic lights, hydrants, parking meters, trash bins, bus stops, and overhead wires'
    );
    assert.ok(
      roadDetailsBundle.counts.puddles > 0 &&
        roadDetailsBundle.counts.cracksAndPatches > 0 &&
        roadDetailsBundle.counts.oilAndTireMarks > 0 &&
        roadDetailsBundle.counts.sandAndLeafDecals > 0,
      'Must populate reflective puddles, asphalt cracks, oil stains/tire tracks, and coastal sand/leaf decals'
    );

    roadDetailsBundle.dispose();
    facadeBundle.dispose();
  } finally {
    (globalThis as Record<string, unknown>).document = prevDoc;
  }
});

test('gltfModelLoader merges vertex-colored geometries, folds T-pose arms to walking posture, and initializes glTF traffic, palm trees, and pedestrians with automatic fallbacks', async () => {
  const {
    GLTF_ASSET_URLS,
    mergeGeometriesWithVertexColors,
    foldTPoseArmsToWalkingPosture,
  } = await import('./gltfModelLoader');
  const { createTraffic } = await import('./createTraffic');
  const { createPalmTrees } = await import('./createPalmTrees');
  const { createPedestrians } = await import('./createPedestrians');

  // 1. Verify official Three.js examples & CC0 jsDelivr URLs are configured
  assert.ok(GLTF_ASSET_URLS.ferrariCar.includes('cdn.jsdelivr.net'));
  assert.ok(GLTF_ASSET_URLS.palmTree1.includes('cdn.jsdelivr.net'));
  assert.ok(GLTF_ASSET_URLS.pedestrianBeachMan.includes('cdn.jsdelivr.net'));

  // 2. Verify mergeGeometriesWithVertexColors combines geometry attributes and bakes vertex colors
  const boxA = new THREE.BoxGeometry(1, 1, 1);
  const boxB = new THREE.BoxGeometry(1, 1, 1);
  const merged = mergeGeometriesWithVertexColors([
    { geometry: boxA, color: new THREE.Color(0xff0000) },
    { geometry: boxB, color: new THREE.Color(0x00ff00) },
  ]);
  assert.equal(merged.attributes.position.count, 72);
  assert.equal(merged.attributes.color.count, 72);
  assert.equal(merged.attributes.color.getX(0), 1);
  assert.equal(merged.attributes.color.getY(36), 1);

  // 3. Verify foldTPoseArmsToWalkingPosture lowers outstretched arm vertices (x=0.80, y=1.38) toward the hip
  const tPoseArm = new THREE.BufferGeometry();
  tPoseArm.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0.8, 1.38, 0.0], 3)
  );
  tPoseArm.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute([0.0, 1.0, 0.0], 3)
  );
  foldTPoseArmsToWalkingPosture(tPoseArm);
  const foldedX = tPoseArm.attributes.position.getX(0);
  const foldedY = tPoseArm.attributes.position.getY(0);
  assert.ok(
    foldedX < 0.45 && foldedY < 0.9,
    `T-pose hand at (0.80, 1.38) must fold down near hip (got x=${foldedX}, y=${foldedY})`
  );

  // 4. Verify createTraffic, createPalmTrees, and createPedestrians initialize and update cleanly
  const layout = generateCityLayout(1986);
  const scene = new THREE.Scene();
  const traffic = createTraffic(scene, layout);
  const palms = createPalmTrees(scene, layout);
  const peds = createPedestrians(scene, layout);

  traffic.update(1.5, { x: 4.75, z: 50.0 });
  palms.update(1.5);
  peds.update(1.5, { x: 4.75, z: 50.0 });

  traffic.dispose();
  palms.dispose();
  peds.dispose();
  merged.dispose();
  boxA.dispose();
  boxB.dispose();
  tPoseArm.dispose();
});

test('createWeaponSystem, updateWeapons, createHitEffects, and createWeaponAudio implement 4 weapons, ADS spread tightening, hit classification, pooled casings/tracers/decals, and ammo crates', async () => {
  const {
    WEAPON_SPECS,
    WEAPON_Order,
    computeEffectiveSpread,
    classifyHitTarget,
    createWeaponSystem,
    updateWeapons,
  } = await import('./createWeaponSystem');
  const { createHitEffects } = await import('./createHitEffects');
  const { computeDistanceFalloff } = await import('./createWeaponAudio');
  const { createPlayer } = await import('./playerController');

  // 1. Verify all 4 generic weapons and their firing specs
  assert.deepEqual(WEAPON_Order, ['pistol', 'smg', 'shotgun', 'assault_rifle']);
  assert.equal(WEAPON_SPECS.pistol.name, 'Pistol');
  assert.equal(WEAPON_SPECS.pistol.automatic, false);
  assert.equal(WEAPON_SPECS.smg.name, 'SMG');
  assert.equal(WEAPON_SPECS.smg.automatic, true);
  assert.equal(WEAPON_SPECS.shotgun.name, 'Shotgun');
  assert.equal(WEAPON_SPECS.shotgun.pellets, 8);
  assert.equal(WEAPON_SPECS.assault_rifle.name, 'Assault Rifle');
  assert.equal(WEAPON_SPECS.assault_rifle.automatic, true);

  // 2. Verify spread math: ADS tightens spread, sprint-fire penalty (Shift) widens spread
  const baseSpread = computeEffectiveSpread(WEAPON_SPECS.assault_rifle, false, 0, false, 0);
  const adsSpread = computeEffectiveSpread(WEAPON_SPECS.assault_rifle, true, 0, false, 0);
  const sprintSpread = computeEffectiveSpread(WEAPON_SPECS.assault_rifle, false, 8.5, true, 0.02);
  assert.ok(adsSpread < baseSpread, `ADS spread (${adsSpread}) must be tighter than hip spread (${baseSpread})`);
  assert.ok(
    sprintSpread > baseSpread * 2.0,
    `Sprint-fire spread (${sprintSpread}) must incur accuracy penalty over base (${baseSpread})`
  );

  // 3. Verify surface and target classification (pedestrian normal vs headshot, car, wood, metal, concrete)
  const pedRoot = new THREE.Group();
  pedRoot.name = 'NeonCoastPedestriansLayer';
  const pedMesh = new THREE.Mesh();
  pedRoot.add(pedMesh);

  const pedBodyHit = classifyHitTarget(pedMesh, 0.9, 0);
  assert.equal(pedBodyHit.isActorOrVehicleHit, true);
  assert.equal(pedBodyHit.isHeadshot, false);

  const pedHeadHit = classifyHitTarget(pedMesh, 1.55, 0);
  assert.equal(pedHeadHit.isActorOrVehicleHit, true);
  assert.equal(pedHeadHit.isHeadshot, true);

  const carRoot = new THREE.Group();
  carRoot.name = 'NeonCoastTrafficLayer';
  const carMesh = new THREE.Mesh();
  carRoot.add(carMesh);
  assert.equal(classifyHitTarget(carMesh, 0.8, 0).surface, 'car');

  const palmRoot = new THREE.Group();
  palmRoot.name = 'NeonCoastPalmTreesLayer';
  const palmMesh = new THREE.Mesh();
  palmRoot.add(palmMesh);
  assert.equal(classifyHitTarget(palmMesh, 2.0, 0).surface, 'wood');

  // 4. Verify audio distance falloff is monotonic and bounded in [0, 1]
  assert.equal(computeDistanceFalloff(0), 1);
  const falloff25 = computeDistanceFalloff(25);
  const falloff120 = computeDistanceFalloff(120);
  const falloff300 = computeDistanceFalloff(300);
  assert.ok(falloff25 < 1 && falloff25 > falloff120 && falloff120 > falloff300 && falloff300 < 0.02);

  // 5. Verify pooled hit effects (max 40 casings, every 3rd bullet tracer, 20s decals)
  const scene = new THREE.Scene();
  const layout = generateCityLayout(1986);
  const collisions = setupCollisions(layout);
  const hitEffects = createHitEffects(scene);

  // Add a target wall in front of the camera for raycast hitscan testing
  const wallGeo = new THREE.BoxGeometry(10, 10, 1);
  const wallMat = new THREE.MeshStandardMaterial();
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0, 1.7, -8);
  wallMesh.updateMatrixWorld(true);
  scene.add(wallMesh);

  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.08, 900);
  camera.position.set(0, 1.7, 0);
  camera.lookAt(0, 1.7, -8);
  camera.updateMatrixWorld(true);

  const mockCrosshair = {
    element: {} as HTMLDivElement,
    hitMarkerElement: {} as HTMLDivElement,
    update: () => {},
    triggerHitMarker: () => {},
    dispose: () => {},
  };
  const mockAmmoHUD = {
    element: {} as HTMLDivElement,
    root: {} as HTMLDivElement,
    update: () => {},
    dispose: () => {},
  };
  const mockAudio = {
    setMasterVolume: () => {},
    getMasterVolume: () => 0.75,
    playShot: () => {},
    playReload: () => {},
    playDryFire: () => {},
    playImpact: () => {},
    playAmmoPickup: () => {},
    dispose: () => {},
  };

  const weaponSys = createWeaponSystem(scene, camera, layout, collisions);
  const player = createPlayer(scene, layout, collisions);
  player.position.set(0, 1.7, 0);
  player.yaw = 0;
  player.pitch = 0;

  assert.equal(weaponSys.getCurrentWeaponId(), 'pistol');
  assert.equal(
    weaponSys.cratesGroup.children.length,
    12,
    'Must place 12 ammo pickup crates around the city'
  );

  // Fire 3 pistol shots (semi-auto trigger pulls)
  for (let i = 0; i < 3; i++) {
    if (i > 0) {
      // Advance past semi-auto fireInterval (0.17s) before pulling trigger again
      updateWeapons(weaponSys, hitEffects, mockCrosshair, mockAmmoHUD, mockAudio, {
        player,
        camera,
        collisions,
        raycastTargets: [wallMesh],
        pressedKeys: new Set(),
        isDriving: false,
        isCinematic: false,
        isPhotoMode: false,
        hudEnabled: true,
        delta: 0.1,
      });
      updateWeapons(weaponSys, hitEffects, mockCrosshair, mockAmmoHUD, mockAudio, {
        player,
        camera,
        collisions,
        raycastTargets: [wallMesh],
        pressedKeys: new Set(),
        isDriving: false,
        isCinematic: false,
        isPhotoMode: false,
        hudEnabled: true,
        delta: 0.1,
      });
    }
    weaponSys.fireSingleTriggerPull();
    updateWeapons(weaponSys, hitEffects, mockCrosshair, mockAmmoHUD, mockAudio, {
      player,
      camera,
      collisions,
      raycastTargets: [wallMesh],
      pressedKeys: new Set(),
      isDriving: false,
      isCinematic: false,
      isPhotoMode: false,
      hudEnabled: true,
      delta: 0.016,
    });
  }

  assert.equal(weaponSys.getTotalShotsFired(), 3, 'Must fire 3 semi-auto pistol rounds');
  assert.equal(
    weaponSys.getAmmoState('pistol').magazine,
    9,
    'Pistol magazine must decrement from 12 to 9'
  );
  const activeCounts = hitEffects.getActiveCounts();
  assert.equal(activeCounts.casings, 3, 'Must eject 3 pooled brass shell casings');
  assert.equal(activeCounts.tracers, 1, 'Tracer must spawn on every 3rd bullet');
  assert.equal(activeCounts.decals, 3, 'Must place 3 bullet decals on hit surface');

  // Test reload and weapon switching
  weaponSys.startReload();
  assert.equal(weaponSys.isReloading(), true);
  for (let step = 0; step < 15; step++) {
    updateWeapons(weaponSys, hitEffects, mockCrosshair, mockAmmoHUD, mockAudio, {
      player,
      camera,
      collisions,
      raycastTargets: [wallMesh],
      pressedKeys: new Set(),
      isDriving: false,
      isCinematic: false,
      isPhotoMode: false,
      hudEnabled: true,
      delta: 0.1,
    });
  }
  assert.equal(weaponSys.isReloading(), false);
  assert.equal(
    weaponSys.getAmmoState('pistol').magazine,
    12,
    'Magazine must refill to 12 after reload'
  );

  weaponSys.switchWeapon('shotgun');
  assert.equal(weaponSys.getCurrentWeaponId(), 'shotgun');

  weaponSys.toggleHolster();
  assert.equal(weaponSys.isHolstered(), true);

  weaponSys.dispose();
  hitEffects.dispose();
  wallGeo.dispose();
  wallMat.dispose();
});

import { createPlayer } from './playerController';
import { createHitEffects } from './createHitEffects';
import type { WeaponAudioBundle } from './createWeaponAudio';
import {
  createCover,
  segmentIntersectsAABB,
} from './createCover';
import {
  createPlayerHealth,
  computeArmorHealthDamageSplit,
  computeDirectionalDamageAngleDeg,
  HEALTH_REGEN_DELAY_SECONDS,
} from './createPlayerHealth';
import {
  createEnemyAnimations,
  ARCHETYPE_CLOTHING_COLORS,
} from './createEnemyAnimations';
import {
  createEnemies,
  updateEnemyAI,
  ENEMY_ARCHETYPE_SPECS,
  HEADSHOT_DAMAGE_MULTIPLIER,
  MAX_ACTIVE_ATTACKERS,
  ENEMY_FADE_OUT_SECONDS,
  ENEMY_RESPAWN_DELAY_SECONDS,
  computeEnemyHitProbability,
} from './createEnemies';

test('Enemies & Player Health system (createCover, createPlayerHealth, createEnemyAnimations, createEnemies, updateEnemyAI) satisfies all combat, cover, LOS, and respawn invariants', () => {
  const layout = generateCityLayout(1986);
  const collisions = setupCollisions(layout);
  const scene = new THREE.Scene();

  // 1. Cover System & 3D Line-of-Sight Blocking
  const cover = createCover(scene, layout, collisions);
  assert.ok(
    cover.spots.length >= 24,
    'createCover must generate cover spots behind dumpsters, barriers, wall corners, and parked cars'
  );
  assert.ok(
    cover.coverBoxes.length >= 16,
    'createCover must register physical 3D cover boxes for LOS & collision'
  );

  // Verify segmentIntersectsAABB blocks shots through a solid box
  assert.equal(
    segmentIntersectsAABB(0, 1, -5, 0, 0, 1, -2, 0, -1, 2, 3, 1, 0, 10),
    true,
    'Segment passing through a solid AABB must be blocked'
  );
  assert.equal(
    segmentIntersectsAABB(0, 1, -5, 0, 0, 1, -2, 0, -1, 2, 3, 1, 0, 3),
    false,
    'Segment stopping in front of an AABB must not be blocked'
  );

  // Verify checkLineOfSight blocks through a building and through a vehicle
  const sampleBuilding = layout.buildings[0];
  const bHalfD = sampleBuilding.baseDepth * 0.5 + 2.0;
  assert.equal(
    cover.checkLineOfSight(
      sampleBuilding.x,
      1.5,
      sampleBuilding.z - bHalfD,
      sampleBuilding.x,
      1.5,
      sampleBuilding.z + bHalfD
    ),
    false,
    'Line of sight must be blocked through city buildings (never shoot through walls)'
  );
  assert.equal(
    cover.checkLineOfSight(
      6.1,
      1.0,
      40,
      6.1,
      1.0,
      50,
      [{ x: 6.1, y: 0, z: 45 }],
      false
    ),
    false,
    'Line of sight at crouched height must be blocked by a car between shooter and target'
  );

  // Cover reservation & release
  const spotA = cover.findNearestAvailableCover(101, -3.5, 22, 6.1, 55, 30);
  assert.ok(spotA !== null, 'Enemy must find nearby available cover');
  assert.equal(spotA?.occupiedByEnemyId, 101);
  cover.releaseCover(101);
  assert.equal(spotA?.occupiedByEnemyId, null);

  // 2. Player Health & Armor System (damage split, directional indicator, 8s regen, "Down but not out" respawn)
  const splitWithArmor = computeArmorHealthDamageSplit(20, 50);
  assert.equal(
    splitWithArmor.armorLost,
    13,
    'Armor must absorb 65% of incoming damage'
  );
  assert.equal(
    splitWithArmor.healthLost,
    7,
    'Remaining 35% damage must go to health'
  );

  const angleRight = computeDirectionalDamageAngleDeg(0, 0, 0, 10, 0);
  assert.ok(
    Math.abs(angleRight - 90) < 1e-3,
    'Attacker directly to player right (+X when facing -Z) must yield +90 deg indicator'
  );

  const player = createPlayer(scene, layout, collisions);
  const playerHealth = createPlayerHealth(null, scene, layout, collisions);
  assert.equal(playerHealth.getState().health, 100);
  assert.equal(playerHealth.getState().armor, 50);

  // Apply non-lethal damage and verify 8-second health regeneration delay
  playerHealth.applyDamage(20, 10, 50, player.position.x, player.position.z, player.yaw);
  const afterHitHp = playerHealth.getState().health;
  assert.ok(afterHitHp < 100 && afterHitHp > 80);
  assert.ok(playerHealth.getState().damageFlashAlpha > 0.4);

  // Advance 5 seconds (50 frames of 0.1s, < 8s delay): health should NOT regenerate yet
  for (let step = 0; step < 50; step++) {
    playerHealth.update(0.1, player, true, false, false);
  }
  assert.equal(
    playerHealth.getState().health,
    afterHitHp,
    'Health must not regenerate before 8 seconds without damage'
  );

  // Advance 4 more seconds (total 9.0s > 8s delay): health must regenerate back toward 100
  for (let step = 0; step < 40; step++) {
    playerHealth.update(0.1, player, true, false, false);
  }
  assert.ok(
    playerHealth.getState().health > afterHitHp,
    'Health must slowly regenerate after 8 seconds without damage'
  );

  // Apply lethal damage -> "Down but not out" fade to black -> respawn at starting point
  let respawnCallbackCalled = false;
  player.position.set(-20, 1.7, -15);
  const died = playerHealth.applyDamage(250, -18, -15, player.position.x, player.position.z, player.yaw);
  assert.equal(died, true);
  assert.equal(playerHealth.getState().isDead, true);

  for (let step = 0; step < 30; step++) {
    playerHealth.update(0.1, player, true, false, false, () => {
      respawnCallbackCalled = true;
    });
  }
  assert.equal(respawnCallbackCalled, true, 'Must invoke world reset callback during "Down but not out" respawn');
  assert.equal(playerHealth.getState().isDead, false);
  assert.equal(playerHealth.getState().health, 100);
  assert.equal(playerHealth.getState().armor, 50);
  assert.ok(
    Math.hypot(player.position.x - 6.1, player.position.z - 55) < 0.5,
    'Player must respawn at the Ocean Drive starting point (6.1, 55)'
  );

  // 3. Enemy Animations & 3 Archetype Visuals
  const enemyAnims = createEnemyAnimations();
  assert.notEqual(
    ARCHETYPE_CLOTHING_COLORS.thug.jacketHex,
    ARCHETYPE_CLOTHING_COLORS.shooter.jacketHex
  );
  assert.notEqual(
    ARCHETYPE_CLOTHING_COLORS.shooter.jacketHex,
    ARCHETYPE_CLOTHING_COLORS.heavy.jacketHex
  );

  // 4. Rival Gang Enemies (24 enemies across 6 hotspots, 3 archetypes, AI state machine)
  const enemiesBundle = createEnemies(scene, layout, collisions, enemyAnims);
  assert.equal(
    enemiesBundle.enemies.length,
    24,
    'Must spawn 24 rival gang enemies (within 20-30 requirement) across 6 hotspots'
  );
  assert.equal(enemiesBundle.hotspots.length, 6);

  const thugs = enemiesBundle.enemies.filter((e) => e.archetype === 'thug');
  const shooters = enemiesBundle.enemies.filter((e) => e.archetype === 'shooter');
  const heavies = enemiesBundle.enemies.filter((e) => e.archetype === 'heavy');
  assert.ok(thugs.length >= 6, 'Must include Thugs (pistols, aggressive)');
  assert.ok(shooters.length >= 6, 'Must include Shooters (SMG, mid-range)');
  assert.ok(heavies.length >= 6, 'Must include Heavies (shotgun, slower & tougher)');
  assert.ok(
    ENEMY_ARCHETYPE_SPECS.heavy.maxHealth > ENEMY_ARCHETYPE_SPECS.shooter.maxHealth &&
      ENEMY_ARCHETYPE_SPECS.shooter.maxHealth > ENEMY_ARCHETYPE_SPECS.thug.maxHealth
  );

  // Imperfect aim that improves at closer range
  const closeHitProb = computeEnemyHitProbability('shooter', 6, 'normal');
  const farHitProb = computeEnemyHitProbability('shooter', 28, 'normal');
  assert.ok(
    closeHitProb > farHitProb,
    'Enemy aim accuracy must improve at closer range'
  );

  // Hearing a gunshot transitions nearby patrolling enemies to 'suspicious'
  const firstEnemy = enemiesBundle.enemies[0];
  assert.equal(firstEnemy.state, 'patrol');
  enemiesBundle.notifyPlayerShot(firstEnemy.x + 8, firstEnemy.z + 8);
  assert.equal(
    firstEnemy.state,
    'suspicious',
    'Patrolling enemy within hearing range of a gunshot must enter suspicious state'
  );

  // Headshot multiplier (2.5x) & stagger on hit
  const testEnemy = enemiesBundle.enemies[1];
  const initialEnemyHp = testEnemy.health;
  const hitRes = enemiesBundle.applyDamageToEnemy(
    testEnemy.id,
    20,
    true, // headshot
    6.1,
    55
  );
  assert.equal(
    hitRes.appliedDamage,
    Math.round(20 * HEADSHOT_DAMAGE_MULTIPLIER),
    'Headshot must apply 2.5x damage multiplier'
  );
  assert.equal(testEnemy.health, initialEnemyHp - hitRes.appliedDamage);
  assert.ok(testEnemy.staggerTimer > 0, 'Enemy must stagger on hit');

  // Low health (< 26%) triggers 'flee' state for non-heavy enemies
  const fleeEnemy = thugs[1];
  enemiesBundle.applyDamageToEnemy(
    fleeEnemy.id,
    fleeEnemy.health - 10, // leaves 10/60 HP (16.7% < 26%)
    false,
    fleeEnemy.x + 5,
    fleeEnemy.z + 5
  );
  assert.equal(
    fleeEnemy.state,
    'flee',
    'Low-health enemy must transition to flee state'
  );

  // Defeating an enemy plays fall animation, fades out after 10s, and respawns out of sight after 90s
  const killRes = enemiesBundle.applyDamageToEnemy(
    testEnemy.id,
    500,
    true,
    6.1,
    55
  );
  assert.equal(killRes.killed, true);
  assert.equal(testEnemy.state, 'dead');
  assert.equal(enemiesBundle.getDefeatedCount(), 1);

  const hitEffects = createHitEffects(scene);
  const mockAudio: WeaponAudioBundle = {
    playShot: () => {},
    playDryFire: () => {},
    playReload: () => {},
    playImpact: () => {},
    playAmmoPickup: () => {},
    setMasterVolume: () => {},
    getMasterVolume: () => 0.75,
    dispose: () => {},
  };

  // Step AI past 10s fade-out -> enemy mesh hides
  for (let i = 0; i < 105; i++) {
    updateEnemyAI(enemiesBundle, {
      delta: 0.1,
      playerX: 6.1,
      playerY: 1.7,
      playerZ: 55,
      playerIsDead: false,
      isCinematic: false,
      isPhotoMode: false,
      cameraPos: new THREE.Vector3(6.1, 1.7, 55),
      cameraForward: new THREE.Vector3(0, 0, 1), // looking away (+Z) so hotspot is out of sight
      collisions,
      cover,
      playerHealth,
      hitEffects,
      audio: mockAudio,
    });
  }
  assert.ok(testEnemy.deathTimer >= ENEMY_FADE_OUT_SECONDS);
  assert.equal(
    testEnemy.isHiddenDead,
    true,
    'Defeated enemy must fade out and hide after 10 seconds'
  );

  // Step AI past 90s out-of-sight respawn -> enemy respawns in patrol state
  testEnemy.deathTimer = ENEMY_RESPAWN_DELAY_SECONDS + 0.5;
  updateEnemyAI(enemiesBundle, {
    delta: 0.1,
    playerX: 6.1,
    playerY: 1.7,
    playerZ: 90,
    playerIsDead: false,
    isCinematic: false,
    isPhotoMode: false,
    cameraPos: new THREE.Vector3(6.1, 1.7, 90),
    cameraForward: new THREE.Vector3(0, 0, 1),
    collisions,
    cover,
    playerHealth,
    hitEffects,
    audio: mockAudio,
  });
  assert.equal(
    testEnemy.state,
    'patrol',
    'Defeated enemy must respawn out of sight after 90 seconds'
  );
  assert.equal(testEnemy.isHiddenDead, false);

  // Verify active attacker cap <= MAX_ACTIVE_ATTACKERS (6) even when all 24 enemies are alerted near player
  for (const e of enemiesBundle.enemies) {
    e.state = 'chase';
    e.staggerTimer = 0;
    e.x = 6.1 + (e.id % 4) * 1.5;
    e.z = 42 - Math.floor(e.id / 4) * 1.5;
    e.y = collisions.groundHeightAt(e.x, e.z);
  }
  updateEnemyAI(enemiesBundle, {
    delta: 0.05,
    playerX: 6.1,
    playerY: 1.7,
    playerZ: 50,
    playerIsDead: false,
    isCinematic: false,
    isPhotoMode: false,
    cameraPos: new THREE.Vector3(6.1, 1.7, 50),
    cameraForward: new THREE.Vector3(0, 0, -1),
    collisions,
    cover,
    playerHealth,
    hitEffects,
    audio: mockAudio,
  });
  assert.ok(
    enemiesBundle.getActiveAttackerCount() <= MAX_ACTIVE_ATTACKERS,
    `Active concurrent attackers (${enemiesBundle.getActiveAttackerCount()}) must never exceed MAX_ACTIVE_ATTACKERS (${MAX_ACTIVE_ATTACKERS})`
  );

  // Difficulty selector & Enemies On/Off toggle
  enemiesBundle.setDifficulty('hard');
  assert.equal(enemiesBundle.getDifficulty(), 'hard');
  enemiesBundle.setEnabled(false);
  assert.equal(enemiesBundle.isEnabled(), false);
  assert.equal(enemiesBundle.getAliveCount(), 0);
  enemiesBundle.setEnabled(true);
  assert.equal(enemiesBundle.getAliveCount(), 24);

  enemiesBundle.dispose();
  playerHealth.dispose();
  cover.dispose();
  hitEffects.dispose();
});

import { createPedestrians } from './createPedestrians';
import { createHeatHUD } from './createHeatHUD';
import {
  createHeatSystem,
  updateHeat,
  spawnPatrols,
  computeHeatStars,
  computeTargetPatrolCounts,
  isPositionInAlley,
  findSafeRoadSpawnPoint,
  HEAT_COOLDOWN_DELAY_SECONDS,
  MAX_HEAT_CHASERS,
  MAX_PATROL_CARS,
} from './createHeatSystem';

test('Heat System (createHeatSystem, updateHeat, spawnPatrols, createHeatHUD) & Pedestrian Panic satisfy all 0-5 star escalation, cooldown, roadblock, and performance invariants', () => {
  const layout = generateCityLayout(1986);
  const collisions = setupCollisions(layout);
  const vehicleCollisions = setupVehicleCollisions(layout);
  const scene = new THREE.Scene();

  // 1. Pure star thresholds & patrol escalation counts
  assert.equal(computeHeatStars(0), 0);
  assert.equal(computeHeatStars(75), 1);
  assert.equal(computeHeatStars(160), 2);
  assert.equal(computeHeatStars(240), 3);
  assert.equal(computeHeatStars(350), 4);
  assert.equal(computeHeatStars(460), 5);

  const l1 = computeTargetPatrolCounts(1);
  assert.ok(l1.targetChasers >= 2 && l1.targetCars === 0);
  const l3 = computeTargetPatrolCounts(3);
  assert.ok(
    l3.targetChasers >= 5 && l3.targetCars >= 2,
    'Level 3+ must deploy armored patrol cars with flashing lights'
  );
  const l5 = computeTargetPatrolCounts(5);
  assert.ok(
    l5.targetChasers === MAX_HEAT_CHASERS &&
      l5.targetCars === MAX_PATROL_CARS,
    'Level 5 must deploy heavy response team with shotguns and rifles'
  );

  // 2. Safe road spawn point validation (never spawns inside buildings)
  for (let angle = 0; angle < Math.PI * 2; angle += 0.45) {
    const outSpawn = findSafeRoadSpawnPoint(
      6.1,
      40,
      angle,
      32,
      true,
      layout,
      collisions
    );
    for (const b of layout.buildings) {
      const hw = b.baseWidth * 0.5 + 1.0;
      const hd = b.baseDepth * 0.5 + 1.0;
      const insideBuilding =
        outSpawn.x >= b.x - hw &&
        outSpawn.x <= b.x + hw &&
        outSpawn.z >= b.z - hd &&
        outSpawn.z <= b.z + hd;
      assert.equal(
        insideBuilding,
        false,
        `Patrol car or unit spawn (${outSpawn.x.toFixed(1)}, ${outSpawn.z.toFixed(1)}) must never be inside building bounds`
      );
    }
  }

  // 3. Pedestrian Panic & Scatter when shots are fired nearby
  const peds = createPedestrians(scene, layout);
  assert.equal(peds.getPanickingCount(), 0);
  const samplePedPos = peds.getActivePositions()[0];
  const panickedCount = peds.triggerPanicNear(samplePedPos.x, samplePedPos.z, 28);
  assert.ok(
    panickedCount >= 1,
    'Firing near pedestrians must cause nearby pedestrians to panic and scatter'
  );
  assert.equal(peds.getPanickingCount(), panickedCount);

  // 4. Heat System rises on enemy defeats, firing near pedestrians, and traffic hits
  const enemyAnims = createEnemyAnimations();
  const heatHUD = createHeatHUD(null);
  const heatSys = createHeatSystem(scene, layout, collisions, enemyAnims);

  assert.equal(heatSys.getStars(), 0);
  assert.equal(heatSys.getHeatScore(), 0);

  // Firing near pedestrians raises heat
  heatSys.addHeatFromShotNearPedestrians(2);
  assert.ok(heatSys.getHeatScore() >= 40);

  // Hitting traffic raises heat to 1+ star
  heatSys.addHeatFromTrafficHit(1.0);
  assert.ok(heatSys.getStars() >= 1);

  // Defeating enemies escalates heat to Level 3+ and then Level 5
  heatSys.addHeatFromEnemyDefeat();
  heatSys.addHeatFromEnemyDefeat();
  heatSys.addHeatFromEnemyDefeat();
  assert.ok(heatSys.getStars() >= 3, 'Defeating multiple enemies must raise Heat to 3+ stars');

  const cover = createCover(scene, layout, collisions);
  const playerHealth = createPlayerHealth(null, scene, layout, collisions);
  const hitEffects = createHitEffects(scene);
  const mockAudio: WeaponAudioBundle = {
    playShot: () => {},
    playDryFire: () => {},
    playReload: () => {},
    playImpact: () => {},
    playAmmoPickup: () => {},
    setMasterVolume: () => {},
    getMasterVolume: () => 0.75,
    dispose: () => {},
  };

  // Spawn patrols at Level 3+: must spawn foot chasers and armored patrol cars
  spawnPatrols(heatSys, heatSys.getStars(), 6.1, 55, Math.PI, collisions, layout);
  assert.ok(
    heatSys.getActiveChaserCount() >= 5 &&
      heatSys.getActiveChaserCount() <= MAX_HEAT_CHASERS
  );
  assert.ok(
    heatSys.getActivePatrolCarCount() >= 2 &&
      heatSys.getActivePatrolCarCount() <= MAX_PATROL_CARS,
    'Level 3+ must spawn armored patrol cars'
  );

  // Escalate to Level 5 and verify Heavy Response Team with shotguns and assault rifles
  heatSys.setHeatScore(460);
  assert.equal(heatSys.getStars(), 5);
  spawnPatrols(heatSys, 5, 6.1, 55, Math.PI, collisions, layout);
  assert.equal(heatSys.getActiveChaserCount(), MAX_HEAT_CHASERS);
  assert.equal(heatSys.getActivePatrolCarCount(), MAX_PATROL_CARS);
  const activeWeapons = heatSys.chasers
    .filter((c) => c.active)
    .map((c) => c.weaponId);
  assert.ok(
    activeWeapons.includes('shotgun') && activeWeapons.includes('assault_rifle'),
    'Level 5 heavy response team must be armed with shotguns and assault rifles'
  );

  // 5. Out-of-sight cooldown after 20 seconds, and faster cooldown in an alley or after changing car
  heatSys.setHeatScore(160); // 2 stars
  spawnPatrols(heatSys, 2, 6.1, 55, Math.PI, collisions, layout);
  // Keep active chasers at 48m away (< 68m respawn threshold, > 34m sight range) so none have line-of-sight to player
  for (const c of heatSys.chasers) {
    if (c.active) {
      c.x = 6.1;
      c.z = 7.0;
    }
  }

  const scoreBeforeWait = heatSys.getHeatScore();
  // Step 5 seconds out of sight on open Ocean Drive (< 20s): should NOT cool down yet
  for (let s = 0; s < 50; s++) {
    for (const c of heatSys.chasers) {
      if (c.active) {
        c.x = 6.1;
        c.z = 7.0;
      }
    }
    updateHeat(heatSys, {
      delta: 0.1,
      playerX: 6.1,
      playerY: 1.7,
      playerZ: 55,
      playerYaw: Math.PI,
      isDriving: false,
      activeCarIndex: 0,
      playerIsDead: false,
      isCinematic: false,
      isPhotoMode: false,
      hudEnabled: true,
      difficulty: 'normal',
      masterVolume: 0.75,
      cameraPos: new THREE.Vector3(6.1, 1.7, 55),
      collisions,
      vehicleCollisions,
      cover,
      playerHealth,
      hitEffects,
      weaponAudio: mockAudio,
      heatHUD,
    });
  }
  assert.equal(heatSys.isCoolingDown(), false);

  // Step past 20s out-of-sight threshold: must begin cooling down
  for (let s = 0; s < 165; s++) {
    for (const c of heatSys.chasers) {
      if (c.active) {
        c.x = 6.1;
        c.z = 7.0;
      }
    }
    updateHeat(heatSys, {
      delta: 0.1,
      playerX: 6.1,
      playerY: 1.7,
      playerZ: 55,
      playerYaw: Math.PI,
      isDriving: false,
      activeCarIndex: 0,
      playerIsDead: false,
      isCinematic: false,
      isPhotoMode: false,
      hudEnabled: true,
      difficulty: 'normal',
      masterVolume: 0.75,
      cameraPos: new THREE.Vector3(6.1, 1.7, 55),
      collisions,
      vehicleCollisions,
      cover,
      playerHealth,
      hitEffects,
      weaponAudio: mockAudio,
      heatHUD,
    });
  }
  assert.ok(
    heatSys.isCoolingDown() && heatSys.getHeatScore() < scoreBeforeWait,
    `Heat must cool down after ${HEAT_COOLDOWN_DELAY_SECONDS} seconds out of sight`
  );

  // Verify alley detection and car-change cooldown acceleration (2.5x * 2.2x = 5.5x faster cooldown!)
  const alleyBuilding = layout.buildings.find((b) => b.x < -15)!;
  const alleyX = alleyBuilding.x - alleyBuilding.baseWidth * 0.5 - 2.0;
  const alleyZ = alleyBuilding.z;
  assert.equal(
    isPositionInAlley(alleyX, alleyZ, layout),
    true,
    'Position tucked right alongside an inland building wall must be recognized as an alley for faster Heat cooldown'
  );
  heatSys.setHeatScore(210);
  heatSys.notifyPlayerChangedCar(0);
  heatSys.notifyPlayerChangedCar(2);
  const scoreAfterCarChange = heatSys.getHeatScore();
  // With alley (2.5x) + car change (2.2x) = 5.5x multiplier, just 1.4 seconds of real time exceeds the cooldown delay!
  for (let s = 0; s < 14; s++) {
    for (const c of heatSys.chasers) {
      if (c.active) {
        c.x = alleyX;
        c.z = alleyZ - 48.0;
      }
    }
    updateHeat(heatSys, {
      delta: 0.1,
      playerX: alleyX,
      playerY: 1.7,
      playerZ: alleyZ,
      playerYaw: Math.PI,
      isDriving: true,
      activeCarIndex: 2,
      playerIsDead: false,
      isCinematic: false,
      isPhotoMode: false,
      hudEnabled: true,
      difficulty: 'normal',
      masterVolume: 0.75,
      cameraPos: new THREE.Vector3(alleyX, 1.7, alleyZ),
      collisions,
      vehicleCollisions,
      cover,
      playerHealth,
      hitEffects,
      weaponAudio: mockAudio,
      heatHUD,
    });
  }
  assert.ok(
    heatSys.getHeatScore() < scoreAfterCarChange,
    'Hiding in an alley and changing car must accelerate Heat cooldown (cooling down in 1.4s instead of 20s)'
  );

  // 6. Toggle to disable the Heat system
  heatSys.setEnabled(false);
  assert.equal(heatSys.isEnabled(), false);
  assert.equal(heatSys.getStars(), 0);
  assert.equal(heatSys.getActiveChaserCount(), 0);
  assert.equal(heatSys.getActivePatrolCarCount(), 0);

  heatSys.dispose();
  heatHUD.dispose();
  peds.dispose();
  cover.dispose();
  playerHealth.dispose();
  hitEffects.dispose();
});



