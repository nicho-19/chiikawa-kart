import * as THREE from 'three';
import { ParticleSystem } from '../engine/ParticleSystem';
import { GameRenderer } from '../engine/Renderer';
import { buildCharacterRig, CharacterRig } from '../entities/CharacterBuilder';
import { buildKartVisual } from '../entities/KartBuilder';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { CharacterId } from '../types/game';

interface PodiumWinner {
  rig: CharacterRig;
  baseY: number;
  phase: number;
  rank: 1 | 2 | 3;
}

export class PodiumScene {
  public readonly scene = new THREE.Scene();
  private readonly stageGroup = new THREE.Group();
  private readonly dynamicGroup = new THREE.Group();
  private readonly particles = new ParticleSystem();
  private winners: PodiumWinner[] = [];
  private confettiAcc = 0;

  constructor(renderer: GameRenderer) {
    renderer.setupSceneLighting(this.scene, 'studio_pastel');
    this.scene.background = new THREE.Color('#C8EBFF');

    const tex = getProceduralTextures();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(120, 24, 18),
      new THREE.MeshBasicMaterial({ map: tex.skyDay, side: THREE.BackSide })
    );
    this.scene.add(dome);

    // Glossy pastel checkered circular plaza
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(18, 19, 0.6, 48),
      new THREE.MeshPhysicalMaterial({
        map: tex.stageChecker,
        roughness: 0.34,
        metalness: 0.04,
        clearcoat: 0.35,
        clearcoatRoughness: 0.28,
      })
    );
    plaza.position.y = -0.3;
    plaza.receiveShadow = true;
    this.stageGroup.add(plaza);

    // Soft celebratory arch behind podium (no harsh bloom)
    const archMat = new THREE.MeshStandardMaterial({
      color: '#F292B6',
      roughness: 0.48,
    });
    const arch = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.36, 12, 48, Math.PI), archMat);
    arch.position.set(0, 0.2, -3.4);
    this.stageGroup.add(arch);

    // Pajama Parties cheering quartet flanking the podium!
    const pajamaCols = ['#B898E8', '#7EC2EE', '#F49BB8', '#F6DF78'];
    const faceMat = new THREE.MeshStandardMaterial({ color: '#FAF8F4', roughness: 0.75 });
    pajamaCols.forEach((col, i) => {
      const side = i < 2 ? -1 : 1;
      const idx = i % 2;
      const g = new THREE.Group();
      const hoodMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.75 });
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 10), hoodMat));
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 10), faceMat);
      f.position.set(0, -0.02, 0.24);
      g.add(f);
      g.position.set(side * (4.6 + idx * 1.3), 0.6, -1.6 + idx * 0.8);
      this.stageGroup.add(g);
    });

    // Three stepped winners' podium blocks (1st Gold center, 2nd Silver left, 3rd Bronze right)
    const blocks = [
      { x: 0, h: 2.35, color: '#FFD95A', trim: '#FFF5B8', label: 1 },
      { x: -2.85, h: 1.55, color: '#DCE8F5', trim: '#FFFFFF', label: 2 },
      { x: 2.85, h: 1.05, color: '#F0A475', trim: '#FFE0C8', label: 3 },
    ];
    for (const b of blocks) {
      const box = new THREE.Mesh(
        new THREE.CylinderGeometry(1.22, 1.32, b.h, 28),
        new THREE.MeshPhysicalMaterial({
          color: b.color,
          roughness: 0.28,
          metalness: 0.22,
          clearcoat: 0.68,
          clearcoatRoughness: 0.2,
        })
      );
      box.position.set(b.x, b.h * 0.5, 0);
      box.castShadow = true;
      box.receiveShadow = true;
      this.stageGroup.add(box);

      const cap = new THREE.Mesh(
        new THREE.TorusGeometry(1.25, 0.11, 10, 28),
        new THREE.MeshStandardMaterial({
          color: b.trim,
          emissive: b.color,
          emissiveIntensity: 0.18,
          roughness: 0.38,
        })
      );
      cap.rotation.x = Math.PI / 2;
      cap.position.set(b.x, b.h, 0);
      this.stageGroup.add(cap);
    }

    // Shift podium slightly left on landscape, centered on portrait!
    this.stageGroup.position.set(-2.2, 0, 0);
    this.dynamicGroup.position.set(-2.2, 0, 0);
    this.scene.add(this.stageGroup);
    this.scene.add(this.dynamicGroup);
    this.scene.add(this.particles.group);
  }

  public setPortraitLayout(isPortrait: boolean): void {
    const x = isPortrait ? 0 : -2.2;
    this.stageGroup.position.set(x, 0, 0);
    this.dynamicGroup.position.set(x, 0, 0);
  }

  public setTopThree(ids: CharacterId[]): void {
    while (this.dynamicGroup.children.length > 0) {
      this.dynamicGroup.remove(this.dynamicGroup.children[0]);
    }
    this.winners = [];
    this.particles.clear();

    const placements: Array<{ x: number; y: number; rank: 1 | 2 | 3; scale: number }> = [
      { x: 0, y: 2.38, rank: 1, scale: 1.42 },
      { x: -2.85, y: 1.58, rank: 2, scale: 1.25 },
      { x: 2.85, y: 1.08, rank: 3, scale: 1.2 },
    ];

    placements.forEach((p, idx) => {
      const id = ids[idx];
      if (!id) return;
      const rig = buildCharacterRig(id);
      rig.root.position.set(p.x, p.y, 0);
      rig.root.scale.setScalar(p.scale);
      rig.setExpression('win');

      // Add golden champion crown on 1st place winner!
      if (p.rank === 1) {
        const crown = this.createCrown();
        crown.position.set(0, 0.56, 0);
        rig.headGroup.add(crown);
      }

      this.dynamicGroup.add(rig.root);
      this.winners.push({
        rig,
        baseY: p.y,
        phase: idx * 1.4,
        rank: p.rank,
      });
    });

    // Park 1st place kart proudly off to the side of the podium!
    const champKart = buildKartVisual(ids[0] ?? 'chiikawa');
    champKart.character.root.visible = false;
    champKart.root.position.set(-5.8, 0.04, 2.2);
    champKart.root.rotation.y = 0.72;
    this.dynamicGroup.add(champKart.root);

    // Initial burst of celebratory confetti
    this.particles.emitConfetti(new THREE.Vector3(this.stageGroup.position.x, 4.5, 0), 7, 45);
  }

  private createCrown(): THREE.Group {
    const g = new THREE.Group();
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#F2CA52',
      emissive: '#C99B26',
      emissiveIntensity: 0.22,
      roughness: 0.3,
      metalness: 0.42,
    });
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.16, 14), goldMat);
    g.add(band);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.18, 6), goldMat);
      tip.position.set(Math.cos(a) * 0.21, 0.15, Math.sin(a) * 0.21);
      g.add(tip);
    }
    return g;
  }

  public update(dt: number, elapsed: number): void {
    for (const w of this.winners) {
      const hop = Math.abs(Math.sin(elapsed * (w.rank === 1 ? 5.6 : 4.6) + w.phase)) * (w.rank === 1 ? 0.55 : 0.34);
      w.rig.root.position.y = w.baseY + hop;
      w.rig.root.rotation.y = Math.sin(elapsed * 2.0 + w.phase) * 0.25;
      w.rig.updateAnimation({
        dt,
        elapsed,
        steerAngle: 0,
        speedRatio: 0.4,
        isAirborne: hop > 0.22,
        isCheering: true,
        isHit: false,
      });
    }

    this.confettiAcc += dt;
    if (this.confettiAcc > 0.12) {
      this.confettiAcc = 0;
      this.particles.emitConfetti(new THREE.Vector3(this.stageGroup.position.x, 4.2, 0.5), 7.5, 8);
    }
    this.particles.update(dt);
  }
}
