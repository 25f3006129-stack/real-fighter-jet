import * as THREE from 'three';
import { seededRandom, fbm2D } from './noise.js';

// Generates paired PBR textures (albedo, metalness, roughness, bump) for the stealth fighter jet
export function createJetPBRTextures() {
  const size = 1024;
  const rng = seededRandom(9941);

  const albedoC = document.createElement('canvas');
  const metalC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');

  [albedoC, metalC, roughC, bumpC].forEach((c) => {
    c.width = size;
    c.height = size;
  });

  const aCtx = albedoC.getContext('2d');
  const mCtx = metalC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const bCtx = bumpC.getContext('2d');

  // Base coats: stealth low-vis satin blue-grey RAM paint
  aCtx.fillStyle = '#5a636e';
  aCtx.fillRect(0, 0, size, size);

  mCtx.fillStyle = '#383838'; // low-to-medium metalness on painted RAM composite
  mCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#848484'; // ~0.52 satin stealth paint roughness
  rCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Air-superiority angular camo patches (F-22/F-35 ghost grey RAM variation)
  const patches = [
    { x: 0.08, y: 0.14, w: 0.34, h: 0.24, c: '#48505a', r: '#969696' },
    { x: 0.44, y: 0.06, w: 0.42, h: 0.28, c: '#66707c', r: '#7a7a7a' },
    { x: 0.18, y: 0.44, w: 0.38, h: 0.26, c: '#434b55', r: '#999999' },
    { x: 0.62, y: 0.42, w: 0.32, h: 0.31, c: '#4e5864', r: '#8d8d8d' },
    { x: 0.06, y: 0.72, w: 0.44, h: 0.22, c: '#68717d', r: '#787878' }
  ];
  for (const p of patches) {
    aCtx.fillStyle = p.c;
    aCtx.beginPath();
    aCtx.moveTo(p.x * size, p.y * size);
    aCtx.lineTo((p.x + p.w) * size, (p.y + 0.04) * size);
    aCtx.lineTo((p.x + p.w - 0.05) * size, (p.y + p.h) * size);
    aCtx.lineTo((p.x + 0.03) * size, (p.y + p.h - 0.03) * size);
    aCtx.closePath();
    aCtx.fill();

    rCtx.fillStyle = p.r;
    rCtx.beginPath();
    rCtx.moveTo(p.x * size, p.y * size);
    rCtx.lineTo((p.x + p.w) * size, (p.y + 0.04) * size);
    rCtx.lineTo((p.x + p.w - 0.05) * size, (p.y + p.h) * size);
    rCtx.lineTo((p.x + 0.03) * size, (p.y + p.h - 0.03) * size);
    rCtx.closePath();
    rCtx.fill();
  }

  // Subtle surface weathering mottling & airflow streaks
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 18 + rng() * 90;
    const h = 3 + rng() * 14;
    const light = rng() > 0.5 ? 255 : 20;
    aCtx.fillStyle = `rgba(${light},${light},${light},${(rng() * 0.032).toFixed(3)})`;
    aCtx.fillRect(x, y, w, h);

    const rv = Math.floor(110 + rng() * 55);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.16)`;
    rCtx.fillRect(x, y, w, h);
  }

  // Light-grey stealth RAM sawtooth tape borders & panel grid
  const drawPanelGrid = (step) => {
    for (let y = 0; y < size; y += step) {
      // RAM tape highlight band
      aCtx.strokeStyle = 'rgba(132, 142, 154, 0.36)';
      aCtx.lineWidth = 6;
      aCtx.beginPath();
      aCtx.moveTo(0, y);
      aCtx.lineTo(size, y);
      aCtx.stroke();

      // Recessed panel seam
      aCtx.strokeStyle = 'rgba(20, 24, 30, 0.72)';
      aCtx.lineWidth = 1.6;
      aCtx.beginPath();
      aCtx.moveTo(0, y);
      aCtx.lineTo(size, y);
      aCtx.stroke();

      bCtx.strokeStyle = '#303030';
      bCtx.lineWidth = 2.2;
      bCtx.beginPath();
      bCtx.moveTo(0, y);
      bCtx.lineTo(size, y);
      bCtx.stroke();

      // Rivet line
      for (let x = 14; x < size; x += 24) {
        bCtx.fillStyle = '#484848';
        bCtx.beginPath();
        bCtx.arc(x, y + 7, 1.35, 0, Math.PI * 2);
        bCtx.fill();

        aCtx.fillStyle = 'rgba(30,34,40,0.38)';
        aCtx.beginPath();
        aCtx.arc(x, y + 7, 1.0, 0, Math.PI * 2);
        aCtx.fill();
      }
    }

    for (let x = 0; x < size; x += step) {
      aCtx.strokeStyle = 'rgba(136, 146, 158, 0.28)';
      aCtx.lineWidth = 5;
      aCtx.beginPath();
      aCtx.moveTo(x, 0);
      aCtx.lineTo(x, size);
      aCtx.stroke();

      aCtx.strokeStyle = 'rgba(20, 24, 30, 0.68)';
      aCtx.lineWidth = 1.5;
      aCtx.beginPath();
      aCtx.moveTo(x, 0);
      aCtx.lineTo(x, size);
      aCtx.stroke();

      bCtx.strokeStyle = '#363636';
      bCtx.lineWidth = 2.0;
      bCtx.beginPath();
      bCtx.moveTo(x, 0);
      bCtx.lineTo(x, size);
      bCtx.stroke();
    }
  };
  drawPanelGrid(128);

  // Sawtooth stealth maintenance hatches (real metallic alloy inside seams)
  const hatches = [
    [160, 175, 110, 74],
    [420, 310, 130, 86],
    [680, 180, 96, 68],
    [290, 560, 118, 72],
    [640, 610, 140, 84]
  ];
  for (const [hx, hy, hw, hh] of hatches) {
    aCtx.fillStyle = 'rgba(128, 138, 150, 0.22)';
    aCtx.fillRect(hx, hy, hw, hh);
    aCtx.strokeStyle = 'rgba(18, 22, 28, 0.85)';
    aCtx.lineWidth = 2;
    aCtx.strokeRect(hx, hy, hw, hh);

    // Slight bare metal edge exposure
    mCtx.fillStyle = '#9a9a9a';
    mCtx.fillRect(hx + 2, hy + 2, hw - 4, hh - 4);
    mCtx.fillStyle = '#404040';
    mCtx.fillRect(hx + 6, hy + 6, hw - 12, hh - 12);

    rCtx.fillStyle = '#5a5a5a';
    rCtx.fillRect(hx + 2, hy + 2, hw - 4, hh - 4);
    rCtx.fillStyle = '#848484';
    rCtx.fillRect(hx + 6, hy + 6, hw - 12, hh - 12);

    bCtx.strokeStyle = '#242424';
    bCtx.lineWidth = 3;
    bCtx.strokeRect(hx, hy, hw, hh);
  }

  // Subtle tactical insignia & squadron markings (low-visibility + crisp orange accent)
  aCtx.save();
  aCtx.fillStyle = '#d98a36';
  aCtx.fillRect(92, 82, 160, 8);
  aCtx.fillStyle = 'rgba(230, 236, 242, 0.78)';
  aCtx.font = '700 42px sans-serif';
  aCtx.fillText('VX-99', 92, 74);

  aCtx.font = '600 13px monospace';
  aCtx.fillStyle = 'rgba(218, 228, 236, 0.62)';
  aCtx.fillText('NO STEP   RESCUE   DANGER INTAKE', 540, 114);
  aCtx.fillText('U.S. EXPERIMENTAL  //  VALKYRIE', 92, 112);

  // Low-vis roundel star
  aCtx.translate(820, 320);
  aCtx.strokeStyle = 'rgba(220, 228, 236, 0.52)';
  aCtx.lineWidth = 4;
  aCtx.beginPath();
  aCtx.arc(0, 0, 34, 0, Math.PI * 2);
  aCtx.stroke();
  aCtx.fillStyle = 'rgba(220, 228, 236, 0.52)';
  aCtx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a1 = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const a2 = a1 + Math.PI / 5;
    if (i === 0) aCtx.moveTo(Math.cos(a1) * 26, Math.sin(a1) * 26);
    else aCtx.lineTo(Math.cos(a1) * 26, Math.sin(a1) * 26);
    aCtx.lineTo(Math.cos(a2) * 11, Math.sin(a2) * 11);
  }
  aCtx.closePath();
  aCtx.fill();
  aCtx.restore();

  // Subtle grime & oil streaks along panel seams
  for (let i = 0; i < 75; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const sl = 32 + rng() * 95;
    const grad = aCtx.createLinearGradient(sx, sy, sx + sl, sy);
    grad.addColorStop(0, 'rgba(18, 20, 24, 0.24)');
    grad.addColorStop(1, 'rgba(18, 20, 24, 0.0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(sx, sy, sl, 2 + rng() * 5);
  }

  const wrap = (c, isColor = false) => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    map: wrap(albedoC, true),
    metalnessMap: wrap(metalC, false),
    roughnessMap: wrap(roughC, false),
    bumpMap: wrap(bumpC, false)
  };
}

// Brushed bare titanium texture for exhaust shrouds, nozzle petals, and gun port
export function createTitaniumTextures() {
  const size = 512;
  const rng = seededRandom(7731);

  const aC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const bC = document.createElement('canvas');
  [aC, rC, bC].forEach((c) => {
    c.width = size;
    c.height = size;
  });

  const aCtx = aC.getContext('2d');
  const rCtx = rC.getContext('2d');
  const bCtx = bC.getContext('2d');

  // Slight heat-tinted blue/straw titanium gradient
  const grad = aCtx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, '#6e7278');
  grad.addColorStop(0.55, '#86807c');
  grad.addColorStop(0.82, '#697082');
  grad.addColorStop(1, '#4a4644');
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#4e4e4e';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 650; i++) {
    const y = rng() * size;
    const shade = Math.floor(110 + rng() * 60);
    aCtx.fillStyle = `rgba(${shade},${shade},${shade},0.12)`;
    aCtx.fillRect(0, y, size, 1 + rng() * 1.5);
    const rv = Math.floor(42 + rng() * 65);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
    rCtx.fillRect(0, y, size, 1.5);
    const bv = Math.floor(96 + rng() * 64);
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    bCtx.fillRect(0, y, size, 1);
  }

  for (let x = 0; x < size; x += 64) {
    aCtx.strokeStyle = 'rgba(18,20,24,0.55)';
    aCtx.lineWidth = 2;
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x, size);
    aCtx.stroke();
    bCtx.strokeStyle = '#303030';
    bCtx.lineWidth = 2.5;
    bCtx.beginPath();
    bCtx.moveTo(x, 0);
    bCtx.lineTo(x, size);
    bCtx.stroke();
  }

  const wrap = (c, isColor) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  return {
    map: wrap(aC, true),
    roughnessMap: wrap(rC, false),
    bumpMap: wrap(bC, false)
  };
}

// Procedural turbulent FBM smoke puff texture for real particle billowing (zero blocky cubes)
export function createSmokeSpriteTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const falloff = Math.max(0, 1 - r);
      const soft = falloff * falloff * (3 - 2 * falloff);
      const n = fbm2D(nx * 2.4 + 4.1, ny * 2.4 - 2.3, 5) * 0.5 + 0.5;
      const alpha = Math.max(0, Math.min(1, soft * (0.45 + 0.85 * n)));
      // Subtle lit puff shading from upper-right
      const lit = Math.max(0.45, Math.min(1.0, 0.72 + (nx * 0.2 - ny * 0.28) + (n - 0.5) * 0.35));
      const idx = (y * size + x) * 4;
      d[idx] = Math.floor(lit * 255);
      d[idx + 1] = Math.floor(lit * 252);
      d[idx + 2] = Math.floor(lit * 248);
      d[idx + 3] = Math.floor(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Procedural soft incandescent flame / radial glow texture
export function createFlameSpriteTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const n = fbm2D(nx * 3.1 + 11.7, ny * 3.1 + 6.4, 4) * 0.5 + 0.5;
      const edge = Math.max(0, 1 - r * (0.95 + (0.5 - n) * 0.45));
      const intensity = Math.pow(edge, 1.85);
      const idx = (y * size + x) * 4;
      d[idx] = 255;
      d[idx + 1] = Math.floor(Math.min(255, intensity * 260));
      d[idx + 2] = Math.floor(Math.min(255, Math.pow(intensity, 1.9) * 255));
      d[idx + 3] = Math.floor(intensity * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Crisp glowing radial flare / spark texture
export function createGlowSpriteTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.18, 'rgba(255,244,220,0.92)');
  g.addColorStop(0.5, 'rgba(255,180,95,0.28)');
  g.addColorStop(1.0, 'rgba(255,120,40,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
