import * as THREE from 'three';
import { WORLD } from './config.js';

// Build 30 distinct spectral Gerstner waves spanning long oceanic swells to steep wind chop
function generateWaveSpectrum(count = 30) {
  const waves = [];
  const goldenAngle = 2.3999632;
  // Prevailing wind coming across the bay from SE
  const baseDir = Math.atan2(0.72, -0.68);

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    // Exponentially distributed wavelengths from 240m swell down to 5.4m chop
    const wavelength = 240.0 * Math.pow(0.0225, t);
    const freq = (Math.PI * 2) / wavelength;
    // Directional spread narrows for long swell, widens for short wind chop
    const spread = (Math.sin(i * goldenAngle) * 0.55 + Math.cos(i * 1.91) * 0.45) * (0.28 + t * 1.25);
    const angle = baseDir + spread;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);

    // JONSWAP-inspired amplitude weighting (strong mid-swells, decaying tail)
    const amp = 1.55 * Math.pow(wavelength / 240.0, 0.88) * (0.72 + 0.52 * Math.abs(Math.sin(i * 1.7 + 0.4)));
    // Deep-water dispersion speed: c = sqrt(g / k)
    const speed = Math.sqrt(9.81 / freq) * 1.15;
    // Total steepness budget capped to avoid self-intersecting loops
    const steepness = Math.min(0.62 / (freq * amp * count * 0.36 + 0.001), 0.24);
    waves.push(new THREE.Vector4(dx, dz, steepness, wavelength));
    waves.push(new THREE.Vector4(amp, speed, i * 1.618, 0.0));
  }
  return waves;
}

const OCEAN_VERT = /* glsl */ `
  #define NUM_WAVES 30

  uniform float uTime;
  uniform float uWaveScale;
  uniform vec4 uWavesA[NUM_WAVES]; // (dirX, dirZ, steepness, wavelength)
  uniform vec4 uWavesB[NUM_WAVES]; // (amplitude, speed, phaseOffset, unused)

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vFoam;
  varying float vWaveHeight;

  void main() {
    vec4 baseWorld = modelMatrix * vec4(position, 1.0);
    vec3 p = baseWorld.xyz;
    vec3 disp = vec3(0.0);

    // Analytical tangent & binormal accumulation over ALL 30 Gerstner waves
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    float crestAccum = 0.0;

    for (int i = 0; i < NUM_WAVES; i++) {
      vec2 d = normalize(uWavesA[i].xy);
      float s = uWavesA[i].z * uWaveScale;
      float wl = uWavesA[i].w;
      float amp = uWavesB[i].x * uWaveScale;
      float spd = uWavesB[i].y;
      float phOff = uWavesB[i].z;

      float k = 6.2831853 / wl;
      float f = k * (dot(d, p.xz) - spd * uTime) + phOff;
      float cosF = cos(f);
      float sinF = sin(f);

      disp.x += d.x * (s * amp) * cosF;
      disp.z += d.y * (s * amp) * cosF;
      disp.y += amp * sinF;

      float wa = k * amp;
      tangent += vec3(
        -d.x * d.x * (s * wa * sinF),
        d.x * (wa * cosF),
        -d.x * d.y * (s * wa * sinF)
      );
      binormal += vec3(
        -d.x * d.y * (s * wa * sinF),
        d.y * (wa * cosF),
        -d.y * d.y * (s * wa * sinF)
      );

      crestAccum += max(0.0, sinF - 0.52) * amp;
    }

    vec3 displacedWorld = p + disp;
    vec3 N = normalize(cross(binormal, tangent));

    vWorldPos = displacedWorld;
    vWorldNormal = N;
    vWaveHeight = disp.y;
    vFoam = smoothstep(0.65, 2.2, crestAccum);

    gl_Position = projectionMatrix * viewMatrix * vec4(displacedWorld, 1.0);
  }
`;

const OCEAN_FRAG = /* glsl */ `
  #include <packing>

  uniform sampler2D uSceneColor;
  uniform sampler2D uSceneDepth;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform mat4 uViewMatrix;
  uniform mat4 uProjMatrix;

  uniform float uTime;
  uniform float uSSRStrength;
  uniform int uSSRSteps;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uWaterDeep;
  uniform vec3 uWaterScatter;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vFoam;
  varying float vWaveHeight;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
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

  float getLinearDepth(float fragDepth) {
    float viewZ = perspectiveDepthToViewZ(fragDepth, uCameraNear, uCameraFar);
    return -viewZ;
  }

  vec3 sampleSky(vec3 dir) {
    float e = clamp(dir.y, 0.0, 1.0);
    vec3 col = mix(uSkyHorizon, uSkyZenith, pow(e, 0.72));
    float mu = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(mu, 8.0) * 0.35 + pow(mu, 96.0) * 1.4) * mix(1.0, 0.25, uNightFactor);
    return col;
  }

  // Screen-Space Reflection ray march against real scene depth buffer (mirrors the city, bridge, canyon & clouds!)
  vec4 traceSSR(vec3 worldPos, vec3 reflWorldDir) {
    vec3 viewPos = (uViewMatrix * vec4(worldPos, 1.0)).xyz;
    vec3 viewDir = normalize(mat3(uViewMatrix) * reflWorldDir);

    // Don't ray-march directly back toward camera clip plane
    if (viewDir.z > 0.35) return vec4(0.0);

    float stepLen = 14.0;
    float maxDist = 920.0;
    float traveled = 6.0;
    vec2 hitUv = vec2(0.0);
    float hitAlpha = 0.0;

    for (int i = 0; i < 32; i++) {
      if (i >= uSSRSteps) break;
      vec3 samplePos = viewPos + viewDir * traveled;
      vec4 clip = uProjMatrix * vec4(samplePos, 1.0);
      if (clip.w <= 0.0) break;
      vec2 uv = clip.xy / clip.w * 0.5 + 0.5;

      if (uv.x < 0.005 || uv.x > 0.995 || uv.y < 0.005 || uv.y > 0.995) break;

      float rawDepth = texture2D(uSceneDepth, uv).x;
      float sceneDist = getLinearDepth(rawDepth);
      float rayDist = -samplePos.z;

      float diff = rayDist - sceneDist;
      float thickness = 22.0 + traveled * 0.11;

      if (diff > 0.0 && diff < thickness && sceneDist < uCameraFar * 0.92) {
        // One binary refinement midpoint improves skyscraper reflection alignment
        vec3 refinePos = samplePos - viewDir * (stepLen * 0.5);
        vec4 rClip = uProjMatrix * vec4(refinePos, 1.0);
        vec2 rUv = rClip.xy / rClip.w * 0.5 + 0.5;
        float rDiff = -refinePos.z - getLinearDepth(texture2D(uSceneDepth, rUv).x);
        hitUv = rDiff > 0.0 ? rUv : uv;

        // Smooth edge fade near screen border
        float edgeX = smoothstep(0.0, 0.08, hitUv.x) * smoothstep(1.0, 0.92, hitUv.x);
        float edgeY = smoothstep(0.0, 0.10, hitUv.y) * smoothstep(1.0, 0.90, hitUv.y);
        float distFade = 1.0 - smoothstep(maxDist * 0.55, maxDist, traveled);
        hitAlpha = edgeX * edgeY * distFade;
        break;
      }

      traveled += stepLen;
      stepLen *= 1.12;
      if (traveled > maxDist) break;
    }

    if (hitAlpha <= 0.001) return vec4(0.0);
    return vec4(texture2D(uSceneColor, hitUv).rgb, hitAlpha);
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 N = normalize(vWorldNormal);

    // Per-pixel high-frequency capillary ripple normals layered over the 30 vertex waves
    vec2 p1 = vWorldPos.xz * 0.11 + vec2(uTime * 0.24, -uTime * 0.18);
    vec2 p2 = vWorldPos.xz * 0.29 + vec2(-uTime * 0.36, uTime * 0.21);
    float nA = noise(p1) * 2.0 - 1.0;
    float nB = noise(p2) * 2.0 - 1.0;
    float nC = noise(p1 * 1.9 + 5.7) * 2.0 - 1.0;
    vec3 ripple = normalize(vec3((nA + nB * 0.55) * 0.11, 1.0, (nC + nB * 0.45) * 0.11));
    N = normalize(N + vec3(ripple.x, 0.0, ripple.z));

    // Distance softening so far horizon ripples never shimmer/alias
    float camDist = length(cameraPosition - vWorldPos);
    float distCalm = smoothstep(260.0, 1850.0, camDist);
    N = normalize(mix(N, vec3(0.0, 1.0, 0.0), distCalm * 0.72));

    // Schlick Fresnel (water IOR ~1.333 => F0 = 0.02)
    float NdotV = max(dot(N, V), 0.001);
    float fresnel = 0.025 + 0.975 * pow(1.0 - NdotV, 4.4);
    fresnel = clamp(fresnel * 1.18, 0.04, 0.96);

    // Sky reflection fallback + REAL Screen-Space Reflection of the city, bridge & canyon!
    vec3 R = reflect(-V, N);
    R.y = max(R.y, 0.015);
    vec3 skyRefl = sampleSky(R);

    vec3 reflCol = skyRefl;
    if (uSSRStrength > 0.01) {
      vec4 ssr = traceSSR(vWorldPos, R);
      reflCol = mix(skyRefl, ssr.rgb, clamp(ssr.a * uSSRStrength, 0.0, 0.94));
    }

    // Deep water absorption + turquoise subsurface scattering in steep backlit wave crests
    float crestLight = pow(max(dot(V, -L + N * 0.55), 0.0), 3.2) * smoothstep(-0.6, 2.2, vWaveHeight);
    vec3 waterBody = uWaterDeep + uWaterScatter * (0.28 + crestLight * 1.15);

    // Blend refracted deep body vs mirrored reflections via Fresnel
    vec3 col = mix(waterBody, reflCol, fresnel);

    // Crisp sun specular glitter (triggers cinematic anamorphic streaks!)
    vec3 H = normalize(L + V);
    float specTight = pow(max(dot(N, H), 0.0), 280.0) * 6.5;
    float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.42;
    col += uSunColor * uSunIntensity * (specTight + specBroad) * mix(1.0, 0.28, uNightFactor);

    // Shoreline & whitecap wave foam + depth-based coastal surf transition!
    float foamNoise = smoothstep(0.36, 0.78, noise(vWorldPos.xz * 0.22 + uTime * 0.28));
    float shoreFoam = 0.0;
    if (uSSRStrength > 0.01) {
      vec4 clipSelf = uProjMatrix * (uViewMatrix * vec4(vWorldPos, 1.0));
      vec2 selfUv = clipSelf.xy / max(0.001, clipSelf.w) * 0.5 + 0.5;
      if (selfUv.x > 0.0 && selfUv.x < 1.0 && selfUv.y > 0.0 && selfUv.y < 1.0) {
        float bedDist = getLinearDepth(texture2D(uSceneDepth, selfUv).x);
        float surfDist = -((uViewMatrix * vec4(vWorldPos, 1.0)).z);
        float waterDepth = max(0.0, bedDist - surfDist);
        // Turquoise shallow water glow right next to beaches & piers
        float shallow = 1.0 - smoothstep(0.0, 26.0, waterDepth);
        col = mix(col, uWaterScatter * 1.45, shallow * 0.36);
        // Animated breaking surf line right along rocks & shore
        float surfWave = sin(waterDepth * 1.35 - uTime * 2.8 + foamNoise * 4.0) * 0.5 + 0.5;
        shoreFoam = (1.0 - smoothstep(0.0, 11.0, waterDepth)) * (0.45 + 0.55 * surfWave * foamNoise);
      }
    }
    float foam = clamp(max(vFoam * foamNoise * 0.85, shoreFoam * 0.92), 0.0, 0.9);
    vec3 foamCol = mix(vec3(0.80, 0.86, 0.90), uSunColor * 1.05, 0.3) * mix(1.0, 0.30, uNightFactor);
    col = mix(col, foamCol, foam);

    // Exponential aerial perspective fog
    float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 1.55));
    float sunAlign = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 fogCol = mix(uFogColor, uSunColor * 0.86, sunAlign * 0.42 * (1.0 - uNightFactor * 0.7));
    col = mix(col, fogCol, clamp(fogFactor, 0.0, 0.94));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createOceanSystem(initialPreset, qualityPreset) {
  const wavePacked = generateWaveSpectrum(30);
  const wavesA = [];
  const wavesB = [];
  for (let i = 0; i < 30; i++) {
    wavesA.push(wavePacked[i * 2]);
    wavesB.push(wavePacked[i * 2 + 1]);
  }

  // Higher vertex density across the bay & city reflection zone
  const geo = new THREE.PlaneGeometry(WORLD.oceanSize, WORLD.oceanSize, 190, 190);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uWaveScale: { value: 1.0 },
    uWavesA: { value: wavesA },
    uWavesB: { value: wavesB },
    uSceneColor: { value: null },
    uSceneDepth: { value: null },
    uCameraNear: { value: 0.5 },
    uCameraFar: { value: 6500 },
    uViewMatrix: { value: new THREE.Matrix4() },
    uProjMatrix: { value: new THREE.Matrix4() },
    uSSRStrength: { value: 1.0 },
    uSSRSteps: { value: qualityPreset.ssrSteps },
    uSunDir: { value: new THREE.Vector3(...initialPreset.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(...initialPreset.sunColor) },
    uSunIntensity: { value: initialPreset.sunIntensity },
    uSkyZenith: { value: new THREE.Color(...initialPreset.skyZenith) },
    uSkyHorizon: { value: new THREE.Color(...initialPreset.skyHorizon) },
    uWaterDeep: { value: new THREE.Color(...initialPreset.waterDeep) },
    uWaterScatter: { value: new THREE.Color(...initialPreset.waterScatter) },
    uFogColor: { value: new THREE.Color(...initialPreset.fogColor) },
    uFogDensity: { value: initialPreset.fogDensity },
    uNightFactor: { value: initialPreset.ambientNight }
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    uniforms
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WORLD.seaLevel;
  mesh.frustumCulled = false;

  function update(time, camera, sceneColorTex, sceneDepthTex) {
    uniforms.uTime.value = time;
    uniforms.uSceneColor.value = sceneColorTex;
    uniforms.uSceneDepth.value = sceneDepthTex;
    uniforms.uCameraNear.value = camera.near;
    uniforms.uCameraFar.value = camera.far;
    uniforms.uViewMatrix.value.copy(camera.matrixWorldInverse);
    uniforms.uProjMatrix.value.copy(camera.projectionMatrix);
  }

  function applyPreset(preset) {
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunColor.value.setRGB(...preset.sunColor);
    uniforms.uSunIntensity.value = preset.sunIntensity;
    uniforms.uSkyZenith.value.setRGB(...preset.skyZenith);
    uniforms.uSkyHorizon.value.setRGB(...preset.skyHorizon);
    uniforms.uWaterDeep.value.setRGB(...preset.waterDeep);
    uniforms.uWaterScatter.value.setRGB(...preset.waterScatter);
    uniforms.uFogColor.value.setRGB(...preset.fogColor);
    uniforms.uFogDensity.value = preset.fogDensity;
    uniforms.uNightFactor.value = preset.ambientNight;
  }

  function setQuality(q) {
    uniforms.uSSRSteps.value = q.ssrSteps;
  }

  return { mesh, uniforms, update, applyPreset, setQuality };
}
