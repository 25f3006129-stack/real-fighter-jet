// Persistent user preferences with safe localStorage fallback

const KEY = 'vx99_valkyrie_settings_v2';

export const DEFAULT_KEYBINDS = {
  pitchUp: 'KeyS',
  pitchDown: 'KeyW',
  rollLeft: 'KeyA',
  rollRight: 'KeyD',
  yawLeft: 'KeyQ',
  yawRight: 'KeyE',
  throttleUp: 'ShiftLeft',
  throttleDown: 'ControlLeft',
  afterburner: 'KeyB',
  fireCannon: 'Space',
  fireMissile: 'KeyF',
  switchTarget: 'Tab',
  landingGear: 'KeyG',
  airbrake: 'KeyX',
  camera: 'KeyC',
  pause: 'Escape'
};

export const DEFAULT_SETTINGS = {
  flightMode: 'arcade', // 'arcade' | 'sim'
  difficulty: 'normal', // 'easy' | 'normal' | 'hard'
  quality: 'medium', // 'low' | 'medium' | 'ultra'
  resolutionScale: 1.0,
  invertPitch: false,
  sensitivity: 1.0,
  fov: 62,
  gamepadDeadzone: 0.14,
  effects: {
    clouds: true,
    ssr: true,
    godRays: true,
    anamorphic: true,
    precipitation: true,
    shadows: true,
    contrails: true
  },
  volumes: {
    master: 0.72,
    engine: 0.68,
    effects: 0.85,
    music: 0.42,
    voice: 0.80
  },
  keybinds: { ...DEFAULT_KEYBINDS },
  tutorialSeen: false,
  bestScore: 0
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      effects: { ...DEFAULT_SETTINGS.effects, ...(parsed.effects || {}) },
      volumes: { ...DEFAULT_SETTINGS.volumes, ...(parsed.volumes || {}) },
      keybinds: { ...DEFAULT_KEYBINDS, ...(parsed.keybinds || {}) }
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
