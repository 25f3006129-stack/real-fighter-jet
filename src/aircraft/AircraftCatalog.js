// 3 selectable original fictional combat aircraft with distinct flight physics & PBR liveries

export const AIRCRAFT_CATALOG = {
  valkyrie: {
    id: 'valkyrie',
    name: 'VX-99 Valkyrie',
    role: 'Multirole Stealth Fighter',
    description: 'Balanced fifth-gen air-superiority fighter with twin vectoring engines and low-vis ghost grey RAM coating.',
    stats: { speed: 90, agility: 88, armor: 82, missiles: 6, ammo: 1200 },
    physics: {
      mass: 18500,
      maxThrust: 175000,
      abMultiplier: 1.58,
      wingArea: 72,
      clBase: 0.22,
      clSlope: 4.1,
      clMax: 1.48,
      cd0: 0.022,
      stallSpeed: 54,
      maxSpeed: 390,
      pitchAuthority: 1.42,
      rollAuthority: 2.35,
      yawAuthority: 0.78
    },
    livery: { baseColor: 0xffffff, stripeColor: 0xd97d28, radomeColor: 0x3b414a, canopyColor: 0xc2922c }
  },
  tempest: {
    id: 'tempest',
    name: 'F-42 Tempest',
    role: 'Heavy Interceptor',
    description: 'High-thrust twin-engine interceptor built for high-altitude climb speed, heavy missile load, and storm survivability.',
    stats: { speed: 98, agility: 72, armor: 96, missiles: 8, ammo: 1000 },
    physics: {
      mass: 22400,
      maxThrust: 238000,
      abMultiplier: 1.65,
      wingArea: 78,
      clBase: 0.20,
      clSlope: 3.85,
      clMax: 1.38,
      cd0: 0.025,
      stallSpeed: 62,
      maxSpeed: 430,
      pitchAuthority: 1.18,
      rollAuthority: 1.92,
      yawAuthority: 0.68
    },
    livery: { baseColor: 0xcbd4de, stripeColor: 0xc8372d, radomeColor: 0x262b33, canopyColor: 0x8eaac4 }
  },
  kestrel: {
    id: 'kestrel',
    name: 'S-17 Kestrel',
    role: 'Agile Light Strike',
    description: 'Lightweight dogfighter with razor roll rate, forgiving low-speed landing, and rapid canyon agility.',
    stats: { speed: 80, agility: 98, armor: 68, missiles: 4, ammo: 1500 },
    physics: {
      mass: 13200,
      maxThrust: 128000,
      abMultiplier: 1.48,
      wingArea: 66,
      clBase: 0.25,
      clSlope: 4.35,
      clMax: 1.56,
      cd0: 0.021,
      stallSpeed: 45,
      maxSpeed: 345,
      pitchAuthority: 1.68,
      rollAuthority: 2.85,
      yawAuthority: 0.94
    },
    livery: { baseColor: 0xe6dac4, stripeColor: 0x2c6e8f, radomeColor: 0x454a52, canopyColor: 0xd4a43b }
  }
};
