import * as THREE from 'three';
import { WORLD } from './config.js';

// Half-res ray-marched volumetric 3D storm clouds you can fly right through
// Includes Beer-Powder scattering, Henyey-Greenstein sun forward scattering, depth occlusion & storm lightning!
const CLOUD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const CLOUD_FRAG = /* glsl */ `
  #include <packing>

  uniform sampler2D uSceneDepth;
  uniform mat4 uInvProj;
  uniform mat4 uInvView;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform vec3 uCameraPos;

  uniform float uTime;
  uniform float uCloudDensity;
  uniform int uSteps;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCloudLight;
  uniform vec3 uCloudShadow;
  uniform float uLightning;
  uniform vec3 uLightningPos;

  varying vec2 vUv;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x),
        f.y
      ),
      mix(
        mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbmCloud(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.04 + vec3(13.1, -4.7, 9.2);
      a *= 0.48;
    }
    return v;
  }

  float getWorldRayDist(vec2 uv, out vec3 rayDir) {
    vec2 ndc = uv * 2.0 - 1.0;
    vec4 viewNear = uInvProj * vec4(ndc, -1.0, 1.0);
    viewNear /= viewNear.w;
    vec3 viewDir = normalize(viewNear.xyz);
    rayDir = normalize((uInvView * vec4(viewDir, 0.0)).xyz);

    float rawDepth = texture2D(uSceneDepth, uv).x;
    if (rawDepth >= 0.9999) return 4200.0;
    float viewZ = perspectiveDepthToViewZ(rawDepth, uCameraNear, uCameraFar);
    // Convert view-space Z to true Euclidean distance along ray
    return (-viewZ) / max(0.05, abs(viewDir.z));
  }

  float sampleCloud(vec3 p) {
    float hBase = ${WORLD.cloudBase.toFixed(1)};
    float hTop = ${WORLD.cloudTop.toFixed(1)};
    float hNorm = clamp((p.y - hBase) / (hTop - hBase), 0.0, 1.0);

    // Towering anvil/cumulus vertical profile (flat dark storm base, billowing turrets above)
    float bottomGrad = smoothstep(0.0, 0.14, hNorm);
    float topGrad = 1.0 - smoothstep(0.62, 1.0, hNorm);
    float heightProfile = bottomGrad * topGrad;
    if (heightProfile <= 0.002) return 0.0;

    // Gentle prevailing storm drift
    vec3 drift = vec3(uTime * 6.5, 0.0, -uTime * 3.8);
    vec3 sp = (p + drift) * 0.00145;

    // Large-scale storm cells positioned so dramatic clouds frame the bay & canyon
    float shape = fbmCloud(sp);
    // Fine fluffy edge erosion
    float detail = noise3(sp * 3.6 + vec3(0.0, uTime * 0.015, 0.0));

    float coverage = mix(0.51, 0.39, smoothstep(0.25, 0.72, hNorm));
    float d = smoothstep(coverage, coverage + 0.30, shape * 0.86 + detail * 0.22);

    // Keep immediate spawn view rich with dramatic storm silhouettes across horizon
    float distFade = 1.0 - smoothstep(1850.0, 3900.0, length(p.xz - uCameraPos.xz));
    return d * heightProfile * distFade * uCloudDensity * 0.0145;
  }

  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159 * pow(max(0.001, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
  }

  void main() {
    if (uCloudDensity <= 0.01) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
      return;
    }

    vec3 rd;
    float sceneDist = getWorldRayDist(vUv, rd);
    vec3 ro = uCameraPos;

    float hBase = ${WORLD.cloudBase.toFixed(1)};
    float hTop = ${WORLD.cloudTop.toFixed(1)};

    float tMin = 0.0;
    float tMax = min(sceneDist, 3800.0);

    // Slab intersection against [cloudBase, cloudTop]
    if (abs(rd.y) > 0.0005) {
      float t1 = (hBase - ro.y) / rd.y;
      float t2 = (hTop - ro.y) / rd.y;
      float tEnter = min(t1, t2);
      float tExit = max(t1, t2);
      tMin = max(0.0, tEnter);
      tMax = min(tMax, tExit);
    } else if (ro.y < hBase || ro.y > hTop) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
      return;
    }

    if (tMax <= tMin || tMin > 3600.0) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
      return;
    }

    // Clamp max march thickness so clouds remain crisp both near and far
    float marchSpan = min(tMax - tMin, 1950.0);
    float dt = marchSpan / float(uSteps);

    // Interleaved gradient noise jitter removes slice banding
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = tMin + ign * dt;

    vec3 sunDir = normalize(uSunDir);
    float cosTheta = dot(rd, sunDir);
    float phase = mix(hgPhase(cosTheta, 0.62), 0.25, 0.35);

    float transmittance = 1.0;
    vec3 scattered = vec3(0.0);

    for (int i = 0; i < 40; i++) {
      if (i >= uSteps) break;
      vec3 p = ro + rd * t;
      float dens = sampleCloud(p);

      if (dens > 0.0002) {
        // Directional 2-tap self-shadowing toward the sun
        float s1 = sampleCloud(p + sunDir * 55.0);
        float s2 = sampleCloud(p + sunDir * 145.0);
        float optical = (s1 * 62.0 + s2 * 130.0);

        // Beer-Powder multi-scattering lighting curve
        float beer = exp(-optical * 0.92);
        float powder = 1.0 - exp(-optical * 2.15);
        float sunEnergy = mix(beer, beer * powder * 1.65, 0.52);

        float hNorm = clamp((p.y - hBase) / (hTop - hBase), 0.0, 1.0);
        vec3 baseLight = mix(uCloudShadow, uCloudLight, smoothstep(0.04, 0.72, hNorm * 0.65 + sunEnergy * 0.55));
        vec3 direct = uSunColor * sunEnergy * (0.45 + phase * 1.9);

        // Occasional internal storm lightning flash illuminating cloud belly from inside
        vec3 boltGlow = vec3(0.0);
        if (uLightning > 0.01) {
          float bDist = length(p - uLightningPos);
          boltGlow = vec3(0.75, 0.88, 1.6) * uLightning * exp(-bDist * 0.0038) * 3.8;
        }

        vec3 sampleColor = baseLight * 0.72 + direct * 0.68 + boltGlow;

        float stepTrans = exp(-dens * dt * 1.15);
        scattered += transmittance * sampleColor * (1.0 - stepTrans);
        transmittance *= stepTrans;
        if (transmittance < 0.025) break;
      }

      t += dt;
    }

    float alpha = clamp(1.0 - transmittance, 0.0, 0.98);
    // Soft aerial blend into distant horizon
    float distFade = 1.0 - smoothstep(2300.0, 3800.0, tMin);
    gl_FragColor = vec4(scattered * distFade, alpha * distFade);
  }
`;

export function createVolumetricClouds(initialPreset, qualityPreset) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const uniforms = {
    uSceneDepth: { value: null },
    uInvProj: { value: new THREE.Matrix4() },
    uInvView: { value: new THREE.Matrix4() },
    uCameraNear: { value: 0.5 },
    uCameraFar: { value: 6500 },
    uCameraPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uCloudDensity: { value: 1.0 },
    uSteps: { value: qualityPreset.cloudSteps },
    uSunDir: { value: new THREE.Vector3(...initialPreset.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(...initialPreset.sunColor) },
    uCloudLight: { value: new THREE.Color(...initialPreset.cloudLight) },
    uCloudShadow: { value: new THREE.Color(...initialPreset.cloudShadow) },
    uLightning: { value: 0 },
    uLightningPos: { value: new THREE.Vector3(240, 420, -680) }
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
    uniforms,
    depthTest: false,
    depthWrite: false
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  scene.add(quad);

  let nextBoltTime = 4.5;
  let boltEnergy = 0;

  function update(time, dt, viewCam, sceneDepthTex) {
    uniforms.uTime.value = time;
    uniforms.uSceneDepth.value = sceneDepthTex;
    uniforms.uInvProj.value.copy(viewCam.projectionMatrixInverse);
    uniforms.uInvView.value.copy(viewCam.matrixWorld);
    uniforms.uCameraNear.value = viewCam.near;
    uniforms.uCameraFar.value = viewCam.far;
    uniforms.uCameraPos.value.copy(viewCam.position);

    // Subtle atmospheric storm lightning inside distant cumulonimbus towers
    if (time > nextBoltTime) {
      boltEnergy = 0.8 + Math.random() * 0.9;
      nextBoltTime = time + 5.5 + Math.random() * 9.0;
      const angle = Math.random() * Math.PI * 2;
      const r = 450 + Math.random() * 750;
      uniforms.uLightningPos.value.set(
        viewCam.position.x + Math.cos(angle) * r,
        360 + Math.random() * 140,
        viewCam.position.z + Math.sin(angle) * r
      );
    }
    boltEnergy = Math.max(0, boltEnergy - dt * 3.8);
    uniforms.uLightning.value = boltEnergy;
  }

  function applyPreset(preset) {
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunColor.value.setRGB(...preset.sunColor);
    uniforms.uCloudLight.value.setRGB(...preset.cloudLight);
    uniforms.uCloudShadow.value.setRGB(...preset.cloudShadow);
  }

  function setQuality(q) {
    uniforms.uSteps.value = q.cloudSteps;
  }

  return { scene, camera, uniforms, update, applyPreset, setQuality };
}
