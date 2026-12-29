import * as THREE from 'three';
import { WORLD_CONFIG, getTerrainHeight, getCityPlateauMask, getAirbaseMask, getActiveBiome } from './biomes.js';
import { seededRandom } from '../noise.js';

const TERRAIN_VERT = /* glsl */ `
  attribute float aCityMask;
  attribute float aBaseMask;
  uniform mat4 uShadowMatrix;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec4 vShadowCoord;
  varying float vCityMask;
  varying float vBaseMask;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vShadowCoord = uShadowMatrix * wp;
    vCityMask = aCityMask;
    vBaseMask = aBaseMask;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Biome-aware PBR material blending with organic rock strata (zero sin() rainbow stripes!),
// moving world-space cloud shadows, and real PCF directional shadow reception!
const TERRAIN_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;
  uniform float uTime;

  uniform sampler2D uShadowMap;
  uniform float uShadowEnabled;
  uniform float uShadowBias;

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
  varying vec4 vShadowCoord;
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

  // Real 3x3 PCF shadow sampling from Three.js DirectionalLight shadow map
  float sampleDirShadow(vec4 sc, float ndl) {
    if (uShadowEnabled < 0.5) return 1.0;
    vec3 proj = sc.xyz / max(0.0001, sc.w);
    if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;
    float bias = max(uShadowBias * (1.0 - ndl), uShadowBias * 0.35);
    float texel = 1.0 / 1024.0;
    float sum = 0.0;
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        float d = texture2D(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel).r;
        sum += (proj.z - bias > d) ? 0.38 : 1.0;
      }
    }
    return sum / 9.0;
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float h = vWorldPos.y;
    float slope = 1.0 - clamp(N.y, 0.0, 1.0);

    // Multi-scale non-repeating detail coordinates (stochastic domain warp eliminates tiling & banding!)
    float macro = fbm(vWorldPos.xz * 0.0038);
    float mid = fbm(vWorldPos.xz * 0.014 + macro * 1.8);
    float micro = fbm(vWorldPos.xz * 0.068 + mid * 1.4);
    float detail = ridgedRock(vWorldPos.xz * 0.032 + vec2(h * 0.025 + macro * 1.6, mid * 0.8));

    // Organic geological strata via warped noise (NOT repeating sin() rainbow bands!)
    float strataNoise = fbm(vec2(h * 0.032 + macro * 2.4, mid * 1.6));
    float rockVar = smoothstep(0.24, 0.78, strataNoise * 0.65 + detail * 0.45);

    // Strong micro-normal perturbation for crisp 3D cliff relief under sunlight
    float dX = fbm(vWorldPos.xz * 0.085 + vec2(0.18, 0.0)) - fbm(vWorldPos.xz * 0.085 - vec2(0.18, 0.0));
    float dZ = fbm(vWorldPos.xz * 0.085 + vec2(0.0, 0.18)) - fbm(vWorldPos.xz * 0.085 - vec2(0.0, 0.18));
    float normStrength = mix(0.65, 1.35, smoothstep(0.12, 0.48, slope));
    vec3 Np = normalize(N + vec3(dX * normStrength, 0.0, dZ * normStrength));

    // Blend stone / rockAlt / gravel
    vec3 rockCol = mix(uStone, uRockAlt, rockVar);
    rockCol = mix(rockCol, uGravel, smoothstep(0.55, 0.88, mid) * 0.34);
    float creviceAO = smoothstep(0.12, 0.78, detail) * (0.78 + 0.22 * mid);
    rockCol *= mix(0.52, 1.12, creviceAO);

    // Lowland ground: moss / grass / soil blend
    vec3 groundCol = mix(uGrass, uMoss, smoothstep(0.30, 0.76, macro));
    groundCol = mix(groundCol, uSoil, smoothstep(0.50, 0.86, micro) * 0.42);

    // Gentle slopes carry grass/soil; steep slopes expose rocky cliffs
    float rockMask = smoothstep(0.14, 0.38, slope);
    vec3 baseCol = mix(groundCol, rockCol, rockMask);
    float roughness = mix(0.90, 0.84, rockMask);

    // Sandy/muddy beach transition near water
    float shoreMask = 1.0 - smoothstep(0.5, 14.0, h);
    vec3 shoreCol = mix(uMud, uSand, smoothstep(0.25, 0.72, micro));
    baseCol = mix(baseCol, shoreCol, shoreMask * 0.84);
    roughness = mix(roughness, 0.34, 1.0 - smoothstep(-1.0, 5.0, h));

    // Elevation-driven snow cap (respects slope so sheer cliffs stay exposed dark stone)
    float snowFactor = smoothstep(uSnowLine - 26.0, uSnowLine + 34.0, h + (macro - 0.5) * 38.0) * (1.0 - smoothstep(0.32, 0.58, slope));
    baseCol = mix(baseCol, uSnow * (0.88 + 0.16 * micro), snowFactor);
    roughness = mix(roughness, 0.56, snowFactor);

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
      roughness = mix(roughness, 0.72, vCityMask);
    }
    if (vBaseMask > 0.05) {
      vec3 graded = mix(uGravel * 0.76, vec3(0.24, 0.26, 0.28), 0.58);
      baseCol = mix(baseCol, graded, smoothstep(0.08, 0.65, vBaseMask));
    }

    // Direct sun + real PCF shadow + drifting world-space cloud shadows!
    float NdotL = max(dot(Np, L), 0.0);
    float shadow = sampleDirShadow(vShadowCoord, NdotL);
    float cloudNoise = fbm(vWorldPos.xz * 0.0014 + vec2(uTime * 0.012, -uTime * 0.007));
    float cloudShadow = mix(0.68, 1.0, smoothstep(0.38, 0.64, cloudNoise));
    float directLit = NdotL * shadow * cloudShadow;

    vec3 H = normalize(L + V);
    float spec = pow(max(dot(Np, H), 0.0), mix(12.0, 68.0, 1.0 - roughness)) * (1.0 - roughness) * 0.45 * shadow;
    vec3 ambient = mix(uHemiGround, uHemiSky, Np.y * 0.5 + 0.5) * mix(0.56, 1.0, creviceAO);

    vec3 lit = baseCol * (ambient + uSunColor * uSunIntensity * directLit * 0.72) + uSunColor * spec * uSunIntensity * 0.38;

    if (h < 0.0 && uHasFrozenLakes < 0.5) {
      lit = mix(lit, vec3(0.015, 0.06, 0.095), clamp(-h / 28.0, 0.0, 0.85));
    }

    // Clean, restrained atmospheric haze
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
    uTime: { value: 0 },
    uShadowMap: { value: null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uShadowEnabled: { value: 0.0 },
    uShadowBias: { value: 0.0018 },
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

  // Natural faceted cliff boulders along ridges & shorelines (cast & receive real shadows!)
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
  boulders.castShadow = true;
  boulders.receiveShadow = true;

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

  function updateShadow(time, sunLight, enabled) {
    uniforms.uTime.value = time;
    if (enabled && sunLight.shadow && sunLight.shadow.map) {
      uniforms.uShadowMap.value = sunLight.shadow.map.texture;
      uniforms.uShadowMatrix.value.copy(sunLight.shadow.matrix);
      uniforms.uShadowEnabled.value = 1.0;
    } else {
      uniforms.uShadowEnabled.value = 0.0;
    }
  }

  rebuildBiome(biome);
  const group = new THREE.Group();
  group.add(mesh, boulders);

  return { group, mesh, rebuildBiome, applyWeather, updateShadow };
}
