import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { getComicBubbleTexture, getProceduralTextures } from '../textures/ProceduralTextures';
import { CharacterId } from '../types/game';
import { buildCharacterRig, CharacterRig } from './CharacterBuilder';

export interface KartVisualRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  character: CharacterRig;
  steeringWheel: THREE.Group;
  frontWheelSteers: THREE.Group[];
  wheelSpinners: THREE.Group[];
  exhaustPoints: THREE.Object3D[];
  rearWheelSparkPoints: THREE.Object3D[];
  contactShadow: THREE.Mesh;
  dizzyStarsGroup: THREE.Group;
  trailAnchor: THREE.Group;
  rescueCloudGroup: THREE.Group;
  showComicBubble: (text: string, accentColor: string, duration?: number) => void;
  setPlayerNameTag: (name: string, accentColor: string, isHost?: boolean) => void;
  updateBubble: (dt: number) => void;
  setInvincibleVisual: (active: boolean, elapsed: number) => void;
  setOpacityBlink: (blinking: boolean, elapsed: number) => void;
}

export function buildKartVisual(characterId: CharacterId): KartVisualRig {
  const cfg = CHARACTERS[characterId];
  const tex = getProceduralTextures();

  const root = new THREE.Group();

  // 1. Soft ground-hugging Contact Shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 3.95),
    new THREE.MeshBasicMaterial({
      map: tex.contactShadow,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  // 2. Main Chassis Group
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  // Upgraded Nintendo Mario Kart 8 grade Clearcoat Enamel & Brushed Chrome PBR materials!
  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: cfg.kartPrimary,
    roughness: 0.3,
    metalness: 0.1,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
  });
  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: cfg.kartSecondary,
    roughness: 0.36,
    metalness: 0.04,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: cfg.kartAccent,
    roughness: 0.26,
    metalness: 0.24,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#E6ECF5',
    roughness: 0.18,
    metalness: 0.82,
  });
  const darkFrameMat = new THREE.MeshStandardMaterial({
    color: '#363A4F',
    roughness: 0.62,
    metalness: 0.15,
  });
  const seatLeatherMat = new THREE.MeshStandardMaterial({
    color: '#3D3D54',
    bumpMap: tex.seatFabricBump,
    bumpScale: 0.03,
    roughness: 0.74,
    metalness: 0.04,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#D8F2FF',
    roughness: 0.1,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.46,
  });

  const paintMaterials = [primaryMat, secondaryMat, accentMat];

  // Sculpted beveled lower chassis deck
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-0.52, -1.25);
  deckShape.quadraticCurveTo(-0.78, -1.2, -0.82, -0.5);
  deckShape.lineTo(-0.78, 0.72);
  deckShape.quadraticCurveTo(-0.72, 1.38, 0, 1.52);
  deckShape.quadraticCurveTo(0.72, 1.38, 0.78, 0.72);
  deckShape.lineTo(0.82, -0.5);
  deckShape.quadraticCurveTo(0.78, -1.2, 0.52, -1.25);
  deckShape.closePath();

  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 4,
  });
  deckGeo.rotateX(Math.PI / 2);
  const deckMesh = new THREE.Mesh(deckGeo, darkFrameMat);
  deckMesh.position.set(0, 0.48, 0);
  deckMesh.castShadow = true;
  chassisGroup.add(deckMesh);

  // Streamlined clearcoat front hood & racing stripe fairing
  const noseMain = new THREE.Mesh(new THREE.SphereGeometry(0.66, 26, 20), primaryMat);
  noseMain.scale.set(1.04, 0.58, 1.58);
  noseMain.position.set(0, 0.62, 0.68);
  noseMain.castShadow = true;
  chassisGroup.add(noseMain);

  const hoodStripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.78, 8, 14), secondaryMat);
  hoodStripe.rotation.x = Math.PI / 2;
  hoodStripe.scale.set(1.0, 1.0, 0.42);
  hoodStripe.position.set(0, 0.88, 0.8);
  chassisGroup.add(hoodStripe);

  // Chrome-ringed nose emblem badge
  const noseBadgeRim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.025, 8, 18), chromeMat);
  noseBadgeRim.rotation.x = Math.PI * 0.42;
  noseBadgeRim.position.set(0, 0.73, 1.57);
  const noseBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.04, 16), accentMat);
  noseBadge.rotation.x = Math.PI * 0.42;
  noseBadge.position.set(0, 0.72, 1.56);
  chassisGroup.add(noseBadgeRim, noseBadge);

  // Sleek low-profile roadster windshield + chrome trim rim (keeps driver face 100% clear!)
  const windshield = new THREE.Mesh(
    new THREE.SphereGeometry(0.38, 18, 12, 0, Math.PI, 0, Math.PI * 0.44),
    glassMat
  );
  windshield.scale.set(1.06, 0.68, 0.62);
  windshield.position.set(0, 0.88, 0.66);
  windshield.rotation.x = -0.32;
  chassisGroup.add(windshield);

  const shieldRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.02, 8, 22, Math.PI),
    chromeMat
  );
  shieldRim.scale.set(1.06, 0.68, 1.0);
  shieldRim.position.set(0, 0.88, 0.67);
  shieldRim.rotation.x = -0.32;
  chassisGroup.add(shieldRim);

  // Detailed retro speedometer dashboard gauge facing the driver!
  const gaugePod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.075, 16), darkFrameMat);
  gaugePod.rotation.x = Math.PI * 0.35;
  gaugePod.position.set(0, 0.99, 0.58);
  const gaugeFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.125, 16),
    new THREE.MeshBasicMaterial({ map: tex.dashboardGauge })
  );
  gaugeFace.position.set(0, 1.005, 0.535);
  gaugeFace.rotation.x = -0.45;
  gaugeFace.rotation.y = Math.PI;
  chassisGroup.add(gaugePod, gaugeFace);

  // Cushioned wrap-around front bumper with chrome bolts
  const bumper = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.11, 10, 24, Math.PI), secondaryMat);
  bumper.rotation.x = Math.PI / 2;
  bumper.position.set(0, 0.42, 1.18);
  chassisGroup.add(bumper);

  // Aerodynamic side pods, metallic suspension wishbones, coil springs & curved wheel fenders
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.15, 10, 16), primaryMat);
    pod.rotation.x = Math.PI / 2;
    pod.scale.set(0.92, 1.0, 0.82);
    pod.position.set(side * 0.72, 0.52, -0.04);
    pod.castShadow = true;
    chassisGroup.add(pod);

    const sideAccent = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.88, 6, 12), accentMat);
    sideAccent.rotation.x = Math.PI / 2;
    sideAccent.position.set(side * 0.86, 0.56, 0.04);
    chassisGroup.add(sideAccent);

    for (const wz of [0.88, -0.86]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.56, 8), chromeMat);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(side * 0.68, 0.42, wz);
      chassisGroup.add(arm);

      const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.24, 8), accentMat);
      spring.position.set(side * 0.7, 0.52, wz);
      spring.rotation.z = side * 0.35;
      chassisGroup.add(spring);
    }

    const frontFender = new THREE.Mesh(
      new THREE.TorusGeometry(0.39, 0.055, 8, 16, Math.PI * 0.82),
      secondaryMat
    );
    frontFender.rotation.y = Math.PI / 2;
    frontFender.rotation.z = 0.25;
    frontFender.position.set(side * 0.94, 0.42, 0.88);
    chassisGroup.add(frontFender);

    // Subtle ruby rear tail-lights!
    const tailLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 8),
      new THREE.MeshStandardMaterial({
        color: '#F25E74',
        emissive: '#D63A52',
        emissiveIntensity: 0.45,
        roughness: 0.22,
      })
    );
    tailLight.position.set(side * 0.52, 0.68, -1.36);
    chassisGroup.add(tailLight);
  }

  // Rear engine housing & character-unique custom spoiler
  const rearBody = new THREE.Mesh(new THREE.SphereGeometry(0.68, 22, 16), primaryMat);
  rearBody.scale.set(1.12, 0.68, 0.92);
  rearBody.position.set(0, 0.66, -0.82);
  rearBody.castShadow = true;
  chassisGroup.add(rearBody);

  for (const sx of [-0.46, 0.46]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.072, 0.46, 10), secondaryMat);
    strut.position.set(sx, 1.02, -1.16);
    strut.rotation.x = -0.24;
    chassisGroup.add(strut);
  }
  const wing = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 1.18, 8, 14), accentMat);
  wing.rotation.z = Math.PI / 2;
  wing.scale.set(0.62, 1.0, 1.65);
  wing.position.set(0, 1.24, -1.24);
  chassisGroup.add(wing);

  addCharacterKartFlair(chassisGroup, characterId, primaryMat, secondaryMat, accentMat);

  // Quilted leather bucket seat + cushioned headrest
  const seatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.18, 16), seatLeatherMat);
  seatBase.position.set(0, 0.56, -0.15);
  chassisGroup.add(seatBase);

  const seatBack = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.36, 8, 14), secondaryMat);
  seatBack.scale.set(1.15, 1.0, 0.4);
  seatBack.position.set(0, 0.94, -0.58);
  seatBack.rotation.x = -0.18;
  chassisGroup.add(seatBack);

  // Glass-lensed warm headlights
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#FFF9DF',
    emissive: '#FFE8A0',
    emissiveIntensity: 0.42,
    roughness: 0.18,
  });
  for (const side of [-1, 1]) {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.18, 0.1, 14), chromeMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(side * 0.42, 0.68, 1.48);
    chassisGroup.add(bezel);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), headlightMat);
    bulb.position.set(side * 0.42, 0.68, 1.52);
    chassisGroup.add(bulb);
  }

  // Steering column + sculpted steering wheel
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.52, 10), chromeMat);
  steerCol.position.set(0, 0.88, 0.52);
  steerCol.rotation.x = -0.68;
  chassisGroup.add(steerCol);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.99, 0.38);
  steeringWheel.rotation.x = -0.62;
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.042, 10, 20), seatLeatherMat);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12), accentMat);
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelRing, wheelHub);
  chassisGroup.add(steeringWheel);

  // Flared twin chrome exhaust pipes with recessed dark interior
  const exhaustPoints: THREE.Object3D[] = [];
  const pipeProfile = [
    new THREE.Vector2(0.09, 0.0),
    new THREE.Vector2(0.1, 0.45),
    new THREE.Vector2(0.145, 0.64),
    new THREE.Vector2(0.125, 0.66),
    new THREE.Vector2(0.08, 0.48),
  ];
  const pipeGeo = new THREE.LatheGeometry(pipeProfile, 14);
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(pipeGeo, chromeMat);
    pipe.rotation.x = -Math.PI * 0.5 - 0.32;
    pipe.rotation.z = side * 0.12;
    pipe.position.set(side * 0.38, 0.66, -1.0);
    chassisGroup.add(pipe);

    const tip = new THREE.Object3D();
    tip.position.set(side * 0.42, 0.88, -1.62);
    chassisGroup.add(tip);
    exhaustPoints.push(tip);
  }

  // Four sculpted rubber tires with real chevron tread NormalMap + sporty brake calipers!
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#2B2F3C',
    normalMap: tex.tireTreadNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.82,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: '#FAF7F0',
    roughness: 0.24,
    metalness: 0.36,
    clearcoat: 0.5,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: '#E85A72',
    roughness: 0.35,
    metalness: 0.35,
  });

  const frontWheelSteers: THREE.Group[] = [];
  const wheelSpinners: THREE.Group[] = [];
  const rearWheelSparkPoints: THREE.Object3D[] = [];

  const wheelSpecs = [
    { x: -0.94, y: 0.38, z: 0.88, r: 0.36, w: 0.29, front: true },
    { x: 0.94, y: 0.38, z: 0.88, r: 0.36, w: 0.29, front: true },
    { x: -1.0, y: 0.44, z: -0.86, r: 0.43, w: 0.37, front: false },
    { x: 1.0, y: 0.44, z: -0.86, r: 0.43, w: 0.37, front: false },
  ];

  for (const ws of wheelSpecs) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(ws.x, ws.y, ws.z);

    // Non-spinning brake caliper peeking behind spokes!
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(ws.w * 0.55, ws.r * 0.44, ws.r * 0.32), caliperMat);
    caliper.position.set(Math.sign(ws.x) * -0.05, 0.06, -ws.r * 0.32);
    steerPivot.add(caliper);

    const spinner = new THREE.Group();

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(ws.r, ws.r, ws.w, 22), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinner.add(tire);

    for (const sx of [-ws.w * 0.42, ws.w * 0.42]) {
      const shoulder = new THREE.Mesh(new THREE.TorusGeometry(ws.r * 0.88, ws.r * 0.14, 8, 18), tireMat);
      shoulder.rotation.y = Math.PI / 2;
      shoulder.position.x = sx;
      spinner.add(shoulder);
    }

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(ws.r * 0.62, ws.r * 0.62, ws.w + 0.04, 16), rimMat);
    rim.rotation.z = Math.PI / 2;
    spinner.add(rim);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(ws.r * 0.24, ws.r * 0.24, ws.w + 0.08, 12), accentMat);
    hub.rotation.z = Math.PI / 2;
    spinner.add(hub);

    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(ws.w + 0.055, ws.r * 0.56, 0.065), primaryMat);
      const a = (s / 5) * Math.PI * 2;
      spoke.position.set(0, Math.cos(a) * ws.r * 0.28, Math.sin(a) * ws.r * 0.28);
      spoke.rotation.x = a;
      spinner.add(spoke);
    }

    steerPivot.add(spinner);
    chassisGroup.add(steerPivot);

    wheelSpinners.push(spinner);
    if (ws.front) {
      frontWheelSteers.push(steerPivot);
    } else {
      const sparkPt = new THREE.Object3D();
      sparkPt.position.set(ws.x * 1.04, 0.14, ws.z - 0.36);
      chassisGroup.add(sparkPt);
      rearWheelSparkPoints.push(sparkPt);
    }
  }

  // 3. Cute sculpted plush Character sitting in the cockpit
  const character = buildCharacterRig(characterId);
  character.root.position.set(0, 0.68, -0.16);
  chassisGroup.add(character.root);

  // 4. Orbiting dizzy stars when hit
  const dizzyStarsGroup = new THREE.Group();
  dizzyStarsGroup.position.set(0, 2.42, -0.12);
  dizzyStarsGroup.visible = false;
  const starMat = new THREE.MeshStandardMaterial({
    color: '#F8D458',
    emissive: '#E5B228',
    emissiveIntensity: 0.7,
    roughness: 0.28,
  });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), starMat);
    star.position.set(Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68);
    dizzyStarsGroup.add(star);
  }
  chassisGroup.add(dizzyStarsGroup);

  // 5. Rear item trailing defense anchor
  const trailAnchor = new THREE.Group();
  trailAnchor.position.set(0, 0.7, -2.32);
  root.add(trailAnchor);

  // 6. Cute fluffy rescue cloud
  const rescueCloudGroup = new THREE.Group();
  rescueCloudGroup.position.set(0, 3.15, 0);
  rescueCloudGroup.visible = false;
  const cloudMat = new THREE.MeshStandardMaterial({ color: '#FAF7F2', roughness: 0.78 });
  for (const [px, py, pz, r] of [
    [0, 0, 0, 0.62],
    [-0.52, -0.08, 0, 0.45],
    [0.52, -0.08, 0, 0.45],
    [0, 0.2, 0.25, 0.44],
  ]) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), cloudMat);
    puff.position.set(px, py, pz);
    rescueCloudGroup.add(puff);
  }
  const tether = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8),
    new THREE.MeshBasicMaterial({ color: '#F5D462' })
  );
  tether.position.y = -1.2;
  rescueCloudGroup.add(tether);
  chassisGroup.add(rescueCloudGroup);

  // 7. 3D Comic Speech Bubble Sprite above character's head
  const bubbleMat = new THREE.SpriteMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    opacity: 0,
  });
  const bubbleSprite = new THREE.Sprite(bubbleMat);
  bubbleSprite.position.set(0, 2.9, 0);
  bubbleSprite.visible = false;
  bubbleSprite.renderOrder = 20;
  root.add(bubbleSprite);

  // 7b. Floating 3D Player Nameplate Sprite (used for online human friends!)
  const nameTagMat = new THREE.SpriteMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const nameTagSprite = new THREE.Sprite(nameTagMat);
  nameTagSprite.position.set(0, 2.38, 0);
  nameTagSprite.scale.set(2.3, 0.56, 1);
  nameTagSprite.visible = false;
  nameTagSprite.renderOrder = 15;
  root.add(nameTagSprite);

  const setPlayerNameTag = (name: string, accentColor: string, isHost = false) => {
    const c = document.createElement('canvas');
    c.width = 384;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);

    const label = `${isHost ? '👑 ' : '★ '}${name}`;
    ctx.font = '900 34px "Rounded Mplus 1c", "PingFang SC", "Microsoft YaHei", sans-serif';
    const textW = Math.min(320, Math.ceil(ctx.measureText(label).width));
    const pillW = Math.max(150, textW + 46);
    const pillH = 62;
    const px = (c.width - pillW) * 0.5;
    const py = (c.height - pillH) * 0.5;
    const r = pillH * 0.5;

    ctx.fillStyle = 'rgba(255, 253, 249, 0.94)';
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, r);
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = '#3C2A3E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, c.width * 0.5, c.height * 0.5 + 2, 320);

    const tagTex = new THREE.CanvasTexture(c);
    tagTex.colorSpace = THREE.SRGBColorSpace;
    tagTex.needsUpdate = true;
    nameTagMat.map = tagTex;
    nameTagMat.needsUpdate = true;
    nameTagSprite.visible = true;
  };

  let bubbleTimer = 0;
  let bubbleDuration = 1.4;

  const showComicBubble = (text: string, accentColor: string, duration = 1.45) => {
    bubbleMat.map = getComicBubbleTexture(text, accentColor);
    bubbleMat.needsUpdate = true;
    bubbleDuration = duration;
    bubbleTimer = duration;
    bubbleSprite.visible = true;
  };

  const updateBubble = (dt: number) => {
    if (bubbleTimer <= 0) return;
    bubbleTimer = Math.max(0, bubbleTimer - dt);
    const elapsedB = bubbleDuration - bubbleTimer;
    let scale = 1.0;
    if (elapsedB < 0.16) {
      scale = THREE.MathUtils.lerp(0.25, 1.12, elapsedB / 0.16);
    } else if (elapsedB < 0.28) {
      scale = THREE.MathUtils.lerp(1.12, 1.0, (elapsedB - 0.16) / 0.12);
    }
    const fade = bubbleTimer < 0.25 ? bubbleTimer / 0.25 : 1.0;
    bubbleMat.opacity = fade;
    bubbleSprite.scale.set(2.55 * scale, 1.12 * scale, 1);
    bubbleSprite.position.y = 2.9 + Math.sin(elapsedB * 7) * 0.08 + (1 - fade) * 0.25;

    if (bubbleTimer <= 0) {
      bubbleSprite.visible = false;
    }
  };

  const baseEmissive = new THREE.Color(0x000000);
  const setInvincibleVisual = (active: boolean, elapsed: number) => {
    if (active) {
      const hue = (elapsed * 1.7) % 1;
      paintMaterials.forEach((m, idx) => {
        const c = new THREE.Color().setHSL((hue + idx * 0.18) % 1, 0.82, 0.56);
        m.emissive.copy(c);
        m.emissiveIntensity = 0.72;
      });
    } else {
      paintMaterials.forEach((m) => {
        m.emissive.copy(baseEmissive);
        m.emissiveIntensity = 0;
      });
    }
  };

  const setOpacityBlink = (blinking: boolean, elapsed: number) => {
    chassisGroup.visible = blinking ? Math.floor(elapsed * 16) % 2 === 0 : true;
  };

  return {
    root,
    chassisGroup,
    character,
    steeringWheel,
    frontWheelSteers,
    wheelSpinners,
    exhaustPoints,
    rearWheelSparkPoints,
    contactShadow,
    dizzyStarsGroup,
    trailAnchor,
    rescueCloudGroup,
    showComicBubble,
    setPlayerNameTag,
    updateBubble,
    setInvincibleVisual,
    setOpacityBlink,
  };
}

function addCharacterKartFlair(
  chassis: THREE.Group,
  id: CharacterId,
  primaryMat: THREE.Material,
  secondaryMat: THREE.Material,
  accentMat: THREE.Material
): void {
  if (id === 'hachiware') {
    for (const sx of [-0.55, 0.55]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.24, 10), primaryMat);
      ear.position.set(sx, 1.38, -1.24);
      chassis.add(ear);
    }
  } else if (id === 'usagi') {
    const carrot = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.42, 10),
      new THREE.MeshStandardMaterial({ color: '#F2853B', roughness: 0.42 })
    );
    carrot.rotation.x = -Math.PI / 2;
    carrot.position.set(0, 1.38, -1.22);
    const leaf = new THREE.Mesh(
      new THREE.ConeGeometry(0.08, 0.16, 6),
      new THREE.MeshStandardMaterial({ color: '#6CC76B', roughness: 0.55 })
    );
    leaf.rotation.x = Math.PI / 2;
    leaf.position.set(0, 1.38, -1.48);
    chassis.add(carrot, leaf);
  } else if (id === 'kurimanju') {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.66, 14),
      new THREE.MeshStandardMaterial({ color: '#B07645', roughness: 0.68 })
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(0, 0.92, -1.06);
    chassis.add(barrel);
  } else if (id === 'rakko') {
    const shield = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), accentMat);
    shield.scale.set(1.2, 1.0, 0.4);
    shield.position.set(0, 1.38, -1.26);
    chassis.add(shield);
  } else if (id === 'shisa') {
    const lanMat = new THREE.MeshStandardMaterial({
      color: '#EA5E5E',
      emissive: '#CC4242',
      emissiveIntensity: 0.3,
      roughness: 0.45,
    });
    for (const sx of [-0.62, 0.62]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), lanMat);
      lan.scale.set(0.85, 1.2, 0.85);
      lan.position.set(sx, 1.12, -1.28);
      chassis.add(lan);
    }
  } else if (id === 'momonga') {
    // Cute cloud-wing tips on rear spoiler!
    for (const sx of [-0.64, 0.64]) {
      const cloudWing = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), secondaryMat);
      cloudWing.scale.set(1.15, 0.75, 0.7);
      cloudWing.position.set(sx, 1.28, -1.24);
      chassis.add(cloudWing);
    }
  } else if (id === 'chiikawa' || id === 'kani') {
    for (const sx of [-0.14, 0.14]) {
      const bow = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), primaryMat);
      bow.scale.set(1.3, 0.8, 0.5);
      bow.position.set(sx, 1.36, -1.25);
      chassis.add(bow);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), secondaryMat);
    knot.position.set(0, 1.36, -1.24);
    chassis.add(knot);
  }
}
