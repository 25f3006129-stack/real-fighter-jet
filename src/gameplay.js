import * as THREE from 'three';
import { getTerrainHeight, getActiveBiome, isAirbaseZone, isCityZone } from './world/biomes.js';
import { createEnemyAI } from './ai/EnemyAI.js';

// Combat & Target Manager powered by real 8-state EnemyAI, hit confirmation,
// missile lock tracking, target cycling (TAB), and terrain-accurate radar placement!

export function createCombatSystem(scene, particles, audio, onToast) {
  const enemies = [];
  const bullets = [];
  const missiles = [];
  const enemyMissiles = [];

  const droneHullMat = new THREE.MeshStandardMaterial({
    color: 0x363d48,
    metalness: 0.78,
    roughness: 0.34
  });
  const droneAccentMat = new THREE.MeshStandardMaterial({
    color: 0xb9322c,
    metalness: 0.4,
    roughness: 0.45
  });
  const droneGlowMat = new THREE.MeshBasicMaterial({ color: 0xff3b2c });
  const radarMat = new THREE.MeshStandardMaterial({ color: 0x8e98a4, metalness: 0.65, roughness: 0.42 });

  const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const tracerGeo = new THREE.BoxGeometry(0.32, 0.32, 10.5);
  const missileMat = new THREE.MeshStandardMaterial({ color: 0xe6e8eb, metalness: 0.45, roughness: 0.38 });
  const missileGeo = new THREE.CylinderGeometry(0.18, 0.22, 3.8, 8);
  missileGeo.rotateX(Math.PI / 2);

  function buildEnemyFighterMesh() {
    const g = new THREE.Group();
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.15, 7.6, 8), droneHullMat);
    nose.rotation.x = Math.PI / 2;
    nose.scale.set(1.2, 0.65, 1.0);
    nose.position.z = 3.2;
    g.add(nose);

    const fuse = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.15, 7.2), droneHullMat);
    g.add(fuse);

    const wings = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.28, 3.4), droneHullMat);
    wings.position.z = -0.5;
    g.add(wings);

    const tipL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.32, 3.4), droneAccentMat);
    tipL.position.set(-6.2, 0, -0.5);
    g.add(tipL);
    const tipR = tipL.clone();
    tipR.position.x = 6.2;
    g.add(tipR);

    for (const sx of [-1.2, 1.2]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.8, 2.2), droneAccentMat);
      fin.position.set(sx, 1.3, -2.8);
      fin.rotation.z = sx > 0 ? -0.36 : 0.36;
      g.add(fin);
    }

    const exhaust = new THREE.Mesh(new THREE.SphereGeometry(0.72, 8, 8), droneGlowMat);
    exhaust.position.set(0, 0.05, -4.0);
    g.add(exhaust);

    return g;
  }

  function buildRadarMesh() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 7.2, 8, 8), radarMat);
    base.position.y = 4;
    g.add(base);
    const dish = new THREE.Mesh(new THREE.BoxGeometry(13.5, 3.8, 1.4), radarMat);
    dish.position.y = 11.5;
    g.userData.dish = dish;
    g.add(dish);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 8), droneGlowMat);
    beacon.position.y = 14.5;
    g.add(beacon);
    return g;
  }

  function clearAll() {
    enemies.forEach((e) => scene.remove(e.mesh));
    bullets.forEach((b) => scene.remove(b.mesh));
    missiles.forEach((m) => scene.remove(m.mesh));
    enemyMissiles.forEach((m) => scene.remove(m.mesh));
    enemies.length = 0;
    bullets.length = 0;
    missiles.length = 0;
    enemyMissiles.length = 0;
  }

  function spawnMissionTargets({ fighterCount = 0, radarCount = 0, difficulty = 'normal' }) {
    clearAll();
    const biome = getActiveBiome();
    const ab = biome.airbase;
    const home = new THREE.Vector3(ab.x, ab.y, ab.z);

    for (let i = 0; i < fighterCount; i++) {
      const a = (i / Math.max(1, fighterCount)) * Math.PI * 1.4 - Math.PI * 0.7;
      const dist = 520 + (i % 3) * 190;
      const x = Math.sin(a) * dist;
      const z = -120 - Math.cos(a) * dist * 0.55;
      const tH = Math.max(biome.hasOcean ? 0 : -100, getTerrainHeight(x, z));
      const y = Math.max(175 + (i % 3) * 55, tH + 95);

      const mesh = buildEnemyFighterMesh();
      mesh.position.set(x, y, z);
      scene.add(mesh);

      const hpMax = difficulty === 'hard' ? 85 : difficulty === 'easy' ? 40 : 60;
      const enemy = {
        id: `F-${i + 1}`,
        kind: 'BANDIT',
        mesh,
        hp: hpMax,
        maxHp: hpMax,
        pos: new THREE.Vector3(x, y, z),
        hitRadius: 17,
        score: 300,
        stepAI: null
      };
      enemy.stepAI = createEnemyAI(enemy, difficulty, home);
      enemies.push(enemy);
    }

    let placed = 0;
    for (let tries = 0; tries < 280 && placed < radarCount; tries++) {
      const rx = (Math.random() - 0.5) * 900;
      const rz = -580 + Math.random() * 520;
      if (isAirbaseZone(rx, rz, 60) || isCityZone(rx, rz)) continue;
      const rh = getTerrainHeight(rx, rz);
      if (biome.hasOcean && rh < 14) continue;
      const mesh = buildRadarMesh();
      mesh.position.set(rx, rh - 1.2, rz);
      scene.add(mesh);
      enemies.push({
        id: `R-${placed + 1}`,
        kind: 'RADAR',
        mesh,
        hp: 50,
        maxHp: 50,
        pos: new THREE.Vector3(rx, rh + 6, rz),
        hitRadius: 21,
        score: 250,
        aiState: 'STATIC',
        stepAI: null
      });
      placed++;
    }
  }

  function fireCannon(jetPos, jetQuat, jetVel) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(jetQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(jetQuat);
    const muzzlePos = jetPos.clone().addScaledVector(fwd, 9.5).addScaledVector(right, 0.85);
    const mesh = new THREE.Mesh(tracerGeo, tracerMat);
    mesh.position.copy(muzzlePos);
    mesh.quaternion.copy(jetQuat);
    scene.add(mesh);

    const spread = new THREE.Vector3((Math.random() - 0.5) * 0.015, (Math.random() - 0.5) * 0.015, 0).applyQuaternion(jetQuat);
    const vel = jetVel.clone().addScaledVector(fwd.clone().add(spread).normalize(), 640);
    bullets.push({ mesh, pos: muzzlePos, vel, life: 1.6 });
    particles.spawnMuzzleFlash(muzzlePos.x, muzzlePos.y, muzzlePos.z);
    audio.playCannon();
  }

  function fireMissile(jetPos, jetQuat, jetVel, targetEnemy) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(jetQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(jetQuat);
    const startPos = jetPos.clone().addScaledVector(right, (Math.random() > 0.5 ? 1 : -1) * 5.0).addScaledVector(fwd, 2.0);
    startPos.y -= 1.2;
    const mesh = new THREE.Mesh(missileGeo, missileMat);
    mesh.position.copy(startPos);
    mesh.quaternion.copy(jetQuat);
    scene.add(mesh);

    const vel = jetVel.clone().addScaledVector(fwd, 220);
    missiles.push({ mesh, pos: startPos, vel, target: targetEnemy, life: 7.5, speed: 375 });
    audio.playMissile();
    onToast(targetEnemy ? `FOX-2 // ${targetEnemy.id}` : 'MISSILE LAUNCH');
  }

  function spawnEnemyMissile(enemy, missileSpeed, playerPos) {
    const mesh = new THREE.Mesh(missileGeo, droneGlowMat);
    mesh.position.copy(enemy.pos);
    scene.add(mesh);
    const dir = playerPos.clone().sub(enemy.pos).normalize();
    enemyMissiles.push({ mesh, pos: enemy.pos.clone(), vel: dir.multiplyScalar(missileSpeed), speed: missileSpeed, life: 5.2 });
  }

  function destroyEnemy(index, jetPos, onScore) {
    const e = enemies[index];
    particles.spawnExplosion(e.pos.x, e.pos.y, e.pos.z, e.kind === 'RADAR' ? 1.35 : 1.25);
    audio.playExplosion(e.pos.distanceTo(jetPos));
    scene.remove(e.mesh);
    enemies.splice(index, 1);
    onScore(e.score, e.kind, e.id);
  }

  function update(dt, jetPos, airbrakeActive, onScore, onDamage, onHitConfirm) {
    const biome = getActiveBiome();

    for (const e of enemies) {
      if (e.stepAI) {
        e.stepAI(dt, jetPos, biome.hasOcean, (shooter, spd) => spawnEnemyMissile(shooter, spd, jetPos));
        if (Math.random() < 0.25) particles.spawnContrail(e.pos.x, e.pos.y, e.pos.z, 0.35);
      } else if (e.kind === 'RADAR' && e.mesh.userData.dish) {
        e.mesh.userData.dish.rotation.y += dt * 1.5;
      }
    }

    // Player bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      let hit = false;
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        if (b.pos.distanceTo(e.pos) < e.hitRadius) {
          e.hp -= 18;
          particles.spawnImpactSparks(b.pos.x, b.pos.y, b.pos.z, 9);
          if (onHitConfirm) onHitConfirm();
          if (e.hp <= 0) destroyEnemy(j, jetPos, onScore);
          hit = true;
          break;
        }
      }
      const gY = Math.max(biome.hasOcean ? 0 : -100, getTerrainHeight(b.pos.x, b.pos.z));
      if (hit || b.life <= 0 || b.pos.y < gY) {
        scene.remove(b.mesh);
        bullets.splice(i, 1);
      }
    }

    // Player missiles
    for (let i = missiles.length - 1; i >= 0; i--) {
      const m = missiles[i];
      m.life -= dt;
      if (m.target && enemies.includes(m.target)) {
        const desired = m.target.pos.clone().sub(m.pos).normalize().multiplyScalar(m.speed);
        m.vel.lerp(desired, Math.min(1, dt * 6.0));
      }
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(m.pos.clone().add(m.vel));
      particles.spawnMissileTrail(m.pos.x, m.pos.y, m.pos.z, m.vel.x, m.vel.y, m.vel.z);

      let hit = false;
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        if (m.pos.distanceTo(e.pos) < e.hitRadius + 10) {
          destroyEnemy(j, jetPos, onScore);
          if (onHitConfirm) onHitConfirm();
          hit = true;
          break;
        }
      }
      const gY = Math.max(biome.hasOcean ? 0 : -100, getTerrainHeight(m.pos.x, m.pos.z));
      if (hit || m.life <= 0 || m.pos.y < gY) {
        if (!hit && m.pos.y < gY) particles.spawnExplosion(m.pos.x, gY, m.pos.z, 0.75);
        scene.remove(m.mesh);
        missiles.splice(i, 1);
      }
    }

    // Incoming enemy missiles (high-G turn or airbrake decoys slightly)
    for (let i = enemyMissiles.length - 1; i >= 0; i--) {
      const m = enemyMissiles[i];
      m.life -= dt;
      const turnRate = airbrakeActive ? 0.9 : 2.1;
      const desired = jetPos.clone().sub(m.pos).normalize().multiplyScalar(m.speed);
      m.vel.lerp(desired, Math.min(1, dt * turnRate));
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(m.pos.clone().add(m.vel));
      particles.spawnMissileTrail(m.pos.x, m.pos.y, m.pos.z, m.vel.x, m.vel.y, m.vel.z);

      if (m.pos.distanceTo(jetPos) < 12) {
        particles.spawnExplosion(m.pos.x, m.pos.y, m.pos.z, 0.8);
        onDamage(20);
        scene.remove(m.mesh);
        enemyMissiles.splice(i, 1);
      } else if (m.life <= 0 || m.pos.y < Math.max(biome.hasOcean ? 0 : -100, getTerrainHeight(m.pos.x, m.pos.z))) {
        scene.remove(m.mesh);
        enemyMissiles.splice(i, 1);
      }
    }
  }

  return {
    enemies,
    enemyMissiles,
    clearAll,
    spawnMissionTargets,
    fireCannon,
    fireMissile,
    update
  };
}
