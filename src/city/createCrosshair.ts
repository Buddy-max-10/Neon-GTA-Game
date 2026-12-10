/**
 * Dynamic Crosshair and Hit Marker overlay (`createCrosshair`).
 * - Widens dynamically with player movement speed, sprint-fire penalty, and weapon recoil bloom.
 * - Tightens smoothly when Aiming Down Sights (ADS / Right Mouse).
 * - Displays an X hit marker at screen center: white for standard hits, red for headshots.
 */

export type HitMarkerType = 'hit' | 'headshot';

export interface CrosshairBundle {
  element: HTMLElement;
  hitMarkerElement: HTMLElement;
  triggerHitMarker: (type: HitMarkerType) => void;
  update: (
    visible: boolean,
    spreadRadians: number,
    isADS: boolean,
    delta: number
  ) => void;
  dispose: () => void;
}

export function createCrosshair(container: HTMLElement): CrosshairBundle {
  const root = document.createElement('div');
  root.id = 'neon-coast-crosshair';
  root.setAttribute('aria-label', 'Weapon Crosshair');
  root.className =
    'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 select-none';
  root.style.width = '0px';
  root.style.height = '0px';

  // Center dot
  const centerDot = document.createElement('div');
  centerDot.className =
    'absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.95)]';
  centerDot.style.width = '3px';
  centerDot.style.height = '3px';
  root.appendChild(centerDot);

  // 4 dynamic crosshair ticks (Top, Bottom, Left, Right)
  const makeTick = (isHorizontal: boolean) => {
    const tick = document.createElement('div');
    tick.className =
      'absolute -translate-x-1/2 -translate-y-1/2 rounded-sm bg-white/95 shadow-[0_0_4px_rgba(0,0,0,0.9)]';
    tick.style.width = isHorizontal ? '8px' : '2px';
    tick.style.height = isHorizontal ? '2px' : '8px';
    root.appendChild(tick);
    return tick;
  };

  const topTick = makeTick(false);
  const bottomTick = makeTick(false);
  const leftTick = makeTick(true);
  const rightTick = makeTick(true);

  // Hit Marker overlay (4 diagonal X rays around center)
  const hitMarker = document.createElement('div');
  hitMarker.id = 'neon-coast-hit-marker';
  hitMarker.setAttribute('aria-label', 'Hit Marker');
  hitMarker.className =
    'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 select-none';
  hitMarker.style.width = '28px';
  hitMarker.style.height = '28px';
  hitMarker.style.opacity = '0';

  const hitSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  hitSvg.setAttribute('viewBox', '0 0 28 28');
  hitSvg.setAttribute('width', '28');
  hitSvg.setAttribute('height', '28');

  const hitPath = document.createElementNS(
    'http://www.w3.org/2000/svg',
    'path'
  );
  hitPath.setAttribute(
    'd',
    'M5 5 L10.5 10.5 M23 5 L17.5 10.5 M5 23 L10.5 17.5 M23 23 L17.5 17.5'
  );
  hitPath.setAttribute('stroke', '#ffffff');
  hitPath.setAttribute('stroke-width', '2.4');
  hitPath.setAttribute('stroke-linecap', 'round');
  hitSvg.appendChild(hitPath);
  hitMarker.appendChild(hitSvg);

  container.appendChild(root);
  container.appendChild(hitMarker);

  let hitMarkerTimer = 0;
  const HIT_MARKER_DURATION = 0.2;
  let lastVisible = true;
  let smoothedGapPx = 9;

  const triggerHitMarker = (type: HitMarkerType) => {
    hitMarkerTimer = HIT_MARKER_DURATION;
    const strokeColor = type === 'headshot' ? '#ff3355' : '#ffffff';
    hitPath.setAttribute('stroke', strokeColor);
    hitMarker.setAttribute('data-hit-type', type);
    hitMarker.style.opacity = '1';
    hitMarker.style.transform =
      type === 'headshot'
        ? 'translate(-50%, -50%) scale(1.18)'
        : 'translate(-50%, -50%) scale(1.0)';
  };

  const update = (
    visible: boolean,
    spreadRadians: number,
    isADS: boolean,
    delta: number
  ) => {
    if (visible !== lastVisible) {
      lastVisible = visible;
      root.style.display = visible ? 'block' : 'none';
      if (!visible) {
        hitMarker.style.display = 'none';
      } else {
        hitMarker.style.display = 'block';
      }
    }

    if (!visible) return;

    // Convert current bullet spread (radians) to pixel offset from center (6px..36px)
    const targetGapPx = Math.max(
      isADS ? 4.5 : 7.5,
      Math.min(38, 6 + spreadRadians * 480)
    );
    const lerpRate = 1 - Math.exp(-22 * Math.max(0.001, delta));
    smoothedGapPx += (targetGapPx - smoothedGapPx) * lerpRate;

    const g = smoothedGapPx.toFixed(1);
    topTick.style.transform = `translate(-50%, calc(-50% - ${g}px))`;
    bottomTick.style.transform = `translate(-50%, calc(-50% + ${g}px))`;
    leftTick.style.transform = `translate(calc(-50% - ${g}px), -50%)`;
    rightTick.style.transform = `translate(calc(-50% + ${g}px), -50%)`;

    centerDot.style.backgroundColor = isADS ? '#00f5d4' : '#ffffff';
    root.setAttribute('data-gap-px', Math.round(smoothedGapPx).toString());

    if (hitMarkerTimer > 0) {
      hitMarkerTimer = Math.max(0, hitMarkerTimer - delta);
      const ratio = hitMarkerTimer / HIT_MARKER_DURATION;
      hitMarker.style.opacity = ratio.toFixed(2);
    }
  };

  return {
    element: root,
    hitMarkerElement: hitMarker,
    triggerHitMarker,
    update,
    dispose: () => {
      if (root.parentNode === container) container.removeChild(root);
      if (hitMarker.parentNode === container) container.removeChild(hitMarker);
    },
  };
}
