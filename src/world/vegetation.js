import * as THREE from 'three';
import { getTerrainHeight, getTerrainNormal, isCityZone, isAirbaseZone } from './biomes.js';
import { seededRandom, fbm2D } from '../noise.js';

// Photorealistic procedural botanical vegetation system — ZERO stacked cones or pyramids!
// Every species uses tapered trunks, forked branches, procedural bark textures,
// and high-resolution alpha-cutout botanical needle/leaf/frond spray cards.

function createBarkTexture(baseHex, streakHex, isBirch = false) {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rng = seededRandom(isBirch ? 9123 : 4412);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  if (isBirch) {
    // Authentic white birch paper bark with horizontal dark lenticels
    for (let i = 0; i < 95; i++) {
      const y = rng() * h;
      const x = rng() * w;
      const lw = 10 + rng() * 34;
      ctx.fillStyle = rng() > 0.25 ? '#262320' : '#6c665f';
      ctx.fillRect(x, y, lw, 1.5 + rng() * 3.0);
    }
    ctx.fillStyle = 'rgba(30,28,25,0.22)';
    ctx.fillRect(0, h * 0.82, w, h * 0.18);
  } else {
    // Deep furrowed bark ridges
    for (let i = 0; i < 240; i++) {
      const x = rng() * w;
      const y = rng() * h;
      ctx.fillStyle = rng() > 0.45 ? streakHex : 'rgba(18,12,8,0.34)';
      ctx.fillRect(x, y, 2 + rng() * 4, 18 + rng() * 48);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// High-detail alpha-cutout botanical foliage card textures
function createBotanicalSprayTexture(kind) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const rng = seededRandom(
    kind === 'pine' ? 101 : kind === 'spruce' ? 202 : kind === 'oak' ? 303 : kind === 'birch' ? 404 : kind === 'palm' ? 505 : 606
  );

  if (kind === 'palm') {
    // Feathery arching coconut palm frond with individual serrated leaflets
    ctx.strokeStyle = '#5c7c2a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.96);
    ctx.quadraticCurveTo(size * 0.5, size * 0.45, size * 0.5, size * 0.04);
    ctx.stroke();

    for (let i = 0; i < 26; i++) {
      const t = i / 25;
      const y = size * (0.92 - t * 0.84);
      const len = size * (0.44 * Math.sin(t * Math.PI) + 0.08);
      for (const side of [-1, 1]) {
        const hue = 92 + rng() * 18;
        const light = 22 + t * 14 + rng() * 8;
        ctx.fillStyle = `hsl(${hue}, 46%, ${light}%)`;
        ctx.beginPath();
        ctx.moveTo(size * 0.5, y);
        ctx.quadraticCurveTo(size * 0.5 + side * len * 0.55, y - 10, size * 0.5 + side * len, y + 18 * t);
        ctx.quadraticCurveTo(size * 0.5 + side * len * 0.45, y + 4, size * 0.5, y + 4);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (kind === 'pine' || kind === 'spruce' || kind === 'fir') {
    // Woody central twig + dozens of radiating serrated conifer needle clusters
    ctx.strokeStyle = '#4c3828';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.95);
    ctx.lineTo(size * 0.5, size * 0.08);
    ctx.stroke();

    const subBranches = kind === 'spruce' ? 14 : 11;
    const baseHue = kind === 'spruce' ? 128 : kind === 'fir' ? 138 : 114;
    for (let b = 0; b < subBranches; b++) {
      const t = b / (subBranches - 1);
      const by = size * (0.86 - t * 0.72);
      const bLen = size * (0.42 * (1.0 - t * 0.58) + 0.09);
      for (const side of [-1, 1]) {
        const endX = size * 0.5 + side * bLen;
        const endY = by - bLen * (kind === 'fir' ? 0.34 : 0.14);
        ctx.strokeStyle = '#443222';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(size * 0.5, by);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        // Radiating needle fans along each twig
        const needles = 22;
        for (let n = 0; n < needles; n++) {
          const nt = n / (needles - 1);
          const nx = size * 0.5 + (endX - size * 0.5) * nt;
          const ny = by + (endY - by) * nt;
          const nAng = (Math.atan2(endY - by, endX - size * 0.5)) + (rng() - 0.5) * 2.1;
          const nLen = 14 + rng() * 14;
          const light = 16 + rng() * 18 + t * 8;
          ctx.strokeStyle = `hsl(${baseHue + (rng() - 0.5) * 16}, ${34 + rng() * 14}%, ${light}%)`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + Math.cos(nAng) * nLen, ny + Math.sin(nAng) * nLen);
          ctx.stroke();
        }
      }
    }
  } else {
    // Organic lobed leaf cluster spray (oak / birch / shrub)
    const hueBase = kind === 'birch' ? 86 : kind === 'shrub' ? 104 : 98;
    const count = kind === 'shrub' ? 115 : 145;
    // Fine dark interior twigs
    ctx.strokeStyle = '#3f3022';
    ctx.lineWidth = 3;
    for (let t = 0; t < 7; t++) {
      ctx.beginPath();
      ctx.moveTo(size * 0.5, size * 0.9);
      ctx.lineTo(size * (0.2 + rng() * 0.6), size * (0.14 + rng() * 0.5));
      ctx.stroke();
    }
    for (let i = 0; i < count; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = Math.pow(rng(), 0.58) * size * 0.42;
      const x = size * 0.5 + Math.cos(ang) * rad;
      const y = size * 0.5 + Math.sin(ang) * rad;
      const rx = (kind === 'birch' ? 9 : 13) + rng() * 11;
      const ry = (kind === 'birch' ? 6 : 8) + rng() * 7;
      const light = 18 + rng() * 24 + (1.0 - rad / (size * 0.45)) * 10;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rng() * Math.PI * 2);
      ctx.fillStyle = `hsl(${hueBase + (rng() - 0.5) * 20}, ${36 + rng() * 18}%, ${light}%)`;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Helper to merge plain BufferGeometries (matching position, normal, uv)
function mergeWoodGeos(geos) {
  let tv = 0;
  let ti = 0;
  for (const g of geos) {
    tv += g.attributes.position.count;
    ti += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(tv * 3);
  const norm = new Float32Array(tv * 3);
  const uv = new Float32Array(tv * 2);
  const idx = new Uint32Array(ti);

  let vo = 0;
  let io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vo * 3);
    norm.set(g.attributes.normal.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2);
    if (g.index) {
      const a = g.index.array;
      for (let k = 0; k < a.length; k++) idx[io + k] = a[k] + vo;
      io += a.length;
    } else {
      for (let k = 0; k < g.attributes.position.count; k++) idx[io + k] = vo + k;
      io += g.attributes.position.count;
    }
    vo += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// Create a clean low-poly curved foliage card (2 tris per card, zero cone look!)
function createArchedCard(w, h, droop = 0.25) {
  const g = new THREE.PlaneGeometry(w, h, 1, 1);
  g.translate(0, h * 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / h;
    p.setZ(i, p.getZ(i) - y * droop * h * 0.45);
  }
  g.computeVertexNormals();
  return g;
}

// Build paired { woodGeo, leafGeo } for a realistic botanical species (ZERO stacked cones!)
function buildSpecies(species) {
  const wood = [];
  const leaf = [];
  const rng = seededRandom(species.length * 913 + species.charCodeAt(0) * 37);

  if (species === 'pine' || species === 'spruce' || species === 'fir' || species === 'cedar') {
    const height = species === 'spruce' ? 22 : species === 'fir' ? 20 : species === 'cedar' ? 18 : 19;
    const baseR = species === 'cedar' ? 0.68 : 0.52;
    const trunk = new THREE.CylinderGeometry(0.11, baseR, height, 5, 1);
    trunk.translate(0, height * 0.5, 0);
    wood.push(trunk);

    // Whorls of horizontal forked woody branches + layered alpha-cutout needle spray cards
    const whorls = species === 'spruce' ? 5 : 4;
    for (let w = 0; w < whorls; w++) {
      const t = w / (whorls - 1);
      const y = height * (0.24 + t * 0.66);
      const branchLen = (species === 'cedar' ? 6.8 : 5.4) * Math.pow(1.0 - t * 0.72, 0.85) + 1.1;
      const bCount = Math.max(3, 4 - Math.floor(t * 1.4));

      for (let b = 0; b < bCount; b++) {
        const yaw = (b / bCount) * Math.PI * 2 + w * 0.92 + (rng() - 0.5) * 0.35;
        const limb = new THREE.CylinderGeometry(0.05, 0.13, branchLen * 0.85, 3);
        limb.translate(0, branchLen * 0.42, 0);
        limb.rotateZ(Math.PI * 0.44 - t * 0.18);
        limb.rotateY(yaw);
        limb.translate(0, y, 0);
        wood.push(limb);

        const cW = branchLen * (species === 'cedar' ? 1.25 : 1.12);
        const cH = branchLen * 1.32;
        const card1 = createArchedCard(cW, cH, 0.25);
        card1.rotateX(Math.PI * 0.42 + (rng() - 0.5) * 0.16);
        card1.rotateY(yaw + Math.PI * 0.5);
        card1.translate(0, y + 0.18, 0);
        leaf.push(card1);
      }
    }
    // Crown leader cross-sprays at tip
    for (let k = 0; k < 2; k++) {
      const top = createArchedCard(3.4, 4.8, 0.08);
      top.rotateY(k * Math.PI * 0.5);
      top.translate(0, height * 0.84, 0);
      leaf.push(top);
    }
  } else if (species === 'oak' || species === 'birch') {
    const height = species === 'birch' ? 16.5 : 14.5;
    const rBot = species === 'birch' ? 0.32 : 0.68;
    const trunk = new THREE.CylinderGeometry(rBot * 0.42, rBot, height * 0.56, 5);
    trunk.translate(0, height * 0.28, 0);
    wood.push(trunk);

    const limbs = 4;
    for (let l = 0; l < limbs; l++) {
      const yaw = (l / limbs) * Math.PI * 2 + rng() * 0.45;
      const tilt = 0.45 + rng() * 0.3;
      const len = (species === 'birch' ? 5.6 : 5.2) + rng() * 1.6;
      const bGeo = new THREE.CylinderGeometry(0.06, 0.18, len, 4);
      bGeo.translate(0, len * 0.5, 0);
      bGeo.rotateZ(tilt);
      bGeo.rotateY(yaw);
      bGeo.translate(0, height * 0.46, 0);
      wood.push(bGeo);

      const tx = Math.sin(tilt) * Math.cos(yaw) * len * 0.78;
      const tz = -Math.sin(tilt) * Math.sin(yaw) * len * 0.78;
      const ty = height * 0.46 + Math.cos(tilt) * len * 0.85;

      const cw = species === 'birch' ? 5.4 : 6.8;
      for (let c = 0; c < 2; c++) {
        const card = createArchedCard(cw, cw * 0.94, 0.14);
        card.translate(0, -cw * 0.42, 0);
        card.rotateX((rng() - 0.5) * 0.5);
        card.rotateY(c * Math.PI * 0.5 + yaw);
        card.translate(tx, ty, tz);
        leaf.push(card);
      }
    }
  } else if (species === 'palm') {
    // Gracefully curved ringed coconut palm trunk + 9 arching feathery frond cards
    const segs = 6;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.9, 4.5, 0.4),
      new THREE.Vector3(1.8, 9.5, 0.9),
      new THREE.Vector3(2.4, 14.5, 1.1)
    ]);
    const trunk = new THREE.TubeGeometry(curve, segs, 0.34, 6, false);
    wood.push(trunk);

    const crownPt = curve.getPoint(1);
    const fronds = 9;
    for (let f = 0; f < fronds; f++) {
      const yaw = (f / fronds) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const droop = 0.75 + (f % 3) * 0.22;
      const frond = createArchedCard(2.6, 6.8, 0.48);
      frond.rotateX(droop);
      frond.rotateY(yaw);
      frond.translate(crownPt.x, crownPt.y - 0.25, crownPt.z);
      leaf.push(frond);
    }
  } else if (species === 'shrub' || species === 'sapling') {
    const scale = species === 'sapling' ? 1.35 : 0.85;
    const stem = new THREE.CylinderGeometry(0.05, 0.11, 2.2 * scale, 4);
    stem.translate(0, 1.1 * scale, 0);
    wood.push(stem);
    for (let c = 0; c < 4; c++) {
      const card = createArchedCard(3.2 * scale, 2.8 * scale, 0.16);
      card.rotateX(0.32);
      card.rotateY((c / 4) * Math.PI + rng() * 0.2);
      card.translate(0, 0.3 * scale, 0);
      leaf.push(card);
    }
  } else if (species === 'dead') {
    // Weathered silver snag trunk with bare jagged forked limbs
    const trunk = new THREE.CylinderGeometry(0.09, 0.46, 14.5, 5);
    trunk.translate(0, 7.25, 0);
    wood.push(trunk);
    for (let b = 0; b < 5; b++) {
      const len = 2.6 + rng() * 2.8;
      const limb = new THREE.CylinderGeometry(0.04, 0.12, len, 4);
      limb.translate(0, len * 0.5, 0);
      limb.rotateZ(0.6 + rng() * 0.4);
      limb.rotateY((b / 5) * Math.PI * 2);
      limb.translate(0, 4.5 + b * 1.9, 0);
      wood.push(limb);
    }
  }

  return {
    woodGeo: wood.length ? mergeWoodGeos(wood) : null,
    leafGeo: leaf.length ? mergeWoodGeos(leaf) : null
  };
}

export function createVegetationSystem(biome, graphicsPreset) {
  const root = new THREE.Group();

  // Shared high-res procedural bark & alpha-tested botanical spray atlases
  const darkBarkMat = new THREE.MeshStandardMaterial({
    map: createBarkTexture('#493728', '#68503c', false),
    roughness: 0.92,
    metalness: 0.02
  });
  const birchBarkMat = new THREE.MeshStandardMaterial({
    map: createBarkTexture('#dad6ce', '#262320', true),
    roughness: 0.86,
    metalness: 0.02
  });
  const deadBarkMat = new THREE.MeshStandardMaterial({
    map: createBarkTexture('#6f6c66', '#45433f', false),
    roughness: 0.96,
    metalness: 0.0
  });

  const makeLeafMat = (kind) =>
    new THREE.MeshStandardMaterial({
      map: createBotanicalSprayTexture(kind),
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0
    });

  const leafMats = {
    pine: makeLeafMat('pine'),
    spruce: makeLeafMat('spruce'),
    fir: makeLeafMat('fir'),
    cedar: makeLeafMat('pine'),
    oak: makeLeafMat('oak'),
    birch: makeLeafMat('birch'),
    palm: makeLeafMat('palm'),
    shrub: makeLeafMat('shrub'),
    sapling: makeLeafMat('birch')
  };

  // Pre-build reusable realistic botanical geometries ONCE
  const speciesNames = ['pine', 'spruce', 'fir', 'cedar', 'oak', 'birch', 'palm', 'shrub', 'sapling', 'dead'];
  const prototypes = {};
  for (const s of speciesNames) {
    prototypes[s] = buildSpecies(s);
  }

  let activeMeshes = [];
  let currentBiome = biome;
  let currentRatio = graphicsPreset.treeRatio;
  let totalCount = 0;

  function rebuild(nextBiome = currentBiome, treeRatio = currentRatio) {
    // Clean old instanced meshes cleanly (zero memory leak!)
    for (const m of activeMeshes) {
      root.remove(m);
      m.dispose();
    }
    activeMeshes = [];
    currentBiome = nextBiome;
    currentRatio = treeRatio;
    totalCount = 0;

    const allowed = nextBiome.flora || ['pine', 'oak', 'shrub'];
    const rng = seededRandom(nextBiome.id.length * 4099 + 77);
    const maxTrees = Math.round((nextBiome.id === 'desert' ? 320 : 1280) * treeRatio);

    const buckets = {};
    for (const s of allowed) {
      buckets[s] = { mats: [], cols: [] };
    }

    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    const attempts = maxTrees * 7;

    for (let i = 0; i < attempts && totalCount < maxTrees; i++) {
      const x = (rng() * 2 - 1) * 1900;
      const z = (rng() * 2 - 1) * 1900;

      // Ecological exclusion rules
      if (isCityZone(x, z) || isAirbaseZone(x, z, 30)) continue;
      const h = getTerrainHeight(x, z, nextBiome.id);

      if (nextBiome.hasOcean && h < 5.5) continue;
      if (h > nextBiome.palette.snowLine + 24) continue;

      const n = getTerrainNormal(x, z, 6.0, nextBiome.id);
      if (n.y < 0.78) continue; // Keep sheer rocky cliffs free of trees

      // Natural forest groves & meadows via FBM moisture field
      const moisture = fbm2D(x * 0.0036 + 5.2, z * 0.0036 - 2.9, 3);
      if (nextBiome.id === 'desert') {
        if (h > 48 || moisture < 0.14) continue;
      } else if (moisture < -0.18 && rng() > 0.1) {
        continue;
      }

      // Pick biome- & elevation-appropriate species
      let species = allowed[Math.floor(rng() * allowed.length)];
      if (nextBiome.id === 'tropical' && h < 16 && allowed.includes('palm')) {
        species = rng() < 0.72 ? 'palm' : 'shrub';
      } else if (h > nextBiome.palette.snowLine - 36 && allowed.includes('spruce')) {
        species = rng() < 0.72 ? 'spruce' : (rng() < 0.88 && allowed.includes('fir')) ? 'fir' : allowed.includes('dead') ? 'dead' : 'spruce';
      } else if (moisture > 0.25 && allowed.includes('shrub') && rng() < 0.25) {
        species = 'shrub';
      } else if (rng() < 0.05 && allowed.includes('dead')) {
        species = 'dead';
      }
      if (!buckets[species]) species = allowed[0];

      const scaleBase = species === 'shrub' ? 0.9 + rng() * 0.9 : 0.78 + rng() * 0.85;
      dummy.position.set(x, h - 0.35, z);
      dummy.rotation.set((rng() - 0.5) * 0.06, rng() * Math.PI * 2, (rng() - 0.5) * 0.06);
      dummy.scale.set(
        scaleBase * (0.88 + rng() * 0.24),
        scaleBase * (0.86 + rng() * 0.32),
        scaleBase * (0.88 + rng() * 0.24)
      );
      dummy.updateMatrix();

      const tint = 0.84 + rng() * 0.3;
      tmpCol.setRGB(tint * (0.94 + rng() * 0.1), tint, tint * (0.9 + rng() * 0.12));

      buckets[species].mats.push(dummy.matrix.clone());
      buckets[species].cols.push(tmpCol.clone());
      totalCount++;
    }

    for (const s of allowed) {
      const b = buckets[s];
      if (b.mats.length === 0) continue;
      const proto = prototypes[s];

      if (proto.woodGeo) {
        const barkMat = s === 'birch' ? birchBarkMat : s === 'dead' ? deadBarkMat : darkBarkMat;
        const wMesh = new THREE.InstancedMesh(proto.woodGeo, barkMat, b.mats.length);
        for (let i = 0; i < b.mats.length; i++) wMesh.setMatrixAt(i, b.mats[i]);
        wMesh.instanceMatrix.needsUpdate = true;
        wMesh.castShadow = false;
        root.add(wMesh);
        activeMeshes.push(wMesh);
      }

      if (proto.leafGeo && leafMats[s]) {
        const lMesh = new THREE.InstancedMesh(proto.leafGeo, leafMats[s], b.mats.length);
        for (let i = 0; i < b.mats.length; i++) {
          lMesh.setMatrixAt(i, b.mats[i]);
          lMesh.setColorAt(i, b.cols[i]);
        }
        lMesh.instanceMatrix.needsUpdate = true;
        if (lMesh.instanceColor) lMesh.instanceColor.needsUpdate = true;
        lMesh.castShadow = false;
        root.add(lMesh);
        activeMeshes.push(lMesh);
      }
    }
  }

  rebuild(biome, graphicsPreset.treeRatio);

  // Subtle global breeze sway
  function update(time) {
    root.rotation.z = Math.sin(time * 0.55) * 0.00025;
  }

  return { group: root, rebuild, update, getCount: () => totalCount };
}
