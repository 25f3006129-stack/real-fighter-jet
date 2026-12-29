import * as THREE from 'three';

// True ray-marched Prandtl-Glauert transonic condensation cone around the fighter jet
const VAPOR_VERT = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const VAPOR_FRAG = /* glsl */ `
  uniform vec3 uLocalCamPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uIntensity;
  uniform int uSteps;

  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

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

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise3(p);
      p = p * 2.15 + vec3(0.0, 0.0, -uTime * 1.4);
      a *= 0.5;
    }
    return v;
  }

  // Analytical volumetric density field for a Prandtl-Glauert shock cone
  // Local jet faces -Z, so cone apex sits near z = -1.6 and opens aft to z = +6.5
  float sampleVaporDensity(vec3 p) {
    float z = p.z - (-1.45);
    if (z < -0.5 || z > 7.8) return 0.0;

    float r = length(p.xy);
    float normZ = clamp(z / 6.2, 0.0, 1.35);

    // Classic transonic vapor bell/cone profile: narrow behind canopy, flaring across wings
    float targetR = 1.45 + normZ * 6.45;
    float shellThick = 0.85 + normZ * 2.35;

    float radialDist = abs(r - targetR);
    float shell = exp(-pow(radialDist / shellThick, 2.0) * 2.1);

    // Fill soft mist interior immediately behind the main shock plane
    float disc = exp(-pow((z - 1.15) / 1.35, 2.0) * 1.4) * smoothstep(targetR + 2.4, targetR * 0.45, r) * 0.48;

    // Fade front lip & aft edge cleanly
    float zFade = smoothstep(-0.25, 1.05, z) * (1.0 - smoothstep(4.2, 7.6, z));

    // Carve hollow core right inside fuselage nose so cockpit stays legible
    float fuseHollow = smoothstep(0.65, 1.55, r);

    // Advect 3D turbulent vapor wisps screaming aft past the wings
    vec3 noisePos = vec3(p.x * 0.46, p.y * 0.46, z * 0.62 - uTime * 9.5);
    float turb = fbm3(noisePos);
    float wisps = smoothstep(0.28, 0.82, turb);

    return (shell * 0.95 + disc) * zFade * fuseHollow * (0.45 + 0.95 * wisps);
  }

  void main() {
    if (uIntensity <= 0.01) discard;

    // Ray in jet's local coordinate space
    vec3 ro = uLocalCamPos;
    vec3 rd = normalize(vLocalPos - uLocalCamPos);

    // Intersect ray against bounding sphere/box (radius 11m around cone center)
    vec3 center = vec3(0.0, 0.0, 2.6);
    float b = dot(ro - center, rd);
    float c = dot(ro - center, ro - center) - 11.2 * 11.2;
    float disc = b * b - c;
    if (disc < 0.0) discard;

    float sq = sqrt(disc);
    float t0 = max(0.0, -b - sq);
    float t1 = -b + sq;
    if (t1 <= t0) discard;

    float dt = (t1 - t0) / float(uSteps);
    // Slight screen-space jitter avoids banding slices
    float jitter = hash31(vec3(gl_FragCoord.xy, fract(uTime) * 100.0));
    float t = t0 + jitter * dt;

    float transmittance = 1.0;
    vec3 accumLight = vec3(0.0);

    vec3 worldRd = normalize(vWorldPos - cameraPosition);
    float sunAlign = max(dot(worldRd, normalize(uSunDir)), 0.0);
    // Forward-scattering silver lining when mist crosses the sun
    float hg = 0.45 + 0.95 * pow(sunAlign, 4.0);

    for (int i = 0; i < 24; i++) {
      if (i >= uSteps) break;
      vec3 p = ro + rd * t;
      float dens = sampleVaporDensity(p) * uIntensity;
      if (dens > 0.008) {
        // Simple vertical/sun-facing self-shadow approximation
        float topLit = 0.62 + 0.38 * smoothstep(-3.0, 4.5, p.y);
        vec3 mistCol = mix(vec3(0.76, 0.84, 0.94), uSunColor * 1.18, 0.38 + 0.3 * sunAlign) * topLit * hg;
        float alphaStep = 1.0 - exp(-dens * dt * 0.22);
        accumLight += transmittance * mistCol * alphaStep;
        transmittance *= (1.0 - alphaStep);
        if (transmittance < 0.25) break;
      }
      t += dt;
    }

    float finalAlpha = clamp(1.0 - transmittance, 0.0, 0.36);
    if (finalAlpha < 0.01) discard;
    gl_FragColor = vec4(accumLight, finalAlpha);
  }
`;

export function createVaporCone(jetRoot, initialPreset, qualityPreset) {
  const geo = new THREE.BoxGeometry(19.5, 19.5, 14.5);
  geo.translate(0, 0, 2.6);

  const uniforms = {
    uLocalCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(...initialPreset.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(...initialPreset.sunColor) },
    uTime: { value: 0 },
    uIntensity: { value: 0.0 },
    uSteps: { value: qualityPreset.vaporSteps }
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: VAPOR_VERT,
    fragmentShader: VAPOR_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide // Render back faces so camera stays seamless even when flying close/inside!
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 14;
  mesh.frustumCulled = false;
  jetRoot.add(mesh);

  const invMat = new THREE.Matrix4();
  const localCam = new THREE.Vector3();

  function update(time, camera, intensity) {
    uniforms.uTime.value = time;
    uniforms.uIntensity.value = intensity;
    mesh.visible = intensity > 0.015;
    if (!mesh.visible) return;

    mesh.updateMatrixWorld();
    invMat.copy(mesh.matrixWorld).invert();
    localCam.copy(camera.position).applyMatrix4(invMat);
    uniforms.uLocalCamPos.value.copy(localCam);
  }

  function applyPreset(preset) {
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunColor.value.setRGB(...preset.sunColor);
  }

  function setQuality(q) {
    uniforms.uSteps.value = q.vaporSteps;
  }

  return { mesh, uniforms, update, applyPreset, setQuality };
}
