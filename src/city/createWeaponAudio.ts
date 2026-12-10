/**
 * Procedural Web Audio synthesizer for the Neon Coast weapon system (`createWeaponAudio`).
 * Generates distinct gunshots for Pistol, SMG, Shotgun (with pump rack), and Assault Rifle,
 * plus reload clicks (magazine drop, insert, slide rack), dry-fire clicks, ammo pickup chime,
 * and surface-specific bullet impact sounds with realistic distance falloff and master volume control.
 */

export type WeaponId = 'pistol' | 'smg' | 'shotgun' | 'assault_rifle';
export type ImpactSurfaceType = 'concrete' | 'metal' | 'wood' | 'car';
export type ReloadSoundStage = 'magOut' | 'magIn' | 'rack';

export interface WeaponAudioBundle {
  setMasterVolume: (volume: number) => void;
  getMasterVolume: () => number;
  playShot: (weaponId: WeaponId) => void;
  playReload: (stage: ReloadSoundStage) => void;
  playDryFire: () => void;
  playImpact: (surface: ImpactSurfaceType, distance: number) => void;
  playAmmoPickup: () => void;
  dispose: () => void;
}

export function computeDistanceFalloff(distance: number): number {
  const d = Math.max(0, distance);
  return 1 / (1 + d * 0.048 + d * d * 0.0006);
}

export function createWeaponAudio(initialVolume = 0.75): WeaponAudioBundle {
  let masterVolume = Math.max(0, Math.min(1, initialVolume));
  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let disposed = false;

  const ensureContext = (): AudioContext | null => {
    if (disposed || typeof window === 'undefined') return null;
    if (!ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuffer && ctx) {
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.6);
      noiseBuffer = ctx.createBuffer(1, length, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return ctx;
  };

  const triggerNoiseBurst = (
    audioCtx: AudioContext,
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    gainPeak: number
  ) => {
    if (!noiseBuffer || gainPeak <= 0.0005) return;
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = audioCtx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(Math.max(40, freqStart), startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, freqEnd),
      startTime + duration
    );

    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);

    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  };

  const triggerToneTransient = (
    audioCtx: AudioContext,
    startTime: number,
    duration: number,
    oscType: OscillatorType,
    freqStart: number,
    freqEnd: number,
    gainPeak: number
  ) => {
    if (gainPeak <= 0.0005) return;
    const osc = audioCtx.createOscillator();
    osc.type = oscType;
    osc.frequency.setValueAtTime(Math.max(25, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(25, freqEnd),
      startTime + duration
    );

    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  };

  const playShot = (weaponId: WeaponId) => {
    if (masterVolume <= 0.001) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;

    const now = audioCtx.currentTime;
    const pitchJitter = 0.95 + Math.random() * 0.1;
    const v = masterVolume;

    if (weaponId === 'pistol') {
      // Crisp 9mm semi-auto crack + punchy low-mid body + metallic slide snap
      triggerToneTransient(
        audioCtx,
        now,
        0.075,
        'triangle',
        210 * pitchJitter,
        52,
        0.38 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.13,
        'bandpass',
        1850 * pitchJitter,
        480,
        1.2,
        0.42 * v
      );
      triggerToneTransient(
        audioCtx,
        now + 0.025,
        0.035,
        'sine',
        2600 * pitchJitter,
        1400,
        0.09 * v
      );
    } else if (weaponId === 'smg') {
      // Tight, snappy high-cadence submachine pop + bolt click
      triggerToneTransient(
        audioCtx,
        now,
        0.055,
        'sawtooth',
        260 * pitchJitter,
        74,
        0.28 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.09,
        'bandpass',
        2400 * pitchJitter,
        720,
        1.5,
        0.34 * v
      );
      triggerToneTransient(
        audioCtx,
        now + 0.012,
        0.022,
        'square',
        3100 * pitchJitter,
        1900,
        0.07 * v
      );
    } else if (weaponId === 'shotgun') {
      // Deep 12-gauge sub-bass chest thump + wide blast + delayed pump-action ch-chk rack
      triggerToneTransient(
        audioCtx,
        now,
        0.18,
        'sine',
        135 * pitchJitter,
        32,
        0.58 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.28,
        'lowpass',
        2800 * pitchJitter,
        240,
        0.8,
        0.55 * v
      );
      // Delayed mechanical pump rack back & forward ("ch-chk")
      triggerNoiseBurst(
        audioCtx,
        now + 0.28,
        0.05,
        'bandpass',
        2200,
        1400,
        3.2,
        0.16 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now + 0.37,
        0.055,
        'bandpass',
        2750,
        1800,
        3.5,
        0.18 * v
      );
    } else {
      // Assault Rifle: authoritative full-caliber rifle bark + supersonic crack
      triggerToneTransient(
        audioCtx,
        now,
        0.11,
        'sawtooth',
        175 * pitchJitter,
        44,
        0.44 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.17,
        'bandpass',
        1600 * pitchJitter,
        360,
        1.0,
        0.48 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.045,
        'highpass',
        3200 * pitchJitter,
        1800,
        1.4,
        0.22 * v
      );
    }
  };

  const playReload = (stage: ReloadSoundStage) => {
    if (masterVolume <= 0.001) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const v = masterVolume;

    if (stage === 'magOut') {
      // Crisp magazine release catch + sliding out
      triggerToneTransient(audioCtx, now, 0.035, 'triangle', 1450, 620, 0.16 * v);
      triggerNoiseBurst(
        audioCtx,
        now + 0.015,
        0.06,
        'bandpass',
        1800,
        900,
        2.5,
        0.15 * v
      );
    } else if (stage === 'magIn') {
      // Solid polymer/metal magazine seat thud + latch lock click
      triggerToneTransient(audioCtx, now, 0.045, 'sine', 240, 95, 0.24 * v);
      triggerToneTransient(
        audioCtx,
        now + 0.035,
        0.028,
        'square',
        2300,
        2800,
        0.15 * v
      );
    } else {
      // Slide / charging handle rack forward
      triggerNoiseBurst(
        audioCtx,
        now,
        0.055,
        'bandpass',
        2600,
        1650,
        3.0,
        0.2 * v
      );
      triggerToneTransient(
        audioCtx,
        now + 0.025,
        0.03,
        'triangle',
        1900,
        1200,
        0.18 * v
      );
    }
  };

  const playDryFire = () => {
    if (masterVolume <= 0.001) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const v = masterVolume;

    // Sharp metallic firing-pin dry click
    triggerToneTransient(audioCtx, now, 0.024, 'square', 3400, 1850, 0.22 * v);
    triggerNoiseBurst(
      audioCtx,
      now,
      0.02,
      'highpass',
      2900,
      2100,
      2.2,
      0.16 * v
    );
  };

  const playImpact = (surface: ImpactSurfaceType, distance: number) => {
    if (masterVolume <= 0.001) return;
    const falloff = computeDistanceFalloff(distance);
    const v = masterVolume * falloff;
    if (v <= 0.003) return;

    const audioCtx = ensureContext();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const jitter = 0.9 + Math.random() * 0.2;

    if (surface === 'metal' || surface === 'car') {
      // Sharp metallic ping + ricochet whine
      triggerToneTransient(
        audioCtx,
        now,
        0.09,
        'sine',
        2900 * jitter,
        1350 * jitter,
        0.26 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.055,
        'bandpass',
        3600 * jitter,
        1800,
        3.2,
        0.22 * v
      );
    } else if (surface === 'wood') {
      // Crisp woody crack / splinter thud
      triggerToneTransient(
        audioCtx,
        now,
        0.055,
        'triangle',
        520 * jitter,
        170,
        0.25 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.065,
        'bandpass',
        1350 * jitter,
        620,
        2.0,
        0.24 * v
      );
    } else {
      // Concrete / stone dust snap
      triggerToneTransient(
        audioCtx,
        now,
        0.045,
        'sine',
        320 * jitter,
        110,
        0.22 * v
      );
      triggerNoiseBurst(
        audioCtx,
        now,
        0.075,
        'bandpass',
        2100 * jitter,
        750,
        1.4,
        0.25 * v
      );
    }
  };

  const playAmmoPickup = () => {
    if (masterVolume <= 0.001) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const v = masterVolume;

    triggerToneTransient(audioCtx, now, 0.06, 'triangle', 980, 1320, 0.22 * v);
    triggerToneTransient(
      audioCtx,
      now + 0.055,
      0.09,
      'triangle',
      1480,
      1960,
      0.24 * v
    );
  };

  return {
    setMasterVolume: (vol: number) => {
      masterVolume = Math.max(0, Math.min(1, vol));
    },
    getMasterVolume: () => masterVolume,
    playShot,
    playReload,
    playDryFire,
    playImpact,
    playAmmoPickup,
    dispose: () => {
      disposed = true;
      if (ctx && ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
      ctx = null;
    },
  };
}
