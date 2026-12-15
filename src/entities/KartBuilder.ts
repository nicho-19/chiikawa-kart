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
    new THREE.PlaneGeometry(3.15, 4.1),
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

  // Mario Kart 8 Deluxe grade Clearcoat Enamel, Brushed Chrome & Carbon-Matte PBR materials
  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: cfg.kartPrimary,
    roughness: 0.26,
    metalness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
  });
  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: cfg.kartSecondary,
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.62,
    clearcoatRoughness: 0.2,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: cfg.kartAccent,
    roughness: 0.24,
    metalness: 0.28,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#EAF0F8',
    roughness: 0.16,
    metalness: 0.86,
  });
  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: '#A7B1C4',
    roughness: 0.32,
    metalness: 0.74,
  });
  const darkFrameMat = new THREE.MeshStandardMaterial({
    color: '#313548',
    roughness: 0.58,
    metalness: 0.2,
  });
  const seatLeatherMat = new THREE.MeshStandardMaterial({
    color: '#3B3A52',
    bumpMap: tex.seatFabricBump,
    bumpScale: 0.032,
    roughness: 0.72,
    metalness: 0.05,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#D8F2FF',
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.44,
  });

  const paintMaterials = [primaryMat, secondaryMat, accentMat];

  // Sculpted beveled lower chassis floorpan
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-0.54, -1.32);
  deckShape.quadraticCurveTo(-0.82, -1.24, -0.84, -0.52);
  deckShape.lineTo(-0.8, 0.74);
  deckShape.quadraticCurveTo(-0.74, 1.42, 0, 1.56);
  deckShape.quadraticCurveTo(0.74, 1.42, 0.8, 0.74);
  deckShape.lineTo(0.84, -0.52);
  deckShape.quadraticCurveTo(0.82, -1.24, 0.54, -1.32);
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

  // Sporty Front Aero Wing Splitter + side endplates under nose
  const frontWing = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.07, 0.34), secondaryMat);
  frontWing.position.set(0, 0.28, 1.46);
  chassisGroup.add(frontWing);
  const wingLip = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.035, 0.14), accentMat);
  wingLip.position.set(0, 0.32, 1.54);
  chassisGroup.add(wingLip);
  for (const side of [-1, 1]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.42), primaryMat);
    endplate.position.set(side * 0.75, 0.35, 1.44);
    chassisGroup.add(endplate);
  }

  // Streamlined clearcoat front hood & contoured dual racing stripes
  const noseMain = new THREE.Mesh(new THREE.SphereGeometry(0.68, 28, 20), primaryMat);
  noseMain.scale.set(1.06, 0.57, 1.62);
  noseMain.position.set(0, 0.63, 0.68);
  noseMain.castShadow = true;
  chassisGroup.add(noseMain);

  const hoodStripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.82, 8, 14), secondaryMat);
  hoodStripe.rotation.x = Math.PI / 2;
  hoodStripe.scale.set(1.0, 1.0, 0.4);
  hoodStripe.position.set(0, 0.89, 0.82);
  chassisGroup.add(hoodStripe);

  for (const sx of [-0.26, 0.26]) {
    const pinStripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.86, 4, 8), accentMat);
    pinStripe.rotation.x = Math.PI / 2;
    pinStripe.scale.set(1, 1, 0.45);
    pinStripe.position.set(sx, 0.86, 0.84);
    chassisGroup.add(pinStripe);
  }

  // Recessed chrome radiator grille slats at lower front nose
  const grilleRecess = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.14), darkFrameMat);
  grilleRecess.position.set(0, 0.52, 1.66);
  chassisGroup.add(grilleRecess);
  for (let g = -1; g <= 1; g++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.16), chromeMat);
    slat.position.set(0, 0.52 + g * 0.052, 1.67);
    chassisGroup.add(slat);
  }

  // Chrome-ringed nose emblem medallion + gold star core
  const noseBadgeRim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.028, 8, 20), chromeMat);
  noseBadgeRim.rotation.x = Math.PI * 0.42;
  noseBadgeRim.position.set(0, 0.74, 1.6);
  const noseBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 16), secondaryMat);
  noseBadge.rotation.x = Math.PI * 0.42;
  noseBadge.position.set(0, 0.73, 1.59);
  const noseStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), accentMat);
  noseStar.scale.set(1.1, 0.45, 1.1);
  noseStar.rotation.x = Math.PI * 0.42;
  noseStar.position.set(0, 0.76, 1.61);
  chassisGroup.add(noseBadgeRim, noseBadge, noseStar);

  // Sleek low-profile roadster bubble windshield + chrome trim rim (keeps driver face 100% clear!)
  const windshield = new THREE.Mesh(
    new THREE.SphereGeometry(0.38, 18, 12, 0, Math.PI, 0, Math.PI * 0.44),
    glassMat
  );
  windshield.scale.set(1.06, 0.68, 0.62);
  windshield.position.set(0, 0.88, 0.66);
  windshield.rotation.x = -0.32;
  chassisGroup.add(windshield);

  const shieldRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.022, 8, 22, Math.PI),
    chromeMat
  );
  shieldRim.scale.set(1.06, 0.68, 1.0);
  shieldRim.position.set(0, 0.88, 0.67);
  shieldRim.rotation.x = -0.32;
  chassisGroup.add(shieldRim);

  // Retro speedometer dashboard gauge pod with chrome bezel facing driver
  const gaugePod = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.08, 16), darkFrameMat);
  gaugePod.rotation.x = Math.PI * 0.35;
  gaugePod.position.set(0, 0.99, 0.58);
  const gaugeBezel = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.015, 6, 16), chromeMat);
  gaugeBezel.position.set(0, 1.005, 0.54);
  gaugeBezel.rotation.x = -0.45;
  const gaugeFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.125, 16),
    new THREE.MeshBasicMaterial({ map: tex.dashboardGauge })
  );
  gaugeFace.position.set(0, 1.005, 0.534);
  gaugeFace.rotation.x = -0.45;
  gaugeFace.rotation.y = Math.PI;
  chassisGroup.add(gaugePod, gaugeBezel, gaugeFace);

  // Cushioned wrap-around front bumper with chrome endcaps
  const bumper = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.105, 10, 24, Math.PI), secondaryMat);
  bumper.rotation.x = Math.PI / 2;
  bumper.position.set(0, 0.42, 1.2);
  chassisGroup.add(bumper);

  // Aerodynamic side pods with recessed air-intake scoops, side emblems, fenders & coilover shocks!
  const amberMat = new THREE.MeshStandardMaterial({
    color: '#FFB84D',
    emissive: '#E08A22',
    emissiveIntensity: 0.32,
    roughness: 0.25,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: '#F25E74',
    emissive: '#D63A52',
    emissiveIntensity: 0.48,
    roughness: 0.22,
  });

  for (const side of [-1, 1]) {
    // Sculpted side pod body
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.18, 10, 16), primaryMat);
    pod.rotation.x = Math.PI / 2;
    pod.scale.set(0.94, 1.0, 0.84);
    pod.position.set(side * 0.74, 0.52, -0.04);
    pod.castShadow = true;
    chassisGroup.add(pod);

    // Side air intake scoop housing at front of side pod
    const intakeRim = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.26), secondaryMat);
    intakeRim.position.set(side * 0.86, 0.52, 0.48);
    const intakeVoid = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.08), darkFrameMat);
    intakeVoid.position.set(side * 0.865, 0.52, 0.6);
    chassisGroup.add(intakeRim, intakeVoid);

    // Sleek side accent trim strip + circular racing number medallion
    const sideAccent = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.92, 6, 12), accentMat);
    sideAccent.rotation.x = Math.PI / 2;
    sideAccent.position.set(side * 0.9, 0.55, -0.04);
    chassisGroup.add(sideAccent);

    const sideBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.035, 14), secondaryMat);
    sideBadge.rotation.z = Math.PI / 2;
    sideBadge.position.set(side * 0.93, 0.56, 0.08);
    chassisGroup.add(sideBadge);

    // Double-wishbone chrome suspension arms + sculpted coilover springs
    for (const wz of [0.88, -0.86]) {
      const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.56, 8), chromeMat);
      upperArm.rotation.z = Math.PI / 2;
      upperArm.position.set(side * 0.68, 0.46, wz);
      const lowerArm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.56, 8), brushedSteelMat);
      lowerArm.rotation.z = Math.PI / 2;
      lowerArm.position.set(side * 0.68, 0.36, wz);
      chassisGroup.add(upperArm, lowerArm);

      // Coilover damper rod + stacked spring coils
      const damper = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.28, 8), chromeMat);
      damper.position.set(side * 0.72, 0.53, wz);
      damper.rotation.z = side * 0.34;
      chassisGroup.add(damper);
      for (let c = -1; c <= 1; c++) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.014, 6, 12), accentMat);
        coil.rotation.x = Math.PI / 2;
        coil.rotation.y = side * 0.34;
        coil.position.set(side * (0.72 - c * 0.02), 0.53 + c * 0.06, wz);
        chassisGroup.add(coil);
      }
    }

    // Curved front AND rear wheel fenders!
    const frontFender = new THREE.Mesh(
      new THREE.TorusGeometry(0.4, 0.055, 8, 16, Math.PI * 0.82),
      secondaryMat
    );
    frontFender.rotation.y = Math.PI / 2;
    frontFender.rotation.z = 0.24;
    frontFender.position.set(side * 0.94, 0.42, 0.88);
    chassisGroup.add(frontFender);

    const rearFender = new THREE.Mesh(
      new THREE.TorusGeometry(0.47, 0.058, 8, 16, Math.PI * 0.72),
      secondaryMat
    );
    rearFender.rotation.y = Math.PI / 2;
    rearFender.rotation.z = 0.36;
    rearFender.position.set(side * 1.0, 0.46, -0.86);
    chassisGroup.add(rearFender);

    // Chrome-bezeled front turn indicator pods
    const blinker = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), amberMat);
    blinker.position.set(side * 0.62, 0.62, 1.38);
    chassisGroup.add(blinker);

    // Chrome-bezeled ruby rear tail-lights!
    const tailBezel = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 14), chromeMat);
    tailBezel.position.set(side * 0.54, 0.69, -1.36);
    const tailLight = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), tailLightMat);
    tailLight.scale.set(1, 1, 0.65);
    tailLight.position.set(side * 0.54, 0.69, -1.37);
    chassisGroup.add(tailBezel, tailLight);
  }

  // Rear engine cowling, visible metallic V-twin turbo engine block & rear aero diffuser!
  const rearBody = new THREE.Mesh(new THREE.SphereGeometry(0.7, 24, 16), primaryMat);
  rearBody.scale.set(1.14, 0.66, 0.96);
  rearBody.position.set(0, 0.66, -0.84);
  rearBody.castShadow = true;
  chassisGroup.add(rearBody);

  // Sculpted mini engine block & twin chrome turbo air-intake funnels behind seat
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.42), brushedSteelMat);
  engineBlock.position.set(0, 0.9, -0.86);
  chassisGroup.add(engineBlock);
  for (const sx of [-0.19, 0.19]) {
    const cylHead = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.24, 12), darkFrameMat);
    cylHead.position.set(sx, 1.04, -0.88);
    cylHead.rotation.z = sx * 0.9;
    const intake = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.055, 0.14, 12), chromeMat);
    intake.position.set(sx * 1.18, 1.15, -0.88);
    intake.rotation.z = sx * 0.9;
    chassisGroup.add(cylHead, intake);
  }

  // Sculpted 3-fin rear diffuser under tail + F1 center brake lamp
  const diffuserBase = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.18, 0.24), darkFrameMat);
  diffuserBase.position.set(0, 0.34, -1.32);
  chassisGroup.add(diffuserBase);
  for (const fx of [-0.3, 0, 0.3]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.18, 0.28), brushedSteelMat);
    fin.position.set(fx, 0.34, -1.36);
    chassisGroup.add(fin);
  }
  const centerBrake = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.06), tailLightMat);
  centerBrake.position.set(0, 0.56, -1.44);
  chassisGroup.add(centerBrake);

  // Sport rear spoiler struts + sculpted dual-tone airfoil wing
  for (const sx of [-0.46, 0.46]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.072, 0.48, 10), secondaryMat);
    strut.position.set(sx, 1.03, -1.18);
    strut.rotation.x = -0.24;
    chassisGroup.add(strut);
  }
  const wing = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 1.24, 8, 14), accentMat);
  wing.rotation.z = Math.PI / 2;
  wing.scale.set(0.6, 1.0, 1.68);
  wing.position.set(0, 1.25, -1.26);
  chassisGroup.add(wing);

  for (const side of [-1, 1]) {
    const wingTip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.24, 0.4), primaryMat);
    wingTip.position.set(side * 0.67, 1.26, -1.26);
    chassisGroup.add(wingTip);
  }

  addCharacterKartFlair(chassisGroup, characterId, primaryMat, secondaryMat, accentMat, chromeMat);

  // Quilted leather bucket seat + side bolsters + polished chrome safety rollbar hoop!
  const seatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.18, 16), seatLeatherMat);
  seatBase.position.set(0, 0.56, -0.15);
  chassisGroup.add(seatBase);

  const seatBack = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.36, 8, 14), secondaryMat);
  seatBack.scale.set(1.16, 1.0, 0.38);
  seatBack.position.set(0, 0.94, -0.58);
  seatBack.rotation.x = -0.18;
  chassisGroup.add(seatBack);

  for (const side of [-1, 1]) {
    const bolster = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.32, 6, 10), seatLeatherMat);
    bolster.position.set(side * 0.36, 0.82, -0.44);
    bolster.rotation.x = -0.18;
    chassisGroup.add(bolster);
  }

  // Polished tubular chrome rollbar arch hugging behind seat back
  const rollbar = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.036, 8, 20, Math.PI), chromeMat);
  rollbar.position.set(0, 0.95, -0.66);
  rollbar.rotation.x = -0.2;
  chassisGroup.add(rollbar);

  // Glass-lensed warm headlights with deep chrome reflectors
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#FFF9DF',
    emissive: '#FFE8A0',
    emissiveIntensity: 0.46,
    roughness: 0.14,
  });
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 12), primaryMat);
    pod.scale.set(1, 0.96, 1.25);
    pod.position.set(side * 0.44, 0.69, 1.44);
    chassisGroup.add(pod);

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.026, 8, 16), chromeMat);
    bezel.position.set(side * 0.44, 0.69, 1.56);
    chassisGroup.add(bezel);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), headlightMat);
    bulb.scale.set(1, 1, 0.6);
    bulb.position.set(side * 0.44, 0.69, 1.56);
    chassisGroup.add(bulb);
  }

  // Chrome steering column + 3-spoke sport steering wheel!
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.5, 10), chromeMat);
  steerCol.position.set(0, 0.85, 0.54);
  steerCol.rotation.x = -0.68;
  chassisGroup.add(steerCol);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.99, 0.38);
  steeringWheel.rotation.x = -0.62;
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 10, 22), seatLeatherMat);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.055, 12), accentMat);
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelRing, wheelHub);
  for (const ang of [Math.PI * 0.15, Math.PI * 0.85, -Math.PI * 0.5]) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.024), chromeMat);
    spoke.position.set(Math.cos(ang) * 0.1, Math.sin(ang) * 0.1, 0);
    spoke.rotation.z = ang;
    steeringWheel.add(spoke);
  }
  chassisGroup.add(steeringWheel);

  // Flared twin chrome exhaust pipes with recessed dark interior & warm heat ring
  const exhaustPoints: THREE.Object3D[] = [];
  const pipeProfile = [
    new THREE.Vector2(0.09, 0.0),
    new THREE.Vector2(0.105, 0.46),
    new THREE.Vector2(0.155, 0.66),
    new THREE.Vector2(0.132, 0.68),
    new THREE.Vector2(0.082, 0.5),
  ];
  const pipeGeo = new THREE.LatheGeometry(pipeProfile, 16);
  const innerNozzleMat = new THREE.MeshStandardMaterial({
    color: '#252630',
    emissive: '#FF8642',
    emissiveIntensity: 0.22,
    roughness: 0.7,
  });

  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(pipeGeo, chromeMat);
    pipe.rotation.x = -Math.PI * 0.5 - 0.32;
    pipe.rotation.z = side * 0.12;
    pipe.position.set(side * 0.38, 0.68, -1.02);
    chassisGroup.add(pipe);

    const nozzle = new THREE.Mesh(new THREE.CircleGeometry(0.115, 12), innerNozzleMat);
    nozzle.position.set(side * 0.44, 0.88, -1.61);
    nozzle.rotation.y = Math.PI;
    nozzle.rotation.x = 0.32;
    chassisGroup.add(nozzle);

    const tip = new THREE.Object3D();
    tip.position.set(side * 0.44, 0.89, -1.64);
    chassisGroup.add(tip);
    exhaustPoints.push(tip);
  }

  // Four sculpted deep-dish rubber tires with chevron tread NormalMap, brake discs & calipers!
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#2A2E3B',
    normalMap: tex.tireTreadNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.82,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: '#FAF7F0',
    roughness: 0.22,
    metalness: 0.42,
    clearcoat: 0.58,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: '#E85A72',
    roughness: 0.32,
    metalness: 0.38,
  });

  const frontWheelSteers: THREE.Group[] = [];
  const wheelSpinners: THREE.Group[] = [];
  const rearWheelSparkPoints: THREE.Object3D[] = [];

  const wheelSpecs = [
    { x: -0.94, y: 0.38, z: 0.88, r: 0.36, w: 0.29, front: true },
    { x: 0.94, y: 0.38, z: 0.88, r: 0.36, w: 0.29, front: true },
    { x: -1.0, y: 0.44, z: -0.86, r: 0.43, w: 0.38, front: false },
    { x: 1.0, y: 0.44, z: -0.86, r: 0.43, w: 0.38, front: false },
  ];

  for (const ws of wheelSpecs) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(ws.x, ws.y, ws.z);

    // Non-spinning brake caliper + ventilated silver brake rotor disc behind spokes!
    const rotor = new THREE.Mesh(
      new THREE.CylinderGeometry(ws.r * 0.54, ws.r * 0.54, 0.04, 14),
      brushedSteelMat
    );
    rotor.rotation.z = Math.PI / 2;
    rotor.position.x = -Math.sign(ws.x) * (ws.w * 0.22);
    steerPivot.add(rotor);

    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(ws.w * 0.42, ws.r * 0.44, ws.r * 0.3),
      caliperMat
    );
    caliper.position.set(-Math.sign(ws.x) * (ws.w * 0.2), 0.08, -ws.r * 0.3);
    steerPivot.add(caliper);

    const spinner = new THREE.Group();

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(ws.r, ws.r, ws.w, 24), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinner.add(tire);

    for (const sx of [-ws.w * 0.42, ws.w * 0.42]) {
      const shoulder = new THREE.Mesh(new THREE.TorusGeometry(ws.r * 0.88, ws.r * 0.14, 8, 20), tireMat);
      shoulder.rotation.y = Math.PI / 2;
      shoulder.position.x = sx;
      spinner.add(shoulder);
    }

    // Colored racing rim pinstripe on outer face!
    const outerSign = Math.sign(ws.x);
    const pinstripe = new THREE.Mesh(
      new THREE.TorusGeometry(ws.r * 0.68, 0.022, 6, 20),
      accentMat
    );
    pinstripe.rotation.y = Math.PI / 2;
    pinstripe.position.x = outerSign * (ws.w * 0.48);
    spinner.add(pinstripe);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(ws.r * 0.62, ws.r * 0.62, ws.w + 0.03, 18), rimMat);
    rim.rotation.z = Math.PI / 2;
    spinner.add(rim);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(ws.r * 0.24, ws.r * 0.24, ws.w + 0.08, 12), accentMat);
    hub.rotation.z = Math.PI / 2;
    spinner.add(hub);

    const lugNut = new THREE.Mesh(new THREE.CylinderGeometry(ws.r * 0.11, ws.r * 0.11, ws.w + 0.11, 6), chromeMat);
    lugNut.rotation.z = Math.PI / 2;
    spinner.add(lugNut);

    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(ws.w + 0.055, ws.r * 0.56, 0.068), primaryMat);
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

  // 3. Cute sculpted manga Chiikawa Character sitting in the cockpit
  const character = buildCharacterRig(characterId);
  character.root.position.set(0, 0.68, -0.16);
  chassisGroup.add(character.root);

  // 4. Orbiting dizzy stars when hit
  const dizzyStarsGroup = new THREE.Group();
  dizzyStarsGroup.position.set(0, 2.48, -0.12);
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
  bubbleSprite.position.set(0, 2.95, 0);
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
  nameTagSprite.position.set(0, 2.45, 0);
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
    bubbleSprite.position.y = 2.95 + Math.sin(elapsedB * 7) * 0.08 + (1 - fade) * 0.25;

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
  accentMat: THREE.Material,
  chromeMat: THREE.Material
): void {
  if (id === 'hachiware') {
    for (const sx of [-0.58, 0.58]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 10), primaryMat);
      ear.position.set(sx, 1.44, -1.26);
      ear.rotation.z = -sx * 0.18;
      chassis.add(ear);
    }
  } else if (id === 'usagi') {
    // Turbo Carrot booster mounted atop rear spoiler!
    const carrot = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.52, 12),
      new THREE.MeshStandardMaterial({ color: '#F2853B', roughness: 0.38 })
    );
    carrot.rotation.x = -Math.PI / 2;
    carrot.position.set(0, 1.42, -1.22);
    const leafMat = new THREE.MeshStandardMaterial({ color: '#64C764', roughness: 0.52 });
    for (const a of [-0.35, 0, 0.35]) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.2, 6), leafMat);
      leaf.rotation.x = Math.PI / 2 + a * 0.5;
      leaf.rotation.z = a;
      leaf.position.set(a * 0.14, 1.42, -1.52);
      chassis.add(leaf);
    }
    chassis.add(carrot);
  } else if (id === 'kurimanju') {
    // Vintage oak sake-barrel turbo tank with gleaming brass hoops!
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.72, 16),
      new THREE.MeshStandardMaterial({ color: '#AA6E3E', roughness: 0.64 })
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(0, 1.0, -1.08);
    chassis.add(barrel);
    const brassMat = new THREE.MeshStandardMaterial({ color: '#E8BE54', roughness: 0.28, metalness: 0.65 });
    for (const bx of [-0.24, 0.24]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.022, 6, 16), brassMat);
      hoop.rotation.y = Math.PI / 2;
      hoop.position.set(bx, 1.0, -1.08);
      chassis.add(hoop);
    }
  } else if (id === 'rakko') {
    // Knight's gleaming gold-trimmed V-crest spoiler ornament + steel side aero blades!
    const shield = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), accentMat);
    shield.scale.set(1.25, 1.0, 0.38);
    shield.position.set(0, 1.44, -1.28);
    chassis.add(shield);
    for (const side of [-1, 1]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.55), chromeMat);
      blade.position.set(side * 0.88, 0.68, -0.36);
      blade.rotation.x = 0.14;
      chassis.add(blade);
    }
  } else if (id === 'shisa') {
    // Twin Okinawa warm festival lanterns hanging from curved side brackets!
    const lanMat = new THREE.MeshStandardMaterial({
      color: '#EA5E5E',
      emissive: '#CC4242',
      emissiveIntensity: 0.36,
      roughness: 0.42,
    });
    for (const sx of [-0.66, 0.66]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), lanMat);
      lan.scale.set(0.86, 1.24, 0.86);
      lan.position.set(sx, 1.08, -1.3);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 8), accentMat);
      cap.position.set(sx, 1.24, -1.3);
      chassis.add(lan, cap);
    }
  } else if (id === 'momonga') {
    // Sculpted multi-puff pastel cloud-wings flanking rear spoiler!
    for (const side of [-1, 1]) {
      for (const [dx, dy, r] of [
        [0, 0, 0.16],
        [0.14, 0.05, 0.12],
        [0.06, -0.07, 0.11],
      ]) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 10), secondaryMat);
        puff.scale.set(1.1, 0.82, 0.72);
        puff.position.set(side * (0.68 + dx), 1.3 + dy, -1.26);
        chassis.add(puff);
      }
    }
  } else if (id === 'chiikawa') {
    // Oversized cute sculpted strawberry-ribbon bow on rear wing + bear-ear hood studs!
    for (const sx of [-0.17, 0.17]) {
      const bow = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), primaryMat);
      bow.scale.set(1.35, 0.82, 0.5);
      bow.position.set(sx, 1.4, -1.27);
      bow.rotation.z = sx > 0 ? -0.18 : 0.18;
      chassis.add(bow);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), secondaryMat);
    knot.position.set(0, 1.4, -1.25);
    chassis.add(knot);
  } else if (id === 'kani') {
    // Cute twin red crab-pincer tips on rear spoiler!
    const crabMat = new THREE.MeshStandardMaterial({ color: '#EA6B6B', roughness: 0.4 });
    for (const side of [-1, 1]) {
      const claw = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), crabMat);
      claw.scale.set(0.85, 1.25, 0.75);
      claw.position.set(side * 0.64, 1.4, -1.26);
      claw.rotation.z = -side * 0.25;
      chassis.add(claw);
    }
  }
}
