import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { getCharacterFaceTextures } from '../textures/CharacterFaces';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { CharacterId, ExpressionType } from '../types/game';

const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: '#3A2A28',
  side: THREE.BackSide,
});

function addToonOutline(mesh: THREE.Mesh, scaleExpand = 1.055): void {
  const outline = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  outline.scale.setScalar(scaleExpand);
  outline.renderOrder = -1;
  mesh.add(outline);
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
    tauntProgress?: number; // 0..1
  }) => void;
}

export function buildCharacterRig(id: CharacterId): CharacterRig {
  const cfg = CHARACTERS[id];
  const faces = getCharacterFaceTextures(id);
  const tex = getProceduralTextures();

  const root = new THREE.Group();

  // Soft matte clay / plush storybook materials (no glossy plastic glare!)
  const bodyMat = new THREE.MeshStandardMaterial({
    color: cfg.bodyColor,
    roughness: 0.74,
    metalness: 0.0,
  });
  const secMat = new THREE.MeshStandardMaterial({
    color: cfg.secondaryColor,
    roughness: 0.72,
    metalness: 0.0,
  });
  const earInnerMat = new THREE.MeshStandardMaterial({
    color: cfg.earInnerColor,
    roughness: 0.78,
    metalness: 0.0,
  });

  // Plump rounded mochi torso + warm brown hand-drawn outline
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.37, 22, 18), bodyMat);
  torso.scale.set(1.08, 1.0, 0.94);
  torso.position.set(0, 0.32, 0);
  torso.castShadow = true;
  addToonOutline(torso, 1.06);
  root.add(torso);

  // Character-specific neck / cape / fluff collars
  if (id === 'momonga') {
    const fluff = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), bodyMat);
    fluff.scale.set(1.26, 0.65, 0.9);
    fluff.position.set(0, 0.52, 0.16);
    addToonOutline(fluff, 1.06);
    root.add(fluff);
  } else if (id === 'rakko') {
    // Master Rakko's noble scarf & shoulder cape!
    const scarfMat = new THREE.MeshStandardMaterial({ color: '#7D6E62', roughness: 0.8 });
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.085, 10, 22), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 0.56, 0.02);
    addToonOutline(scarf, 1.08);
    root.add(scarf);

    const cape = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.56, 14, 1, true, Math.PI * 0.65, Math.PI * 0.7), scarfMat);
    cape.position.set(0, 0.34, -0.14);
    cape.rotation.x = 0.24;
    root.add(cape);
  }

  // Head pivot
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.84, 0.02);
  root.add(headGroup);

  // Smooth plump rounded mochi head with hand-drawn brown storybook outline!
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.455, 28, 22), bodyMat);
  headMesh.scale.set(1.13, 0.96, 0.98);
  headMesh.castShadow = true;
  addToonOutline(headMesh, 1.052);
  headGroup.add(headMesh);

  // Back-of-head signature color cap for Hachiware / Kurimanju
  if (id === 'hachiware' || id === 'kurimanju') {
    const capGeo = new THREE.SphereGeometry(
      0.461,
      24,
      18,
      0,
      Math.PI * 2,
      0,
      id === 'hachiware' ? Math.PI * 0.54 : Math.PI * 0.48
    );
    const cap = new THREE.Mesh(capGeo, secMat);
    cap.scale.set(1.13, 0.96, 0.98);
    cap.rotation.x = -0.34;
    headGroup.add(cap);
  }

  // Shisa's iconic 3-wave fluffy orange cheek mane on left & right!
  if (id === 'shisa') {
    for (const side of [-1, 1]) {
      const waveYs = [0.22, 0.0, -0.22];
      const waveRs = [0.135, 0.155, 0.13];
      waveYs.forEach((wy, idx) => {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(waveRs[idx], 12, 10), secMat);
        puff.position.set(side * (0.5 + (idx === 1 ? 0.04 : 0)), wy, -0.02);
        puff.scale.set(0.95, 0.95, 0.72);
        addToonOutline(puff, 1.1);
        headGroup.add(puff);
      });
    }
  }

  // Master Rakko's fluffy spiky fur cheek rim
  if (id === 'rakko') {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), bodyMat);
      tuft.position.set(Math.cos(a) * 0.48, Math.sin(a) * 0.41, -0.04);
      tuft.scale.set(0.9, 0.9, 0.65);
      addToonOutline(tuft, 1.12);
      headGroup.add(tuft);
    }
  }

  // Curved front face overlay shell using crisp 6-state CanvasTexture
  const faceMat = new THREE.MeshBasicMaterial({
    map: faces.normal,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const faceGeo = new THREE.SphereGeometry(
    0.464,
    24,
    18,
    Math.PI * 0.5 - Math.PI * 0.36,
    Math.PI * 0.72,
    Math.PI * 0.14,
    Math.PI * 0.72
  );
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.scale.set(1.13, 0.96, 0.98);
  headGroup.add(faceMesh);

  // Ears & head accessories (1:1 faithful silhouettes!)
  const leftEar = new THREE.Group();
  const rightEar = new THREE.Group();

  if (cfg.earStyle === 'round' || cfg.earStyle === 'otter' || cfg.earStyle === 'lion' || cfg.earStyle === 'sea_otter') {
    const earOuterMat = cfg.earStyle === 'otter' ? secMat : bodyMat;
    const makeRoundEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const outer = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 14), earOuterMat);
      outer.scale.set(1.0, 0.96, 0.66);
      outer.castShadow = true;
      addToonOutline(outer, 1.09);
      g.add(outer);

      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), earInnerMat);
      inner.scale.set(1.0, 0.94, 0.4);
      inner.position.set(0, -0.01, 0.075);
      g.add(inner);

      g.position.set(side * 0.35, 0.36, 0.0);
      return g;
    };
    leftEar.add(makeRoundEar(-1));
    rightEar.add(makeRoundEar(1));
  } else if (cfg.earStyle === 'cat') {
    const makeCatEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.33, 14), secMat);
      ear.scale.set(1.05, 1.0, 0.62);
      ear.position.set(0, 0.12, 0);
      ear.castShadow = true;
      addToonOutline(ear, 1.09);
      g.add(ear);

      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 12), earInnerMat);
      inner.scale.set(1.0, 1.0, 0.45);
      inner.position.set(0, 0.09, 0.056);
      g.add(inner);

      g.position.set(side * 0.31, 0.34, 0.02);
      g.rotation.z = -side * 0.34;
      return g;
    };
    leftEar.add(makeCatEar(-1));
    rightEar.add(makeCatEar(1));
  } else if (cfg.earStyle === 'rabbit') {
    const makeBunnyEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.46, 10, 16), bodyMat);
      ear.scale.set(1.0, 1.0, 0.62);
      ear.position.set(0, 0.3, 0);
      ear.castShadow = true;
      addToonOutline(ear, 1.09);
      g.add(ear);

      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.3, 8, 12), earInnerMat);
      inner.scale.set(1.0, 1.0, 0.42);
      inner.position.set(0, 0.28, 0.052);
      g.add(inner);

      g.position.set(side * 0.2, 0.39, -0.02);
      g.rotation.z = -side * 0.12;
      return g;
    };
    leftEar.add(makeBunnyEar(-1));
    rightEar.add(makeBunnyEar(1));
  } else if (cfg.earStyle === 'squirrel') {
    const makeSquirrelEar = (side: -1 | 1) => {
      const g = new THREE.Group();
      const outer = new THREE.Mesh(new THREE.SphereGeometry(0.185, 16, 14), bodyMat);
      outer.scale.set(0.95, 1.16, 0.58);
      outer.position.set(0, 0.08, 0);
      outer.castShadow = true;
      addToonOutline(outer, 1.09);
      g.add(outer);

      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), earInnerMat);
      inner.scale.set(0.9, 1.05, 0.35);
      inner.position.set(0, 0.06, 0.075);
      g.add(inner);

      g.position.set(side * 0.36, 0.34, 0.0);
      g.rotation.z = -side * 0.28;
      return g;
    };
    leftEar.add(makeSquirrelEar(-1));
    rightEar.add(makeSquirrelEar(1));
  } else if (cfg.earStyle === 'crab') {
    // Kani-chan (Furuhonya) iconic pink bear ears + bright red crab claw headband!
    const crabMat = new THREE.MeshStandardMaterial({ color: '#EA6B6B', roughness: 0.55 });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.045, 8, 24, Math.PI), crabMat);
    band.position.set(0, 0.14, 0.02);
    addToonOutline(band, 1.1);
    headGroup.add(band);

    const makeCrabClaw = (side: -1 | 1) => {
      const g = new THREE.Group();
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 8), crabMat);
      stalk.position.y = 0.08;
      g.add(stalk);
      const clawA = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), crabMat);
      clawA.scale.set(1.2, 0.78, 0.65);
      clawA.position.set(-side * 0.06, 0.22, 0);
      addToonOutline(clawA, 1.1);
      const clawB = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), crabMat);
      clawB.scale.set(1.1, 0.7, 0.6);
      clawB.position.set(side * 0.09, 0.24, 0);
      addToonOutline(clawB, 1.1);
      g.add(clawA, clawB);
      g.position.set(side * 0.32, 0.38, 0.02);
      g.rotation.z = -side * 0.24;
      return g;
    };
    leftEar.add(makeCrabClaw(-1));
    rightEar.add(makeCrabClaw(1));
  }

  headGroup.add(leftEar, rightEar);

  // Cute rounded stubby arms + hand-drawn outline
  const makeArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.33, 0.42, 0.14);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.18, 8, 12), bodyMat);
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

  // Signature character hand/back props!
  let propGroup: THREE.Group | null = null;
  if (id === 'kurimanju') {
    // Classic "酒" (Sake) Cup attached to right arm so Kurimanju can toast & sip when taunting!
    propGroup = new THREE.Group();
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.105, 0.19, 14),
      new THREE.MeshStandardMaterial({ map: tex.sakeCup, roughness: 0.42 })
    );
    addToonOutline(cup, 1.08);
    propGroup.add(cup);
    propGroup.position.set(-0.08, 0.02, 0.32);
    rightArm.add(propGroup);
  } else if (id === 'rakko') {
    // Master Rakko's shiny monster-hunting sword with golden crossguard & star pommel!
    propGroup = new THREE.Group();
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.72, 0.024),
      new THREE.MeshStandardMaterial({ color: '#EBF0F7', roughness: 0.25, metalness: 0.65 })
    );
    blade.position.y = 0.4;
    addToonOutline(blade, 1.12);
    const guard = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.06, 0.06),
      new THREE.MeshStandardMaterial({ color: '#F0C74E', roughness: 0.3, metalness: 0.4 })
    );
    guard.position.y = 0.04;
    const hilt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.18, 8),
      new THREE.MeshStandardMaterial({ color: '#6E4F38', roughness: 0.7 })
    );
    hilt.position.y = -0.08;
    const starTip = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.08, 0),
      new THREE.MeshStandardMaterial({ color: '#F9DC64', emissive: '#E8B830', emissiveIntensity: 0.5 })
    );
    starTip.position.y = 0.8;
    propGroup.add(blade, guard, hilt, starTip);
    // Rests across back normally; swings to hand when taunting!
    propGroup.position.set(-0.22, 0.52, -0.34);
    propGroup.rotation.z = -0.58;
    root.add(propGroup);
  }

  // Tails (Momonga's massive fluffy curled pale-blue squirrel tail!)
  let tail: THREE.Group | null = null;
  if (id === 'momonga') {
    tail = new THREE.Group();
    tail.position.set(0, 0.24, -0.34);
    const tailSpecs = [
      [0, 0.12, -0.14, 0.23, bodyMat],
      [0, 0.36, -0.28, 0.31, secMat],
      [0, 0.66, -0.32, 0.33, secMat],
      [0, 0.92, -0.18, 0.26, secMat],
      [0, 0.86, -0.02, 0.19, bodyMat],
    ] as const;
    for (const [tx, ty, tz, r, mat] of tailSpecs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), mat);
      puff.position.set(tx, ty, tz);
      addToonOutline(puff, 1.07);
      tail.add(puff);
    }
    root.add(tail);
  } else if (id === 'hachiware') {
    tail = new THREE.Group();
    tail.position.set(0, 0.22, -0.36);
    const catTail = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.28, 6, 10), secMat);
    catTail.rotation.x = -0.7;
    catTail.position.set(0, 0.12, -0.12);
    addToonOutline(catTail, 1.12);
    tail.add(catTail);
    root.add(tail);
  } else {
    tail = new THREE.Group();
    tail.position.set(0, 0.24, -0.35);
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(id === 'usagi' ? 0.15 : 0.11, 12, 10),
      id === 'shisa' ? secMat : bodyMat
    );
    addToonOutline(puff, 1.1);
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
    // Head direction: glances playfully toward camera/side during taunt, into corners otherwise!
    let targetHeadYaw = steerAngle * 0.52;
    if (isCheering) targetHeadYaw = Math.sin(elapsed * 4.2) * 0.25;
    else if (isTaunting) {
      targetHeadYaw = Math.sin(tauntProgress * Math.PI * 3) * 0.42;
    }

    smoothHeadYaw += (targetHeadYaw - smoothHeadYaw) * (1 - Math.exp(-dt * 11));
    headGroup.rotation.y = smoothHeadYaw;

    // Expressive bounce + taunt hop
    const tauntBounce = isTaunting ? Math.abs(Math.sin(tauntProgress * Math.PI * 4)) * 0.18 : 0;
    const bounceAmp = isCheering ? 0.12 : 0.022 + speedRatio * 0.028;
    const bounceFreq = isCheering ? 9.5 : 10 + speedRatio * 8;
    const bounce = Math.sin(elapsed * bounceFreq) * bounceAmp + tauntBounce;
    headGroup.position.y = 0.84 + bounce;
    headGroup.rotation.z = isHit
      ? Math.sin(elapsed * 22) * 0.22
      : isTaunting
        ? Math.sin(tauntProgress * Math.PI * 4) * 0.22
        : -steerAngle * 0.16 + Math.sin(elapsed * 3.5) * 0.035;

    // Ears
    const earBackBend = isAirborne
      ? -0.42
      : -(speedRatio * (cfg.earStyle === 'rabbit' ? 0.38 : 0.16));
    const earAmp = isTaunting ? 0.36 : cfg.earStyle === 'rabbit' ? 0.16 : 0.08;
    const earFreq = isTaunting ? 18 : 11 + speedRatio * 9;
    const earWiggle = Math.sin(elapsed * earFreq) * earAmp;
    leftEar.rotation.x = earBackBend + earWiggle;
    rightEar.rotation.x = earBackBend - earWiggle * 0.9;

    // Arms & character-unique Taunt poses!
    if (isCheering) {
      leftArm.rotation.x = -1.35 + Math.sin(elapsed * 11) * 0.35;
      rightArm.rotation.x = -1.35 - Math.sin(elapsed * 11) * 0.35;
    } else if (isTaunting) {
      if (id === 'kurimanju') {
        // Raises "酒" cup smoothly for a classy sip!
        rightArm.rotation.x = -1.35;
        leftArm.rotation.x = -0.15;
      } else if (id === 'momonga') {
        // Smug hands-up demand "Praise me!"
        leftArm.rotation.x = -1.15 + Math.sin(elapsed * 16) * 0.28;
        rightArm.rotation.x = -1.15 - Math.sin(elapsed * 16) * 0.28;
      } else if (id === 'shisa' || id === 'hachiware') {
        // Energetic single-hand salute / wave!
        rightArm.rotation.x = -1.45 + Math.sin(elapsed * 16) * 0.3;
        leftArm.rotation.x = -steerAngle * 0.25;
      } else {
        // Usagi / Chiikawa / Rakko / Kani lively celebratory taunt arms!
        leftArm.rotation.x = -1.25 + Math.sin(elapsed * 18) * 0.38;
        rightArm.rotation.x = -1.25 - Math.sin(elapsed * 18) * 0.38;
      }
    } else {
      leftArm.rotation.x = -steerAngle * 0.28;
      rightArm.rotation.x = steerAngle * 0.28;
    }

    // Master Rakko brandishes sword during taunt!
    if (id === 'rakko' && propGroup) {
      if (isTaunting) {
        propGroup.position.set(0.46, 0.72, 0.25);
        propGroup.rotation.z = -0.25 + Math.sin(tauntProgress * Math.PI * 3) * 0.55;
      } else {
        propGroup.position.set(-0.22, 0.52, -0.34);
        propGroup.rotation.z = -0.58;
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
