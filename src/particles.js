import * as THREE from 'three';
import { createSmokeSpriteTexture, createFlameSpriteTexture, createGlowSpriteTexture } from './textures.js';

// Soft GPU-sprite particle simulation for real billowing smoke, incandescent fire, exhaust plumes,
// contrails, flares, and flying sparks — ZERO cubes!

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aRot;
  attribute float aAlpha;
  attribute vec3 aColor;

  varying float vRot;
  varying float vAlpha;
  varying vec3 vColor;

  uniform float uPixelScale;

  void main() {
    vRot = aRot;
    vAlpha = aAlpha;
    vColor = aColor;

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp((aSize * uPixelScale) / max(1.0, -mvPos.z), 1.5, 220.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vRot;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float c = cos(vRot);
    float s = sin(vRot);
    uv = mat2(c, -s, s, c) * uv + 0.5;

    vec4 tex = texture2D(uMap, uv);
    float a = tex.a * vAlpha;
    if (a <= 0.005) discard;
    gl_FragColor = vec4(tex.rgb * vColor, a);
  }
`;

class ParticlePool {
  constructor(maxCount, texture, blending, depthWrite = false) {
    this.max = maxCount;
    this.cursor = 0;

    this.pos = new Float32Array(maxCount * 3);
    this.vel = new Float32Array(maxCount * 3);
    this.color = new Float32Array(maxCount * 3);
    this.size = new Float32Array(maxCount);
    this.sizeStart = new Float32Array(maxCount);
    this.sizeEnd = new Float32Array(maxCount);
    this.alpha = new Float32Array(maxCount);
    this.alphaStart = new Float32Array(maxCount);
    this.rot = new Float32Array(maxCount);
    this.spin = new Float32Array(maxCount);
    this.age = new Float32Array(maxCount);
    this.life = new Float32Array(maxCount);
    this.drag = new Float32Array(maxCount);
    this.gravity = new Float32Array(maxCount);
    this.colorMode = new Uint8Array(maxCount); // 0 = constant tint, 1 = fire blackbody ramp, 2 = smoke darken

    // Hide all initially
    this.life.fill(0);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1));

    this.mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uMap: { value: texture },
        uPixelScale: { value: 650.0 }
      },
      transparent: true,
      blending,
      depthWrite
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = blending === THREE.AdditiveBlending ? 12 : 10;
  }

  spawn(opts) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;

    const i3 = i * 3;
    this.pos[i3] = opts.x;
    this.pos[i3 + 1] = opts.y;
    this.pos[i3 + 2] = opts.z;

    this.vel[i3] = opts.vx || 0;
    this.vel[i3 + 1] = opts.vy || 0;
    this.vel[i3 + 2] = opts.vz || 0;

    this.color[i3] = opts.r ?? 1;
    this.color[i3 + 1] = opts.g ?? 1;
    this.color[i3 + 2] = opts.b ?? 1;

    this.sizeStart[i] = opts.sizeStart ?? 2;
    this.sizeEnd[i] = opts.sizeEnd ?? 8;
    this.size[i] = this.sizeStart[i];

    this.alphaStart[i] = opts.alpha ?? 0.8;
    this.alpha[i] = this.alphaStart[i];

    this.rot[i] = Math.random() * Math.PI * 2;
    this.spin[i] = (Math.random() - 0.5) * (opts.spin ?? 1.4);

    this.age[i] = 0;
    this.life[i] = opts.life ?? 1.0;
    this.drag[i] = opts.drag ?? 0.6;
    this.gravity[i] = opts.gravity ?? 0;
    this.colorMode[i] = opts.colorMode ?? 0;
  }

  update(dt, viewportHeight) {
    this.mat.uniforms.uPixelScale.value = viewportHeight * 0.85;
    const damp = (d) => Math.max(0, 1 - d * dt);

    for (let i = 0; i < this.max; i++) {
      const maxL = this.life[i];
      if (maxL <= 0) {
        this.alpha[i] = 0;
        continue;
      }

      this.age[i] += dt;
      if (this.age[i] >= maxL) {
        this.life[i] = 0;
        this.alpha[i] = 0;
        continue;
      }

      const t = this.age[i] / maxL;
      const i3 = i * 3;
      const f = damp(this.drag[i]);

      this.vel[i3] *= f;
      this.vel[i3 + 1] = this.vel[i3 + 1] * f + this.gravity[i] * dt;
      this.vel[i3 + 2] *= f;

      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;

      this.rot[i] += this.spin[i] * dt;
      this.size[i] = this.sizeStart[i] + (this.sizeEnd[i] - this.sizeStart[i]) * Math.pow(t, 0.72);

      // Smooth fade-in and gentle dissipation tail
      const fadeIn = Math.min(1.0, t / 0.12);
      const fadeOut = Math.pow(1.0 - t, 1.35);
      this.alpha[i] = this.alphaStart[i] * fadeIn * fadeOut;

      // Dynamic blackbody temperature shift for real combustion flames
      if (this.colorMode[i] === 1) {
        this.color[i3] = 2.6 * (1.0 - t * 0.35);
        this.color[i3 + 1] = Math.max(0.18, (1.0 - t * 0.78) * 1.9);
        this.color[i3 + 2] = Math.max(0.05, Math.pow(1.0 - t, 2.6) * 1.6);
      }
    }

    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aRot.needsUpdate = true;
  }
}

export function createParticleSystem(scene) {
  const smokeTex = createSmokeSpriteTexture();
  const flameTex = createFlameSpriteTexture();
  const glowTex = createGlowSpriteTexture();

  const smokePool = new ParticlePool(1400, smokeTex, THREE.NormalBlending, false);
  const firePool = new ParticlePool(950, flameTex, THREE.AdditiveBlending, false);
  const sparkPool = new ParticlePool(650, glowTex, THREE.AdditiveBlending, false);

  scene.add(smokePool.points, firePool.points, sparkPool.points);

  function spawnExhaust(x, y, z, vx, vy, vz, throttle, airspeed = 100) {
    const ab = Math.max(0, (throttle - 0.62) / 0.38);
    // Sleek, tight incandescent afterburner flame core (never blocks jet or camera!)
    if (ab > 0.12) {
      firePool.spawn({
        x: x + (Math.random() - 0.5) * 0.16,
        y: y + (Math.random() - 0.5) * 0.16,
        z: z + (Math.random() - 0.5) * 0.16,
        vx: vx + (Math.random() - 0.5) * 1.6,
        vy: vy + (Math.random() - 0.5) * 1.6,
        vz: vz + (Math.random() - 0.5) * 1.6,
        sizeStart: 0.9 + ab * 0.55,
        sizeEnd: 1.9 + ab * 1.1,
        alpha: 0.22 + ab * 0.24,
        life: 0.08 + ab * 0.05,
        drag: 2.2,
        colorMode: 1
      });
    }
    // Modern stealth turbofans burn very clean — only faint heat wisps when airborne at high thrust!
    if (airspeed > 35 && ab > 0.15 && Math.random() < 0.24) {
      smokePool.spawn({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + (Math.random() - 0.5) * 0.25,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: vx * 0.15 + (Math.random() - 0.5) * 1.0,
        vy: vy * 0.15 + 0.5,
        vz: vz * 0.15 + (Math.random() - 0.5) * 1.0,
        r: 0.85,
        g: 0.88,
        b: 0.92,
        sizeStart: 0.75,
        sizeEnd: 2.6,
        alpha: 0.048,
        life: 0.42,
        drag: 1.2,
        gravity: 0.6
      });
    }
  }

  function spawnContrail(x, y, z, strength = 1.0) {
    smokePool.spawn({
      x,
      y,
      z,
      vx: (Math.random() - 0.5) * 0.5,
      vy: (Math.random() - 0.5) * 0.5,
      vz: (Math.random() - 0.5) * 0.5,
      r: 0.94,
      g: 0.97,
      b: 1.0,
      sizeStart: 0.42,
      sizeEnd: 2.35,
      alpha: 0.11 * strength,
      life: 0.95 + Math.random() * 0.35,
      drag: 0.55,
      gravity: 0.1
    });
  }

  function spawnMissileTrail(x, y, z, vx, vy, vz) {
    firePool.spawn({
      x,
      y,
      z,
      vx: vx * 0.08,
      vy: vy * 0.08,
      vz: vz * 0.08,
      sizeStart: 1.0,
      sizeEnd: 2.1,
      alpha: 0.52,
      life: 0.09,
      drag: 1.4,
      colorMode: 1
    });
    if (Math.random() < 0.65) {
      smokePool.spawn({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + (Math.random() - 0.5) * 0.25,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 0.6 + Math.random() * 0.8,
        vz: (Math.random() - 0.5) * 1.2,
        r: 0.9,
        g: 0.9,
        b: 0.92,
        sizeStart: 0.65,
        sizeEnd: 3.6,
        alpha: 0.2,
        life: 1.05 + Math.random() * 0.4,
        drag: 0.7,
        gravity: 0.9
      });
    }
  }

  function spawnFlare(x, y, z, vx, vy, vz) {
    sparkPool.spawn({
      x,
      y,
      z,
      vx,
      vy,
      vz,
      r: 3.2,
      g: 2.4,
      b: 1.3,
      sizeStart: 7.5,
      sizeEnd: 3.2,
      alpha: 0.95,
      life: 2.4,
      drag: 0.22,
      gravity: -16.0
    });
    smokePool.spawn({
      x,
      y,
      z,
      vx: vx * 0.2,
      vy: 2.0,
      vz: vz * 0.2,
      r: 0.92,
      g: 0.89,
      b: 0.84,
      sizeStart: 2.2,
      sizeEnd: 13.0,
      alpha: 0.42,
      life: 2.4,
      drag: 0.5,
      gravity: 2.0
    });
  }

  function spawnMuzzleFlash(x, y, z) {
    sparkPool.spawn({
      x,
      y,
      z,
      r: 2.9,
      g: 1.9,
      b: 0.9,
      sizeStart: 4.5,
      sizeEnd: 0.8,
      alpha: 0.92,
      life: 0.06,
      drag: 0.0
    });
  }

  function spawnImpactSparks(x, y, z, count = 12) {
    for (let i = 0; i < count; i++) {
      sparkPool.spawn({
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * 48,
        vy: Math.random() * 34 + 6,
        vz: (Math.random() - 0.5) * 48,
        r: 2.8,
        g: 1.6,
        b: 0.65,
        sizeStart: 2.8,
        sizeEnd: 0.9,
        alpha: 0.95,
        life: 0.45 + Math.random() * 0.45,
        drag: 0.4,
        gravity: -28.0
      });
    }
    firePool.spawn({
      x,
      y,
      z,
      sizeStart: 4.0,
      sizeEnd: 14.0,
      alpha: 0.88,
      life: 0.35,
      drag: 1.4,
      colorMode: 1
    });
  }

  // Full multi-stage cinematic explosion: blinding flash, blackbody fireball, rolling dark smoke, flying sparks
  function spawnExplosion(x, y, z, scale = 1.0) {
    // 1. Hot blinding core flash (triggers anamorphic flare!)
    sparkPool.spawn({
      x,
      y,
      z,
      r: 4.2,
      g: 3.1,
      b: 1.9,
      sizeStart: 24 * scale,
      sizeEnd: 6 * scale,
      alpha: 1.0,
      life: 0.24,
      drag: 0
    });

    // 2. Crisp expanding fireball
    const fireCount = Math.round(16 * Math.min(1.4, scale));
    for (let i = 0; i < fireCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = (Math.random() - 0.35) * Math.PI;
      const spd = (12 + Math.random() * 24) * scale;
      firePool.spawn({
        x: x + (Math.random() - 0.5) * 2.5 * scale,
        y: y + (Math.random() - 0.5) * 2.5 * scale,
        z: z + (Math.random() - 0.5) * 2.5 * scale,
        vx: Math.cos(a) * Math.cos(e) * spd,
        vy: Math.sin(e) * spd + 8 * scale,
        vz: Math.sin(a) * Math.cos(e) * spd,
        sizeStart: (4.5 + Math.random() * 3.5) * scale,
        sizeEnd: (13 + Math.random() * 6) * scale,
        alpha: 0.78,
        life: 0.48 + Math.random() * 0.32,
        drag: 1.6,
        gravity: 5.5,
        colorMode: 1,
        spin: 2.0
      });
    }

    // 3. Light, fast-clearing smoke plume (keeps air combat clear & readable!)
    const smokeCount = Math.round(10 * Math.min(1.3, scale));
    for (let i = 0; i < smokeCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (5 + Math.random() * 14) * scale;
      const shade = 0.16 + Math.random() * 0.14;
      smokePool.spawn({
        x: x + (Math.random() - 0.5) * 4 * scale,
        y: y + (Math.random() - 0.5) * 3 * scale,
        z: z + (Math.random() - 0.5) * 4 * scale,
        vx: Math.cos(a) * spd,
        vy: (6 + Math.random() * 12) * scale,
        vz: Math.sin(a) * spd,
        r: shade * 1.1,
        g: shade * 1.0,
        b: shade * 0.95,
        sizeStart: (4.5 + Math.random() * 3) * scale,
        sizeEnd: (15 + Math.random() * 8) * scale,
        alpha: 0.34,
        life: 1.45 + Math.random() * 0.9,
        drag: 0.95,
        gravity: 4.0,
        spin: 0.8
      });
    }

    // 4. Ballistic incandescent sparks
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * Math.PI * 0.7 - 0.15;
      const spd = (35 + Math.random() * 68) * scale;
      sparkPool.spawn({
        x,
        y,
        z,
        vx: Math.cos(a) * Math.cos(e) * spd,
        vy: Math.sin(e) * spd + 16,
        vz: Math.sin(a) * Math.cos(e) * spd,
        r: 3.4,
        g: 1.9,
        b: 0.65,
        sizeStart: 3.2 * scale,
        sizeEnd: 0.8,
        alpha: 0.95,
        life: 0.85 + Math.random() * 0.85,
        drag: 0.28,
        gravity: -28.0
      });
    }
  }

  function update(dt, viewportHeight) {
    smokePool.update(dt, viewportHeight);
    firePool.update(dt, viewportHeight);
    sparkPool.update(dt, viewportHeight);
  }

  return {
    spawnExhaust,
    spawnContrail,
    spawnMissileTrail,
    spawnFlare,
    spawnMuzzleFlash,
    spawnImpactSparks,
    spawnExplosion,
    update
  };
}
