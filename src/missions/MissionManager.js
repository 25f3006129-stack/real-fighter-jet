// Complete Mission System:
// - 5 Guided Training Missions (First Flight, Navigation, Target Practice, Basic Combat, Landing Challenge)
// - 4 Campaign Combat Missions across distinct biomes & weather presets
// - Quick Mission & Free Flight

export const TRAINING_MISSIONS = [
  {
    id: 'train_1',
    mode: 'training',
    title: 'Training 01: First Flight',
    biome: 'alpine',
    weather: 'clear_morning',
    startMode: 'runway',
    objective: 'Increase throttle (SHIFT), roll down the runway, pull up (S), and climb above 350 FT.',
    hints: [
      'Hold SHIFT to increase throttle to 90%+.',
      'Above 120 KTS, press S (or ↓) gently to lift off.',
      'Press G to retract landing gear once airborne!'
    ],
    checkpoints: [],
    targetEnemies: 0,
    goalType: 'climb',
    goalAlt: 108, // ~355 ft
    nextId: 'train_2'
  },
  {
    id: 'train_2',
    mode: 'training',
    title: 'Training 02: Navigation',
    biome: 'coastal',
    weather: 'sunny_afternoon',
    startMode: 'airborne',
    spawn: { x: 0, y: 120, z: 320, heading: 0, speed: 155 },
    objective: 'Fly through all 4 glowing aerial navigation checkpoints across the bay.',
    hints: ['Bank with A/D and adjust altitude with W/S to align with each golden ring.'],
    checkpoints: [
      { x: 0, y: 120, z: 80, r: 42 },
      { x: 185, y: 155, z: -160, r: 42 },
      { x: -120, y: 140, z: -380, r: 42 },
      { x: -340, y: 115, z: -60, r: 46 }
    ],
    targetEnemies: 0,
    goalType: 'checkpoints',
    nextId: 'train_3'
  },
  {
    id: 'train_3',
    mode: 'training',
    title: 'Training 03: Target Practice',
    biome: 'desert',
    weather: 'golden_sunset',
    startMode: 'airborne',
    spawn: { x: 0, y: 110, z: 260, heading: 0, speed: 145 },
    objective: 'Destroy all 3 stationary canyon radar targets using Cannon (SPACE) or Missiles (F).',
    hints: ['Press TAB to cycle targets. Wait for LOCK tone, then press F!'],
    checkpoints: [],
    targetRadars: 3,
    targetEnemies: 0,
    goalType: 'destroy_all',
    nextId: 'train_4'
  },
  {
    id: 'train_4',
    mode: 'training',
    title: 'Training 04: Basic Combat',
    biome: 'northern',
    weather: 'clear_morning',
    startMode: 'airborne',
    spawn: { x: 0, y: 165, z: 320, heading: 0, speed: 165 },
    objective: 'Intercept and defeat 2 enemy patrol fighters using cannon and heat-seeking missiles.',
    hints: ['Watch for MISSILE WARNING. Pop airbrake (X) and bank hard to evade!'],
    checkpoints: [],
    targetEnemies: 2,
    goalType: 'destroy_all',
    nextId: 'train_5'
  },
  {
    id: 'train_5',
    mode: 'training',
    title: 'Training 05: Landing Challenge',
    biome: 'alpine',
    weather: 'sunny_afternoon',
    startMode: 'airborne',
    spawn: { x: 0, y: 120, z: 1180, heading: Math.PI, speed: 105 }, // aligned North->South on final approach? Wait: heading 0 faces -Z toward runway at z=420!
    objective: 'Deploy landing gear (G), slow below 160 KTS with airbrake (X), and touch down cleanly on the runway.',
    hints: ['Press G to lower gear. Hold CTRL / X to decelerate. Keep wings level at touchdown!'],
    checkpoints: [{ x: 0, y: 78, z: 760, r: 58 }],
    targetEnemies: 0,
    goalType: 'land',
    nextId: 'camp_1'
  }
];

// Fix Training 5 final approach heading so spawn faces directly down the runway from South -> North (-Z)
TRAINING_MISSIONS[4].spawn = { x: 0, y: 84, z: 1120, heading: 0, speed: 102 };
TRAINING_MISSIONS[4].checkpoints = [{ x: 0, y: 58, z: 820, r: 56 }];

export const CAMPAIGN_MISSIONS = [
  {
    id: 'camp_1',
    mode: 'campaign',
    title: 'Campaign 01: Harbor Watch',
    biome: 'coastal',
    weather: 'sunny_afternoon',
    startMode: 'runway',
    objective: 'Take off from Harbor Airbase and neutralize 3 patrol drones + 1 radar station.',
    hints: ['Full throttle (SHIFT), retract gear (G), then engage incoming contacts.'],
    targetEnemies: 3,
    targetRadars: 1,
    goalType: 'destroy_all',
    nextId: 'camp_2'
  },
  {
    id: 'camp_2',
    mode: 'campaign',
    title: 'Campaign 02: Alpine Thunder',
    biome: 'alpine',
    weather: 'cloudy_evening',
    startMode: 'airborne',
    spawn: { x: 0, y: 185, z: 360, heading: 0, speed: 165 },
    objective: 'Clear 4 interceptor fighters from the mountain valley.',
    hints: ['Stay above peaks and use terrain masking when evading missiles.'],
    targetEnemies: 4,
    targetRadars: 0,
    goalType: 'destroy_all',
    nextId: 'camp_3'
  },
  {
    id: 'camp_3',
    mode: 'campaign',
    title: 'Campaign 03: Coral Strike',
    biome: 'tropical',
    weather: 'rainstorm',
    startMode: 'airborne',
    spawn: { x: 0, y: 160, z: 460, heading: 0, speed: 170 },
    objective: 'Destroy 4 hostile aircraft and 2 radar outposts across the island chain in a rainstorm.',
    hints: ['Watch altitude over dark ocean waves during rain squalls.'],
    targetEnemies: 4,
    targetRadars: 2,
    goalType: 'destroy_all',
    nextId: 'camp_4'
  },
  {
    id: 'camp_4',
    mode: 'campaign',
    title: 'Campaign 04: Red Storm Finale',
    biome: 'desert',
    weather: 'thunderstorm',
    startMode: 'runway',
    objective: 'Launch through the thunderstorm and defeat the elite 5-aircraft desert squadron.',
    hints: ['Afterburner (B) helps break missile locks in steep climbs.'],
    targetEnemies: 5,
    targetRadars: 2,
    goalType: 'destroy_all',
    nextId: null
  }
];

export const ALL_MISSIONS = [...TRAINING_MISSIONS, ...CAMPAIGN_MISSIONS];

export function findMission(id) {
  return ALL_MISSIONS.find((m) => m.id === id) || null;
}

export function createQuickMission(biomeId, weatherId, difficulty) {
  const count = difficulty === 'hard' ? 5 : difficulty === 'easy' ? 3 : 4;
  return {
    id: 'quick',
    mode: 'quick',
    title: 'Quick Intercept',
    biome: biomeId,
    weather: weatherId,
    startMode: 'airborne',
    spawn: { x: 0, y: 160, z: 360, heading: 0, speed: 165 },
    objective: `Defeat ${count} hostile aircraft and 1 radar site.`,
    hints: ['TAB cycles targets, F launches missiles, SPACE fires 20mm cannon.'],
    targetEnemies: count,
    targetRadars: 1,
    goalType: 'destroy_all',
    nextId: null
  };
}

export function createFreeFlightMission(biomeId, weatherId) {
  return {
    id: 'free',
    mode: 'free',
    title: 'Free Flight',
    biome: biomeId,
    weather: weatherId,
    startMode: 'runway',
    objective: 'Explore freely — take off from the airbase, tour valleys, or practice landing.',
    hints: ['SHIFT throttle, S lift off, G gear, X airbrake, C camera.'],
    targetEnemies: 0,
    targetRadars: 0,
    goalType: 'none',
    nextId: null
  };
}
