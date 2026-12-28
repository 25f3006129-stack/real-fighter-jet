import * as THREE from 'three';

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform float uNightFactor;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);

    float elev = clamp(dir.y, 0.0, 1.0);
    float horizonBlend = pow(1.0 - elev, 2.35);

    vec3 col = mix(uZenithColor, uHorizonColor, horizonBlend);

    // Subtle below-horizon bounce so SSR & PMREM stay rich
    if (dir.y < 0.0) {
      col = mix(uHorizonColor * 0.55, uZenithColor * 0.22, clamp(-dir.y * 3.0, 0.0, 1.0));
    }

    // Mie forward scattering haze around the sun
    float mu = max(dot(dir, sunDir), 0.0);
    float mieWide = pow(mu, 6.0) * 0.42;
    float mieTight = pow(mu, 48.0) * 0.95;
    col += uSunColor * (mieWide + mieTight) * mix(1.0, 0.32, uNightFactor);

    // Crisp HDR sun disc (triggers god rays + anamorphic lens flare!)
    float sunDisc = smoothstep(0.9987, 0.99945, mu);
    col += uSunColor * sunDisc * mix(14.0, 3.2, uNightFactor);

    // Subtle high-altitude cirrus veil
    float cirrusMask = smoothstep(0.06, 0.48, dir.y);
    vec2 cUv = dir.xz / max(0.18, dir.y + 0.15) * 1.4 + uTime * 0.004;
    float streak = sin(cUv.x * 2.2 + sin(cUv.y * 1.7) * 1.8) * 0.5 + 0.5;
    streak *= sin(cUv.y * 4.1 - cUv.x * 0.9) * 0.5 + 0.5;
    col += mix(uHorizonColor, uSunColor, 0.45) * streak * cirrusMask * 0.08 * (1.0 - uNightFactor * 0.6);

    // Subtle stars at night
    if (uNightFactor > 0.1 && dir.y > 0.03) {
      vec3 sp = floor(dir * 320.0);
      float st = hash31(sp);
      if (st > 0.996) {
        float tw = 0.7 + 0.3 * sin(uTime * 2.5 + st * 400.0);
        col += vec3(0.82, 0.88, 1.0) * smoothstep(0.996, 0.9998, st) * 1.6 * uNightFactor * tw * elev;
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSkySystem(renderer, initialPreset) {
  const geo = new THREE.SphereGeometry(4800, 48, 32);
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(...initialPreset.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(...initialPreset.sunColor) },
    uZenithColor: { value: new THREE.Color(...initialPreset.skyZenith) },
    uHorizonColor: { value: new THREE.Color(...initialPreset.skyHorizon) },
    uNightFactor: { value: initialPreset.ambientNight },
    uTime: { value: 0 }
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let envRT = null;

  function buildEnvironment(preset) {
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunColor.value.setRGB(...preset.sunColor);
    uniforms.uZenithColor.value.setRGB(...preset.skyZenith);
    uniforms.uHorizonColor.value.setRGB(...preset.skyHorizon);
    uniforms.uNightFactor.value = preset.ambientNight;

    // Bake the sky dome + ocean bounce into a real PMREM environment map for metallic PBR reflections
    const envScene = new THREE.Scene();
    const envDome = new THREE.Mesh(
      new THREE.SphereGeometry(60, 24, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          uSunDir: { value: uniforms.uSunDir.value.clone() },
          uSunColor: { value: uniforms.uSunColor.value.clone() },
          uZenithColor: { value: uniforms.uZenithColor.value.clone() },
          uHorizonColor: { value: uniforms.uHorizonColor.value.clone() },
          uNightFactor: { value: uniforms.uNightFactor.value },
          uTime: { value: 0 }
        },
        side: THREE.BackSide
      })
    );
    envScene.add(envDome);

    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.03);
    envDome.geometry.dispose();
    envDome.material.dispose();
    return envRT.texture;
  }

  return { mesh, uniforms, buildEnvironment };
}
