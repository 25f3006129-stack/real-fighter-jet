import * as THREE from 'three';

const FULL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Composite volumetric clouds seamlessly over the HDR scene (plus subtle fog wrap inside clouds)
const CLOUD_COMP_FRAG = /* glsl */ `
  uniform sampler2D uSceneTex;
  uniform sampler2D uCloudTex;
  uniform float uCloudDensity;
  uniform float uInCloudMist;
  uniform vec3 uMistColor;
  varying vec2 vUv;

  void main() {
    vec3 sceneCol = texture2D(uSceneTex, vUv).rgb;
    vec4 cloud = texture2D(uCloudTex, vUv);
    vec3 col = mix(sceneCol, cloud.rgb, cloud.a);
    // Subtle enveloping mist when flying straight through a storm cloud
    col = mix(col, uMistColor, uInCloudMist * 0.14);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Screen-space radial volumetric God Rays (crepuscular sunbeams carved by clouds, city, canyon & jet!)
const GODRAYS_FRAG = /* glsl */ `
  uniform sampler2D uSceneDepth;
  uniform sampler2D uCloudTex;
  uniform vec2 uSunScreenPos;
  uniform vec3 uSunColor;
  uniform float uIntensity;
  uniform float uSunVisible;
  uniform int uRaySteps;
  varying vec2 vUv;

  void main() {
    if (uIntensity <= 0.01 || uSunVisible <= 0.01) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec2 delta = (vUv - uSunScreenPos) * (0.92 / float(uRaySteps));
    vec2 uv = vUv;
    float illum = 1.0;
    float decay = 0.955;
    float accum = 0.0;

    for (int i = 0; i < 40; i++) {
      if (i >= uRaySteps) break;
      uv -= delta;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;

      // Sky pixels (far depth) emit light; terrain, skyscrapers & jet occlude beams!
      float depth = texture2D(uSceneDepth, uv).x;
      float isSky = smoothstep(0.992, 0.9994, depth);
      // Thin storm cloud edges scatter dramatic silver shafts while dense cores cast shadows
      float cloudAlpha = texture2D(uCloudTex, uv).a;
      float cloudShaft = mix(1.0, 0.14, smoothstep(0.18, 0.88, cloudAlpha));

      float sampleL = isSky * cloudShaft;
      accum += sampleL * illum * 0.048;
      illum *= decay;
    }

    // Distance falloff from projected sun disc
    float dSun = length((vUv - uSunScreenPos) * vec2(1.4, 1.0));
    float radialFade = exp(-dSun * 1.45);
    vec3 col = uSunColor * accum * radialFade * uIntensity * uSunVisible * 1.45;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Extract ultra-bright HDR sources (sun, afterburners, explosions, ocean glint, headlights)
const BRIGHT_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform float uThreshold;
  varying vec2 vUv;

  void main() {
    vec3 c = texture2D(uTex, vUv).rgb;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float soft = smoothstep(uThreshold * 0.65, uThreshold * 1.45, luma);
    vec3 outCol = c * soft * 0.72;
    gl_FragColor = vec4(min(outCol, vec3(12.0)), 1.0);
  }
`;

// Wide directional horizontal streak pass — authentic Panavision anamorphic movie-camera flare!
const ANAMORPHIC_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec2 uTexel;
  uniform float uStretch;
  uniform vec3 uTint;
  varying vec2 vUv;

  void main() {
    vec3 sum = vec3(0.0);
    float wSum = 0.0;
    // Wide asymmetric streak taps along horizontal sensor axis
    for (int i = -12; i <= 12; i++) {
      float fi = float(i);
      float w = exp(-(fi * fi) / 48.0);
      vec2 off = vec2(fi * uTexel.x * uStretch, 0.0);
      vec2 suv = clamp(vUv + off, 0.0, 1.0);
      sum += texture2D(uTex, suv).rgb * w;
      wSum += w;
    }
    vec3 streak = (sum / wSum) * uTint;
    gl_FragColor = vec4(streak, 1.0);
  }
`;

// Final ACES Filmic Tone Mapping + God Rays + Anamorphic Streaks + Speed Chromatic Aberration + Vignette
const FINAL_FRAG = /* glsl */ `
  uniform sampler2D uSceneTex;
  uniform sampler2D uGodRayTex;
  uniform sampler2D uStreakTex;
  uniform sampler2D uBloomTex;
  uniform float uExposure;
  uniform float uAnamorphicIntensity;
  uniform float uSpeedFactor;
  uniform float uGBlackout;
  varying vec2 vUv;

  vec3 acesFilm(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec2 center = vUv - 0.5;
    float dist = length(center);

    // Subtle radial chromatic aberration when screaming past Mach 1
    float ca = (0.0012 + uSpeedFactor * 0.0042) * dist * dist;
    vec3 base;
    base.r = texture2D(uSceneTex, vUv + center * ca).r;
    base.g = texture2D(uSceneTex, vUv).g;
    base.b = texture2D(uSceneTex, vUv - center * ca).b;

    vec3 godRays = texture2D(uGodRayTex, vUv).rgb;
    vec3 streak = texture2D(uStreakTex, vUv).rgb * uAnamorphicIntensity;
    vec3 bloom = texture2D(uBloomTex, vUv).rgb * 0.36;

    vec3 hdr = base + godRays + streak * 0.95 + bloom;

    // Gentle exposure & ACES Filmic tone mapping
    vec3 mapped = acesFilm(hdr * uExposure);

    // Subtle filmic vignette + G-load tunnel vision
    float vig = smoothstep(0.95, 0.36, dist * (1.0 + uGBlackout * 0.55));
    mapped *= mix(0.68, 1.0, vig);
    mapped *= (1.0 - uGBlackout * 0.35);

    // Linear -> sRGB encoding
    mapped = pow(mapped, vec3(1.0 / 2.2));
    gl_FragColor = vec4(mapped, 1.0);
  }
`;

// High-quality FXAA luminance-edge anti-aliasing (eliminates jagged wing, cable, mullion, and ring edges!)
const FXAA_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec2 uInvRes;
  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    vec3 rgbM = texture2D(uTex, vUv).rgb;
    vec3 rgbNW = texture2D(uTex, vUv + vec2(-1.0, -1.0) * uInvRes).rgb;
    vec3 rgbNE = texture2D(uTex, vUv + vec2( 1.0, -1.0) * uInvRes).rgb;
    vec3 rgbSW = texture2D(uTex, vUv + vec2(-1.0,  1.0) * uInvRes).rgb;
    vec3 rgbSE = texture2D(uTex, vUv + vec2( 1.0,  1.0) * uInvRes).rgb;

    float lM  = luma(rgbM);
    float lNW = luma(rgbNW);
    float lNE = luma(rgbNE);
    float lSW = luma(rgbSW);
    float lSE = luma(rgbSE);

    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    float range = lMax - lMin;

    // Skip flat areas quickly to preserve crisp textures
    if (range < max(0.0312, lMax * 0.125)) {
      gl_FragColor = vec4(rgbM, 1.0);
      return;
    }

    vec2 dir;
    dir.x = -((lNW + lNE) - (lSW + lSE));
    dir.y =  ((lNW + lSW) - (lNE + lSE));
    float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
    float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
    dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uInvRes;

    vec3 rgbA = 0.5 * (
      texture2D(uTex, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
      texture2D(uTex, vUv + dir * (2.0 / 3.0 - 0.5)).rgb
    );
    vec3 rgbB = rgbA * 0.5 + 0.25 * (
      texture2D(uTex, vUv + dir * -0.5).rgb +
      texture2D(uTex, vUv + dir *  0.5).rgb
    );
    float lB = luma(rgbB);
    gl_FragColor = vec4((lB < lMin || lB > lMax) ? rgbA : rgbB, 1.0);
  }
`;

function createRT(w, h, withDepth = false, halfFloat = true) {
  const opts = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthBuffer: withDepth,
    stencilBuffer: false
  };
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), opts);
  if (withDepth) {
    rt.depthTexture = new THREE.DepthTexture(Math.max(1, w), Math.max(1, h));
    rt.depthTexture.type = THREE.UnsignedIntType;
    rt.depthTexture.format = THREE.DepthFormat;
  }
  return rt;
}

export function createPostPipeline(renderer, initialPreset, qualityPreset) {
  const fsScene = new THREE.Scene();
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fsGeo = new THREE.PlaneGeometry(2, 2);

  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  let w = Math.max(1, Math.floor(size.x));
  let h = Math.max(1, Math.floor(size.y));

  let ssrRT = createRT(w, h, true, true);
  let hdrRT = createRT(w, h, true, true);
  let compRT = createRT(w, h, false, true);
  let cloudRT = createRT(Math.floor(w * qualityPreset.cloudScale), Math.floor(h * qualityPreset.cloudScale), false, true);
  let rayRT = createRT(Math.floor(w * 0.5), Math.floor(h * 0.5), false, true);
  let brightRT = createRT(Math.floor(w * 0.5), Math.floor(h * 0.5), false, true);
  let streakRT1 = createRT(Math.floor(w * 0.35), Math.floor(h * 0.25), false, true);
  let streakRT2 = createRT(Math.floor(w * 0.25), Math.floor(h * 0.2), false, true);
  let aaRT = createRT(w, h, false, false);

  const fxaaMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: FXAA_FRAG,
    uniforms: {
      uTex: { value: null },
      uInvRes: { value: new THREE.Vector2(1 / w, 1 / h) }
    },
    depthTest: false,
    depthWrite: false
  });

  const cloudCompMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: CLOUD_COMP_FRAG,
    uniforms: {
      uSceneTex: { value: null },
      uCloudTex: { value: null },
      uCloudDensity: { value: 1.0 },
      uInCloudMist: { value: 0.0 },
      uMistColor: { value: new THREE.Color(0.55, 0.62, 0.72) }
    },
    depthTest: false,
    depthWrite: false
  });

  const godRayMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: GODRAYS_FRAG,
    uniforms: {
      uSceneDepth: { value: null },
      uCloudTex: { value: null },
      uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
      uSunColor: { value: new THREE.Color(...initialPreset.sunColor) },
      uIntensity: { value: 1.0 },
      uSunVisible: { value: 1.0 },
      uRaySteps: { value: qualityPreset.raySteps }
    },
    depthTest: false,
    depthWrite: false
  });

  const brightMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: BRIGHT_FRAG,
    uniforms: {
      uTex: { value: null },
      uThreshold: { value: 1.05 }
    },
    depthTest: false,
    depthWrite: false
  });

  const streakMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: ANAMORPHIC_FRAG,
    uniforms: {
      uTex: { value: null },
      uTexel: { value: new THREE.Vector2(1 / streakRT1.width, 1 / streakRT1.height) },
      uStretch: { value: 3.4 },
      uTint: { value: new THREE.Color(...initialPreset.anamorphicTint) }
    },
    depthTest: false,
    depthWrite: false
  });

  const finalMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: FINAL_FRAG,
    uniforms: {
      uSceneTex: { value: null },
      uGodRayTex: { value: null },
      uStreakTex: { value: null },
      uBloomTex: { value: null },
      uExposure: { value: initialPreset.exposure },
      uAnamorphicIntensity: { value: 1.0 },
      uSpeedFactor: { value: 0.0 },
      uGBlackout: { value: 0.0 }
    },
    depthTest: false,
    depthWrite: false
  });

  const fsQuad = new THREE.Mesh(fsGeo, finalMat);
  fsScene.add(fsQuad);

  let currentCloudScale = qualityPreset.cloudScale;

  function resize(newW, newH, cloudScale = currentCloudScale) {
    currentCloudScale = cloudScale;
    renderer.getDrawingBufferSize(size);
    w = Math.max(1, Math.floor(size.x || newW));
    h = Math.max(1, Math.floor(size.y || newH));

    [ssrRT, hdrRT, compRT, cloudRT, rayRT, brightRT, streakRT1, streakRT2, aaRT].forEach((rt) => rt.dispose());
    ssrRT = createRT(w, h, true, true);
    hdrRT = createRT(w, h, true, true);
    compRT = createRT(w, h, false, true);
    cloudRT = createRT(Math.max(64, Math.floor(w * cloudScale)), Math.max(64, Math.floor(h * cloudScale)), false, true);
    rayRT = createRT(Math.max(64, Math.floor(w * 0.5)), Math.max(64, Math.floor(h * 0.5)), false, true);
    brightRT = createRT(Math.max(64, Math.floor(w * 0.5)), Math.max(64, Math.floor(h * 0.5)), false, true);
    streakRT1 = createRT(Math.max(64, Math.floor(w * 0.35)), Math.max(32, Math.floor(h * 0.25)), false, true);
    streakRT2 = createRT(Math.max(64, Math.floor(w * 0.25)), Math.max(32, Math.floor(h * 0.2)), false, true);
    aaRT = createRT(w, h, false, false);
    fxaaMat.uniforms.uInvRes.value.set(1 / w, 1 / h);
  }

  function applyPreset(preset) {
    godRayMat.uniforms.uSunColor.value.setRGB(...preset.sunColor);
    streakMat.uniforms.uTint.value.setRGB(...preset.anamorphicTint);
    finalMat.uniforms.uExposure.value = preset.exposure;
    cloudCompMat.uniforms.uMistColor.value.setRGB(...preset.cloudLight).multiplyScalar(0.75);
  }

  function setQuality(q) {
    godRayMat.uniforms.uRaySteps.value = q.raySteps;
    if (Math.abs(q.cloudScale - currentCloudScale) > 0.01) {
      resize(w, h, q.cloudScale);
    }
  }

  const sunWorldPos = new THREE.Vector3();
  const sunNdc = new THREE.Vector3();
  const camFwd = new THREE.Vector3();

  function renderFrame({
    scene,
    camera,
    ocean,
    vapor,
    clouds,
    sunDir,
    time,
    dt,
    fxSettings,
    speedFactor,
    gBlackout,
    inCloudMist
  }) {
    const useSSR = Boolean(fxSettings.ssrEnabled && fxSettings.ssr > 0.01 && ocean.mesh.visible);
    const useClouds = Boolean(fxSettings.cloudsEnabled && fxSettings.clouds > 0.01);
    const useGodRays = Boolean(fxSettings.godRaysEnabled && fxSettings.godRays > 0.01);
    const useAnamorphic = Boolean(fxSettings.anamorphicEnabled && fxSettings.anamorphic > 0.01);

    if (!useClouds) {
      renderer.setRenderTarget(cloudRT);
      renderer.clear();
    }
    if (!useGodRays) {
      renderer.setRenderTarget(rayRT);
      renderer.clear();
    }
    if (!useAnamorphic) {
      renderer.setRenderTarget(brightRT);
      renderer.clear();
      renderer.setRenderTarget(streakRT2);
      renderer.clear();
    }

    // Pass 1: SSR reflection pass (skipped when disabled / LOW mode)
    if (useSSR) {
      ocean.mesh.visible = false;
      const prevVaporVis = vapor.mesh.visible;
      vapor.mesh.visible = false;
      renderer.setRenderTarget(ssrRT);
      renderer.clear();
      renderer.render(scene, camera);
      ocean.mesh.visible = true;
      vapor.mesh.visible = prevVaporVis;
      ocean.uniforms.uSSRStrength.value = fxSettings.ssr;
      ocean.update(time, camera, ssrRT.texture, ssrRT.depthTexture);
    } else {
      ocean.uniforms.uSSRStrength.value = 0.0;
      ocean.update(time, camera, ssrRT.texture, ssrRT.depthTexture);
    }

    // Pass 2: Full HDR scene render
    renderer.setRenderTarget(hdrRT);
    renderer.clear();
    renderer.render(scene, camera);

    // Pass 3 & 4: Volumetric 3D storm clouds
    let activeSceneTex = hdrRT.texture;
    if (useClouds) {
      clouds.update(time, dt, camera, hdrRT.depthTexture);
      renderer.setRenderTarget(cloudRT);
      renderer.clear();
      renderer.render(clouds.scene, clouds.camera);

      cloudCompMat.uniforms.uSceneTex.value = hdrRT.texture;
      cloudCompMat.uniforms.uCloudTex.value = cloudRT.texture;
      cloudCompMat.uniforms.uInCloudMist.value = inCloudMist;
      fsQuad.material = cloudCompMat;
      renderer.setRenderTarget(compRT);
      renderer.render(fsScene, fsCam);
      activeSceneTex = compRT.texture;
    }

    // Pass 5: Project sun position to screen space and trace crepuscular God Rays
    if (useGodRays) {
      sunWorldPos.copy(camera.position).addScaledVector(sunDir, 3200);
      sunNdc.copy(sunWorldPos).project(camera);
      camera.getWorldDirection(camFwd);
      const sunDot = camFwd.dot(sunDir);
      const sunVis = THREE.MathUtils.smoothstep(sunDot, 0.02, 0.55);

      godRayMat.uniforms.uSceneDepth.value = hdrRT.depthTexture;
      godRayMat.uniforms.uCloudTex.value = cloudRT.texture;
      godRayMat.uniforms.uSunScreenPos.value.set(sunNdc.x * 0.5 + 0.5, sunNdc.y * 0.5 + 0.5);
      godRayMat.uniforms.uIntensity.value = fxSettings.godRays;
      godRayMat.uniforms.uSunVisible.value = sunVis;
      fsQuad.material = godRayMat;
      renderer.setRenderTarget(rayRT);
      renderer.render(fsScene, fsCam);
    }

    // Pass 6: Bright-pass highlight extraction
    if (useAnamorphic) {
      brightMat.uniforms.uTex.value = activeSceneTex;
      brightMat.uniforms.uThreshold.value = 0.94;
      fsQuad.material = brightMat;
      renderer.setRenderTarget(brightRT);
      renderer.render(fsScene, fsCam);

      // Pass 7: Dual-stage horizontal Panavision anamorphic streak blur
      streakMat.uniforms.uTex.value = brightRT.texture;
      streakMat.uniforms.uTexel.value.set(1 / brightRT.width, 1 / brightRT.height);
      streakMat.uniforms.uStretch.value = 2.6;
      streakMat.uniforms.uTint.value.setRGB(...(fxSettings.presetTint || [0.6, 0.82, 1.0]));
      fsQuad.material = streakMat;
      renderer.setRenderTarget(streakRT1);
      renderer.render(fsScene, fsCam);

      streakMat.uniforms.uTex.value = streakRT1.texture;
      streakMat.uniforms.uTexel.value.set(1 / streakRT1.width, 1 / streakRT1.height);
      streakMat.uniforms.uStretch.value = 4.5;
      streakMat.uniforms.uTint.value.setRGB(1.0, 0.98, 0.95);
      fsQuad.material = streakMat;
      renderer.setRenderTarget(streakRT2);
      renderer.render(fsScene, fsCam);
    }

    // Pass 8: Final ACES Filmic composite into aaRT -> Pass 9: FXAA anti-aliasing to screen!
    finalMat.uniforms.uSceneTex.value = activeSceneTex;
    finalMat.uniforms.uGodRayTex.value = rayRT.texture;
    finalMat.uniforms.uStreakTex.value = streakRT2.texture;
    finalMat.uniforms.uBloomTex.value = brightRT.texture;
    finalMat.uniforms.uAnamorphicIntensity.value = useAnamorphic ? fxSettings.anamorphic : 0.0;
    finalMat.uniforms.uSpeedFactor.value = speedFactor;
    finalMat.uniforms.uGBlackout.value = gBlackout;
    fsQuad.material = finalMat;
    renderer.setRenderTarget(aaRT);
    renderer.render(fsScene, fsCam);

    fxaaMat.uniforms.uTex.value = aaRT.texture;
    fxaaMat.uniforms.uInvRes.value.set(1 / aaRT.width, 1 / aaRT.height);
    fsQuad.material = fxaaMat;
    renderer.setRenderTarget(null);
    renderer.render(fsScene, fsCam);
  }

  return { renderFrame, resize, applyPreset, setQuality };
}
