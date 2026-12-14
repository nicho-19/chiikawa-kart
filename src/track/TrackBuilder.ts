import * as THREE from 'three';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { TrackSpline } from './TrackSpline';

interface AnimatedCloud {
  mesh: THREE.Group;
  speed: number;
  baseY: number;
  phase: number;
}

interface AnimatedBalloon {
  mesh: THREE.Group;
  baseY: number;
  phase: number;
}

interface AnimatedSpectator {
  mesh: THREE.Group;
  baseY: number;
  phase: number;
  speed: number;
}

interface TurnSignItem {
  mat: THREE.MeshStandardMaterial;
  phase: number;
}

export class TrackSceneBuilder {
  public readonly root = new THREE.Group();
  private readonly spline: TrackSpline;

  private boostMaterials: THREE.MeshStandardMaterial[] = [];
  private clouds: AnimatedCloud[] = [];
  private balloons: AnimatedBalloon[] = [];
  private windmillBlades: THREE.Object3D[] = [];
  private starRings: THREE.Object3D[] = [];
  private floatingCandies: Array<{ obj: THREE.Object3D; baseY: number; phase: number; rotSpeed: number }> = [];
  private spectators: AnimatedSpectator[] = [];
  private turnSigns: TurnSignItem[] = [];
  private startLightMeshes: THREE.Mesh[] = [];
  private ambientPetals: THREE.Points | null = null;

  constructor(spline: TrackSpline) {
    this.spline = spline;
    this.buildAll();
  }

  private buildAll(): void {
    const isNight = this.spline.config.theme === 'night_rainbow';

    this.buildSkyDome(isNight);
    if (!isNight) {
      this.buildMeadowGround();
    } else {
      this.buildNightBackdrop();
    }

    this.buildRoadSurface(isNight);
    this.buildCurbsAndRails(isNight);
    this.buildStartGate(isNight);
    this.buildBoostPads();
    this.buildJumpRamps();
    this.buildTurnSigns();

    if (!isNight) {
      this.buildMeadowDecorations();
    } else {
      this.buildRainbowDecorations();
    }

    this.buildAmbientParticles(isNight);
  }

  private buildSkyDome(isNight: boolean): void {
    const tex = getProceduralTextures();
    const skyGeo = new THREE.SphereGeometry(920, 32, 24);
    const skyMat = new THREE.MeshBasicMaterial({
      map: isNight ? tex.skyNight : tex.skyDay,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    sky.position.y = -30;
    this.root.add(sky);
  }

  private buildMeadowGround(): void {
    const tex = getProceduralTextures();

    // Expansive rolling meadow floor sized cleanly for the 2050m track!
    const groundGeo = new THREE.PlaneGeometry(1650, 1650, 84, 84);
    groundGeo.rotateX(-Math.PI / 2);

    const posAttr = groundGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const gx = posAttr.getX(i);
      const gz = posAttr.getZ(i);
      const distToTrack = this.spline.getDistanceToTrack2D(gx, gz);
      let h = -0.9;
      if (distToTrack > 28) {
        const hillFactor = Math.min(1, (distToTrack - 28) / 85);
        h +=
          hillFactor *
          (Math.sin(gx * 0.013) * Math.cos(gz * 0.013) * 20 +
            Math.sin(gx * 0.006 + gz * 0.008) * 26 +
            14);
      }
      posAttr.setY(i, h);
    }
    groundGeo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      map: tex.meadowGrass,
      bumpMap: tex.meadowGrassBump,
      bumpScale: 0.14,
      roughness: 0.94,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.root.add(ground);

    // Scenic sparkling storybook river flowing beneath the high wooden bridge (x ≈ 330, z ≈ 140)!
    const riverGeo = new THREE.PlaneGeometry(240, 62);
    riverGeo.rotateX(-Math.PI / 2);
    const riverMat = new THREE.MeshStandardMaterial({
      color: '#79CCF2',
      roughness: 0.24,
      metalness: 0.12,
    });
    const river = new THREE.Mesh(riverGeo, riverMat);
    river.position.set(330, 0.2, 145);
    river.rotation.y = 0.22;
    river.receiveShadow = true;
    this.root.add(river);

    // Smooth rounded storybook pastel hill silhouettes around the horizon (replaces harsh cones!)
    const hillColors = ['#93D6A4', '#8AC7BD', '#A0D4DC'];
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const dist = 540 + (i % 3) * 75;
      const rx = 95 + (i % 4) * 32;
      const ry = 55 + (i % 5) * 22;
      const hill = new THREE.Mesh(
        new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({
          color: hillColors[i % hillColors.length],
          roughness: 0.94,
        })
      );
      hill.scale.set(rx, ry, rx * 0.8);
      hill.position.set(Math.cos(angle) * dist, -12, Math.sin(angle) * dist);
      this.root.add(hill);
    }

    // Soft translucent pastel watercolor rainbow arch in far background
    const rainbowColors = ['#F29AB8', '#F5BE8E', '#F5DF8A', '#9EDB94', '#8AD2F0', '#BEA4EB'];
    const archGroup = new THREE.Group();
    rainbowColors.forEach((col, idx) => {
      const r = 270 - idx * 5.8;
      const torusGeo = new THREE.TorusGeometry(r, 2.8, 10, 56, Math.PI);
      const torusMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.36,
        fog: false,
      });
      archGroup.add(new THREE.Mesh(torusGeo, torusMat));
    });
    archGroup.position.set(60, -24, -460);
    archGroup.rotation.y = 0.22;
    this.root.add(archGroup);
  }

  private buildNightBackdrop(): void {
    // Calm warm cream moon (no blinding glare)
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(36, 26, 26),
      new THREE.MeshStandardMaterial({
        color: '#FAF0C5',
        emissive: '#E5D38A',
        emissiveIntensity: 0.38,
        roughness: 0.55,
      })
    );
    moon.position.set(-280, 210, -440);
    this.root.add(moon);

    // Soft pastel ringed planet
    const planetGroup = new THREE.Group();
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(32, 24, 24),
      new THREE.MeshStandardMaterial({
        color: '#DF9FD4',
        emissive: '#7E54A8',
        emissiveIntensity: 0.2,
        roughness: 0.55,
      })
    );
    planetGroup.add(planet);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(54, 3.6, 12, 48),
      new THREE.MeshStandardMaterial({
        color: '#93D4ED',
        emissive: '#5EA8CF',
        emissiveIntensity: 0.25,
        roughness: 0.45,
      })
    );
    ring.rotation.x = Math.PI * 0.38;
    ring.rotation.y = 0.28;
    planetGroup.add(ring);
    planetGroup.position.set(360, 175, -360);
    this.root.add(planetGroup);
    this.starRings.push(planetGroup);

    const nebulaFloor = new THREE.Mesh(
      new THREE.CircleGeometry(760, 48),
      new THREE.MeshBasicMaterial({
        color: '#171C47',
        transparent: true,
        opacity: 0.72,
      })
    );
    nebulaFloor.rotation.x = -Math.PI / 2;
    nebulaFloor.position.y = -62;
    this.root.add(nebulaFloor);
  }

  private buildRoadSurface(isNight: boolean): void {
    const tex = getProceduralTextures();
    const samples = this.spline.samples;
    const N = samples.length;

    const roadMeshMain = this.buildRibbonMesh(
      samples,
      (s) => -s.halfWidth,
      (s) => s.halfWidth,
      0.0,
      1.0 / 18.0,
      isNight
        ? new THREE.MeshStandardMaterial({
            map: tex.rainbowRoad,
            bumpMap: tex.rainbowRoadBump,
            bumpScale: 0.05,
            emissiveMap: tex.rainbowRoad,
            emissive: new THREE.Color('#E8ECFF'),
            emissiveIntensity: 0.16, // Gentle frosted glow — ZERO light pollution!
            roughness: 0.38,
            metalness: 0.08,
            transparent: true,
            opacity: 0.96,
          })
        : new THREE.MeshStandardMaterial({
            map: tex.meadowRoad,
            bumpMap: tex.meadowRoadBump,
            bumpScale: 0.08,
            roughness: 0.8,
            metalness: 0.03,
          })
    );
    roadMeshMain.receiveShadow = true;
    this.root.add(roadMeshMain);

    // Detailed honey-oak wooden bridge overlay on bridge segments
    if (!isNight) {
      const bridgeIndices: number[] = [];
      for (let i = 0; i < N; i++) {
        if (samples[i].style === 'bridge') bridgeIndices.push(i);
      }
      if (bridgeIndices.length > 4) {
        const startIdx = bridgeIndices[0];
        const endIdx = bridgeIndices[bridgeIndices.length - 1];
        const bridgeSlice = samples.slice(startIdx, endIdx + 1);
        const bridgeMesh = this.buildOpenRibbonMesh(
          bridgeSlice,
          (s) => -s.halfWidth - 0.15,
          (s) => s.halfWidth + 0.15,
          0.038,
          1.0 / 10.5,
          new THREE.MeshStandardMaterial({
            map: tex.bridgeRoad,
            bumpMap: tex.bridgeRoadBump,
            bumpScale: 0.12,
            roughness: 0.82,
            metalness: 0.02,
          })
        );
        bridgeMesh.receiveShadow = true;
        this.root.add(bridgeMesh);

        // Bridge support timber piers reaching cleanly into the river below
        const pillarMat = new THREE.MeshStandardMaterial({ color: '#946239', roughness: 0.88 });
        for (let i = startIdx + 4; i < endIdx - 2; i += 18) {
          const s = samples[i];
          if (s.position.y > 2.5) {
            const h = s.position.y + 4;
            for (const side of [-1, 1]) {
              const p = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.92, h, 10), pillarMat);
              const worldP = s.position
                .clone()
                .addScaledVector(s.right, side * (s.halfWidth - 0.5));
              p.position.set(worldP.x, worldP.y - h * 0.5 - 0.6, worldP.z);
              p.castShadow = true;
              p.receiveShadow = true;
              this.root.add(p);
            }
          }
        }
      }
    }

    // Thick roadbed underside soffit for clean solid bridges & overpasses
    const underThickness = isNight ? 1.15 : 1.45;
    const underMat = isNight
      ? new THREE.MeshStandardMaterial({
          color: '#2F336B',
          emissive: '#3D3E88',
          emissiveIntensity: 0.14,
          roughness: 0.55,
          metalness: 0.15,
        })
      : new THREE.MeshStandardMaterial({
          color: '#D4C4AE',
          roughness: 0.9,
          metalness: 0.0,
        });

    const underMesh = this.buildUnderDeckMesh(samples, underThickness, underMat);
    underMesh.castShadow = !isNight;
    underMesh.receiveShadow = true;
    this.root.add(underMesh);

    // Smooth grass apron shoulders flanking the meadow road
    if (!isNight && this.spline.config.grassBufferWidth > 0) {
      const grassMat = new THREE.MeshStandardMaterial({
        map: tex.meadowGrass,
        bumpMap: tex.meadowGrassBump,
        bumpScale: 0.1,
        roughness: 0.94,
      });
      const leftGrass = this.buildRibbonMesh(
        samples,
        (s) => -(s.halfWidth + 1.3 + this.spline.config.grassBufferWidth),
        (s) => -(s.halfWidth + 1.15),
        -0.18,
        1.0 / 32.0,
        grassMat,
        (s) => s.style !== 'bridge'
      );
      const rightGrass = this.buildRibbonMesh(
        samples,
        (s) => s.halfWidth + 1.15,
        (s) => s.halfWidth + 1.3 + this.spline.config.grassBufferWidth,
        -0.18,
        1.0 / 32.0,
        grassMat,
        (s) => s.style !== 'bridge'
      );
      leftGrass.receiveShadow = true;
      rightGrass.receiveShadow = true;
      this.root.add(leftGrass, rightGrass);
    }
  }

  private buildCurbsAndRails(isNight: boolean): void {
    const tex = getProceduralTextures();
    const samples = this.spline.samples;

    // Gentle non-glaring curbs
    const curbMat = isNight
      ? new THREE.MeshStandardMaterial({
          map: tex.curbPastelStar,
          emissiveMap: tex.curbPastelStar,
          emissive: new THREE.Color('#DCEBFF'),
          emissiveIntensity: 0.22,
          roughness: 0.42,
        })
      : new THREE.MeshStandardMaterial({
          map: tex.curbRedWhite,
          roughness: 0.65,
          metalness: 0.02,
        });

    const curbWidth = 1.3;
    const leftCurb = this.buildRibbonMesh(
      samples,
      (s) => -(s.halfWidth + curbWidth),
      (s) => -s.halfWidth,
      0.06,
      1.0 / 6.5,
      curbMat
    );
    const rightCurb = this.buildRibbonMesh(
      samples,
      (s) => s.halfWidth,
      (s) => s.halfWidth + curbWidth,
      0.06,
      1.0 / 6.5,
      curbMat
    );
    leftCurb.receiveShadow = true;
    rightCurb.receiveShadow = true;
    this.root.add(leftCurb, rightCurb);

    // Clean, soft guardrails (NO blinding neon glow!)
    const railOffset = isNight ? 1.4 : 5.8;
    const railMat = isNight
      ? new THREE.MeshStandardMaterial({
          color: '#A5D8F3',
          emissive: '#6AB8E6',
          emissiveIntensity: 0.26,
          roughness: 0.35,
          transparent: true,
          opacity: 0.88,
        })
      : new THREE.MeshStandardMaterial({
          color: '#FAF6EE',
          roughness: 0.55,
          metalness: 0.03,
        });

    const postMat = isNight
      ? new THREE.MeshStandardMaterial({
          color: '#E8A2CE',
          emissive: '#C474AC',
          emissiveIntensity: 0.22,
          roughness: 0.4,
        })
      : new THREE.MeshStandardMaterial({
          color: '#EC8EA9',
          roughness: 0.58,
        });

    for (const side of [-1, 1]) {
      const railPoints: THREE.Vector3[] = [];
      for (let i = 0; i < samples.length; i += 2) {
        const s = samples[i];
        const useBridgeTight = !isNight && s.style === 'bridge';
        const dist = s.halfWidth + (useBridgeTight ? 1.38 : railOffset);
        if (s.hasRail) {
          const pt = s.position
            .clone()
            .addScaledVector(s.right, side * dist)
            .addScaledVector(s.up, 0.92);
          railPoints.push(pt);
        } else if (railPoints.length > 3) {
          this.addRailTube(railPoints, railMat, isNight ? 0.15 : 0.19);
          railPoints.length = 0;
        } else {
          railPoints.length = 0;
        }
      }
      if (railPoints.length > 3) {
        this.addRailTube(railPoints, railMat, isNight ? 0.15 : 0.19);
      }

      const postPositions: THREE.Matrix4[] = [];
      const dummy = new THREE.Object3D();
      for (let i = 0; i < samples.length; i += 10) {
        const s = samples[i];
        if (!s.hasRail) continue;
        const useBridgeTight = !isNight && s.style === 'bridge';
        const dist = s.halfWidth + (useBridgeTight ? 1.38 : railOffset);
        const base = s.position.clone().addScaledVector(s.right, side * dist);
        dummy.position.copy(base).addScaledVector(s.up, 0.52);
        dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), s.up);
        dummy.updateMatrix();
        postPositions.push(dummy.matrix.clone());
      }

      if (postPositions.length > 0) {
        const postGeo = new THREE.CylinderGeometry(0.17, 0.21, 1.15, 8);
        const postInst = new THREE.InstancedMesh(postGeo, postMat, postPositions.length);
        postPositions.forEach((m, idx) => postInst.setMatrixAt(idx, m));
        postInst.castShadow = !isNight;
        this.root.add(postInst);

        const bulbGeo = new THREE.SphereGeometry(0.23, 8, 8);
        const bulbMat = isNight
          ? new THREE.MeshStandardMaterial({
              color: '#F7E28B',
              emissive: '#D6B84D',
              emissiveIntensity: 0.34,
              roughness: 0.35,
            })
          : new THREE.MeshStandardMaterial({
              color: '#F5D872',
              roughness: 0.45,
            });
        const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, postPositions.length);
        const upShift = new THREE.Matrix4().makeTranslation(0, 0.65, 0);
        postPositions.forEach((m, idx) => bulbInst.setMatrixAt(idx, m.clone().multiply(upShift)));
        this.root.add(bulbInst);
      }
    }
  }

  private addRailTube(points: THREE.Vector3[], mat: THREE.Material, radius: number): void {
    const curve = new THREE.CatmullRomCurve3(points, false);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.max(16, Math.floor(points.length * 0.7)), radius, 7, false),
      mat
    );
    tube.castShadow = true;
    this.root.add(tube);
  }

  private buildStartGate(isNight: boolean): void {
    const tex = getProceduralTextures();
    const frame = this.spline.getInterpolatedFrame(0.0);

    const gateGroup = new THREE.Group();
    gateGroup.position.copy(frame.position);
    const rotMat = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
    gateGroup.quaternion.setFromRotationMatrix(rotMat);

    const w = frame.halfWidth * 2 + 1.0;

    const checker = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 4.6),
      new THREE.MeshStandardMaterial({
        map: tex.startChecker,
        roughness: 0.62,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    checker.rotation.x = -Math.PI / 2;
    checker.position.y = 0.04;
    checker.receiveShadow = true;
    gateGroup.add(checker);

    const pillarOffset = frame.halfWidth + 2.4;
    const pillarH = 11.8;

    const pillarMat = new THREE.MeshStandardMaterial({
      color: isNight ? '#5C54A8' : '#F28FB2',
      roughness: 0.48,
    });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#FAF6EE', roughness: 0.45 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#F2CA55', roughness: 0.36, metalness: 0.22 });

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, pillarH, 16), pillarMat);
      col.position.set(side * pillarOffset, pillarH * 0.5, 0);
      col.castShadow = true;
      gateGroup.add(col);

      for (const ry of [2.5, 6.2, 9.8]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.22, 10, 18), whiteMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(side * pillarOffset, ry, 0);
        gateGroup.add(ring);
      }

      const topper = new THREE.Mesh(new THREE.OctahedronGeometry(1.2, 0), goldMat);
      topper.position.set(side * pillarOffset, pillarH + 1.1, 0);
      gateGroup.add(topper);
    }

    const span = pillarOffset * 2;
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(span + 1.2, 2.6, 1.5),
      new THREE.MeshStandardMaterial({
        map: tex.bannerStripe,
        roughness: 0.48,
      })
    );
    beam.position.set(0, pillarH - 0.6, 0);
    beam.castShadow = true;
    gateGroup.add(beam);

    // Cute Chiikawa-eared center medallion emblem
    const emblem = new THREE.Group();
    emblem.position.set(0, pillarH + 1.5, 0);
    const faceDisc = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.7, 24), whiteMat);
    faceDisc.rotation.x = Math.PI / 2;
    emblem.add(faceDisc);
    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.28, 10, 28), goldMat);
    emblem.add(rimRing);
    for (const sx of [-1.45, 1.45]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 12), whiteMat);
      ear.position.set(sx, 2.0, 0);
      emblem.add(ear);
    }
    gateGroup.add(emblem);

    // Labor Armor-san (労働の鎧さん) standing proudly beside start gate as race marshals!
    const marshalLeft = this.createArmorSan('#9EA6B3');
    marshalLeft.position.set(-pillarOffset - 2.3, 0, 1.4);
    marshalLeft.rotation.y = 0.55;
    gateGroup.add(marshalLeft);

    const marshalRight = this.createArmorSan('#E6C35A');
    marshalRight.position.set(pillarOffset + 2.3, 0, 1.4);
    marshalRight.rotation.y = -0.55;
    gateGroup.add(marshalRight);

    // Hanging 3-light race countdown traffic light pod (soft clean emissive)
    const pod = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 1.55, 1.1),
      new THREE.MeshStandardMaterial({ color: '#2F364F', roughness: 0.48 })
    );
    pod.position.set(0, pillarH - 2.6, 0.4);
    gateGroup.add(pod);

    this.startLightMeshes = [];
    for (let i = 0; i < 3; i++) {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.46, 14, 14),
        new THREE.MeshStandardMaterial({
          color: '#3D445C',
          emissive: '#000000',
          emissiveIntensity: 0,
          roughness: 0.25,
        })
      );
      lamp.position.set((i - 1) * 1.45, pillarH - 2.6, 0.88);
      gateGroup.add(lamp);
      this.startLightMeshes.push(lamp);
    }

    this.root.add(gateGroup);
  }

  public setStartLightStage(stage: 0 | 1 | 2 | 3 | 4): void {
    this.startLightMeshes.forEach((mesh, idx) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (stage === 4) {
        mat.color.set('#5CE882');
        mat.emissive.set('#3CD666');
        mat.emissiveIntensity = 1.05;
      } else if (stage >= idx + 1) {
        mat.color.set('#F25C72');
        mat.emissive.set('#E03852');
        mat.emissiveIntensity = 1.0;
      } else {
        mat.color.set('#3D445C');
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
      }
    });
  }

  private buildBoostPads(): void {
    const tex = getProceduralTextures();
    for (const pad of this.spline.config.boostPads) {
      const frame = this.spline.getInterpolatedFrame(pad.t);
      const padTex = tex.boostPad.clone();
      padTex.needsUpdate = true;

      // Crisp animated arrows with restrained glow — ZERO eye fatigue!
      const mat = new THREE.MeshStandardMaterial({
        map: padTex,
        emissiveMap: padTex,
        emissive: new THREE.Color('#E8F8FF'),
        emissiveIntensity: 0.36,
        roughness: 0.32,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      this.boostMaterials.push(mat);

      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pad.width, pad.length), mat);
      const group = new THREE.Group();
      group.position
        .copy(frame.position)
        .addScaledVector(frame.right, pad.lateralOffset)
        .addScaledVector(frame.up, 0.06);

      const rotMat = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
      group.quaternion.setFromRotationMatrix(rotMat);

      mesh.rotation.x = -Math.PI / 2;
      group.add(mesh);
      this.root.add(group);
    }
  }

  private buildJumpRamps(): void {
    const tex = getProceduralTextures();
    const rampMat = new THREE.MeshStandardMaterial({
      map: tex.rampChevron,
      emissive: '#E5A242',
      emissiveIntensity: 0.16,
      roughness: 0.42,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      color: '#EE86AA',
      roughness: 0.48,
    });

    for (const ramp of this.spline.config.jumpRamps) {
      const frame = this.spline.getInterpolatedFrame(ramp.t);
      const hw = ramp.width * 0.5;
      const hl = ramp.length * 0.5;
      const h = ramp.height;

      const geo = new THREE.BufferGeometry();
      const topPositions = new Float32Array([
        -hw, 0.04, hl,
        hw, 0.04, hl,
        hw, h, -hl,
        -hw, 0.04, hl,
        hw, h, -hl,
        -hw, h, -hl,
      ]);
      const topUvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
      geo.setAttribute('position', new THREE.BufferAttribute(topPositions, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(topUvs, 2));
      geo.computeVertexNormals();

      const topMesh = new THREE.Mesh(geo, rampMat);
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;

      const wallGeo = new THREE.BufferGeometry();
      const wallVerts = new Float32Array([
        -hw, 0, hl, -hw, h, -hl, -hw, 0, -hl,
        hw, 0, hl, hw, 0, -hl, hw, h, -hl,
        -hw, 0, -hl, -hw, h, -hl, hw, h, -hl,
        -hw, 0, -hl, hw, h, -hl, hw, 0, -hl,
      ]);
      wallGeo.setAttribute('position', new THREE.BufferAttribute(wallVerts, 3));
      wallGeo.computeVertexNormals();
      const wallMesh = new THREE.Mesh(wallGeo, sideMat);

      const group = new THREE.Group();
      group.position.copy(frame.position).addScaledVector(frame.right, ramp.lateralOffset);
      const rotMat = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
      group.quaternion.setFromRotationMatrix(rotMat);
      group.add(topMesh, wallMesh);
      this.root.add(group);
    }
  }

  private buildTurnSigns(): void {
    const tex = getProceduralTextures();
    const samples = this.spline.samples;
    const poleMat = new THREE.MeshStandardMaterial({ color: '#FAF6EE', roughness: 0.5 });

    let cooldown = 0;
    for (let i = 0; i < samples.length; i += 6) {
      if (cooldown > 0) {
        cooldown--;
        continue;
      }
      const s = samples[i];
      if (Math.abs(s.curvature) > 0.009) {
        const isRightTurn = s.curvature > 0;
        const outerSide = isRightTurn ? -1 : 1;

        for (let k = 0; k < 3; k++) {
          const idx = (i + k * 9) % samples.length;
          const sk = samples[idx];
          const signMat = new THREE.MeshStandardMaterial({
            map: isRightTurn ? tex.turnSignRight : tex.turnSignLeft,
            emissiveMap: isRightTurn ? tex.turnSignRight : tex.turnSignLeft,
            emissive: new THREE.Color('#F5DC84'),
            emissiveIntensity: 0.35, // Soft pulsing readability, zero harsh flash!
            roughness: 0.45,
          });
          this.turnSigns.push({ mat: signMat, phase: k * 1.4 });

          const board = new THREE.Group();
          const panel = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.3, 0.25), signMat);
          panel.position.y = 2.6;
          panel.castShadow = true;
          board.add(panel);

          for (const px of [-1.15, 1.15]) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.6, 8), poleMat);
            leg.position.set(px, 1.3, 0);
            board.add(leg);
          }

          const dist = sk.halfWidth + 2.5;
          board.position.copy(sk.position).addScaledVector(sk.right, outerSide * dist);
          const faceTarget = sk.position
            .clone()
            .addScaledVector(sk.tangent, -26)
            .addScaledVector(sk.up, 2.4);
          board.lookAt(faceTarget);
          this.root.add(board);
        }
        cooldown = 12;
      }
    }
  }

  private buildMeadowDecorations(): void {
    // 1. Fluffy storybook clouds drifting gently
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.92 });
    for (let i = 0; i < 24; i++) {
      const cGroup = new THREE.Group();
      const puffs = 4 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const r = 7 + ((i + p) % 4) * 3.8;
        const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), cloudMat);
        sphere.position.set((p - puffs * 0.5) * 8.5, Math.sin(p * 1.7) * 2.4, (p % 2 - 0.5) * 4.5);
        sphere.scale.set(1.22, 0.7, 0.95);
        cGroup.add(sphere);
      }
      const angle = (i / 24) * Math.PI * 2;
      const dist = 120 + (i % 4) * 115;
      const baseY = 66 + (i % 5) * 16;
      cGroup.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
      this.root.add(cGroup);
      this.clouds.push({ mesh: cGroup, speed: 1.1 + (i % 3) * 0.55, baseY, phase: i * 0.9 });
    }

    // 2. Pastel hot-air balloons
    const balloonColors = [
      ['#F292B6', '#FAF0B8'],
      ['#7ACBF2', '#FAF8F4'],
      ['#B698EB', '#F7DF84'],
      ['#8ADBA0', '#F5B5CA'],
      ['#F2B47A', '#FAF5E2'],
      ['#98D8E6', '#F8C4D8'],
    ];
    for (let i = 0; i < 6; i++) {
      const b = this.createHotAirBalloon(balloonColors[i][0], balloonColors[i][1]);
      const angle = (i / 6) * Math.PI * 2 + 0.35;
      const dist = 240 + (i % 2) * 90;
      const baseY = 56 + (i % 3) * 18;
      b.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
      this.root.add(b);
      this.balloons.push({ mesh: b, baseY, phase: i * 1.25 });
    }

    // 3. Distant Fairy-tale Castle landmark
    const castle = this.createFairytaleCastle();
    castle.position.set(-220, 4, -310);
    castle.rotation.y = 0.55;
    this.root.add(castle);

    // 4. Three cozy Storybook Windmills
    for (const [wx, wy, wz, rot] of [
      [-125, 2, -20, 0.7],
      [155, 6, -155, -0.5],
      [155, 2, 165, -1.1],
    ]) {
      const wm = this.createWindmill();
      wm.position.set(wx, wy, wz);
      wm.rotation.y = rot;
      this.root.add(wm);
    }

    // 5. Two Chiikawa "Rou" Ramen Shops with Ramen Armor-san!
    const ramen1 = this.createRamenShop();
    ramen1.position.set(112, 2.5, 250);
    ramen1.rotation.y = -0.35;
    this.root.add(ramen1);

    const ramen2 = this.createRamenShop();
    ramen2.position.set(-55, 0.5, 10);
    ramen2.rotation.y = 1.25;
    this.root.add(ramen2);

    // 6. Two "Mucha-uma Coffee" Stalls (むちゃうま珈琲) from the official chart!
    const cafe1 = this.createCoffeeStall();
    cafe1.position.set(225, 11.0, -215);
    cafe1.rotation.y = -0.8;
    this.root.add(cafe1);

    const cafe2 = this.createCoffeeStall();
    cafe2.position.set(-155, 2.5, 225);
    cafe2.rotation.y = 0.7;
    this.root.add(cafe2);

    // 7. Start Grandstands filled with cheering Pajama Parties (パジャマパーティーズ)!
    const standLeft = this.createGrandstand(-1, false);
    standLeft.position.set(-24, -0.4, -10);
    standLeft.rotation.y = Math.PI / 2;
    this.root.add(standLeft);

    const standRight = this.createGrandstand(1, false);
    standRight.position.set(24, -0.4, -10);
    standRight.rotation.y = -Math.PI / 2;
    this.root.add(standRight);

    // 8. Lush Sakura & Pine trees safely lining the entire 2050m track!
    const sakuraPalette = ['#F7BCD2', '#F9CEDE', '#F2A8C4'];
    const pinePalette = ['#56B86E', '#48A661', '#6EC47A'];
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#946A4A', roughness: 0.92 });

    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < 185; i++) {
      const s = this.spline.samples[Math.floor(rand() * this.spline.sampleCount)];
      if (s.style === 'bridge') continue;
      const side = rand() > 0.5 ? 1 : -1;
      const dist = s.halfWidth + 11 + rand() * 44;
      const pos = s.position.clone().addScaledVector(s.right, side * dist);

      if (this.spline.getDistanceToTrack2D(pos.x, pos.z) < 17.5) continue;
      if (Math.abs(pos.x) < 36 && pos.z > -46 && pos.z < 30) continue;

      const isSakura = rand() > 0.35;
      const scale = 0.88 + rand() * 0.75;
      const tree = isSakura
        ? this.createSakuraTree(sakuraPalette[i % sakuraPalette.length], trunkMat)
        : this.createPineTree(pinePalette[i % pinePalette.length], trunkMat);
      tree.position.set(pos.x, Math.max(-0.5, s.position.y - 0.5), pos.z);
      tree.scale.setScalar(scale);
      tree.rotation.y = rand() * Math.PI * 2;
      this.root.add(tree);
    }

    // Lush roadside wildflower bushes
    const bushMat = new THREE.MeshStandardMaterial({ color: '#69C26D', roughness: 0.88 });
    const bloomColors = ['#F498BC', '#F5DF78', '#FAF8F4', '#98DAF2'];
    for (let i = 0; i < this.spline.sampleCount; i += 12) {
      const s = this.spline.samples[i];
      if (s.style === 'bridge') continue;
      for (const side of [-1, 1]) {
        const bush = new THREE.Group();
        const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 1), bushMat);
        leaf.scale.set(1.3, 0.72, 1.1);
        bush.add(leaf);

        const flMat = new THREE.MeshStandardMaterial({
          color: bloomColors[(i + (side > 0 ? 1 : 0)) % bloomColors.length],
          roughness: 0.65,
        });
        for (let f = 0; f < 3; f++) {
          const fl = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), flMat);
          fl.position.set((f - 1) * 0.55, 0.55 + (f % 2) * 0.16, (f - 1) * 0.2);
          bush.add(fl);
        }

        const p = s.position.clone().addScaledVector(s.right, side * (s.halfWidth + 7.5));
        bush.position.set(p.x, p.y + 0.12, p.z);
        this.root.add(bush);
      }
    }
  }

  private buildRainbowDecorations(): void {
    // 1. Soft pastel star-rings arching gracefully along the 2180m starry track!
    const ringTs = [0.06, 0.18, 0.34, 0.48, 0.64, 0.79, 0.93];
    const ringColors = ['#E596C6', '#84CEE8', '#F2DB88', '#B89EEB'];

    ringTs.forEach((t, idx) => {
      const frame = this.spline.getInterpolatedFrame(t);
      const ringGroup = new THREE.Group();
      ringGroup.position.copy(frame.position).addScaledVector(frame.up, 3.8);
      const rotMat = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
      ringGroup.quaternion.setFromRotationMatrix(rotMat);

      const col = ringColors[idx % ringColors.length];
      const mainRing = new THREE.Mesh(
        new THREE.TorusGeometry(frame.halfWidth + 5.6, 0.42, 12, 48),
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.28, // Tasteful gentle glow!
          roughness: 0.35,
        })
      );
      ringGroup.add(mainRing);

      const starBeadMat = new THREE.MeshStandardMaterial({
        color: '#F8E69B',
        emissive: '#E0C45C',
        emissiveIntensity: 0.42,
        roughness: 0.3,
      });
      for (let b = 0; b < 8; b++) {
        const a = (b / 8) * Math.PI * 2;
        const bead = new THREE.Mesh(new THREE.OctahedronGeometry(0.82, 0), starBeadMat);
        bead.position.set(Math.cos(a) * (frame.halfWidth + 5.6), Math.sin(a) * (frame.halfWidth + 5.6), 0);
        ringGroup.add(bead);
      }

      this.root.add(ringGroup);
      this.starRings.push(mainRing);
    });

    // 2. Signature Giant "Mucha-uma Pudding" (むちゃうまプリン) Floating Island landmark!
    const puddingIsland = this.createGiantPuddingIsland();
    puddingIsland.position.set(220, 26, -125);
    this.root.add(puddingIsland);
    this.floatingCandies.push({ obj: puddingIsland, baseY: 26, phase: 0.4, rotSpeed: 0.14 });

    // 3. Soft floating macarons, star candies, warm paper lanterns & cute Obake (おばけ) ghosts!
    const candyColors = ['#E896C0', '#84D2ED', '#F2DE8A', '#BBA2EA', '#94DBA8'];
    for (let i = 0; i < 64; i++) {
      const s = this.spline.samples[(i * 17) % this.spline.sampleCount];
      const side = i % 2 === 0 ? 1 : -1;
      const dist = s.halfWidth + 16 + (i % 4) * 10;
      const pos = s.position.clone().addScaledVector(s.right, side * dist);
      pos.y += (i % 5) * 4.5 - 4;

      const col = candyColors[i % candyColors.length];
      const kind = i % 4;
      const obj =
        kind === 0
          ? this.createGiantMacaron(col)
          : kind === 1
            ? this.createStarCandy(col)
            : kind === 2
              ? this.createFloatingLantern(col)
              : this.createCuteObake();

      obj.position.copy(pos);
      this.root.add(obj);
      this.floatingCandies.push({
        obj,
        baseY: pos.y,
        phase: i * 0.85,
        rotSpeed: 0.35 + (i % 3) * 0.18,
      });
    }

    // 4. Floating Pajama Parties cheering stands near start line
    for (const side of [-1, 1]) {
      const stand = this.createGrandstand(side, true);
      stand.position.set(side * 24, 0.5, -14);
      stand.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.root.add(stand);
    }
  }

  private buildAmbientParticles(isNight: boolean): void {
    const count = 260;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = isNight
      ? [new THREE.Color('#9EDAF2'), new THREE.Color('#E8A6D6'), new THREE.Color('#F5E6A6')]
      : [new THREE.Color('#F7C0D6'), new THREE.Color('#FAF2F5'), new THREE.Color('#F5E29A')];

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 680;
      positions[i * 3 + 1] = 2 + Math.random() * 62;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 680;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const tex = getProceduralTextures();
    const mat = new THREE.PointsMaterial({
      size: isNight ? 1.8 : 1.35,
      map: isNight ? tex.particleStar : tex.particleGlow,
      vertexColors: true,
      transparent: true,
      opacity: isNight ? 0.55 : 0.65,
      depthWrite: false,
    });

    this.ambientPetals = new THREE.Points(geo, mat);
    this.root.add(this.ambientPetals);
  }

  private createArmorSan(armorColor: string): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: armorColor, roughness: 0.45, metalness: 0.35 });
    const visorMat = new THREE.MeshStandardMaterial({ color: '#3A3A48', roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 1.8, 12), mat);
    body.position.y = 1.25;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 12), mat);
    head.position.y = 2.55;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 0.3), visorMat);
    visor.position.set(0, 2.55, 0.52);
    g.add(body, head, visor);
    return g;
  }

  private createSakuraTree(blossomColor: string, trunkMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.72, 4.4, 10), trunkMat);
    trunk.position.y = 2.2;
    trunk.castShadow = true;
    g.add(trunk);

    const canopyMat = new THREE.MeshStandardMaterial({ color: blossomColor, roughness: 0.82 });
    const clusters = [
      [0, 5.4, 0, 2.55],
      [-1.55, 4.7, 0.9, 1.9],
      [1.55, 4.8, 0.7, 1.9],
      [0.1, 4.6, -1.5, 1.85],
      [0.4, 6.4, 0.2, 1.7],
    ];
    for (const [cx, cy, cz, r] of clusters) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), canopyMat);
      puff.position.set(cx, cy, cz);
      puff.castShadow = true;
      g.add(puff);
    }
    return g;
  }

  private createPineTree(leafColor: string, trunkMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.62, 3.2, 10), trunkMat);
    trunk.position.y = 1.6;
    trunk.castShadow = true;
    g.add(trunk);

    const leafMat = new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.84 });
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.65 - i * 0.55, 3.3, 10), leafMat);
      cone.position.y = 3.4 + i * 1.9;
      cone.castShadow = true;
      g.add(cone);
    }
    return g;
  }

  private createHotAirBalloon(colA: string, colB: string): THREE.Group {
    const g = new THREE.Group();
    const env = new THREE.Mesh(
      new THREE.SphereGeometry(7.5, 18, 14),
      new THREE.MeshStandardMaterial({ color: colA, roughness: 0.58 })
    );
    env.scale.set(1, 1.24, 1);
    g.add(env);

    const band = new THREE.Mesh(
      new THREE.TorusGeometry(7.45, 0.9, 8, 22),
      new THREE.MeshStandardMaterial({ color: colB, roughness: 0.58 })
    );
    band.rotation.x = Math.PI / 2;
    g.add(band);

    const basket = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.2, 2.6),
      new THREE.MeshStandardMaterial({ color: '#AD7648', roughness: 0.88 })
    );
    basket.position.y = -11.5;
    g.add(basket);
    return g;
  }

  private createWindmill(): THREE.Group {
    const g = new THREE.Group();
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 5.4, 17.5, 14),
      new THREE.MeshStandardMaterial({ color: '#FAF5EB', roughness: 0.74 })
    );
    tower.position.y = 8.75;
    tower.castShadow = true;
    g.add(tower);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(4.6, 5.2, 14),
      new THREE.MeshStandardMaterial({ color: '#EA7A92', roughness: 0.6 })
    );
    roof.position.y = 19.8;
    roof.castShadow = true;
    g.add(roof);

    const hub = new THREE.Group();
    hub.position.set(0, 14.8, 4.2);
    const bladeMat = new THREE.MeshStandardMaterial({ color: '#F5DB8C', roughness: 0.65 });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#945E36', roughness: 0.78 });
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 9.8, 0.35), frameMat);
      spar.position.y = 4.9;
      arm.add(spar);
      const sail = new THREE.Mesh(new THREE.BoxGeometry(2.3, 7.5, 0.14), bladeMat);
      sail.position.set(1.2, 5.7, 0.15);
      arm.add(sail);
      hub.add(arm);
    }
    hub.add(new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 10), frameMat));

    g.add(hub);
    this.windmillBlades.push(hub);
    return g;
  }

  private createRamenShop(): THREE.Group {
    const tex = getProceduralTextures();
    const g = new THREE.Group();
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(12.2, 6.4, 8.6),
      new THREE.MeshStandardMaterial({ color: '#FAF0DD', roughness: 0.78 })
    );
    wall.position.y = 3.2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(9.4, 3.8, 4),
      new THREE.MeshStandardMaterial({ color: '#DE6270', roughness: 0.6 })
    );
    roof.position.y = 8.2;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.18, 1, 0.9);
    roof.castShadow = true;
    g.add(roof);

    // Hand-drawn "郎 ラーメン" wooden signboard!
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 2.1, 0.36),
      new THREE.MeshStandardMaterial({ map: tex.ramenSign, roughness: 0.55 })
    );
    sign.position.set(0, 6.4, 4.48);
    g.add(sign);

    // Red noren door curtains
    const norenMat = new THREE.MeshStandardMaterial({ color: '#CF4E58', roughness: 0.72 });
    for (let i = -2; i <= 2; i++) {
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.9, 0.18), norenMat);
      cloth.position.set(i * 1.4, 3.7, 4.42);
      g.add(cloth);
    }

    // Warm soft paper lanterns (low glare!)
    const lanternMat = new THREE.MeshStandardMaterial({
      color: '#FAE9A8',
      emissive: '#E5AE48',
      emissiveIntensity: 0.38,
      roughness: 0.48,
    });
    for (const lx of [-4.6, 4.6]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), lanternMat);
      lan.scale.set(0.85, 1.2, 0.85);
      lan.position.set(lx, 4.6, 4.6);
      g.add(lan);
    }

    // Ramen Armor-san greeting outside the door!
    const chef = this.createArmorSan('#EAD07E');
    chef.position.set(5.6, 0, 5.2);
    chef.rotation.y = -0.35;
    g.add(chef);

    return g;
  }

  private createCoffeeStall(): THREE.Group {
    const tex = getProceduralTextures();
    const g = new THREE.Group();
    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 2.4, 4.8),
      new THREE.MeshStandardMaterial({ color: '#BA8556', roughness: 0.84 })
    );
    counter.position.y = 1.2;
    counter.castShadow = true;
    g.add(counter);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#8A5D3B', roughness: 0.85 });
    for (const [px, pz] of [
      [-3.8, -2.1],
      [3.8, -2.1],
      [-3.8, 2.1],
      [3.8, 2.1],
    ]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 5.2, 8), poleMat);
      p.position.set(px, 2.6, pz);
      g.add(p);
    }

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(9.4, 0.5, 6.2),
      new THREE.MeshStandardMaterial({ color: '#78B68A', roughness: 0.65 })
    );
    roof.position.y = 5.4;
    roof.rotation.x = 0.08;
    roof.castShadow = true;
    g.add(roof);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 1.8, 0.3),
      new THREE.MeshStandardMaterial({ map: tex.coffeeSign, roughness: 0.55 })
    );
    sign.position.set(0, 6.2, 2.8);
    g.add(sign);

    // Cute white coffee-shop owner behind the counter!
    const owner = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 14, 12),
      new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.72 })
    );
    owner.position.set(0, 3.1, 0);
    g.add(owner);

    return g;
  }

  private createFairytaleCastle(): THREE.Group {
    const g = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: '#FAF4F6', roughness: 0.74 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#EE95B8', roughness: 0.55 });
    const blueRoofMat = new THREE.MeshStandardMaterial({ color: '#84C6F0', roughness: 0.55 });

    const keep = new THREE.Mesh(new THREE.BoxGeometry(30, 26, 22), wallMat);
    keep.position.y = 13;
    g.add(keep);

    for (const [tx, tz, r, h, rMat] of [
      [-15, -11, 5.4, 36, roofMat],
      [15, -11, 5.4, 36, roofMat],
      [-15, 11, 5.4, 32, blueRoofMat],
      [15, 11, 5.4, 32, blueRoofMat],
      [0, 0, 7.6, 48, roofMat],
    ] as const) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r, h, 14), wallMat);
      cyl.position.set(tx, h * 0.5, tz);
      g.add(cyl);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(r * 1.15, h * 0.36, 14), rMat);
      spire.position.set(tx, h + h * 0.18, tz);
      g.add(spire);
    }
    return g;
  }

  private createGrandstand(side: number, neon: boolean): THREE.Group {
    const g = new THREE.Group();
    const baseMat = new THREE.MeshStandardMaterial({
      color: neon ? '#3D3B78' : '#FAF4EA',
      roughness: 0.65,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: neon ? '#C984C6' : side > 0 ? '#F090B4' : '#7BC4EE',
      roughness: 0.55,
    });

    for (let row = 0; row < 3; row++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(30, 1.4, 2.8), baseMat);
      step.position.set(0, 0.7 + row * 1.4, -row * 2.5);
      step.castShadow = !neon;
      step.receiveShadow = true;
      g.add(step);
    }

    const awning = new THREE.Mesh(new THREE.BoxGeometry(31.5, 0.5, 9.2), canopyMat);
    awning.position.set(0, 8.6, -2.5);
    awning.rotation.x = 0.14;
    g.add(awning);

    // Cheering Pajama Parties (パジャマパーティーズ: purple, blue, pink, yellow onesie fans!)
    const pajamaHoodColors = ['#B898E8', '#7EC2EE', '#F49BB8', '#F6DF78'];
    const faceMat = new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.74 });

    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 9; col++) {
        const fan = new THREE.Group();
        const hoodCol = pajamaHoodColors[(row * 3 + col) % pajamaHoodColors.length];
        const hoodMat = new THREE.MeshStandardMaterial({ color: hoodCol, roughness: 0.75 });

        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 10), hoodMat);
        fan.add(hood);
        const face = new THREE.Mesh(new THREE.SphereGeometry(0.52, 10, 10), faceMat);
        face.position.set(0, -0.02, 0.28);
        fan.add(face);
        for (const ex of [-0.46, 0.46]) {
          const ear = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), hoodMat);
          ear.position.set(ex, 0.58, 0);
          fan.add(ear);
        }

        const baseY = 2.0 + row * 1.4;
        fan.position.set((col - 4) * 3.1 + (row % 2) * 0.5, baseY, -row * 2.5 + 0.2);
        g.add(fan);
        this.spectators.push({
          mesh: fan,
          baseY,
          phase: col * 0.7 + row * 1.9,
          speed: 5.5 + (col % 3) * 1.1,
        });
      }
    }
    return g;
  }

  private createGiantPuddingIsland(): THREE.Group {
    const g = new THREE.Group();
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(20, 15, 2.8, 28),
      new THREE.MeshStandardMaterial({ color: '#FAF6EE', roughness: 0.45 })
    );
    plate.position.y = -1.4;
    g.add(plate);

    const custard = new THREE.Mesh(
      new THREE.CylinderGeometry(11.5, 15.5, 12.5, 28),
      new THREE.MeshStandardMaterial({ color: '#F7DF84', roughness: 0.42 })
    );
    custard.position.y = 6.2;
    g.add(custard);

    const caramel = new THREE.Mesh(
      new THREE.CylinderGeometry(11.6, 12.2, 3.2, 28),
      new THREE.MeshStandardMaterial({ color: '#9E542E', roughness: 0.35 })
    );
    caramel.position.y = 12.6;
    g.add(caramel);

    const cherry = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 14, 12),
      new THREE.MeshStandardMaterial({ color: '#E85E74', roughness: 0.32 })
    );
    cherry.position.y = 15.8;
    g.add(cherry);
    return g;
  }

  private createCuteObake(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: '#FAF8F4',
      emissive: '#DCE6FA',
      emissiveIntensity: 0.16,
      roughness: 0.65,
    });
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 14), mat);
    head.position.y = 1.4;
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3.2, 16), mat);
    skirt.position.y = 0.2;
    g.add(head, skirt);

    const eyeMat = new THREE.MeshBasicMaterial({ color: '#3A2A28' });
    for (const ex of [-0.65, 0.65]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), eyeMat);
      eye.position.set(ex, 1.5, 2.05);
      g.add(eye);
    }
    return g;
  }

  private createGiantMacaron(color: string): THREE.Group {
    const g = new THREE.Group();
    const shellMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.14,
      roughness: 0.48,
    });
    const creamMat = new THREE.MeshStandardMaterial({ color: '#FAF6EE', roughness: 0.55 });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 1.8, 18), shellMat);
    top.position.y = 1.45;
    const bot = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 3.8, 1.8, 18), shellMat);
    bot.position.y = -1.45;
    const cream = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 4.0, 1.2, 18), creamMat);
    g.add(top, bot, cream);
    g.rotation.z = 0.3;
    return g;
  }

  private createStarCandy(color: string): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.28,
      roughness: 0.38,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(3.0, 0), mat);
    const cross = new THREE.Mesh(new THREE.OctahedronGeometry(3.0, 0), mat);
    cross.rotation.set(Math.PI / 4, Math.PI / 4, 0);
    g.add(core, cross);
    return g;
  }

  private createFloatingLantern(color: string): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 14, 12),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.34,
        roughness: 0.42,
      })
    );
    body.scale.set(0.88, 1.25, 0.88);
    const capMat = new THREE.MeshStandardMaterial({ color: '#EED274', roughness: 0.45 });
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.25, 0.48, 10), capMat);
    topCap.position.y = 2.65;
    const botCap = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.85, 0.48, 10), capMat);
    botCap.position.y = -2.65;
    g.add(body, topCap, botCap);
    return g;
  }

  private buildRibbonMesh(
    samples: TrackSpline['samples'],
    leftOffsetFn: (s: TrackSpline['samples'][number]) => number,
    rightOffsetFn: (s: TrackSpline['samples'][number]) => number,
    yOffset: number,
    vScale: number,
    material: THREE.Material,
    includeFn?: (s: TrackSpline['samples'][number]) => boolean
  ): THREE.Mesh {
    const N = samples.length;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= N; i++) {
      const s = samples[i % N];
      const dist = i === N ? this.spline.totalLength : s.distance;
      const v = dist * vScale;

      const leftPos = s.position
        .clone()
        .addScaledVector(s.right, leftOffsetFn(s))
        .addScaledVector(s.up, yOffset);
      const rightPos = s.position
        .clone()
        .addScaledVector(s.right, rightOffsetFn(s))
        .addScaledVector(s.up, yOffset);

      positions.push(leftPos.x, leftPos.y, leftPos.z, rightPos.x, rightPos.y, rightPos.z);
      normals.push(s.up.x, s.up.y, s.up.z, s.up.x, s.up.y, s.up.z);
      uvs.push(0, v, 1, v);

      if (i < N) {
        if (!includeFn || includeFn(s)) {
          const base = i * 2;
          indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return new THREE.Mesh(geo, material);
  }

  private buildOpenRibbonMesh(
    slice: TrackSpline['samples'],
    leftOffsetFn: (s: TrackSpline['samples'][number]) => number,
    rightOffsetFn: (s: TrackSpline['samples'][number]) => number,
    yOffset: number,
    vScale: number,
    material: THREE.Material
  ): THREE.Mesh {
    const N = slice.length;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < N; i++) {
      const s = slice[i];
      const v = s.distance * vScale;
      const leftPos = s.position
        .clone()
        .addScaledVector(s.right, leftOffsetFn(s))
        .addScaledVector(s.up, yOffset);
      const rightPos = s.position
        .clone()
        .addScaledVector(s.right, rightOffsetFn(s))
        .addScaledVector(s.up, yOffset);

      positions.push(leftPos.x, leftPos.y, leftPos.z, rightPos.x, rightPos.y, rightPos.z);
      normals.push(s.up.x, s.up.y, s.up.z, s.up.x, s.up.y, s.up.z);
      uvs.push(0, v, 1, v);

      if (i < N - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return new THREE.Mesh(geo, material);
  }

  private buildUnderDeckMesh(
    samples: TrackSpline['samples'],
    thickness: number,
    material: THREE.Material
  ): THREE.Mesh {
    const N = samples.length;
    const positions: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= N; i++) {
      const s = samples[i % N];
      const w = s.halfWidth + 1.3;
      const tl = s.position.clone().addScaledVector(s.right, -w).addScaledVector(s.up, -0.05);
      const tr = s.position.clone().addScaledVector(s.right, w).addScaledVector(s.up, -0.05);
      const bl = s.position
        .clone()
        .addScaledVector(s.right, -w * 0.86)
        .addScaledVector(s.up, -thickness);
      const br = s.position
        .clone()
        .addScaledVector(s.right, w * 0.86)
        .addScaledVector(s.up, -thickness);

      positions.push(
        tl.x, tl.y, tl.z,
        tr.x, tr.y, tr.z,
        bl.x, bl.y, bl.z,
        br.x, br.y, br.z
      );

      if (i < N) {
        const b = i * 4;
        const n = (i + 1) * 4;
        indices.push(b + 0, n + 0, b + 2, b + 2, n + 0, n + 2);
        indices.push(b + 1, b + 3, n + 1, b + 3, n + 3, n + 1);
        indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }

  public update(dt: number, elapsed: number): void {
    for (const mat of this.boostMaterials) {
      if (mat.map) mat.map.offset.y -= dt * 2.2;
    }

    // Gentle non-blinding wave pulse on corner signs
    for (const ts of this.turnSigns) {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * 4.5 - ts.phase);
      ts.mat.emissiveIntensity = 0.2 + wave * 0.42;
    }

    for (const c of this.clouds) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > 480) c.mesh.position.x = -480;
      c.mesh.position.y = c.baseY + Math.sin(elapsed * 0.42 + c.phase) * 1.4;
    }

    for (const b of this.balloons) {
      b.mesh.position.y = b.baseY + Math.sin(elapsed * 0.65 + b.phase) * 3.0;
      b.mesh.rotation.y += dt * 0.12;
    }

    for (const blades of this.windmillBlades) {
      blades.rotation.z -= dt * 0.9;
    }

    for (const ring of this.starRings) {
      ring.rotation.z += dt * 0.25;
    }

    for (const item of this.floatingCandies) {
      item.obj.position.y = item.baseY + Math.sin(elapsed * 1.2 + item.phase) * 1.6;
      item.obj.rotation.y += dt * item.rotSpeed;
    }

    for (const sp of this.spectators) {
      sp.mesh.position.y = sp.baseY + Math.abs(Math.sin(elapsed * sp.speed + sp.phase)) * 0.48;
    }

    if (this.ambientPetals) {
      this.ambientPetals.rotation.y += dt * 0.015;
    }
  }
}
