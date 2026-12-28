import * as THREE from 'three';

// Environmental precipitation & atmospheric particles: Rain streaks, swirling Snow, Desert dust, Ocean spray

export function createWeatherFX(scene) {
  const count = 900;
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 180;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 110;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 180;
    speeds[i] = 0.75 + Math.random() * 0.5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: 0xdbeeff,
    size: 0.9,
    transparent: true,
    opacity: 0.55,
    depthWrite: false
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);

  let mode = 'none';
  let enabled = true;
  let boltFlash = 0;
  let nextBolt = 4.0;

  function setMode(nextMode) {
    mode = nextMode || 'none';
    if (mode === 'rain' || mode === 'thunder') {
      mat.color.setHex(0xb8d4ef);
      mat.size = 0.85;
      mat.opacity = 0.58;
    } else if (mode === 'snow') {
      mat.color.setHex(0xf2f8ff);
      mat.size = 1.65;
      mat.opacity = 0.78;
    }
    points.visible = enabled && mode !== 'none';
  }

  function setEnabled(on) {
    enabled = on;
    points.visible = enabled && mode !== 'none';
  }

  function update(dt, time, cameraPos, onLightning) {
    if (mode === 'thunder' && enabled) {
      if (time > nextBolt) {
        boltFlash = 1.0;
        nextBolt = time + 5.5 + Math.random() * 8.5;
        if (onLightning) onLightning();
      }
      boltFlash = Math.max(0, boltFlash - dt * 3.5);
    } else {
      boltFlash = 0;
    }

    if (!points.visible) return;
    const fallSpeed = mode === 'snow' ? 14.0 : 92.0;
    const driftX = mode === 'snow' ? Math.sin(time * 0.9) * 8.0 : 6.0;

    const p = geo.attributes.position.array;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      p[i3] += driftX * speeds[i] * dt;
      p[i3 + 1] -= fallSpeed * speeds[i] * dt;

      // Wrap box tightly around moving camera so precipitation stays dense everywhere!
      if (p[i3 + 1] < cameraPos.y - 45) p[i3 + 1] = cameraPos.y + 65;
      if (p[i3 + 1] > cameraPos.y + 68) p[i3 + 1] = cameraPos.y - 42;
      if (p[i3] < cameraPos.x - 90) p[i3] += 180;
      if (p[i3] > cameraPos.x + 90) p[i3] -= 180;
      if (p[i3 + 2] < cameraPos.z - 90) p[i3 + 2] += 180;
      if (p[i3 + 2] > cameraPos.z + 90) p[i3 + 2] -= 180;
    }
    geo.attributes.position.needsUpdate = true;
  }

  return { points, setMode, setEnabled, update, getBoltFlash: () => boltFlash };
}
