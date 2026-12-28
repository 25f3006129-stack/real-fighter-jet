// Deterministic hash, value noise, FBM, and ridged multifractal utilities

export function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz) * 2.0 - 1.0;
}

export function fbm2D(x, z, octaves = 5, lacunarity = 2.03, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq);
    norm += amp;
    // Slight octave rotation removes axis-aligned grid artifacts
    const nx = x * 0.8 - z * 0.6;
    const nz = x * 0.6 + z * 0.8;
    x = nx;
    z = nz;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

// Musgrave-style Ridged Multifractal: sharp eroded canyon ridges & jagged rock spines
export function ridgedFbm2D(x, z, octaves = 6, lacunarity = 2.12, gain = 0.52) {
  let sum = 0;
  let freq = 1.0;
  let amp = 0.5;
  let weight = 1.0;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    let n = 1.0 - Math.abs(valueNoise2D(x * freq, z * freq));
    n = n * n; // sharpen crests
    n *= weight;
    weight = Math.min(1.0, Math.max(0.0, n * 1.9));
    sum += n * amp;
    norm += amp;

    const nx = x * 0.82 - z * 0.57;
    const nz = x * 0.57 + z * 0.82;
    x = nx;
    z = nz;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function clamp(x, minVal, maxVal) {
  return Math.max(minVal, Math.min(maxVal, x));
}
