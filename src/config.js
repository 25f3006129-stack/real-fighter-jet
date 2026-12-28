import { fbm2D, ridgedFbm2D, smoothstep, clamp } from './noise.js';

export const WORLD = {
  terrainSize: 4200,
  terrainSegments: 220,
  oceanSize: 9000,
  cityCenter: { x: -340, z: -40 },
  cityBaseY: 11.5,
  seaLevel: 0.0,
  cloudBase: 265,
  cloudTop: 650,
  maxRadius: 1950
};

export const TIME_PRESETS = {
  golden: {
    name: 'Golden Storm',
    sunDir: [0.62, 0.25, -0.74],
    sunColor: [1.0, 0.80, 0.56],
    sunIntensity: 3.1,
    skyZenith: [0.10, 0.22, 0.44],
    skyHorizon: [0.84, 0.60, 0.42],
    fogColor: [0.52, 0.44, 0.42],
    fogDensity: 0.00029,
    hemiSky: [0.56, 0.68, 0.88],
    hemiGround: [0.24, 0.19, 0.15],
    hemiIntensity: 1.05,
    ambientNight: 0.0,
    cloudLight: [1.0, 0.88, 0.72],
    cloudShadow: [0.11, 0.16, 0.28],
    waterDeep: [0.015, 0.068, 0.115],
    waterScatter: [0.05, 0.28, 0.32],
    exposure: 1.06,
    anamorphicTint: [0.58, 0.80, 1.0]
  },
  sunset: {
    name: 'Crimson Dusk',
    sunDir: [0.70, 0.125, -0.70],
    sunColor: [1.0, 0.52, 0.28],
    sunIntensity: 2.9,
    skyZenith: [0.08, 0.11, 0.28],
    skyHorizon: [0.95, 0.40, 0.26],
    fogColor: [0.46, 0.28, 0.29],
    fogDensity: 0.00048,
    hemiSky: [0.62, 0.42, 0.52],
    hemiGround: [0.16, 0.10, 0.10],
    hemiIntensity: 0.85,
    ambientNight: 0.22,
    cloudLight: [1.0, 0.62, 0.44],
    cloudShadow: [0.13, 0.12, 0.24],
    waterDeep: [0.012, 0.036, 0.082],
    waterScatter: [0.08, 0.18, 0.24],
    exposure: 1.04,
    anamorphicTint: [1.0, 0.62, 0.46]
  },
  noon: {
    name: 'High Maritime',
    sunDir: [0.44, 0.62, -0.65],
    sunColor: [1.0, 0.96, 0.88],
    sunIntensity: 3.3,
    skyZenith: [0.11, 0.34, 0.68],
    skyHorizon: [0.66, 0.80, 0.92],
    fogColor: [0.58, 0.72, 0.84],
    fogDensity: 0.00032,
    hemiSky: [0.72, 0.84, 0.98],
    hemiGround: [0.28, 0.26, 0.22],
    hemiIntensity: 1.2,
    ambientNight: 0.0,
    cloudLight: [0.98, 0.98, 1.0],
    cloudShadow: [0.30, 0.38, 0.49],
    waterDeep: [0.012, 0.095, 0.165],
    waterScatter: [0.04, 0.34, 0.39],
    exposure: 0.98,
    anamorphicTint: [0.64, 0.88, 1.0]
  },
  night: {
    name: 'Neon Harbor',
    sunDir: [0.55, 0.28, -0.78],
    sunColor: [0.58, 0.72, 0.98],
    sunIntensity: 1.05,
    skyZenith: [0.015, 0.025, 0.06],
    skyHorizon: [0.07, 0.11, 0.19],
    fogColor: [0.045, 0.07, 0.125],
    fogDensity: 0.00046,
    hemiSky: [0.18, 0.26, 0.44],
    hemiGround: [0.08, 0.06, 0.07],
    hemiIntensity: 0.62,
    ambientNight: 1.0,
    cloudLight: [0.30, 0.38, 0.56],
    cloudShadow: [0.025, 0.035, 0.068],
    waterDeep: [0.004, 0.018, 0.042],
    waterScatter: [0.01, 0.06, 0.11],
    exposure: 1.22,
    anamorphicTint: [0.36, 0.78, 1.0]
  }
};

export const QUALITY_PRESETS = {
  ultra: { pixelRatioCap: 1.75, cloudScale: 0.5, cloudSteps: 34, ssrSteps: 28, raySteps: 36, vaporSteps: 22 },
  high: { pixelRatioCap: 1.35, cloudScale: 0.42, cloudSteps: 24, ssrSteps: 20, raySteps: 26, vaporSteps: 16 },
  perf: { pixelRatioCap: 1.0, cloudScale: 0.32, cloudSteps: 16, ssrSteps: 12, raySteps: 18, vaporSteps: 12 }
};

// Returns 0..1 mask where 1 = flat harbor peninsula reserved for the coastal city
export function getCityPlateauMask(x, z) {
  const dx = (x - (-355)) / 245;
  const dz = (z - (-30)) / 345;
  const box = Math.max(Math.abs(dx), Math.abs(dz));
  return 1.0 - smoothstep(0.74, 1.08, box);
}

// Returns true when inside the paved city footprint (keeps foliage out)
export function isCityZone(x, z) {
  return x > -610 && x < -100 && z > -390 && z < 340;
}

// Deterministic terrain heightfield shared by mesh, foliage, physics & targets
// Creates a wide coastal bay facing West to the city harbor & East/North to dramatic ridged canyons
export function getTerrainHeight(x, z) {
  // Distance from central bay corridor (open ocean for SSR reflections & bridge)
  const bayDx = (x - 45) / 260;
  const bayDz = (z - 120) / 560;
  const bayDist = Math.sqrt(bayDx * bayDx + bayDz * bayDz);

  // Southern open ocean approach
  const southOpen = smoothstep(-280, 380, z) * (1.0 - smoothstep(260, 740, Math.abs(x - 10)));

  // Canyon river gorge carving diagonally from North-East into the bay
  const gorgeCurve = Math.sin(z * 0.0045) * 95 + 210 + (z * 0.25);
  const gorgeDist = Math.abs(x - gorgeCurve);
  const gorgeCarve = (1.0 - smoothstep(55, 195, gorgeDist)) * smoothstep(-100, -520, z);

  // Base landmass elevation mask (ocean in bay/center/south, high canyon ridges on East/North/West)
  const landEast = smoothstep(220, 560, x + Math.sin(z * 0.0032) * 85);
  const landNorth = smoothstep(-290, -700, z + Math.cos(x * 0.0028) * 90);
  const landWest = smoothstep(-490, -880, x - Math.sin(z * 0.0026) * 75);
  const rawLand = Math.max(landEast, landNorth, landWest);

  // Ridged multifractal rock spine (Musgrave-style sharp canyon rock)
  const warpX = x + fbm2D(x * 0.0012, z * 0.0012, 3) * 190;
  const warpZ = z + fbm2D(x * 0.0012 + 37.1, z * 0.0012 - 19.7, 3) * 190;
  const ridgeMain = ridgedFbm2D(warpX * 0.00165, warpZ * 0.00165, 6);
  const ridgeDetail = ridgedFbm2D(warpX * 0.0052 + 12.4, warpZ * 0.0052 + 4.8, 4);
  const broad = fbm2D(x * 0.0009, z * 0.0009, 4) * 0.5 + 0.5;

  // Dramatic canyon walls & layered plateaus
  let cliff = Math.pow(clamp(ridgeMain, 0, 1), 1.38) * 285 + ridgeDetail * 42 + broad * 58;
  // Subtle geological terrace stepping (sedimentary rock strata shelves)
  const stepH = 38.0;
  const terraced = Math.floor(cliff / stepH) * stepH + smoothstep(0.18, 0.85, (cliff % stepH) / stepH) * stepH;
  cliff = cliff * 0.62 + terraced * 0.38;

  // Sculpt ocean basin down to -42m
  const baySuppress = Math.max(1.0 - smoothstep(0.65, 1.35, bayDist), southOpen * 0.85);
  let h = -36 + rawLand * (cliff + 38);
  h -= baySuppress * 28 * (1.0 - rawLand * 0.55);
  h -= gorgeCarve * 125;

  // Keep coastal western flank behind the city dramatic as a backdrop mountain range
  if (x < -580) {
    const backdrop = smoothstep(-580, -960, x);
    h = Math.max(h, -10 + backdrop * (75 + ridgeMain * 230));
  }

  // Harbor seawall plateau for the procedural city right at water's edge
  const cityMask = getCityPlateauMask(x, z);
  if (cityMask > 0.001) {
    h = h * (1.0 - cityMask) + WORLD.cityBaseY * cityMask;
  }

  // Keep far edge softly rising or falling to ocean horizon
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > 1680) {
    const edgeFade = smoothstep(1680, 2080, edgeDist);
    h = h * (1.0 - edgeFade) + (-22) * edgeFade;
  }

  // Keep small rocky islands in the bay for scale & reflections
  const isl1 = 1.0 - smoothstep(24, 72, Math.hypot(x - 190, z - 240));
  const isl2 = 1.0 - smoothstep(18, 56, Math.hypot(x - 320, z - 60));
  if (isl1 > 0.01) h = Math.max(h, -8 + isl1 * (36 + ridgeDetail * 24));
  if (isl2 > 0.01) h = Math.max(h, -8 + isl2 * (26 + ridgeDetail * 18));

  return h;
}

export function getTerrainNormal(x, z, eps = 4.0) {
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}
