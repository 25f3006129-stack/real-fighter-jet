import { fbm2D, ridgedFbm2D, smoothstep, clamp } from '../noise.js';

export const WORLD_CONFIG = {
  terrainSize: 5200,
  terrainSegments: 216,
  oceanSize: 10500,
  seaLevel: 0.0,
  maxRadius: 2350
};

// 8 Distinct Weather & Atmosphere Presets — dramatically reduced clear-weather fog!
export const WEATHER_PRESETS = {
  clear_morning: {
    name: 'Clear Morning',
    sunDir: [0.68, 0.30, -0.66],
    sunColor: [1.0, 0.89, 0.72],
    sunIntensity: 3.15,
    skyZenith: [0.11, 0.28, 0.58],
    skyHorizon: [0.76, 0.76, 0.72],
    fogColor: [0.66, 0.72, 0.78],
    fogDensity: 0.00014,
    hemiSky: [0.62, 0.76, 0.94],
    hemiGround: [0.28, 0.25, 0.20],
    hemiIntensity: 1.15,
    ambientNight: 0.0,
    cloudLight: [1.0, 0.95, 0.86],
    cloudShadow: [0.34, 0.42, 0.56],
    cloudDensity: 0.55,
    cloudBase: 360,
    cloudTop: 720,
    waterDeep: [0.015, 0.088, 0.145],
    waterScatter: [0.05, 0.34, 0.38],
    waveScale: 0.72,
    exposure: 1.0,
    anamorphicTint: [0.7, 0.86, 1.0],
    precipitation: 'none',
    tempC: 11,
    windSpeed: 6
  },
  sunny_afternoon: {
    name: 'Sunny Afternoon',
    sunDir: [0.42, 0.64, -0.64],
    sunColor: [1.0, 0.97, 0.90],
    sunIntensity: 3.35,
    skyZenith: [0.09, 0.33, 0.72],
    skyHorizon: [0.64, 0.80, 0.94],
    fogColor: [0.62, 0.76, 0.88],
    fogDensity: 0.00011,
    hemiSky: [0.72, 0.84, 0.98],
    hemiGround: [0.30, 0.27, 0.22],
    hemiIntensity: 1.25,
    ambientNight: 0.0,
    cloudLight: [1.0, 1.0, 1.0],
    cloudShadow: [0.38, 0.47, 0.60],
    cloudDensity: 0.48,
    cloudBase: 410,
    cloudTop: 780,
    waterDeep: [0.01, 0.095, 0.18],
    waterScatter: [0.04, 0.36, 0.44],
    waveScale: 0.65,
    exposure: 0.96,
    anamorphicTint: [0.72, 0.9, 1.0],
    precipitation: 'none',
    tempC: 21,
    windSpeed: 5
  },
  golden_sunset: {
    name: 'Golden Sunset',
    sunDir: [0.72, 0.16, -0.67],
    sunColor: [1.0, 0.64, 0.36],
    sunIntensity: 3.05,
    skyZenith: [0.10, 0.15, 0.36],
    skyHorizon: [0.94, 0.52, 0.32],
    fogColor: [0.62, 0.44, 0.38],
    fogDensity: 0.00017,
    hemiSky: [0.64, 0.52, 0.60],
    hemiGround: [0.22, 0.16, 0.12],
    hemiIntensity: 0.96,
    ambientNight: 0.16,
    cloudLight: [1.0, 0.72, 0.50],
    cloudShadow: [0.20, 0.20, 0.34],
    cloudDensity: 0.72,
    cloudBase: 340,
    cloudTop: 710,
    waterDeep: [0.012, 0.048, 0.095],
    waterScatter: [0.08, 0.22, 0.28],
    waveScale: 0.88,
    exposure: 1.04,
    anamorphicTint: [1.0, 0.68, 0.48],
    precipitation: 'none',
    tempC: 16,
    windSpeed: 8
  },
  cloudy_evening: {
    name: 'Cloudy Evening',
    sunDir: [0.55, 0.20, -0.81],
    sunColor: [0.85, 0.76, 0.72],
    sunIntensity: 1.85,
    skyZenith: [0.16, 0.21, 0.32],
    skyHorizon: [0.46, 0.48, 0.54],
    fogColor: [0.38, 0.42, 0.48],
    fogDensity: 0.00024,
    hemiSky: [0.48, 0.54, 0.66],
    hemiGround: [0.16, 0.16, 0.18],
    hemiIntensity: 1.05,
    ambientNight: 0.28,
    cloudLight: [0.76, 0.78, 0.84],
    cloudShadow: [0.20, 0.24, 0.32],
    cloudDensity: 0.92,
    cloudBase: 300,
    cloudTop: 680,
    waterDeep: [0.012, 0.042, 0.072],
    waterScatter: [0.04, 0.14, 0.18],
    waveScale: 0.95,
    exposure: 1.12,
    anamorphicTint: [0.68, 0.78, 0.96],
    precipitation: 'none',
    tempC: 10,
    windSpeed: 12
  },
  rainstorm: {
    name: 'Rainstorm',
    sunDir: [0.48, 0.36, -0.80],
    sunColor: [0.68, 0.76, 0.88],
    sunIntensity: 1.45,
    skyZenith: [0.12, 0.16, 0.22],
    skyHorizon: [0.34, 0.39, 0.45],
    fogColor: [0.30, 0.35, 0.41],
    fogDensity: 0.00038,
    hemiSky: [0.40, 0.46, 0.56],
    hemiGround: [0.13, 0.14, 0.16],
    hemiIntensity: 0.98,
    ambientNight: 0.35,
    cloudLight: [0.58, 0.63, 0.72],
    cloudShadow: [0.12, 0.15, 0.22],
    cloudDensity: 1.12,
    cloudBase: 265,
    cloudTop: 660,
    waterDeep: [0.008, 0.032, 0.058],
    waterScatter: [0.03, 0.12, 0.15],
    waveScale: 1.42,
    exposure: 1.16,
    anamorphicTint: [0.52, 0.76, 0.98],
    precipitation: 'rain',
    tempC: 8,
    windSpeed: 18
  },
  thunderstorm: {
    name: 'Thunderstorm',
    sunDir: [0.45, 0.30, -0.84],
    sunColor: [0.62, 0.70, 0.90],
    sunIntensity: 1.15,
    skyZenith: [0.06, 0.08, 0.14],
    skyHorizon: [0.22, 0.26, 0.34],
    fogColor: [0.19, 0.23, 0.30],
    fogDensity: 0.00042,
    hemiSky: [0.28, 0.34, 0.46],
    hemiGround: [0.09, 0.10, 0.12],
    hemiIntensity: 0.85,
    ambientNight: 0.56,
    cloudLight: [0.46, 0.52, 0.66],
    cloudShadow: [0.06, 0.08, 0.14],
    cloudDensity: 1.28,
    cloudBase: 245,
    cloudTop: 680,
    waterDeep: [0.005, 0.022, 0.042],
    waterScatter: [0.02, 0.08, 0.12],
    waveScale: 1.72,
    exposure: 1.22,
    anamorphicTint: [0.45, 0.74, 1.0],
    precipitation: 'thunder',
    tempC: 6,
    windSpeed: 24
  },
  snowstorm: {
    name: 'Snowstorm',
    sunDir: [0.46, 0.42, -0.78],
    sunColor: [0.88, 0.93, 1.0],
    sunIntensity: 1.65,
    skyZenith: [0.36, 0.44, 0.56],
    skyHorizon: [0.68, 0.74, 0.82],
    fogColor: [0.60, 0.67, 0.76],
    fogDensity: 0.00042,
    hemiSky: [0.68, 0.76, 0.88],
    hemiGround: [0.42, 0.46, 0.54],
    hemiIntensity: 1.12,
    ambientNight: 0.08,
    cloudLight: [0.88, 0.92, 0.98],
    cloudShadow: [0.42, 0.48, 0.58],
    cloudDensity: 1.08,
    cloudBase: 270,
    cloudTop: 640,
    waterDeep: [0.02, 0.065, 0.11],
    waterScatter: [0.08, 0.18, 0.24],
    waveScale: 1.18,
    exposure: 0.96,
    anamorphicTint: [0.78, 0.9, 1.0],
    precipitation: 'snow',
    tempC: -12,
    windSpeed: 19
  },
  moonlit_night: {
    name: 'Moonlit Night',
    sunDir: [0.55, 0.34, -0.76],
    sunColor: [0.64, 0.76, 1.0],
    sunIntensity: 1.0,
    skyZenith: [0.015, 0.028, 0.068],
    skyHorizon: [0.075, 0.12, 0.21],
    fogColor: [0.055, 0.082, 0.14],
    fogDensity: 0.00022,
    hemiSky: [0.20, 0.29, 0.48],
    hemiGround: [0.08, 0.07, 0.09],
    hemiIntensity: 0.68,
    ambientNight: 1.0,
    cloudLight: [0.34, 0.42, 0.60],
    cloudShadow: [0.03, 0.04, 0.08],
    cloudDensity: 0.64,
    cloudBase: 360,
    cloudTop: 720,
    waterDeep: [0.005, 0.018, 0.042],
    waterScatter: [0.015, 0.065, 0.12],
    waveScale: 0.78,
    exposure: 1.24,
    anamorphicTint: [0.42, 0.78, 1.0],
    precipitation: 'none',
    tempC: 4,
    windSpeed: 7
  }
};

// LOW / MEDIUM / ULTRA Graphics Presets (meaningful, measurable changes!)
export const GRAPHICS_PRESETS = {
  low: {
    label: 'LOW',
    pixelRatioCap: 1.0,
    cloudScale: 0.28,
    cloudSteps: 12,
    ssrSteps: 0,
    raySteps: 10,
    vaporSteps: 8,
    treeRatio: 0.32,
    shadowMapSize: 0,
    allowSSR: false,
    allowClouds: false,
    allowGodRays: false,
    allowAnamorphic: false
  },
  medium: {
    label: 'MEDIUM',
    pixelRatioCap: 1.25,
    cloudScale: 0.38,
    cloudSteps: 20,
    ssrSteps: 16,
    raySteps: 18,
    vaporSteps: 14,
    treeRatio: 0.68,
    shadowMapSize: 1024,
    allowSSR: true,
    allowClouds: true,
    allowGodRays: true,
    allowAnamorphic: true
  },
  ultra: {
    label: 'ULTRA',
    pixelRatioCap: 1.75,
    cloudScale: 0.5,
    cloudSteps: 32,
    ssrSteps: 28,
    raySteps: 32,
    vaporSteps: 20,
    treeRatio: 1.0,
    shadowMapSize: 2048,
    allowSSR: true,
    allowClouds: true,
    allowGodRays: true,
    allowAnamorphic: true
  }
};

// 5 Distinct World Environments (each with unique topography, airbase runway, ground materials, and flora)
export const BIOMES = {
  coastal: {
    id: 'coastal',
    name: 'Coastal Metropolis',
    description: 'Skyscraper harbor, cable-stayed bridge, forested canyon coast, and ocean airbase.',
    defaultWeather: 'sunny_afternoon',
    hasCity: true,
    hasOcean: true,
    frozenLakes: false,
    airbase: { x: -45, z: 540, y: 12.5, heading: 0, length: 420, width: 38 },
    flora: ['pine', 'spruce', 'oak', 'birch', 'cedar', 'shrub', 'sapling', 'dead'],
    palette: {
      grass: [0.16, 0.28, 0.12],
      soil: [0.29, 0.22, 0.15],
      gravel: [0.36, 0.35, 0.33],
      mud: [0.18, 0.15, 0.11],
      sand: [0.58, 0.51, 0.39],
      stone: [0.34, 0.33, 0.32],
      rockAlt: [0.44, 0.31, 0.22],
      snow: [0.84, 0.88, 0.92],
      moss: [0.14, 0.26, 0.14],
      snowLine: 255
    }
  },
  alpine: {
    id: 'alpine',
    name: 'Alpine Mountains',
    description: 'Towering snow-capped granite peaks, glacial valleys, conifer forests, and mountain strip.',
    defaultWeather: 'clear_morning',
    hasCity: false,
    hasOcean: true,
    frozenLakes: false,
    airbase: { x: 0, z: 420, y: 34.0, heading: 0, length: 440, width: 36 },
    flora: ['spruce', 'pine', 'fir', 'cedar', 'birch', 'shrub', 'sapling', 'dead'],
    palette: {
      grass: [0.17, 0.29, 0.14],
      soil: [0.26, 0.20, 0.14],
      gravel: [0.42, 0.42, 0.43],
      mud: [0.19, 0.16, 0.13],
      sand: [0.46, 0.44, 0.38],
      stone: [0.36, 0.38, 0.42],
      rockAlt: [0.24, 0.26, 0.30],
      snow: [0.88, 0.91, 0.95],
      moss: [0.16, 0.25, 0.15],
      snowLine: 182
    }
  },
  tropical: {
    id: 'tropical',
    name: 'Tropical Islands',
    description: 'Emerald volcanic archipelago, sandy beaches, turquoise reefs, palms, and island airstrip.',
    defaultWeather: 'sunny_afternoon',
    hasCity: false,
    hasOcean: true,
    frozenLakes: false,
    airbase: { x: 0, z: 320, y: 8.5, heading: 0, length: 400, width: 34 },
    flora: ['palm', 'oak', 'shrub', 'sapling'],
    palette: {
      grass: [0.16, 0.36, 0.13],
      soil: [0.30, 0.21, 0.13],
      gravel: [0.48, 0.44, 0.36],
      mud: [0.22, 0.17, 0.12],
      sand: [0.76, 0.68, 0.49],
      stone: [0.28, 0.27, 0.25],
      rockAlt: [0.34, 0.28, 0.22],
      snow: [0.76, 0.78, 0.76],
      moss: [0.12, 0.31, 0.12],
      snowLine: 450
    }
  },
  desert: {
    id: 'desert',
    name: 'Desert Canyon',
    description: 'Red sandstone mesas, sweeping dunes, deep carved gorges, sparse desert scrub, and base.',
    defaultWeather: 'golden_sunset',
    hasCity: false,
    hasOcean: false,
    frozenLakes: false,
    airbase: { x: 0, z: 460, y: 26.0, heading: 0, length: 460, width: 40 },
    flora: ['dead', 'shrub', 'palm'],
    palette: {
      grass: [0.36, 0.33, 0.18],
      soil: [0.56, 0.34, 0.20],
      gravel: [0.58, 0.42, 0.28],
      mud: [0.42, 0.24, 0.15],
      sand: [0.78, 0.60, 0.38],
      stone: [0.52, 0.29, 0.18],
      rockAlt: [0.64, 0.38, 0.24],
      snow: [0.80, 0.68, 0.54],
      moss: [0.32, 0.30, 0.16],
      snowLine: 600
    }
  },
  northern: {
    id: 'northern',
    name: 'Northern Wilderness',
    description: 'Snow-dusted taiga conifers, frozen alpine lakes, sharp basalt ridges, and northern base.',
    defaultWeather: 'snowstorm',
    hasCity: false,
    hasOcean: true,
    frozenLakes: true,
    airbase: { x: 0, z: 440, y: 22.0, heading: 0, length: 440, width: 38 },
    flora: ['spruce', 'fir', 'pine', 'birch', 'dead', 'shrub'],
    palette: {
      grass: [0.22, 0.26, 0.22],
      soil: [0.28, 0.25, 0.22],
      gravel: [0.44, 0.46, 0.50],
      mud: [0.22, 0.22, 0.24],
      sand: [0.56, 0.60, 0.66],
      stone: [0.26, 0.29, 0.34],
      rockAlt: [0.34, 0.37, 0.43],
      snow: [0.88, 0.92, 0.96],
      moss: [0.20, 0.26, 0.22],
      snowLine: 82
    }
  }
};

// Active biome reference (switched cleanly whenever player chooses a world location)
let activeBiomeId = 'coastal';

export function setActiveBiome(id) {
  if (BIOMES[id]) activeBiomeId = id;
  return BIOMES[activeBiomeId];
}

export function getActiveBiome() {
  return BIOMES[activeBiomeId];
}

// Runway + hangar + control tower flatness mask (0..1) so every biome airbase sits cleanly on flat graded ground
export function getAirbaseMask(x, z, biome = BIOMES[activeBiomeId]) {
  const ab = biome.airbase;
  const dx = Math.abs(x - (ab.x + 28));
  const dz = Math.abs(z - ab.z);
  const halfW = ab.width * 0.5 + 96;
  const halfL = ab.length * 0.5 + 108;
  const bx = Math.max(dx / halfW, dz / halfL);
  return 1.0 - smoothstep(0.76, 1.12, bx);
}

// Harbor city plateau mask (only active in coastal biome)
export function getCityPlateauMask(x, z) {
  if (activeBiomeId !== 'coastal') return 0;
  const dx = (x - -355) / 245;
  const dz = (z - -30) / 345;
  const box = Math.max(Math.abs(dx), Math.abs(dz));
  return 1.0 - smoothstep(0.74, 1.08, box);
}

export function isCityZone(x, z) {
  if (activeBiomeId !== 'coastal') return false;
  return x > -615 && x < -95 && z > -395 && z < 345;
}

export function isAirbaseZone(x, z, pad = 28) {
  const ab = BIOMES[activeBiomeId].airbase;
  return (
    Math.abs(x - ab.x) < ab.width * 0.5 + pad + 44 &&
    Math.abs(z - ab.z) < ab.length * 0.5 + pad + 60
  );
}

// Deterministic terrain heightfield shared identically by mesh, vegetation, physics, collision, airbases & AI!
export function getTerrainHeight(x, z, biomeId = activeBiomeId) {
  const biome = BIOMES[biomeId] || BIOMES.coastal;
  const warpX = x + fbm2D(x * 0.0011, z * 0.0011, 3) * 185;
  const warpZ = z + fbm2D(x * 0.0011 + 37.1, z * 0.0011 - 19.7, 3) * 185;
  const ridge = ridgedFbm2D(warpX * 0.00135, warpZ * 0.00135, 6);
  const ridgeFine = ridgedFbm2D(warpX * 0.0044 + 12.4, warpZ * 0.0044 + 4.8, 4);
  const broad = fbm2D(x * 0.00075, z * 0.00075, 4) * 0.5 + 0.5;

  let h = 0;

  if (biomeId === 'coastal') {
    const bayDx = (x - 45) / 290;
    const bayDz = (z - 120) / 580;
    const bayDist = Math.hypot(bayDx, bayDz);
    const southOpen = smoothstep(-240, 380, z) * (1.0 - smoothstep(260, 760, Math.abs(x - 10)));
    const gorgeCurve = Math.sin(z * 0.0042) * 95 + 240 + z * 0.22;
    const gorgeCarve = (1.0 - smoothstep(65, 220, Math.abs(x - gorgeCurve))) * smoothstep(-60, -520, z);

    const landEast = smoothstep(250, 620, x + Math.sin(z * 0.003) * 80);
    const landNorth = smoothstep(-290, -760, z + Math.cos(x * 0.0025) * 90);
    const landWest = smoothstep(-490, -900, x - Math.sin(z * 0.0024) * 70);
    const rawLand = Math.max(landEast, landNorth, landWest);

    let cliff = Math.pow(clamp(ridge, 0, 1), 1.32) * 320 + ridgeFine * 46 + broad * 68;
    const stepH = 44.0;
    const terr = Math.floor(cliff / stepH) * stepH + smoothstep(0.18, 0.85, (cliff % stepH) / stepH) * stepH;
    cliff = cliff * 0.68 + terr * 0.32;

    const baySuppress = Math.max(1.0 - smoothstep(0.65, 1.38, bayDist), southOpen * 0.72);
    h = -34 + rawLand * (cliff + 38);
    h -= baySuppress * 26 * (1.0 - rawLand * 0.55);
    h -= gorgeCarve * 125;

    if (x < -580) {
      const backdrop = smoothstep(-580, -960, x);
      h = Math.max(h, -8 + backdrop * (82 + ridge * 255));
    }

    const isl1 = 1.0 - smoothstep(26, 76, Math.hypot(x - 190, z - 240));
    const isl2 = 1.0 - smoothstep(22, 60, Math.hypot(x - 320, z - 60));
    if (isl1 > 0.01) h = Math.max(h, -8 + isl1 * (38 + ridgeFine * 24));
    if (isl2 > 0.01) h = Math.max(h, -8 + isl2 * (28 + ridgeFine * 18));

    const cityMask = getCityPlateauMask(x, z);
    if (cityMask > 0.001) {
      h = h * (1.0 - cityMask) + 11.5 * cityMask;
    }
  } else if (biomeId === 'alpine') {
    // Dramatic central glacier valley opening toward southern airbase + towering snow-capped peaks
    const valleyDist = Math.abs(x - Math.sin(z * 0.0022) * 190);
    const valleyOpen = 1.0 - smoothstep(115, 580, valleyDist);
    const peaks = Math.pow(clamp(ridge, 0, 1), 1.15) * 440 + ridgeFine * 62 + broad * 95;
    // Alpine river lake basin in the far north
    const lake = 1.0 - smoothstep(120, 340, Math.hypot(x - 120, z + 680));
    h = 18 + peaks * (1.0 - valleyOpen * 0.72) + valleyOpen * 16;
    h -= lake * 46;
  } else if (biomeId === 'tropical') {
    // Scattered volcanic emerald islands rising out of crystal blue ocean
    const archi = [
      { cx: 0, cz: 260, r: 340, peak: 115 },
      { cx: -620, cz: -180, r: 420, peak: 255 },
      { cx: 560, cz: -280, r: 380, peak: 235 },
      { cx: 120, cz: -880, r: 520, peak: 310 },
      { cx: -860, cz: 620, r: 290, peak: 160 }
    ];
    h = -28;
    for (const isl of archi) {
      const d = Math.hypot(x - isl.cx, z - isl.cz) / isl.r;
      if (d < 1.35) {
        const shape = Math.pow(Math.max(0, 1.0 - d * d), 1.35);
        const ih = -8 + shape * (isl.peak * (0.55 + ridge * 0.65) + ridgeFine * 26);
        h = Math.max(h, ih);
      }
    }
  } else if (biomeId === 'desert') {
    // Sweeping dunes, towering red-rock mesas & deep winding canyon gorge
    const canyonCenter = Math.sin(z * 0.0026) * 260 + Math.cos(z * 0.0011) * 120;
    const canyonCut = 1.0 - smoothstep(95, 290, Math.abs(x - canyonCenter));
    const dunes = Math.sin(x * 0.012 + Math.sin(z * 0.008) * 1.6) * 9.5 + broad * 32;
    let mesa = Math.pow(clamp(ridge, 0, 1), 0.92) * 290 + ridgeFine * 36;
    const stepH = 52.0;
    mesa = Math.floor(mesa / stepH) * stepH + smoothstep(0.12, 0.35, (mesa % stepH) / stepH) * stepH;
    h = 22 + mesa * (1.0 - canyonCut * 0.85) + dunes * (0.55 + canyonCut * 0.45);
    h -= canyonCut * 18;
  } else if (biomeId === 'northern') {
    // Taiga ridges, broad frozen glacial lakes & snow-capped peaks
    const lake1 = 1.0 - smoothstep(140, 320, Math.hypot(x + 280, z + 210));
    const lake2 = 1.0 - smoothstep(160, 380, Math.hypot(x - 360, z + 480));
    const ridgeMass = Math.pow(clamp(ridge, 0, 1), 1.18) * 340 + ridgeFine * 48 + broad * 55;
    h = 12 + ridgeMass;
    h = h * (1.0 - Math.max(lake1, lake2) * 0.92) - Math.max(lake1, lake2) * 4;
  }

  // Smooth flat military airbase runway plateau in EVERY biome
  const abMask = getAirbaseMask(x, z, biome);
  if (abMask > 0.001) {
    h = h * (1.0 - abMask) + biome.airbase.y * abMask;
  }

  // Gentle outer world rim fade
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge > 2180 && biome.hasOcean) {
    const fade = smoothstep(2180, 2550, edge);
    h = h * (1.0 - fade) + -20 * fade;
  }

  return h;
}

export function getTerrainNormal(x, z, eps = 4.5, biomeId = activeBiomeId) {
  const hL = getTerrainHeight(x - eps, z, biomeId);
  const hR = getTerrainHeight(x + eps, z, biomeId);
  const hD = getTerrainHeight(x, z - eps, biomeId);
  const hU = getTerrainHeight(x, z + eps, biomeId);
  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}
