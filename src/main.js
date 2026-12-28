import * as THREE from 'three';
import { WORLD, TIME_PRESETS, QUALITY_PRESETS, getTerrainHeight } from './config.js';
import { FlightAudio } from './audio.js';
import { createSkySystem } from './sky.js';
import { createTerrain } from './terrain.js';
import { createProceduralForest } from './foliage.js';
import { createProceduralCity } from './city.js';
import { createOceanSystem } from './ocean.js';
import { createFighterJet } from './jet.js';
import { createVaporCone } from './vapor.js';
import { createVolumetricClouds } from './clouds.js';
import { createParticleSystem } from './particles.js';
import { createPostPipeline } from './postprocess.js';
import { createCombatSystem } from './gameplay.js';

// ---------- Renderer & Scene ----------
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: false
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY_PRESETS.high.pixelRatioCap));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NoToneMapping; // Handled in custom ACES HDR pass
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.autoClear = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.8, 6500);

// ---------- State ----------
let currentTimeKey = 'golden';
let currentQualityKey = 'high';
let currentPreset = TIME_PRESETS[currentTimeKey];
let currentQuality = QUALITY_PRESETS[currentQualityKey];

const fxSettings = {
  waves: 1.0,
  ssr: 1.0,
  clouds: 1.0,
  vapor: 1.0,
  godRays: 1.0,
  anamorphic: 1.0,
  invertPitch: false,
  autopilot: false,
  forceVapor: false,
  presetTint: currentPreset.anamorphicTint
};

const CAM_MODES = ['CHASE', 'HERO', 'COCKPIT', 'ORBIT'];
let camModeIdx = 0;

// Game state: 'title' | 'play' | 'free' | 'gameover'
let gameState = 'title';
let score = 0;
let kills = 0;
let wave = 1;
let hull = 100;
let ammo = 1200;
let missilesMax = 6;
let missilesReady = 6;
let missileReloadTimer = 0;
let flares = 16;
let flareTimer = 0;
let cannonTimer = 0;
let waveClearTimer = 0;
let crossedMach = false;

// Flight physics state
const jetPos = new THREE.Vector3(48, 86, 265);
const jetQuat = new THREE.Quaternion();
const jetEuler = new THREE.Euler(0.03, 0.56, 0.08, 'YXZ'); // Facing NW toward city, bridge, bay & canyon!
jetQuat.setFromEuler(jetEuler);
let throttle = 0.78;
let airspeed = 195; // m/s (Mach 1 ≈ 340 m/s scaled visually for punchy feel)
let smoothedG = 1.0;
let pitchRate = 0;
let rollRate = 0;
let yawRate = 0;
let prevY = jetPos.y;
const jetVel = new THREE.Vector3();
const jetFwd = new THREE.Vector3(0, 0, -1);

// ---------- Lighting & Environment ----------
const audio = new FlightAudio();
const sky = createSkySystem(renderer, currentPreset);
scene.add(sky.mesh);
scene.environment = sky.buildEnvironment(currentPreset);

const sunLight = new THREE.DirectionalLight(
  new THREE.Color(...currentPreset.sunColor),
  currentPreset.sunIntensity
);
sunLight.position.set(...currentPreset.sunDir).multiplyScalar(800);
scene.add(sunLight);

const hemiLight = new THREE.HemisphereLight(
  new THREE.Color(...currentPreset.hemiSky),
  new THREE.Color(...currentPreset.hemiGround),
  currentPreset.hemiIntensity
);
scene.add(hemiLight);

// Slight warm bounce rim from sunlit ocean onto jet underside
const rimLight = new THREE.DirectionalLight(0x6db6d8, 0.55);
rimLight.position.set(-200, -150, 300);
scene.add(rimLight);

// ---------- World Subsystems ----------
const terrain = createTerrain(currentPreset);
scene.add(terrain.mesh);

const forest = createProceduralForest(currentPreset);
scene.add(forest.group);

const city = createProceduralCity(currentPreset);
scene.add(city.group);

const ocean = createOceanSystem(currentPreset, currentQuality);
scene.add(ocean.mesh);

const jet = createFighterJet();
scene.add(jet.root);

const vapor = createVaporCone(jet.root, currentPreset, currentQuality);
const clouds = createVolumetricClouds(currentPreset, currentQuality);
const particles = createParticleSystem(scene);
const post = createPostPipeline(renderer, currentPreset, currentQuality);

// ---------- UI References ----------
const elTitle = document.getElementById('title-screen');
const elHud = document.getElementById('hud');
const elGameOver = document.getElementById('gameover-screen');
const elFxPanel = document.getElementById('fx-panel');
const elToast = document.getElementById('toast-feed');
const elTargetsLayer = document.getElementById('hud-targets-layer');

const elWave = document.getElementById('hud-wave');
const elTargets = document.getElementById('hud-targets');
const elScore = document.getElementById('hud-score');
const elCompass = document.getElementById('hud-compass-strip');
const elHeading = document.getElementById('hud-heading-readout');
const elHorizon = document.getElementById('hud-horizon');
const elPitchLadder = document.getElementById('hud-pitch-ladder');
const elSpeed = document.getElementById('hud-speed');
const elMach = document.getElementById('hud-mach');
const elThrPct = document.getElementById('hud-throttle-pct');
const elThrFill = document.getElementById('hud-throttle-fill');
const elAbTag = document.getElementById('hud-ab-tag');
const elG = document.getElementById('hud-g');
const elAoa = document.getElementById('hud-aoa');
const elAlt = document.getElementById('hud-alt');
const elVsi = document.getElementById('hud-vsi');
const elHullPct = document.getElementById('hud-hull-pct');
const elHullFill = document.getElementById('hud-hull-fill');
const elAmmo = document.getElementById('hud-ammo');
const elMslPips = document.getElementById('hud-msl-pips');
const elFlares = document.getElementById('hud-flares');
const elCamName = document.getElementById('hud-cam-name');
const elFps = document.getElementById('hud-fps');
const elMachBanner = document.getElementById('hud-mach-banner');
const elLockBanner = document.getElementById('hud-lock-banner');
const elWarnBanner = document.getElementById('hud-warning-banner');
const elVignette = document.getElementById('hud-vignette');

function showToast(msg) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  elToast.appendChild(d);
  setTimeout(() => d.remove(), 2250);
}

// Build static compass tape (3x wrap for seamless scrolling)
(function buildCompass() {
  const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  let html = '';
  for (let rep = 0; rep < 3; rep++) {
    for (let deg = 0; deg < 360; deg += 15) {
      const txt = labels[deg] || String(deg).padStart(3, '0');
      const cls = labels[deg] ? 'compass-tick cardinal' : 'compass-tick';
      html += `<span class="${cls}">${txt}</span>`;
    }
  }
  elCompass.innerHTML = html;
})();

// Build pitch ladder rungs
(function buildPitchLadder() {
  let html = '';
  for (let p = -30; p <= 30; p += 10) {
    if (p === 0) continue;
    const topPx = 110 - p * 3.2;
    html += `<div class="pitch-rung" style="top:${topPx}px"><span>${p}</span><span>${p}</span></div>`;
  }
  elPitchLadder.innerHTML = html;
})();

// Build missile pips
function renderMissilePips() {
  let html = '';
  for (let i = 0; i < missilesMax; i++) {
    html += `<span class="hud-pip${i < missilesReady ? ' ready' : ''}"></span>`;
  }
  elMslPips.innerHTML = html;
}
renderMissilePips();

const combat = createCombatSystem(scene, particles, audio, showToast);
combat.spawnWave(1);

// ---------- Input Handling ----------
const keys = {};
let mouseSteerX = 0;
let mouseSteerY = 0;
let mouseDown = false;

window.addEventListener('keydown', (e) => {
  const code = e.code;
  keys[code] = true;

  if (code === 'Tab') {
    e.preventDefault();
    toggleFxPanel();
  } else if (code === 'KeyC' && gameState !== 'title') {
    cycleCamera();
  } else if (code === 'KeyM') {
    audio.unlock();
    audio.setEnabled(!audio.enabled);
    document.getElementById('btn-audio').classList.toggle('active', !audio.enabled);
    showToast(audio.enabled ? 'AUDIO ON' : 'AUDIO MUTED');
  } else if (code === 'KeyF' && (gameState === 'play' || gameState === 'free')) {
    tryFireMissile();
  } else if (code === 'KeyX' && (gameState === 'play' || gameState === 'free')) {
    tryDeployFlares();
  } else if (code === 'KeyG' && gameState !== 'title') {
    const order = ['ultra', 'high', 'perf'];
    const next = order[(order.indexOf(currentQualityKey) + 1) % order.length];
    applyQuality(next);
    document.getElementById('fx-quality').value = next;
    showToast(`QUALITY: ${next.toUpperCase()}`);
  } else if (code === 'KeyR' && (gameState === 'play' || gameState === 'free')) {
    resetFlight();
  } else if (code === 'Space' && gameState !== 'title') {
    e.preventDefault();
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0 && (gameState === 'play' || gameState === 'free')) {
    audio.unlock();
    mouseDown = true;
  }
});

window.addEventListener('pointerup', () => {
  mouseDown = false;
});

window.addEventListener('pointermove', (e) => {
  if (mouseDown) {
    mouseSteerX = THREE.MathUtils.clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
    mouseSteerY = THREE.MathUtils.clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
  } else {
    mouseSteerX *= 0.6;
    mouseSteerY *= 0.6;
  }
});

// ---------- Presets & Camera Jumps ----------
function applyTimePreset(key) {
  currentTimeKey = key;
  currentPreset = TIME_PRESETS[key];
  fxSettings.presetTint = currentPreset.anamorphicTint;

  scene.environment = sky.buildEnvironment(currentPreset);
  sunLight.color.setRGB(...currentPreset.sunColor);
  sunLight.intensity = currentPreset.sunIntensity;
  sunLight.position.set(...currentPreset.sunDir).multiplyScalar(800);
  hemiLight.color.setRGB(...currentPreset.hemiSky);
  hemiLight.groundColor.setRGB(...currentPreset.hemiGround);
  hemiLight.intensity = currentPreset.hemiIntensity;

  terrain.applyPreset(currentPreset);
  forest.applyPreset(currentPreset);
  city.applyPreset(currentPreset);
  ocean.applyPreset(currentPreset);
  vapor.applyPreset(currentPreset);
  clouds.applyPreset(currentPreset);
  post.applyPreset(currentPreset);
}

function applyQuality(key) {
  currentQualityKey = key;
  currentQuality = QUALITY_PRESETS[key];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, currentQuality.pixelRatioCap));
  ocean.setQuality(currentQuality);
  vapor.setQuality(currentQuality);
  clouds.setQuality(currentQuality);
  post.setQuality(currentQuality);
}

function cycleCamera() {
  camModeIdx = (camModeIdx + 1) % CAM_MODES.length;
  elCamName.textContent = CAM_MODES[camModeIdx];
  showToast(`CAM: ${CAM_MODES[camModeIdx]}`);
}

function toggleFxPanel(force) {
  const show = force !== undefined ? force : elFxPanel.classList.contains('hidden');
  elFxPanel.classList.toggle('hidden', !show);
  document.getElementById('btn-fx').classList.toggle('active', show);
}

function jumpToShowcase(tag) {
  fxSettings.autopilot = true;
  document.getElementById('fx-autopilot').checked = true;
  if (tag === 'city') {
    jetPos.set(58, 66, 178);
    jetQuat.setFromEuler(new THREE.Euler(0.02, 0.96, 0.08, 'YXZ'));
    camModeIdx = 0;
    showToast('CITY INTERIOR MAPPING & SSR');
  } else if (tag === 'canyon') {
    jetPos.set(255, 132, -60);
    jetQuat.setFromEuler(new THREE.Euler(-0.02, -0.52, -0.08, 'YXZ'));
    camModeIdx = 0;
    showToast('RIDGED CANYON & FOREST');
  } else if (tag === 'clouds') {
    jetPos.set(130, 345, 220);
    jetQuat.setFromEuler(new THREE.Euler(0.02, 0.35, 0.08, 'YXZ'));
    camModeIdx = 0;
    showToast('VOLUMETRIC 3D STORM CLOUDS');
  } else if (tag === 'jet') {
    jetPos.set(26, 108, 195);
    jetQuat.setFromEuler(new THREE.Euler(0.02, 0.62, 0.16, 'YXZ'));
    camModeIdx = 1;
    throttle = 0.96;
    airspeed = 315;
    showToast('HERO PBR & MACH CONE');
  }
  elCamName.textContent = CAM_MODES[camModeIdx];
}

function resetFlight(fullRestart = false) {
  jetPos.set(48, 86, 265);
  jetQuat.setFromEuler(new THREE.Euler(0.03, 0.56, 0.04, 'YXZ'));
  throttle = 0.78;
  airspeed = 210;
  pitchRate = rollRate = yawRate = 0;
  hull = 100;
  ammo = 1200;
  missilesReady = missilesMax;
  flares = 16;
  crossedMach = false;
  renderMissilePips();

  if (fullRestart) {
    score = 0;
    kills = 0;
    wave = 1;
    combat.clearAll();
    combat.spawnWave(1);
  }
}

function startMode(mode) {
  audio.unlock();
  gameState = mode;
  elTitle.classList.add('hidden');
  elGameOver.classList.add('hidden');
  elHud.classList.remove('hidden');
  resetFlight(true);
  if (mode === 'free') {
    combat.clearAll();
    showToast('FREE FLIGHT ACTIVE');
  } else {
    showToast('SORTIE LAUNCHED — ENGAGE HOSTILES');
  }
}

function tryFireMissile() {
  if (missilesReady <= 0) {
    showToast('MISSILES RELOADING');
    return;
  }
  const target = combat.findBestLockTarget(jetPos, jetFwd);
  combat.fireMissile(jetPos, jetQuat, jetVel, target);
  missilesReady--;
  renderMissilePips();
}

function tryDeployFlares() {
  if (flares <= 0) return;
  flares--;
  flareTimer = 2.6;
  audio.playFlare();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(jetQuat);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const fVel = jetVel.clone()
      .multiplyScalar(0.35)
      .addScaledVector(right, side * (18 + Math.random() * 14));
    fVel.y -= 10 + Math.random() * 8;
    particles.spawnFlare(jetPos.x, jetPos.y - 1.2, jetPos.z, fVel.x, fVel.y, fVel.z);
  }
  showToast('FLARES DEPLOYED');
}

// ---------- Wire UI Events ----------
document.getElementById('btn-launch').addEventListener('click', () => startMode('play'));
document.getElementById('btn-showcase').addEventListener('click', () => startMode('free'));
document.getElementById('btn-retry').addEventListener('click', () => startMode('play'));
document.getElementById('btn-cam').addEventListener('click', cycleCamera);
document.getElementById('btn-fx').addEventListener('click', () => toggleFxPanel());
document.getElementById('btn-fx-close').addEventListener('click', () => toggleFxPanel(false));
document.getElementById('btn-audio').addEventListener('click', () => {
  audio.unlock();
  audio.setEnabled(!audio.enabled);
  document.getElementById('btn-audio').classList.toggle('active', !audio.enabled);
});

document.getElementById('fx-time').addEventListener('change', (e) => applyTimePreset(e.target.value));
document.getElementById('fx-quality').addEventListener('change', (e) => applyQuality(e.target.value));

const bindSlider = (id, valId, key, onChange) => {
  const inp = document.getElementById(id);
  const out = document.getElementById(valId);
  inp.addEventListener('input', () => {
    const v = parseFloat(inp.value);
    fxSettings[key] = v;
    out.textContent = v.toFixed(2).replace(/0$/, '');
    if (onChange) onChange(v);
  });
};

bindSlider('fx-waves', 'val-waves', 'waves', (v) => (ocean.uniforms.uWaveScale.value = v));
bindSlider('fx-ssr', 'val-ssr', 'ssr', (v) => (ocean.uniforms.uSSRStrength.value = v));
bindSlider('fx-clouds', 'val-clouds', 'clouds', (v) => (clouds.uniforms.uCloudDensity.value = v));
bindSlider('fx-vapor', 'val-vapor', 'vapor');
bindSlider('fx-godrays', 'val-godrays', 'godRays');
bindSlider('fx-anamorphic', 'val-anamorphic', 'anamorphic');

document.getElementById('fx-invert').addEventListener('change', (e) => (fxSettings.invertPitch = e.target.checked));
document.getElementById('fx-autopilot').addEventListener('change', (e) => (fxSettings.autopilot = e.target.checked));
document.getElementById('fx-force-vapor').addEventListener('change', (e) => (fxSettings.forceVapor = e.target.checked));

document.querySelectorAll('.fx-jump').forEach((btn) => {
  btn.addEventListener('click', () => jumpToShowcase(btn.dataset.jump));
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.resize(window.innerWidth, window.innerHeight);
});

// ---------- HUD Target Projection Pool ----------
const targetBoxEls = [];
const tmpProj = new THREE.Vector3();
function updateTargetMarkers(lockedTarget) {
  const list = gameState === 'play' ? combat.enemies : [];
  while (targetBoxEls.length < list.length) {
    const d = document.createElement('div');
    d.className = 'target-box';
    d.innerHTML = `<span class="t-tag"></span><span class="t-dist"></span><div class="t-hp"><i></i></div>`;
    elTargetsLayer.appendChild(d);
    targetBoxEls.push(d);
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  for (let i = 0; i < targetBoxEls.length; i++) {
    const el = targetBoxEls[i];
    if (i >= list.length) {
      el.style.display = 'none';
      continue;
    }
    const e = list[i];
    tmpProj.copy(e.pos).project(camera);
    if (tmpProj.z > 1.0 || tmpProj.z < -1.0) {
      el.style.display = 'none';
      continue;
    }
    const sx = (tmpProj.x * 0.5 + 0.5) * w;
    const sy = (-tmpProj.y * 0.5 + 0.5) * h;
    if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) {
      el.style.display = 'none';
      continue;
    }
    el.style.display = 'block';
    el.style.left = `${sx.toFixed(1)}px`;
    el.style.top = `${sy.toFixed(1)}px`;
    el.classList.toggle('locked', e === lockedTarget);
    el.querySelector('.t-tag').textContent = e.kind;
    el.querySelector('.t-dist').textContent = `${Math.round(e.pos.distanceTo(jetPos))}m`;
    el.querySelector('.t-hp > i').style.width = `${Math.max(0, (e.hp / e.maxHp) * 100)}%`;
  }
}

// ---------- Camera Rig ----------
const camPosSmooth = new THREE.Vector3(64, 96, 294);
const camLookSmooth = new THREE.Vector3(0, 72, 180);
const desiredCamPos = new THREE.Vector3();
const desiredLook = new THREE.Vector3();
const camUp = new THREE.Vector3(0, 1, 0);

function updateCamera(time, dt, mach, gLoad) {
  const mode = gameState === 'title' ? 'TITLE' : CAM_MODES[camModeIdx];
  const worldUp = new THREE.Vector3(0, 1, 0);
  const jetUp = new THREE.Vector3(0, 1, 0).applyQuaternion(jetQuat);
  const jetRight = new THREE.Vector3(1, 0, 0).applyQuaternion(jetQuat);

  if (mode === 'TITLE') {
    // Cinematic sweeping three-quarter hero angle showing jet PBR metal, city SSR, canyon, clouds & god rays
    const sweep = Math.sin(time * 0.22) * 0.34;
    desiredCamPos.copy(jetPos)
      .addScaledVector(jetFwd, -24.5)
      .addScaledVector(jetRight, 11.5 + sweep * 14.0)
      .addScaledVector(worldUp, 5.2 + Math.cos(time * 0.35) * 1.6);
    desiredLook.copy(jetPos).addScaledVector(jetFwd, 18.0).addScaledVector(jetRight, -3.5);
    camPosSmooth.lerp(desiredCamPos, Math.min(1, dt * 4.5));
    camLookSmooth.lerp(desiredLook, Math.min(1, dt * 5.5));
    camera.position.copy(camPosSmooth);
    camera.up.lerp(worldUp, Math.min(1, dt * 4));
    camera.lookAt(camLookSmooth);
    return;
  }

  if (mode === 'COCKPIT') {
    desiredCamPos.copy(jetPos).addScaledVector(jetFwd, 3.85).addScaledVector(jetUp, 1.38);
    desiredLook.copy(desiredCamPos).addScaledVector(jetFwd, 120);
    camera.position.copy(desiredCamPos);
    camera.up.copy(jetUp);
    camera.lookAt(desiredLook);
    jet.visual.visible = true;
    return;
  }

  if (mode === 'HERO') {
    const a = time * 0.42;
    desiredCamPos.copy(jetPos)
      .addScaledVector(jetFwd, Math.sin(a) * 16 - 10)
      .addScaledVector(jetRight, Math.cos(a) * 20)
      .addScaledVector(worldUp, 5.0 + Math.sin(a * 0.7) * 3.0);
    desiredLook.copy(jetPos);
    camPosSmooth.lerp(desiredCamPos, Math.min(1, dt * 6));
    camera.position.copy(camPosSmooth);
    camera.up.lerp(worldUp, Math.min(1, dt * 5));
    camera.lookAt(desiredLook);
    return;
  }

  if (mode === 'ORBIT') {
    const a = time * 0.25;
    desiredCamPos.copy(jetPos).add(new THREE.Vector3(Math.sin(a) * 34, 11, Math.cos(a) * 34));
    camPosSmooth.lerp(desiredCamPos, Math.min(1, dt * 6));
    camera.position.copy(camPosSmooth);
    camera.up.copy(worldUp);
    camera.lookAt(jetPos);
    return;
  }

  // Default CHASE camera: dynamic speed pullback + subtle high-G camera shake
  const dist = 23.5 + mach * 5.2;
  const shakeAmt = Math.max(0, (throttle - 0.85) * 0.45 + (gLoad - 2.5) * 0.08);
  desiredCamPos.copy(jetPos)
    .addScaledVector(jetFwd, -dist)
    .addScaledVector(worldUp, 6.2)
    .addScaledVector(jetUp, 1.4);

  if (shakeAmt > 0.01) {
    desiredCamPos.x += (Math.random() - 0.5) * shakeAmt;
    desiredCamPos.y += (Math.random() - 0.5) * shakeAmt;
  }

  desiredLook.copy(jetPos).addScaledVector(jetFwd, 42.0);
  camPosSmooth.lerp(desiredCamPos, Math.min(1, dt * 7.8));
  camLookSmooth.lerp(desiredLook, Math.min(1, dt * 10.0));
  camera.position.copy(camPosSmooth);
  camUp.lerp(jetUp.clone().lerp(worldUp, 0.72).normalize(), Math.min(1, dt * 5.0));
  camera.up.copy(camUp);
  camera.lookAt(camLookSmooth);

  // Dynamic FOV rush when kicking afterburner past Mach 1
  const targetFov = 58 + Math.max(0, (mach - 0.65) * 18);
  if (Math.abs(camera.fov - targetFov) > 0.1) {
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 4.0));
    camera.updateProjectionMatrix();
  }
}

// ---------- Main Loop ----------
const clock = new THREE.Clock();
let elapsed = 0;
let fpsAccum = 0;
let fpsFrames = 0;
let exhaustTimer = 0;
const tmpWorldA = new THREE.Vector3();
const tmpWorldB = new THREE.Vector3();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

const sunVec = new THREE.Vector3(...currentPreset.sunDir).normalize();

function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  elapsed += dt;

  // FPS counter
  fpsAccum += rawDt;
  fpsFrames++;
  if (fpsAccum >= 0.45) {
    elFps.textContent = `${Math.round(fpsFrames / fpsAccum)} FPS`;
    fpsAccum = 0;
    fpsFrames = 0;
  }

  // Control inputs
  let pitchInput = 0;
  let rollInput = 0;
  let yawInput = 0;

  if (gameState === 'title' || fxSettings.autopilot) {
    // Graceful scenic figure-8 / wide harbor banking orbit so SSR, city, canyon & clouds fill frame
    const bankWave = Math.sin(elapsed * 0.24);
    if (gameState === 'title') {
      jetPos.set(
        48 + Math.sin(elapsed * 0.16) * 42,
        88 + Math.sin(elapsed * 0.32) * 10,
        245 + Math.cos(elapsed * 0.14) * 35
      );
      jetQuat.setFromEuler(new THREE.Euler(0.03 + Math.sin(elapsed * 0.32) * 0.05, 0.54 + Math.sin(elapsed * 0.18) * 0.18, bankWave * 0.24, 'YXZ'));
      throttle = 0.88 + 0.12 * Math.sin(elapsed * 0.5);
      airspeed = 295 + Math.sin(elapsed * 0.4) * 45;
      rollInput = bankWave * 0.35;
      pitchInput = Math.cos(elapsed * 0.32) * 0.18;
    } else {
      // Active moving autopilot keeping gentle wings-level scenic bank (prevents accidental cloud whiteout / crashes)
      tmpEuler.setFromQuaternion(jetQuat, 'YXZ');
      rollInput = THREE.MathUtils.clamp((0.20 - tmpEuler.z) * 1.6, -0.45, 0.45);
      pitchInput = THREE.MathUtils.clamp((0.02 - tmpEuler.x) * 2.4, -0.5, 0.5);
      yawInput = 0.08;
      throttle = 0.88;
    }
  } else if (gameState === 'play' || gameState === 'free') {
    const inv = fxSettings.invertPitch ? -1 : 1;
    if (keys['KeyW'] || keys['ArrowUp']) pitchInput += 1 * inv;
    if (keys['KeyS'] || keys['ArrowDown']) pitchInput -= 1 * inv;
    if (keys['KeyA'] || keys['ArrowLeft']) rollInput += 1;
    if (keys['KeyD'] || keys['ArrowRight']) rollInput -= 1;
    if (keys['KeyQ']) yawInput += 1;
    if (keys['KeyE']) yawInput -= 1;

    if (mouseDown) {
      rollInput -= mouseSteerX * 0.95;
      pitchInput += mouseSteerY * 0.95 * inv;
    }

    if (keys['ShiftLeft'] || keys['ShiftRight']) throttle = Math.min(1.0, throttle + dt * 0.72);
    if (keys['ControlLeft'] || keys['ControlRight']) throttle = Math.max(0.22, throttle - dt * 0.72);
  }

  // Smooth rotational flight dynamics (arcade-realistic responsiveness)
  if (gameState !== 'title') {
    pitchRate = THREE.MathUtils.lerp(pitchRate, pitchInput * 1.45, Math.min(1, dt * 6.5));
    rollRate = THREE.MathUtils.lerp(rollRate, rollInput * 2.45, Math.min(1, dt * 8.0));
    yawRate = THREE.MathUtils.lerp(yawRate, yawInput * 0.85, Math.min(1, dt * 6.0));

    const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchRate * dt);
    const qRoll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rollRate * dt);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRate * dt);
    jetQuat.multiply(qYaw).multiply(qPitch).multiply(qRoll).normalize();

    // Subtle natural banking turn coordination
    tmpEuler.setFromQuaternion(jetQuat, 'YXZ');
    const bankYaw = Math.sin(tmpEuler.z) * 0.58;
    if (Math.abs(bankYaw) > 0.01) {
      jetQuat.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bankYaw * dt));
    }

    // Airspeed model driven by throttle + gravity pitch energy
    jetFwd.set(0, 0, -1).applyQuaternion(jetQuat);
    const targetSpeed = 110 + throttle * 305 - jetFwd.y * 55;
    airspeed = THREE.MathUtils.lerp(airspeed, THREE.MathUtils.clamp(targetSpeed, 95, 445), Math.min(1, dt * 1.45));
    jetVel.copy(jetFwd).multiplyScalar(airspeed);
    jetPos.addScaledVector(jetVel, dt);

    // Gentle world boundary turnaround so player stays in the scenic bay/canyon arena
    const horizDist = Math.hypot(jetPos.x, jetPos.z);
    if (horizDist > WORLD.maxRadius) {
      const toCenter = new THREE.Vector3(-jetPos.x, 0, -jetPos.z).normalize();
      const targetQ = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().lookAt(jetPos, new THREE.Vector3(0, jetPos.y, 0), new THREE.Vector3(0, 1, 0))
      );
      jetQuat.slerp(targetQ, dt * 1.5);
    }

    // Soft ceiling cap above storm clouds
    if (jetPos.y > 760) {
      jetPos.y = 760;
      jetQuat.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, tmpEuler.y, tmpEuler.z, 'YXZ')), dt * 2);
    }

    // Ground / ocean clearance safety (soft warning + bounce in free flight, real damage in combat)
    const groundY = Math.max(WORLD.seaLevel + 4.5, getTerrainHeight(jetPos.x, jetPos.z) + 8.5);
    const lowWarn = jetPos.y < groundY + 32;
    elWarnBanner.classList.toggle('show', lowWarn);
    if (jetPos.y < groundY) {
      jetPos.y = groundY + 3;
      const pullQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.28, tmpEuler.y, tmpEuler.z * 0.5, 'YXZ'));
      jetQuat.slerp(pullQ, 0.35);
      if (gameState === 'play') {
        hull = Math.max(0, hull - 18);
        particles.spawnImpactSparks(jetPos.x, jetPos.y - 2, jetPos.z, 14);
        showToast('TERRAIN GLANCING HIT');
      }
    }
  } else {
    jetFwd.set(0, 0, -1).applyQuaternion(jetQuat);
    jetVel.copy(jetFwd).multiplyScalar(airspeed);
  }

  // Mach number & G-load calculation
  const mach = airspeed / 318.0; // tuned so full AB pushes smoothly past Mach 1.25!
  const instantG = 1.0 + Math.abs(pitchRate) * (airspeed / 65) + Math.abs(rollRate) * 0.35;
  smoothedG = THREE.MathUtils.lerp(smoothedG, Math.min(9.5, instantG), Math.min(1, dt * 6));

  // Transonic Sonic Boom trigger!
  if (gameState === 'play' || gameState === 'free') {
    if (mach >= 1.0 && !crossedMach) {
      crossedMach = true;
      audio.playSonicBoom();
      showToast('MACH 1.0 // SONIC BOOM');
    } else if (mach < 0.94) {
      crossedMach = false;
    }
  }

  // Sync Jet transform & animated surfaces
  jet.root.position.copy(jetPos);
  jet.root.quaternion.copy(jetQuat);
  jet.updateVisuals(elapsed, throttle, pitchInput, rollInput, yawInput);

  // Ray-Marched Prandtl-Glauert Vapor Cone intensity (peaks transonically + high-G turns + FX override!)
  const transonicBell = Math.exp(-Math.pow((mach - 1.01) / 0.24, 2.0));
  const gVapor = THREE.MathUtils.clamp((smoothedG - 2.8) * 0.22, 0, 0.55);
  const titleHint = gameState === 'title' ? 0.52 : 0.0;
  const vaporBase = fxSettings.forceVapor ? 1.15 : Math.max(transonicBell, gVapor, titleHint);
  vapor.update(elapsed, camera, vaporBase * fxSettings.vapor);

  // Exhaust flame, smoke & wingtip vortex contrail particles
  exhaustTimer += dt;
  if (exhaustTimer >= 0.025) {
    exhaustTimer = 0;
    jet.leftExhaust.getWorldPosition(tmpWorldA);
    jet.rightExhaust.getWorldPosition(tmpWorldB);
    const exVel = jetVel.clone().multiplyScalar(0.18);
    particles.spawnExhaust(tmpWorldA.x, tmpWorldA.y, tmpWorldA.z, exVel.x, exVel.y, exVel.z, throttle);
    particles.spawnExhaust(tmpWorldB.x, tmpWorldB.y, tmpWorldB.z, exVel.x, exVel.y, exVel.z, throttle);

    if (smoothedG > 2.1 || jetPos.y > 230 || gameState === 'title') {
      const cStr = Math.min(1.0, (smoothedG - 1.5) * 0.35 + (gameState === 'title' ? 0.45 : 0.25));
      jet.leftTip.getWorldPosition(tmpWorldA);
      jet.rightTip.getWorldPosition(tmpWorldB);
      particles.spawnContrail(tmpWorldA.x, tmpWorldA.y, tmpWorldA.z, cStr);
      particles.spawnContrail(tmpWorldB.x, tmpWorldB.y, tmpWorldB.z, cStr);
    }
  }

  // Weapons & reloads
  if (missileReloadTimer > 0) {
    missileReloadTimer -= dt;
  } else if (missilesReady < missilesMax) {
    missilesReloadTick();
  }
  function missilesReloadTick() {
    missilesReady++;
    missileReloadTimer = 4.2;
    renderMissilePips();
  }

  if (flareTimer > 0) flareTimer -= dt;
  if (cannonTimer > 0) cannonTimer -= dt;

  if ((gameState === 'play' || gameState === 'free') && keys['Space'] && cannonTimer <= 0 && ammo > 0) {
    cannonTimer = 0.065;
    ammo--;
    combat.fireCannon(jetPos, jetQuat, jetVel);
  }

  // Update subsystems
  sky.uniforms.uTime.value = elapsed;
  sky.mesh.position.copy(camera.position); // sky dome stays centered on camera
  forest.update(elapsed);
  city.update(elapsed, dt);

  let lockedTarget = null;
  if (gameState === 'play') {
    lockedTarget = combat.findBestLockTarget(jetPos, jetFwd);
    if (lockedTarget) audio.playLockBeep(true);
    combat.update(
      dt,
      elapsed,
      jetPos,
      jetQuat,
      flareTimer > 0,
      (pts, kind) => {
        score += pts;
        kills++;
        showToast(`${kind} DESTROYED +${pts}`);
      },
      (dmg) => {
        hull = Math.max(0, hull - dmg);
        showToast('MISSILE IMPACT');
      }
    );

    if (combat.enemies.length === 0) {
      waveClearTimer += dt;
      if (waveClearTimer > 2.2) {
        waveClearTimer = 0;
        wave++;
        hull = Math.min(100, hull + 25);
        missilesReady = missilesMax;
        renderMissilePips();
        combat.spawnWave(wave);
      }
    }

    if (hull <= 0) {
      gameState = 'gameover';
      particles.spawnExplosion(jetPos.x, jetPos.y, jetPos.z, 1.8);
      audio.playExplosion(20);
      elHud.classList.add('hidden');
      elGameOver.classList.remove('hidden');
      document.getElementById('go-score').textContent = score;
      document.getElementById('go-wave').textContent = wave;
      document.getElementById('go-kills').textContent = kills;
    }
  }

  particles.update(dt, window.innerHeight);
  audio.updateEngine(throttle, mach, gameState === 'play' || gameState === 'free');
  updateCamera(elapsed, dt, mach, smoothedG);

  // Subtle mist wrap when flying straight through volumetric storm clouds
  const inCloudMist =
    jetPos.y > WORLD.cloudBase + 25 && jetPos.y < WORLD.cloudTop - 25
      ? Math.min(1, ((Math.sin(jetPos.x * 0.005) * Math.cos(jetPos.z * 0.005)) * 0.5 + 0.5) * fxSettings.clouds * 0.85)
      : 0;

  // Render full multi-pass HDR frame (SSR -> Ocean -> Vapor -> Volumetric Clouds -> God Rays -> Anamorphic -> ACES)
  sunVec.set(...currentPreset.sunDir).normalize();
  post.renderFrame({
    scene,
    camera,
    ocean,
    vapor,
    clouds,
    sunDir: sunVec,
    time: elapsed,
    dt,
    fxSettings,
    speedFactor: THREE.MathUtils.clamp((mach - 0.82) / 0.55, 0, 1),
    gBlackout: THREE.MathUtils.clamp((smoothedG - 5.2) / 4.0, 0, 0.75),
    inCloudMist
  });

  // Update holographic HUD
  if (gameState === 'play' || gameState === 'free') {
    tmpEuler.setFromQuaternion(jetQuat, 'YXZ');
    const headingDeg = ((THREE.MathUtils.radToDeg(-tmpEuler.y) % 360) + 360) % 360;
    const pitchDeg = THREE.MathUtils.radToDeg(tmpEuler.x);
    const rollDeg = THREE.MathUtils.radToDeg(tmpEuler.z);

    // Scroll compass tape seamlessly
    const pxPerDeg = 30 / 15; // 2px per degree
    const stripCenterOffset = (360 + headingDeg) * pxPerDeg;
    const wrapW = elCompass.parentElement.clientWidth || 320;
    elCompass.style.transform = `translate3d(${(wrapW * 0.5 - stripCenterOffset).toFixed(1)}px, 0, 0)`;
    elHeading.textContent = String(Math.round(headingDeg)).padStart(3, '0');

    // Artificial horizon & pitch ladder
    elHorizon.style.transform = `rotate(${(-rollDeg).toFixed(1)}deg) translateY(${(pitchDeg * 3.2).toFixed(1)}px)`;

    const vsi = (jetPos.y - prevY) / Math.max(0.001, dt);
    prevY = jetPos.y;

    elSpeed.textContent = String(Math.round(airspeed * 1.94384));
    elMach.textContent = mach.toFixed(2);
    elThrPct.textContent = `${Math.round(throttle * 100)}%`;
    elThrFill.style.width = `${Math.round(throttle * 100)}%`;
    elAbTag.classList.toggle('on', throttle > 0.56);
    elG.textContent = smoothedG.toFixed(1);
    elAoa.textContent = `${(Math.abs(pitchRate) * 4.2 + 1.4).toFixed(1)}°`;
    elAlt.textContent = String(Math.max(0, Math.round(jetPos.y * 3.28084))).padStart(4, '0');
    elVsi.textContent = `${vsi >= 0 ? '+' : ''}${Math.round(vsi * 19.68)}`;
    elHullPct.textContent = `${Math.round(hull)}%`;
    elHullFill.style.width = `${Math.round(hull)}%`;
    elAmmo.textContent = String(ammo);
    elFlares.textContent = String(flares);
    elWave.textContent = String(wave).padStart(2, '0');
    elTargets.textContent = String(combat.enemies.length).padStart(2, '0');
    elScore.textContent = String(score).padStart(4, '0');

    elMachBanner.classList.toggle('show', vaporBase > 0.42);
    elLockBanner.classList.toggle('show', Boolean(lockedTarget));
    elVignette.style.opacity = String(0.65 + THREE.MathUtils.clamp((smoothedG - 3.5) / 5.0, 0, 0.35));

    updateTargetMarkers(lockedTarget);
  }
}

animate();
