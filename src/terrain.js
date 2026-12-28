import * as THREE from 'three';
import { WORLD, getTerrainHeight, getCityPlateauMask } from './config.js';

const TERRAIN_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vCityMask;

  attribute float aCityMask;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vCityMask = aCityMask;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Stratified ridged canyon rock PBR shader with micro-detail normal perturbation, crevices, scree, and wet shore
const TERRAIN_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vCityMask;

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

  // Ridged micro rock detail so close-up cliff faces look rugged & fractured, never smooth polygons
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

    // Triplanar-style projected rock grain coordinates
    vec2 uvX = vWorldPos.zy * 0.045;
    vec2 uvZ = vWorldPos.xy * 0.045;
    vec2 uvY = vWorldPos.xz * 0.032;
    vec3 blendW = pow(abs(N), vec3(4.0));
    blendW /= (blendW.x + blendW.y + blendW.z + 0.0001);

    float grainX = ridgedRock(uvX * 2.1);
    float grainZ = ridgedRock(uvZ * 2.1);
    float grainY = fbm(uvY * 1.9);
    float rockDetail = grainX * blendW.x + grainY * blendW.y + grainZ * blendW.z;

    // Sedimentary horizontal canyon strata warped by noise
    float strataWarp = fbm(vWorldPos.xz * 0.008) * 18.0;
    float strata = sin((h + strataWarp) * 0.34) * 0.5 + 0.5;
    float fineStrata = sin((h + strataWarp * 0.5) * 1.15) * 0.5 + 0.5;

    // Perturb shading normal with rock fractures & strata ridges
    float dH = fbm(vWorldPos.xz * 0.08 + vec2(0.0, h * 0.14)) - 0.5;
    float dS = (fineStrata - 0.5) * 0.35;
    vec3 Np = normalize(N + vec3(dH * 0.42, dS * 0.35, (rockDetail - 0.5) * 0.44));

    // Canyon rock palette: warm ochre sandstone, terracotta sienna, dark basalt fissures
    vec3 colSandstone = vec3(0.46, 0.33, 0.23);
    vec3 colTerracotta = vec3(0.38, 0.22, 0.15);
    vec3 colBasalt = vec3(0.16, 0.17, 0.19);
    vec3 colGrass = vec3(0.14, 0.23, 0.12);
    vec3 colAlpine = vec3(0.54, 0.56, 0.59);
    vec3 colShore = vec3(0.12, 0.11, 0.09);

    vec3 rockCol = mix(colBasalt, colSandstone, smoothstep(0.18, 0.78, strata * 0.7 + rockDetail * 0.45));
    rockCol = mix(rockCol, colTerracotta, smoothstep(0.45, 0.85, fineStrata) * 0.55);

    // Darken deep cracks in ridged rock
    float creviceAO = smoothstep(0.15, 0.75, rockDetail);
    rockCol *= mix(0.58, 1.08, creviceAO);

    // Vegetation / mossy pine forest floor on gentle slopes above sea level
    float forestMask = (1.0 - smoothstep(0.18, 0.48, slope)) * smoothstep(5.0, 26.0, h) * (1.0 - smoothstep(185.0, 260.0, h));
    float mossNoise = fbm(vWorldPos.xz * 0.024);
    vec3 floraCol = mix(colGrass * 0.72, colGrass * 1.18, mossNoise);
    vec3 baseCol = mix(rockCol, floraCol, forestMask * 0.82);

    // Exposed crisp peak stone / high scree dust
    float peakMask = smoothstep(200.0, 290.0, h) * smoothstep(0.12, 0.6, 1.0 - slope);
    baseCol = mix(baseCol, colAlpine * (0.78 + 0.28 * rockDetail), peakMask * 0.58);

    // Dark wet rock & foam-tinted coastal waterline
    float wetMask = 1.0 - smoothstep(-1.0, 8.5, h);
    baseCol = mix(baseCol, colShore, wetMask * 0.72);
    float roughness = mix(0.86, 0.24, wetMask);

    // Paved harbor concrete plateau beneath the procedural city
    if (vCityMask > 0.05) {
      vec3 concrete = vec3(0.14, 0.15, 0.17);
      float grid = smoothstep(0.92, 0.99, abs(sin(vWorldPos.x * 0.09))) + smoothstep(0.92, 0.99, abs(sin(vWorldPos.z * 0.09)));
      concrete += vec3(0.06, 0.06, 0.05) * clamp(grid, 0.0, 1.0);
      baseCol = mix(baseCol, concrete, smoothstep(0.05, 0.55, vCityMask));
      roughness = mix(roughness, 0.68, vCityMask);
    }

    // Direct sun lighting (GGX-ish crisp sheen on wet rock & warm cliff bounce)
    float NdotL = max(dot(Np, L), 0.0);
    vec3 H = normalize(L + V);
    float specPow = mix(10.0, 64.0, 1.0 - roughness);
    float spec = pow(max(dot(Np, H), 0.0), specPow) * (1.0 - roughness) * 0.55;

    // Hemisphere ambient sky/ground irradiance
    float hemiT = Np.y * 0.5 + 0.5;
    vec3 ambient = mix(uHemiGround, uHemiSky, hemiT) * mix(0.55, 1.0, creviceAO);

    vec3 lit = baseCol * (ambient + uSunColor * uSunIntensity * NdotL * 0.68) + uSunColor * spec * uSunIntensity * 0.45;

    // Subtle warm city bounce light on harbor seawall at night
    if (uNightFactor > 0.05 && vCityMask > 0.1) {
      lit += vec3(0.16, 0.12, 0.08) * vCityMask * uNightFactor;
    }

    // Underwater attenuation below y = 0 so submerged terrain reads cleanly in refraction/SSR
    if (h < 0.0) {
      float depth = clamp(-h / 28.0, 0.0, 1.0);
      lit = mix(lit, vec3(0.015, 0.06, 0.095), depth * 0.85);
    }

    // Exponential aerial perspective haze
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
    // Sun-tinted in-scattering in distant canyon haze
    float sunAlign = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 fogCol = mix(uFogColor, uSunColor * 0.88, sunAlign * 0.42 * (1.0 - uNightFactor * 0.7));
    vec3 finalCol = mix(lit, fogCol, clamp(fogFactor, 0.0, 0.94));

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

export function createTerrain(initialPreset) {
  const geo = new THREE.PlaneGeometry(
    WORLD.terrainSize,
    WORLD.terrainSize,
    WORLD.terrainSegments,
    WORLD.terrainSegments
  );
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const cityMaskArr = new Float32Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = getTerrainHeight(x, z);
    pos.setY(i, h);
    cityMaskArr[i] = getCityPlateauMask(x, z);
  }

  geo.setAttribute('aCityMask', new THREE.BufferAttribute(cityMaskArr, 1));
  geo.computeVertexNormals();

  const uniforms = {
    uSunDir: { value: new THREE.Vector3(...initialPreset.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(...initialPreset.sunColor) },
    uSunIntensity: { value: initialPreset.sunIntensity },
    uHemiSky: { value: new THREE.Color(...initialPreset.hemiSky) },
    uHemiGround: { value: new THREE.Color(...initialPreset.hemiGround) },
    uFogColor: { value: new THREE.Color(...initialPreset.fogColor) },
    uFogDensity: { value: initialPreset.fogDensity },
    uNightFactor: { value: initialPreset.ambientNight }
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;

  function applyPreset(preset) {
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunColor.value.setRGB(...preset.sunColor);
    uniforms.uSunIntensity.value = preset.sunIntensity;
    uniforms.uHemiSky.value.setRGB(...preset.hemiSky);
    uniforms.uHemiGround.value.setRGB(...preset.hemiGround);
    uniforms.uFogColor.value.setRGB(...preset.fogColor);
    uniforms.uFogDensity.value = preset.fogDensity;
    uniforms.uNightFactor.value = preset.ambientNight;
  }

  return { mesh, applyPreset };
}
