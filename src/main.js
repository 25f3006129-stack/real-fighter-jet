import * as THREE from 'three';
import { loadSettings, saveSettings } from './core/storage.js';
import {
  BIOMES,
  WEATHER_PRESETS,
  GRAPHICS_PRESETS,
  setActiveBiome,
  getActiveBiome,
  getTerrainHeight,
  WORLD_CONFIG
} from './world/biomes.js';
import { createBiomeTerrain } from './world/terrainMesh.js';
import { createVegetationSystem } from './world/vegetation.js';
import { createAirbase } from './world/airbase.js';
import { createWeatherFX } from './world/weather.js';
import { createSkySystem } from './sky.js';
import { createProceduralCity } from './city.js';
import { createOceanSystem } from './ocean.js';
import { createFighterJet } from './jet.js';
import { AIRCRAFT_CATALOG } from './aircraft/AircraftCatalog.js';
import { createFlightPhysics } from './aircraft/FlightPhysics.js';
import { createCameraManager } from './camera/CameraManager.js';
import { createVaporCone } from './vapor.js';
import { createVolumetricClouds } from './clouds.js';
import { createParticleSystem } from './particles.js';
import { createPostPipeline } from './postprocess.js';
import { createCombatSystem } from './gameplay.js';
import { AudioManager } from './audio/AudioManager.js';
import { createInputManager } from './ui/controls.js';
import {
  TRAINING_MISSIONS,
  CAMPAIGN_MISSIONS,
  findMission,
  createQuickMission,
  createFreeFlightMission
} from './missions/MissionManager.js';

// ---------- Persistent Settings & Initial State ----------
const settings = loadSettings();
let selectedAircraftId = 'valkyrie';
let selectedBiomeId = 'coastal';
let selectedWeatherId = 'sunny_afternoon';
let currentMission = null;
let appState = 'loading'; // 'loading' | 'menu' | 'play' | 'paused' | 'result'
let missionTime = 0;
let missionScore = 0;
let missionKills = 0;
let hull = 100;
let ammo = 1200;
let missilesMax = 6;
let missilesReady = 6;
let missileReload = 0;
let cannonCooldown = 0;
let selectedTargetIdx = 0;
let crossedMach = false;
let hitMarkerTimer = 0;
let prevWarning = '';
let activeCheckpoints = [];
let checkpointMeshes = [];

// ---------- Loading UI Helper ----------
const elLoading = document.getElementById('loading-screen');
const elLoadFill = document.getElementById('loading-fill');
const elLoadText = document.getElementById('loading-text');
const setLoad = (pct, msg) => {
  elLoadFill.style.width = `${pct}%`;
  elLoadText.textContent = msg;
};

// ---------- Renderer & Scene ----------
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.shadowMap.enabled = settings.effects.shadows && GRAPHICS_PRESETS[settings.quality].shadowMapSize > 0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const camera = new THREE.PerspectiveCamera(settings.fov, window.innerWidth / window.innerHeight, 0.8, 7200);
const scene = new THREE.Scene();

function updateRendererSize() {
  const q = GRAPHICS_PRESETS[settings.quality] || GRAPHICS_PRESETS.medium;
  const scale = Math.max(0.5, Math.min(1.0, settings.resolutionScale || 1.0));
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatioCap) * scale);
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
updateRendererSize();

// ---------- Build Core Systems ----------
setLoad(25, 'Synthesizing sky atmosphere & solar lighting...');
let currentWeather = WEATHER_PRESETS[selectedWeatherId];
let currentBiome = setActiveBiome(selectedBiomeId);
let currentGraphics = GRAPHICS_PRESETS[settings.quality];

const sky = createSkySystem(renderer, currentWeather);
scene.add(sky.mesh);
scene.environment = sky.buildEnvironment(currentWeather);

const sunLight = new THREE.DirectionalLight(new THREE.Color(...currentWeather.sunColor), currentWeather.sunIntensity);
sunLight.position.set(...currentWeather.sunDir).multiplyScalar(900);
sunLight.castShadow = renderer.shadowMap.enabled;
sunLight.shadow.mapSize.setScalar(Math.max(512, currentGraphics.shadowMapSize || 1024));
scene.add(sunLight);

const hemiLight = new THREE.HemisphereLight(
  new THREE.Color(...currentWeather.hemiSky),
  new THREE.Color(...currentWeather.hemiGround),
  currentWeather.hemiIntensity
);
scene.add(hemiLight);

setLoad(45, 'Sculpting terrain, airbases & coastal metropolis...');
const terrain = createBiomeTerrain(currentWeather, currentBiome);
scene.add(terrain.group);

const airbase = createAirbase(currentBiome);
scene.add(airbase.group);

const city = createProceduralCity(currentWeather);
city.group.visible = currentBiome.hasCity;
scene.add(city.group);

setLoad(68, 'Generating botanical bark & foliage atlases...');
const vegetation = createVegetationSystem(currentBiome, currentGraphics);
scene.add(vegetation.group);

const ocean = createOceanSystem(currentWeather, currentGraphics);
ocean.mesh.visible = currentBiome.hasOcean;
scene.add(ocean.mesh);

setLoad(86, 'Assembling aircraft, flight physics & HDR pipeline...');
const jet = createFighterJet();
jet.applyLivery(AIRCRAFT_CATALOG[selectedAircraftId]);
scene.add(jet.root);

const physics = createFlightPhysics(AIRCRAFT_CATALOG[selectedAircraftId]);
physics.setMode(settings.flightMode);

const camMgr = createCameraManager(camera);
camMgr.setBaseFov(settings.fov);

const vapor = createVaporCone(jet.root, currentWeather, currentGraphics);
const clouds = createVolumetricClouds(currentWeather, currentGraphics);
const weatherFX = createWeatherFX(scene);
weatherFX.setMode(currentWeather.precipitation);
weatherFX.setEnabled(settings.effects.precipitation);

const particles = createParticleSystem(scene);
const post = createPostPipeline(renderer, currentWeather, currentGraphics);
const audio = new AudioManager(settings.volumes);

// ---------- Toast Feed ----------
const elToast = document.getElementById('toast-feed');
function showToast(msg) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  elToast.appendChild(d);
  setTimeout(() => d.remove(), 2250);
}

const combat = createCombatSystem(scene, particles, audio, showToast);

// ---------- Build Static HUD Elements ----------
const elMenu = document.getElementById('main-menu');
const elDrawer = document.getElementById('menu-drawer');
const elHud = document.getElementById('hud');
const elPause = document.getElementById('pause-screen');
const elResult = document.getElementById('result-screen');
const elTargetsLayer = document.getElementById('hud-targets-layer');
const elCompass = document.getElementById('hud-compass-strip');
const elPitchLadder = document.getElementById('hud-pitch-ladder');
const elRadar = document.getElementById('hud-radar');
const radarCtx = elRadar.getContext('2d');

(function buildCompass() {
  const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  let html = '';
  for (let r = 0; r < 3; r++) {
    for (let deg = 0; deg < 360; deg += 15) {
      html += `<span class="compass-tick${labels[deg] ? ' cardinal' : ''}">${labels[deg] || String(deg).padStart(3, '0')}</span>`;
    }
  }
  elCompass.innerHTML = html;
})();

(function buildPitchLadder() {
  let html = '';
  for (let p = -30; p <= 30; p += 10) {
    if (p === 0) continue;
    html += `<div class="pitch-rung" style="top:${105 - p * 3.0}px"><span>${p}</span><span>${p}</span></div>`;
  }
  elPitchLadder.innerHTML = html;
})();

function renderMissilePips() {
  const wrap = document.getElementById('hud-msl-pips');
  wrap.innerHTML = Array.from({ length: missilesMax }, (_, i) => `<span class="pip${i < missilesReady ? ' ready' : ''}"></span>`).join('');
}

// ---------- Biome / Weather / Graphics Switchers ----------
function applyWeather(weatherId) {
  selectedWeatherId = weatherId;
  currentWeather = WEATHER_PRESETS[weatherId] || WEATHER_PRESETS.sunny_afternoon;
  scene.environment = sky.buildEnvironment(currentWeather);
  sunLight.color.setRGB(...currentWeather.sunColor);
  sunLight.intensity = currentWeather.sunIntensity;
  sunLight.position.set(...currentWeather.sunDir).multiplyScalar(900);
  hemiLight.color.setRGB(...currentWeather.hemiSky);
  hemiLight.groundColor.setRGB(...currentWeather.hemiGround);
  hemiLight.intensity = currentWeather.hemiIntensity;

  terrain.applyWeather(currentWeather);
  city.applyPreset(currentWeather);
  ocean.applyPreset(currentWeather);
  ocean.uniforms.uWaveScale.value = currentWeather.waveScale;
  vapor.applyPreset(currentWeather);
  clouds.applyPreset(currentWeather);
  clouds.uniforms.uCloudDensity.value = currentWeather.cloudDensity;
  post.applyPreset(currentWeather);
  weatherFX.setMode(currentWeather.precipitation);
  document.getElementById('hud-biome-weather').textContent = `${currentBiome.name.toUpperCase()} · ${currentWeather.name.toUpperCase()}`;
}

function applyBiome(biomeId) {
  selectedBiomeId = biomeId;
  currentBiome = setActiveBiome(biomeId);
  terrain.rebuildBiome(currentBiome);
  airbase.setBiome(currentBiome);
  city.group.visible = currentBiome.hasCity;
  ocean.mesh.visible = currentBiome.hasOcean;
  vegetation.rebuild(currentBiome, currentGraphics.treeRatio);
  document.getElementById('hud-biome-weather').textContent = `${currentBiome.name.toUpperCase()} · ${currentWeather.name.toUpperCase()}`;
}

function applyGraphics() {
  currentGraphics = GRAPHICS_PRESETS[settings.quality] || GRAPHICS_PRESETS.medium;
  updateRendererSize();
  renderer.shadowMap.enabled = settings.effects.shadows && currentGraphics.shadowMapSize > 0;
  sunLight.castShadow = renderer.shadowMap.enabled;
  ocean.setQuality(currentGraphics);
  vapor.setQuality(currentGraphics);
  clouds.setQuality(currentGraphics);
  post.setQuality(currentGraphics);
  vegetation.rebuild(currentBiome, currentGraphics.treeRatio);
  weatherFX.setEnabled(settings.effects.precipitation);
  saveSettings(settings);
}

// ---------- Checkpoints (3D glowing rings for Navigation / Landing) ----------
const ringGeo = new THREE.TorusGeometry(42, 1.8, 10, 32);
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc048, transparent: true, opacity: 0.85 });

function clearCheckpoints() {
  checkpointMeshes.forEach((m) => scene.remove(m));
  checkpointMeshes = [];
  activeCheckpoints = [];
}

function spawnCheckpoints(list) {
  clearCheckpoints();
  activeCheckpoints = (list || []).map((c) => ({ ...c, done: false }));
  activeCheckpoints.forEach((c) => {
    const m = new THREE.Mesh(ringGeo, ringMat.clone());
    m.scale.setScalar((c.r || 42) / 42);
    m.position.set(c.x, c.y, c.z);
    scene.add(m);
    checkpointMeshes.push(m);
  });
}

// ---------- Mission Launch / Pause / Result ----------
function launchMission(mission) {
  audio.unlock();
  currentMission = mission;
  appState = 'play';
  missionTime = 0;
  missionScore = 0;
  missionKills = 0;
  crossedMach = false;
  prevWarning = '';
  selectedTargetIdx = 0;

  const spec = AIRCRAFT_CATALOG[selectedAircraftId];
  jet.applyLivery(spec);
  physics.setAircraft(spec);
  physics.setMode(settings.flightMode);

  hull = 100;
  ammo = spec.stats.ammo;
  missilesMax = spec.stats.missiles;
  missilesReady = missilesMax;
  renderMissilePips();

  applyBiome(mission.biome || selectedBiomeId);
  applyWeather(mission.weather || selectedWeatherId);

  const rw = airbase.getRunwayInfo();
  if (mission.startMode === 'runway') {
    physics.placeOnRunway(rw);
    audio.playStartup();
  } else {
    const sp = mission.spawn || { x: 0, y: 155, z: 360, heading: 0, speed: 155 };
    physics.placeAirborne(sp.x, sp.y, sp.z, sp.heading, sp.speed);
  }
  camMgr.resetSnap(physics.pos, physics.fwd);

  spawnCheckpoints(mission.checkpoints);
  combat.spawnMissionTargets({
    fighterCount: mission.targetEnemies || 0,
    radarCount: mission.targetRadars || 0,
    difficulty: settings.difficulty
  });

  elMenu.classList.add('hidden');
  elPause.classList.add('hidden');
  elResult.classList.add('hidden');
  elHud.classList.remove('hidden');

  document.getElementById('hud-mission-title').textContent = mission.title.toUpperCase();
  document.getElementById('hud-objective').textContent = mission.objective;
  document.getElementById('hud-mode').textContent = settings.flightMode.toUpperCase();

  const tut = document.getElementById('hud-tutorial-card');
  if (mission.hints && mission.hints.length) {
    tut.textContent = mission.hints[0];
    tut.classList.remove('hidden');
  } else {
    tut.classList.add('hidden');
  }

  audio.setPaused(false);
  input.clearKeys();
  showToast(mission.title.toUpperCase());

  if (!settings.tutorialSeen) {
    openGuide();
  }
}

function endMission(success, subtitle) {
  appState = 'result';
  input.clearKeys();
  audio.setPaused(true);
  if (success) audio.playVictory();

  if (missionScore > settings.bestScore) {
    settings.bestScore = missionScore;
    saveSettings(settings);
  }

  elHud.classList.add('hidden');
  elResult.classList.remove('hidden');
  document.getElementById('result-kicker').textContent = success ? 'MISSION ACCOMPLISHED' : 'AIRFRAME LOST';
  document.getElementById('result-title').textContent = success ? 'MISSION COMPLETE' : 'MISSION FAILED';
  document.getElementById('result-subtitle').textContent = subtitle;
  document.getElementById('res-score').textContent = String(missionScore);
  const mins = String(Math.floor(missionTime / 60)).padStart(2, '0');
  const secs = String(Math.floor(missionTime % 60)).padStart(2, '0');
  document.getElementById('res-time').textContent = `${mins}:${secs}`;
  document.getElementById('res-kills').textContent = String(missionKills);
  document.getElementById('res-best').textContent = String(settings.bestScore);

  const nextBtn = document.getElementById('btn-next-mission');
  const nextM = success && currentMission?.nextId ? findMission(currentMission.nextId) : null;
  nextBtn.classList.toggle('hidden', !nextM);
  nextBtn.onclick = () => nextM && launchMission(nextM);
}

function togglePause(force) {
  if (appState !== 'play' && appState !== 'paused') return;
  const pause = force !== undefined ? force : appState === 'play';
  appState = pause ? 'paused' : 'play';
  audio.setPaused(pause);
  elPause.classList.toggle('hidden', !pause);
  if (pause) input.clearKeys();
}

function returnToMenu() {
  appState = 'menu';
  audio.setPaused(false);
  elHud.classList.add('hidden');
  elPause.classList.add('hidden');
  elResult.classList.add('hidden');
  elMenu.classList.remove('hidden');
  elDrawer.classList.add('hidden');
  combat.clearAll();
  clearCheckpoints();
  // Showcase scenic jet position over harbor/biome
  physics.placeAirborne(32, 92, 235, 0.56, 175);
}

// ---------- Input Wiring ----------
const input = createInputManager(settings, canvas, {
  onPause: () => togglePause(),
  onCamera: () => {
    if (appState !== 'play') return;
    const name = camMgr.cycle();
    document.getElementById('hud-cam-name').textContent = name;
    showToast(`CAM: ${name}`);
  },
  onSwitchTarget: () => {
    if (appState !== 'play' || combat.enemies.length === 0) return;
    selectedTargetIdx = (selectedTargetIdx + 1) % combat.enemies.length;
    showToast(`TARGET: ${combat.enemies[selectedTargetIdx].id}`);
  },
  onFireMissile: () => {
    if (appState !== 'play') return;
    if (missilesReady <= 0) {
      showToast('NO MISSILES READY');
      return;
    }
    const tgt = combat.enemies[selectedTargetIdx] || combat.enemies[0] || null;
    combat.fireMissile(physics.pos, physics.quat, physics.vel, tgt);
    missilesReady--;
    renderMissilePips();
  },
  onGear: () => {
    if (appState !== 'play') return;
    const down = physics.toggleGear();
    audio.playGearToggle();
    showToast(down ? 'LANDING GEAR DOWN' : 'LANDING GEAR RETRACTED');
  },
  onAirbrake: () => {
    if (appState !== 'play') return;
    const brk = physics.toggleAirbrake();
    showToast(brk ? 'AIRBRAKE DEPLOYED' : 'AIRBRAKE STOWED');
  },
  onAfterburner: () => {
    if (appState !== 'play') return;
    const st = physics.getState();
    physics.setAfterburner(!st.afterburner);
    showToast(!st.afterburner && st.throttle > 0.68 ? 'AFTERBURNER ENGAGED' : 'AFTERBURNER OFF');
  },
  onMuteToggle: () => {
    audio.setMuted(!audio.muted);
    showToast(audio.muted ? 'AUDIO MUTED' : 'AUDIO ON');
  },
  onMouseLook: (dx, dy) => {
    if (appState === 'play') camMgr.addFreeLook(dx, dy);
  },
  onGamepadChange: (name) => showToast(`GAMEPAD CONNECTED: ${name.slice(0, 22)}`)
});

// ---------- Main Menu Panels ----------
function openDrawer(panel) {
  elDrawer.classList.remove('hidden');
  document.querySelectorAll('.menu-nav .nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.panel === panel));

  if (panel === 'campaign') {
    elDrawer.innerHTML = `<h3>Campaign Missions</h3><div class="drawer-grid">${CAMPAIGN_MISSIONS.map(
      (m) => `<div class="card-item" data-launch="${m.id}"><strong>${m.title}</strong><p>${m.objective}</p><span class="card-meta">${BIOMES[m.biome].name} · ${WEATHER_PRESETS[m.weather].name}</span></div>`
    ).join('')}</div>`;
    elDrawer.querySelectorAll('[data-launch]').forEach((el) => {
      el.onclick = () => launchMission(findMission(el.dataset.launch));
    });
  } else if (panel === 'training') {
    elDrawer.innerHTML = `<h3>Guided Training (5 Missions)</h3><div class="drawer-grid">${TRAINING_MISSIONS.map(
      (m) => `<div class="card-item" data-launch="${m.id}"><strong>${m.title}</strong><p>${m.objective}</p><span class="card-meta">${BIOMES[m.biome].name}</span></div>`
    ).join('')}</div>`;
    elDrawer.querySelectorAll('[data-launch]').forEach((el) => {
      el.onclick = () => launchMission(findMission(el.dataset.launch));
    });
  } else if (panel === 'quick' || panel === 'free') {
    const isQuick = panel === 'quick';
    elDrawer.innerHTML = `
      <h3>${isQuick ? 'Quick Combat Mission' : 'Free Flight Setup'}</h3>
      <div class="form-row"><label>Location</label><select id="sel-biome">${Object.values(BIOMES).map((b) => `<option value="${b.id}"${b.id === selectedBiomeId ? ' selected' : ''}>${b.name}</option>`).join('')}</select></div>
      <div class="form-row"><label>Weather</label><select id="sel-weather">${Object.entries(WEATHER_PRESETS).map(([k, v]) => `<option value="${k}"${k === selectedWeatherId ? ' selected' : ''}>${v.name}</option>`).join('')}</select></div>
      <div class="form-row"><label>Flight Mode</label><select id="sel-fmode"><option value="arcade"${settings.flightMode === 'arcade' ? ' selected' : ''}>Arcade (Assisted)</option><option value="sim"${settings.flightMode === 'sim' ? ' selected' : ''}>Simulation (Realistic)</option></select></div>
      ${isQuick ? `<div class="form-row"><label>AI Difficulty</label><select id="sel-diff"><option value="easy"${settings.difficulty === 'easy' ? ' selected' : ''}>Easy</option><option value="normal"${settings.difficulty === 'normal' ? ' selected' : ''}>Normal</option><option value="hard"${settings.difficulty === 'hard' ? ' selected' : ''}>Hard</option></select></div>` : ''}
      <button id="btn-start-custom" type="button" class="nav-btn primary">${isQuick ? 'LAUNCH INTERCEPT' : 'START ON RUNWAY'}</button>
    `;
    elDrawer.querySelector('#sel-biome').onchange = (e) => applyBiome(e.target.value);
    elDrawer.querySelector('#sel-weather').onchange = (e) => applyWeather(e.target.value);
    elDrawer.querySelector('#sel-fmode').onchange = (e) => { settings.flightMode = e.target.value; saveSettings(settings); };
    if (isQuick) elDrawer.querySelector('#sel-diff').onchange = (e) => { settings.difficulty = e.target.value; saveSettings(settings); };
    elDrawer.querySelector('#btn-start-custom').onclick = () => {
      launchMission(isQuick ? createQuickMission(selectedBiomeId, selectedWeatherId, settings.difficulty) : createFreeFlightMission(selectedBiomeId, selectedWeatherId));
    };
  } else if (panel === 'aircraft') {
    elDrawer.innerHTML = `<h3>Aircraft Selection</h3><div class="drawer-grid">${Object.values(AIRCRAFT_CATALOG).map(
      (a) => `<div class="card-item${a.id === selectedAircraftId ? ' selected' : ''}" data-jet="${a.id}"><strong>${a.name}</strong><span class="card-meta">${a.role}</span><p>${a.description}</p><span class="card-meta">SPD ${a.stats.speed} · AGI ${a.stats.agility} · ARM ${a.stats.armor} · MSL ${a.stats.missiles}</span></div>`
    ).join('')}</div>`;
    elDrawer.querySelectorAll('[data-jet]').forEach((el) => {
      el.onclick = () => {
        selectedAircraftId = el.dataset.jet;
        jet.applyLivery(AIRCRAFT_CATALOG[selectedAircraftId]);
        openDrawer('aircraft');
      };
    });
  } else if (panel === 'settings') {
    elDrawer.innerHTML = `
      <h3>Graphics, Audio &amp; Gameplay Settings</h3>
      <div class="form-row"><label>Graphics Preset</label><select id="set-qual"><option value="low"${settings.quality === 'low' ? ' selected' : ''}>LOW (Fast Laptops)</option><option value="medium"${settings.quality === 'medium' ? ' selected' : ''}>MEDIUM (Balanced)</option><option value="ultra"${settings.quality === 'ultra' ? ' selected' : ''}>ULTRA (High-End GPU)</option></select></div>
      <div class="form-row"><label>Resolution Scale <span id="lbl-res">${Math.round(settings.resolutionScale * 100)}%</span></label><input id="set-res" type="range" min="0.5" max="1.0" step="0.05" value="${settings.resolutionScale}" /></div>
      <div class="form-row"><label>Field of View <span id="lbl-fov">${settings.fov}°</span></label><input id="set-fov" type="range" min="50" max="85" step="1" value="${settings.fov}" /></div>
      <div class="chk-grid">
        <label><input id="ef-clouds" type="checkbox"${settings.effects.clouds ? ' checked' : ''} /> Volumetric Clouds</label>
        <label><input id="ef-ssr" type="checkbox"${settings.effects.ssr ? ' checked' : ''} /> Water SSR</label>
        <label><input id="ef-rays" type="checkbox"${settings.effects.godRays ? ' checked' : ''} /> God Rays</label>
        <label><input id="ef-ana" type="checkbox"${settings.effects.anamorphic ? ' checked' : ''} /> Anamorphic Streaks</label>
        <label><input id="ef-prec" type="checkbox"${settings.effects.precipitation ? ' checked' : ''} /> Rain / Snow</label>
        <label><input id="ef-shd" type="checkbox"${settings.effects.shadows ? ' checked' : ''} /> Shadows</label>
      </div>
      <h3>Audio Mixer</h3>
      ${['master', 'engine', 'effects', 'music', 'voice'].map((ch) => `<div class="form-row"><label>${ch.toUpperCase()}</label><input class="vol-slider" data-ch="${ch}" type="range" min="0" max="1" step="0.05" value="${settings.volumes[ch]}" /></div>`).join('')}
    `;
    elDrawer.querySelector('#set-qual').onchange = (e) => { settings.quality = e.target.value; applyGraphics(); };
    elDrawer.querySelector('#set-res').oninput = (e) => {
      settings.resolutionScale = parseFloat(e.target.value);
      elDrawer.querySelector('#lbl-res').textContent = `${Math.round(settings.resolutionScale * 100)}%`;
      updateRendererSize();
      post.resize(window.innerWidth, window.innerHeight);
      saveSettings(settings);
    };
    elDrawer.querySelector('#set-fov').oninput = (e) => {
      settings.fov = parseInt(e.target.value, 10);
      elDrawer.querySelector('#lbl-fov').textContent = `${settings.fov}°`;
      camMgr.setBaseFov(settings.fov);
      saveSettings(settings);
    };
    const bindEf = (id, key) => {
      elDrawer.querySelector(id).onchange = (e) => {
        settings.effects[key] = e.target.checked;
        applyGraphics();
      };
    };
    bindEf('#ef-clouds', 'clouds');
    bindEf('#ef-ssr', 'ssr');
    bindEf('#ef-rays', 'godRays');
    bindEf('#ef-ana', 'anamorphic');
    bindEf('#ef-prec', 'precipitation');
    bindEf('#ef-shd', 'shadows');
    elDrawer.querySelectorAll('.vol-slider').forEach((s) => {
      s.oninput = (e) => {
        const v = parseFloat(e.target.value);
        settings.volumes[s.dataset.ch] = v;
        audio.setVolume(s.dataset.ch, v);
        saveSettings(settings);
      };
    });
  } else if (panel === 'controls') {
    const names = {
      pitchDown: 'Pitch Down', pitchUp: 'Pitch Up', rollLeft: 'Roll Left', rollRight: 'Roll Right',
      yawLeft: 'Yaw Left', yawRight: 'Yaw Right', throttleUp: 'Throttle Up', throttleDown: 'Throttle Down',
      afterburner: 'Afterburner', fireCannon: 'Fire Cannon', fireMissile: 'Launch Missile',
      switchTarget: 'Switch Target', landingGear: 'Landing Gear', airbrake: 'Airbrake', camera: 'Change Camera', pause: 'Pause'
    };
    elDrawer.innerHTML = `
      <h3>Controls &amp; Gamepad</h3>
      <div class="form-row"><label>Invert Pitch</label><input id="ctrl-inv" type="checkbox"${settings.invertPitch ? ' checked' : ''} /></div>
      <div class="form-row"><label>Sensitivity</label><input id="ctrl-sens" type="range" min="0.5" max="1.6" step="0.05" value="${settings.sensitivity}" /></div>
      <div class="form-row"><label>Gamepad</label><span class="card-meta">${input.getGamepadName() || 'Connect USB/BT controller'}</span></div>
      ${Object.entries(names).map(([k, lbl]) => `<div class="bind-row"><span>${lbl}</span><button type="button" class="bind-btn" data-bind="${k}">${settings.keybinds[k]}</button></div>`).join('')}
    `;
    elDrawer.querySelector('#ctrl-inv').onchange = (e) => { settings.invertPitch = e.target.checked; saveSettings(settings); };
    elDrawer.querySelector('#ctrl-sens').oninput = (e) => { settings.sensitivity = parseFloat(e.target.value); saveSettings(settings); };
    elDrawer.querySelectorAll('[data-bind]').forEach((btn) => {
      btn.onclick = () => {
        btn.textContent = 'PRESS KEY...';
        input.startRebind(btn.dataset.bind, (action, code) => {
          btn.textContent = code;
          saveSettings(settings);
        });
      };
    });
  } else if (panel === 'credits') {
    elDrawer.innerHTML = `
      <h3>Credits &amp; Technical Transparency</h3>
      <p style="font-size:12px;line-height:1.6;color:rgba(230,240,248,0.85);">
        <strong>VX-99 Valkyrie</strong> — Built with Three.js &amp; WebGL2.<br/><br/>
        <strong>Procedural Assets Notice:</strong> Because external third-party GLB/texture CDNs are not bundled in this offline build, all 10 botanical vegetation species (alpha-cutout pine, spruce, fir, cedar, oak, birch, palm, shrub, sapling, deadwood), PBR aircraft textures, interior-mapped skyscraper facades, terrain shaders, and Web Audio sound effects are synthesized procedurally at runtime with zero copyright restrictions.<br/><br/>
        <strong>Flight Physics &amp; Rendering:</strong> Aerodynamic lift/drag/AoA/stall model, 8-state AI, 30-wave Gerstner ocean + SSR, volumetric clouds, ray-marched Mach vapor cone, god rays, and anamorphic ACES post-processing.
      </p>
    `;
  }
  // Prepend familiar "← BACK" button on every sub-panel for easy PC & mobile menu navigation
  const firstHeading = elDrawer.querySelector('h3');
  if (firstHeading) {
    const bar = document.createElement('div');
    bar.className = 'drawer-header-bar';
    firstHeading.replaceWith(bar);
    bar.appendChild(firstHeading);
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'drawer-back-btn';
    backBtn.textContent = '← BACK';
    backBtn.onclick = () => {
      elDrawer.classList.add('hidden');
      document.querySelectorAll('.menu-nav .nav-btn').forEach((b) => b.classList.remove('active'));
    };
    bar.appendChild(backBtn);
  }
}

document.querySelectorAll('[data-panel]').forEach((b) => {
  b.onclick = () => openDrawer(b.dataset.panel);
});
document.querySelector('[data-menu-action="start"]').onclick = () => launchMission(CAMPAIGN_MISSIONS[0]);
const elGuide = document.getElementById('guide-modal');
function setGuideTab(tab) {
  document.querySelectorAll('[data-guide-tab]').forEach((b) => b.classList.toggle('active', b.dataset.guideTab === tab));
  document.getElementById('guide-pane-pc').classList.toggle('hidden', tab !== 'pc');
  document.getElementById('guide-pane-mobile').classList.toggle('hidden', tab !== 'mobile');
}
function openGuide() {
  const isTouch = window.matchMedia('(pointer: coarse), (max-width: 900px)').matches;
  setGuideTab(isTouch ? 'mobile' : 'pc');
  if (appState === 'play') {
    appState = 'paused';
    audio.setPaused(true);
    input.clearKeys();
  }
  elGuide.classList.remove('hidden');
}
function closeGuide() {
  settings.tutorialSeen = true;
  saveSettings(settings);
  elGuide.classList.add('hidden');
  if (appState === 'paused' && elPause.classList.contains('hidden')) {
    appState = 'play';
    audio.setPaused(false);
  }
}
document.querySelectorAll('[data-guide-tab]').forEach((b) => {
  b.onclick = () => setGuideTab(b.dataset.guideTab);
});
document.getElementById('btn-guide-go').onclick = closeGuide;
document.getElementById('btn-guide').onclick = openGuide;

document.getElementById('btn-cam').onclick = () => {
  const n = camMgr.cycle();
  document.getElementById('hud-cam-name').textContent = n;
};
document.getElementById('btn-pad').onclick = (e) => {
  const isCoarse = window.matchMedia('(pointer: coarse), (max-width: 900px)').matches;
  if (isCoarse) {
    document.body.classList.toggle('hide-touch');
    e.currentTarget.classList.toggle('active', !document.body.classList.contains('hide-touch'));
  } else {
    document.body.classList.toggle('show-touch');
    e.currentTarget.classList.toggle('active', document.body.classList.contains('show-touch'));
  }
};
document.getElementById('btn-menu-quick').onclick = returnToMenu;
document.getElementById('btn-pause').onclick = () => togglePause(true);
document.getElementById('btn-resume').onclick = () => togglePause(false);
document.getElementById('btn-restart-mission').onclick = () => currentMission && launchMission(currentMission);
document.getElementById('btn-pause-settings').onclick = () => {
  togglePause(false);
  returnToMenu();
  openDrawer('settings');
};
document.getElementById('btn-exit-menu').onclick = returnToMenu;
document.getElementById('btn-retry-mission').onclick = () => currentMission && launchMission(currentMission);
document.getElementById('btn-res-menu').onclick = returnToMenu;

// Multi-touch / click on-screen flight control bindings
document.querySelectorAll('[data-touch]').forEach((btn) => {
  const act = btn.dataset.touch;
  const down = (e) => {
    e.preventDefault();
    audio.unlock();
    btn.classList.add('pressed');
    input.setTouchHold(act, true);
  };
  const up = (e) => {
    e.preventDefault();
    btn.classList.remove('pressed');
    input.setTouchHold(act, false);
  };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
});

document.querySelectorAll('[data-action]').forEach((btn) => {
  const act = btn.dataset.action;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();
    if (appState !== 'play') return;
    if (act === 'afterburner') {
      const st = physics.getState();
      physics.setAfterburner(!st.afterburner);
      showToast(!st.afterburner && st.throttle > 0.68 ? 'AFTERBURNER ON' : 'AFTERBURNER OFF');
    } else if (act === 'missile') {
      if (missilesReady > 0) {
        const tgt = combat.enemies[selectedTargetIdx] || combat.enemies[0] || null;
        combat.fireMissile(physics.pos, physics.quat, physics.vel, tgt);
        missilesReady--;
        renderMissilePips();
      } else {
        showToast('NO MISSILES READY');
      }
    } else if (act === 'target' && combat.enemies.length > 0) {
      selectedTargetIdx = (selectedTargetIdx + 1) % combat.enemies.length;
      showToast(`TARGET: ${combat.enemies[selectedTargetIdx].id}`);
    } else if (act === 'gear') {
      const down = physics.toggleGear();
      audio.playGearToggle();
      showToast(down ? 'LANDING GEAR DOWN' : 'LANDING GEAR RETRACTED');
    } else if (act === 'airbrake') {
      const brk = physics.toggleAirbrake();
      showToast(brk ? 'AIRBRAKE DEPLOYED' : 'AIRBRAKE STOWED');
    } else if (act === 'camera') {
      const name = camMgr.cycle();
      document.getElementById('hud-cam-name').textContent = name;
      showToast(`CAM: ${name}`);
    }
  });
});

window.addEventListener('resize', () => {
  updateRendererSize();
  post.resize(window.innerWidth, window.innerHeight);
});

// ---------- HUD Target Projection & Radar ----------
const targetEls = [];
const tmpProj = new THREE.Vector3();
function updateTargetMarkers(selectedEnemy) {
  const list = appState === 'play' ? combat.enemies : [];
  while (targetEls.length < list.length) {
    const d = document.createElement('div');
    d.className = 'target-box';
    d.innerHTML = `<span class="t-tag"></span><span class="t-dist"></span><div class="t-hp"><i></i></div>`;
    elTargetsLayer.appendChild(d);
    targetEls.push(d);
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  for (let i = 0; i < targetEls.length; i++) {
    const el = targetEls[i];
    if (i >= list.length) { el.style.display = 'none'; continue; }
    const e = list[i];
    tmpProj.copy(e.pos).project(camera);
    if (tmpProj.z > 1 || tmpProj.z < -1) { el.style.display = 'none'; continue; }
    const sx = (tmpProj.x * 0.5 + 0.5) * w;
    const sy = (-tmpProj.y * 0.5 + 0.5) * h;
    if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) { el.style.display = 'none'; continue; }
    el.style.display = 'block';
    el.style.left = `${sx.toFixed(1)}px`;
    el.style.top = `${sy.toFixed(1)}px`;
    el.classList.toggle('locked', e === selectedEnemy);
    el.querySelector('.t-tag').textContent = e.aiState && e.aiState !== 'STATIC' ? `${e.id} ${e.aiState}` : e.id;
    el.querySelector('.t-dist').textContent = `${Math.round(e.pos.distanceTo(physics.pos))}m`;
    el.querySelector('.t-hp i').style.width = `${Math.max(0, (e.hp / e.maxHp) * 100)}%`;
  }
}

function drawRadar(headingRad, selectedEnemy) {
  const cx = 56;
  const cy = 56;
  const range = 1450;
  radarCtx.clearRect(0, 0, 112, 112);

  radarCtx.strokeStyle = 'rgba(162,246,224,0.22)';
  radarCtx.lineWidth = 1;
  radarCtx.beginPath();
  radarCtx.arc(cx, cy, 26, 0, Math.PI * 2);
  radarCtx.arc(cx, cy, 50, 0, Math.PI * 2);
  radarCtx.moveTo(cx, 4); radarCtx.lineTo(cx, 108);
  radarCtx.moveTo(4, cy); radarCtx.lineTo(108, cy);
  radarCtx.stroke();

  const cos = Math.cos(headingRad);
  const sin = Math.sin(headingRad);
  const plot = (wx, wz, color, size = 3) => {
    const dx = wx - physics.pos.x;
    const dz = wz - physics.pos.z;
    const rx = (dx * cos - dz * sin) / range * 48;
    const ry = (dx * sin + dz * cos) / range * 48;
    if (Math.hypot(rx, ry) > 51) return;
    radarCtx.fillStyle = color;
    radarCtx.fillRect(cx + rx - size * 0.5, cy + ry - size * 0.5, size, size);
  };

  const rw = airbase.getRunwayInfo();
  plot(rw.x, rw.z, '#52e5c5', 5);
  for (const c of activeCheckpoints) {
    if (!c.done) plot(c.x, c.z, '#ffd166', 4);
  }
  for (const e of combat.enemies) {
    plot(e.pos.x, e.pos.z, e === selectedEnemy ? '#ff3b2c' : '#ff9c42', e === selectedEnemy ? 5 : 3.5);
  }
  radarCtx.fillStyle = '#ffffff';
  radarCtx.beginPath();
  radarCtx.arc(cx, cy, 2.5, 0, Math.PI * 2);
  radarCtx.fill();
}

// ---------- Priority-Based Deduplicated Warning Manager ----------
function evaluateWarnings(state) {
  let msg = '';
  let kind = '';
  if (combat.enemyMissiles.length > 0) {
    msg = 'MISSILE WARNING';
    kind = 'MISSILE';
  } else if (!state.onGround && state.altitudeAGL < 38 && state.verticalSpeed < -8) {
    msg = 'PULL UP';
    kind = 'PULL_UP';
  } else if (!state.onGround && state.altitudeAGL < 55) {
    msg = 'TERRAIN';
    kind = 'TERRAIN';
  } else if (state.isStalling) {
    msg = 'STALL';
    kind = 'STALL';
  } else if (state.overspeed) {
    msg = 'OVERSPEED';
    kind = 'OVERSPEED';
  } else if (!state.onGround && state.altitudeAGL < 95 && state.gearProgress < 0.5) {
    msg = 'LOW ALTITUDE';
    kind = 'LOW_ALT';
  } else if (hull < 35) {
    msg = 'ENGINE DAMAGE';
    kind = 'DAMAGE';
  }

  const elWarn = document.getElementById('hud-warning-banner');
  elWarn.textContent = msg;
  elWarn.classList.toggle('show', Boolean(msg));
  if (kind && kind !== prevWarning) {
    audio.playWarning(kind);
  } else if (kind === 'MISSILE' || kind === 'PULL_UP') {
    audio.playWarning(kind);
  }
  prevWarning = kind;
}

// ---------- Final Boot & Main Loop ----------
setLoad(100, 'Ready for takeoff.');
setTimeout(() => {
  elLoading.classList.add('hidden');
  appState = 'menu';
  elMenu.classList.remove('hidden');
  physics.placeAirborne(32, 92, 235, 0.56, 175);
}, 180);

const clock = new THREE.Clock();
let elapsed = 0;
let fpsAcc = 0;
let fpsCnt = 0;
let exhaustTick = 0;
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const sunVec = new THREE.Vector3(...currentWeather.sunDir).normalize();

function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);

  fpsAcc += rawDt;
  fpsCnt++;
  if (fpsAcc >= 0.45) {
    document.getElementById('hud-fps').textContent = `${Math.round(fpsCnt / fpsAcc)} FPS`;
    fpsAcc = 0;
    fpsCnt = 0;
  }

  if (appState === 'paused') return;

  elapsed += dt;
  const ctrl = appState === 'play' ? input.poll() : { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, fireCannon: false };

  if (appState === 'menu') {
    // Graceful live 3D menu orbit showcasing jet, biome, forest, airbase & ocean
    physics.pos.set(
      32 + Math.sin(elapsed * 0.14) * 55,
      96 + Math.sin(elapsed * 0.25) * 10,
      240 + Math.cos(elapsed * 0.14) * 45
    );
    physics.quat.setFromEuler(new THREE.Euler(0.03, 0.56 + Math.sin(elapsed * 0.16) * 0.22, Math.sin(elapsed * 0.22) * 0.18, 'YXZ'));
    physics.fwd.set(0, 0, -1).applyQuaternion(physics.quat);
    jet.root.position.copy(physics.pos);
    jet.root.quaternion.copy(physics.quat);
    jet.updateVisuals(elapsed, 0.72, 0, Math.sin(elapsed * 0.22) * 0.2, 0, { afterburner: false, gearProgress: 0 });
  } else if (appState === 'play') {
    missionTime += dt;
    const rw = airbase.getRunwayInfo();
    const phyRes = physics.step(dt, ctrl, rw, currentBiome.hasOcean);
    const st = physics.getState();

    if (phyRes.touchedRunway) {
      audio.playTouchdown();
      showToast(phyRes.hardLanding ? 'HARD TOUCHDOWN' : 'SMOOTH TOUCHDOWN');
    }
    if (phyRes.crashed) {
      particles.spawnExplosion(physics.pos.x, physics.pos.y, physics.pos.z, 1.7);
      audio.playExplosion(20);
      endMission(false, 'Aircraft destroyed on impact with terrain or water.');
    }

    // Sonic boom
    if (st.mach >= 1.0 && !crossedMach) {
      crossedMach = true;
      audio.playSonicBoom();
      showToast('MACH 1.0 // SONIC BOOM');
    } else if (st.mach < 0.94) {
      crossedMach = false;
    }

    // Cannon fire
    cannonCooldown = Math.max(0, cannonCooldown - dt);
    if (ctrl.fireCannon && cannonCooldown <= 0 && ammo > 0) {
      cannonCooldown = 0.068;
      ammo--;
      combat.fireCannon(physics.pos, physics.quat, physics.vel);
    }

    // Missile reload
    if (missilesReady < missilesMax) {
      missileReload += dt;
      if (missileReload >= 5.0) {
        missileReload = 0;
        missilesReady++;
        renderMissilePips();
      }
    }

    // Hit marker decay
    hitMarkerTimer = Math.max(0, hitMarkerTimer - dt);
    document.getElementById('hud-hit-marker').classList.toggle('show', hitMarkerTimer > 0);

    // Update combat AI
    if (selectedTargetIdx >= combat.enemies.length) selectedTargetIdx = Math.max(0, combat.enemies.length - 1);
    const selectedEnemy = combat.enemies[selectedTargetIdx] || null;
    combat.update(
      dt,
      physics.pos,
      st.airbrake,
      (pts, kind, id) => {
        missionScore += pts;
        missionKills++;
        showToast(`${kind} ${id} DESTROYED +${pts}`);
      },
      (dmg) => {
        hull = Math.max(0, hull - dmg);
        showToast('HULL HIT');
        if (hull <= 0) endMission(false, 'Aircraft shot down in combat.');
      },
      () => { hitMarkerTimer = 0.16; }
    );

    // Update 3D Checkpoints
    for (let i = 0; i < activeCheckpoints.length; i++) {
      const c = activeCheckpoints[i];
      if (c.done) continue;
      checkpointMeshes[i].rotation.y += dt * 0.8;
      if (Math.hypot(physics.pos.x - c.x, physics.pos.y - c.y, physics.pos.z - c.z) < (c.r || 45)) {
        c.done = true;
        checkpointMeshes[i].visible = false;
        missionScore += 200;
        audio.playTone(880, 0.22);
        showToast('CHECKPOINT CLEARED +200');
      }
    }

    // Mission Completion Checks
    if (currentMission && appState === 'play') {
      if (currentMission.goalType === 'climb' && physics.pos.y >= currentMission.goalAlt) {
        missionScore += 500;
        endMission(true, 'Clean takeoff and climb accomplished!');
      } else if (currentMission.goalType === 'checkpoints' && activeCheckpoints.every((c) => c.done)) {
        missionScore += 800;
        endMission(true, 'All navigation checkpoints cleared.');
      } else if (currentMission.goalType === 'destroy_all' && combat.enemies.length === 0) {
        missionScore += 1000;
        endMission(true, 'All hostile targets eliminated.');
      } else if (currentMission.goalType === 'land' && st.onRunway && st.airspeed < 28 && phyRes.touchedRunway) {
        missionScore += 1200;
        endMission(true, 'Touchdown confirmed on runway. Welcome back.');
      } else if (currentMission.goalType === 'land' && st.onRunway && st.airspeed < 18 && missionTime > 8) {
        missionScore += 1200;
        endMission(true, 'Aircraft safely stopped on the runway!');
      }
    }

    // Update aircraft visuals & exhaust/contrails
    jet.root.position.copy(physics.pos);
    jet.root.quaternion.copy(physics.quat);
    jet.updateVisuals(elapsed, st.throttle, ctrl.pitch, ctrl.roll, ctrl.yaw, st);

    exhaustTick += dt;
    if (exhaustTick > 0.06) {
      exhaustTick = 0;
      if (st.afterburner || (st.throttle > 0.65 && st.airspeed > 35)) {
        jet.leftExhaust.getWorldPosition(tmpA);
        jet.rightExhaust.getWorldPosition(tmpB);
        const exThr = st.afterburner ? 1.0 : st.throttle * 0.72;
        particles.spawnExhaust(tmpA.x, tmpA.y, tmpA.z, physics.vel.x * 0.1, physics.vel.y * 0.1, physics.vel.z * 0.1, exThr, st.airspeed);
        particles.spawnExhaust(tmpB.x, tmpB.y, tmpB.z, physics.vel.x * 0.1, physics.vel.y * 0.1, physics.vel.z * 0.1, exThr, st.airspeed);
      }
      // Thin realistic contrails ONLY at high altitude or high-G turns (never blocking runway/city view!)
      if (settings.effects.contrails && (physics.pos.y > 380 || st.gLoad > 3.8)) {
        jet.leftTip.getWorldPosition(tmpA);
        jet.rightTip.getWorldPosition(tmpB);
        particles.spawnContrail(tmpA.x, tmpA.y, tmpA.z, Math.min(0.85, st.airspeed / 220));
        particles.spawnContrail(tmpB.x, tmpB.y, tmpB.z, Math.min(0.85, st.airspeed / 220));
      }
    }

    // Transonic vapor cone
    const vaporAmt = Math.exp(-Math.pow((st.mach - 1.0) / 0.22, 2.0)) * (st.altitudeAGL < 650 ? 1.0 : 0.45);
    vapor.update(elapsed, camera, vaporAmt);

    // Update audio & warnings
    audio.updateEngine(st.throttle, st.afterburner, st.mach, true);
    evaluateWarnings(st);

    // Update telemetry HUD from REAL physics state
    tmpEuler.setFromQuaternion(physics.quat, 'YXZ');
    const headingDeg = ((THREE.MathUtils.radToDeg(-tmpEuler.y) % 360) + 360) % 360;
    const pitchDeg = THREE.MathUtils.radToDeg(tmpEuler.x);
    const rollDeg = THREE.MathUtils.radToDeg(tmpEuler.z);

    const wrapW = elCompass.parentElement.clientWidth || 300;
    elCompass.style.transform = `translate3d(${(wrapW * 0.5 - (360 + headingDeg) * 2).toFixed(1)}px, 0, 0)`;
    document.getElementById('hud-heading-readout').textContent = String(Math.round(headingDeg)).padStart(3, '0');
    document.getElementById('hud-horizon').style.transform = `rotate(${(-rollDeg).toFixed(1)}deg) translateY(${(pitchDeg * 3.0).toFixed(1)}px)`;

    document.getElementById('hud-speed').textContent = String(Math.round(st.airspeed * 1.94384));
    document.getElementById('hud-mach').textContent = st.mach.toFixed(2);
    document.getElementById('hud-thr-pct').textContent = `${Math.round(st.throttle * 100)}%`;
    document.getElementById('hud-thr-fill').style.width = `${Math.round(st.throttle * 100)}%`;
    document.getElementById('hud-ab-tag').classList.toggle('on', st.afterburner);
    document.getElementById('hud-brake-tag').classList.toggle('on', st.airbrake);
    document.getElementById('hud-gear-tag').classList.toggle('on', st.gearDown);
    document.getElementById('hud-g').textContent = st.gLoad.toFixed(1);
    document.getElementById('hud-aoa').textContent = `${st.aoaDeg.toFixed(1)}°`;
    document.getElementById('hud-pitch').textContent = `${Math.round(pitchDeg)}°`;
    document.getElementById('hud-roll').textContent = `${Math.round(rollDeg)}°`;
    document.getElementById('hud-alt').textContent = String(Math.max(0, Math.round(physics.pos.y * 3.28084))).padStart(4, '0');
    document.getElementById('hud-agl').textContent = String(Math.round(st.altitudeAGL * 3.28084));
    document.getElementById('hud-vsi').textContent = `${st.verticalSpeed >= 0 ? '+' : ''}${Math.round(st.verticalSpeed * 19.68)}`;
    document.getElementById('hud-hull-pct').textContent = `${Math.round(hull)}%`;
    document.getElementById('hud-hull-fill').style.width = `${Math.round(hull)}%`;
    document.getElementById('hud-ammo').textContent = String(ammo);
    document.getElementById('hud-targets').textContent = String(combat.enemies.length);
    document.getElementById('hud-score').textContent = String(missionScore);
    document.getElementById('hud-lock-banner').classList.toggle('show', Boolean(selectedEnemy));

    // Live contextual takeoff cue on the runway
    const tutCard = document.getElementById('hud-tutorial-card');
    if (st.onGround && currentMission?.goalType !== 'land') {
      tutCard.classList.remove('hidden');
      if (st.throttle < 0.7) {
        tutCard.textContent = 'Hold SHIFT (or THR +) to increase throttle to 100%';
      } else if (st.airspeed * 1.94384 < 82) {
        tutCard.textContent = st.afterburner
          ? 'Accelerating... hold S (or ↓ / ▲) once IAS passes 82 KTS'
          : 'Press B for Afterburner — accelerating down runway...';
      } else {
        tutCard.textContent = 'Hold S (or ↓ / ▲) to lift off! Then press G to retract gear';
      }
    } else if (currentMission?.hints?.length && st.altitudeAGL < 180) {
      tutCard.textContent = currentMission.hints[0];
      tutCard.classList.remove('hidden');
    } else if (currentMission?.goalType !== 'land') {
      tutCard.classList.add('hidden');
    }

    updateTargetMarkers(selectedEnemy);
    drawRadar(-tmpEuler.y, selectedEnemy);

    // Off-screen objective/target navigation arrow
    const elNavPtr = document.getElementById('hud-nav-pointer');
    const elNavLbl = document.getElementById('hud-nav-label');
    const nextCp = activeCheckpoints.find((c) => !c.done);
    let navTarget = null;
    let navTag = '';
    if (nextCp) {
      navTarget = tmpA.set(nextCp.x, nextCp.y, nextCp.z);
      navTag = 'WP';
    } else if (selectedEnemy) {
      navTarget = tmpA.copy(selectedEnemy.pos);
      navTag = selectedEnemy.id;
    } else if (currentMission?.goalType === 'land') {
      const rw = airbase.getRunwayInfo();
      navTarget = tmpA.set(rw.x, rw.y + 8, rw.z);
      navTag = 'RWY';
    }

    if (navTarget) {
      tmpProj.copy(navTarget).project(camera);
      const behind = tmpProj.z > 1.0;
      let sx = (tmpProj.x * 0.5 + 0.5) * window.innerWidth;
      let sy = (-tmpProj.y * 0.5 + 0.5) * window.innerHeight;
      const inView = !behind && sx > 36 && sx < window.innerWidth - 36 && sy > 52 && sy < window.innerHeight - 52;
      if (inView) {
        elNavPtr.classList.add('hidden');
      } else {
        const cx = window.innerWidth * 0.5;
        const cy = window.innerHeight * 0.5;
        let dx = sx - cx;
        let dy = sy - cy;
        if (behind) { dx = -dx; dy = -dy; }
        const ang = Math.atan2(dy, dx);
        const padX = Math.max(86, cx - 58);
        const padY = Math.max(76, cy - 58);
        const ex = cx + Math.cos(ang) * padX * 0.85;
        const ey = cy + Math.sin(ang) * padY * 0.85;
        const distM = Math.round(navTarget.distanceTo(physics.pos));
        elNavPtr.classList.remove('hidden');
        elNavPtr.style.left = `${ex.toFixed(0)}px`;
        elNavPtr.style.top = `${ey.toFixed(0)}px`;
        elNavPtr.querySelector('.nav-chevron').style.transform = `rotate(${(ang + Math.PI * 0.5).toFixed(2)}rad)`;
        elNavLbl.textContent = `${navTag} ${distM > 999 ? (distM / 1000).toFixed(1) + 'km' : distM + 'm'}`;
      }
    } else {
      elNavPtr.classList.add('hidden');
    }
  }

  // World updates
  sky.uniforms.uTime.value = elapsed;
  sky.mesh.position.copy(camera.position);
  vegetation.update(elapsed);
  airbase.update(elapsed, dt);
  if (city.group.visible) city.update(elapsed, dt);
  particles.update(dt, window.innerHeight);
  weatherFX.update(dt, elapsed, camera.position, () => audio.playThunder());

  const camState = physics.getState();
  camMgr.update(dt, elapsed, physics.pos, physics.quat, physics.fwd, camState, appState === 'menu' || appState === 'loading', currentBiome.hasOcean, jet.visual);

  sunVec.set(...currentWeather.sunDir).normalize();
  // Follow the aircraft with texel-snapped shadow camera (crisp shadows, zero swimming!)
  const snapX = Math.round(physics.pos.x / 2) * 2;
  const snapZ = Math.round(physics.pos.z / 2) * 2;
  sunLight.target.position.set(snapX, physics.pos.y, snapZ);
  sunLight.position.copy(sunLight.target.position).addScaledVector(sunVec, 420);
  sunLight.target.updateMatrixWorld();
  terrain.updateShadow(elapsed, sunLight, renderer.shadowMap.enabled);

  // Soft contact AO oval shadow right beneath wheels when on/close to ground
  if (jet.jetContactShadow) {
    const showAO = camState.altitudeAGL < 14;
    jet.jetContactShadow.visible = showAO;
    if (showAO) {
      jet.jetContactShadow.material.opacity = THREE.MathUtils.clamp(1.0 - camState.altitudeAGL / 14.0, 0, 1) * 0.65;
    }
  }

  post.renderFrame({
    scene,
    camera,
    ocean,
    vapor,
    clouds,
    sunDir: sunVec,
    time: elapsed,
    dt,
    fxSettings: {
      ssrEnabled: settings.effects.ssr && currentGraphics.allowSSR,
      ssr: 0.9,
      cloudsEnabled: settings.effects.clouds && currentGraphics.allowClouds,
      clouds: currentWeather.cloudDensity,
      godRaysEnabled: settings.effects.godRays && currentGraphics.allowGodRays,
      godRays: currentWeather.ambientNight > 0.7 ? 0.3 : 0.85,
      anamorphicEnabled: settings.effects.anamorphic && currentGraphics.allowAnamorphic,
      anamorphic: 0.85,
      presetTint: currentWeather.anamorphicTint
    },
    speedFactor: THREE.MathUtils.clamp((camState.mach - 0.82) / 0.5, 0, 1),
    gBlackout: THREE.MathUtils.clamp((camState.gLoad - 5.2) / 4.2, 0, 0.65),
    inCloudMist: physics.pos.y > currentWeather.cloudBase + 25 && physics.pos.y < currentWeather.cloudTop - 25 ? 0.06 : 0
  });
}

animate();
