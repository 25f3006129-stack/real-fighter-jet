import * as THREE from 'three';
import { WORLD } from './config.js';
import { seededRandom } from './noise.js';

// Skyscraper glass shader with TRUE ray-box parallax interior mapping (3D rooms behind every window!)
const BUILDING_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vLocalCam;
  varying vec3 vSeed;

  void main() {
    #ifdef USE_INSTANCING
      mat4 instMat = instanceMatrix;
      vSeed = vec3(instMat[3][0] * 0.031, instMat[3][2] * 0.029, instMat[1][1] * 0.017);
    #else
      mat4 instMat = mat4(1.0);
      vSeed = vec3(modelMatrix[3][0] * 0.031, modelMatrix[3][2] * 0.029, 1.0);
    #endif

    // Compute world-space position & normal directly
    vec4 wp = modelMatrix * instMat * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instMat) * normal);

    // Express facade position & camera in real world-meter scale aligned with building box axes
    vLocalPos = wp.xyz;
    vLocalNormal = vWorldNormal;
    vLocalCam = cameraPosition;

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BUILDING_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;
  uniform float uTime;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vLocalCam;
  varying vec3 vSeed;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  vec3 hash31(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Rooftop slab: concrete, mechanical vents, subtle edge lighting
    if (abs(N.y) > 0.72) {
      vec3 roofBase = vec3(0.11, 0.12, 0.14);
      float g = smoothstep(0.9, 0.99, abs(sin(vWorldPos.x * 0.45))) * 0.04 +
                smoothstep(0.9, 0.99, abs(sin(vWorldPos.z * 0.45))) * 0.04;
      float ndl = max(dot(N, L), 0.0);
      vec3 rLit = (roofBase + g) * (mix(uSkyHorizon, uSkyZenith, 0.5) * 0.65 + uSunColor * uSunIntensity * ndl * 0.6);
      float dist = length(cameraPosition - vWorldPos);
      float fogF = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
      gl_FragColor = vec4(mix(rLit, uFogColor, clamp(fogF, 0.0, 0.94)), 1.0);
      return;
    }

    // Build orthonormal tangent basis for each vertical glass facade
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
    vec3 B = vec3(0.0, 1.0, 0.0);

    // Window cell dimensions in world meters (real skyscraper office bay scale)
    vec2 cellSize = vec2(4.2, 3.8);
    vec2 wallCoord = vec2(dot(vWorldPos, T), vWorldPos.y - 11.5);
    vec2 cellId = floor(wallCoord / cellSize);
    vec2 cellUv = fract(wallCoord / cellSize); // 0..1 inside this window bay

    // Per-building variation hash
    vec2 bId = floor(vSeed.xy * 12.0);
    float bStyle = hash21(bId);
    vec3 roomRand = hash31(cellId + bId * 17.3);

    // Crisp aluminum/steel curtain wall mullions & concrete spandrel floor slabs
    float mullionW = mix(0.06, 0.11, fract(bStyle * 3.1));
    float spandrelH = mix(0.11, 0.19, fract(bStyle * 7.3));
    float isFrame = step(cellUv.x, mullionW) + step(1.0 - mullionW, cellUv.x) +
                    step(cellUv.y, spandrelH) + step(1.0 - spandrelH * 0.55, cellUv.y);

    if (isFrame > 0.5) {
      vec3 frameCol = mix(vec3(0.14, 0.16, 0.19), vec3(0.26, 0.28, 0.31), bStyle);
      float ndl = max(dot(N, L), 0.0);
      vec3 H = normalize(L + V);
      float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.55;
      vec3 amb = mix(uSkyHorizon, uSkyZenith, 0.45) * 0.55;
      vec3 fLit = frameCol * (amb + uSunColor * uSunIntensity * ndl * 0.55) + uSunColor * spec * uSunIntensity * 0.3;
      float dist = length(cameraPosition - vWorldPos);
      float fogF = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
      gl_FragColor = vec4(mix(fLit, uFogColor, clamp(fogF, 0.0, 0.94)), 1.0);
      return;
    }

    // ---------- TRUE PARALLAX INTERIOR MAPPING (3D room behind the glass) ----------
    // Normalize inner glass UV to [-1, 1] on X/Y, entering room at Z = 0 -> back wall at Z = -roomDepth
    vec2 winMin = vec2(mullionW, spandrelH);
    vec2 winMax = vec2(1.0 - mullionW, 1.0 - spandrelH * 0.55);
    vec2 innerUv = (cellUv - winMin) / (winMax - winMin);

    // Express view ray INTO the room in tangent basis (T, B, -N)
    vec3 rayWorld = -V;
    vec3 rayRoom = vec3(dot(rayWorld, T), dot(rayWorld, B), dot(rayWorld, -N));
    float roomDepth = 1.35 + roomRand.z * 0.85;

    vec3 p = vec3(innerUv.x, innerUv.y, 0.0);
    // Avoid division by zero
    vec3 rSafe = vec3(
      rayRoom.x >= 0.0 ? max(rayRoom.x, 0.0005) : min(rayRoom.x, -0.0005),
      rayRoom.y >= 0.0 ? max(rayRoom.y, 0.0005) : min(rayRoom.y, -0.0005),
      max(rayRoom.z, 0.0005)
    );

    float tx = (rSafe.x > 0.0 ? (1.0 - p.x) : -p.x) / rSafe.x;
    float ty = (rSafe.y > 0.0 ? (1.0 - p.y) : -p.y) / rSafe.y;
    float tz = roomDepth / rSafe.z;
    float tHit = min(min(tx, ty), tz);
    vec3 hit = p + rSafe * tHit;

    // Room lighting state (lit higher at night, warm amber offices + cool tech floors + dark rooms)
    float litProb = mix(0.42, 0.72, uNightFactor);
    float isLit = step(1.0 - litProb, roomRand.x);
    vec3 warmRoom = vec3(1.15, 0.82, 0.48);
    vec3 coolRoom = vec3(0.68, 0.88, 1.08);
    vec3 accentRoom = vec3(1.05, 0.62, 0.34);
    vec3 roomTint = mix(warmRoom, coolRoom, smoothstep(0.35, 0.72, roomRand.y));
    if (roomRand.z > 0.88) roomTint = accentRoom;

    // Slight occupancy variation between floors
    float floorLight = 0.65 + 0.35 * sin(cellId.y * 0.9 + bStyle * 8.0);
    float bright = isLit * floorLight * mix(0.55, 1.85, uNightFactor);

    vec3 roomCol = vec3(0.03, 0.04, 0.06);
    if (tz <= tx && tz <= ty) {
      // Back wall: subtle wall stripes, framed art/monitor silhouette, lit office core
      vec2 buv = hit.xy;
      float wallTone = 0.52 + 0.18 * smoothstep(0.15, 0.8, buv.y);
      // Desk / furniture / bookshelf silhouette along lower half of back wall
      float desk = step(buv.y, 0.34) * step(0.14, buv.x) * step(buv.x, 0.86);
      float monitor = step(0.34, buv.y) * step(buv.y, 0.54) * step(0.36, buv.x) * step(buv.x, 0.62) * step(0.4, roomRand.y);
      float doorFrame = step(0.72, buv.x) * step(buv.x, 0.9) * step(buv.y, 0.78) * step(0.55, roomRand.z);
      roomCol = roomTint * (wallTone * 0.75 + 0.25) * bright;
      roomCol *= mix(1.0, 0.34, desk);
      roomCol += vec3(0.28, 0.58, 0.88) * monitor * (0.4 + 0.8 * uNightFactor);
      roomCol = mix(roomCol, roomTint * bright * 0.38, doorFrame * 0.65);
    } else if (ty <= tx) {
      // Floor or Ceiling
      vec2 fuv = vec2(hit.x, hit.z / roomDepth);
      if (rSafe.y > 0.0) {
        // Ceiling with glowing recessed fluorescent/LED office panel
        float lampX = smoothstep(0.24, 0.32, fuv.x) * (1.0 - smoothstep(0.68, 0.76, fuv.x));
        float lampZ = smoothstep(0.22, 0.30, fuv.y) * (1.0 - smoothstep(0.70, 0.78, fuv.y));
        float panel = lampX * lampZ;
        roomCol = roomTint * (0.38 * bright + panel * bright * 1.45);
      } else {
        // Floor with subtle perspective carpet/wood & desk shadow
        float tile = 0.75 + 0.25 * step(0.5, fract(fuv.x * 4.0 + fuv.y * 4.0));
        float deskShadow = smoothstep(0.18, 0.65, abs(fuv.x - 0.5));
        roomCol = roomTint * 0.26 * bright * tile * (0.65 + 0.35 * deskShadow);
      }
    } else {
      // Side walls
      vec2 suv = vec2(hit.z / roomDepth, hit.y);
      float grad = 0.42 + 0.42 * suv.x;
      // Occasional tall bookshelf / partition shadow
      float shelf = step(0.35, suv.x) * step(suv.x, 0.75) * step(suv.y, 0.7) * step(0.6, roomRand.z);
      roomCol = roomTint * 0.52 * bright * grad * mix(1.0, 0.45, shelf);
    }

    // Window depth ambient occlusion near edges
    float ao = 0.62 + 0.38 * (sin(innerUv.x * 3.14159) * sin(innerUv.y * 3.14159));
    roomCol *= ao;

    // Optional drawn Venetian blinds at top of some windows
    if (roomRand.y > 0.64) {
      float blindEnd = 0.48 + roomRand.z * 0.36;
      if (innerUv.y > blindEnd) {
        float slats = 0.72 + 0.28 * sin(innerUv.y * 62.0);
        roomCol = mix(roomCol * 0.25, vec3(0.42, 0.44, 0.46) * (0.28 + 0.45 * uSunIntensity * max(dot(N, L), 0.0)), 0.72) * slats;
      }
    }

    // Subtle glass tint + Schlick Fresnel real sky & sun reflection over the interior room
    float cosTheta = max(dot(N, V), 0.0);
    float fresnel = 0.08 + 0.84 * pow(1.0 - cosTheta, 3.8);
    vec3 R = reflect(-V, N);
    float skyT = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 envRefl = mix(uSkyHorizon, uSkyZenith, pow(skyT, 0.85));
    float sunSpec = pow(max(dot(R, L), 0.0), 86.0) * uSunIntensity * 2.1;
    envRefl += uSunColor * sunSpec;

    vec3 glassTint = mix(vec3(0.08, 0.14, 0.18), vec3(0.14, 0.20, 0.24), bStyle);
    vec3 finalGlass = mix(glassTint * 0.45 + roomCol * (1.0 - fresnel * 0.55), envRefl, fresnel * mix(0.88, 0.48, uNightFactor));

    // Soft anti-aliasing fade for distant skyscrapers (eliminates high-frequency moire/shimmer)
    float camDistWin = length(cameraPosition - vWorldPos);
    float aliasFade = smoothstep(320.0, 980.0, camDistWin);
    if (aliasFade > 0.01) {
      vec3 smoothGlass = mix(glassTint * 0.52 + roomTint * (0.28 * mix(0.35, 1.15, uNightFactor)), envRefl, 0.58 * (1.0 - uNightFactor * 0.45));
      finalGlass = mix(finalGlass, smoothGlass, aliasFade * 0.78);
    }

    // Add distant aerial fog
    float dist = camDistWin;
    float fogF = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
    float sunAlign = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 fogCol = mix(uFogColor, uSunColor * 0.85, sunAlign * 0.36 * (1.0 - uNightFactor * 0.7));
    gl_FragColor = vec4(mix(finalGlass, fogCol, clamp(fogF, 0.0, 0.94)), 1.0);
  }
`;

export function createProceduralCity(initialPreset) {
  const group = new THREE.Group();
  const rng = seededRandom(4021);
  const baseY = WORLD.cityBaseY;

  const buildingUniforms = {
    uSunDir: { value: new THREE.Vector3(...initialPreset.sunDir).normalize() },
    uSunColor: { value: new THREE.Color(...initialPreset.sunColor) },
    uSunIntensity: { value: initialPreset.sunIntensity },
    uSkyZenith: { value: new THREE.Color(...initialPreset.skyZenith) },
    uSkyHorizon: { value: new THREE.Color(...initialPreset.skyHorizon) },
    uFogColor: { value: new THREE.Color(...initialPreset.fogColor) },
    uFogDensity: { value: initialPreset.fogDensity },
    uNightFactor: { value: initialPreset.ambientNight },
    uTime: { value: 0 }
  };

  const glassMat = new THREE.ShaderMaterial({
    vertexShader: BUILDING_VERT,
    fragmentShader: BUILDING_FRAG,
    uniforms: buildingUniforms
  });

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x30353d,
    roughness: 0.78,
    metalness: 0.12
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x626c78,
    roughness: 0.38,
    metalness: 0.84
  });

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2b22 });

  // ---------- 1. Waterfront Harbor Seawall & Piers ----------
  const seawall = new THREE.Mesh(new THREE.BoxGeometry(28, baseY + 14, 670), concreteMat);
  seawall.position.set(-124, baseY * 0.5 - 7, -30);
  group.add(seawall);

  for (let i = 0; i < 4; i++) {
    const pz = -260 + i * 165;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(72, 4.5, 18), concreteMat);
    pier.position.set(-80, 2.2, pz);
    group.add(pier);
  }

  // ---------- 2. Procedural Skyscraper Grid with Interior-Mapped Rooms ----------
  const towerMatrices = [];
  const accentBoxes = [];
  const beaconPositions = [];
  const dummy = new THREE.Object3D();

  // City blocks laid out along harborfront avenues so skyscrapers step dramatically upward from the bay
  const cols = [-165, -225, -285, -355, -425, -490];
  const rows = [-310, -245, -180, -115, -50, 15, 80, 145, 210, 275];

  for (let ci = 0; ci < cols.length; ci++) {
    for (let ri = 0; ri < rows.length; ri++) {
      const bx = cols[ci] + (rng() - 0.5) * 14;
      const bz = rows[ri] + (rng() - 0.5) * 14;

      // Keep main harbor avenue clear for the cable-stayed bridge approach at z = -185
      if (Math.abs(bz - (-180)) < 24 && bx > -245) continue;

      // Taller iconic skyline core near waterfront center
      const centerWeight = Math.max(0.2, 1.0 - Math.hypot((bx + 295) / 240, (bz + 20) / 310));
      const h = 42 + Math.pow(rng(), 0.78) * 165 * centerWeight + (ci === 1 || ci === 2 ? 32 : 0);
      const w = 22 + rng() * 19;
      const d = 22 + rng() * 19;

      // Main glass tower shaft
      dummy.position.set(bx, baseY + h * 0.5, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      towerMatrices.push(dummy.matrix.clone());

      // Architectural setback upper tier on tall towers
      if (h > 92) {
        const h2 = 18 + rng() * 44;
        const w2 = w * (0.58 + rng() * 0.16);
        const d2 = d * (0.58 + rng() * 0.16);
        dummy.position.set(bx, baseY + h + h2 * 0.5, bz);
        dummy.scale.set(w2, h2, d2);
        dummy.updateMatrix();
        towerMatrices.push(dummy.matrix.clone());

        // Rooftop spire / antenna + blinking aviation warning light
        const spireH = 14 + rng() * 34;
        accentBoxes.push({ x: bx, y: baseY + h + h2 + spireH * 0.5, z: bz, w: 0.9, h: spireH, d: 0.9 });
        beaconPositions.push([bx, baseY + h + h2 + spireH + 0.8, bz]);
      } else {
        // Mechanical penthouse cap
        accentBoxes.push({ x: bx, y: baseY + h + 2.4, z: bz, w: w * 0.5, h: 4.8, d: d * 0.5 });
      }
    }
  }

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const towersMesh = new THREE.InstancedMesh(unitBox, glassMat, towerMatrices.length);
  for (let i = 0; i < towerMatrices.length; i++) {
    towersMesh.setMatrixAt(i, towerMatrices[i]);
  }
  towersMesh.instanceMatrix.needsUpdate = true;
  group.add(towersMesh);

  // Rooftop crowns, penthouses, and antennas
  const accMesh = new THREE.InstancedMesh(unitBox, steelMat, accentBoxes.length);
  for (let i = 0; i < accentBoxes.length; i++) {
    const a = accentBoxes[i];
    dummy.position.set(a.x, a.y, a.z);
    dummy.scale.set(a.w, a.h, a.d);
    dummy.updateMatrix();
    accMesh.setMatrixAt(i, dummy.matrix);
  }
  accMesh.instanceMatrix.needsUpdate = true;
  group.add(accMesh);

  // Blinking red aviation beacons on skyscraper spires
  const beaconGeo = new THREE.SphereGeometry(1.15, 8, 8);
  const beacons = [];
  for (const [x, y, z] of beaconPositions) {
    const m = new THREE.Mesh(beaconGeo, beaconMat);
    m.position.set(x, y, z);
    group.add(m);
    beacons.push({ mesh: m, phase: rng() * Math.PI * 2 });
  }

  // Harbor streetlamp glow strips along waterfront boulevard (amazing in SSR water!)
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd088 });
  const lampGeo = new THREE.BoxGeometry(1.6, 0.9, 1.6);
  const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, 36);
  for (let i = 0; i < 36; i++) {
    dummy.position.set(-124, baseY + 6.5, -340 + i * 18);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampMesh.setMatrixAt(i, dummy.matrix);
  }
  lampMesh.instanceMatrix.needsUpdate = true;
  group.add(lampMesh);

  // ---------- 3. Iconic Cable-Stayed Harbor Bridge Across the Bay ----------
  const bridgeZ = -180;
  const bridgeY = 21.5;
  // Bridge deck + deep concrete approach piers extending into seabed (eliminates floating strip look!)
  const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(580, 3.6, 20), concreteMat);
  bridgeDeck.position.set(160, bridgeY, bridgeZ);
  bridgeDeck.receiveShadow = true;
  group.add(bridgeDeck);

  for (const pierX of [-95, -40, 15, 110, 200, 295, 375]) {
    const subPier = new THREE.Mesh(new THREE.BoxGeometry(pierX === 15 || pierX === 295 ? 16 : 8, 68, pierX === 15 || pierX === 295 ? 28 : 16), concreteMat);
    subPier.position.set(pierX, -13, bridgeZ);
    group.add(subPier);
  }

  // Bridge twin pylons + diagonal stay cables
  const cableMat = new THREE.MeshBasicMaterial({ color: 0xd9e6f2 });
  for (const px of [15, 295]) {
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(6.5, 152, 5.2), concreteMat);
      leg.position.set(px, bridgeY + 29, bridgeZ + side * 10.5);
      leg.rotation.x = side * -0.04;
      group.add(leg);
    }
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(6.0, 5.5, 24), concreteMat);
    crossBar.position.set(px, bridgeY + 86, bridgeZ);
    group.add(crossBar);

    // Bridge pylon warning beacon
    const bLight = new THREE.Mesh(beaconGeo, beaconMat);
    bLight.position.set(px, bridgeY + 106, bridgeZ);
    group.add(bLight);
    beacons.push({ mesh: bLight, phase: px * 0.02 });

    // Fan of stay cables
    for (let c = 1; c <= 6; c++) {
      for (const dir of [-1, 1]) {
        const deckOff = c * 18 * dir;
        const p1 = new THREE.Vector3(px, bridgeY + 94 - c * 4.5, bridgeZ + 10.2);
        const p2 = new THREE.Vector3(px + deckOff, bridgeY + 1.5, bridgeZ + 9.2);
        const len = p1.distanceTo(p2);
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, len, 4), cableMat);
        cable.position.copy(p1).add(p2).multiplyScalar(0.5);
        cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p2.clone().sub(p1).normalize());
        group.add(cable);

        const c2 = cable.clone();
        c2.position.z = bridgeZ - 9.2;
        group.add(c2);
      }
    }
  }

  // ---------- 4. Live Procedural Traffic (Cars + Headlights + Taillights) ----------
  const carCount = 190;
  const carBodyGeo = new THREE.BoxGeometry(2.1, 1.35, 4.4);
  const carMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b0, metalness: 0.65, roughness: 0.35 });
  const carMesh = new THREE.InstancedMesh(carBodyGeo, carMat, carCount);

  const headGeo = new THREE.BoxGeometry(1.65, 0.42, 0.6);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff3d0 });
  const headMesh = new THREE.InstancedMesh(headGeo, headMat, carCount);

  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2820 });
  const tailMesh = new THREE.InstancedMesh(headGeo, tailMat, carCount);

  const cars = [];
  for (let i = 0; i < carCount; i++) {
    const onBridge = i < 76;
    if (onBridge) {
      const dir = i % 2 === 0 ? 1 : -1;
      cars.push({
        axis: 'x',
        pos: -140 + rng() * 580,
        min: -140,
        max: 440,
        fixed: bridgeZ + dir * (3.2 + (i % 4 < 2 ? 0 : 3.2)),
        y: bridgeY + 2.3,
        speed: (22 + rng() * 14) * dir,
        dir
      });
    } else {
      // Coastal waterfront boulevard & cross avenues running north-south right in front of skyscrapers
      const lanePick = i % 3;
      const roadX = lanePick === 0 ? -136 : lanePick === 1 ? -196 : -256;
      const dir = i % 2 === 0 ? 1 : -1;
      cars.push({
        axis: 'z',
        pos: -350 + rng() * 650,
        min: -350,
        max: 300,
        fixed: roadX + dir * 3.1,
        y: baseY + 0.8,
        speed: (18 + rng() * 16) * dir,
        dir
      });
    }
  }

  group.add(carMesh, headMesh, tailMesh);

  const headColor = new THREE.Color(0xfff0c8).multiplyScalar(2.4);
  const tailColor = new THREE.Color(0xff2e24).multiplyScalar(2.6);
  headMat.color.copy(headColor);
  tailMat.color.copy(tailColor);

  function update(time, dt) {
    buildingUniforms.uTime.value = time;

    // Blink aviation beacons
    for (const b of beacons) {
      const on = Math.sin(time * 2.8 + b.phase) > 0.65;
      b.mesh.visible = on;
    }

    // Advance live traffic smoothly
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      c.pos += c.speed * dt;
      if (c.pos > c.max) c.pos = c.min;
      if (c.pos < c.min) c.pos = c.max;

      let cx, cz, ry;
      let hx, hz, tx, tz;
      if (c.axis === 'x') {
        cx = c.pos;
        cz = c.fixed;
        ry = Math.PI / 2;
        hx = cx + c.dir * 2.35;
        hz = cz;
        tx = cx - c.dir * 2.35;
        tz = cz;
      } else {
        cx = c.fixed;
        cz = c.pos;
        ry = 0;
        hx = cx;
        hz = cz + c.dir * 2.35;
        tx = cx;
        tz = cz - c.dir * 2.35;
      }

      dummy.position.set(cx, c.y, cz);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      carMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(hx, c.y + 0.05, hz);
      dummy.updateMatrix();
      headMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tx, c.y + 0.05, tz);
      dummy.updateMatrix();
      tailMesh.setMatrixAt(i, dummy.matrix);
    }

    carMesh.instanceMatrix.needsUpdate = true;
    headMesh.instanceMatrix.needsUpdate = true;
    tailMesh.instanceMatrix.needsUpdate = true;
  }

  function applyPreset(preset) {
    buildingUniforms.uSunDir.value.set(...preset.sunDir).normalize();
    buildingUniforms.uSunColor.value.setRGB(...preset.sunColor);
    buildingUniforms.uSunIntensity.value = preset.sunIntensity;
    buildingUniforms.uSkyZenith.value.setRGB(...preset.skyZenith);
    buildingUniforms.uSkyHorizon.value.setRGB(...preset.skyHorizon);
    buildingUniforms.uFogColor.value.setRGB(...preset.fogColor);
    buildingUniforms.uFogDensity.value = preset.fogDensity;
    buildingUniforms.uNightFactor.value = preset.ambientNight;
  }

  return { group, update, applyPreset, buildingCount: towerMatrices.length, carCount };
}
