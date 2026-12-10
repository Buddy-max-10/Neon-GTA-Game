import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { generateCityLayout } from '../city/cityGenerator';
import { createOcean } from '../city/createOcean';
import { createCity } from '../city/createCity';
import { createNeon } from '../city/createNeon';
import { setupPostProcessing } from '../city/setupPostProcessing';
import { createControls } from '../city/createControls';
import { DEFAULT_MOOD_SETTINGS } from '../city/moodConfig';
import { createTraffic } from '../city/createTraffic';
import { createPalmTrees } from '../city/createPalmTrees';
import { createStreetLights } from '../city/createStreetLights';
import { createPedestrians } from '../city/createPedestrians';
import { createBoats } from '../city/createBoats';
import { createAmbientLife } from '../city/createAmbientLife';
import { setupCollisions } from '../city/setupCollisions';
import {
  createPlayer,
  toggleCameraMode,
  updatePlayer,
} from '../city/playerController';
import { setupVehicleCollisions } from '../city/setupVehicleCollisions';
import {
  createPlayerCar,
  cycleDrivingCameraMode,
  enterExitVehicle,
  updateDriving,
} from '../city/drivingSystem';
import { createHUD } from '../city/createHUD';
import { createMinimap } from '../city/createMinimap';
import { setupFilmEffects } from '../city/setupFilmEffects';
import {
  CinematicPresetId,
  createCameraPaths,
} from '../city/createCameraPaths';
import { createCinematicMode } from '../city/createCinematicMode';
import { createPhotoMode } from '../city/createPhotoMode';
import { createWeather } from '../city/createWeather';
import { createRecordingTools } from '../city/createRecordingTools';
import {
  QUALITY_PRESET_SPECS,
  QualityPreset,
  setupRenderer,
} from '../city/setupRenderer';
import { setupLighting } from '../city/setupLighting';
import { setupEnvironment } from '../city/setupEnvironment';
import { createPBRMaterials } from '../city/createPBRMaterials';
import { createFacadeTextures } from '../city/createFacadeTextures';
import { createRoadDetails } from '../city/createRoadDetails';
import { createWeaponAudio } from '../city/createWeaponAudio';
import { createCrosshair } from '../city/createCrosshair';
import { createAmmoHUD } from '../city/createAmmoHUD';
import { createHitEffects } from '../city/createHitEffects';
import {
  createWeaponSystem,
  updateWeapons,
} from '../city/createWeaponSystem';
import { createCover } from '../city/createCover';
import { createPlayerHealth } from '../city/createPlayerHealth';
import { createEnemyAnimations } from '../city/createEnemyAnimations';
import { createEnemies, updateEnemyAI } from '../city/createEnemies';
import { createHeatHUD } from '../city/createHeatHUD';
import { createHeatSystem, updateHeat } from '../city/createHeatSystem';

/**
 * Interactive 3D Viewport for "Neon Coast".
 * Orchestrates the realistic rendering & lighting pipeline (setupRenderer,
 * setupLighting, setupEnvironment), procedural city & ocean (createOcean,
 * createCity), subtle 25% neon signs (createNeon), CC0 PBR materials,
 * architectural building facades & road details (createPBRMaterials,
 * createFacadeTextures, createRoadDetails), post-processing
 * (setupPostProcessing, setupFilmEffects), control panel with Quality Presets
 * (createControls), the Life Layer (createTraffic, createPalmTrees,
 * createStreetLights, createPedestrians, createBoats, createAmbientLife),
 * the Player Controller (setupCollisions, createPlayer, updatePlayer,
 * toggleCameraMode), the Driving System (setupVehicleCollisions,
 * createPlayerCar, enterExitVehicle, updateDriving, createHUD, createMinimap),
 * and the Cinematic & Director Suite (createCinematicMode, createCameraPaths,
 * createPhotoMode, createWeather, createRecordingTools).
 */
export function NeonCoastCanvas() {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Detect software WebGL (SwiftShader / llvmpipe) for GPU fence frame pacing
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // 2. Initialize Scene, Camera, and Realistic WebGLRenderer (setupRenderer)
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.25, 900);
    camera.position.set(72, 34, 96);

    const rendererBundle = setupRenderer(
      container,
      width,
      height,
      DEFAULT_MOOD_SETTINGS.qualityPreset
    );
    const { renderer } = rendererBundle;

    // 3. Initialize Realistic Golden-Hour Sun & Cool-Blue Shadow Lighting (setupLighting)
    const initialPresetSpec =
      QUALITY_PRESET_SPECS[DEFAULT_MOOD_SETTINGS.qualityPreset];
    const lightingBundle = setupLighting(
      scene,
      initialPresetSpec.shadowMapSize
    );

    // 4. Initialize Image-Based Lighting from CC0 Poly Haven Golden-Hour HDRI
    // with Procedural Physical Sky Fallback (setupEnvironment)
    const environmentBundle = setupEnvironment(renderer, scene, lightingBundle);

    // 5. Orbit-style Camera Controls (active when cameraMode === 'fly')
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(-18, 10, -8);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.rotateSpeed = 0.75;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.8;
    controls.maxPolarAngle = Math.PI / 2 - 0.04; // Prevent clipping below ocean/ground
    controls.minDistance = 16;
    controls.maxDistance = 320;
    // Disabled on load because Walk mode ('first-person') is default
    controls.enabled = false;

    // 6. Generate Procedural City Layout & Modular Scene Subsystems
    const layout = generateCityLayout(1986);
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const oceanBundle = createOcean(scene, layout);
    const cityBundle = createCity(scene, layout, maxAnisotropy);

    // Add realistic 25% Neon Sign & Window layer + PBR Materials, Facade Textures & Road Details
    const neonBundle = createNeon(scene, layout);
    const pbrBundle = createPBRMaterials(scene, layout, maxAnisotropy);
    const facadeBundle = createFacadeTextures(scene, layout, pbrBundle);
    const roadDetailsBundle = createRoadDetails(scene, layout, pbrBundle);

    const postBundle = setupPostProcessing(
      renderer,
      scene,
      camera,
      width,
      height,
      DEFAULT_MOOD_SETTINGS.bloomStrength
    );

    // Append single-pass Film Effects shader to the existing EffectComposer chain
    const filmEffectsBundle = setupFilmEffects(
      postBundle.composer,
      width,
      height
    );

    // Add Life Layer functions (createTraffic, createPalmTrees, createStreetLights, createPedestrians, createBoats, createAmbientLife)
    const trafficBundle = createTraffic(scene, layout);
    const palmTreesBundle = createPalmTrees(scene, layout);
    const streetLightsBundle = createStreetLights(scene, layout);
    const pedestriansBundle = createPedestrians(scene, layout);
    const boatsBundle = createBoats(scene, layout);
    const ambientLifeBundle = createAmbientLife(scene, layout);

    // Add Weather Subsystem (createWeather)
    const weatherBundle = createWeather(scene);

    // Add Player Controller functions (setupCollisions, createPlayer, updatePlayer, toggleCameraMode)
    const collisions = setupCollisions(layout);
    const player = createPlayer(scene, layout, collisions);

    // Fit directional light shadow camera tightly around player on initial frame
    lightingBundle.updateShadowCamera(player.position);

    // Add Driving System functions (setupVehicleCollisions, createPlayerCar, enterExitVehicle, updateDriving, createHUD, createMinimap)
    const vehicleCollisions = setupVehicleCollisions(layout);
    const drivingState = createPlayerCar(scene, layout, vehicleCollisions);
    const hudBundle = createHUD(container);
    const minimapBundle = createMinimap(container, layout);
    drivingState.onEnterVehicleCallback = () => {
      hudBundle.triggerDrivingHint();
    };

    // Add Weapon System functions (createWeaponAudio, createCrosshair, createAmmoHUD, createHitEffects, createWeaponSystem, updateWeapons)
    const weaponAudioBundle = createWeaponAudio(
      DEFAULT_MOOD_SETTINGS.masterVolume
    );
    const crosshairBundle = createCrosshair(container);
    const ammoHUDBundle = createAmmoHUD(container);
    const hitEffectsBundle = createHitEffects(scene);
    const weaponSystemBundle = createWeaponSystem(
      scene,
      camera,
      layout,
      collisions
    );

    // Add Cover, Player Health & Armor, Enemy Animations, and Rival Gang Enemies
    // (createCover, createPlayerHealth, createEnemyAnimations, createEnemies, updateEnemyAI)
    const coverBundle = createCover(scene, layout, collisions);
    const playerHealthBundle = createPlayerHealth(
      container,
      scene,
      layout,
      collisions
    );
    const enemyAnimationsBundle = createEnemyAnimations();
    const enemiesBundle = createEnemies(
      scene,
      layout,
      collisions,
      enemyAnimationsBundle
    );
    enemiesBundle.setDifficulty(DEFAULT_MOOD_SETTINGS.difficulty);
    enemiesBundle.setEnabled(DEFAULT_MOOD_SETTINGS.enemiesEnabled);

    // Add Heat System (createHeatHUD, createHeatSystem, updateHeat, spawnPatrols)
    const heatHUDBundle = createHeatHUD(container);
    const heatSystemBundle = createHeatSystem(
      scene,
      layout,
      collisions,
      enemyAnimationsBundle
    );
    heatSystemBundle.setEnabled(DEFAULT_MOOD_SETTINGS.heatEnabled);

    const raycastTargets: THREE.Object3D[] = [];
    const _vehicleCentersPool: Array<{ x: number; y: number; z: number }> = [];
    const _trafficPoseTmp = { x: 0, z: 0, rotationY: 0, speedMultiplier: 1 };
    const getVehicleCenters = () => {
      const trafficCount = trafficBundle.getActiveCarCount();
      const drivableCount = drivingState.cars.length;
      const patrolCarCenters = heatSystemBundle.getPatrolCarCenters();
      const patrolCount = patrolCarCenters.length;
      const total = trafficCount + drivableCount + patrolCount;
      while (_vehicleCentersPool.length < total) {
        _vehicleCentersPool.push({ x: 0, y: 0, z: 0 });
      }
      _vehicleCentersPool.length = total;
      for (let i = 0; i < trafficCount; i++) {
        trafficBundle.getCarPose(i, _trafficPoseTmp);
        _vehicleCentersPool[i].x = _trafficPoseTmp.x;
        _vehicleCentersPool[i].y = 0.03;
        _vehicleCentersPool[i].z = _trafficPoseTmp.z;
      }
      for (let j = 0; j < drivableCount; j++) {
        const c = drivingState.cars[j];
        _vehicleCentersPool[trafficCount + j].x = c.x;
        _vehicleCentersPool[trafficCount + j].y = c.y;
        _vehicleCentersPool[trafficCount + j].z = c.z;
      }
      for (let k = 0; k < patrolCount; k++) {
        const pc = patrolCarCenters[k];
        const idx = trafficCount + drivableCount + k;
        _vehicleCentersPool[idx].x = pc.x;
        _vehicleCentersPool[idx].y = pc.y;
        _vehicleCentersPool[idx].z = pc.z;
      }
      return _vehicleCentersPool;
    };

    const _combinedHitTargets: Array<{
      id: number;
      x: number;
      y: number;
      z: number;
      height: number;
      radius: number;
    }> = [];
    const getCombinedHitTargets = () => {
      const gangTargets = enemiesBundle.getHitTargets();
      const heatTargets = heatSystemBundle.getHitTargets();
      const total = gangTargets.length + heatTargets.length;
      _combinedHitTargets.length = total;
      for (let i = 0; i < gangTargets.length; i++) {
        _combinedHitTargets[i] = gangTargets[i];
      }
      for (let j = 0; j < heatTargets.length; j++) {
        _combinedHitTargets[gangTargets.length + j] = heatTargets[j];
      }
      return _combinedHitTargets;
    };

    const handleEnemyOrHeatUnitHit = (
      enemyId: number,
      baseDamage: number,
      isHeadshot: boolean,
      ax: number,
      az: number
    ) => {
      if (enemyId >= 200) {
        heatSystemBundle.applyDamageToHeatUnit(
          enemyId,
          baseDamage,
          isHeadshot
        );
      } else {
        const res = enemiesBundle.applyDamageToEnemy(
          enemyId,
          baseDamage,
          isHeadshot,
          ax,
          az
        );
        if (res.killed) {
          heatSystemBundle.addHeatFromEnemyDefeat();
        } else if (res.appliedDamage > 0) {
          heatSystemBundle.addHeatFromEnemyHit();
        }
      }
    };

    const handlePlayerShotFired = (ox: number, oz: number) => {
      enemiesBundle.notifyPlayerShot(ox, oz);
      const panicked = pedestriansBundle.triggerPanicNear(ox, oz, 28);
      if (panicked > 0) {
        heatSystemBundle.addHeatFromShotNearPedestrians(panicked);
      }
    };

    const handleVehicleShotHit = () => {
      heatSystemBundle.addHeatFromTrafficHit(1.0);
    };

    // Track current mood & quality parameters
    let currentTimeOfDay = DEFAULT_MOOD_SETTINGS.timeOfDay;
    let currentNeonIntensity = DEFAULT_MOOD_SETTINGS.neonIntensity;
    let currentBaseFogDensity = DEFAULT_MOOD_SETTINGS.fogDensity;
    let currentQualityPreset: QualityPreset =
      DEFAULT_MOOD_SETTINGS.qualityPreset;

    const applyLightingAndNeon = () => {
      const effectiveNeon = currentNeonIntensity * weatherBundle.wetNeonBoost;
      lightingBundle.setTimeOfDay(currentTimeOfDay, effectiveNeon);
      environmentBundle.updateSunPosition(
        lightingBundle.sunDirection,
        currentTimeOfDay
      );
      neonBundle.setNeonIntensity(effectiveNeon, currentTimeOfDay);
      facadeBundle.setTimeOfDay(currentTimeOfDay);
      streetLightsBundle.setTimeOfDay(currentTimeOfDay, effectiveNeon);
      boatsBundle.setTimeOfDay(currentTimeOfDay);
    };

    applyLightingAndNeon();

    const applyPresetToPipeline = (preset: QualityPreset, bloomVal: number) => {
      currentQualityPreset = preset;
      const curW = container.clientWidth || window.innerWidth;
      const curH = container.clientHeight || window.innerHeight;
      const spec = rendererBundle.applyQualityPreset(preset, curW, curH);
      lightingBundle.setShadowMapSize(spec.shadowMapSize);
      environmentBundle.setEnvMapIntensity(spec.envMapIntensity);
      postBundle.setBloomStrength(spec.bloomEnabled ? bloomVal : 0);
      filmEffectsBundle.updateSettings({ enabled: spec.filmEffectsEnabled });
      postBundle.setSize(curW, curH);
      filmEffectsBundle.setSize(curW, curH);

      document.body.setAttribute('data-quality-preset', preset);
      document.body.setAttribute(
        'data-shadow-map-size',
        String(spec.shadowMapSize)
      );
    };

    // Add Camera Paths, Cinematic Mode, and Photo Mode
    const cameraPaths = createCameraPaths(layout);

    let recordingToolsBundleRef: ReturnType<typeof createRecordingTools> | null =
      null;
    const pressedKeys = new Set<string>();

    let lastSyncTime = performance.now();
    const _syncCamPos = new THREE.Vector3();

    const syncPlayerAttributes = () => {
      const nowSync = performance.now();
      const syncDelta = Math.min(
        1.0,
        Math.max(0.001, (nowSync - lastSyncTime) / 1000)
      );
      lastSyncTime = nowSync;

      const activeMode = drivingState.isDriving
        ? drivingState.driveCameraMode
        : player.cameraMode;
      document.body.setAttribute('data-camera-mode', activeMode);
      document.body.setAttribute(
        'data-is-driving',
        String(drivingState.isDriving)
      );
      document.body.setAttribute(
        'data-can-enter-car',
        String(drivingState.canEnterVehicle)
      );
      document.body.setAttribute(
        'data-speed-kmh',
        String(drivingState.speedKmh)
      );
      document.body.setAttribute(
        'data-head-bob',
        String(player.headBobEnabled)
      );
      document.body.setAttribute(
        'data-hud-enabled',
        String(drivingState.hudEnabled)
      );
      document.body.setAttribute(
        'data-drift-assist',
        String(drivingState.driftAssistEnabled)
      );
      document.body.setAttribute(
        'data-nitro-enabled',
        String(drivingState.nitroEnabled)
      );
      document.body.setAttribute(
        'data-cinematic-mode',
        String(cinematicBundle.isActive)
      );
      document.body.setAttribute(
        'data-cinematic-preset',
        String(cinematicBundle.activePreset)
      );
      document.body.setAttribute(
        'data-auto-sequence',
        String(cinematicBundle.isAutoSequence)
      );
      document.body.setAttribute(
        'data-photo-mode',
        String(photoModeBundle.isActive)
      );
      document.body.setAttribute('data-weather', weatherBundle.mode);
      document.body.setAttribute(
        'data-color-grade',
        filmEffectsBundle.settings.colorGrade
      );
      document.body.setAttribute('data-quality-preset', currentQualityPreset);
      document.body.setAttribute(
        'data-shadow-map-size',
        String(QUALITY_PRESET_SPECS[currentQualityPreset].shadowMapSize)
      );
      document.body.setAttribute(
        'data-exposure',
        renderer.toneMappingExposure.toFixed(2)
      );
      document.body.setAttribute(
        'data-player-x',
        player.position.x.toFixed(2)
      );
      document.body.setAttribute(
        'data-player-y',
        player.position.y.toFixed(2)
      );
      document.body.setAttribute(
        'data-player-z',
        player.position.z.toFixed(2)
      );

      updateWeapons(
        weaponSystemBundle,
        hitEffectsBundle,
        crosshairBundle,
        ammoHUDBundle,
        weaponAudioBundle,
        {
          delta: syncDelta,
          camera,
          player,
          collisions,
          pressedKeys,
          isDriving: drivingState.isDriving,
          isCinematic: cinematicBundle.isActive,
          isPhotoMode: photoModeBundle.isActive,
          hudEnabled: drivingState.hudEnabled,
          raycastTargets,
          pedestrianCenterGetter: () => pedestriansBundle.getActivePositions(),
          vehicleCenterGetter: getVehicleCenters,
          enemyHitTargetGetter: getCombinedHitTargets,
          coverBoxGetter: () => coverBundle.coverBoxes,
          onEnemyHit: handleEnemyOrHeatUnitHit,
          onPlayerShotFired: handlePlayerShotFired,
          onVehicleHit: handleVehicleShotHit,
          playerIsDead: playerHealthBundle.getState().isDead,
        }
      );

      camera.getWorldPosition(_syncCamPos);
      const activeCarSync = drivingState.cars[drivingState.activeCarIndex];
      updateHeat(heatSystemBundle, {
        delta: syncDelta,
        playerX: drivingState.isDriving ? activeCarSync.x : player.position.x,
        playerY: drivingState.isDriving
          ? activeCarSync.y + 1.0
          : player.position.y,
        playerZ: drivingState.isDriving ? activeCarSync.z : player.position.z,
        playerYaw: drivingState.isDriving ? activeCarSync.yaw : player.yaw,
        isDriving: drivingState.isDriving,
        activeCarIndex: drivingState.activeCarIndex,
        playerIsDead: playerHealthBundle.getState().isDead,
        isCinematic: cinematicBundle.isActive,
        isPhotoMode: photoModeBundle.isActive,
        hudEnabled: drivingState.hudEnabled,
        difficulty: enemiesBundle.getDifficulty(),
        masterVolume: weaponAudioBundle.getMasterVolume(),
        cameraPos: _syncCamPos,
        collisions,
        vehicleCollisions,
        cover: coverBundle,
        playerHealth: playerHealthBundle,
        hitEffects: hitEffectsBundle,
        weaponAudio: weaponAudioBundle,
        heatHUD: heatHUDBundle,
        vehicles: getVehicleCenters(),
      });

      const curWeaponSpec = weaponSystemBundle.getCurrentWeaponSpec();
      const curAmmo = weaponSystemBundle.getAmmoState();
      document.body.setAttribute('data-weapon', curWeaponSpec.id);
      document.body.setAttribute('data-weapon-name', curWeaponSpec.name);
      document.body.setAttribute('data-ammo-mag', String(curAmmo.magazine));
      document.body.setAttribute('data-ammo-reserve', String(curAmmo.reserve));
      document.body.setAttribute(
        'data-weapon-holstered',
        String(weaponSystemBundle.isHolstered())
      );
      document.body.setAttribute(
        'data-weapon-reloading',
        String(weaponSystemBundle.isReloading())
      );
      document.body.setAttribute(
        'data-weapon-ads',
        String(weaponSystemBundle.isAimingDownSights())
      );
      document.body.setAttribute(
        'data-shots-fired',
        String(weaponSystemBundle.getTotalShotsFired())
      );

      const hState = playerHealthBundle.getState();
      document.body.setAttribute(
        'data-player-health',
        String(Math.round(hState.health))
      );
      document.body.setAttribute(
        'data-player-armor',
        String(Math.round(hState.armor))
      );
      document.body.setAttribute('data-player-dead', String(hState.isDead));
      document.body.setAttribute(
        'data-player-respawns',
        String(hState.respawnCount)
      );
      document.body.setAttribute(
        'data-enemies-enabled',
        String(enemiesBundle.isEnabled())
      );
      document.body.setAttribute(
        'data-difficulty',
        enemiesBundle.getDifficulty()
      );
      document.body.setAttribute(
        'data-enemies-alive',
        String(enemiesBundle.getAliveCount())
      );
      document.body.setAttribute(
        'data-enemies-defeated',
        String(enemiesBundle.getDefeatedCount())
      );
      document.body.setAttribute(
        'data-heat-enabled',
        String(heatSystemBundle.isEnabled())
      );
      document.body.setAttribute(
        'data-heat-stars',
        String(heatSystemBundle.getStars())
      );
      document.body.setAttribute(
        'data-heat-score',
        String(Math.round(heatSystemBundle.getHeatScore()))
      );
      document.body.setAttribute(
        'data-heat-chasers',
        String(heatSystemBundle.getActiveChaserCount())
      );
      document.body.setAttribute(
        'data-heat-cars',
        String(heatSystemBundle.getActivePatrolCarCount())
      );
      document.body.setAttribute(
        'data-heat-cooling',
        String(heatSystemBundle.isCoolingDown())
      );
      document.body.setAttribute(
        'data-pedestrians-panicking',
        String(pedestriansBundle.getPanickingCount())
      );
    };

    const cinematicBundle = createCinematicMode(
      container,
      cameraPaths,
      (isActive, preset, isAuto) => {
        if (recordingToolsBundleRef) {
          recordingToolsBundleRef.syncPresetUI(preset, isAuto);
        }
        if (!isActive) {
          camera.fov = 50;
          camera.updateProjectionMatrix();
          controls.enabled =
            (drivingState.isDriving &&
              drivingState.driveCameraMode === 'fly') ||
            (!drivingState.isDriving && player.cameraMode === 'fly');
        } else {
          controls.enabled = false;
          weaponSystemBundle.setTriggerHeld(false);
          weaponSystemBundle.setAimDownSights(false);
        }
        syncPlayerAttributes();
      }
    );

    const photoModeBundle = createPhotoMode(
      container,
      camera,
      {
        onSettingsChange: (photoSettings) => {
          renderer.toneMappingExposure = photoSettings.exposure;
          currentTimeOfDay = photoSettings.timeOfDay;
          applyLightingAndNeon();
          filmEffectsBundle.updateSettings({
            dofStrength: photoSettings.dofStrength,
            focusDistance: photoSettings.focusDistance,
          });
          if (recordingToolsBundleRef) {
            recordingToolsBundleRef.syncFilmEffectsUI({
              dofStrength: photoSettings.dofStrength,
              focusDistance: photoSettings.focusDistance,
            });
          }
          document.body.setAttribute(
            'data-time-of-day',
            currentTimeOfDay.toFixed(2)
          );
          document.body.setAttribute(
            'data-exposure',
            photoSettings.exposure.toFixed(2)
          );
          syncPlayerAttributes();
        },
        onSaveScreenshot: () => {
          postBundle.render();
          try {
            const dataUrl = renderer.domElement.toDataURL('image/png');
            const link = document.createElement('a');
            link.download = 'neon-coast-photo.png';
            link.href = dataUrl;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            document.body.setAttribute('data-screenshot-saved', 'true');
          } catch {
            document.body.setAttribute('data-screenshot-saved', 'error');
          }
        },
        onTogglePhotoMode: (isActive) => {
          if (isActive) {
            controls.enabled = false;
            weaponSystemBundle.setTriggerHeld(false);
            weaponSystemBundle.setAimDownSights(false);
            photoModeBundle.syncFromCameraAndMood(
              camera.fov,
              currentTimeOfDay,
              filmEffectsBundle.settings.dofStrength,
              filmEffectsBundle.settings.focusDistance,
              renderer.toneMappingExposure
            );
          } else {
            camera.fov = 50;
            camera.updateProjectionMatrix();
            controls.enabled =
              (drivingState.isDriving &&
                drivingState.driveCameraMode === 'fly') ||
              (!drivingState.isDriving && player.cameraMode === 'fly');
          }
          syncPlayerAttributes();
        },
      },
      DEFAULT_MOOD_SETTINGS.timeOfDay
    );

    const controlsBundle = createControls(
      container,
      {
        onChange: (settings) => {
          if (settings.qualityPreset !== currentQualityPreset) {
            applyPresetToPipeline(
              settings.qualityPreset,
              settings.bloomStrength
            );
          } else {
            const spec = QUALITY_PRESET_SPECS[currentQualityPreset];
            postBundle.setBloomStrength(
              spec.bloomEnabled ? settings.bloomStrength : 0
            );
          }

          currentBaseFogDensity = settings.fogDensity;
          lightingBundle.setFogDensity(currentBaseFogDensity);
          currentTimeOfDay = settings.timeOfDay;
          currentNeonIntensity = settings.neonIntensity;
          applyLightingAndNeon();
          trafficBundle.setTrafficDensity(settings.trafficDensity);
          pedestriansBundle.setVisible(settings.pedestriansEnabled);
          boatsBundle.setVisible(settings.boatsEnabled);
          player.headBobEnabled = settings.headBobEnabled;
          drivingState.hudEnabled = settings.hudEnabled;
          drivingState.driftAssistEnabled = settings.driftAssistEnabled;
          drivingState.nitroEnabled = settings.nitroEnabled;
          weaponSystemBundle.setInfiniteAmmo(settings.infiniteAmmo);
          weaponSystemBundle.setRecoilStrength(settings.recoilStrength);
          weaponSystemBundle.setAimAssist(settings.aimAssist);
          weaponAudioBundle.setMasterVolume(settings.masterVolume);
          enemiesBundle.setDifficulty(settings.difficulty);
          enemiesBundle.setEnabled(settings.enemiesEnabled);
          heatSystemBundle.setEnabled(settings.heatEnabled);

          hudBundle.update(drivingState);
          minimapBundle.update(player, drivingState);

          document.body.setAttribute(
            'data-time-of-day',
            settings.timeOfDay.toFixed(2)
          );
          document.body.setAttribute(
            'data-bloom-strength',
            settings.bloomStrength.toFixed(2)
          );
          document.body.setAttribute(
            'data-neon-intensity',
            settings.neonIntensity.toFixed(2)
          );
          document.body.setAttribute(
            'data-traffic-density',
            settings.trafficDensity.toFixed(2)
          );
          document.body.setAttribute(
            'data-pedestrians',
            String(settings.pedestriansEnabled)
          );
          document.body.setAttribute(
            'data-boats',
            String(settings.boatsEnabled)
          );
          document.body.setAttribute(
            'data-infinite-ammo',
            String(settings.infiniteAmmo)
          );
          document.body.setAttribute(
            'data-aim-assist',
            String(settings.aimAssist)
          );
          document.body.setAttribute(
            'data-recoil-strength',
            settings.recoilStrength.toFixed(2)
          );
          document.body.setAttribute(
            'data-master-volume',
            settings.masterVolume.toFixed(2)
          );
          document.body.setAttribute(
            'data-difficulty',
            settings.difficulty
          );
          document.body.setAttribute(
            'data-enemies-enabled',
            String(settings.enemiesEnabled)
          );
          document.body.setAttribute(
            'data-heat-enabled',
            String(settings.heatEnabled)
          );
          syncPlayerAttributes();
        },
        onCameraModeCycle: () => {
          if (cinematicBundle.isActive) {
            cinematicBundle.toggle(false);
          }
          if (drivingState.isDriving) {
            const newMode = cycleDrivingCameraMode(
              drivingState,
              camera,
              controls,
              'cycle-c'
            );
            controlsBundle.setCameraMode(newMode);
          } else {
            const newMode = toggleCameraMode(
              player,
              camera,
              controls,
              'cycle-c'
            );
            controlsBundle.setCameraMode(newMode);
          }
          syncPlayerAttributes();
        },
      },
      DEFAULT_MOOD_SETTINGS
    );

    const recordingToolsBundle = createRecordingTools(
      container,
      controlsBundle.element,
      {
        onToggleCinematicMode: () => {
          if (photoModeBundle.isActive) {
            photoModeBundle.toggle(false);
          }
          cinematicBundle.toggle();
        },
        onSelectPreset: (preset) => {
          if (photoModeBundle.isActive) {
            photoModeBundle.toggle(false);
          }
          cinematicBundle.selectPreset(preset);
          recordingToolsBundle.syncPresetUI(preset, false);
          syncPlayerAttributes();
        },
        onStartAutoSequence: () => {
          if (photoModeBundle.isActive) {
            photoModeBundle.toggle(false);
          }
          cinematicBundle.startAutoSequence();
        },
        onCameraSpeedChange: (speed) => {
          cameraPaths.setCameraSpeed(speed);
          document.body.setAttribute('data-camera-speed', speed.toFixed(1));
        },
        onTogglePhotoMode: () => {
          if (cinematicBundle.isActive) {
            cinematicBundle.toggle(false);
          }
          photoModeBundle.toggle();
        },
        onFilmEffectsChange: (filmSettings) => {
          filmEffectsBundle.updateSettings(filmSettings);
          syncPlayerAttributes();
        },
        onWeatherChange: (weatherMode) => {
          weatherBundle.setWeatherMode(weatherMode);
          applyLightingAndNeon();
          syncPlayerAttributes();
        },
        onHighQualityChange: (highQuality) => {
          const targetPreset: QualityPreset = highQuality ? 'ultra' : 'high';
          controlsBundle.setQualityPreset(targetPreset);
          applyPresetToPipeline(
            targetPreset,
            controlsBundle.getSettings().bloomStrength
          );
          document.body.setAttribute('data-high-quality', String(highQuality));
          syncPlayerAttributes();
        },
        onFrame16x9Change: (locked) => {
          document.body.setAttribute('data-frame-16x9', String(locked));
        },
      }
    );
    recordingToolsBundleRef = recordingToolsBundle;

    // Keyboard & Pointer Lock Mouse Look Handlers
    let isPointerDragging = false;

    const isWalkWeaponActive = () =>
      !cinematicBundle.isActive &&
      !photoModeBundle.isActive &&
      !drivingState.isDriving &&
      player.cameraMode !== 'fly';

    const onKeyDown = (e: KeyboardEvent) => {
      pressedKeys.add(e.code);

      if (e.code === 'Tab' && !e.repeat) {
        e.preventDefault();
        if (photoModeBundle.isActive) {
          photoModeBundle.toggle(false);
        }
        cinematicBundle.toggle();
        return;
      }

      if (e.code === 'KeyP' && !e.repeat) {
        if (cinematicBundle.isActive) {
          cinematicBundle.toggle(false);
        }
        photoModeBundle.toggle();
        return;
      }

      // Keys 1-4: Switch Weapons in Walk Mode, or select Cinematic Presets 1-6 when Cinematic Mode is active
      if (
        !e.repeat &&
        (e.code === 'Digit1' ||
          e.code === 'Digit2' ||
          e.code === 'Digit3' ||
          e.code === 'Digit4')
      ) {
        const slotNum = parseInt(e.code.replace('Digit', ''), 10);
        if (cinematicBundle.isActive) {
          const presetNum = slotNum as CinematicPresetId;
          cinematicBundle.selectPreset(presetNum);
          recordingToolsBundle.syncPresetUI(presetNum, false);
        } else if (isWalkWeaponActive()) {
          weaponSystemBundle.switchWeapon(slotNum);
        }
        syncPlayerAttributes();
        return;
      }

      if (
        !e.repeat &&
        (e.code === 'Digit5' || e.code === 'Digit6')
      ) {
        const presetNum = parseInt(
          e.code.replace('Digit', ''),
          10
        ) as CinematicPresetId;
        cinematicBundle.selectPreset(presetNum);
        recordingToolsBundle.syncPresetUI(presetNum, false);
        syncPlayerAttributes();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
      }

      if (photoModeBundle.isActive || cinematicBundle.isActive) {
        return;
      }

      if (e.code === 'KeyR' && !e.repeat && isWalkWeaponActive()) {
        weaponSystemBundle.startReload();
        syncPlayerAttributes();
        return;
      }

      if (e.code === 'KeyH' && !e.repeat && isWalkWeaponActive()) {
        weaponSystemBundle.toggleHolster();
        syncPlayerAttributes();
        return;
      }

      if (e.code === 'KeyF' && !e.repeat) {
        const toggled = enterExitVehicle(
          drivingState,
          player,
          camera,
          controls,
          collisions
        );
        if (toggled) {
          if (drivingState.isDriving) {
            weaponSystemBundle.setTriggerHeld(false);
            weaponSystemBundle.setAimDownSights(false);
            camera.fov = 50;
            camera.updateProjectionMatrix();
            heatSystemBundle.notifyPlayerChangedCar(
              drivingState.activeCarIndex
            );
          }
          controlsBundle.setCameraMode(
            drivingState.isDriving
              ? drivingState.driveCameraMode
              : player.cameraMode
          );
          hudBundle.update(drivingState);
          minimapBundle.update(player, drivingState);
          syncPlayerAttributes();
        }
      } else if (e.code === 'KeyC' && !e.repeat) {
        if (drivingState.isDriving) {
          const newMode = cycleDrivingCameraMode(
            drivingState,
            camera,
            controls,
            'cycle-c'
          );
          controlsBundle.setCameraMode(newMode);
        } else {
          const newMode = toggleCameraMode(
            player,
            camera,
            controls,
            'cycle-c'
          );
          controlsBundle.setCameraMode(newMode);
        }
        syncPlayerAttributes();
      } else if (e.code === 'KeyV' && !e.repeat) {
        if (drivingState.isDriving) {
          const newMode = cycleDrivingCameraMode(
            drivingState,
            camera,
            controls,
            'quick-v'
          );
          controlsBundle.setCameraMode(newMode);
        } else {
          const newMode = toggleCameraMode(
            player,
            camera,
            controls,
            'quick-v'
          );
          controlsBundle.setCameraMode(newMode);
        }
        syncPlayerAttributes();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      pressedKeys.delete(e.code);
    };

    const onCanvasClick = () => {
      if (
        !cinematicBundle.isActive &&
        !photoModeBundle.isActive &&
        player.cameraMode !== 'fly' &&
        document.pointerLockElement !== renderer.domElement
      ) {
        try {
          const req = renderer.domElement.requestPointerLock?.() as
            | Promise<void>
            | undefined;
          if (req && typeof req.catch === 'function') {
            req.catch(() => {});
          }
        } catch {
          // Pointer lock may be restricted in headless automation; drag fallback still works
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.target !== renderer.domElement) return;
      if (e.button === 0) {
        isPointerDragging = true;
        if (isWalkWeaponActive()) {
          weaponSystemBundle.setTriggerHeld(true);
          syncPlayerAttributes();
        }
      } else if (e.button === 2) {
        if (isWalkWeaponActive()) {
          weaponSystemBundle.setAimDownSights(true);
          syncPlayerAttributes();
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        isPointerDragging = false;
        weaponSystemBundle.setTriggerHeld(false);
      } else if (e.button === 2) {
        weaponSystemBundle.setAimDownSights(false);
        syncPlayerAttributes();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!isWalkWeaponActive()) return;
      if (Math.abs(e.deltaY) < 1) return;
      weaponSystemBundle.cycleWeapon(e.deltaY > 0 ? 1 : -1);
      syncPlayerAttributes();
    };

    const onMouseMove = (e: MouseEvent) => {
      const isLocked = document.pointerLockElement === renderer.domElement;
      if (!isLocked && !isPointerDragging) return;

      if (photoModeBundle.isActive) {
        photoModeBundle.onMouseLook(e.movementX, e.movementY);
        return;
      }

      if (
        cinematicBundle.isActive ||
        drivingState.isDriving ||
        player.cameraMode === 'fly'
      ) {
        return;
      }

      const sensitivity = weaponSystemBundle.isAimingDownSights()
        ? 0.0014
        : 0.0023;
      player.yaw -= e.movementX * sensitivity;
      player.pitch = Math.max(
        -1.25,
        Math.min(1.25, player.pitch - e.movementY * sensitivity)
      );
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    renderer.domElement.addEventListener('click', onCanvasClick);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: true });

    // Position initial 1st-person camera at player eye height & evaluate initial car proximity
    updatePlayer(player, camera, collisions, pressedKeys, 0.016);
    updateDriving(
      drivingState,
      player,
      camera,
      controls,
      vehicleCollisions,
      pressedKeys,
      0.016
    );
    updateWeapons(
      weaponSystemBundle,
      hitEffectsBundle,
      crosshairBundle,
      ammoHUDBundle,
      weaponAudioBundle,
      {
        player,
        camera,
        collisions,
        raycastTargets,
        pressedKeys,
        isDriving: drivingState.isDriving,
        isCinematic: cinematicBundle.isActive,
        isPhotoMode: photoModeBundle.isActive,
        hudEnabled: drivingState.hudEnabled,
        delta: 0.016,
      }
    );
    hudBundle.update(drivingState);
    minimapBundle.update(player, drivingState);

    // Expose scene statistics on document.body for verification
    document.body.setAttribute('data-state', 'ready');
    document.body.setAttribute(
      'data-buildings',
      String(layout.buildings.length)
    );
    document.body.setAttribute(
      'data-time-of-day',
      DEFAULT_MOOD_SETTINGS.timeOfDay.toFixed(2)
    );
    document.body.setAttribute(
      'data-bloom-strength',
      DEFAULT_MOOD_SETTINGS.bloomStrength.toFixed(2)
    );
    document.body.setAttribute(
      'data-neon-intensity',
      DEFAULT_MOOD_SETTINGS.neonIntensity.toFixed(2)
    );
    document.body.setAttribute(
      'data-traffic-density',
      DEFAULT_MOOD_SETTINGS.trafficDensity.toFixed(2)
    );
    document.body.setAttribute(
      'data-pedestrians',
      String(DEFAULT_MOOD_SETTINGS.pedestriansEnabled)
    );
    document.body.setAttribute(
      'data-boats',
      String(DEFAULT_MOOD_SETTINGS.boatsEnabled)
    );
    document.body.setAttribute(
      'data-infinite-ammo',
      String(DEFAULT_MOOD_SETTINGS.infiniteAmmo)
    );
    document.body.setAttribute(
      'data-aim-assist',
      String(DEFAULT_MOOD_SETTINGS.aimAssist)
    );
    document.body.setAttribute(
      'data-recoil-strength',
      DEFAULT_MOOD_SETTINGS.recoilStrength.toFixed(2)
    );
    document.body.setAttribute(
      'data-master-volume',
      DEFAULT_MOOD_SETTINGS.masterVolume.toFixed(2)
    );
    document.body.setAttribute(
      'data-difficulty',
      DEFAULT_MOOD_SETTINGS.difficulty
    );
    document.body.setAttribute(
      'data-enemies-enabled',
      String(DEFAULT_MOOD_SETTINGS.enemiesEnabled)
    );
    document.body.setAttribute(
      'data-heat-enabled',
      String(DEFAULT_MOOD_SETTINGS.heatEnabled)
    );

    const _camWorldPos = new THREE.Vector3();
    const _camWorldFwd = new THREE.Vector3();

    playerHealthBundle.update(
      0.016,
      player,
      drivingState.hudEnabled,
      cinematicBundle.isActive,
      photoModeBundle.isActive,
      () => {
        if (drivingState.isDriving) {
          enterExitVehicle(
            drivingState,
            player,
            camera,
            controls,
            collisions
          );
        }
        weaponSystemBundle.setTriggerHeld(false);
        weaponSystemBundle.setAimDownSights(false);
        weaponSystemBundle.refillAllAmmo();
        coverBundle.resetAllReservations();
        enemiesBundle.resetAllEnemies();
        heatSystemBundle.resetHeat();
        updatePlayer(player, camera, collisions, pressedKeys, 0.016);
      },
      () => {
        weaponSystemBundle.refillAllAmmo();
        weaponAudioBundle.playAmmoPickup();
      }
    );

    camera.getWorldPosition(_camWorldPos);
    camera.getWorldDirection(_camWorldFwd);
    updateHeat(heatSystemBundle, {
      delta: 0.016,
      playerX: player.position.x,
      playerY: player.position.y,
      playerZ: player.position.z,
      playerYaw: player.yaw,
      isDriving: drivingState.isDriving,
      activeCarIndex: drivingState.activeCarIndex,
      playerIsDead: playerHealthBundle.getState().isDead,
      isCinematic: cinematicBundle.isActive,
      isPhotoMode: photoModeBundle.isActive,
      hudEnabled: drivingState.hudEnabled,
      difficulty: enemiesBundle.getDifficulty(),
      masterVolume: weaponAudioBundle.getMasterVolume(),
      cameraPos: _camWorldPos,
      collisions,
      vehicleCollisions,
      cover: coverBundle,
      playerHealth: playerHealthBundle,
      hitEffects: hitEffectsBundle,
      weaponAudio: weaponAudioBundle,
      heatHUD: heatHUDBundle,
      vehicles: getVehicleCenters(),
    });

    syncPlayerAttributes();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    } else {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
    }

    // 7. Animation Loop with Software-WebGL Fence Pacing
    const startTime = performance.now();
    let lastFrameTime = startTime;
    let worldElapsedTime = 0;
    let frameId = 0;
    let renderedFrameCount = 0;
    let disposed = false;

    const _forward = new THREE.Vector3();
    const _right = new THREE.Vector3();
    const _move = new THREE.Vector3();
    const _activeCarPos = { x: 0, y: 0, z: 0, yaw: 0 };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        renderedFrameCount += 1;
        document.body.setAttribute('data-frame-count', String(renderedFrameCount));
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          renderedFrameCount += 1;
          document.body.setAttribute('data-frame-count', String(renderedFrameCount));
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      if (isSoftwareGl && renderedFrameCount % 6 === 0) {
        renderer.shadowMap.needsUpdate = true;
      }

      const now = performance.now();
      const delta = Math.min((now - lastFrameTime) / 1000, 0.1);
      lastFrameTime = now;

      const activeCar = drivingState.cars[drivingState.activeCarIndex];
      _activeCarPos.x = activeCar.x;
      _activeCarPos.y = activeCar.y;
      _activeCarPos.z = activeCar.z;
      _activeCarPos.yaw = activeCar.yaw;

      if (photoModeBundle.isActive) {
        // Photo Mode: pause world simulation and allow free WASD + Q/E + Mouse camera movement
        photoModeBundle.updateCameraMovement(camera, pressedKeys, delta);
        updateWeapons(
          weaponSystemBundle,
          hitEffectsBundle,
          crosshairBundle,
          ammoHUDBundle,
          weaponAudioBundle,
          {
            player,
            camera,
            collisions,
            raycastTargets,
            pressedKeys,
            isDriving: drivingState.isDriving,
            isCinematic: cinematicBundle.isActive,
            isPhotoMode: true,
            hudEnabled: drivingState.hudEnabled,
            delta,
          }
        );
        lightingBundle.updateShadowCamera(camera.position);
        filmEffectsBundle.update(worldElapsedTime);
        postBundle.render();
      } else {
        worldElapsedTime += delta;

        if (cinematicBundle.isActive) {
          // Cinematic Mode: spline camera paths with cubic easing while city life continues
          cinematicBundle.update(
            camera,
            delta,
            _activeCarPos,
            trafficBundle.getCarPose
          );
          lightingBundle.updateShadowCamera(camera.position);
        } else if (drivingState.isDriving) {
          updateDriving(
            drivingState,
            player,
            camera,
            controls,
            vehicleCollisions,
            pressedKeys,
            delta
          );
          if (drivingState.driveCameraMode === 'fly') {
            controls.update();
          }
          lightingBundle.updateShadowCamera(player.position);
          syncPlayerAttributes();
        } else {
          if (player.cameraMode === 'fly') {
            // Free Fly mode: OrbitControls + WASD / Arrow camera gliding
            if (pressedKeys.size > 0) {
              camera.getWorldDirection(_forward);
              _forward.y = 0;
              _forward.normalize();
              _right.crossVectors(_forward, camera.up).normalize();

              _move.set(0, 0, 0);
              if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) {
                _move.add(_forward);
              }
              if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) {
                _move.sub(_forward);
              }
              if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) {
                _move.add(_right);
              }
              if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) {
                _move.sub(_right);
              }

              if (_move.lengthSq() > 0) {
                _move.normalize().multiplyScalar(38 * delta);
                camera.position.add(_move);
                controls.target.add(_move);
              }
            }
            controls.update();
            lightingBundle.updateShadowCamera(controls.target);
          } else {
            // Walk mode (1st-person or 3rd-person)
            updatePlayer(player, camera, collisions, pressedKeys, delta);
            lightingBundle.updateShadowCamera(player.position);
          }

          // Update vehicle proximity check ("Press F to drive") & coast/smoke decay
          const prevCanEnter = drivingState.canEnterVehicle;
          updateDriving(
            drivingState,
            player,
            camera,
            controls,
            vehicleCollisions,
            pressedKeys,
            delta
          );
          if (
            pressedKeys.size > 0 ||
            !player.isGrounded ||
            prevCanEnter !== drivingState.canEnterVehicle
          ) {
            syncPlayerAttributes();
          }
        }

        const prevShots = weaponSystemBundle.getTotalShotsFired();
        const prevReloading = weaponSystemBundle.isReloading();
        const prevAliveEnemies = enemiesBundle.getAliveCount();
        const prevDefeatedEnemies = enemiesBundle.getDefeatedCount();
        const prevHeatStars = heatSystemBundle.getStars();
        const prevHeatScore = Math.round(heatSystemBundle.getHeatScore());
        const prevHeatChasers = heatSystemBundle.getActiveChaserCount();
        const prevHeatCars = heatSystemBundle.getActivePatrolCarCount();
        const prevPanickingPeds = pedestriansBundle.getPanickingCount();
        const prevHealthState = playerHealthBundle.getState();
        const prevHpRound = Math.round(prevHealthState.health);
        const prevArmorRound = Math.round(prevHealthState.armor);
        const prevIsDead = prevHealthState.isDead;

        // If driving at speed, detect collision with active traffic cars to raise Heat
        if (drivingState.isDriving && drivingState.speedKmh > 18) {
          const activeTrafficCount = trafficBundle.getActiveCarCount();
          for (let tIdx = 0; tIdx < activeTrafficCount; tIdx++) {
            trafficBundle.getCarPose(tIdx, _trafficPoseTmp);
            if (
              Math.hypot(
                _activeCarPos.x - _trafficPoseTmp.x,
                _activeCarPos.z - _trafficPoseTmp.z
              ) < 3.2
            ) {
              heatSystemBundle.addHeatFromTrafficHit(1.0);
              break;
            }
          }
        }

        updateWeapons(
          weaponSystemBundle,
          hitEffectsBundle,
          crosshairBundle,
          ammoHUDBundle,
          weaponAudioBundle,
          {
            player,
            camera,
            collisions,
            raycastTargets,
            pedestrianCenterGetter: () =>
              pedestriansBundle.getActivePositions(),
            vehicleCenterGetter: getVehicleCenters,
            enemyHitTargetGetter: getCombinedHitTargets,
            coverBoxGetter: () => coverBundle.coverBoxes,
            onEnemyHit: handleEnemyOrHeatUnitHit,
            onPlayerShotFired: handlePlayerShotFired,
            onVehicleHit: handleVehicleShotHit,
            playerIsDead: prevIsDead,
            pressedKeys,
            isDriving: drivingState.isDriving,
            isCinematic: cinematicBundle.isActive,
            isPhotoMode: false,
            hudEnabled: drivingState.hudEnabled,
            delta,
          }
        );

        // Update Rival Gang Enemy AI (patrol, suspicious, alert, cover, flank, attack, flee, respawn)
        camera.getWorldPosition(_camWorldPos);
        camera.getWorldDirection(_camWorldFwd);
        const targetPlayerX = drivingState.isDriving
          ? _activeCarPos.x
          : player.position.x;
        const targetPlayerY = drivingState.isDriving
          ? _activeCarPos.y + 1.0
          : player.position.y;
        const targetPlayerZ = drivingState.isDriving
          ? _activeCarPos.z
          : player.position.z;

        const currentVehicleCenters = getVehicleCenters();
        updateEnemyAI(enemiesBundle, {
          delta,
          playerX: targetPlayerX,
          playerY: targetPlayerY,
          playerZ: targetPlayerZ,
          playerIsDead: playerHealthBundle.getState().isDead,
          isCinematic: cinematicBundle.isActive,
          isPhotoMode: false,
          cameraPos: _camWorldPos,
          cameraForward: _camWorldFwd,
          collisions,
          cover: coverBundle,
          playerHealth: playerHealthBundle,
          hitEffects: hitEffectsBundle,
          audio: weaponAudioBundle,
          vehicles: currentVehicleCenters,
        });

        // Update 0-5 Star Heat System, Patrol Spawning, Armored Patrol Cars, Siren & Screen Pulse
        updateHeat(heatSystemBundle, {
          delta,
          playerX: targetPlayerX,
          playerY: targetPlayerY,
          playerZ: targetPlayerZ,
          playerYaw: drivingState.isDriving ? _activeCarPos.yaw : player.yaw,
          isDriving: drivingState.isDriving,
          activeCarIndex: drivingState.activeCarIndex,
          playerIsDead: playerHealthBundle.getState().isDead,
          isCinematic: cinematicBundle.isActive,
          isPhotoMode: false,
          hudEnabled: drivingState.hudEnabled,
          difficulty: enemiesBundle.getDifficulty(),
          masterVolume: weaponAudioBundle.getMasterVolume(),
          cameraPos: _camWorldPos,
          collisions,
          vehicleCollisions,
          cover: coverBundle,
          playerHealth: playerHealthBundle,
          hitEffects: hitEffectsBundle,
          weaponAudio: weaponAudioBundle,
          heatHUD: heatHUDBundle,
          vehicles: currentVehicleCenters,
        });

        // Update Player Health, Armor, Damage Flash/Indicator, 8s Regen, Pickups & "Down but not out" Respawn
        playerHealthBundle.update(
          delta,
          player,
          drivingState.hudEnabled,
          cinematicBundle.isActive,
          false,
          () => {
            if (drivingState.isDriving) {
              enterExitVehicle(
                drivingState,
                player,
                camera,
                controls,
                collisions
              );
            }
            weaponSystemBundle.setTriggerHeld(false);
            weaponSystemBundle.setAimDownSights(false);
            weaponSystemBundle.refillAllAmmo();
            coverBundle.resetAllReservations();
            enemiesBundle.resetAllEnemies();
            heatSystemBundle.resetHeat();
            updatePlayer(player, camera, collisions, pressedKeys, 0.016);
          },
          () => {
            weaponSystemBundle.refillAllAmmo();
            weaponAudioBundle.playAmmoPickup();
          }
        );

        const curHealthState = playerHealthBundle.getState();
        if (
          weaponSystemBundle.getTotalShotsFired() !== prevShots ||
          weaponSystemBundle.isReloading() !== prevReloading ||
          enemiesBundle.getAliveCount() !== prevAliveEnemies ||
          enemiesBundle.getDefeatedCount() !== prevDefeatedEnemies ||
          heatSystemBundle.getStars() !== prevHeatStars ||
          Math.round(heatSystemBundle.getHeatScore()) !== prevHeatScore ||
          heatSystemBundle.getActiveChaserCount() !== prevHeatChasers ||
          heatSystemBundle.getActivePatrolCarCount() !== prevHeatCars ||
          pedestriansBundle.getPanickingCount() !== prevPanickingPeds ||
          Math.round(curHealthState.health) !== prevHpRound ||
          Math.round(curHealthState.armor) !== prevArmorRound ||
          curHealthState.isDead !== prevIsDead
        ) {
          syncPlayerAttributes();
        }

        if (!cinematicBundle.isActive) {
          hudBundle.update(drivingState);
          minimapBundle.update(player, drivingState);
        }

        // Dynamic mood fog variation + weather rain particles
        lightingBundle.setFogDensity(
          weatherBundle.getEffectiveFogDensity(
            currentBaseFogDensity,
            worldElapsedTime
          )
        );
        weatherBundle.update(worldElapsedTime, camera.position);

        oceanBundle.update(worldElapsedTime);
        cityBundle.update(worldElapsedTime);
        neonBundle.update(worldElapsedTime);
        trafficBundle.update(worldElapsedTime, _activeCarPos);
        palmTreesBundle.update(worldElapsedTime);
        pedestriansBundle.update(
          worldElapsedTime,
          drivingState.isDriving ? _activeCarPos : undefined
        );
        boatsBundle.update(worldElapsedTime);
        ambientLifeBundle.update(worldElapsedTime);
        filmEffectsBundle.update(worldElapsedTime);

        postBundle.render();
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    // 8. Responsive Resize Handler
    const handleResize = () => {
      if (!container) return;
      const newW = container.clientWidth || window.innerWidth;
      const newH = container.clientHeight || window.innerHeight;
      camera.aspect = newW / newH;
      camera.updateProjectionMatrix();
      rendererBundle.applyQualityPreset(currentQualityPreset, newW, newH);
      postBundle.setSize(newW, newH);
      filmEffectsBundle.setSize(newW, newH);
      cinematicBundle.updateLetterboxSize(newW, newH);
      recordingToolsBundle.update16x9FrameMasks(newW, newH);
    };
    window.addEventListener('resize', handleResize);

    // 9. Clean Resource Disposal
    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      renderer.domElement.removeEventListener('click', onCanvasClick);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('wheel', onWheel);
      controls.dispose();
      heatSystemBundle.dispose();
      heatHUDBundle.dispose();
      enemiesBundle.dispose();
      playerHealthBundle.dispose();
      coverBundle.dispose();
      weaponSystemBundle.dispose();
      hitEffectsBundle.dispose();
      ammoHUDBundle.dispose();
      crosshairBundle.dispose();
      weaponAudioBundle.dispose();
      recordingToolsBundle.dispose();
      photoModeBundle.dispose();
      cinematicBundle.dispose();
      weatherBundle.dispose();
      filmEffectsBundle.dispose();
      controlsBundle.dispose();
      hudBundle.dispose();
      minimapBundle.dispose();
      drivingState.dispose();
      player.dispose();
      postBundle.dispose();
      roadDetailsBundle.dispose();
      facadeBundle.dispose();
      pbrBundle.dispose();
      neonBundle.dispose();
      trafficBundle.dispose();
      palmTreesBundle.dispose();
      streetLightsBundle.dispose();
      pedestriansBundle.dispose();
      boatsBundle.dispose();
      ambientLifeBundle.dispose();
      environmentBundle.dispose();
      lightingBundle.dispose();
      oceanBundle.dispose();
      cityBundle.dispose();
      rendererBundle.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="absolute inset-0 w-full h-full overflow-hidden select-none"
      aria-label="Neon Coast 3D Interactive Coastal City Viewport"
    />
  );
}
