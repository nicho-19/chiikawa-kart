import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { GameRenderer } from '../engine/Renderer';
import { buildKartVisual, KartVisualRig } from '../entities/KartBuilder';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { CharacterId } from '../types/game';

export class ShowcaseScene {
  public readonly scene = new THREE.Scene();
  private readonly turntable = new THREE.Group();
  private currentKart: KartVisualRig | null = null;
  private currentId: CharacterId | null = null;
  private popProgress = 1;
  private previewTauntTimer = 0;
  private starsGroup = new THREE.Group();
  private ringMesh!: THREE.Mesh;

  constructor(renderer: GameRenderer) {
    renderer.setupSceneLighting(this.scene, 'studio_pastel');
    this.scene.background = new THREE.Color('#DCF0FC');

    const tex = getProceduralTextures();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(95, 24, 18),
      new THREE.MeshBasicMaterial({ map: tex.skyDay, side: THREE.BackSide })
    );
    this.scene.add(dome);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(45, 48),
      new THREE.MeshPhysicalMaterial({
        map: tex.stageChecker,
        roughness: 0.36,
        metalness: 0.04,
        clearcoat: 0.35,
        clearcoatRoughness: 0.28,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.5;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.55, 0.56, 44),
      new THREE.MeshPhysicalMaterial({
        color: '#FFFDF9',
        roughness: 0.28,
        metalness: 0.06,
        clearcoat: 0.68,
        clearcoatRoughness: 0.2,
      })
    );
    pedestal.position.y = -0.24;
    pedestal.receiveShadow = true;
    pedestal.castShadow = true;
    this.turntable.add(pedestal);

    // Decorative golden stud gems studded around turntable bevel!
    const studMat = new THREE.MeshStandardMaterial({
      color: '#F5CE58',
      roughness: 0.28,
      metalness: 0.45,
    });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), studMat);
      stud.position.set(Math.cos(a) * 3.36, -0.22, Math.sin(a) * 3.36);
      this.turntable.add(stud);
    }

    // Restrained pastel rim ring (zero bloom glare!)
    this.ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(3.38, 0.13, 12, 48),
      new THREE.MeshStandardMaterial({
        color: '#F488AE',
        emissive: '#F488AE',
        emissiveIntensity: 0.24,
        roughness: 0.42,
      })
    );
    this.ringMesh.rotation.x = Math.PI / 2;
    this.ringMesh.position.y = 0.03;
    this.turntable.add(this.ringMesh);

    const colors = ['#F498BC', '#F5DF7E', '#8AD8F2', '#BCA2EC'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const r = 8.5 + (i % 3) * 2.5;
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28 + (i % 2) * 0.12, 0),
        new THREE.MeshStandardMaterial({
          color: colors[i % colors.length],
          roughness: 0.48,
        })
      );
      star.position.set(Math.cos(a) * r, 1.4 + (i % 4) * 1.1, Math.sin(a) * r - 2);
      this.starsGroup.add(star);
    }
    this.scene.add(this.starsGroup);

    this.turntable.position.set(-2.25, 0, 0);
    this.scene.add(this.turntable);

    this.setCharacter('chiikawa');
  }

  public setPortraitLayout(isPortrait: boolean): void {
    this.turntable.position.set(isPortrait ? 0 : -2.25, 0, 0);
  }

  public setCharacter(id: CharacterId): void {
    const cfg = CHARACTERS[id];
    if (this.currentId === id && this.currentKart) {
      // Re-trigger playful taunt preview when re-clicking!
      this.previewTauntTimer = 1.5;
      this.currentKart.showComicBubble(cfg.tauntText, cfg.uiColor, 1.55);
      return;
    }

    if (this.currentKart) {
      this.turntable.remove(this.currentKart.root);
    }
    this.currentId = id;
    this.currentKart = buildKartVisual(id);
    this.currentKart.root.position.set(0, 0.06, 0);
    this.currentKart.character.setExpression('taunt');
    this.currentKart.showComicBubble(cfg.tauntText, cfg.uiColor, 1.6);
    this.turntable.add(this.currentKart.root);
    this.turntable.rotation.y = 0.32;
    this.popProgress = 0;
    this.previewTauntTimer = 0.95;

    const mat = this.ringMesh.material as THREE.MeshStandardMaterial;
    mat.color.set(cfg.uiColor);
    mat.emissive.set(cfg.uiColor);
  }

  public update(dt: number, elapsed: number): void {
    this.turntable.rotation.y += dt * 0.58;
    this.starsGroup.rotation.y -= dt * 0.18;

    if (this.currentKart) {
      this.currentKart.updateBubble(dt);
      if (this.previewTauntTimer > 0) {
        this.previewTauntTimer = Math.max(0, this.previewTauntTimer - dt);
      }

      if (this.popProgress < 1) {
        this.popProgress = Math.min(1, this.popProgress + dt * 4.2);
        const s =
          this.popProgress < 0.7
            ? THREE.MathUtils.lerp(0.65, 1.07, this.popProgress / 0.7)
            : THREE.MathUtils.lerp(1.07, 1.0, (this.popProgress - 0.7) / 0.3);
        this.currentKart.root.scale.setScalar(s);
      }

      const isTaunting = this.previewTauntTimer > 0;
      // Show the iconic faithful manga 'normal' face on the turntable (only briefly animating 'taunt' on click)
      this.currentKart.character.setExpression(isTaunting ? 'taunt' : 'normal');
      this.currentKart.character.updateAnimation({
        dt,
        elapsed,
        steerAngle: Math.sin(elapsed * 1.5) * 0.42,
        speedRatio: 0.22,
        isAirborne: false,
        isCheering: false,
        isHit: false,
        isTaunting,
        tauntProgress: isTaunting ? 1 - this.previewTauntTimer / 0.95 : 0,
      });
    }
  }
}
