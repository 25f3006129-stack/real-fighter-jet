import * as THREE from 'three';
import { getTerrainHeight, isCityZone } from './config.js';

// Combat & target manager: enemy drone fighters, coastal gunboats, canyon radar sites, cannon tracers, homing missiles

export function createCombatSystem(scene, particles, audio, onToast) {
  const enemies = [];
  const bullets = [];
  const missiles = [];
  const enemyMissiles = [];

  const droneHullMat = new THREE.MeshStandardMaterial({
    color: 0x2c323b,
    metalness: 0.78,
    roughness: 0.34
  });
  const droneGlowMat = new THREE.MeshBasicMaterial({ color: 0xff3b2c });
  const gunboatMat = new THREE.MeshStandardMaterial({ color: 0x3b4550, metalness: 0.55, roughness: 0.45 });
  const radarMat = new THREE.MeshStandardMaterial({ color: 0x8d969e, metalness: 0.65, roughness: 0.42 });

  const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const tracerGeo = new THREE.BoxGeometry(0.28, 0.28, 9.5);

  const missileMat = new THREE.MeshStandardMaterial({ color: 0xe6e8eb, metalness: 0.45, roughness: 0.38 });
  const missileGeo = new THREE.CylinderGeometry(0.18, 0.22, 3.8, 8);
  missileGeo.rotateX(Math.PI / 2);

  function buildDroneMesh() {
    const g = new THREE.Group();
    // Sleek UCAV stealth flying-wing delta
    const body = new THREE.Mesh(new THREE.ConeGeometry(4.2, 11.5, 4), droneHullMat);
    body.rotation.x = -Math.PI / 2;
    body.scale.set(1.65, 1.0, 0.24);
    g.add(body);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.35, 3.8), droneHullMat);
    wing.position.z = 1.8;
    g.add(wing);

    const engine = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8), droneGlowMat);
    engine.position.set(0, 0.1, 5.4);
    g.add(engine);

    return g;
  }

  function buildGunboatMesh() {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(9.5, 4.8, 34), gunboatMat);
    hull.position.y = 1.8;
    g.add(hull);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(6.8, 6.2, 10), gunboatMat);
    bridge.position.set(0, 6.2, -3);
    g.add(bridge);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.45, 9, 6), radarMat);
    mast.position.set(0, 13.0, -3);
    g.add(mast);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 8), droneGlowMat);
    beacon.position.set(0, 17.5, -3);
    g.add(beacon);
    return g;
  }

  function buildRadarMesh() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 7.2, 8, 8), radarMat);
    base.position.y = 4;
    g.add(base);
    const dish = new THREE.Mesh(new THREE.BoxGeometry(13, 3.5, 1.2), radarMat);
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

  function spawnWave(wave) {
    const droneCount = Math.min(8, 3 + wave);
    const boatCount = Math.min(4, 1 + Math.floor(wave / 1.5));
    const radarCount = 2;

    for (let i = 0; i < droneCount; i++) {
      const angle = (i / droneCount) * Math.PI * 2;
      const radius = 340 + (i % 3) * 140;
      const alt = 145 + (i % 4) * 58;
      const mesh = buildDroneMesh();
      scene.add(mesh);
      enemies.push({
        id: Math.random().toString(36).slice(2, 8),
        kind: 'DRONE',
        mesh,
        hp: 45 + wave * 8,
        maxHp: 45 + wave * 8,
        pos: new THREE.Vector3(Math.cos(angle) * radius + 120, alt, Math.sin(angle) * radius - 140),
        orbitCenter: new THREE.Vector3(110 + (Math.random() - 0.5) * 260, alt, -120 + (Math.random() - 0.5) * 280),
        orbitRadius: 210 + Math.random() * 190,
        orbitAngle: angle,
        orbitSpeed: (0.28 + Math.random() * 0.18) * (i % 2 === 0 ? 1 : -1),
        hitRadius: 15,
        score: 250,
        fireCooldown: 5 + Math.random() * 6
      });
    }

    for (let i = 0; i < boatCount; i++) {
      const bx = 40 + i * 115;
      const bz = -30 + (i % 2 === 0 ? 140 : 290);
      const mesh = buildGunboatMesh();
      mesh.position.set(bx, 0, bz);
      scene.add(mesh);
      enemies.push({
        id: Math.random().toString(36).slice(2, 8),
        kind: 'CORVETTE',
        mesh,
        hp: 75,
        maxHp: 75,
        pos: new THREE.Vector3(bx, 4, bz),
        speed: 10 + i * 2,
        dir: i % 2 === 0 ? 1 : -1,
        hitRadius: 22,
        score: 350,
        fireCooldown: 99
      });
    }

    // Place coastal radar stations atop scenic canyon ledges overlooking the bay
    let placed = 0;
    for (let tries = 0; tries < 200 && placed < radarCount; tries++) {
      const rx = 280 + Math.random() * 440;
      const rz = -580 + Math.random() * 620;
      if (isCityZone(rx, rz)) continue;
      const rh = getTerrainHeight(rx, rz);
      if (rh < 65 || rh > 195) continue;
      const mesh = buildRadarMesh();
      mesh.position.set(rx, rh - 1.5, rz);
      scene.add(mesh);
      enemies.push({
        id: Math.random().toString(36).slice(2, 8),
        kind: 'RADAR',
        mesh,
        hp: 55,
        maxHp: 55,
        pos: new THREE.Vector3(rx, rh + 6, rz),
        hitRadius: 19,
        score: 300,
        fireCooldown: 99
      });
      placed++;
    }

    if (wave > 1) onToast(`WAVE 0${wave} INBOUND`);
  }

  function fireCannon(jetPos, jetQuat, jetVel) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(jetQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(jetQuat);
    const muzzlePos = jetPos.clone().addScaledVector(fwd, 9.5).addScaledVector(right, 0.85);

    const mesh = new THREE.Mesh(tracerGeo, tracerMat);
    mesh.position.copy(muzzlePos);
    mesh.quaternion.copy(jetQuat);
    scene.add(mesh);

    const spread = new THREE.Vector3((Math.random() - 0.5) * 0.016, (Math.random() - 0.5) * 0.016, 0).applyQuaternion(jetQuat);
    const vel = jetVel.clone().addScaledVector(fwd.clone().add(spread).normalize(), 640);

    bullets.push({ mesh, pos: muzzlePos, vel, life: 1.65 });
    particles.spawnMuzzleFlash(muzzlePos.x, muzzlePos.y, muzzlePos.z);
    audio.playCannonPulse();
  }

  function fireMissile(jetPos, jetQuat, jetVel, targetEnemy) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(jetQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(jetQuat);
    const side = Math.random() > 0.5 ? 1 : -1;
    const startPos = jetPos.clone().addScaledVector(right, side * 5.2).addScaledVector(fwd, 2.0);
    startPos.y -= 1.2;

    const mesh = new THREE.Mesh(missileGeo, missileMat);
    mesh.position.copy(startPos);
    mesh.quaternion.copy(jetQuat);
    scene.add(mesh);

    const vel = jetVel.clone().addScaledVector(fwd, 220);
    missiles.push({ mesh, pos: startPos, vel, target: targetEnemy, life: 7.5, speed: 365 });
    audio.playMissileLaunch();
    onToast(targetEnemy ? `FOX-2 // ${targetEnemy.kind}` : 'MISSILE AWAY');
  }

  function findBestLockTarget(jetPos, jetFwd) {
    let best = null;
    let bestScore = -1;
    const toE = new THREE.Vector3();
    for (const e of enemies) {
      toE.subVectors(e.pos, jetPos);
      const dist = toE.length();
      if (dist > 1450) continue;
      toE.normalize();
      const align = jetFwd.dot(toE);
      if (align < 0.72) continue;
      const sc = align * 2.0 - dist / 1800;
      if (sc > bestScore) {
        bestScore = sc;
        best = e;
      }
    }
    return best;
  }

  function destroyEnemy(index, jetPos, onScore) {
    const e = enemies[index];
    particles.spawnExplosion(e.pos.x, e.pos.y, e.pos.z, e.kind === 'CORVETTE' ? 1.55 : 1.15);
    audio.playExplosion(e.pos.distanceTo(jetPos));
    scene.remove(e.mesh);
    enemies.splice(index, 1);
    onScore(e.score, e.kind);
  }

  function update(dt, time, jetPos, jetQuat, flaresActive, onScore, onDamage) {
    // Update enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.kind === 'DRONE') {
        const prev = e.pos.clone();
        e.orbitAngle += e.orbitSpeed * dt;
        e.pos.set(
          e.orbitCenter.x + Math.cos(e.orbitAngle) * e.orbitRadius,
          e.orbitCenter.y + Math.sin(time * 0.7 + e.orbitAngle * 2.0) * 26,
          e.orbitCenter.z + Math.sin(e.orbitAngle) * e.orbitRadius
        );
        e.mesh.position.copy(e.pos);
        const dir = e.pos.clone().sub(prev);
        if (dir.lengthSq() > 0.001) {
          const look = e.pos.clone().add(dir);
          e.mesh.lookAt(look);
          e.mesh.rotateY(Math.PI);
          e.mesh.rotateZ(e.orbitSpeed > 0 ? -0.45 : 0.45);
        }
        // Subtle drone contrail
        if (Math.random() < 0.35) {
          particles.spawnContrail(e.pos.x, e.pos.y, e.pos.z, 0.55);
        }
      } else if (e.kind === 'CORVETTE') {
        e.pos.z += e.speed * e.dir * dt;
        if (e.pos.z > 380 || e.pos.z < -120) e.dir *= -1;
        e.mesh.position.set(e.pos.x, Math.sin(time * 1.6 + i) * 0.8, e.pos.z);
        e.mesh.rotation.z = Math.sin(time * 1.2 + i) * 0.04;
      } else if (e.kind === 'RADAR' && e.mesh.userData.dish) {
        e.mesh.userData.dish.rotation.y += dt * 1.6;
      }

      // Occasional enemy missile threat from drone fighters in combat mode
      if (e.kind === 'DRONE' && e.pos.distanceTo(jetPos) < 920) {
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = 11 + Math.random() * 8;
          const m = new THREE.Mesh(missileGeo, droneGlowMat);
          m.position.copy(e.pos);
          scene.add(m);
          const dirToJet = jetPos.clone().sub(e.pos).normalize();
          enemyMissiles.push({ mesh: m, pos: e.pos.clone(), vel: dirToJet.multiplyScalar(195), life: 4.5 });
        }
      }
    }

    // Update cannon bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);

      let hit = false;
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        if (b.pos.distanceTo(e.pos) < e.hitRadius) {
          e.hp -= 16;
          particles.spawnImpactSparks(b.pos.x, b.pos.y, b.pos.z, 8);
          if (e.hp <= 0) destroyEnemy(j, jetPos, onScore);
          hit = true;
          break;
        }
      }

      if (hit || b.life <= 0 || b.pos.y < 0) {
        if (b.pos.y < 0 && !hit) particles.spawnContrail(b.pos.x, 1.5, b.pos.z, 0.7);
        scene.remove(b.mesh);
        bullets.splice(i, 1);
      }
    }

    // Update player homing missiles
    for (let i = missiles.length - 1; i >= 0; i--) {
      const m = missiles[i];
      m.life -= dt;
      if (m.target && enemies.includes(m.target)) {
        const desired = m.target.pos.clone().sub(m.pos).normalize().multiplyScalar(m.speed);
        m.vel.lerp(desired, Math.min(1, dt * 6.2));
      } else {
        m.vel.normalize().multiplyScalar(m.speed);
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
          hit = true;
          break;
        }
      }

      const ground = getTerrainHeight(m.pos.x, m.pos.z);
      if (hit || m.life <= 0 || m.pos.y < Math.max(0, ground)) {
        if (!hit && m.pos.y < Math.max(0, ground)) {
          particles.spawnExplosion(m.pos.x, Math.max(2, ground), m.pos.z, 0.8);
        }
        scene.remove(m.mesh);
        missiles.splice(i, 1);
      }
    }

    // Update enemy missiles (decoys with flares!)
    for (let i = enemyMissiles.length - 1; i >= 0; i--) {
      const m = enemyMissiles[i];
      m.life -= dt;
      if (!flaresActive) {
        const desired = jetPos.clone().sub(m.pos).normalize().multiplyScalar(190);
        m.vel.lerp(desired, Math.min(1, dt * 2.1));
      }
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      particles.spawnMissileTrail(m.pos.x, m.pos.y, m.pos.z, m.vel.x, m.vel.y, m.vel.z);

      if (m.pos.distanceTo(jetPos) < 12) {
        particles.spawnExplosion(m.pos.x, m.pos.y, m.pos.z, 0.7);
        onDamage(22);
        scene.remove(m.mesh);
        enemyMissiles.splice(i, 1);
      } else if (m.life <= 0 || m.pos.y < 0) {
        scene.remove(m.mesh);
        enemyMissiles.splice(i, 1);
      }
    }
  }

  return {
    enemies,
    clearAll,
    spawnWave,
    fireCannon,
    fireMissile,
    findBestLockTarget,
    update
  };
}
