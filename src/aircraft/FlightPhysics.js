import * as THREE from 'three';
import { getTerrainHeight, WORLD_CONFIG } from '../world/biomes.js';

// Coherent aerodynamic flight physics engine supporting Arcade & Simulation modes,
// takeoff/landing gear contact, wheel braking, ground effect, stall behavior, air density, and reliable terrain collision.

const GRAVITY = 9.81;
const GEAR_CLEARANCE = 2.65; // height from jet origin to bottom of tires

export function createFlightPhysics(aircraftSpec) {
  let spec = aircraftSpec;
  let mode = 'arcade'; // 'arcade' | 'sim'

  const pos = new THREE.Vector3(0, 20, 420);
  const quat = new THREE.Quaternion();
  const vel = new THREE.Vector3(0, 0, 0);
  const fwd = new THREE.Vector3(0, 0, -1);
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3(1, 0, 0);
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  let throttle = 0.0;
  let afterburner = false;
  let gearDown = true;
  let gearProgress = 1.0; // 1 = extended, 0 = retracted
  let airbrake = false;
  let airbrakeProgress = 0.0;
  let canopyOpen = 1.0; // opens slightly when parked slow on runway

  let onGround = true;
  let onRunway = true;
  let airspeed = 0;
  let mach = 0;
  let aoaDeg = 0;
  let gLoad = 1.0;
  let verticalSpeed = 0;
  let altitudeAGL = 0;
  let isStalling = false;
  let overspeed = false;

  let pitchRate = 0;
  let rollRate = 0;
  let yawRate = 0;

  let prevY = 0;

  function setAircraft(nextSpec) {
    spec = nextSpec;
  }

  function setMode(nextMode) {
    mode = nextMode === 'sim' ? 'sim' : 'arcade';
  }

  function placeOnRunway(runwayInfo) {
    pos.set(runwayInfo.x, runwayInfo.y + GEAR_CLEARANCE, runwayInfo.z + runwayInfo.halfLength * 0.72);
    quat.setFromEuler(new THREE.Euler(0, 0, 0, 'YXZ')); // Facing North (-Z) down the runway
    vel.set(0, 0, 0);
    throttle = 0.0;
    afterburner = false;
    gearDown = true;
    gearProgress = 1.0;
    airbrake = false;
    airbrakeProgress = 0.0;
    canopyOpen = 1.0;
    onGround = true;
    onRunway = true;
    airspeed = 0;
    mach = 0;
    aoaDeg = 0;
    gLoad = 1.0;
    verticalSpeed = 0;
    pitchRate = rollRate = yawRate = 0;
    prevY = pos.y;
    isStalling = false;
    overspeed = false;
  }

  function placeAirborne(x, y, z, headingRad = 0, speedMs = 155) {
    pos.set(x, y, z);
    quat.setFromEuler(new THREE.Euler(0, headingRad, 0, 'YXZ'));
    fwd.set(0, 0, -1).applyQuaternion(quat);
    vel.copy(fwd).multiplyScalar(speedMs);
    throttle = 0.72;
    afterburner = false;
    gearDown = false;
    gearProgress = 0.0;
    airbrake = false;
    airbrakeProgress = 0.0;
    canopyOpen = 0.0;
    onGround = false;
    onRunway = false;
    airspeed = speedMs;
    pitchRate = rollRate = yawRate = 0;
    prevY = pos.y;
    isStalling = false;
    overspeed = false;
  }

  // Returns { crashed, landedClean, hardLanding, terrainHit }
  function step(dt, input, runwayInfo, biomeHasOcean) {
    const p = spec.physics;
    const result = { crashed: false, landedClean: false, hardLanding: false, terrainHit: false, touchedRunway: false };

    // Smooth mechanical actuator animations
    gearProgress = THREE.MathUtils.lerp(gearProgress, gearDown ? 1.0 : 0.0, Math.min(1, dt * 2.2));
    airbrakeProgress = THREE.MathUtils.lerp(airbrakeProgress, airbrake ? 1.0 : 0.0, Math.min(1, dt * 4.5));
    const targetCanopy = onGround && airspeed < 12 ? 1.0 : 0.0;
    canopyOpen = THREE.MathUtils.lerp(canopyOpen, targetCanopy, Math.min(1, dt * 1.8));

    // Throttle & Afterburner input
    if (input.throttleDelta !== 0) {
      throttle = THREE.MathUtils.clamp(throttle + input.throttleDelta * dt * 0.58, 0.0, 1.0);
    }
    if (input.afterburnerToggle) {
      afterburner = throttle > 0.68 ? !afterburner : false;
    }
    if (throttle < 0.65) afterburner = false;

    // Local axes
    fwd.set(0, 0, -1).applyQuaternion(quat);
    up.set(0, 1, 0).applyQuaternion(quat);
    right.set(1, 0, 0).applyQuaternion(quat);

    // Air density drops realistically with altitude (ISA troposphere curve)
    const alt = Math.max(0, pos.y);
    const rho = 1.225 * Math.pow(Math.max(0.25, 1.0 - alt * 0.0000226), 4.256);
    const speedOfSound = 340.3 - Math.min(45, alt * 0.004);

    // Check ground & runway surface underneath aircraft
    const terrH = getTerrainHeight(pos.x, pos.z);
    const surfaceY = biomeHasOcean ? Math.max(WORLD_CONFIG.seaLevel, terrH) : terrH;
    const isOverRunway =
      Math.abs(pos.x - runwayInfo.x) <= runwayInfo.halfWidth &&
      Math.abs(pos.z - runwayInfo.z) <= runwayInfo.halfLength;
    const effectiveGroundY = isOverRunway ? runwayInfo.y : surfaceY;
    altitudeAGL = Math.max(0, pos.y - effectiveGroundY);

    // Current scalar speed & Angle of Attack (AoA)
    const speed = vel.length();
    airspeed = speed;
    mach = speed / speedOfSound;
    overspeed = mach > 1.22;

    if (speed > 6.0) {
      const velDir = vel.clone().divideScalar(speed);
      const fwdDot = THREE.MathUtils.clamp(velDir.dot(fwd), -1, 1);
      const upDot = velDir.dot(up);
      aoaDeg = THREE.MathUtils.radToDeg(Math.atan2(-upDot, Math.max(0.001, fwdDot)));
    } else {
      aoaDeg = 0;
    }

    // Dynamic pressure q = 0.5 * rho * v^2
    const q = 0.5 * rho * speed * speed;

    // Thrust force
    const thrustRaw = p.maxThrust * throttle * (afterburner ? p.abMultiplier : 1.0);
    const altThrustFactor = THREE.MathUtils.clamp(rho / 1.225, 0.35, 1.05);
    const thrustForce = thrustRaw * altThrustFactor;

    // Drag (parasitic + gear + airbrake + induced)
    const cdExtra = (gearProgress * 0.018) + (airbrakeProgress * 0.068) + Math.min(0.09, Math.pow(Math.max(0, Math.abs(aoaDeg) - 8) * 0.014, 2));
    const cd = p.cd0 + cdExtra;
    const dragMag = q * p.wingArea * cd * 0.095; // scaled smoothly for playable pacing

    // Control responsiveness scaled smoothly with dynamic pressure & flight mode
    const simScale = mode === 'sim' ? 1.0 : 0.88;
    const controlAuth = onGround
      ? THREE.MathUtils.clamp(speed / 58, 0.0, 1.0)
      : THREE.MathUtils.clamp(speed / 65, 0.35, 1.15);

    const targetPitch = input.pitch * p.pitchAuthority * controlAuth * simScale;
    const targetRoll = (onGround ? 0 : input.roll * p.rollAuthority * controlAuth * simScale);
    const targetYaw = input.yaw * p.yawAuthority * (onGround ? 1.35 : controlAuth * 0.9);

    const dampK = mode === 'sim' ? 4.2 : 7.8;
    pitchRate = THREE.MathUtils.lerp(pitchRate, targetPitch, Math.min(1, dt * dampK));
    rollRate = THREE.MathUtils.lerp(rollRate, targetRoll, Math.min(1, dt * (dampK + 1.2)));
    yawRate = THREE.MathUtils.lerp(yawRate, targetYaw, Math.min(1, dt * dampK));

    // Gentle auto-leveling assistance ONLY in Arcade mode when player releases roll stick
    euler.setFromQuaternion(quat, 'YXZ');
    if (mode === 'arcade' && !onGround && Math.abs(input.roll) < 0.02 && Math.abs(euler.z) < 0.85) {
      rollRate += -euler.z * 0.42;
    }

    // Apply local rotational rates cleanly (zero gimbal-lock reversal!)
    const dqP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchRate * dt);
    const dqR = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rollRate * dt);
    const dqY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRate * dt);

    if (onGround) {
      // On ground: yaw steers nosewheel cleanly, limit pitch rotation so tail doesn't clip runway
      quat.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRate * dt * 0.85));
      if (speed > p.stallSpeed * 0.72 && input.pitch > 0) {
        quat.multiply(dqP);
      } else {
        // Keep fuselage level on tricycle gear
        euler.setFromQuaternion(quat, 'YXZ');
        euler.x = THREE.MathUtils.lerp(euler.x, 0, Math.min(1, dt * 6));
        euler.z = THREE.MathUtils.lerp(euler.z, 0, Math.min(1, dt * 8));
        quat.setFromEuler(euler);
      }
    } else {
      quat.multiply(dqY).multiply(dqP).multiply(dqR).normalize();
      // Natural banking turn coordination
      euler.setFromQuaternion(quat, 'YXZ');
      const bankTurn = Math.sin(euler.z) * 0.46;
      if (Math.abs(bankTurn) > 0.008) {
        quat.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bankTurn * dt));
      }
    }

    // Recompute axes after rotation
    fwd.set(0, 0, -1).applyQuaternion(quat);
    up.set(0, 1, 0).applyQuaternion(quat);

    // Aerodynamic lift & stall physics
    const groundEffect = 1.0 + Math.max(0, 1.0 - altitudeAGL / 22.0) * 0.24;
    isStalling = !onGround && (speed < p.stallSpeed * (mode === 'sim' ? 1.05 : 0.86) || Math.abs(aoaDeg) > (mode === 'sim' ? 23 : 32));

    // Align velocity gradually toward nose direction (real airflowweathercock stability)
    if (!onGround && speed > 5) {
      const alignRate = (mode === 'sim' ? 2.6 : 5.2) * (isStalling ? 0.32 : 1.0);
      const targetVel = fwd.clone().multiplyScalar(speed);
      vel.lerp(targetVel, Math.min(1, dt * alignRate));
    } else if (onGround) {
      vel.copy(fwd).multiplyScalar(Math.max(0, vel.dot(fwd)));
    }

    // Forces summation
    const accel = new THREE.Vector3();
    accel.addScaledVector(fwd, thrustForce / p.mass);

    if (speed > 0.1) {
      accel.addScaledVector(vel, -(dragMag / p.mass) / speed);
    }

    // Gravity
    accel.y -= GRAVITY;

    // Lift opposes gravity cleanly during normal flight (scaled realistically with speed & ground effect)
    if (!onGround) {
      const liftRatio = THREE.MathUtils.clamp(speed / Math.max(1, p.stallSpeed * 1.15), 0, 1.18);
      const stallPenalty = isStalling ? 0.42 : 1.0;
      const liftCancel = GRAVITY * liftRatio * liftRatio * groundEffect * stallPenalty;
      accel.y += Math.min(GRAVITY * (mode === 'arcade' ? 1.06 : 1.02), liftCancel);

      // Gentle nose-drop torque in deep stall (realistic recovery cue)
      if (isStalling && mode === 'sim') {
        quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.35 * dt));
      }
    }

    // Integrate velocity & enforce top speed limit smoothly
    vel.addScaledVector(accel, dt);
    const maxAllowed = p.maxSpeed * (afterburner ? 1.18 : 1.0);
    if (vel.length() > maxAllowed) {
      vel.setLength(maxAllowed);
    }

    // Ground rolling friction & airbrake / wheel braking on runway
    if (onGround) {
      const braking = airbrake || input.throttleDelta < -0.5;
      const friction = braking ? 28.0 : 4.2;
      const spd = vel.length();
      if (spd > 0.65 && throttle > 0.02) {
        vel.setLength(Math.max(0, spd - friction * dt));
      } else if (spd > 0.35 && throttle <= 0.02) {
        vel.setLength(Math.max(0, spd - friction * 2.5 * dt));
      } else {
        vel.set(0, 0, 0);
      }
    }

    // Integrate position
    pos.addScaledVector(vel, dt);

    // Reliable surface & runway collision detection (NEVER fly through mountains!)
    const newTerrH = getTerrainHeight(pos.x, pos.z);
    const newIsOverRunway =
      Math.abs(pos.x - runwayInfo.x) <= runwayInfo.halfWidth &&
      Math.abs(pos.z - runwayInfo.z) <= runwayInfo.halfLength;
    const newSurfaceY = newIsOverRunway
      ? runwayInfo.y
      : biomeHasOcean
        ? Math.max(WORLD_CONFIG.seaLevel, newTerrH)
        : newTerrH;
    const isWater = !newIsOverRunway && biomeHasOcean && newTerrH < WORLD_CONFIG.seaLevel;

    const minY = newSurfaceY + (gearProgress > 0.5 ? GEAR_CLEARANCE : 1.45);
    const descentRate = (prevY - pos.y) / Math.max(0.001, dt);

    if (pos.y <= minY) {
      euler.setFromQuaternion(quat, 'YXZ');
      const levelEnough = Math.abs(euler.z) < 0.34 && euler.x > -0.22 && euler.x < 0.38;

      if (newIsOverRunway && gearProgress > 0.72 && levelEnough && descentRate < 22) {
        if (!onGround) {
          result.touchedRunway = true;
          if (descentRate > 12) result.hardLanding = true;
          else result.landedClean = true;
        }
        pos.y = runwayInfo.y + GEAR_CLEARANCE;
        vel.y = Math.max(0, vel.y);
        onGround = true;
        onRunway = true;
      } else if (!onGround) {
        // Real terrain or water crash/impact
        pos.y = minY + 1.2;
        result.terrainHit = true;
        if (isWater || descentRate > 14 || speed > 82 || gearProgress < 0.6) {
          result.crashed = true;
        } else {
          // Gentle glancing bounce off dirt/grass at low speed
          vel.y = Math.max(12, Math.abs(vel.y) * 0.45);
        }
      } else {
        // Rolled off runway onto flat terrain
        pos.y = minY;
        vel.y = Math.max(0, vel.y);
        onRunway = newIsOverRunway;
      }
    } else if (onGround && pos.y > minY + 0.55) {
      // Lifted off cleanly!
      onGround = false;
      onRunway = false;
    }

    // Soft world radius turnaround so player never leaves rendered landmass/ocean
    const hDist = Math.hypot(pos.x, pos.z);
    if (hDist > WORLD_CONFIG.maxRadius) {
      const lookBack = new THREE.Matrix4().lookAt(pos, new THREE.Vector3(0, pos.y, 0), new THREE.Vector3(0, 1, 0));
      quat.slerp(new THREE.Quaternion().setFromRotationMatrix(lookBack), dt * 1.4);
    }

    // Altitude ceiling
    if (pos.y > 1450) {
      pos.y = 1450;
      vel.y = Math.min(0, vel.y);
    }

    verticalSpeed = (pos.y - prevY) / Math.max(0.001, dt);
    prevY = pos.y;
    airspeed = vel.length();
    const rawG = 1.0 + Math.abs(pitchRate) * (airspeed / 62) + Math.abs(rollRate) * 0.18;
    gLoad = THREE.MathUtils.lerp(gLoad, THREE.MathUtils.clamp(onGround ? 1.0 : rawG, -2.0, 9.5), Math.min(1, dt * 6.5));

    return result;
  }

  return {
    pos,
    quat,
    vel,
    fwd,
    up,
    right,
    setAircraft,
    setMode,
    placeOnRunway,
    placeAirborne,
    step,
    getState: () => ({
      throttle,
      afterburner,
      gearDown,
      gearProgress,
      airbrake,
      airbrakeProgress,
      canopyOpen,
      onGround,
      onRunway,
      airspeed,
      mach,
      aoaDeg,
      gLoad,
      verticalSpeed,
      altitudeAGL,
      isStalling,
      overspeed,
      pitchRate,
      rollRate,
      yawRate,
      mode
    }),
    toggleGear: () => {
      if (!onGround) gearDown = !gearDown;
      return gearDown;
    },
    toggleAirbrake: () => {
      airbrake = !airbrake;
      return airbrake;
    },
    setAirbrake: (v) => {
      airbrake = Boolean(v);
    },
    setThrottle: (v) => {
      throttle = THREE.MathUtils.clamp(v, 0, 1);
    },
    setAfterburner: (v) => {
      afterburner = Boolean(v);
    },
    triggerStallTest: () => {},
    getMode: () => mode
  };
}
