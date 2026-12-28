import * as THREE from 'three';
import { getTerrainHeight, WORLD_CONFIG } from '../world/biomes.js';

// 6 full camera perspectives with smooth interpolation, terrain collision avoidance,
// adjustable FOV, speed-sensitive effects, controlled camera shake, and free-look mouse orbit!

export const CAMERA_MODES = ['CHASE', 'COCKPIT', 'HUD', 'CINEMATIC', 'FREELOOK', 'FLYBY'];

export function createCameraManager(camera) {
  let modeIdx = 0;
  let baseFov = 62;
  let freeYaw = 0;
  let freePitch = 0.08;
  let flybyAnchor = new THREE.Vector3();
  let flybyTimer = 0;

  const smoothPos = new THREE.Vector3(0, 30, 500);
  const smoothLook = new THREE.Vector3(0, 15, 400);
  const smoothUp = new THREE.Vector3(0, 1, 0);
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const jetUp = new THREE.Vector3();
  const jetRight = new THREE.Vector3();

  function setMode(idxOrName) {
    if (typeof idxOrName === 'string') {
      const found = CAMERA_MODES.indexOf(idxOrName.toUpperCase());
      if (found >= 0) modeIdx = found;
    } else {
      modeIdx = ((idxOrName % CAMERA_MODES.length) + CAMERA_MODES.length) % CAMERA_MODES.length;
    }
    if (CAMERA_MODES[modeIdx] === 'FLYBY') {
      flybyTimer = 999; // force re-anchor immediately
    }
    return CAMERA_MODES[modeIdx];
  }

  function cycle() {
    return setMode(modeIdx + 1);
  }

  function addFreeLook(dx, dy) {
    freeYaw -= dx * 0.0045;
    freePitch = THREE.MathUtils.clamp(freePitch + dy * 0.0038, -0.55, 1.15);
  }

  function setBaseFov(v) {
    baseFov = THREE.MathUtils.clamp(v, 45, 90);
  }

  function resetSnap(jetPos, jetFwd) {
    smoothPos.copy(jetPos).addScaledVector(jetFwd, -26).add(new THREE.Vector3(0, 8, 0));
    smoothLook.copy(jetPos).addScaledVector(jetFwd, 30);
    camera.position.copy(smoothPos);
    camera.lookAt(smoothLook);
  }

  function avoidTerrain(p, hasOcean) {
    const tH = getTerrainHeight(p.x, p.z);
    const floor = (hasOcean ? Math.max(WORLD_CONFIG.seaLevel, tH) : tH) + 3.2;
    if (p.y < floor) p.y = floor;
  }

  function update(dt, time, jetPos, jetQuat, jetFwd, state, isTitle, hasOcean, jetVisual) {
    const mode = isTitle ? 'TITLE' : CAMERA_MODES[modeIdx];
    jetUp.set(0, 1, 0).applyQuaternion(jetQuat);
    jetRight.set(1, 0, 0).applyQuaternion(jetQuat);

    // Always show aircraft except in clean forward HUD camera
    if (jetVisual) jetVisual.visible = mode !== 'HUD';

    if (mode === 'TITLE') {
      const sweep = Math.sin(time * 0.22) * 0.45;
      desiredPos.copy(jetPos)
        .addScaledVector(jetFwd, -22)
        .addScaledVector(jetRight, 11 + sweep * 12)
        .addScaledVector(worldUp, 5.2 + Math.cos(time * 0.3) * 1.4);
      desiredLook.copy(jetPos).addScaledVector(jetFwd, 12);
      avoidTerrain(desiredPos, hasOcean);
      smoothPos.lerp(desiredPos, Math.min(1, dt * 4));
      smoothLook.lerp(desiredLook, Math.min(1, dt * 5));
      camera.position.copy(smoothPos);
      camera.up.lerp(worldUp, Math.min(1, dt * 5));
      camera.lookAt(smoothLook);
      return mode;
    }

    if (mode === 'COCKPIT') {
      desiredPos.copy(jetPos).addScaledVector(jetFwd, 3.88).addScaledVector(jetUp, 1.38);
      const lookDir = jetFwd.clone();
      if (Math.abs(freeYaw) > 0.001 || Math.abs(freePitch) > 0.001) {
        lookDir.applyAxisAngle(jetUp, freeYaw * 0.45);
      }
      desiredLook.copy(desiredPos).addScaledVector(lookDir, 150);
      camera.position.copy(desiredPos);
      camera.up.copy(jetUp);
      camera.lookAt(desiredLook);
    } else if (mode === 'HUD') {
      desiredPos.copy(jetPos).addScaledVector(jetFwd, 7.6).addScaledVector(jetUp, 1.1);
      desiredLook.copy(desiredPos).addScaledVector(jetFwd, 180);
      camera.position.copy(desiredPos);
      camera.up.copy(jetUp);
      camera.lookAt(desiredLook);
    } else if (mode === 'CINEMATIC') {
      const a = time * 0.34;
      desiredPos.copy(jetPos)
        .addScaledVector(jetFwd, Math.sin(a) * 12.5 - 6.5)
        .addScaledVector(jetRight, Math.cos(a) * 14.5)
        .addScaledVector(worldUp, 3.8 + Math.sin(a * 0.7) * 2.2);
      avoidTerrain(desiredPos, hasOcean);
      smoothPos.lerp(desiredPos, Math.min(1, dt * 6));
      camera.position.copy(smoothPos);
      camera.up.lerp(worldUp, Math.min(1, dt * 4));
      camera.lookAt(jetPos);
    } else if (mode === 'FREELOOK') {
      const dist = 24;
      const ox = Math.sin(freeYaw) * Math.cos(freePitch) * dist;
      const oy = Math.sin(freePitch) * dist + 2.5;
      const oz = Math.cos(freeYaw) * Math.cos(freePitch) * dist;
      desiredPos.copy(jetPos).add(new THREE.Vector3(ox, oy, oz));
      avoidTerrain(desiredPos, hasOcean);
      smoothPos.lerp(desiredPos, Math.min(1, dt * 10));
      camera.position.copy(smoothPos);
      camera.up.lerp(worldUp, Math.min(1, dt * 6));
      camera.lookAt(jetPos);
    } else if (mode === 'FLYBY') {
      flybyTimer += dt;
      if (flybyTimer > 5.5 || flybyAnchor.distanceTo(jetPos) > 480) {
        flybyTimer = 0;
        flybyAnchor.copy(jetPos)
          .addScaledVector(jetFwd, Math.max(95, state.airspeed * 2.2))
          .addScaledVector(jetRight, 34)
          .addScaledVector(worldUp, 8);
        avoidTerrain(flybyAnchor, hasOcean);
      }
      camera.position.copy(flybyAnchor);
      camera.up.copy(worldUp);
      camera.lookAt(jetPos);
    } else {
      // Default CHASE camera
      const dist = 23 + Math.min(8, state.mach * 5.2);
      const shakeAmt = state.onGround
        ? (state.airspeed > 22 ? 0.08 : 0)
        : Math.max(0, (state.afterburner ? 0.16 : 0) + Math.max(0, state.gLoad - 3.5) * 0.045);

      desiredPos.copy(jetPos)
        .addScaledVector(jetFwd, -dist)
        .addScaledVector(worldUp, 5.8)
        .addScaledVector(jetUp, 1.35);

      if (shakeAmt > 0.005) {
        desiredPos.x += (Math.random() - 0.5) * shakeAmt;
        desiredPos.y += (Math.random() - 0.5) * shakeAmt;
      }
      avoidTerrain(desiredPos, hasOcean);

      desiredLook.copy(jetPos).addScaledVector(jetFwd, 42);
      smoothPos.lerp(desiredPos, Math.min(1, dt * 7.8));
      smoothLook.lerp(desiredLook, Math.min(1, dt * 10.5));
      camera.position.copy(smoothPos);
      smoothUp.lerp(jetUp.clone().lerp(worldUp, 0.72).normalize(), Math.min(1, dt * 5));
      camera.up.copy(smoothUp);
      camera.lookAt(smoothLook);
    }

    // Speed-sensitive FOV rush (subtle, non-disorienting)
    const targetFov = baseFov + Math.max(0, (state.mach - 0.65) * 14);
    if (Math.abs(camera.fov - targetFov) > 0.1) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 4.5));
      camera.updateProjectionMatrix();
    }

    return mode;
  }

  return {
    getMode: () => CAMERA_MODES[modeIdx],
    setMode,
    cycle,
    addFreeLook,
    setBaseFov,
    resetSnap,
    update
  };
}
