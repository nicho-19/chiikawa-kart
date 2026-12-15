import * as THREE from 'three';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { TrackSpline } from './TrackSpline';

interface AnimatedBalloon {
  mesh: THREE.Group;
  baseY: number;
  phase: number;
}

interface TurnSignItem {
  mat: THREE.MeshStandardMaterial;
  phase: number;
}

interface InstancedCloudPuff {
  index: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  sx: number;
  sy: number;
  sz: number;
  speed: number;
  phase: number;
}

interface InstancedSpectatorEntry {
  baseX: number;
  baseY: number;
  baseZ: number;
  rotY: number;
  phase: number;
  speed: number;
}

export class TrackSceneBuilder {
  public readonly root = new THREE.Group();
  private readonly spline: TrackSpline;
  private readonly lowPower: boolean;

  private boostMaterials: THREE.MeshStandardMaterial[] = [];
  private riverNormalMap: THREE.Texture | null = null;
  private auroraTextures: THREE.Texture[] = [];
  private balloons: AnimatedBalloon[] = [];
  private windmillBlades: THREE.Object3D[] = [];
  private starRings: THREE.Object3D[] = [];
  private floatingCandies: Array<{ obj: THREE.Object3D; baseY: number; phase: number; rotSpeed: number }> = [];
  private turnSigns: TurnSignItem[] = [];
  private startLightMeshes: THREE.Mesh[] = [];
  private ambientPetals: THREE.Points | null = null;

  // Batched InstancedMesh dynamic animators (massive mobile FPS win!)
  private cloudInst: THREE.InstancedMesh | null = null;
  private cloudPuffs: InstancedCloudPuff[] = [];

  private spectatorHoodInst: THREE.InstancedMesh | null = null;
  private spectatorFaceInst: THREE.InstancedMesh | null = null;
  private spectatorEntries: InstancedSpectatorEntry[] = [];

  private readonly tmpDummy = new THREE.Object3D();

  constructor(spline: TrackSpline, lowPower = false) {
    this.spline = spline;
    this.lowPower = lowPower;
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
    const skyGeo = new THREE.SphereGeometry(920, 24, 16);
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
    const segs = this.lowPower ? 44 : 76;
    const groundGeo = new THREE.PlaneGeometry(1650, 1650, segs, segs);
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
      normalMap: this.lowPower ? null : tex.meadowGrassNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.92,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.root.add(ground);

    // Sparkling animated storybook river with rippling water NormalMap beneath the wooden bridge!
    const riverGeo = new THREE.PlaneGeometry(240, 62);
    riverGeo.rotateX(-Math.PI / 2);
    this.riverNormalMap = tex.waterNormal;
    const riverMat = new THREE.MeshPhysicalMaterial({
      color: '#6AC4EE',
      normalMap: this.riverNormalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.16,
      metalness: 0.08,
      clearcoat: 0.8,
      clearcoatRoughness: 0.14,
    });
    const river = new THREE.Mesh(riverGeo, riverMat);
    river.position.set(330, 0.2, 145);
    river.rotation.y = 0.22;
    this.root.add(river);

    // Floating river lily pads, lotus buds & cozy wooden rowboat beneath the bridge!
    const lilyMat = new THREE.MeshStandardMaterial({ color: '#65C470', roughness: 0.72 });
    const lotusMat = new THREE.MeshStandardMaterial({ color: '#F7A8C6', roughness: 0.55 });
    const lilyCount = this.lowPower ? 14 : 24;
    const lilyInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.15, 1.15, 0.08, 10), lilyMat, lilyCount);
    const lotusInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 8, 6), lotusMat, lilyCount);
    for (let i = 0; i < lilyCount; i++) {
      const lx = 265 + ((i * 29) % 130);
      const lz = 122 + ((i * 19) % 44);
      const sc = 0.7 + (i % 4) * 0.28;
      this.tmpDummy.position.set(lx, 0.28, lz);
      this.tmpDummy.rotation.set(0, i * 1.1, 0);
      this.tmpDummy.scale.set(sc, 1, sc);
      this.tmpDummy.updateMatrix();
      lilyInst.setMatrixAt(i, this.tmpDummy.matrix);

      this.tmpDummy.position.set(lx, 0.48, lz);
      this.tmpDummy.scale.setScalar(i % 2 === 0 ? sc * 0.85 : 0.001);
      this.tmpDummy.updateMatrix();
      lotusInst.setMatrixAt(i, this.tmpDummy.matrix);
    }
    this.root.add(lilyInst, lotusInst);

    // Cozy moored wooden rowboat gently bobbing near the river bridge
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.CapsuleGeometry(1.15, 2.8, 6, 12),
      new THREE.MeshStandardMaterial({ color: '#A86E42', roughness: 0.82 })
    );
    hull.rotation.x = Math.PI / 2;
    hull.scale.set(1.0, 1.0, 0.52);
    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.14, 0.55),
      new THREE.MeshStandardMaterial({ color: '#D6A46E', roughness: 0.78 })
    );
    bench.position.y = 0.22;
    boat.add(hull, bench);
    boat.position.set(308, 0.45, 134);
    boat.rotation.y = 0.65;
    this.root.add(boat);
    this.floatingCandies.push({ obj: boat, baseY: 0.45, phase: 1.7, rotSpeed: 0.06 });

    // Batched InstancedMesh for all 20 rounded pastel distant hills (1 DrawCall!)
    const hillGeo = new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const hillMat = new THREE.MeshStandardMaterial({ roughness: 0.94 });
    const hillInst = new THREE.InstancedMesh(hillGeo, hillMat, 20);
    const hillColors = [
      new THREE.Color('#93D6A4'),
      new THREE.Color('#8AC7BD'),
      new THREE.Color('#A0D4DC'),
    ];
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const dist = 540 + (i % 3) * 75;
      const rx = 95 + (i % 4) * 32;
      const ry = 55 + (i % 5) * 22;
      this.tmpDummy.position.set(Math.cos(angle) * dist, -12, Math.sin(angle) * dist);
      this.tmpDummy.rotation.set(0, 0, 0);
      this.tmpDummy.scale.set(rx, ry, rx * 0.8);
      this.tmpDummy.updateMatrix();
      hillInst.setMatrixAt(i, this.tmpDummy.matrix);
      hillInst.setColorAt(i, hillColors[i % hillColors.length]);
    }
    this.root.add(hillInst);

    // Soft translucent pastel rainbow arch in far background
    const rainbowColors = ['#F29AB8', '#F5BE8E', '#F5DF8A', '#9EDB94', '#8AD2F0', '#BEA4EB'];
    const archGroup = new THREE.Group();
    rainbowColors.forEach((col, idx) => {
      const r = 270 - idx * 5.8;
      const torusGeo = new THREE.TorusGeometry(r, 2.8, 8, 40, Math.PI);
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
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(36, 20, 18),
      new THREE.MeshStandardMaterial({
        color: '#FAF0C5',
        emissive: '#E5D38A',
        emissiveIntensity: 0.38,
        roughness: 0.55,
      })
    );
    moon.position.set(-280, 210, -440);
    this.root.add(moon);

    const planetGroup = new THREE.Group();
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(32, 18, 16),
      new THREE.MeshStandardMaterial({
        color: '#DF9FD4',
        emissive: '#7E54A8',
        emissiveIntensity: 0.2,
        roughness: 0.55,
      })
    );
    planetGroup.add(planet);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(54, 3.6, 8, 36),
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
      new THREE.CircleGeometry(760, 32),
      new THREE.MeshBasicMaterial({
        color: '#171C47',
        transparent: true,
        opacity: 0.72,
      })
    );
    nebulaFloor.rotation.x = -Math.PI / 2;
    nebulaFloor.position.y = -62;
    this.root.add(nebulaFloor);

    // Dreamy gently scrolling pastel Aurora Borealis sky curtains (zero harsh bloom!)
    const tex = getProceduralTextures();
    this.auroraTextures = [];
    for (let i = 0; i < 2; i++) {
      const auroraTex = tex.auroraCurtain.clone();
      auroraTex.needsUpdate = true;
      auroraTex.repeat.set(3 + i, 1);
      this.auroraTextures.push(auroraTex);
      const curtain = new THREE.Mesh(
        new THREE.CylinderGeometry(420 + i * 90, 460 + i * 90, 115, 40, 1, true),
        new THREE.MeshBasicMaterial({
          map: auroraTex,
          transparent: true,
          opacity: i === 0 ? 0.68 : 0.48,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        })
      );
      curtain.position.y = 148 + i * 32;
      curtain.rotation.y = i * 1.4;
      this.root.add(curtain);
    }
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
        ? new THREE.MeshPhysicalMaterial({
            map: tex.rainbowRoad,
            normalMap: this.lowPower ? null : tex.rainbowRoadNormal,
            normalScale: new THREE.Vector2(0.45, 0.45),
            emissiveMap: tex.rainbowRoad,
            emissive: new THREE.Color('#E8ECFF'),
            emissiveIntensity: 0.16,
            roughness: 0.28,
            metalness: 0.1,
            clearcoat: this.lowPower ? 0.2 : 0.65,
            clearcoatRoughness: 0.24,
            transparent: true,
            opacity: 0.96,
          })
        : new THREE.MeshStandardMaterial({
            map: tex.meadowRoad,
            normalMap: this.lowPower ? null : tex.meadowRoadNormal,
            normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: tex.meadowRoadRoughness,
            roughness: 0.95,
            metalness: 0.04,
          })
    );
    roadMeshMain.receiveShadow = true;
    this.root.add(roadMeshMain);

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
            normalMap: this.lowPower ? null : tex.bridgeRoadNormal,
            normalScale: new THREE.Vector2(0.7, 0.7),
            roughnessMap: tex.bridgeRoadRoughness,
            roughness: 0.92,
            metalness: 0.03,
          })
        );
        bridgeMesh.receiveShadow = true;
        this.root.add(bridgeMesh);

        // Batched bridge piers (1 DrawCall!)
        const pierMats: THREE.Matrix4[] = [];
        for (let i = startIdx + 4; i < endIdx - 2; i += 18) {
          const s = samples[i];
          if (s.position.y > 2.5) {
            const h = s.position.y + 4;
            for (const side of [-1, 1]) {
              const worldP = s.position
                .clone()
                .addScaledVector(s.right, side * (s.halfWidth - 0.5));
              this.tmpDummy.position.set(worldP.x, worldP.y - h * 0.5 - 0.6, worldP.z);
              this.tmpDummy.rotation.set(0, 0, 0);
              this.tmpDummy.scale.set(1, h, 1);
              this.tmpDummy.updateMatrix();
              pierMats.push(this.tmpDummy.matrix.clone());
            }
          }
        }
        if (pierMats.length > 0) {
          const pierInst = new THREE.InstancedMesh(
            new THREE.CylinderGeometry(0.7, 0.92, 1, 8),
            new THREE.MeshStandardMaterial({ color: '#946239', roughness: 0.88 }),
            pierMats.length
          );
          pierMats.forEach((m, idx) => pierInst.setMatrixAt(idx, m));
          this.root.add(pierInst);
        }

        // Overhead Storybook Timber Arch Trusses + warm hanging lanterns along the bridge!
        const trussWoodMat = new THREE.MeshStandardMaterial({ color: '#9E683C', roughness: 0.82 });
        const bridgeLanternMat = new THREE.MeshStandardMaterial({
          color: '#FCE7A2',
          emissive: '#E5AE44',
          emissiveIntensity: 0.42,
          roughness: 0.4,
        });
        const archStep = Math.max(12, Math.floor((endIdx - startIdx) / 4));
        for (let i = startIdx + 8; i < endIdx - 6; i += archStep) {
          const s = samples[i];
          const g = new THREE.Group();
          g.position.copy(s.position);
          const rotMat = new THREE.Matrix4().makeBasis(s.right, s.up, s.tangent.clone().negate());
          g.quaternion.setFromRotationMatrix(rotMat);

          const spanR = s.halfWidth + 1.5;
          const arch = new THREE.Mesh(new THREE.TorusGeometry(spanR, 0.42, 8, 22, Math.PI), trussWoodMat);
          arch.scale.set(1, 0.62, 1);
          arch.position.y = 0.8;
          g.add(arch);

          for (const side of [-1, 1]) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 5.2, 8), trussWoodMat);
            post.position.set(side * spanR, 2.4, 0);
            g.add(post);

            const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.52, 8, 8), bridgeLanternMat);
            lantern.scale.set(0.85, 1.2, 0.85);
            lantern.position.set(side * (spanR - 1.2), 6.2, 0);
            g.add(lantern);
          }

          const topLantern = new THREE.Mesh(new THREE.SphereGeometry(0.58, 8, 8), bridgeLanternMat);
          topLantern.scale.set(0.88, 1.18, 0.88);
          topLantern.position.set(0, spanR * 0.62 - 0.15, 0);
          g.add(topLantern);

          this.root.add(g);
        }
      }
    }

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
    underMesh.receiveShadow = !this.lowPower;
    this.root.add(underMesh);

    if (!isNight && this.spline.config.grassBufferWidth > 0) {
      const grassMat = new THREE.MeshStandardMaterial({
        map: tex.meadowGrass,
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

    const curbWidth = 1.38;
    // 3D Raised Trapezoidal Curbs (sloped bevel profile that catches directional sunlight!)
    const leftCurb = this.build3DCurbMesh(samples, -1, curbWidth, curbMat);
    const rightCurb = this.build3DCurbMesh(samples, 1, curbWidth, curbMat);
    leftCurb.receiveShadow = true;
    rightCurb.receiveShadow = true;
    this.root.add(leftCurb, rightCurb);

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

    const allPostMats: THREE.Matrix4[] = [];
    const upVec = new THREE.Vector3(0, 1, 0);

    for (const side of [-1, 1]) {
      const railPoints: THREE.Vector3[] = [];
      const stride = this.lowPower ? 4 : 2;
      for (let i = 0; i < samples.length; i += stride) {
        const s = samples[i];
        const useBridgeTight = !isNight && s.style === 'bridge';
        const dist = s.halfWidth + (useBridgeTight ? 1.38 : railOffset);
        if (s.hasRail) {
          railPoints.push(
            s.position.clone().addScaledVector(s.right, side * dist).addScaledVector(s.up, 0.92)
          );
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

      const postStride = this.lowPower ? 14 : 10;
      for (let i = 0; i < samples.length; i += postStride) {
        const s = samples[i];
        if (!s.hasRail) continue;
        const useBridgeTight = !isNight && s.style === 'bridge';
        const dist = s.halfWidth + (useBridgeTight ? 1.38 : railOffset);
        const base = s.position.clone().addScaledVector(s.right, side * dist);
        this.tmpDummy.position.copy(base).addScaledVector(s.up, 0.52);
        this.tmpDummy.quaternion.setFromUnitVectors(upVec, s.up);
        this.tmpDummy.scale.set(1, 1, 1);
        this.tmpDummy.updateMatrix();
        allPostMats.push(this.tmpDummy.matrix.clone());
      }
    }

    if (allPostMats.length > 0) {
      const postInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.17, 0.21, 1.15, 6),
        postMat,
        allPostMats.length
      );
      const bulbInst = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.23, 6, 6),
        isNight
          ? new THREE.MeshStandardMaterial({
              color: '#F7E28B',
              emissive: '#D6B84D',
              emissiveIntensity: 0.34,
              roughness: 0.35,
            })
          : new THREE.MeshStandardMaterial({ color: '#F5D872', roughness: 0.45 }),
        allPostMats.length
      );
      const upShift = new THREE.Matrix4().makeTranslation(0, 0.65, 0);
      allPostMats.forEach((m, idx) => {
        postInst.setMatrixAt(idx, m);
        bulbInst.setMatrixAt(idx, m.clone().multiply(upShift));
      });
      this.root.add(postInst, bulbInst);
    }
  }

  private addRailTube(points: THREE.Vector3[], mat: THREE.Material, radius: number): void {
    const curve = new THREE.CatmullRomCurve3(points, false);
    const segs = Math.max(14, Math.floor(points.length * (this.lowPower ? 0.55 : 0.7)));
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segs, radius, 6, false),
      mat
    );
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
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, pillarH, 12), pillarMat);
      col.position.set(side * pillarOffset, pillarH * 0.5, 0);
      gateGroup.add(col);

      for (const ry of [2.5, 6.2, 9.8]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.22, 8, 14), whiteMat);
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
      new THREE.MeshStandardMaterial({ map: tex.bannerStripe, roughness: 0.48 })
    );
    beam.position.set(0, pillarH - 0.6, 0);
    gateGroup.add(beam);

    const emblem = new THREE.Group();
    emblem.position.set(0, pillarH + 1.55, 0);
    const faceDisc = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.72, 24), whiteMat);
    faceDisc.rotation.x = Math.PI / 2;
    emblem.add(faceDisc);

    // Smiling Chiikawa manga face crest mounted cleanly on BOTH front & back of the Start Arch!
    const crestMat = new THREE.MeshStandardMaterial({ map: tex.chiikawaCrest, roughness: 0.48 });
    const crestFront = new THREE.Mesh(new THREE.CircleGeometry(2.26, 24), crestMat);
    crestFront.position.z = 0.38;
    const crestBack = new THREE.Mesh(new THREE.CircleGeometry(2.26, 24), crestMat);
    crestBack.position.z = -0.38;
    crestBack.rotation.y = Math.PI;
    emblem.add(crestFront, crestBack);

    emblem.add(new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.28, 10, 26), goldMat));
    for (const sx of [-1.48, 1.48]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.86, 12, 10), whiteMat);
      ear.position.set(sx, 2.02, 0);
      emblem.add(ear);
    }

    // Twin celebratory checkered racing flags flanking the Start Arch Chiikawa crest!
    const flagMat = new THREE.MeshStandardMaterial({
      map: tex.startChecker,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1]) {
      const flagGroup = new THREE.Group();
      flagGroup.position.set(side * 4.4, 0.1, 0);
      flagGroup.rotation.z = -side * 0.34;
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 4.2, 8), goldMat);
      staff.position.y = 1.6;
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.55), flagMat);
      cloth.position.set(side * 1.15, 2.8, 0);
      flagGroup.add(staff, cloth);
      emblem.add(flagGroup);
    }
    gateGroup.add(emblem);

    const marshalLeft = this.createArmorSan('#9EA6B3');
    marshalLeft.position.set(-pillarOffset - 2.3, 0, 1.4);
    marshalLeft.rotation.y = 0.55;
    gateGroup.add(marshalLeft);

    const marshalRight = this.createArmorSan('#E6C35A');
    marshalRight.position.set(pillarOffset + 2.3, 0, 1.4);
    marshalRight.rotation.y = -0.55;
    gateGroup.add(marshalRight);

    const pod = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 1.55, 1.1),
      new THREE.MeshStandardMaterial({ color: '#2F364F', roughness: 0.48 })
    );
    pod.position.set(0, pillarH - 2.6, 0.4);
    gateGroup.add(pod);

    this.startLightMeshes = [];
    for (let i = 0; i < 3; i++) {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.46, 10, 10),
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
    // Share ONE animated material across all boost pads (1 texture scroll update, optimal batching!)
    const sharedMat = new THREE.MeshStandardMaterial({
      map: tex.boostPad,
      emissiveMap: tex.boostPad,
      emissive: new THREE.Color('#E8F8FF'),
      emissiveIntensity: 0.36,
      roughness: 0.32,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.boostMaterials.push(sharedMat);

    const frameMat = new THREE.MeshStandardMaterial({
      color: '#DCE4F2',
      roughness: 0.34,
      metalness: 0.45,
    });

    for (const pad of this.spline.config.boostPads) {
      const frame = this.spline.getInterpolatedFrame(pad.t);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pad.width, pad.length), sharedMat);
      const group = new THREE.Group();
      group.position
        .copy(frame.position)
        .addScaledVector(frame.right, pad.lateralOffset)
        .addScaledVector(frame.up, 0.06);

      const rotMat = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
      group.quaternion.setFromRotationMatrix(rotMat);
      mesh.rotation.x = -Math.PI / 2;
      group.add(mesh);

      // Sleek metallic inlaid side bevel rails framing each boost pad!
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, pad.length + 0.18), frameMat);
        rail.position.set(side * (pad.width * 0.5 + 0.1), 0.03, 0);
        group.add(rail);
      }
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
    const sideMat = new THREE.MeshStandardMaterial({ color: '#EE86AA', roughness: 0.48 });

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

      // Glowing yellow corner launch pylons & side trim rails so ramps pop clearly from afar!
      const pylonMat = new THREE.MeshStandardMaterial({
        color: '#FBE074',
        emissive: '#E5B432',
        emissiveIntensity: 0.34,
        roughness: 0.35,
      });
      for (const side of [-1, 1]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, h + 0.9, 8), sideMat);
        pylon.position.set(side * (hw + 0.16), (h + 0.9) * 0.5, -hl + 0.15);
        const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), pylonMat);
        beacon.position.set(side * (hw + 0.16), h + 1.15, -hl + 0.15);
        group.add(pylon, beacon);
      }
      this.root.add(group);
    }
  }

  private buildTurnSigns(): void {
    const tex = getProceduralTextures();
    const samples = this.spline.samples;
    const poleMat = new THREE.MeshStandardMaterial({ color: '#FAF6EE', roughness: 0.5 });

    // Share only 6 materials (3 phases x left/right) instead of 100+ materials!
    const leftMats = [0, 1, 2].map((k) => {
      const m = new THREE.MeshStandardMaterial({
        map: tex.turnSignLeft,
        emissiveMap: tex.turnSignLeft,
        emissive: new THREE.Color('#F5DC84'),
        emissiveIntensity: 0.35,
        roughness: 0.45,
      });
      this.turnSigns.push({ mat: m, phase: k * 1.4 });
      return m;
    });
    const rightMats = [0, 1, 2].map((k) => {
      const m = new THREE.MeshStandardMaterial({
        map: tex.turnSignRight,
        emissiveMap: tex.turnSignRight,
        emissive: new THREE.Color('#F5DC84'),
        emissiveIntensity: 0.35,
        roughness: 0.45,
      });
      this.turnSigns.push({ mat: m, phase: k * 1.4 });
      return m;
    });

    const panelGeo = new THREE.BoxGeometry(3.8, 2.3, 0.24);
    const frameBackMat = new THREE.MeshStandardMaterial({ color: '#FAF6EE', roughness: 0.52 });
    const poleGeo = new THREE.CylinderGeometry(0.13, 0.15, 1.85, 6);
    const poleMatrices: THREE.Matrix4[] = [];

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
          const dist = sk.halfWidth + 2.6;
          const basePos = sk.position.clone().addScaledVector(sk.right, outerSide * dist);
          const faceTarget = sk.position
            .clone()
            .addScaledVector(sk.tangent, -26)
            .addScaledVector(sk.up, 2.75);

          // Use graphic only on front/back faces and clean cream metal on 4 sides — ZERO black edges!
          const faceMat = isRightTurn ? rightMats[k] : leftMats[k];
          const board = new THREE.Mesh(panelGeo, [
            frameBackMat,
            frameBackMat,
            frameBackMat,
            frameBackMat,
            faceMat,
            faceMat,
          ]);
          board.position.copy(basePos).add(new THREE.Vector3(0, 2.85, 0));
          board.lookAt(faceTarget);
          this.root.add(board);

          // Twin clean lower support legs sitting strictly BELOW the panel (y = 0..1.75, zero clipping!)
          const boardRight = new THREE.Vector3(1, 0, 0).applyQuaternion(board.quaternion);
          for (const legSide of [-1.15, 1.15]) {
            this.tmpDummy.position
              .copy(basePos)
              .addScaledVector(boardRight, legSide)
              .add(new THREE.Vector3(0, 0.9, 0));
            this.tmpDummy.rotation.set(0, 0, 0);
            this.tmpDummy.scale.set(1, 1, 1);
            this.tmpDummy.updateMatrix();
            poleMatrices.push(this.tmpDummy.matrix.clone());
          }
        }
        cooldown = 14;
      }
    }

    if (poleMatrices.length > 0) {
      const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleMatrices.length);
      poleMatrices.forEach((m, i) => poleInst.setMatrixAt(i, m));
      this.root.add(poleInst);
    }
  }

  private buildMeadowDecorations(): void {
    // 1. ALL fluffy drifting clouds batched into ONE InstancedMesh (1 DrawCall instead of 120!)
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.92 });
    const cloudCount = this.lowPower ? 16 : 24;
    this.cloudPuffs = [];
    for (let i = 0; i < cloudCount; i++) {
      const angle = (i / cloudCount) * Math.PI * 2;
      const dist = 120 + (i % 4) * 115;
      const cx = Math.cos(angle) * dist;
      const cy = 66 + (i % 5) * 16;
      const cz = Math.sin(angle) * dist;
      const speed = 1.1 + (i % 3) * 0.55;
      const puffs = 4;
      for (let p = 0; p < puffs; p++) {
        const r = 7 + ((i + p) % 4) * 3.8;
        this.cloudPuffs.push({
          index: this.cloudPuffs.length,
          baseX: cx + (p - 1.5) * 8.5,
          baseY: cy + Math.sin(p * 1.7) * 2.4,
          baseZ: cz + (p % 2 - 0.5) * 4.5,
          sx: r * 1.22,
          sy: r * 0.7,
          sz: r * 0.95,
          speed,
          phase: i * 0.9,
        });
      }
    }
    this.cloudInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 10, 8),
      cloudMat,
      this.cloudPuffs.length
    );
    this.cloudPuffs.forEach((cp) => {
      this.tmpDummy.position.set(cp.baseX, cp.baseY, cp.baseZ);
      this.tmpDummy.rotation.set(0, 0, 0);
      this.tmpDummy.scale.set(cp.sx, cp.sy, cp.sz);
      this.tmpDummy.updateMatrix();
      this.cloudInst!.setMatrixAt(cp.index, this.tmpDummy.matrix);
    });
    this.root.add(this.cloudInst);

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

    // 3. Distant Fairy-tale Castle landmark + Iconic Mount Chiikawa on the sunny horizon!
    const castle = this.createFairytaleCastle();
    castle.position.set(-220, 4, -310);
    castle.rotation.y = 0.55;
    this.root.add(castle);

    const mtChiikawa = this.createMountChiikawa();
    mtChiikawa.position.set(275, -8, -420);
    mtChiikawa.rotation.y = -0.58;
    this.root.add(mtChiikawa);

    // 3b. Overhead Festive Sakura-Garland & Pennant Bunting Arches along key curves!
    this.buildMeadowFestivalArches();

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

    // 5. Two Chiikawa "Rou" Ramen Shops & Two "Mucha-uma Coffee" Stalls
    const ramen1 = this.createRamenShop();
    ramen1.position.set(112, 2.5, 250);
    ramen1.rotation.y = -0.35;
    this.root.add(ramen1);

    const ramen2 = this.createRamenShop();
    ramen2.position.set(-55, 0.5, 10);
    ramen2.rotation.y = 1.25;
    this.root.add(ramen2);

    const cafe1 = this.createCoffeeStall();
    cafe1.position.set(225, 11.0, -215);
    cafe1.rotation.y = -0.8;
    this.root.add(cafe1);

    const cafe2 = this.createCoffeeStall();
    cafe2.position.set(-155, 2.5, 225);
    cafe2.rotation.y = 0.7;
    this.root.add(cafe2);

    // 6. Start Grandstands + Batched Pajama Parties Cheering Spectators!
    this.buildGrandstandsWithBatchedFans(false);

    // 7. ALL 185 Sakura & Pine Trees batched into JUST 3 InstancedMeshes (3 DrawCalls total instead of ~1000!!)
    this.buildBatchedMeadowTrees();

    // 8. ALL Roadside Wildflower Bushes batched into JUST 2 InstancedMeshes (2 DrawCalls instead of 720!!)
    this.buildBatchedRoadsideBushes();

    // 9. Signature Sunflower Fields + Stylized Meadow Boulders & Picket Fences (5 InstancedMeshes total!)
    this.buildBatchedSunflowers();
    this.buildBatchedMeadowAccents();
  }

  private buildMeadowFestivalArches(): void {
    const archTs = [0.14, 0.31, 0.54, 0.76, 0.9];
    const woodMat = new THREE.MeshStandardMaterial({ color: '#FAF4E8', roughness: 0.55 });
    const sakuraMat = new THREE.MeshStandardMaterial({ color: '#F7B5CE', roughness: 0.72 });
    const pennantColors = ['#F48CB0', '#F7D76B', '#7FD2F2', '#9EE08A', '#BEA2F0'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.52, side: THREE.DoubleSide })
    );

    for (const t of archTs) {
      const frame = this.spline.getInterpolatedFrame(t);
      if (frame.style === 'bridge') continue;

      const g = new THREE.Group();
      g.position.copy(frame.position);
      const rotMat = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
      g.quaternion.setFromRotationMatrix(rotMat);

      const span = frame.halfWidth + 2.8;
      const h = 9.4;

      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, h, 8), woodMat);
        post.position.set(side * span, h * 0.5, 0);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.68, 8, 8), sakuraMat);
        cap.position.set(side * span, h + 0.35, 0);
        g.add(post, cap);
      }

      // Gently arched overhead pastel sakura garland spanning the track
      const archGeo = new THREE.TorusGeometry(span, 0.36, 7, 22, Math.PI);
      const arch = new THREE.Mesh(archGeo, sakuraMat);
      arch.scale.set(1, 0.24, 1);
      arch.position.y = h - 0.5;
      g.add(arch);

      // Festive triangular bunting pennants hanging across the arch!
      const count = 9;
      for (let i = 0; i < count; i++) {
        const frac = (i + 0.5) / count;
        const x = (frac * 2 - 1) * (span - 1.4);
        const sagY = h - 0.5 + Math.sin(frac * Math.PI) * (span * 0.24) - 0.95;
        const flag = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.35, 3), pennantColors[i % pennantColors.length]);
        flag.rotation.x = Math.PI;
        flag.position.set(x, sagY, 0);
        g.add(flag);
      }

      this.root.add(g);
    }
  }

  private buildBatchedSunflowers(): void {
    const stemMats: THREE.Matrix4[] = [];
    const petalMats: THREE.Matrix4[] = [];
    const centerMats: THREE.Matrix4[] = [];

    let seed = 9051;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const count = this.lowPower ? 75 : 120;
    for (let i = 0; i < count; i++) {
      const s = this.spline.samples[Math.floor(rand() * this.spline.sampleCount)];
      if (s.style === 'bridge') continue;
      const side = rand() > 0.5 ? 1 : -1;
      const dist = s.halfWidth + 8.5 + rand() * 24;
      const p = s.position.clone().addScaledVector(s.right, side * dist);
      if (this.spline.getDistanceToTrack2D(p.x, p.z) < 15.5) continue;

      const baseY = Math.max(-0.5, s.position.y - 0.35);
      const h = 1.8 + rand() * 1.3;
      const faceYaw = Math.atan2(s.position.x - p.x, s.position.z - p.z) + (rand() - 0.5) * 0.5;

      // Stem
      this.tmpDummy.position.set(p.x, baseY + h * 0.5, p.z);
      this.tmpDummy.rotation.set(0, faceYaw, 0);
      this.tmpDummy.scale.set(1, h, 1);
      this.tmpDummy.updateMatrix();
      stemMats.push(this.tmpDummy.matrix.clone());

      // Bright golden sunflower petal halo
      const headScale = 0.85 + rand() * 0.45;
      this.tmpDummy.position.set(p.x, baseY + h + 0.12, p.z);
      this.tmpDummy.rotation.set(Math.PI * 0.42, faceYaw, 0);
      this.tmpDummy.scale.set(headScale, 1, headScale);
      this.tmpDummy.updateMatrix();
      petalMats.push(this.tmpDummy.matrix.clone());

      // Cozy brown sunflower seed disc
      this.tmpDummy.position.set(
        p.x + Math.sin(faceYaw) * 0.12,
        baseY + h + 0.14,
        p.z + Math.cos(faceYaw) * 0.12
      );
      this.tmpDummy.scale.set(headScale * 0.56, 1.35, headScale * 0.56);
      this.tmpDummy.updateMatrix();
      centerMats.push(this.tmpDummy.matrix.clone());
    }

    if (stemMats.length > 0) {
      const stems = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.09, 0.12, 1, 5),
        new THREE.MeshStandardMaterial({ color: '#58B65E', roughness: 0.85 }),
        stemMats.length
      );
      const petals = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.95, 0.82, 0.18, 10),
        new THREE.MeshStandardMaterial({ color: '#F7D24A', roughness: 0.58 }),
        petalMats.length
      );
      const centers = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.85, 0.85, 0.22, 8),
        new THREE.MeshStandardMaterial({ color: '#6E452A', roughness: 0.88 }),
        centerMats.length
      );
      stemMats.forEach((m, i) => stems.setMatrixAt(i, m));
      petalMats.forEach((m, i) => petals.setMatrixAt(i, m));
      centerMats.forEach((m, i) => centers.setMatrixAt(i, m));
      this.root.add(stems, petals, centers);
    }
  }

  private buildBatchedMeadowAccents(): void {
    // Smooth storybook pastel boulders + cute white pasture fence segments!
    const rockMats: THREE.Matrix4[] = [];
    const rockColors: THREE.Color[] = [];
    const rockPalette = [new THREE.Color('#D4CFC6'), new THREE.Color('#C8C3BA'), new THREE.Color('#DDD7CE')];

    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const rockCount = this.lowPower ? 30 : 52;
    for (let i = 0; i < rockCount; i++) {
      const s = this.spline.samples[Math.floor(rand() * this.spline.sampleCount)];
      if (s.style === 'bridge') continue;
      const side = rand() > 0.5 ? 1 : -1;
      const dist = s.halfWidth + 10 + rand() * 34;
      const p = s.position.clone().addScaledVector(s.right, side * dist);
      if (this.spline.getDistanceToTrack2D(p.x, p.z) < 16) continue;

      const sx = 1.4 + rand() * 2.4;
      const sy = 0.8 + rand() * 1.4;
      const sz = 1.2 + rand() * 2.2;
      this.tmpDummy.position.set(p.x, Math.max(-0.5, s.position.y - 0.3) + sy * 0.3, p.z);
      this.tmpDummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      this.tmpDummy.scale.set(sx, sy, sz);
      this.tmpDummy.updateMatrix();
      rockMats.push(this.tmpDummy.matrix.clone());
      rockColors.push(rockPalette[i % rockPalette.length]);
    }

    if (rockMats.length > 0) {
      const rocks = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(1, 1),
        new THREE.MeshStandardMaterial({ roughness: 0.9 }),
        rockMats.length
      );
      rockMats.forEach((m, i) => {
        rocks.setMatrixAt(i, m);
        rocks.setColorAt(i, rockColors[i]);
      });
      this.root.add(rocks);
    }
  }

  private buildBatchedMeadowTrees(): void {
    const trunkMats: THREE.Matrix4[] = [];
    const sakuraCanopies: Array<{ matrix: THREE.Matrix4; color: THREE.Color }> = [];
    const pineCanopies: Array<{ matrix: THREE.Matrix4; color: THREE.Color }> = [];

    const sakuraColors = [
      new THREE.Color('#F7BCD2'),
      new THREE.Color('#F9CEDE'),
      new THREE.Color('#F2A8C4'),
    ];
    const pineColors = [
      new THREE.Color('#56B86E'),
      new THREE.Color('#48A661'),
      new THREE.Color('#6EC47A'),
    ];

    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const treeCount = this.lowPower ? 140 : 185;
    const sakuraOffsets = [
      [0, 5.4, 0, 2.55],
      [-1.5, 4.7, 0.85, 1.85],
      [1.5, 4.8, 0.7, 1.85],
      [0.1, 4.6, -1.45, 1.8],
      [0.35, 6.35, 0.2, 1.65],
    ];

    for (let i = 0; i < treeCount; i++) {
      const s = this.spline.samples[Math.floor(rand() * this.spline.sampleCount)];
      if (s.style === 'bridge') continue;
      const side = rand() > 0.5 ? 1 : -1;
      const dist = s.halfWidth + 11 + rand() * 44;
      const pos = s.position.clone().addScaledVector(s.right, side * dist);

      if (this.spline.getDistanceToTrack2D(pos.x, pos.z) < 17.5) continue;
      if (Math.abs(pos.x) < 36 && pos.z > -46 && pos.z < 30) continue;

      const isSakura = rand() > 0.35;
      const scale = 0.88 + rand() * 0.72;
      const baseY = Math.max(-0.5, s.position.y - 0.5);
      const rotY = rand() * Math.PI * 2;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      // Trunk instance
      const trunkH = isSakura ? 4.4 : 3.2;
      this.tmpDummy.position.set(pos.x, baseY + trunkH * 0.5 * scale, pos.z);
      this.tmpDummy.rotation.set(0, rotY, 0);
      this.tmpDummy.scale.set(scale, scale * (trunkH / 4.0), scale);
      this.tmpDummy.updateMatrix();
      trunkMats.push(this.tmpDummy.matrix.clone());

      if (isSakura) {
        const col = sakuraColors[i % sakuraColors.length];
        for (const [ox, oy, oz, r] of sakuraOffsets) {
          const wx = pos.x + (ox * cosR - oz * sinR) * scale;
          const wz = pos.z + (ox * sinR + oz * cosR) * scale;
          this.tmpDummy.position.set(wx, baseY + oy * scale, wz);
          this.tmpDummy.rotation.set(0, 0, 0);
          this.tmpDummy.scale.setScalar(r * scale);
          this.tmpDummy.updateMatrix();
          sakuraCanopies.push({ matrix: this.tmpDummy.matrix.clone(), color: col });
        }
      } else {
        const col = pineColors[i % pineColors.length];
        for (let tier = 0; tier < 3; tier++) {
          const r = (2.65 - tier * 0.55) * scale;
          this.tmpDummy.position.set(pos.x, baseY + (3.4 + tier * 1.9) * scale, pos.z);
          this.tmpDummy.rotation.set(0, rotY + tier * 0.4, 0);
          this.tmpDummy.scale.set(r, 3.3 * scale, r);
          this.tmpDummy.updateMatrix();
          pineCanopies.push({ matrix: this.tmpDummy.matrix.clone(), color: col });
        }
      }
    }

    if (trunkMats.length > 0) {
      const trunkInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.42, 0.72, 4.0, 7),
        new THREE.MeshStandardMaterial({ color: '#946A4A', roughness: 0.92 }),
        trunkMats.length
      );
      trunkMats.forEach((m, idx) => trunkInst.setMatrixAt(idx, m));
      trunkInst.castShadow = !this.lowPower;
      this.root.add(trunkInst);
    }

    if (sakuraCanopies.length > 0) {
      const sakInst = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 9, 7),
        new THREE.MeshStandardMaterial({ roughness: 0.82 }),
        sakuraCanopies.length
      );
      sakuraCanopies.forEach((entry, idx) => {
        sakInst.setMatrixAt(idx, entry.matrix);
        sakInst.setColorAt(idx, entry.color);
      });
      sakInst.castShadow = !this.lowPower;
      this.root.add(sakInst);
    }

    if (pineCanopies.length > 0) {
      const pineInst = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1, 1, 7),
        new THREE.MeshStandardMaterial({ roughness: 0.84 }),
        pineCanopies.length
      );
      pineCanopies.forEach((entry, idx) => {
        pineInst.setMatrixAt(idx, entry.matrix);
        pineInst.setColorAt(idx, entry.color);
      });
      pineInst.castShadow = !this.lowPower;
      this.root.add(pineInst);
    }
  }

  private buildBatchedRoadsideBushes(): void {
    const leafMats: THREE.Matrix4[] = [];
    const flowerEntries: Array<{ matrix: THREE.Matrix4; color: THREE.Color }> = [];
    const bloomColors = [
      new THREE.Color('#F498BC'),
      new THREE.Color('#F5DF78'),
      new THREE.Color('#FAF8F4'),
      new THREE.Color('#98DAF2'),
    ];

    const step = this.lowPower ? 18 : 12;
    for (let i = 0; i < this.spline.sampleCount; i += step) {
      const s = this.spline.samples[i];
      if (s.style === 'bridge') continue;
      for (const side of [-1, 1]) {
        const p = s.position.clone().addScaledVector(s.right, side * (s.halfWidth + 7.5));
        this.tmpDummy.position.set(p.x, p.y + 0.12, p.z);
        this.tmpDummy.rotation.set(0, i * 0.5, 0);
        this.tmpDummy.scale.set(1.25, 0.7, 1.05);
        this.tmpDummy.updateMatrix();
        leafMats.push(this.tmpDummy.matrix.clone());

        const col = bloomColors[(i + (side > 0 ? 1 : 0)) % bloomColors.length];
        for (let f = -1; f <= 1; f++) {
          this.tmpDummy.position.set(p.x + f * 0.52, p.y + 0.65 + (f === 0 ? 0.15 : 0), p.z + f * 0.2);
          this.tmpDummy.rotation.set(0, 0, 0);
          this.tmpDummy.scale.setScalar(0.24);
          this.tmpDummy.updateMatrix();
          flowerEntries.push({ matrix: this.tmpDummy.matrix.clone(), color: col });
        }
      }
    }

    if (leafMats.length > 0) {
      const bushInst = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(0.95, 0),
        new THREE.MeshStandardMaterial({ color: '#69C26D', roughness: 0.88 }),
        leafMats.length
      );
      leafMats.forEach((m, idx) => bushInst.setMatrixAt(idx, m));
      this.root.add(bushInst);
    }

    if (flowerEntries.length > 0) {
      const flInst = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 6, 5),
        new THREE.MeshStandardMaterial({ roughness: 0.65 }),
        flowerEntries.length
      );
      flowerEntries.forEach((e, idx) => {
        flInst.setMatrixAt(idx, e.matrix);
        flInst.setColorAt(idx, e.color);
      });
      this.root.add(flInst);
    }
  }

  private buildGrandstandsWithBatchedFans(neon: boolean): void {
    const pajamaCols = [
      new THREE.Color('#B898E8'),
      new THREE.Color('#7EC2EE'),
      new THREE.Color('#F49BB8'),
      new THREE.Color('#F6DF78'),
    ];
    this.spectatorEntries = [];
    const hoodColors: THREE.Color[] = [];

    for (const side of [-1, 1]) {
      const stand = new THREE.Group();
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
        stand.add(step);
      }

      const awning = new THREE.Mesh(new THREE.BoxGeometry(31.5, 0.5, 9.2), canopyMat);
      awning.position.set(0, 8.6, -2.5);
      awning.rotation.x = 0.14;
      stand.add(awning);

      const sx = side * 24;
      const sy = neon ? 0.5 : -0.4;
      const sz = neon ? -14 : -10;
      const rotY = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      stand.position.set(sx, sy, sz);
      stand.rotation.y = rotY;
      this.root.add(stand);

      // Compute world positions for all batched Pajama Party spectators!
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 9; col++) {
          const lx = (col - 4) * 3.1 + (row % 2) * 0.5;
          const ly = 2.0 + row * 1.4;
          const lz = -row * 2.5 + 0.2;
          const wx = sx + lx * cosR + lz * sinR;
          const wz = sz - lx * sinR + lz * cosR;
          this.spectatorEntries.push({
            baseX: wx,
            baseY: sy + ly,
            baseZ: wz,
            rotY,
            phase: col * 0.7 + row * 1.9,
            speed: 5.5 + (col % 3) * 1.1,
          });
          hoodColors.push(pajamaCols[(row * 3 + col) % pajamaCols.length]);
        }
      }
    }

    const total = this.spectatorEntries.length;
    this.spectatorHoodInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.72, 10, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.75 }),
      total
    );
    this.spectatorFaceInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.5, 8, 8),
      new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.74 }),
      total
    );
    hoodColors.forEach((c, i) => this.spectatorHoodInst!.setColorAt(i, c));
    this.updateSpectatorInstances(0);
    this.root.add(this.spectatorHoodInst, this.spectatorFaceInst);
  }

  private updateSpectatorInstances(elapsed: number): void {
    if (!this.spectatorHoodInst || !this.spectatorFaceInst) return;
    for (let i = 0; i < this.spectatorEntries.length; i++) {
      const e = this.spectatorEntries[i];
      const hop = Math.abs(Math.sin(elapsed * e.speed + e.phase)) * 0.46;
      const y = e.baseY + hop;
      this.tmpDummy.position.set(e.baseX, y, e.baseZ);
      this.tmpDummy.rotation.set(0, e.rotY, 0);
      this.tmpDummy.scale.set(1, 1, 1);
      this.tmpDummy.updateMatrix();
      this.spectatorHoodInst.setMatrixAt(i, this.tmpDummy.matrix);

      // Face offset forward along local +Z
      this.tmpDummy.position.set(
        e.baseX + Math.sin(e.rotY) * 0.3,
        y - 0.02,
        e.baseZ + Math.cos(e.rotY) * 0.3
      );
      this.tmpDummy.updateMatrix();
      this.spectatorFaceInst.setMatrixAt(i, this.tmpDummy.matrix);
    }
    this.spectatorHoodInst.instanceMatrix.needsUpdate = true;
    this.spectatorFaceInst.instanceMatrix.needsUpdate = true;
  }

  private buildRainbowDecorations(): void {
    const ringTs = [0.06, 0.18, 0.34, 0.48, 0.64, 0.79, 0.93];
    const ringColors = ['#E596C6', '#84CEE8', '#F2DB88', '#B89EEB'];

    ringTs.forEach((t, idx) => {
      const frame = this.spline.getInterpolatedFrame(t);
      const ringGroup = new THREE.Group();
      ringGroup.position.copy(frame.position).addScaledVector(frame.up, 3.8);
      const rotMat = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
      ringGroup.quaternion.setFromRotationMatrix(rotMat);

      const col = ringColors[idx % ringColors.length];
      const ringRadius = frame.halfWidth + 5.6;
      const mainRing = new THREE.Mesh(
        new THREE.TorusGeometry(ringRadius, 0.44, 10, 38),
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.28,
          roughness: 0.32,
        })
      );
      ringGroup.add(mainRing);

      // Orbiting star crystal beads studded around each Starlight Prism Gate!
      const beadGeo = new THREE.OctahedronGeometry(0.95, 0);
      const beadMat = new THREE.MeshStandardMaterial({
        color: '#FAF0B8',
        emissive: '#E5C65A',
        emissiveIntensity: 0.36,
        roughness: 0.28,
      });
      for (let b = 0; b < 8; b++) {
        const a = (b / 8) * Math.PI * 2;
        const bead = new THREE.Mesh(beadGeo, beadMat);
        bead.position.set(Math.cos(a) * ringRadius, Math.sin(a) * ringRadius, 0);
        mainRing.add(bead);
      }

      this.root.add(ringGroup);
      this.starRings.push(mainRing);
    });

    // Giant "Mucha-uma Pudding" Floating Island landmark
    const puddingIsland = this.createGiantPuddingIsland();
    puddingIsland.position.set(220, 26, -125);
    this.root.add(puddingIsland);
    this.floatingCandies.push({ obj: puddingIsland, baseY: 26, phase: 0.4, rotSpeed: 0.14 });

    // Batched floating Star Candies & Lanterns (2 DrawCalls instead of 180!)
    const candyColors = [
      new THREE.Color('#E896C0'),
      new THREE.Color('#84D2ED'),
      new THREE.Color('#F2DE8A'),
      new THREE.Color('#BBA2EA'),
      new THREE.Color('#94DBA8'),
    ];
    const starCount = this.lowPower ? 28 : 42;
    const starInst = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(3.0, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.38 }),
      starCount
    );
    const lanternInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(2.3, 10, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.42 }),
      starCount
    );
    for (let i = 0; i < starCount; i++) {
      const s = this.spline.samples[(i * 25) % this.spline.sampleCount];
      const side = i % 2 === 0 ? 1 : -1;
      const dist = s.halfWidth + 16 + (i % 4) * 10;
      const pos = s.position.clone().addScaledVector(s.right, side * dist);
      pos.y += (i % 5) * 4.5 - 4;
      const col = candyColors[i % candyColors.length];

      this.tmpDummy.position.copy(pos);
      this.tmpDummy.rotation.set(i * 0.4, i * 0.7, 0);
      this.tmpDummy.scale.setScalar(1);
      this.tmpDummy.updateMatrix();
      starInst.setMatrixAt(i, this.tmpDummy.matrix);
      starInst.setColorAt(i, col);

      // Opposite side lantern
      const pos2 = s.position.clone().addScaledVector(s.right, -side * (dist + 6));
      pos2.y += ((i + 2) % 5) * 4.0 - 2;
      this.tmpDummy.position.copy(pos2);
      this.tmpDummy.rotation.set(0, 0, 0);
      this.tmpDummy.scale.set(0.88, 1.25, 0.88);
      this.tmpDummy.updateMatrix();
      lanternInst.setMatrixAt(i, this.tmpDummy.matrix);
      lanternInst.setColorAt(i, candyColors[(i + 2) % candyColors.length]);
    }
    this.root.add(starInst, lanternInst);

    // Adorable animated floating Obake ghosts, Giant Macarons & Frosted Sprinkle Donuts!
    for (let i = 0; i < (this.lowPower ? 9 : 15); i++) {
      const s = this.spline.samples[(i * 71) % this.spline.sampleCount];
      const side = i % 2 === 0 ? 1 : -1;
      const pos = s.position.clone().addScaledVector(s.right, side * (s.halfWidth + 18));
      pos.y += 4;
      const kind = i % 3;
      const obj =
        kind === 0
          ? this.createCuteObake()
          : kind === 1
            ? this.createGiantMacaron(candyColors[i % candyColors.length].getStyle())
            : this.createGiantDonut(candyColors[(i + 1) % candyColors.length].getStyle());
      obj.position.copy(pos);
      this.root.add(obj);
      this.floatingCandies.push({ obj, baseY: pos.y, phase: i * 1.1, rotSpeed: 0.35 });
    }

    this.buildGrandstandsWithBatchedFans(true);
  }

  private buildAmbientParticles(isNight: boolean): void {
    const count = this.lowPower ? 120 : 240;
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
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 1.8, 10), mat);
    body.position.y = 1.25;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 10), mat);
    head.position.y = 2.55;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 0.3), visorMat);
    visor.position.set(0, 2.55, 0.52);
    g.add(body, head, visor);
    return g;
  }

  private createHotAirBalloon(colA: string, colB: string): THREE.Group {
    const g = new THREE.Group();
    const env = new THREE.Mesh(
      new THREE.SphereGeometry(7.5, 12, 10),
      new THREE.MeshStandardMaterial({ color: colA, roughness: 0.58 })
    );
    env.scale.set(1, 1.24, 1);
    g.add(env);

    const band = new THREE.Mesh(
      new THREE.TorusGeometry(7.45, 0.9, 6, 16),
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
    const stoneBase = new THREE.Mesh(
      new THREE.CylinderGeometry(5.8, 6.4, 3.0, 12),
      new THREE.MeshStandardMaterial({ color: '#B7B0A8', roughness: 0.9 })
    );
    stoneBase.position.y = 1.5;
    g.add(stoneBase);

    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 5.4, 16.5, 12),
      new THREE.MeshStandardMaterial({ color: '#FAF5EB', roughness: 0.74 })
    );
    tower.position.y = 10.2;
    g.add(tower);

    // Cozy timber balcony ring + arched wooden front door + warm glowing window
    const frameMat = new THREE.MeshStandardMaterial({ color: '#945E36', roughness: 0.78 });
    const balcony = new THREE.Mesh(new THREE.TorusGeometry(4.45, 0.32, 6, 16), frameMat);
    balcony.rotation.x = Math.PI / 2;
    balcony.position.y = 10.6;
    g.add(balcony);

    const door = new THREE.Mesh(new THREE.BoxGeometry(2.1, 3.2, 0.5), frameMat);
    door.position.set(0, 2.2, 5.65);
    const windowGlow = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 12),
      new THREE.MeshStandardMaterial({ color: '#FFF0A8', emissive: '#E5B852', emissiveIntensity: 0.32 })
    );
    windowGlow.position.set(0, 7.8, 4.95);
    g.add(door, windowGlow);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(4.8, 5.4, 12),
      new THREE.MeshStandardMaterial({ color: '#EA7A92', roughness: 0.58 })
    );
    roof.position.y = 20.6;
    g.add(roof);

    const hub = new THREE.Group();
    hub.position.set(0, 15.6, 4.35);
    const bladeMat = new THREE.MeshStandardMaterial({ color: '#F5DB8C', roughness: 0.62 });
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 10.4, 0.35), frameMat);
      spar.position.y = 5.2;
      arm.add(spar);
      const sail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 7.8, 0.14), bladeMat);
      sail.position.set(1.25, 5.9, 0.15);
      arm.add(sail);
      hub.add(arm);
    }
    hub.add(new THREE.Mesh(new THREE.SphereGeometry(1.0, 8, 8), frameMat));

    g.add(hub);
    this.windmillBlades.push(hub);
    return g;
  }

  private createRamenShop(): THREE.Group {
    const tex = getProceduralTextures();
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: '#8A5A36', roughness: 0.82 });

    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(12.2, 6.4, 8.6),
      new THREE.MeshStandardMaterial({ color: '#FAF0DD', roughness: 0.78 })
    );
    wall.position.y = 3.2;
    g.add(wall);

    // Corner wooden pillars & warm glowing shoji window!
    for (const [px, pz] of [
      [-6.0, 4.25],
      [6.0, 4.25],
      [-6.0, -4.25],
      [6.0, -4.25],
    ]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.5, 0.45), woodMat);
      col.position.set(px, 3.25, pz);
      g.add(col);
    }

    const warmWindow = new THREE.Mesh(
      new THREE.PlaneGeometry(7.4, 2.7),
      new THREE.MeshStandardMaterial({
        color: '#FFECC2',
        emissive: '#E5AE58',
        emissiveIntensity: 0.28,
        roughness: 0.55,
      })
    );
    warmWindow.position.set(0, 2.4, 4.33);
    g.add(warmWindow);

    // Layered tiled roof + eave overhang + cozy chimney
    const eave = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.42, 9.8), woodMat);
    eave.position.y = 6.35;
    g.add(eave);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(9.6, 4.0, 4),
      new THREE.MeshStandardMaterial({ color: '#DE6270', roughness: 0.58 })
    );
    roof.position.y = 8.45;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.2, 1, 0.92);
    g.add(roof);

    const chimney = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.65, 2.6, 8),
      new THREE.MeshStandardMaterial({ color: '#8E8882', roughness: 0.85 })
    );
    chimney.position.set(-3.4, 9.2, -1.6);
    g.add(chimney);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(7.0, 2.15, 0.36),
      new THREE.MeshStandardMaterial({ map: tex.ramenSign, roughness: 0.52 })
    );
    sign.position.set(0, 6.75, 4.65);
    g.add(sign);

    // Traditional split Japanese noren curtains
    const norenMat = new THREE.MeshStandardMaterial({ color: '#CF4E58', roughness: 0.72 });
    for (let i = -2; i <= 2; i++) {
      const flap = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.85, 0.16), norenMat);
      flap.position.set(i * 1.38, 3.85, 4.46);
      g.add(flap);
    }

    const lanternMat = new THREE.MeshStandardMaterial({
      color: '#FAE9A8',
      emissive: '#E5AE48',
      emissiveIntensity: 0.4,
      roughness: 0.45,
    });
    for (const lx of [-4.8, 4.8]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.72, 10, 8), lanternMat);
      lan.scale.set(0.85, 1.22, 0.85);
      lan.position.set(lx, 4.7, 4.75);
      g.add(lan);
    }

    const chef = this.createArmorSan('#EAD07E');
    chef.position.set(5.6, 0, 5.2);
    chef.rotation.y = -0.35;
    g.add(chef);

    return g;
  }

  private createCoffeeStall(): THREE.Group {
    const tex = getProceduralTextures();
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: '#BA8556', roughness: 0.82 });

    const counter = new THREE.Mesh(new THREE.BoxGeometry(8.4, 2.45, 4.8), woodMat);
    counter.position.y = 1.22;
    g.add(counter);

    // Four wooden canopy support posts
    for (const [px, pz] of [
      [-3.8, 2.1],
      [3.8, 2.1],
      [-3.8, -2.1],
      [3.8, -2.1],
    ]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 5.4, 6), woodMat);
      post.position.set(px, 2.7, pz);
      g.add(post);
    }

    // Striped pastel green/cream café awning!
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 0.48, 6.4),
      new THREE.MeshStandardMaterial({ color: '#78B68A', roughness: 0.62 })
    );
    roof.position.y = 5.45;
    roof.rotation.x = 0.1;
    g.add(roof);

    // Cute giant rooftop ceramic coffee mug emblem!
    const mugMat = new THREE.MeshStandardMaterial({ color: '#FFFDF8', roughness: 0.32 });
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.92, 1.65, 14), mugMat);
    mug.position.set(3.2, 6.5, 0);
    const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 6, 12, Math.PI), mugMat);
    mugHandle.rotation.z = -Math.PI / 2;
    mugHandle.position.set(4.15, 6.5, 0);
    const coffeeTop = new THREE.Mesh(
      new THREE.CircleGeometry(0.98, 12),
      new THREE.MeshStandardMaterial({ color: '#6E462C', roughness: 0.22 })
    );
    coffeeTop.rotation.x = -Math.PI / 2;
    coffeeTop.position.set(3.2, 7.34, 0);
    g.add(mug, mugHandle, coffeeTop);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 1.8, 0.3),
      new THREE.MeshStandardMaterial({ map: tex.coffeeSign, roughness: 0.55 })
    );
    sign.position.set(-0.4, 6.25, 2.9);
    g.add(sign);

    const owner = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 10, 10),
      new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.72 })
    );
    owner.position.set(0, 3.1, 0);
    g.add(owner);
    return g;
  }

  private createMountChiikawa(): THREE.Group {
    // Iconic snow-capped Chiikawa Mountain from the official manga chart!
    const tex = getProceduralTextures();
    const g = new THREE.Group();

    const baseCone = new THREE.Mesh(
      new THREE.ConeGeometry(92, 118, 18),
      new THREE.MeshStandardMaterial({ color: '#84B5D6', roughness: 0.88 })
    );
    baseCone.position.y = 59;
    g.add(baseCone);

    const snowCap = new THREE.Mesh(
      new THREE.ConeGeometry(38, 48, 18),
      new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.8 })
    );
    snowCap.position.y = 95.5;
    g.add(snowCap);

    // Giant adorable Chiikawa peeking playfully over the snowy summit!
    const mascot = new THREE.Group();
    mascot.position.set(0, 96, 26);
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#FFFEFC', roughness: 0.75 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(18, 18, 14), whiteMat);
    mascot.add(head);
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(15.5, 20),
      new THREE.MeshStandardMaterial({ map: tex.chiikawaCrest, roughness: 0.65 })
    );
    face.position.set(0, 0, 16.5);
    mascot.add(face);
    for (const sx of [-11, 11]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(5.5, 10, 10), whiteMat);
      ear.position.set(sx, 15.5, 0);
      mascot.add(ear);
    }
    g.add(mascot);
    return g;
  }

  private createFairytaleCastle(): THREE.Group {
    const g = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: '#FAF4F6', roughness: 0.74 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#EE95B8', roughness: 0.52 });
    const blueRoofMat = new THREE.MeshStandardMaterial({ color: '#84C6F0', roughness: 0.52 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#F5D260', roughness: 0.35, metalness: 0.35 });
    const winMat = new THREE.MeshStandardMaterial({
      color: '#FFF0B0',
      emissive: '#E5B44C',
      emissiveIntensity: 0.28,
      roughness: 0.4,
    });

    const keep = new THREE.Mesh(new THREE.BoxGeometry(30, 26, 22), wallMat);
    keep.position.y = 13;
    g.add(keep);

    // Arched gatehouse doorway & glowing castle windows
    const archGate = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.5, 1.5, 14),
      new THREE.MeshStandardMaterial({ color: '#7D5B47', roughness: 0.8 })
    );
    archGate.rotation.x = Math.PI / 2;
    archGate.position.set(0, 5.5, 11.1);
    g.add(archGate);

    for (const wx of [-8, 0, 8]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.4, 0.6), winMat);
      win.position.set(wx, 18, 11.1);
      g.add(win);
    }

    for (const [tx, tz, r, h, rMat] of [
      [-15, -11, 5.4, 36, roofMat],
      [15, -11, 5.4, 36, roofMat],
      [-15, 11, 5.4, 32, blueRoofMat],
      [15, 11, 5.4, 32, blueRoofMat],
      [0, 0, 7.6, 48, roofMat],
    ] as const) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r, h, 12), wallMat);
      cyl.position.set(tx, h * 0.5, tz);
      g.add(cyl);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(r * 1.15, h * 0.36, 12), rMat);
      spire.position.set(tx, h + h * 0.18, tz);
      g.add(spire);
      const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.5, 6), goldMat);
      flagPole.position.set(tx, h + h * 0.36 + 2.4, tz);
      const pennant = new THREE.Mesh(new THREE.ConeGeometry(1.5, 4.2, 3), goldMat);
      pennant.rotation.z = -Math.PI / 2;
      pennant.position.set(tx + 2.1, h + h * 0.36 + 4.1, tz);
      g.add(flagPole, pennant);
    }
    return g;
  }

  private createGiantPuddingIsland(): THREE.Group {
    const g = new THREE.Group();
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(21, 15.5, 2.8, 24),
      new THREE.MeshPhysicalMaterial({ color: '#FAF6EE', roughness: 0.32, clearcoat: 0.65 })
    );
    plate.position.y = -1.4;
    const plateRim = new THREE.Mesh(
      new THREE.TorusGeometry(20.6, 0.55, 8, 28),
      new THREE.MeshStandardMaterial({ color: '#F2C864', roughness: 0.36, metalness: 0.3 })
    );
    plateRim.rotation.x = Math.PI / 2;
    plateRim.position.y = -0.1;

    const custard = new THREE.Mesh(
      new THREE.CylinderGeometry(11.5, 15.6, 12.6, 24),
      new THREE.MeshPhysicalMaterial({ color: '#F7DF84', roughness: 0.36, clearcoat: 0.45 })
    );
    custard.position.y = 6.2;

    const caramelMat = new THREE.MeshPhysicalMaterial({
      color: '#9E542E',
      roughness: 0.24,
      clearcoat: 0.85,
    });
    const caramel = new THREE.Mesh(new THREE.CylinderGeometry(11.6, 12.2, 3.2, 24), caramelMat);
    caramel.position.y = 12.6;

    // Glossy caramel drip beads around top rim!
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const drop = new THREE.Mesh(new THREE.SphereGeometry(1.55 + (i % 3) * 0.35, 8, 8), caramelMat);
      drop.scale.set(0.85, 1.45, 0.85);
      drop.position.set(Math.cos(a) * 11.7, 11.2 - (i % 2) * 0.9, Math.sin(a) * 11.7);
      g.add(drop);
    }

    // Whipped cream swirl rosette + cherry + green mint leaf!
    const creamMat = new THREE.MeshStandardMaterial({ color: '#FFFDF8', roughness: 0.62 });
    const creamBase = new THREE.Mesh(new THREE.SphereGeometry(4.2, 12, 10), creamMat);
    creamBase.scale.set(1, 0.55, 1);
    creamBase.position.y = 14.5;
    const cherry = new THREE.Mesh(
      new THREE.SphereGeometry(2.5, 12, 10),
      new THREE.MeshPhysicalMaterial({ color: '#E8526A', roughness: 0.2, clearcoat: 0.9 })
    );
    cherry.position.set(0, 17.2, 0);
    const mintLeaf = new THREE.Mesh(
      new THREE.SphereGeometry(1.8, 8, 6),
      new THREE.MeshStandardMaterial({ color: '#64C76E', roughness: 0.55 })
    );
    mintLeaf.scale.set(1.4, 0.28, 0.8);
    mintLeaf.position.set(2.8, 15.6, 1.2);
    mintLeaf.rotation.z = 0.3;

    g.add(plate, plateRim, custard, caramel, creamBase, cherry, mintLeaf);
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
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 10), mat);
    head.position.y = 1.4;
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3.2, 12), mat);
    skirt.position.y = 0.2;
    g.add(head, skirt);

    // Cute manga dot eyes & rosy cheeks straight out of the Chiikawa chart!
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#3B2824' });
    const cheekMat = new THREE.MeshBasicMaterial({ color: '#FFBFD0' });
    for (const sx of [-0.65, 0.65]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), eyeMat);
      eye.position.set(sx, 1.65, 2.02);
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), cheekMat);
      cheek.scale.set(1.2, 0.7, 0.5);
      cheek.position.set(sx * 1.65, 1.22, 1.92);
      g.add(eye, cheek);
    }
    return g;
  }

  private createGiantMacaron(color: string): THREE.Group {
    const g = new THREE.Group();
    const shellMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.35 });
    const creamMat = new THREE.MeshStandardMaterial({ color: '#FAF6EE', roughness: 0.55 });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.2, 1.8, 16), shellMat);
    top.position.y = 1.45;
    const bot = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 3.8, 1.8, 16), shellMat);
    bot.position.y = -1.45;
    const cream = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 4.0, 1.2, 16), creamMat);
    g.add(top, bot, cream);
    g.rotation.z = 0.3;
    return g;
  }

  private createGiantDonut(icingColor: string): THREE.Group {
    const g = new THREE.Group();
    const dough = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 1.45, 10, 22),
      new THREE.MeshStandardMaterial({ color: '#E8B67A', roughness: 0.72 })
    );
    const icing = new THREE.Mesh(
      new THREE.TorusGeometry(3.25, 1.38, 10, 22),
      new THREE.MeshPhysicalMaterial({ color: icingColor, roughness: 0.28, clearcoat: 0.72 })
    );
    icing.position.z = 0.24;
    g.add(dough, icing);
    const sprinkleCols = ['#FAF8F4', '#FCE06E', '#8CE0F5', '#F792B8'];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sp = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.18, 0.5, 4, 6),
        new THREE.MeshStandardMaterial({ color: sprinkleCols[i % sprinkleCols.length], roughness: 0.45 })
      );
      sp.position.set(Math.cos(a) * 3.3, Math.sin(a) * 3.3, 1.56);
      sp.rotation.z = a + 0.5;
      g.add(sp);
    }
    return g;
  }

  /**
   * Builds a sculpted 3D raised trapezoidal curb ribbon along either side of the track!
   */
  private build3DCurbMesh(
    samples: TrackSpline['samples'],
    side: -1 | 1,
    width: number,
    material: THREE.Material
  ): THREE.Mesh {
    const N = samples.length;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    // 4-point raised curb cross-section per sample: inner road flush -> raised inner crest -> outer crest -> outer flush
    const profile: Array<[number, number, number]> = [
      [0.0, 0.02, 0.0],
      [0.2, 0.14, 0.18],
      [0.85, 0.12, 0.82],
      [1.0, -0.02, 1.0],
    ];

    for (let i = 0; i <= N; i++) {
      const s = samples[i % N];
      const dist = i === N ? this.spline.totalLength : s.distance;
      const v = dist / 6.5;

      for (const [frac, yH, uVal] of profile) {
        const lat = side * (s.halfWidth + frac * width);
        const p = s.position
          .clone()
          .addScaledVector(s.right, lat)
          .addScaledVector(s.up, yH);
        positions.push(p.x, p.y, p.z);
        uvs.push(uVal, v);
      }

      if (i < N) {
        const b = i * 4;
        const n = (i + 1) * 4;
        for (let seg = 0; seg < 3; seg++) {
          if (side > 0) {
            indices.push(b + seg, b + seg + 1, n + seg, b + seg + 1, n + seg + 1, n + seg);
          } else {
            indices.push(b + seg, n + seg, b + seg + 1, b + seg + 1, n + seg, n + seg + 1);
          }
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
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

    if (this.riverNormalMap) {
      this.riverNormalMap.offset.x += dt * 0.12;
      this.riverNormalMap.offset.y += dt * 0.05;
    }

    for (let i = 0; i < this.auroraTextures.length; i++) {
      this.auroraTextures[i].offset.x += dt * (0.012 + i * 0.008);
    }

    for (const ts of this.turnSigns) {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * 4.5 - ts.phase);
      ts.mat.emissiveIntensity = 0.2 + wave * 0.42;
    }

    // Smoothly drift batched clouds (1 DrawCall!)
    if (this.cloudInst) {
      for (let i = 0; i < this.cloudPuffs.length; i++) {
        const cp = this.cloudPuffs[i];
        cp.baseX += cp.speed * dt;
        if (cp.baseX > 490) cp.baseX = -490;
        this.tmpDummy.position.set(
          cp.baseX,
          cp.baseY + Math.sin(elapsed * 0.42 + cp.phase) * 1.4,
          cp.baseZ
        );
        this.tmpDummy.rotation.set(0, 0, 0);
        this.tmpDummy.scale.set(cp.sx, cp.sy, cp.sz);
        this.tmpDummy.updateMatrix();
        this.cloudInst.setMatrixAt(i, this.tmpDummy.matrix);
      }
      this.cloudInst.instanceMatrix.needsUpdate = true;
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

    this.updateSpectatorInstances(elapsed);

    if (this.ambientPetals) {
      this.ambientPetals.rotation.y += dt * 0.015;
    }
  }
}
