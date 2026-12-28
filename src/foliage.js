import * as THREE from 'three';
import { getTerrainHeight, getTerrainNormal, isCityZone } from './config.js';
import { seededRandom, fbm2D } from './noise.js';

// Merges a list of plain BufferGeometries (matching attributes: position, normal, color)
function mergeGeometriesSimple(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const idx = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const c = g.attributes.color.array;
    pos.set(p, vOffset * 3);
    norm.set(n, vOffset * 3);
    col.set(c, vOffset * 3);

    if (g.index) {
      const gi = g.index.array;
      for (let k = 0; k < gi.length; k++) {
        idx[iOffset + k] = gi[k] + vOffset;
      }
      iOffset += gi.length;
    } else {
      for (let k = 0; k < g.attributes.position.count; k++) {
        idx[iOffset + k] = vOffset + k;
      }
      iOffset += g.attributes.position.count;
    }
    vOffset += g.attributes.position.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  return merged;
}

function paintGeometry(geo, hexColor, vary = 0.08, seedOffset = 0) {
  const base = new THREE.Color(hexColor);
  const count = geo.attributes.position.count;
  const cols = new Float32Array(count * 3);
  const pos = geo.attributes.position;
  for (let i = 0; i < count; i++) {
    const n = Math.sin(pos.getX(i) * 1.7 + pos.getY(i) * 2.3 + seedOffset) * 0.5;
    const f = 1.0 + n * vary;
    cols[i * 3] = Math.min(1, Math.max(0, base.r * f));
    cols[i * 3 + 1] = Math.min(1, Math.max(0, base.g * f));
    cols[i * 3 + 2] = Math.min(1, Math.max(0, base.b * f));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

// Rule-based procedural conifer (recursive whorl taper + branch angle decay)
function buildRulePineGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.28, 0.72, 13.5, 6);
  trunk.translate(0, 6.75, 0);
  parts.push(paintGeometry(trunk, 0x3b2a1e, 0.14, 1.0));

  // Simple L-system-inspired tier rules: height, radius, droop, color shift
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 4.6 + t * 13.2;
    const radius = 5.4 * Math.pow(1.0 - t * 0.78, 0.92);
    const height = 4.8 * (1.0 - t * 0.42);
    const cone = new THREE.ConeGeometry(radius, height, 7, 1);
    cone.rotateY(i * 0.85);
    cone.translate(0, y, 0);
    // Darker spruce inside/bottom -> fresher sunlit olive-emerald near crown
    const col = new THREE.Color().setHSL(0.30 + t * 0.035, 0.36, 0.14 + t * 0.11);
    parts.push(paintGeometry(cone, col.getHex(), 0.22, i * 3.1));
  }
  return mergeGeometriesSimple(parts);
}

// Rule-based branching broadleaf tree (recursive split limbs + organic foliage clusters)
function buildRuleBroadleafGeometry() {
  const parts = [];
  const rng = seededRandom(5221);

  const trunk = new THREE.CylinderGeometry(0.35, 0.65, 6.5, 6);
  trunk.translate(0, 3.25, 0);
  parts.push(paintGeometry(trunk, 0x453224, 0.12, 2.0));

  // 4 primary recursive branches angled outward
  const branches = 5;
  for (let b = 0; b < branches; b++) {
    const yaw = (b / branches) * Math.PI * 2 + rng() * 0.4;
    const tilt = 0.45 + rng() * 0.28;
    const len = 3.8 + rng() * 1.4;
    const limb = new THREE.CylinderGeometry(0.14, 0.28, len, 5);
    limb.translate(0, len * 0.5, 0);
    limb.rotateZ(tilt);
    limb.rotateY(yaw);
    limb.translate(0, 5.2, 0);
    parts.push(paintGeometry(limb, 0x3d2c20, 0.12, b * 1.7));

    const tipX = Math.sin(tilt) * Math.cos(yaw) * len * 0.9;
    const tipZ = -Math.sin(tilt) * Math.sin(yaw) * len * 0.9;
    const tipY = 5.2 + Math.cos(tilt) * len;

    const cluster = new THREE.IcosahedronGeometry(2.65 + rng() * 1.15, 1);
    cluster.scale(1.18, 0.82, 1.12);
    cluster.translate(tipX, tipY, tipZ);
    const hue = 0.25 + rng() * 0.08;
    const light = 0.19 + rng() * 0.09;
    parts.push(paintGeometry(cluster, new THREE.Color().setHSL(hue, 0.34, light).getHex(), 0.24, b * 4.3));
  }

  // Crown canopy puff
  const crown = new THREE.IcosahedronGeometry(3.15, 1);
  crown.scale(1.2, 0.78, 1.18);
  crown.translate(0, 9.8, 0);
  parts.push(paintGeometry(crown, 0x325229, 0.22, 9.2));

  return mergeGeometriesSimple(parts);
}

const FOLIAGE_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    #ifdef USE_INSTANCING_COLOR
      vColor = color * instanceColor;
    #else
      vColor = color;
    #endif

    vec3 localPos = position;
    // Gentle breeze sway weighted by height above root
    float hWeight = smoothstep(2.0, 14.0, localPos.y);
    float instSeed = instanceMatrix[3][0] * 0.07 + instanceMatrix[3][2] * 0.09;
    localPos.x += sin(uTime * 1.45 + instSeed) * 0.42 * hWeight;
    localPos.z += cos(uTime * 1.15 + instSeed * 1.3) * 0.28 * hWeight;

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FOLIAGE_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;

  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float NdotL = max(dot(N, L), 0.0);
    // Soft sun translucency (subsurface scattering glow through pine needles & leaves)
    float sss = pow(max(dot(V, -L), 0.0), 3.0) * 0.42;

    float hemiT = N.y * 0.5 + 0.5;
    vec3 ambient = mix(uHemiGround, uHemiSky, hemiT);

    vec3 lit = vColor * (ambient * 0.92 + uSunColor * uSunIntensity * (NdotL * 0.62 + sss * 0.65));

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
    float sunAlign = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 fogCol = mix(uFogColor, uSunColor * 0.86, sunAlign * 0.42 * (1.0 - uNightFactor * 0.7));

    gl_FragColor = vec4(mix(lit, fogCol, clamp(fogFactor, 0.0, 0.94)), 1.0);
  }
`;

export function createProceduralForest(initialPreset) {
  const group = new THREE.Group();
  const rng = seededRandom(1337);

  const uniforms = {
    uTime: { value: 0 },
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
    vertexShader: FOLIAGE_VERT,
    fragmentShader: FOLIAGE_FRAG,
    uniforms,
    vertexColors: true
  });

  const pineGeo = buildRulePineGeometry();
  const broadGeo = buildRuleBroadleafGeometry();

  const pineMatrices = [];
  const pineColors = [];
  const broadMatrices = [];
  const broadColors = [];

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // Ecological rule grammar:
  // 1. Exclude water (h < 10) and paved city zone
  // 2. Reject sheer vertical canyon cliffs (normal.y < 0.74)
  // 3. Cluster into organic groves using FBM moisture field
  // 4. Lower coastal slopes favor broadleaf mix; higher canyon rims favor spruce/pine conifers
  const attempts = 11500;
  for (let i = 0; i < attempts && pineMatrices.length + broadMatrices.length < 2450; i++) {
    const x = (rng() * 2 - 1) * 1650;
    const z = (rng() * 2 - 1) * 1650;

    if (isCityZone(x, z)) continue;
    const h = getTerrainHeight(x, z);
    if (h < 9 || h > 215) continue;

    const n = getTerrainNormal(x, z, 6.0);
    if (n.y < 0.79) continue;

    const grove = fbm2D(x * 0.0042 + 7.1, z * 0.0042 - 3.4, 3);
    if (grove < -0.14 && rng() > 0.12) continue;

    const scaleBase = 0.78 + rng() * 0.92 + Math.max(0, grove) * 0.25;
    dummy.position.set(x, h - 0.8, z);
    dummy.rotation.set((rng() - 0.5) * 0.08, rng() * Math.PI * 2, (rng() - 0.5) * 0.08);
    dummy.scale.set(scaleBase * (0.9 + rng() * 0.2), scaleBase * (0.85 + rng() * 0.35), scaleBase * (0.9 + rng() * 0.2));
    dummy.updateMatrix();

    const tint = 0.82 + rng() * 0.34;
    tmpColor.setRGB(tint * (0.95 + rng() * 0.1), tint, tint * (0.9 + rng() * 0.12));

    const preferBroad = h < 68 && rng() < 0.42;
    if (preferBroad && broadMatrices.length < 650) {
      broadMatrices.push(dummy.matrix.clone());
      broadColors.push(tmpColor.clone());
    } else if (pineMatrices.length < 1850) {
      pineMatrices.push(dummy.matrix.clone());
      pineColors.push(tmpColor.clone());
    }
  }

  const buildInstanced = (geo, mats, cols) => {
    const inst = new THREE.InstancedMesh(geo, mat, mats.length);
    for (let i = 0; i < mats.length; i++) {
      inst.setMatrixAt(i, mats[i]);
      inst.setColorAt(i, cols[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    return inst;
  };

  group.add(buildInstanced(pineGeo, pineMatrices, pineColors));
  group.add(buildInstanced(broadGeo, broadMatrices, broadColors));

  function update(time) {
    uniforms.uTime.value = time;
  }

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

  return { group, update, applyPreset, count: pineMatrices.length + broadMatrices.length };
}
