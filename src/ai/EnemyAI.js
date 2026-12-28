import * as THREE from 'three';
import { getTerrainHeight, WORLD_CONFIG } from '../world/biomes.js';

// 8-state tactical enemy aircraft AI with terrain avoidance, turn-rate limits,
// difficulty tuning, and zero teleporting!
export const AI_STATES = [
  'PATROL',
  'NAVIGATE',
  'INVESTIGATE',
  'PURSUE',
  'ENGAGE',
  'EVADE',
  'RETREAT',
  'RTB'
];

const DIFF_CONFIG = {
  easy: { speedScale: 0.78, turnRate: 0.72, fireCooldown: 9.5, detectRange: 850, missileSpeed: 165 },
  normal: { speedScale: 0.94, turnRate: 1.05, fireCooldown: 6.2, detectRange: 1120, missileSpeed: 200 },
  hard: { speedScale: 1.12, turnRate: 1.42, fireCooldown: 4.1, detectRange: 1380, missileSpeed: 245 }
};

export function createEnemyAI(enemy, difficulty = 'normal', airbasePos = new THREE.Vector3(0, 12, 420)) {
  const cfg = DIFF_CONFIG[difficulty] || DIFF_CONFIG.normal;

  enemy.aiState = 'PATROL';
  enemy.stateTimer = 0;
  enemy.heading = Math.random() * Math.PI * 2;
  enemy.pitch = 0;
  enemy.roll = 0;
  enemy.speed = 115 * cfg.speedScale;
  enemy.homePos = airbasePos.clone().add(new THREE.Vector3(0, 180, -320));
  enemy.waypoint = enemy.pos.clone().add(new THREE.Vector3(240, 0, -240));
  enemy.fireCooldown = 4.0 + Math.random() * cfg.fireCooldown;
  enemy.hitFlash = 0;

  const toTarget = new THREE.Vector3();
  const desiredPos = new THREE.Vector3();

  function pickPatrolWaypoint() {
    const a = Math.random() * Math.PI * 2;
    const r = 280 + Math.random() * 580;
    const alt = 140 + Math.random() * 210;
    enemy.waypoint.set(Math.cos(a) * r, alt, Math.sin(a) * r - 120);
  }

  pickPatrolWaypoint();

  return function stepAI(dt, playerPos, biomeHasOcean, onFireMissile) {
    enemy.stateTimer += dt;
    toTarget.subVectors(playerPos, enemy.pos);
    const distPlayer = toTarget.length();
    const hpRatio = enemy.hp / enemy.maxHp;

    // 1. State transitions driven by real tactical situation
    if (hpRatio < 0.25 && enemy.aiState !== 'RTB') {
      enemy.aiState = 'RTB';
      enemy.stateTimer = 0;
    } else if (hpRatio < 0.42 && distPlayer < 380 && enemy.aiState !== 'RETREAT') {
      enemy.aiState = 'RETREAT';
      enemy.stateTimer = 0;
    } else if (distPlayer < 195 && (enemy.aiState === 'PURSUE' || enemy.aiState === 'ENGAGE')) {
      enemy.aiState = 'EVADE';
      enemy.stateTimer = 0;
    } else if (enemy.aiState === 'EVADE' && enemy.stateTimer > 3.2) {
      enemy.aiState = 'ENGAGE';
      enemy.stateTimer = 0;
    } else if (enemy.aiState === 'RETREAT' && distPlayer > 760) {
      enemy.aiState = 'PATROL';
      pickPatrolWaypoint();
    } else if (distPlayer < cfg.detectRange && (enemy.aiState === 'PATROL' || enemy.aiState === 'NAVIGATE')) {
      enemy.aiState = 'INVESTIGATE';
      enemy.stateTimer = 0;
    } else if (enemy.aiState === 'INVESTIGATE' && distPlayer < cfg.detectRange * 0.72) {
      enemy.aiState = 'PURSUE';
    } else if (enemy.aiState === 'PURSUE' && distPlayer < 620) {
      enemy.aiState = 'ENGAGE';
    } else if ((enemy.aiState === 'ENGAGE' || enemy.aiState === 'PURSUE') && distPlayer > cfg.detectRange * 1.45) {
      enemy.aiState = 'NAVIGATE';
      pickPatrolWaypoint();
    }

    // 2. Choose steering target position per AI state
    if (enemy.aiState === 'PATROL' || enemy.aiState === 'NAVIGATE') {
      if (enemy.pos.distanceTo(enemy.waypoint) < 85) pickPatrolWaypoint();
      desiredPos.copy(enemy.waypoint);
      enemy.speed = THREE.MathUtils.lerp(enemy.speed, 118 * cfg.speedScale, dt * 1.2);
    } else if (enemy.aiState === 'INVESTIGATE' || enemy.aiState === 'PURSUE' || enemy.aiState === 'ENGAGE') {
      desiredPos.copy(playerPos);
      enemy.speed = THREE.MathUtils.lerp(enemy.speed, (enemy.aiState === 'ENGAGE' ? 148 : 138) * cfg.speedScale, dt * 1.5);
    } else if (enemy.aiState === 'EVADE') {
      // Break hard sideways & climb slightly
      const away = enemy.pos.clone().sub(playerPos).normalize();
      desiredPos.copy(enemy.pos).addScaledVector(away, 260).add(new THREE.Vector3(Math.sin(enemy.stateTimer * 2) * 190, 65, 0));
      enemy.speed = THREE.MathUtils.lerp(enemy.speed, 162 * cfg.speedScale, dt * 2.0);
    } else if (enemy.aiState === 'RETREAT') {
      const away = enemy.pos.clone().sub(playerPos).normalize();
      desiredPos.copy(enemy.pos).addScaledVector(away, 500);
      enemy.speed = THREE.MathUtils.lerp(enemy.speed, 168 * cfg.speedScale, dt * 2.0);
    } else if (enemy.aiState === 'RTB') {
      desiredPos.copy(enemy.homePos);
      enemy.speed = THREE.MathUtils.lerp(enemy.speed, 128 * cfg.speedScale, dt * 1.5);
    }

    // 3. Look-ahead terrain collision avoidance (no flying into mountains!)
    const lookX = enemy.pos.x + Math.sin(enemy.heading) * 115;
    const lookZ = enemy.pos.z + Math.cos(enemy.heading) * 115;
    const terrAhead = Math.max(
      biomeHasOcean ? WORLD_CONFIG.seaLevel : -100,
      getTerrainHeight(lookX, lookZ),
      getTerrainHeight(enemy.pos.x, enemy.pos.z)
    );
    const minSafeAlt = terrAhead + 65;
    if (desiredPos.y < minSafeAlt) desiredPos.y = minSafeAlt + 45;
    if (enemy.pos.y < minSafeAlt) desiredPos.y = Math.max(desiredPos.y, minSafeAlt + 95);

    // 4. Smooth limited yaw & pitch toward desiredPos (realistic turning arc)
    const dir = desiredPos.clone().sub(enemy.pos);
    const targetHeading = Math.atan2(dir.x, dir.z);
    let dYaw = targetHeading - enemy.heading;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;

    const maxTurn = cfg.turnRate * dt;
    const appliedYaw = THREE.MathUtils.clamp(dYaw, -maxTurn, maxTurn);
    enemy.heading += appliedYaw;

    const horiz = Math.max(1, Math.hypot(dir.x, dir.z));
    const targetPitch = THREE.MathUtils.clamp(Math.atan2(dir.y, horiz), -0.58, 0.58);
    enemy.pitch = THREE.MathUtils.lerp(enemy.pitch, targetPitch, Math.min(1, dt * 2.2));
    enemy.roll = THREE.MathUtils.lerp(enemy.roll, THREE.MathUtils.clamp(-dYaw * 1.4, -0.95, 0.95), Math.min(1, dt * 3.5));

    // Integrate flight path
    const cosP = Math.cos(enemy.pitch);
    enemy.pos.x += Math.sin(enemy.heading) * cosP * enemy.speed * dt;
    enemy.pos.y += Math.sin(enemy.pitch) * enemy.speed * dt;
    enemy.pos.z += Math.cos(enemy.heading) * cosP * enemy.speed * dt;

    // Hard safety floor
    const floorHere = Math.max(biomeHasOcean ? WORLD_CONFIG.seaLevel : -100, getTerrainHeight(enemy.pos.x, enemy.pos.z)) + 28;
    if (enemy.pos.y < floorHere) enemy.pos.y = floorHere;

    enemy.mesh.position.copy(enemy.pos);
    enemy.mesh.rotation.order = 'YXZ';
    enemy.mesh.rotation.set(-enemy.pitch, enemy.heading + Math.PI, enemy.roll);

    // 5. Weapons fire check during ENGAGE state when aligned with player
    enemy.fireCooldown -= dt;
    if (enemy.aiState === 'ENGAGE' && enemy.fireCooldown <= 0 && distPlayer > 180 && distPlayer < 920) {
      if (Math.abs(dYaw) < 0.42) {
        enemy.fireCooldown = cfg.fireCooldown * (0.8 + Math.random() * 0.45);
        if (onFireMissile) onFireMissile(enemy, cfg.missileSpeed);
      }
    }
  };
}
