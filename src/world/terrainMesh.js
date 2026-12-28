import * as THREE from 'three';
import { WORLD_CONFIG, getTerrainHeight, getCityPlateauMask, getAirbaseMask, getActiveBiome } from './biomes.js';
import { seededRandom } from '../noise.js';

const TERRAIN_VERT = /* glsl */ `
  attribute float aCityMask;
  attribute float aBaseMask;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vCityMask;
  varying float vBaseMask;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vCityMask = aCityMask;
    vBaseMask = aBaseMask;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Biome-aware PBR material blending: grass, soil, gravel, mud, sand, stone, rockAlt, snow, moss, asphalt/concrete
const TERRAIN_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;

  uniform vec3 uGrass;
  uniform vec3 uSoil;
  uniform vec3 uGravel;
  uniform vec3 uMud;
  uniform vec3 uSand;
  uniform vec3 uStone;
  uniform vec3 uRockAlt;
  uniform vec3 uSnow;
  uniform vec3 uMoss;
  uniform float uSnowLine;
  uniform float uHasFrozenLakes;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vCityMask;
  varying float vBaseMask;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.07;
      a *= 0.5;
    }
    return v;
  }

  float ridgedRock(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
      v += a * n * n;
      p *= 2.24;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float h = vWorldPos.y;
    float slope = 1.0 - clamp(N.y, 0.0, 1.0);

    // Multi-scale non-repeating detail coordinates
    float macro = fbm(vWorldPos.xz * 0.0045);
    float micro = fbm(vWorldPos.xz * 0.068 + macro * 2.2);
    float detail = ridgedRock(vWorldPos.xz * 0.036 + vec2(h * 0.04, 0.0));

    // Stratified cliff rock bands warped by noise
    float strata = sin((h + macro * 26.0) * 0.30) * 0.5 + 0.5;
    float fineStrata = sin((h + macro * 14.0) * 1.1) * 0.5 + 0.5;

    // Perturb shading normal with rock grain
    vec3 Np = normalize(N + vec3((micro - 0.5) * 0.34, (fineStrata - 0.5) * 0.22, (detail - 0.5) * 0.38));

    // Blend stone / rockAlt / gravel
    vec3 rockCol = mix(uStone, uRockAlt, smoothstep(0.22, 0.78, strata * 0.72 + detail * 0.42));
    rockCol = mix(rockCol, uGravel, smoothstep(0.55, 0.9, fineStrata) * 0.28);
    float creviceAO = smoothstep(0.14, 0.76, detail);
    rockCol *= mix(0.56, 1.08, creviceAO);

    // Lowland ground: moss / grass / soil / mud blend
    vec3 groundCol = mix(uGrass, uMoss, smoothstep(0.32, 0.78, macro));
    groundCol = mix(groundCol, uSoil, smoothstep(0.52, 0.85, micro) * 0.38);

    // Gentle slopes carry grass/soil; steep slopes expose rocky cliffs
    float rockMask = smoothstep(0.16, 0.42, slope);
    vec3 baseCol = mix(groundCol, rockCol, rockMask);
    float roughness = mix(0.88, 0.82, rockMask);

    // Sandy/muddy beach transition near water
    float shoreMask = 1.0 - smoothstep(0.5, 13.5, h);
    vec3 shoreCol = mix(uMud, uSand, smoothstep(0.25, 0.72, micro));
    baseCol = mix(baseCol, shoreCol, shoreMask * 0.82);
    roughness = mix(roughness, 0.32, 1.0 - smoothstep(-1.0, 5.0, h));

    // Elevation-driven snow cap (respects slope so sheer cliffs stay exposed dark stone)
    float snowFactor = smoothstep(uSnowLine - 28.0, uSnowLine + 32.0, h + (macro - 0.5) * 34.0) * (1.0 - smoothstep(0.34, 0.62, slope));
    baseCol = mix(baseCol, uSnow * (0.9 + 0.14 * micro), snowFactor);
    roughness = mix(roughness, 0.52, snowFactor);

    // Frozen glacial lakes in Northern Wilderness biome
    if (uHasFrozenLakes > 0.5 && h < 3.8) {
      float iceMask = 1.0 - smoothstep(1.2, 3.8, h);
      vec3 iceCol = mix(vec3(0.56, 0.72, 0.84), vec3(0.80, 0.88, 0.94), micro);
      baseCol = mix(baseCol, iceCol, iceMask * 0.88);
      roughness = mix(roughness, 0.16, iceMask);
    }

    // Paved harbor city concrete & airbase graded gravel/asphalt surround
    if (vCityMask > 0.05) {
      vec3 concrete = vec3(0.17, 0.18, 0.20);
      float grid = smoothstep(0.92, 0.99, abs(sin(vWorldPos.x * 0.09))) + smoothstep(0.92, 0.99, abs(sin(vWorldPos.z * 0.09)));
      concrete += vec3(0.05) * clamp(grid, 0.0, 1.0);
      baseCol = mix(baseCol, concrete, smoothstep(0.05, 0.55, vCityMask));
      roughness = mix(roughness, 0.70, vCityMask);
    }
    if (vBaseMask > 0.05) {
      vec3 graded = mix(uGravel * 0.78, vec3(0.24, 0.26, 0.28), 0.55);
      baseCol = mix(baseCol, graded, smoothstep(0.08, 0.65, vBaseMask));
    }

    // Sun & hemisphere lighting
    float NdotL = max(dot(Np, L), 0.0);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(Np, H), 0.0), mix(12.0, 72.0, 1.0 - roughness)) * (1.0 - roughness) * 0.55;
    vec3 ambient = mix(uHemiGround, uHemiSky, Np.y * 0.5 + 0.5) * mix(0.58, 1.0, creviceAO);

    vec3 lit = baseCol * (ambient + uSunColor * uSunIntensity * NdotL * 0.68) + uSunColor * spec * uSunIntensity * 0.4;

    if (h < 0.0 && uHasFrozenLakes < 0.5) {
      lit = mix(lit, vec3(0.015, 0.06, 0.095), clamp(-h / 28.0, 0.0, 0.85));
    }

    // Clean, restrained atmospheric haze (NEVER obscures mid-ground mountains during clear weather!)
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.65));
    float sunAlign = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 fogCol = mix(uFogColor, uSunColor * 0.86, sunAlign * 0.34 * (1.0 - uNightFactor * 0.7));
    gl_FragColor = vec4(mix(lit, fogCol, clamp(fogFactor, 0.0, 0.88)), 1.0);
  }
`;

export function createBiomeTerrain(weatherPreset, biome = getActiveBiome()) {
  const geo = new THREE.PlaneGeometry(
    WORLD_CONFIG.terrainSize,
    WORLD_CONFIG.terrainSize,
    WORLD_CONFIG.terrainSegments,
    WORLD_CONFIG.terrainSegments
  );
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uSunDir: { value: new THREE.Vector3(...weatherPreset.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(...weatherPreset.sunColor) },
    uSunIntensity: { value: weatherPreset.sunIntensity },
    uHemiSky: { value: new THREE.Color(...weatherPreset.hemiSky) },
    uHemiGround: { value: new THREE.Color(...weatherPreset.hemiGround) },
    uFogColor: { value: new THREE.Color(...weatherPreset.fogColor) },
    uFogDensity: { value: weatherPreset.fogDensity },
    uNightFactor: { value: weatherPreset.ambientNight },
    uGrass: { value: new THREE.Color(...biome.palette.grass) },
    uSoil: { value: new THREE.Color(...biome.palette.soil) },
    uGravel: { value: new THREE.Color(...biome.palette.gravel) },
    uMud: { value: new THREE.Color(...biome.palette.mud) },
    uSand: { value: new THREE.Color(...biome.palette.sand) },
    uStone: { value: new THREE.Color(...biome.palette.stone) },
    uRockAlt: { value: new THREE.Color(...biome.palette.rockAlt) },
    uSnow: { value: new THREE.Color(...biome.palette.snow) },
    uMoss: { value: new THREE.Color(...biome.palette.moss) },
    uSnowLine: { value: biome.palette.snowLine },
    uHasFrozenLakes: { value: biome.frozenLakes ? 1.0 : 0.0 }
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;

  // Natural faceted cliff boulders along ridges & shorelines
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const rockPos = rockGeo.attributes.position;
  for (let i = 0; i < rockPos.count; i++) {
    const x = rockPos.getX(i);
    const y = rockPos.getY(i);
    const z = rockPos.getZ(i);
    const s = 0.78 + 0.34 * Math.sin(x * 3.1 + y * 2.4 + z * 4.2);
    rockPos.setXYZ(i, x * s, y * s * 0.72, z * s);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x5c5854,
    roughness: 0.9,
    metalness: 0.04
  });
  const boulders = new THREE.InstancedMesh(rockGeo, rockMat, 220);

  function rebuildBiome(nextBiome) {
    const pos = geo.attributes.position;
    const cityMask = new Float32Array(pos.count);
    const baseMask = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getTerrainHeight(x, z, nextBiome.id));
      cityMask[i] = getCityPlateauMask(x, z);
      baseMask[i] = getAirbaseMask(x, z, nextBiome);
    }

    geo.setAttribute('aCityMask', new THREE.BufferAttribute(cityMask, 1));
    geo.setAttribute('aBaseMask', new THREE.BufferAttribute(baseMask, 1));
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    uniforms.uGrass.value.setRGB(...nextBiome.palette.grass);
    uniforms.uSoil.value.setRGB(...nextBiome.palette.soil);
    uniforms.uGravel.value.setRGB(...nextBiome.palette.gravel);
    uniforms.uMud.value.setRGB(...nextBiome.palette.mud);
    uniforms.uSand.value.setRGB(...nextBiome.palette.sand);
    uniforms.uStone.value.setRGB(...nextBiome.palette.stone);
    uniforms.uRockAlt.value.setRGB(...nextBiome.palette.rockAlt);
    uniforms.uSnow.value.setRGB(...nextBiome.palette.snow);
    uniforms.uMoss.value.setRGB(...nextBiome.palette.moss);
    uniforms.uSnowLine.value = nextBiome.palette.snowLine;
    uniforms.uHasFrozenLakes.value = nextBiome.frozenLakes ? 1.0 : 0.0;
    rockMat.color.setRGB(...nextBiome.palette.stone).multiplyScalar(1.15);

    // Scatter rocky outcrops
    const rng = seededRandom(nextBiome.id.charCodeAt(0) * 199);
    const dummy = new THREE.Object3D();
    let placed = 0;
    for (let tries = 0; tries < 2200 && placed < 220; tries++) {
      const rx = (rng() * 2 - 1) * 1650;
      const rz = (rng() * 2 - 1) * 1650;
      if (getAirbaseMask(rx, rz, nextBiome) > 0.02 || getCityPlateauMask(rx, rz) > 0.02) continue;
      const rh = getTerrainHeight(rx, rz, nextBiome.id);
      if (nextBiome.hasOcean && rh < 2.0) continue;
      const sc = 4.5 + rng() * 14.0;
      dummy.position.set(rx, rh - sc * 0.25, rz);
      dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      dummy.scale.set(sc * (0.9 + rng() * 0.4), sc * 0.72, sc * (0.9 + rng() * 0.4));
      dummy.updateMatrix();
      boulders.setMatrixAt(placed++, dummy.matrix);
    }
    boulders.count = placed;
    boulders.instanceMatrix.needsUpdate = true;
  }

  function applyWeather(preset) {
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunColor.value.setRGB(...preset.sunColor);
    uniforms.uSunIntensity.value = preset.sunIntensity;
    uniforms.uHemiSky.value.setRGB(...preset.hemiSky);
    uniforms.uHemiGround.value.setRGB(...preset.hemiGround);
    uniforms.uFogColor.value.setRGB(...preset.fogColor);
    uniforms.uFogDensity.value = preset.fogDensity;
    uniforms.uNightFactor.value = preset.ambientNight;
  }

  rebuildBiome(biome);
  const group = new THREE.Group();
  group.add(mesh, boulders);

  return { group, mesh, rebuildBiome, applyWeather };
}
