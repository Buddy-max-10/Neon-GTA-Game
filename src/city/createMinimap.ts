import { CityLayoutData } from './cityGenerator';
import { DrivingState } from './drivingSystem';
import { PlayerState } from './playerController';

export interface MinimapBundle {
  element: HTMLElement;
  update: (player: PlayerState, drivingState: DrivingState) => void;
  dispose: () => void;
}

/**
 * Builds a circular top-left radar minimap (`createMinimap`) showing the city road grid,
 * sidewalk blocks, sandy beach, ocean, drivable cars, and the player's live position
 * with a rotating direction arrow. Remains visible during both walk and drive modes
 * (unless the HUD toggle in the control panel is turned off).
 */
export function createMinimap(
  container: HTMLElement,
  layout: CityLayoutData
): MinimapBundle {
  const wrapper = document.createElement('div');
  wrapper.id = 'neon-coast-minimap';
  wrapper.setAttribute('aria-label', 'City Minimap');
  wrapper.className =
    'pointer-events-none absolute top-20 left-6 z-20 h-28 w-28 overflow-hidden rounded-full border-2 border-[#00f5d4]/60 bg-[#120722]/90 shadow-xl select-none';

  const canvas = document.createElement('canvas');
  const size = 224;
  canvas.width = size;
  canvas.height = size;
  canvas.className = 'h-full w-full block';
  wrapper.appendChild(canvas);

  // Subtle North cardinal label on top rim
  const northBadge = document.createElement('span');
  northBadge.className =
    'absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-mono font-bold text-[#ff9ec4] drop-shadow';
  northBadge.textContent = 'N';
  wrapper.appendChild(northBadge);

  container.appendChild(wrapper);

  const ctx = canvas.getContext('2d');
  const scale = 1.65; // World units to canvas pixels
  const center = size / 2;

  let lastHudEnabled = true;

  const update = (player: PlayerState, drivingState: DrivingState) => {
    if (drivingState.hudEnabled !== lastHudEnabled) {
      lastHudEnabled = drivingState.hudEnabled;
      wrapper.style.display = drivingState.hudEnabled ? 'block' : 'none';
    }
    if (!drivingState.hudEnabled || !ctx) return;

    const px = player.position.x;
    const pz = player.position.z;

    ctx.clearRect(0, 0, size, size);

    // 1. Dark asphalt road network background
    ctx.fillStyle = '#180d2c';
    ctx.fillRect(0, 0, size, size);

    const toScreenX = (wx: number) => center + (wx - px) * scale;
    const toScreenY = (wz: number) => center + (wz - pz) * scale;

    // 2. Sandy beach strip & ocean water on the right (+X)
    const seawallEdgeX = layout.coastalRoadX + layout.roadWidth / 2;
    const oceanEdgeX = layout.beachCenterX + layout.beachWidth / 2;
    const sxBeach = toScreenX(seawallEdgeX);
    const sxOcean = toScreenX(oceanEdgeX);

    if (sxBeach < size) {
      ctx.fillStyle = '#e8c59e';
      ctx.fillRect(
        Math.max(0, sxBeach),
        0,
        Math.max(0, sxOcean - Math.max(0, sxBeach)),
        size
      );
    }
    if (sxOcean < size) {
      ctx.fillStyle = '#104b6e';
      ctx.fillRect(Math.max(0, sxOcean), 0, size - Math.max(0, sxOcean), size);
    }

    // 3. Ocean Drive pink center neon divider line
    const sxCoastalRoad = toScreenX(layout.coastalRoadX);
    ctx.strokeStyle = '#ff2a85';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sxCoastalRoad, 0);
    ctx.lineTo(sxCoastalRoad, size);
    ctx.stroke();

    // 4. City sidewalk blocks & buildings
    ctx.fillStyle = '#382254';
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 1;
    for (let i = 0; i < layout.sidewalks.length; i++) {
      const sw = layout.sidewalks[i];
      const x0 = toScreenX(sw.x - sw.width / 2);
      const y0 = toScreenY(sw.z - sw.depth / 2);
      const w = sw.width * scale;
      const h = sw.depth * scale;
      if (x0 + w < 0 || x0 > size || y0 + h < 0 || y0 > size) continue;
      ctx.fillRect(x0, y0, w, h);
      ctx.strokeRect(x0, y0, w, h);
    }

    // 5. Drivable cars markers (small glowing cyan dots)
    for (let i = 0; i < drivingState.cars.length; i++) {
      if (drivingState.isDriving && i === drivingState.activeCarIndex) continue;
      const c = drivingState.cars[i];
      const cx = toScreenX(c.x);
      const cy = toScreenY(c.z);
      if (cx < 0 || cx > size || cy < 0 || cy > size) continue;
      ctx.fillStyle = '#00f5d4';
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Player position & rotating direction arrow at center
    // Note: in world coords, walking forward is (-sin(player.yaw), -cos(player.yaw)),
    // while driving forward is (+sin(car.yaw), +cos(car.yaw)).
    let dirX = 0;
    let dirZ = -1;
    if (drivingState.isDriving) {
      const activeCar = drivingState.cars[drivingState.activeCarIndex];
      dirX = Math.sin(activeCar.yaw);
      dirZ = Math.cos(activeCar.yaw);
    } else {
      dirX = -Math.sin(player.yaw);
      dirZ = -Math.cos(player.yaw);
    }
    const angle = Math.atan2(dirX, -dirZ); // Canvas 0 angle = up (-Z = North)

    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(angle);

    // Direction arrow triangle
    ctx.fillStyle = '#ff2a85';
    ctx.strokeStyle = '#fff5f8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  return {
    element: wrapper,
    update,
    dispose: () => {
      if (wrapper.parentNode === container) {
        container.removeChild(wrapper);
      }
    },
  };
}
