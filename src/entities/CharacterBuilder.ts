import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { getCharacterFaceTextures } from '../textures/CharacterFaces';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { CharacterId, ExpressionType } from '../types/game';
import { getLoadedCharacterAsset } from './CharacterModels';

const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: '#432F2B',
  side: THREE.BackSide,
});

function addToonOutline(mesh: THREE.Mesh, scaleExpand = 1.048): void {
  const outline = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  outline.scale.setScalar(scaleExpand);
  outline.renderOrder = -1;
  mesh.add(outline);
}

// Shared sculpted Lathe geometries so all 8 characters have adorable, plush mochi proportions
let cachedMochiBodyGeo: THREE.LatheGeometry | null = null;
let cachedMochiHeadGeo: THREE.LatheGeometry | null = null;
let cachedBunnyEarGeo: THREE.LatheGeometry | null = null;

function getMochiBodyGeo(): THREE.LatheGeometry {
  if (cachedMochiBodyGeo) return cachedMochiBodyGeo;
  // Plump pear-shaped Chiikawa mochi belly (wide soft bottom, cozy taper to neck)
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16; // 0 bottom -> 1 top
    const y = t * 0.7;
    const bulge = Math.sin(t * Math.PI);
    const belly = 1 + (1 - t) * 0.24;
    const r = Math.max(0.002, bulge * 0.365 * belly);
    pts.push(new THREE.Vector2(r, y));
  }
  cachedMochiBodyGeo = new THREE.LatheGeometry(pts, 24);
  cachedMochiBodyGeo.computeVertexNormals();
  return cachedMochiBodyGeo;
}

function getMochiHeadGeo(): THREE.LatheGeometry {
  if (cachedMochiHeadGeo) return cachedMochiHeadGeo;
  // Signature soft "bun-cheek" silhouette: plump wider lower cheeks + gently rounded crown!
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20; // 0 chin -> 1 crown
    const angle = (t - 0.5) * Math.PI;
    const y = Math.sin(angle) * 0.445;
    // Slight adorable cheek fullness below equator
    const cheekBoost = 1 + 0.085 * Math.exp(-Math.pow((t - 0.36) / 0.24, 2));
    const r = Math.max(0.002, Math.cos(angle) * 0.475 * cheekBoost);
    pts.push(new THREE.Vector2(r, y));
  }
  cachedMochiHeadGeo = new THREE.LatheGeometry(pts, 28);
  cachedMochiHeadGeo.computeVertexNormals();
  return cachedMochiHeadGeo;
}

function getBunnyEarGeo(): THREE.LatheGeometry {
  if (cachedBunnyEarGeo) return cachedBunnyEarGeo;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.002, 0.0),
    new THREE.Vector2(0.088, 0.06),
    new THREE.Vector2(0.118, 0.24),
    new THREE.Vector2(0.115, 0.44),
    new THREE.Vector2(0.092, 0.58),
    new THREE.Vector2(0.052, 0.65),
    new THREE.Vector2(0.002, 0.68),
  ];
  cachedBunnyEarGeo = new THREE.LatheGeometry(pts, 18);
  cachedBunnyEarGeo.computeVertexNormals();
  return cachedBunnyEarGeo;
}

export interface CharacterRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  leftEar: THREE.Group;
  rightEar: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tail: THREE.Group | null;
  propGroup: THREE.Group | null;
  setExpression: (expr: ExpressionType) => void;
  updateAnimation: (opts: {
    dt: number;
    elapsed: number;
    steerAngle: number;
    speedRatio: number;
    isAirborne: boolean;
    isCheering: boolean;
    isHit: boolean;
    isTaunting?: boolean;
    tauntProgress?: number;
  }) => void;
}

export function buildCharacterRig(id: CharacterId): CharacterRig {
  const loaded = getLoadedCharacterAsset(id);
  if (loaded) {
    return buildGlbCharacterRig(id, loaded);
  }
  return buildProceduralCharacterRig(id);
}

function buildGlbCharacterRig(
  id: CharacterId,
  asset: NonNullable<ReturnType<typeof getLoadedCharacterAsset>>
): CharacterRig {
  const cfg = CHARACTERS[id];
  const tex = getProceduralTextures();

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Clone pre-processed GLB character scene (reusing shared geometries for blazing FPS!)
  const model = asset.template.clone(true);
  model.scale.setScalar(1.06);
  model.position.set(0, 0.01, 0.0);
  bodyPivot.add(model);

  // Clone Head's material so each racer can switch its 6 facial expressions independently!
  let headMat: THREE.MeshPhysicalMaterial | null = null;
  model.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj.name === '__outline__') return;
    const mat = obj.material as THREE.MeshPhysicalMaterial;
    if (mat && mat.map && !headMat) {
      headMat = mat.clone();
      obj.material = headMat;
    }
  });

  // Grab articulated GLB parts (already joint-recentered in CharacterModels.ts!)
  const earLObj = model.getObjectByName('Ear_L');
  const earRObj = model.getObjectByName('Ear_R');
  const earInnerL = model.getObjectByName('EarInner_L');
  const earInnerR = model.getObjectByName('EarInner_R');
  const armLObj = model.getObjectByName('Arm_L');
  const armRObj = model.getObjectByName('Arm_R');
  const tailObj = model.getObjectByName('Tail_Big') ?? model.getObjectByName('Tail');

  // Record rest transforms so animations smoothly oscillate around each part's natural pose
  const baseArmLRotX = armLObj?.rotation.x ?? 0;
  const baseArmRRotX = armRObj?.rotation.x ?? 0;
  const baseEarLRotX = earLObj?.rotation.x ?? 0;
  const baseEarRRotX = earRObj?.rotation.x ?? 0;
  const baseTailRotY = tailObj?.rotation.y ?? 0;

  // Keep beloved signature mini-props on Kurimanju ("酒" cup) & Chiikawa (pink pochette)
  let propGroup: THREE.Group | null = null;
  if (id === 'kurimanju' && armRObj) {
    propGroup = new THREE.Group();
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.105, 0.095, 0.17, 14),
      new THREE.MeshPhysicalMaterial({ map: tex.sakeCup, roughness: 0.3, clearcoat: 0.5 })
    );
    addToonOutline(cup, 1.08);
    const liquid = new THREE.Mesh(
      new THREE.CircleGeometry(0.088, 12),
      new THREE.MeshStandardMaterial({ color: '#E8A848', roughness: 0.2 })
    );
    liquid.rotation.x = -Math.PI / 2;
    liquid.position.y = 0.078;
    propGroup.add(cup, liquid);
    propGroup.position.set(0.06, -0.14, 0.14);
    armRObj.add(propGroup);
  }

  // Head crown anchor (used by PodiumScene to place the golden champion crown cleanly on top!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.78, 0.0);
  bodyPivot.add(headGroup);

  const dummyEarL = new THREE.Group();
  const dummyEarR = new THREE.Group();
  const dummyArmL = new THREE.Group();
  const dummyArmR = new THREE.Group();

  let currentExpr: ExpressionType = 'normal';
  const setExpression = (expr: ExpressionType) => {
    if (currentExpr === expr) return;
    currentExpr = expr;
    if (headMat && asset.expressionTextures) {
      headMat.map = asset.expressionTextures[expr];
      headMat.needsUpdate = true;
    }
  };

  let smoothYaw = 0;

  const updateAnimation: CharacterRig['updateAnimation'] = ({
    dt,
    elapsed,
    steerAngle,
    speedRatio,
    isAirborne,
    isCheering,
    isHit,
    isTaunting = false,
    tauntProgress = 0,
  }) => {
    // Expressive mochi body turns toward corners & dances on taunts/victory!
    let targetYaw = steerAngle * 0.44;
    if (isCheering) targetYaw = Math.sin(elapsed * 4.2) * 0.28;
    else if (isTaunting) targetYaw = Math.sin(tauntProgress * Math.PI * 3) * 0.45;

    smoothYaw += (targetYaw - smoothYaw) * (1 - Math.exp(-dt * 11));
    bodyPivot.rotation.y = smoothYaw;

    const tauntBounce = isTaunting ? Math.abs(Math.sin(tauntProgress * Math.PI * 4)) * 0.18 : 0;
    const bounceAmp = isCheering ? 0.12 : 0.02 + speedRatio * 0.026;
    const bounceFreq = isCheering ? 9.5 : 10 + speedRatio * 8;
    bodyPivot.position.y = Math.sin(elapsed * bounceFreq) * bounceAmp + tauntBounce;
    bodyPivot.rotation.z = isHit
      ? Math.sin(elapsed * 22) * 0.24
      : isTaunting
        ? Math.sin(tauntProgress * Math.PI * 4) * 0.2
        : -steerAngle * 0.15 + Math.sin(elapsed * 3.5) * 0.03;

    // Articulated Ears wiggle dynamically with wind, jumps & taunts!
    const earBack = isAirborne ? -0.36 : -(speedRatio * (cfg.earStyle === 'rabbit' ? 0.34 : 0.14));
    const earAmp = isTaunting ? 0.32 : cfg.earStyle === 'rabbit' ? 0.15 : 0.07;
    const earFreq = isTaunting ? 18 : 11 + speedRatio * 9;
    const earWig = Math.sin(elapsed * earFreq) * earAmp;

    if (earLObj) earLObj.rotation.x = baseEarLRotX + earBack + earWig;
    if (earRObj) earRObj.rotation.x = baseEarRRotX + earBack - earWig * 0.9;
    if (earInnerL) earInnerL.rotation.x = baseEarLRotX + earBack + earWig;
    if (earInnerR) earInnerR.rotation.x = baseEarRRotX + earBack - earWig * 0.9;

    // Articulated Arms reach forward to steer or shoot upward in cheers & taunts!
    if (armLObj && armRObj) {
      if (isCheering) {
        armLObj.rotation.x = baseArmLRotX - 1.45 + Math.sin(elapsed * 11) * 0.35;
        armRObj.rotation.x = baseArmRRotX - 1.45 - Math.sin(elapsed * 11) * 0.35;
        armLObj.rotation.z = -0.35;
        armRObj.rotation.z = 0.35;
      } else if (isTaunting) {
        if (id === 'kurimanju') {
          armRObj.rotation.x = baseArmRRotX - 1.45;
          armLObj.rotation.x = baseArmLRotX - 0.55;
        } else {
          armLObj.rotation.x = baseArmLRotX - 1.35 + Math.sin(elapsed * 18) * 0.38;
          armRObj.rotation.x = baseArmRRotX - 1.35 - Math.sin(elapsed * 18) * 0.38;
        }
        armLObj.rotation.z = -0.3;
        armRObj.rotation.z = 0.3;
      } else {
        // Seated driving grip reaching gently toward steering wheel!
        armLObj.rotation.x = baseArmLRotX - 0.85 - steerAngle * 0.28;
        armRObj.rotation.x = baseArmRRotX - 0.85 + steerAngle * 0.28;
        armLObj.rotation.z = 0.22;
        armRObj.rotation.z = -0.22;
      }
    }

    if (tailObj) {
      const wagFreq = isTaunting && id === 'momonga' ? 20 : 6 + speedRatio * 8;
      const wagAmp = isTaunting && id === 'momonga' ? 0.52 : 0.2;
      tailObj.rotation.y = baseTailRotY + Math.sin(elapsed * wagFreq) * wagAmp;
    }
  };

  return {
    root,
    headGroup,
    leftEar: dummyEarL,
    rightEar: dummyEarR,
    leftArm: dummyArmL,
    rightArm: dummyArmR,
    tail: null,
    propGroup,
    setExpression,
    updateAnimation,
  };
}

function buildProceduralCharacterRig(id: CharacterId): CharacterRig {
  const cfg = CHARACTERS[id];
  const faces = getCharacterFaceTextures(id);
  const tex = getProceduralTextures();

  const root = new THREE.Group();

  // Velvety plush / soft matte figurine PBR materials with subtle micro-felt normal + sheen!
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: cfg.bodyColor,
    normalMap: tex.plushNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.8,
    metalness: 0.0,
    sheen: 0.45,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color('#FFF8FA'),
  });

  const secMat =
    id === 'kurimanju'
      ? new THREE.MeshPhysicalMaterial({
          // Warm roasted-chestnut glazed pastry cap sheen!
          color: cfg.secondaryColor,
          roughness: 0.42,
          metalness: 0.02,
          clearcoat: 0.38,
          clearcoatRoughness: 0.36,
        })
      : new THREE.MeshPhysicalMaterial({
          color: cfg.secondaryColor,
          normalMap: tex.plushNormal,
          normalScale: new THREE.Vector2(0.2, 0.2),
          roughness: 0.76,
          metalness: 0.0,
          sheen: 0.38,
          sheenRoughness: 0.75,
          sheenColor: new THREE.Color('#FFFFFF'),
        });

  const earInnerMat = new THREE.MeshStandardMaterial({
    color: cfg.earInnerColor,
    roughness: 0.82,
    metalness: 0.0,
  });

  // 1. Sculpted pear-shaped plush mochi body
  const torso = new THREE.Mesh(getMochiBodyGeo(), bodyMat);
  torso.scale.set(1.06, 1.0, 0.94);
  torso.position.set(0, -0.02, 0);
  torso.castShadow = true;
  addToonOutline(torso, 1.052);
  root.add(torso);

  // Cute stubby seated plush feet peeking forward!
  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), bodyMat);
    foot.scale.set(1.0, 0.72, 1.32);
    foot.position.set(side * 0.2, 0.07, 0.28);
    addToonOutline(foot, 1.09);
    root.add(foot);
  }

  // 2. Character-signature apparel & accessories on torso!
  if (id === 'chiikawa') {
    // Iconic Pink Bear Pochette (ポシェット) crossbody bag!
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.024, 8, 24),
      new THREE.MeshStandardMaterial({ color: '#9E6D4C', roughness: 0.78 })
    );
    strap.position.set(0, 0.34, 0.02);
    strap.rotation.set(0.32, 0.55, 0.65);
    root.add(strap);

    const bagMat = new THREE.MeshStandardMaterial({ color: '#F792B6', roughness: 0.62 });
    const bag = new THREE.Group();
    bag.position.set(-0.34, 0.22, 0.22);
    bag.rotation.y = -0.45;
    const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), bagMat);
    pouch.scale.set(1.12, 0.95, 0.62);
    addToonOutline(pouch, 1.1);
    bag.add(pouch);
    for (const bx of [-0.095, 0.095]) {
      const bEar = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), bagMat);
      bEar.position.set(bx, 0.11, 0);
      bag.add(bEar);
    }
    const clasp = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 8, 8),
      new THREE.MeshStandardMaterial({ color: '#F8DC68', roughness: 0.35 })
    );
    clasp.position.set(0, 0.01, 0.085);
    bag.add(clasp);
    root.add(bag);
  } else if (id === 'hachiware') {
    // Hachiware's cozy sky-blue crossbody pouch
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.022, 8, 24),
      new THREE.MeshStandardMaterial({ color: '#4B86BD', roughness: 0.75 })
    );
    strap.position.set(0, 0.34, 0.02);
    strap.rotation.set(0.32, -0.55, -0.65);
    root.add(strap);

    const pouch = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.18, 0.11),
      new THREE.MeshStandardMaterial({ color: '#69ADE3', roughness: 0.65 })
    );
    pouch.position.set(0.34, 0.22, 0.22);
    pouch.rotation.y = 0.45;
    addToonOutline(pouch, 1.09);
    root.add(pouch);
  } else if (id === 'momonga') {
    // Cloud-like fluffy chest fur ruff (3 soft interlocking puffs)
    const ruffOffsets = [
      [0, 0.54, 0.19, 0.17],
      [-0.17, 0.52, 0.15, 0.145],
      [0.17, 0.52, 0.15, 0.145],
    ];
    for (const [rx, ry, rz, rr] of ruffOffsets) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(rr, 14, 12), bodyMat);
      puff.scale.set(1.1, 0.72, 0.85);
      puff.position.set(rx, ry, rz);
      addToonOutline(puff, 1.08);
      root.add(puff);
    }
  } else if (id === 'shisa') {
    // Shisa's cheerful red ramen-apprentice bandana bib!
    const scarfMat = new THREE.MeshStandardMaterial({ color: '#E25A58', roughness: 0.68 });
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.06, 10, 22), scarfMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.54, 0.03);
    addToonOutline(collar, 1.09);
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 4), scarfMat);
    knot.rotation.z = Math.PI;
    knot.rotation.y = Math.PI / 4;
    knot.position.set(0, 0.42, 0.34);
    root.add(collar, knot);
  } else if (id === 'rakko') {
    // Master Rakko's noble flowing cape with golden clasp medallion!
    const capeMat = new THREE.MeshStandardMaterial({
      color: '#6E6158',
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.082, 10, 24), capeMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 0.56, 0.02);
    addToonOutline(scarf, 1.08);

    const clasp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.075, 0.04, 14),
      new THREE.MeshStandardMaterial({ color: '#F2CA52', roughness: 0.28, metalness: 0.48 })
    );
    clasp.rotation.x = Math.PI / 2;
    clasp.position.set(0, 0.54, 0.38);

    const cape = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 0.62, 16, 1, true, Math.PI * 0.62, Math.PI * 0.76),
      capeMat
    );
    cape.position.set(0, 0.32, -0.15);
    cape.rotation.x = 0.28;
    root.add(scarf, clasp, cape);
  } else if (id === 'kani') {
    // Furuhonya's cute little hardcover sky-blue book strapped at side!
    const book = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.22, 0.17),
      new THREE.MeshStandardMaterial({ color: '#8DC8EC', roughness: 0.55 })
    );
    book.position.set(-0.37, 0.26, 0.08);
    book.rotation.z = 0.2;
    addToonOutline(book, 1.1);
    root.add(book);
  }

  // 3. Sculpted Bun-Cheek Head Pivot
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.87, 0.02);
  root.add(headGroup);

  const headMesh = new THREE.Mesh(getMochiHeadGeo(), bodyMat);
  headMesh.scale.set(1.09, 1.0, 0.96);
  headMesh.castShadow = true;
  addToonOutline(headMesh, 1.046);
  headGroup.add(headMesh);

  // Back-of-head signature color cap for Hachiware / Kurimanju
  if (id === 'hachiware' || id === 'kurimanju') {
    const capGeo = new THREE.SphereGeometry(
      0.482,
      24,
      18,
      0,
      Math.PI * 2,
      0,
      id === 'hachiware' ? Math.PI * 0.54 : Math.PI * 0.47
    );
    const cap = new THREE.Mesh(capGeo, secMat);
    cap.scale.set(1.07, 0.95, 0.95);
    cap.rotation.x = -0.34;
    headGroup.add(cap);
  }

  // Momonga's adorable 3D pale-blue forehead fur tuft spikes
  if (id === 'momonga') {
    for (const [fx, fy, rz] of [
      [-0.08, 0.41, 0.22],
      [0, 0.43, 0],
      [0.08, 0.41, -0.22],
    ]) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.13, 8), secMat);
      tuft.position.set(fx, fy, 0.18);
      tuft.rotation.set(0.32, 0, rz);
      headGroup.add(tuft);
    }
  }

  // Shisa's sculpted 3D wavy orange cheek mane + 3D chunky sculpted eyebrows!
  if (id === 'shisa') {
    for (const side of [-1, 1]) {
      const waveYs = [0.22, 0.0, -0.22];
      const waveRs = [0.14, 0.165, 0.135];
      waveYs.forEach((wy, idx) => {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(waveRs[idx], 14, 12), secMat);
        puff.position.set(side * (0.52 + (idx === 1 ? 0.045 : 0)), wy, -0.02);
        puff.scale.set(0.95, 0.95, 0.72);
        addToonOutline(puff, 1.09);
        headGroup.add(puff);
      });

      // Sculpted 3D chunky orange eyebrows sitting gently over brow ridge!
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.1, 6, 10), secMat);
      brow.rotation.z = Math.PI / 2 - side * 0.16;
      brow.position.set(side * 0.165, 0.145, 0.445);
      addToonOutline(brow, 1.12);
      headGroup.add(brow);
    }
  }

  // Master Rakko's plush fluffy fur ring around face
  if (id === 'rakko') {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), bodyMat);
      tuft.position.set(Math.cos(a) * 0.5, Math.sin(a) * 0.42, -0.05);
      tuft.scale.set(0.9, 0.9, 0.65);
      addToonOutline(tuft, 1.1);
      headGroup.add(tuft);
    }
  }

  // Curved front face overlay shell using 768px 6-state storybook CanvasTexture
  const faceMat = new THREE.MeshBasicMaterial({
    map: faces.normal,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const faceGeo = new THREE.SphereGeometry(
    0.492,
    24,
    18,
    Math.PI * 0.5 - Math.PI * 0.35,
    Math.PI * 0.7,
    Math.PI * 0.15,
    Math.PI * 0.7
  );
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.scale.set(1.07, 0.93, 0.95);
  headGroup.add(faceMesh);

  // 4. Sculpted Ears & Headbands (distinct high-detail silhouettes!)
  const leftEar = new THREE.Group();
  const rightEar = new THREE.Group();

  if (cfg.earStyle === 'round' || cfg.earStyle === 'otter' || cfg.earStyle === 'lion' || cfg.earStyle === 'sea_otter') {
    const earOuterMat = cfg.earStyle === 'otter' ? secMat : bodyMat;
    const makeRoundEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const outer = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 14), earOuterMat);
      outer.scale.set(1.02, 0.96, 0.64);
      outer.castShadow = true;
      addToonOutline(outer, 1.08);
      g.add(outer);

      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 10), earInnerMat);
      inner.scale.set(1.0, 0.94, 0.38);
      inner.position.set(0, -0.01, 0.075);
      g.add(inner);

      g.position.set(side * 0.36, 0.37, 0.0);
      return g;
    };
    leftEar.add(makeRoundEar(-1));
    rightEar.add(makeRoundEar(1));
  } else if (cfg.earStyle === 'cat') {
    const makeCatEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.175, 0.34, 16), secMat);
      ear.scale.set(1.05, 1.0, 0.62);
      ear.position.set(0, 0.12, 0);
      ear.castShadow = true;
      addToonOutline(ear, 1.085);
      g.add(ear);

      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.092, 0.2, 12), earInnerMat);
      inner.scale.set(1.0, 1.0, 0.44);
      inner.position.set(0, 0.09, 0.056);
      g.add(inner);

      g.position.set(side * 0.32, 0.35, 0.02);
      g.rotation.z = -side * 0.34;
      return g;
    };
    leftEar.add(makeCatEar(-1));
    rightEar.add(makeCatEar(1));
  } else if (cfg.earStyle === 'rabbit') {
    // Usagi's graceful LatheGeometry tapered plush bunny ears!
    const makeBunnyEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const ear = new THREE.Mesh(getBunnyEarGeo(), bodyMat);
      ear.scale.set(1.05, 1.04, 0.64);
      ear.castShadow = true;
      addToonOutline(ear, 1.08);
      g.add(ear);

      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.34, 8, 12), earInnerMat);
      inner.scale.set(1.0, 1.0, 0.38);
      inner.position.set(0, 0.34, 0.056);
      g.add(inner);

      g.position.set(side * 0.19, 0.36, -0.02);
      // Slight cheeky asymmetry on Usagi's ears!
      g.rotation.z = side < 0 ? 0.14 : -0.2;
      return g;
    };
    leftEar.add(makeBunnyEar(-1));
    rightEar.add(makeBunnyEar(1));
  } else if (cfg.earStyle === 'squirrel') {
    const makeSquirrelEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const outer = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 14), bodyMat);
      outer.scale.set(0.96, 1.16, 0.58);
      outer.position.set(0, 0.08, 0);
      outer.castShadow = true;
      addToonOutline(outer, 1.08);
      g.add(outer);

      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.112, 12, 10), earInnerMat);
      inner.scale.set(0.9, 1.05, 0.35);
      inner.position.set(0, 0.06, 0.075);
      g.add(inner);

      g.position.set(side * 0.37, 0.35, 0.0);
      g.rotation.z = -side * 0.28;
      return g;
    };
    leftEar.add(makeSquirrelEar(-1));
    rightEar.add(makeSquirrelEar(1));
  } else if (cfg.earStyle === 'crab') {
    // Kani-chan's sculpted glossy red crab-claw headband with tiny crab eyes!
    const crabMat = new THREE.MeshPhysicalMaterial({
      color: '#EA6868',
      roughness: 0.42,
      clearcoat: 0.35,
      clearcoatRoughness: 0.3,
    });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.048, 10, 26, Math.PI), crabMat);
    band.position.set(0, 0.14, 0.02);
    addToonOutline(band, 1.1);
    headGroup.add(band);

    const makeCrabClaw = (side: -1 | 1) => {
      const g = new THREE.Group();
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.16, 10), crabMat);
      stalk.position.y = 0.08;
      g.add(stalk);
      const clawA = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), crabMat);
      clawA.scale.set(1.22, 0.78, 0.65);
      clawA.position.set(-side * 0.06, 0.22, 0);
      addToonOutline(clawA, 1.1);
      const clawB = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 10), crabMat);
      clawB.scale.set(1.12, 0.72, 0.6);
      clawB.position.set(side * 0.09, 0.24, 0);
      addToonOutline(clawB, 1.1);
      g.add(clawA, clawB);
      g.position.set(side * 0.33, 0.39, 0.02);
      g.rotation.z = -side * 0.24;
      return g;
    };
    leftEar.add(makeCrabClaw(-1));
    rightEar.add(makeCrabClaw(1));
  }

  headGroup.add(leftEar, rightEar);

  // 5. Adorable Stubby Arms
  const makeArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.35, 0.43, 0.14);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.19, 8, 12), bodyMat);
    arm.rotation.x = Math.PI * 0.42;
    arm.rotation.z = side * 0.26;
    arm.position.set(-side * 0.05, -0.02, 0.17);
    arm.castShadow = true;
    addToonOutline(arm, 1.09);
    pivot.add(arm);
    return pivot;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  root.add(leftArm, rightArm);

  // 6. Signature Character Props (Kurimanju glazed cup, Usagi star staff, Rakko knight sword!)
  let propGroup: THREE.Group | null = null;
  if (id === 'kurimanju') {
    propGroup = new THREE.Group();
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.105, 0.19, 16),
      new THREE.MeshPhysicalMaterial({
        map: tex.sakeCup,
        roughness: 0.3,
        clearcoat: 0.55,
      })
    );
    addToonOutline(cup, 1.08);
    // Warm amber tea/sake liquid surface inside cup!
    const liquid = new THREE.Mesh(
      new THREE.CircleGeometry(0.098, 14),
      new THREE.MeshStandardMaterial({ color: '#E8A848', roughness: 0.18 })
    );
    liquid.rotation.x = -Math.PI / 2;
    liquid.position.y = 0.088;
    propGroup.add(cup, liquid);
    propGroup.position.set(-0.08, 0.02, 0.32);
    rightArm.add(propGroup);
  } else if (id === 'usagi') {
    // Usagi's signature yellow monster-hunting battle staff with twin glowing star tips!
    propGroup = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.95, 10),
      new THREE.MeshStandardMaterial({ color: '#F2C94E', roughness: 0.36, metalness: 0.25 })
    );
    addToonOutline(shaft, 1.12);
    const tipMat = new THREE.MeshStandardMaterial({ color: '#F27E8C', roughness: 0.38 });
    const tipTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), tipMat);
    tipTop.position.y = 0.52;
    const tipBot = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), tipMat);
    tipBot.position.y = -0.5;
    propGroup.add(shaft, tipTop, tipBot);
    propGroup.position.set(0.32, 0.48, -0.28);
    propGroup.rotation.z = 0.42;
    root.add(propGroup);
  } else if (id === 'rakko') {
    // Master Rakko's gleaming knight sword with scabbard strap, golden guard & star pommel!
    propGroup = new THREE.Group();
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.078, 0.76, 0.026),
      new THREE.MeshPhysicalMaterial({
        color: '#EDF2FA',
        roughness: 0.2,
        metalness: 0.72,
        clearcoat: 0.4,
      })
    );
    blade.position.y = 0.42;
    addToonOutline(blade, 1.12);

    const guard = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.065, 0.068),
      new THREE.MeshStandardMaterial({ color: '#F0C74E', roughness: 0.28, metalness: 0.52 })
    );
    guard.position.y = 0.04;
    const hilt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: '#6E4F38', roughness: 0.72 })
    );
    hilt.position.y = -0.08;
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.06, 0),
      new THREE.MeshStandardMaterial({ color: '#5CC4F5', roughness: 0.18, metalness: 0.3 })
    );
    gem.position.y = -0.19;
    const starTip = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      new THREE.MeshStandardMaterial({ color: '#F9DC64', emissive: '#E8B830', emissiveIntensity: 0.42 })
    );
    starTip.position.y = 0.84;

    propGroup.add(blade, guard, hilt, gem, starTip);
    propGroup.position.set(-0.22, 0.52, -0.35);
    propGroup.rotation.z = -0.58;
    root.add(propGroup);
  }

  // 7. Expressive Tails (Momonga's grand S-curled plush tail, Hachiware's curved cat tail!)
  let tail: THREE.Group | null = null;
  if (id === 'momonga') {
    tail = new THREE.Group();
    tail.position.set(0, 0.24, -0.34);
    const tailSpecs = [
      [0, 0.1, -0.14, 0.23, bodyMat],
      [0, 0.34, -0.29, 0.31, secMat],
      [0, 0.62, -0.34, 0.34, secMat],
      [0, 0.88, -0.22, 0.28, secMat],
      [0, 0.96, -0.05, 0.22, bodyMat],
      [0, 0.82, 0.05, 0.16, bodyMat],
    ] as const;
    for (const [tx, ty, tz, r, mat] of tailSpecs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), mat);
      puff.position.set(tx, ty, tz);
      addToonOutline(puff, 1.07);
      tail.add(puff);
    }
    root.add(tail);
  } else if (id === 'hachiware') {
    // Graceful curved blue cat tail with white tip!
    tail = new THREE.Group();
    tail.position.set(0, 0.2, -0.34);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.08, -0.18),
      new THREE.Vector3(0.03, 0.28, -0.28),
      new THREE.Vector3(0.05, 0.44, -0.22),
    ]);
    const tailTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.058, 10, false), secMat);
    addToonOutline(tailTube, 1.12);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), bodyMat);
    tip.position.set(0.05, 0.44, -0.22);
    tail.add(tailTube, tip);
    root.add(tail);
  } else {
    tail = new THREE.Group();
    tail.position.set(0, 0.24, -0.36);
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(id === 'usagi' ? 0.155 : 0.115, 12, 10),
      id === 'shisa' ? secMat : bodyMat
    );
    addToonOutline(puff, 1.09);
    tail.add(puff);
    root.add(tail);
  }

  let currentExpr: ExpressionType = 'normal';
  const setExpression = (expr: ExpressionType) => {
    if (currentExpr === expr) return;
    currentExpr = expr;
    faceMat.map = faces[expr];
    faceMat.needsUpdate = true;
  };

  let smoothHeadYaw = 0;

  const updateAnimation: CharacterRig['updateAnimation'] = ({
    dt,
    elapsed,
    steerAngle,
    speedRatio,
    isAirborne,
    isCheering,
    isHit,
    isTaunting = false,
    tauntProgress = 0,
  }) => {
    let targetHeadYaw = steerAngle * 0.52;
    if (isCheering) targetHeadYaw = Math.sin(elapsed * 4.2) * 0.25;
    else if (isTaunting) targetHeadYaw = Math.sin(tauntProgress * Math.PI * 3) * 0.42;

    smoothHeadYaw += (targetHeadYaw - smoothHeadYaw) * (1 - Math.exp(-dt * 11));
    headGroup.rotation.y = smoothHeadYaw;

    const tauntBounce = isTaunting ? Math.abs(Math.sin(tauntProgress * Math.PI * 4)) * 0.18 : 0;
    const bounceAmp = isCheering ? 0.12 : 0.022 + speedRatio * 0.028;
    const bounceFreq = isCheering ? 9.5 : 10 + speedRatio * 8;
    const bounce = Math.sin(elapsed * bounceFreq) * bounceAmp + tauntBounce;
    headGroup.position.y = 0.87 + bounce;
    headGroup.rotation.z = isHit
      ? Math.sin(elapsed * 22) * 0.22
      : isTaunting
        ? Math.sin(tauntProgress * Math.PI * 4) * 0.22
        : -steerAngle * 0.16 + Math.sin(elapsed * 3.5) * 0.035;

    const earBackBend = isAirborne
      ? -0.42
      : -(speedRatio * (cfg.earStyle === 'rabbit' ? 0.36 : 0.16));
    const earAmp = isTaunting ? 0.36 : cfg.earStyle === 'rabbit' ? 0.16 : 0.08;
    const earFreq = isTaunting ? 18 : 11 + speedRatio * 9;
    const earWiggle = Math.sin(elapsed * earFreq) * earAmp;
    leftEar.rotation.x = earBackBend + earWiggle;
    rightEar.rotation.x = earBackBend - earWiggle * 0.9;

    if (isCheering) {
      leftArm.rotation.x = -1.35 + Math.sin(elapsed * 11) * 0.35;
      rightArm.rotation.x = -1.35 - Math.sin(elapsed * 11) * 0.35;
    } else if (isTaunting) {
      if (id === 'kurimanju') {
        rightArm.rotation.x = -1.35;
        leftArm.rotation.x = -0.15;
      } else if (id === 'momonga') {
        leftArm.rotation.x = -1.15 + Math.sin(elapsed * 16) * 0.28;
        rightArm.rotation.x = -1.15 - Math.sin(elapsed * 16) * 0.28;
      } else if (id === 'shisa' || id === 'hachiware') {
        rightArm.rotation.x = -1.45 + Math.sin(elapsed * 16) * 0.3;
        leftArm.rotation.x = -steerAngle * 0.25;
      } else {
        leftArm.rotation.x = -1.25 + Math.sin(elapsed * 18) * 0.38;
        rightArm.rotation.x = -1.25 - Math.sin(elapsed * 18) * 0.38;
      }
    } else {
      leftArm.rotation.x = -steerAngle * 0.28;
      rightArm.rotation.x = steerAngle * 0.28;
    }

    // Rakko brandishes sword & Usagi twirls battle staff during taunt!
    if (id === 'rakko' && propGroup) {
      if (isTaunting) {
        propGroup.position.set(0.48, 0.74, 0.25);
        propGroup.rotation.z = -0.25 + Math.sin(tauntProgress * Math.PI * 3) * 0.55;
      } else {
        propGroup.position.set(-0.22, 0.52, -0.35);
        propGroup.rotation.z = -0.58;
      }
    } else if (id === 'usagi' && propGroup) {
      if (isTaunting) {
        propGroup.position.set(0.48, 0.85, 0.24);
        propGroup.rotation.z = tauntProgress * Math.PI * 4;
      } else {
        propGroup.position.set(0.32, 0.48, -0.28);
        propGroup.rotation.z = 0.42;
      }
    }

    if (tail) {
      const wagFreq = isTaunting && id === 'momonga' ? 20 : 6 + speedRatio * 8;
      const wagAmp = isTaunting && id === 'momonga' ? 0.55 : 0.2;
      tail.rotation.y = Math.sin(elapsed * wagFreq) * wagAmp;
      tail.rotation.x = -speedRatio * 0.22;
    }
  };

  return {
    root,
    headGroup,
    leftEar,
    rightEar,
    leftArm,
    rightArm,
    tail,
    propGroup,
    setExpression,
    updateAnimation,
  };
}
