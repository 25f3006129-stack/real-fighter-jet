import * as THREE from 'three';
import { createJetPBRTextures, createTitaniumTextures } from './textures.js';

// Builds a high-detail 5th-generation twin-engine stealth fighter ("VX-99 Valkyrie")
// Local axes: -Z forward (nose), +Y up (canopy), +X right wing
export function createFighterJet() {
  const root = new THREE.Group();
  const visual = new THREE.Group(); // inner group for subtle turbulence shake & camera framing
  root.add(visual);

  const jetTex = createJetPBRTextures();
  const tiTex = createTitaniumTextures();

  // Primary stealth RAM composite + satin painted metal
  const airframeMat = new THREE.MeshStandardMaterial({
    map: jetTex.map,
    metalnessMap: jetTex.metalnessMap,
    roughnessMap: jetTex.roughnessMap,
    bumpMap: jetTex.bumpMap,
    bumpScale: 0.06,
    metalness: 0.72,
    roughness: 0.62,
    envMapIntensity: 1.45
  });

  // Darker RAM accent (chines, intake lips, spine trims, nose radome)
  const radomeMat = new THREE.MeshStandardMaterial({
    color: 0x3b414a,
    roughnessMap: jetTex.roughnessMap,
    bumpMap: jetTex.bumpMap,
    bumpScale: 0.025,
    metalness: 0.34,
    roughness: 0.56,
    envMapIntensity: 1.15
  });

  // Bare brushed heat-blued titanium (exhaust shrouds, vectoring nozzles, gun shroud)
  const titaniumMat = new THREE.MeshStandardMaterial({
    map: tiTex.map,
    roughnessMap: tiTex.roughnessMap,
    bumpMap: tiTex.bumpMap,
    bumpScale: 0.04,
    metalness: 0.94,
    roughness: 0.34,
    envMapIntensity: 1.75
  });

  // Accent high-contrast squadron stripe (muted tactical amber-orange)
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xd97d28,
    metalness: 0.25,
    roughness: 0.44,
    envMapIntensity: 1.1
  });

  // Real stealth gold-iridescent tinted glass canopy
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2922c,
    metalness: 0.32,
    roughness: 0.08,
    transmission: 0.42,
    transparent: true,
    opacity: 0.86,
    ior: 1.54,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    iridescence: 0.95,
    iridescenceIOR: 1.62,
    envMapIntensity: 2.2
  });

  const darkDuctMat = new THREE.MeshStandardMaterial({
    color: 0x0c0f14,
    roughness: 0.88,
    metalness: 0.2
  });

  // ---------- 1. Lofted Chined Stealth Fuselage ----------
  // Cross-sections from nose tip (-Z) to tail (-10.8 .. +9.2)
  const sections = [
    { z: -10.8, rx: 0.04, ryTop: 0.03, ryBot: 0.03, chine: 0.0 },
    { z: -9.5, rx: 0.46, ryTop: 0.30, ryBot: 0.22, chine: 0.38 },
    { z: -7.8, rx: 0.82, ryTop: 0.56, ryBot: 0.36, chine: 0.56 },
    { z: -5.6, rx: 1.24, ryTop: 0.78, ryBot: 0.48, chine: 0.66 },
    { z: -3.2, rx: 1.88, ryTop: 0.92, ryBot: 0.56, chine: 0.72 },
    { z: -0.6, rx: 2.28, ryTop: 0.96, ryBot: 0.60, chine: 0.68 },
    { z: 2.2, rx: 2.18, ryTop: 0.92, ryBot: 0.58, chine: 0.58 },
    { z: 5.0, rx: 1.88, ryTop: 0.76, ryBot: 0.50, chine: 0.48 },
    { z: 7.4, rx: 1.56, ryTop: 0.60, ryBot: 0.42, chine: 0.34 }
  ];

  const radialSegs = 22;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const v = i / (sections.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      // Diamond-chined stealth cross-section
      const chineBoost = Math.pow(Math.abs(cos), 3.0) * s.chine * 0.42;
      const x = cos * (s.rx + chineBoost);
      let y = sin >= 0 ? sin * s.ryTop : sin * s.ryBot;
      // Flatten underside slightly for stealth weapons bay
      if (sin < -0.25) y *= 0.86;
      // Crisp horizontal chine edge pinch
      if (Math.abs(sin) < 0.14) y *= 0.38;

      positions.push(x, y, s.z);
      uvs.push(u * 2.0, v * 2.0);
    }
  }

  const rowStride = radialSegs + 1;
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * rowStride + j;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const fuseGeo = new THREE.BufferGeometry();
  fuseGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  fuseGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  fuseGeo.setIndex(indices);
  fuseGeo.computeVertexNormals();
  const fuselage = new THREE.Mesh(fuseGeo, airframeMat);
  visual.add(fuselage);

  // Sharp dielectric radome nose tip
  const noseTipGeo = new THREE.ConeGeometry(0.46, 2.25, 16);
  noseTipGeo.rotateX(-Math.PI / 2);
  noseTipGeo.scale(1.0, 0.58, 1.0);
  const noseTip = new THREE.Mesh(noseTipGeo, radomeMat);
  noseTip.position.set(0, 0.02, -10.55);
  visual.add(noseTip);

  // Pitot probe / air data boom
  const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.65, 6), titaniumMat);
  pitot.rotation.x = Math.PI / 2;
  pitot.position.set(0, 0.02, -11.9);
  visual.add(pitot);

  // ---------- 2. Cockpit Tub, Pilot, HUD Glass & Gold Stealth Canopy ----------
  const cockpitTub = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.45, 2.95), darkDuctMat);
  cockpitTub.position.set(0, 0.62, -4.35);
  visual.add(cockpitTub);

  // Ejection seat headrest & pilot helmet
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.45), radomeMat);
  seat.position.set(0, 0.96, -3.72);
  seat.rotation.x = -0.22;
  visual.add(seat);

  const pilotHelmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.25, metalness: 0.55 })
  );
  pilotHelmet.position.set(0, 1.18, -4.08);
  visual.add(pilotHelmet);

  // Pilot visor sheen
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0x111820, metalness: 0.95, roughness: 0.1 })
  );
  visor.position.set(0, 1.18, -4.16);
  visor.rotation.x = Math.PI * 0.48;
  visual.add(visor);

  // Glowing green cockpit HUD combiner glass
  const hudGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.32),
    new THREE.MeshBasicMaterial({
      color: 0x62ffda,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide
    })
  );
  hudGlass.position.set(0, 1.12, -5.05);
  hudGlass.rotation.x = -0.52;
  visual.add(hudGlass);

  // Glowing cockpit MFD screens
  const mfdMat = new THREE.MeshBasicMaterial({ color: 0x3ef2c6 });
  for (const ox of [-0.26, 0, 0.26]) {
    const mfd = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.14), mfdMat);
    mfd.position.set(ox, 0.88, -5.02);
    mfd.rotation.x = -0.35;
    visual.add(mfd);
  }

  // Teardrop gold-tinted stealth canopy bubble
  const canopyGeo = new THREE.SphereGeometry(1.0, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.58);
  canopyGeo.scale(0.68, 0.92, 2.38);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.66, -4.25);
  visual.add(canopy);

  // Canopy bow frame
  const canopyFrame = new THREE.Mesh(
    new THREE.TorusGeometry(0.67, 0.045, 8, 22, Math.PI),
    radomeMat
  );
  canopyFrame.position.set(0, 0.68, -4.95);
  canopyFrame.scale.set(1.0, 1.24, 1.0);
  visual.add(canopyFrame);

  // ---------- 3. Twin Diverterless Supersonic Intakes (DSI) ----------
  for (const side of [-1, 1]) {
    const intakeOuter = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.96, 4.9), airframeMat);
    intakeOuter.position.set(side * 1.48, -0.06, -1.85);
    intakeOuter.rotation.z = side * -0.14;
    visual.add(intakeOuter);

    // Dark recessed duct mouth
    const duct = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.72, 0.55), darkDuctMat);
    duct.position.set(side * 1.48, -0.05, -4.18);
    duct.rotation.z = side * -0.14;
    visual.add(duct);

    // Metallic DSI compression bump
    const bump = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), radomeMat);
    bump.scale.set(0.55, 0.85, 1.4);
    bump.position.set(side * 1.08, -0.05, -4.22);
    visual.add(bump);

    // Engine nacelle spine hump running aft
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.92, 7.6, 16), airframeMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.scale.set(1.0, 1.0, 0.82);
    nacelle.position.set(side * 1.06, 0.08, 3.6);
    visual.add(nacelle);
  }

  // ---------- 4. Trapezoidal Stealth Main Wings + Control Surfaces ----------
  const createSweptPanel = (pts, thickness = 0.14) => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelThickness: thickness * 0.42,
      bevelSize: 0.12,
      bevelSegments: 2
    });
    g.rotateX(Math.PI / 2);
    // Normalize UVs nicely so PBR panel lines map cleanly
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * 0.18, uv.getY(i) * 0.18);
    }
    return g;
  };

  const ailerons = [];
  const stabilators = [];
  const rudders = [];

  for (const side of [-1, 1]) {
    // Main wing (diamond stealth leading/trailing edge alignment)
    const wingGeo = createSweptPanel(
      [
        [side * 1.55, -2.55],
        [side * 7.85, 2.55],
        [side * 7.65, 4.05],
        [side * 1.65, 4.25]
      ],
      0.13
    );
    const wing = new THREE.Mesh(wingGeo, airframeMat);
    wing.position.set(0, 0.06, 0);
    visual.add(wing);

    // Tactical orange squadron flash stripe near wingtip
    const tipStripe = new THREE.Mesh(createSweptPanel(
      [
        [side * 6.55, 1.5],
        [side * 7.12, 1.98],
        [side * 7.02, 4.04],
        [side * 6.45, 4.06]
      ],
      0.15
    ), stripeMat);
    tipStripe.position.set(0, 0.065, 0);
    visual.add(tipStripe);

    // Deflectable Aileron / Flaperon
    const ailPivot = new THREE.Group();
    ailPivot.position.set(side * 4.9, 0.0, 4.08);
    const ailMesh = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.09, 0.82), radomeMat);
    ailMesh.position.set(0, 0, 0.42);
    ailPivot.add(ailMesh);
    visual.add(ailPivot);
    ailerons.push({ pivot: ailPivot, side });

    // Wingtip missile launch rail + dummy AIM-9X style sidewinder
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 2.4), radomeMat);
    rail.position.set(side * 7.82, 0.0, 3.25);
    visual.add(rail);

    const wMissile = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.75, 10), titaniumMat);
    wMissile.rotation.x = Math.PI / 2;
    wMissile.position.set(side * 7.82, -0.14, 3.1);
    visual.add(wMissile);

    // Canted Twin Vertical Stabilizers (stealth V-tail canted 28 degrees outward)
    const finGroup = new THREE.Group();
    finGroup.position.set(side * 1.58, 0.45, 4.75);
    finGroup.rotation.z = side * -0.49;

    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.75, 3.25);
    finShape.lineTo(3.15, 3.25);
    finShape.lineTo(3.35, 0);
    finShape.closePath();

    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.06,
      bevelSegments: 2
    });
    finGeo.rotateY(-Math.PI / 2);
    finGeo.translate(0.055, 0, -1.35);
    const finMesh = new THREE.Mesh(finGeo, airframeMat);
    finGroup.add(finMesh);

    // Tail cap accent stripe
    const capStripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 1.48), stripeMat);
    capStripe.position.set(0, 3.05, 1.08);
    finGroup.add(capStripe);

    // Articulated Rudder
    const rudPivot = new THREE.Group();
    rudPivot.position.set(0, 1.45, 1.85);
    const rudMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.65, 0.62), radomeMat);
    rudMesh.position.set(0, 0, 0.3);
    rudPivot.add(rudMesh);
    finGroup.add(rudPivot);
    rudders.push(rudPivot);

    visual.add(finGroup);

    // All-moving Horizontal Stabilators
    const stabPivot = new THREE.Group();
    stabPivot.position.set(side * 1.95, 0.04, 6.25);
    const stabGeo = createSweptPanel(
      [
        [0, -1.05],
        [side * 3.1, 0.65],
        [side * 2.95, 1.78],
        [0, 1.72]
      ],
      0.1
    );
    const stabMesh = new THREE.Mesh(stabGeo, airframeMat);
    stabPivot.add(stabMesh);
    visual.add(stabPivot);
    stabilators.push(stabPivot);
  }

  // ---------- 5. Twin Articulated Thrust-Vectoring Exhaust Nozzles & Afterburner ----------
  const nozzles = [];
  const abCores = [];
  const abCones = [];
  const abDiamonds = [];

  const abCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffe4b8,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const abPlumeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        if (uIntensity <= 0.01) discard;
        // vUv.y = 0 at nozzle exit -> 1 at tip
        float t = 1.0 - vUv.y;
        float core = pow(max(0.0, abs(dot(vNormal, vViewDir))), 1.35);

        // Oscillating supersonic Mach shock diamonds
        float wave = sin(t * 26.0 - uTime * 36.0) * 0.5 + 0.5;
        float diamonds = pow(wave, 3.0) * (1.0 - t) * 1.45;
        float flicker = 0.88 + 0.12 * sin(uTime * 54.0 + t * 14.0);

        vec3 innerBlue = vec3(0.45, 0.85, 1.9);
        vec3 hotWhite = vec3(2.8, 2.6, 2.2);
        vec3 outerOrange = vec3(2.4, 0.72, 0.16);

        vec3 col = mix(outerOrange, innerBlue, smoothstep(0.15, 0.75, core));
        col = mix(col, hotWhite, clamp(diamonds * 0.75 + pow(core, 2.8) * (1.0 - t), 0.0, 1.0));

        float alpha = pow(1.0 - t, 1.15) * core * (0.65 + diamonds * 0.55) * uIntensity * flicker;
        gl_FragColor = vec4(col * alpha * 1.4, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  for (const side of [-1, 1]) {
    const nozPivot = new THREE.Group();
    nozPivot.position.set(side * 1.06, 0.06, 7.25);

    // Titanium shroud collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, 0.9, 18), titaniumMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = 0.35;
    nozPivot.add(collar);

    // Overlapping turkey-feather exhaust petals
    const petals = 12;
    for (let p = 0; p < petals; p++) {
      const a = (p / petals) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.07, 1.15), titaniumMat);
      petal.position.set(Math.cos(a) * 0.66, Math.sin(a) * 0.66, 1.05);
      petal.rotation.z = a + Math.PI / 2;
      petal.rotation.x = -0.14;
      nozPivot.add(petal);
    }

    // Inner glowing flame holder ring
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.56, 18), abCoreMat);
    core.position.z = 0.95;
    nozPivot.add(core);
    abCores.push(core);

    // Afterburner volumetric shock-diamond cone
    const plumeGeo = new THREE.CylinderGeometry(0.06, 0.58, 7.8, 18, 16, true);
    plumeGeo.rotateX(Math.PI / 2);
    plumeGeo.translate(0, 0, 4.95);
    const plume = new THREE.Mesh(plumeGeo, abPlumeMat);
    nozPivot.add(plume);
    abCones.push(plume);

    // Inner tight blue-white Mach diamond chain
    const diamondGroup = new THREE.Group();
    for (let d = 0; d < 4; d++) {
      const dm = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28 - d * 0.045, 0),
        new THREE.MeshBasicMaterial({
          color: d % 2 === 0 ? 0xaee6ff : 0xffcc88,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      dm.scale.set(1.0, 1.0, 2.2);
      dm.position.z = 1.9 + d * 1.18;
      diamondGroup.add(dm);
      abDiamonds.push(dm);
    }
    nozPivot.add(diamondGroup);

    visual.add(nozPivot);
    nozzles.push(nozPivot);
  }

  // Real dynamic point light emitted by afterburners onto tail & titanium shrouds
  const abLight = new THREE.PointLight(0xff8e3c, 0, 32, 1.8);
  abLight.position.set(0, 0.35, 9.8);
  visual.add(abLight);

  // Navigation & anti-collision strobe lights
  const redNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff2a22 })
  );
  redNav.position.set(-7.82, 0.14, 2.75);
  visual.add(redNav);

  const greenNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x26ff78 })
  );
  greenNav.position.set(7.82, 0.14, 2.75);
  visual.add(greenNav);

  const tailStrobe = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  tailStrobe.position.set(-2.95, 3.65, 6.25);
  visual.add(tailStrobe);

  // ---------- 6. Retractable Tricycle Landing Gear + Dorsal Airbrake + Landing Lights ----------
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9, metalness: 0.05 });
  const gearPivots = [];
  const wheels = [];

  // Nose landing gear strut + dual wheels + landing spotlight
  const noseGearPivot = new THREE.Group();
  noseGearPivot.position.set(0, -0.45, -6.2);
  const noseStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.95, 8), titaniumMat);
  noseStrut.position.y = -0.95;
  noseGearPivot.add(noseStrut);
  const noseWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.34, 12), tireMat);
  noseWheel.rotation.z = Math.PI / 2;
  noseWheel.position.y = -1.82;
  noseGearPivot.add(noseWheel);
  wheels.push(noseWheel);

  const landingLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff8df })
  );
  landingLamp.position.set(0, -0.58, -0.22);
  noseGearPivot.add(landingLamp);
  visual.add(noseGearPivot);
  gearPivots.push(noseGearPivot);

  // Twin main landing gear struts + wheels under wing roots
  for (const side of [-1, 1]) {
    const mainPivot = new THREE.Group();
    mainPivot.position.set(side * 2.15, -0.42, 1.25);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 2.05, 8), titaniumMat);
    strut.position.y = -1.0;
    mainPivot.add(strut);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.44, 14), tireMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 0.22, -1.78, 0);
    mainPivot.add(wheel);
    wheels.push(wheel);

    // Gear bay door hinged beside strut
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 1.75), radomeMat);
    door.position.set(side * 0.45, -0.1, 0);
    door.rotation.z = side * -1.1;
    mainPivot.add(door);

    visual.add(mainPivot);
    gearPivots.push(mainPivot);
  }

  // Real dynamic landing spotlight illuminating the runway at night/storms
  const landingLight = new THREE.SpotLight(0xfff4d4, 0, 120, Math.PI / 5, 0.55, 1.4);
  landingLight.position.set(0, -1.0, -6.4);
  landingLight.target.position.set(0, -8.0, -45.0);
  visual.add(landingLight, landingLight.target);

  // Articulated dorsal airbrake panel behind canopy spine
  const brakePivot = new THREE.Group();
  brakePivot.position.set(0, 0.92, -0.2);
  const brakePanel = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.11, 2.25), radomeMat);
  brakePanel.position.set(0, 0.06, 1.12);
  brakePivot.add(brakePanel);
  visual.add(brakePivot);

  // Wingtip vortex world anchor markers
  const leftTip = new THREE.Object3D();
  leftTip.position.set(-7.8, 0.06, 3.6);
  const rightTip = new THREE.Object3D();
  rightTip.position.set(7.8, 0.06, 3.6);
  const leftExhaust = new THREE.Object3D();
  leftExhaust.position.set(-1.06, 0.06, 9.2);
  const rightExhaust = new THREE.Object3D();
  rightExhaust.position.set(1.06, 0.06, 9.2);
  visual.add(leftTip, rightTip, leftExhaust, rightExhaust);

  function applyLivery(spec) {
    if (!spec || !spec.livery) return;
    airframeMat.color.setHex(spec.livery.baseColor);
    stripeMat.color.setHex(spec.livery.stripeColor);
    radomeMat.color.setHex(spec.livery.radomeColor);
    canopyMat.color.setHex(spec.livery.canopyColor);
  }

  function updateVisuals(time, throttle, pitchInput, rollInput, yawInput, extra = {}) {
    const abActive = extra.afterburner ?? throttle > 0.55;
    const gearProgress = extra.gearProgress ?? 0;
    const airbrakeProgress = extra.airbrakeProgress ?? 0;
    const canopyOpen = extra.canopyOpen ?? 0;
    const groundSpeed = extra.onGround ? extra.airspeed || 0 : 0;

    // Control surfaces deflect smoothly
    for (const a of ailerons) {
      a.pivot.rotation.x = rollInput * a.side * 0.42;
    }
    for (const s of stabilators) {
      s.rotation.x = -pitchInput * 0.34;
    }
    for (const r of rudders) {
      r.rotation.y = yawInput * 0.38;
    }
    // Thrust-vectoring nozzles gimbal slightly with pitch & yaw
    for (const n of nozzles) {
      n.rotation.x = pitchInput * 0.22;
      n.rotation.y = yawInput * 0.14;
    }

    // Retractable landing gear animation & wheel roll
    for (const gp of gearPivots) {
      gp.rotation.x = (1.0 - gearProgress) * 1.48;
      gp.visible = gearProgress > 0.06;
    }
    if (groundSpeed > 0.5) {
      for (const w of wheels) w.rotation.x += groundSpeed * 0.03;
    }
    landingLamp.visible = gearProgress > 0.5;
    landingLight.intensity = gearProgress > 0.5 ? 24.0 : 0.0;

    // Dorsal airbrake hinge
    brakePivot.rotation.x = airbrakeProgress * 0.92;

    // Canopy hinge tilts slightly open when parked slow on runway
    canopy.position.y = 0.66 + canopyOpen * 0.24;
    canopy.rotation.x = -canopyOpen * 0.36;

    // Afterburner engagement
    const ab = abActive ? THREE.MathUtils.clamp((throttle - 0.35) / 0.65, 0.35, 1.0) : Math.max(0, (throttle - 0.72) / 0.28) * 0.38;
    abPlumeMat.uniforms.uTime.value = time;
    abPlumeMat.uniforms.uIntensity.value = ab * (0.85 + 0.15 * Math.sin(time * 41.0));
    abCoreMat.opacity = Math.max(0.14, ab * 0.96);

    const plumeLen = 0.45 + ab * 0.96 + Math.sin(time * 47.0) * 0.05 * ab;
    for (const c of abCones) {
      c.scale.set(0.85 + ab * 0.3, 0.85 + ab * 0.3, plumeLen);
    }
    for (let i = 0; i < abDiamonds.length; i++) {
      const pulse = 0.82 + 0.18 * Math.sin(time * 38.0 + i * 1.4);
      abDiamonds[i].material.opacity = Math.max(0, ab - 0.16) * 0.92 * pulse;
    }

    abLight.intensity = ab * 12.0;

    // Strobe flash every ~1.2s
    const flash = Math.sin(time * 5.2) > 0.94 ? 1.0 : 0.08;
    tailStrobe.visible = flash > 0.5;
  }

  // Enable real directional shadows & self-shadowing across all solid aircraft parts
  visual.traverse((obj) => {
    if (obj.isMesh && obj.material && !obj.material.transparent && obj.material.blending !== THREE.AdditiveBlending) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  // Soft grounded contact AO oval shadow beneath landing gear/fuselage on runway
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 128;
  aoCanvas.height = 128;
  const aoCtx = aoCanvas.getContext('2d');
  const aoGrad = aoCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  aoGrad.addColorStop(0, 'rgba(4,6,10,0.62)');
  aoGrad.addColorStop(0.6, 'rgba(4,6,10,0.28)');
  aoGrad.addColorStop(1, 'rgba(4,6,10,0.0)');
  aoCtx.fillStyle = aoGrad;
  aoCtx.fillRect(0, 0, 128, 128);
  const aoTex = new THREE.CanvasTexture(aoCanvas);
  const jetContactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(17.5, 22.5),
    new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4
    })
  );
  jetContactShadow.rotation.x = -Math.PI / 2;
  jetContactShadow.position.set(0, -2.52, 0.2);
  jetContactShadow.visible = false;
  visual.add(jetContactShadow);

  return {
    root,
    visual,
    jetContactShadow,
    leftTip,
    rightTip,
    leftExhaust,
    rightExhaust,
    applyLivery,
    updateVisuals
  };
}
