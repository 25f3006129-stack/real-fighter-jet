// Unified Keyboard, Mouse & Gamepad controller with customizable bindings & Arrow/Space/Tab preventDefault()

const PREVENT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Tab'
]);

export function createInputManager(settings, canvas, callbacks) {
  const keys = {};
  const touchHold = {
    pitchUp: false,
    pitchDown: false,
    rollLeft: false,
    rollRight: false,
    yawLeft: false,
    yawRight: false,
    throttleUp: false,
    throttleDown: false,
    fireCannon: false
  };
  let rebindingAction = null;
  let rebindResolve = null;

  let mouseDown = false;
  let mouseLastX = 0;
  let mouseLastY = 0;
  let gamepadName = null;

  const onKeyDown = (e) => {
    if (rebindingAction) {
      e.preventDefault();
      settings.keybinds[rebindingAction] = e.code;
      const done = rebindResolve;
      const action = rebindingAction;
      rebindingAction = null;
      rebindResolve = null;
      if (done) done(action, e.code);
      return;
    }

    if (PREVENT_CODES.has(e.code)) {
      e.preventDefault();
    }

    const wasDown = keys[e.code];
    keys[e.code] = true;
    if (wasDown) return;

    const kb = settings.keybinds;
    if (e.code === kb.pause) callbacks.onPause();
    else if (e.code === kb.camera) callbacks.onCamera();
    else if (e.code === kb.switchTarget) callbacks.onSwitchTarget();
    else if (e.code === kb.fireMissile) callbacks.onFireMissile();
    else if (e.code === kb.landingGear) callbacks.onGear();
    else if (e.code === kb.airbrake) callbacks.onAirbrake();
    else if (e.code === kb.afterburner) callbacks.onAfterburner();
    else if (e.code === 'KeyM') callbacks.onMuteToggle();
    else if (e.code === 'KeyR' && callbacks.onRestart) callbacks.onRestart();
  };

  const onKeyUp = (e) => {
    keys[e.code] = false;
  };

  const onPointerDown = (e) => {
    if (e.button === 0) {
      mouseDown = true;
      mouseLastX = e.clientX;
      mouseLastY = e.clientY;
    }
  };

  const onPointerUp = () => {
    mouseDown = false;
  };

  const onPointerMove = (e) => {
    if (mouseDown) {
      const dx = e.clientX - mouseLastX;
      const dy = e.clientY - mouseLastY;
      mouseLastX = e.clientX;
      mouseLastY = e.clientY;
      callbacks.onMouseLook(dx, dy);
    }
  };

  const onGamepadConnected = (e) => {
    gamepadName = e.gamepad.id;
    if (callbacks.onGamepadChange) callbacks.onGamepadChange(gamepadName);
  };

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('gamepadconnected', onGamepadConnected);
  canvas.addEventListener('pointerdown', onPointerDown);

  function deadzone(v, dz) {
    if (Math.abs(v) < dz) return 0;
    return ((Math.abs(v) - dz) / (1 - dz)) * Math.sign(v);
  }

  function poll() {
    const kb = settings.keybinds;
    const inv = settings.invertPitch ? -1 : 1;
    const sens = settings.sensitivity || 1.0;

    let pitch = 0;
    let roll = 0;
    let yaw = 0;
    let throttleDelta = 0;
    let fireCannon = Boolean(keys[kb.fireCannon] || touchHold.fireCannon);

    // Keyboard pitch & roll (respects invertPitch setting)
    if (keys[kb.pitchUp] || keys['ArrowDown']) pitch += 1 * inv;
    if (keys[kb.pitchDown] || keys['ArrowUp']) pitch -= 1 * inv;
    if (keys[kb.rollLeft] || keys['ArrowLeft']) roll += 1;
    if (keys[kb.rollRight] || keys['ArrowRight']) roll -= 1;
    if (keys[kb.yawLeft] || touchHold.yawLeft) yaw += 1;
    if (keys[kb.yawRight] || touchHold.yawRight) yaw -= 1;
    if (keys[kb.throttleUp] || keys['ShiftRight'] || touchHold.throttleUp) throttleDelta += 1;
    if (keys[kb.throttleDown] || keys['ControlRight'] || touchHold.throttleDown) throttleDelta -= 1;

    // On-screen touch D-pad: ▲ ALWAYS climbs (pitch up), ▼ ALWAYS dives (pitch down)
    if (touchHold.pitchUp) pitch += 1;
    if (touchHold.pitchDown) pitch -= 1;
    if (touchHold.rollLeft) roll += 1;
    if (touchHold.rollRight) roll -= 1;

    // Gamepad API polling with dead zone
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0];
    if (pad) {
      const dz = settings.gamepadDeadzone ?? 0.14;
      roll += -deadzone(pad.axes[0] || 0, dz);
      pitch += deadzone(pad.axes[1] || 0, dz) * inv;
      yaw += -deadzone(pad.axes[2] || 0, dz);
      if (pad.buttons[7]?.pressed) throttleDelta += pad.buttons[7].value || 1;
      if (pad.buttons[6]?.pressed) throttleDelta -= pad.buttons[6].value || 1;
      if (pad.buttons[0]?.pressed) fireCannon = true;
    }

    return {
      pitch: Math.max(-1, Math.min(1, pitch)) * sens,
      roll: Math.max(-1, Math.min(1, roll)) * sens,
      yaw: Math.max(-1, Math.min(1, yaw)) * sens,
      throttleDelta: Math.max(-1, Math.min(1, throttleDelta)),
      fireCannon
    };
  }

  function setTouchHold(action, active) {
    if (action in touchHold) touchHold[action] = Boolean(active);
  }

  function clearTouch() {
    for (const k of Object.keys(touchHold)) touchHold[k] = false;
  }

  function startRebind(action, onDone) {
    rebindingAction = action;
    rebindResolve = onDone;
  }

  function clearKeys() {
    for (const k of Object.keys(keys)) delete keys[k];
    clearTouch();
  }

  return {
    poll,
    setTouchHold,
    clearTouch,
    startRebind,
    clearKeys,
    getGamepadName: () => gamepadName
  };
}
