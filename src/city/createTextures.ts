import * as THREE from 'three';

/**
 * Generates a rich procedural Art Deco facade window & fluted stucco texture
 * using HTML5 2D Canvas. No external image assets required.
 */
export function createArtDecoWindowTexture(maxAnisotropy = 4): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  // Albedo / Diffuse texture (warm pastel stucco + dark glass panes + horizontal art deco bands)
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 256;
  colorCanvas.height = 512;
  const ctx = colorCanvas.getContext('2d')!;

  // Base white so instanceColor tints cleanly into the exact pastel hue
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 512);

  // Subtle vertical Art Deco fluted ribs
  ctx.fillStyle = '#f2eaf0';
  for (let x = 0; x < 256; x += 32) {
    ctx.fillRect(x, 0, 6, 512);
  }

  // Horizontal cornice relief bands per floor
  const floors = 16;
  const floorH = 512 / floors;
  for (let f = 0; f < floors; f++) {
    const y = f * floorH;
    // Ledge band
    ctx.fillStyle = '#fff9fc';
    ctx.fillRect(0, y, 256, 4);

    // Recessed window bays (4 bays across)
    for (let b = 0; b < 4; b++) {
      const wx = 12 + b * 62;
      const wy = y + 8;
      const ww = 42;
      const wh = floorH - 13;

      // Window frame shadow
      ctx.fillStyle = '#d8ccd8';
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      // Tinted tropical twilight glass reflection
      ctx.fillStyle = '#332640';
      ctx.fillRect(wx, wy, ww, wh);
    }
  }

  // Emissive map for warm sunset interior windows & neon accents
  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = 256;
  emissiveCanvas.height = 512;
  const eCtx = emissiveCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);

  // Deterministic pattern of glowing 1980s hotel & tower rooms
  for (let f = 0; f < floors; f++) {
    const y = f * floorH;
    for (let b = 0; b < 4; b++) {
      const hash = ((f * 7 + b * 13) * 31) % 10;
      if (hash < 6) {
        const wx = 12 + b * 62;
        const wy = y + 8;
        const ww = 42;
        const wh = floorH - 13;

        if (hash === 0) {
          // Neon magenta/peach lounge glow
          eCtx.fillStyle = '#ff6b9d';
        } else if (hash === 1) {
          // Aqua cyan penthouse glow
          eCtx.fillStyle = '#4deeea';
        } else {
          // Warm golden-amber interior light
          eCtx.fillStyle = '#ffb35c';
        }
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  // Roughness map (stucco = matte 0.78, glass windows = glossy 0.15)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 512;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#c8c8c8'; // ~0.78 roughness
  rCtx.fillRect(0, 0, 256, 512);
  for (let f = 0; f < floors; f++) {
    const y = f * floorH;
    for (let b = 0; b < 4; b++) {
      const wx = 12 + b * 62;
      const wy = y + 8;
      const ww = 42;
      const wh = floorH - 13;
      rCtx.fillStyle = '#282828'; // glossy glass
      rCtx.fillRect(wx, wy, ww, wh);
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, emissiveMap, roughnessMap };
}

/**
 * Generates a procedural sunset sky gradient texture (pink, orange, purple)
 * for the scene background and sky dome.
 */
export function createSunsetSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#1e0b36'); // Deep twilight violet-purple zenith
  grad.addColorStop(0.24, '#4c1c5c'); // Rich 80s synth purple
  grad.addColorStop(0.48, '#a32c68'); // Magenta rose
  grad.addColorStop(0.68, '#eb5468'); // Flamingo sunset pink
  grad.addColorStop(0.84, '#ff8c42'); // Warm tropical sunset orange
  grad.addColorStop(0.95, '#ffbe69'); // Golden horizon glow
  grad.addColorStop(1.0, '#eb6877'); // Lower horizon reflection mist

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a procedural road asphalt texture with warm twilight reflections
 * and neon-pastel lane markings.
 */
export function createRoadTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Deep twilight slate-plum asphalt (never flat default gray)
  ctx.fillStyle = '#231d30';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle asphalt grain
  ctx.fillStyle = '#2b243a';
  for (let i = 0; i < 400; i++) {
    const x = (i * 73) % 256;
    const y = (i * 139) % 256;
    ctx.fillRect(x, y, 2, 2);
  }

  // Side curb markings (soft coral-peach shoulder lines)
  ctx.fillStyle = '#ff9aa2';
  ctx.fillRect(10, 0, 4, 256);
  ctx.fillRect(242, 0, 4, 256);

  // Center dashed double line (warm golden-amber)
  ctx.fillStyle = '#ffb86c';
  for (let y = 12; y < 256; y += 64) {
    ctx.fillRect(123, y, 3, 36);
    ctx.fillRect(130, y, 3, 36);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
