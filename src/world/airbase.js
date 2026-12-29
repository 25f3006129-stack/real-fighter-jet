import * as THREE from 'three';
import { getActiveBiome } from './biomes.js';

// Procedural military airbase: asphalt runway, centerline/threshold markings, taxiway,
// hangars, glass control tower with rotating radar, parking apron, and glowing approach lights!

function createRunwayTexture() {
  const w = 512;
  const h = 2048;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Weathered dark asphalt base
  ctx.fillStyle = '#25292f';
  ctx.fillRect(0, 0, w, h);

  // Subtle tire rubber skid marks & aggregate variation
  for (let i = 0; i < 4200; i++) {
    const shade = 28 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgba(${shade},${shade + 1},${shade + 3},0.22)`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 2 + Math.random() * 14);
  }
  ctx.fillStyle = 'rgba(12,14,16,0.34)';
  ctx.fillRect(w * 0.34, h * 0.08, w * 0.11, h * 0.84);
  ctx.fillRect(w * 0.55, h * 0.08, w * 0.11, h * 0.84);

  // Side edge lines
  ctx.fillStyle = '#e8ecf0';
  ctx.fillRect(26, 40, 12, h - 80);
  ctx.fillRect(w - 38, 40, 12, h - 80);

  // Centerline dashes
  for (let y = 160; y < h - 160; y += 110) {
    ctx.fillRect(w * 0.5 - 7, y, 14, 58);
  }

  // Threshold piano-key bars at both ends
  for (const endY of [54, h - 164]) {
    for (let k = 0; k < 8; k++) {
      const x = 64 + k * 50;
      if (k === 3 || k === 4) {
        ctx.fillRect(x, endY, 26, 110);
      } else {
        ctx.fillRect(x, endY, 28, 110);
      }
    }
  }

  // Touchdown aiming point blocks
  for (const y of [320, h - 410]) {
    ctx.fillRect(110, y, 64, 92);
    ctx.fillRect(w - 174, y, 64, 92);
  }

  // Runway numbers (36 / 18)
  ctx.fillStyle = '#eef2f5';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('18', w * 0.5, 250);
  ctx.save();
  ctx.translate(w * 0.5, h - 240);
  ctx.rotate(Math.PI);
  ctx.fillText('36', 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createAirbase(biome = getActiveBiome()) {
  const group = new THREE.Group();
  const ab = biome.airbase;
  group.position.set(ab.x, ab.y + 0.08, ab.z);

  const runwayTex = createRunwayTexture();
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: runwayTex,
    roughness: 0.78,
    metalness: 0.08
  });

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x525860,
    roughness: 0.85,
    metalness: 0.06
  });

  const hangarWallMat = new THREE.MeshStandardMaterial({
    color: 0x626a73,
    roughness: 0.55,
    metalness: 0.45
  });

  const hangarRoofMat = new THREE.MeshStandardMaterial({
    color: 0x3b424c,
    roughness: 0.42,
    metalness: 0.65
  });

  const towerGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x5da9cc,
    roughness: 0.12,
    metalness: 0.35,
    transmission: 0.25,
    transparent: true,
    opacity: 0.85
  });

  // Grounded contact AO material beneath hangars, tower & apron edges
  const contactAOMat = new THREE.MeshBasicMaterial({
    color: 0x05080c,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });

  // Main Runway Slab (polygonOffset prevents distance z-fighting against terrain!)
  asphaltMat.polygonOffset = true;
  asphaltMat.polygonOffsetFactor = -2;
  asphaltMat.polygonOffsetUnits = -2;
  const runway = new THREE.Mesh(new THREE.BoxGeometry(ab.width, 0.44, ab.length), asphaltMat);
  runway.receiveShadow = true;
  group.add(runway);

  // Extended Concrete Shoulders & Foundation Pad
  concreteMat.polygonOffset = true;
  concreteMat.polygonOffsetFactor = -1;
  concreteMat.polygonOffsetUnits = -1;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(ab.width + 112, 0.28, ab.length + 92), concreteMat);
  pad.position.set(28, -0.14, 0);
  pad.receiveShadow = true;
  group.add(pad);

  // Taxiway connecting runway to apron
  const taxi = new THREE.Mesh(new THREE.BoxGeometry(36, 0.34, ab.length * 0.72), concreteMat);
  taxi.position.set(ab.width * 0.5 + 22, -0.02, 16);
  taxi.receiveShadow = true;
  group.add(taxi);

  // Three arched military aircraft hangars (casting real shadows + grounded contact AO!)
  const hangarPositions = [-90, -28, 34];
  for (const hz of hangarPositions) {
    const hGroup = new THREE.Group();
    hGroup.position.set(ab.width * 0.5 + 48, 0, hz);

    const hAO = new THREE.Mesh(new THREE.PlaneGeometry(34, 38), contactAOMat);
    hAO.rotation.x = -Math.PI / 2;
    hAO.position.y = 0.08;
    hGroup.add(hAO);

    const baseWall = new THREE.Mesh(new THREE.BoxGeometry(28, 10, 32), hangarWallMat);
    baseWall.position.y = 5;
    baseWall.castShadow = true;
    baseWall.receiveShadow = true;
    hGroup.add(baseWall);

    const arch = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 16, 28.5, 16, 1, false, 0, Math.PI),
      hangarRoofMat
    );
    arch.rotation.z = Math.PI / 2;
    arch.position.y = 9.5;
    arch.castShadow = true;
    arch.receiveShadow = true;
    hGroup.add(arch);

    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 8.5, 22),
      new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.9 })
    );
    door.position.set(-14.1, 4.25, 0);
    hGroup.add(door);

    group.add(hGroup);
  }

  // Control Tower with glass cab & rotating radar dome
  const towerX = ab.width * 0.5 + 44;
  const towerZ = 98;
  const tAO = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), contactAOMat);
  tAO.rotation.x = -Math.PI / 2;
  tAO.position.set(towerX, 0.08, towerZ);
  group.add(tAO);

  const shaft = new THREE.Mesh(new THREE.BoxGeometry(9.5, 26, 9.5), concreteMat);
  shaft.position.set(towerX, 13, towerZ);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  group.add(shaft);

  const cab = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 6.2, 5.4, 8), towerGlassMat);
  cab.position.set(towerX, 28.2, towerZ);
  cab.castShadow = true;
  group.add(cab);

  const cabRoof = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 8.6, 1.4, 8), hangarRoofMat);
  cabRoof.position.set(towerX, 31.4, towerZ);
  cabRoof.castShadow = true;
  group.add(cabRoof);

  const radarDish = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.2, 0.9), hangarWallMat);
  radarDish.position.set(towerX, 34.0, towerZ);
  radarDish.castShadow = true;
  group.add(radarDish);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.85, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff3b2c })
  );
  beacon.position.set(towerX, 36.2, towerZ);
  group.add(beacon);

  // Glowing Runway Edge Lights (white), Threshold Lights (green south / red north) & Approach Strobes
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xfff5da });
  const greenMat = new THREE.MeshBasicMaterial({ color: 0x3dff88 });
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff3630 });
  const lightGeo = new THREE.SphereGeometry(0.65, 6, 6);

  const edgeCount = 16;
  const edgeLights = new THREE.InstancedMesh(lightGeo, whiteMat, edgeCount * 2);
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let i = 0; i < edgeCount; i++) {
    const lz = -ab.length * 0.46 + (i / (edgeCount - 1)) * ab.length * 0.92;
    for (const side of [-1, 1]) {
      dummy.position.set(side * (ab.width * 0.5 + 1.8), 0.72, lz);
      dummy.updateMatrix();
      edgeLights.setMatrixAt(idx++, dummy.matrix);
    }
  }
  edgeLights.instanceMatrix.needsUpdate = true;
  group.add(edgeLights);

  for (let k = -3; k <= 3; k++) {
    const gx = k * 5.2;
    const gl = new THREE.Mesh(lightGeo, greenMat);
    gl.position.set(gx, 0.72, ab.length * 0.495);
    group.add(gl);

    const rl = new THREE.Mesh(lightGeo, redMat);
    rl.position.set(gx, 0.72, -ab.length * 0.495);
    group.add(rl);
  }

  // Approach guide strobes stretching out south toward incoming landing path
  const approachLights = [];
  for (let s = 1; s <= 5; s++) {
    const al = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe4a0 })
    );
    al.position.set(0, 1.4, ab.length * 0.5 + s * 30);
    group.add(al);
    approachLights.push(al);
  }

  // Parked support fuel truck & static orange windsock
  const truck = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 2.8, 7.6),
    new THREE.MeshStandardMaterial({ color: 0xd98a2c, roughness: 0.55, metalness: 0.25 })
  );
  truck.position.set(ab.width * 0.5 + 24, 1.4, 72);
  group.add(truck);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9, 6), hangarWallMat);
  pole.position.set(-ab.width * 0.5 - 12, 4.5, 40);
  group.add(pole);

  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(0.85, 3.6, 8, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xff5a28, side: THREE.DoubleSide, roughness: 0.7 })
  );
  sock.rotation.z = -Math.PI / 2;
  sock.position.set(-ab.width * 0.5 - 10.2, 8.6, 40);
  group.add(sock);

  function setBiome(nextBiome) {
    const nextAb = nextBiome.airbase;
    group.position.set(nextAb.x, nextAb.y + 0.08, nextAb.z);
  }

  function update(time, dt) {
    radarDish.rotation.y += dt * 1.45;
    beacon.visible = Math.sin(time * 3.1) > 0.4;
    // Sequential rabbit-strobe approach lighting
    const pulse = Math.floor(time * 5.0) % approachLights.length;
    for (let i = 0; i < approachLights.length; i++) {
      approachLights[i].visible = i === pulse || i === (pulse + 1) % approachLights.length;
    }
    sock.rotation.y = Math.sin(time * 1.8) * 0.18;
  }

  // World-space bounding check for smooth landing/takeoff detection
  function getRunwayInfo() {
    return {
      x: group.position.x,
      y: group.position.y + 0.18,
      z: group.position.z,
      halfWidth: ab.width * 0.5 + 3.0,
      halfLength: ab.length * 0.5 + 6.0
    };
  }

  return { group, setBiome, update, getRunwayInfo };
}
