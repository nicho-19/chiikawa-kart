import * as THREE from 'three';
import { ParticleSystem } from '../engine/ParticleSystem';
import { cloneChimeraModel } from '../entities/CharacterModels';
import { KartController, KartEvents } from '../entities/KartController';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { TrackSpline } from '../track/TrackSpline';
import { ItemType } from '../types/game';

export interface ItemEvents {
  onBoxPickup?: (kart: KartController) => void;
  onRouletteTick?: (kart: KartController) => void;
  onItemLocked?: (kart: KartController, item: ItemType) => void;
  onItemUsed?: (kart: KartController, item: ItemType, forwardThrow?: boolean) => void;
  onRemoteHit?: (target: KartController, kind: 'spin' | 'launch') => void;
  onShieldBlock?: (kart: KartController) => void;
  onShellBounce?: (pos: THREE.Vector3) => void;
  onChimeraExplode?: (pos: THREE.Vector3) => void;
}

interface ItemBoxEntity {
  group: THREE.Group;
  outerCube: THREE.Mesh;
  innerGem: THREE.Mesh;
  position: THREE.Vector3;
  active: boolean;
  respawnTimer: number;
  phase: number;
}

interface ActiveWorldItem {
  id: number;
  type: 'banana' | 'green_shell' | 'red_star' | 'chimera';
  ownerId: string;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  splineIndex: number;
  trackT: number;
  lateralOffset: number;
  age: number;
  maxAge: number;
  bouncesLeft: number;
  targetKartId: string | null;
  chimeraPhase?: 'chase' | 'hover' | 'dive';
  chimeraHoverTimer?: number;
}

const ALL_ITEMS: ItemType[] = [
  'pudding',
  'banana',
  'green_shell',
  'red_star',
  'chimera',
  'invincible_star',
];

export class ItemSystem {
  public readonly group = new THREE.Group();
  private readonly spline: TrackSpline;
  private itemBoxes: ItemBoxEntity[] = [];
  private activeItems: ActiveWorldItem[] = [];
  private trailedMeshes = new Map<string, THREE.Group>();
  private nextItemId = 1;

  constructor(spline: TrackSpline) {
    this.spline = spline;
    this.spawnItemBoxes();
  }

  private spawnItemBoxes(): void {
    const tex = getProceduralTextures();
    const boxGeo = new THREE.BoxGeometry(1.75, 1.75, 1.75);
    const boxMat = new THREE.MeshStandardMaterial({
      map: tex.itemBoxFace,
      emissiveMap: tex.itemBoxFace,
      emissive: new THREE.Color('#FAF6F0'),
      emissiveIntensity: 0.28,
      transparent: true,
      opacity: 0.9,
      roughness: 0.25,
      metalness: 0.08,
    });
    const gemGeo = new THREE.OctahedronGeometry(0.68, 0);
    const gemMat = new THREE.MeshStandardMaterial({
      color: '#F7E28B',
      emissive: '#E5BE42',
      emissiveIntensity: 0.42,
      roughness: 0.25,
    });

    let phaseIdx = 0;
    for (const row of this.spline.config.itemBoxRows) {
      const frame = this.spline.getInterpolatedFrame(row.t);
      for (let i = 0; i < row.count; i++) {
        const frac = row.count === 1 ? 0 : (i / (row.count - 1)) * 2 - 1;
        const lat = frac * (row.spread * 0.5);
        const pos = frame.position
          .clone()
          .addScaledVector(frame.right, lat)
          .addScaledVector(frame.up, 1.45);

        const g = new THREE.Group();
        g.position.copy(pos);

        const outerCube = new THREE.Mesh(boxGeo, boxMat);
        outerCube.rotation.set(Math.PI * 0.25, Math.PI * 0.25, 0);
        g.add(outerCube);

        const innerGem = new THREE.Mesh(gemGeo, gemMat);
        g.add(innerGem);

        this.group.add(g);
        this.itemBoxes.push({
          group: g,
          outerCube,
          innerGem,
          position: pos,
          active: true,
          respawnTimer: 0,
          phase: phaseIdx++ * 0.55,
        });
      }
    }
  }

  public clearActiveEntities(karts: KartController[]): void {
    for (const item of this.activeItems) {
      this.group.remove(item.mesh);
    }
    this.activeItems = [];

    for (const k of karts) {
      this.clearTrailingVisual(k);
      k.currentItem = null;
      k.pendingItem = null;
      k.rouletteTimer = 0;
      k.rouletteDisplayItem = null;
      k.trailingItem = null;
      k.incomingWarning = 'none';
    }

    for (const box of this.itemBoxes) {
      box.active = true;
      box.respawnTimer = 0;
      box.group.visible = true;
      box.group.scale.setScalar(1);
    }
  }

  public getHazards(): Array<{ position: THREE.Vector3; type: string }> {
    return this.activeItems.map((it) => ({ position: it.position, type: it.type }));
  }

  public spawnRemoteItem(
    kart: KartController,
    item: ItemType,
    forwardThrow: boolean,
    karts: KartController[],
    particles: ParticleSystem
  ): void {
    if (item === 'pudding') {
      particles.emitStarBurst(kart.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 18, [
        '#FFE066',
        '#FFAA33',
        '#FFF8CC',
      ]);
    } else if (item === 'invincible_star') {
      particles.emitStarBurst(kart.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 24);
    } else if (item === 'banana') {
      this.spawnBanana(kart, forwardThrow);
    } else if (item === 'green_shell') {
      this.spawnGreenShell(kart);
    } else if (item === 'red_star') {
      this.spawnRedStar(kart, karts);
    } else if (item === 'chimera') {
      this.spawnChimera(kart, karts);
    }
  }

  public handleKartItemInput(
    kart: KartController,
    justPressed: boolean,
    justReleased: boolean,
    holdingForward: boolean,
    karts: KartController[],
    particles: ParticleSystem,
    kartEvents: KartEvents,
    itemEvents: ItemEvents
  ): void {
    if (kart.rescueTimer > 0 || kart.hitLaunchTimer > 0) return;

    // Fast-finish roulette if player presses item button midway!
    if (justPressed && kart.rouletteTimer > 0 && kart.rouletteTimer < 1.15 && kart.pendingItem) {
      kart.rouletteTimer = 0;
      kart.currentItem = kart.pendingItem;
      kart.pendingItem = null;
      kart.rouletteDisplayItem = null;
      itemEvents.onItemLocked?.(kart, kart.currentItem);
      return;
    }

    // Pressing button when holding an item
    if (justPressed && kart.currentItem && !kart.trailingItem) {
      const item = kart.currentItem;
      if (item === 'pudding') {
        kart.currentItem = null;
        kart.applyBoost(1.48, 18.5, '布丁加速!!', 'pudding', kartEvents);
        particles.emitStarBurst(kart.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 18, [
          '#FFE066',
          '#FFAA33',
          '#FFF8CC',
        ]);
        itemEvents.onItemUsed?.(kart, item);
      } else if (item === 'invincible_star') {
        kart.currentItem = null;
        kart.triggerInvincibleStar(6.5);
        particles.emitStarBurst(kart.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 26);
        itemEvents.onItemUsed?.(kart, item);
      } else if (item === 'chimera') {
        kart.currentItem = null;
        this.spawnChimera(kart, karts);
        itemEvents.onItemUsed?.(kart, item);
      } else {
        // Banana / Green Shell / Red Star -> attach to rear as active shield while held!
        kart.trailingItem = item;
        this.attachTrailingVisual(kart, item);
      }
    }

    // Releasing button deploys the trailed item!
    if (justReleased && kart.trailingItem) {
      const item = kart.trailingItem;
      kart.trailingItem = null;
      kart.currentItem = null;
      this.clearTrailingVisual(kart);

      if (item === 'banana') {
        this.spawnBanana(kart, holdingForward);
      } else if (item === 'green_shell') {
        this.spawnGreenShell(kart);
      } else if (item === 'red_star') {
        this.spawnRedStar(kart, karts);
      }
      itemEvents.onItemUsed?.(kart, item, holdingForward);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    karts: KartController[],
    particles: ParticleSystem,
    kartEvents: KartEvents,
    itemEvents: ItemEvents
  ): void {
    // Reset warnings before recomputing active incoming threats
    for (const k of karts) {
      k.incomingWarning = 'none';
    }

    // 1. Update rotating item boxes & check kart pickups
    for (const box of this.itemBoxes) {
      if (!box.active) {
        box.respawnTimer -= dt;
        if (box.respawnTimer <= 0) {
          box.active = true;
          box.group.visible = true;
          box.group.scale.setScalar(0.05);
        }
        continue;
      }

      if (box.group.scale.x < 1) {
        const s = Math.min(1, box.group.scale.x + dt * 4.5);
        box.group.scale.setScalar(s);
      }

      box.outerCube.rotation.y += dt * 1.85;
      box.outerCube.rotation.x += dt * 1.1;
      box.innerGem.rotation.y -= dt * 3.1;
      box.group.position.y = box.position.y + Math.sin(elapsed * 2.8 + box.phase) * 0.24;

      for (const kart of karts) {
        if (kart.rescueTimer > 0) continue;
        const dx = kart.position.x - box.position.x;
        const dy = kart.position.y + 1.0 - box.position.y;
        const dz = kart.position.z - box.position.z;
        if (dx * dx + dy * dy + dz * dz < 2.35 * 2.35) {
          box.active = false;
          box.respawnTimer = 4.6;
          box.group.visible = false;
          particles.emitStarBurst(box.position, 22, ['#FF80D0', '#60F0FF', '#FFE666', '#B094FF']);
          itemEvents.onBoxPickup?.(kart);

          if (!kart.isRemoteHuman && !kart.currentItem && kart.rouletteTimer <= 0) {
            kart.pendingItem = this.rollWeightedItem(kart.rank, karts.length);
            kart.rouletteTimer = 1.45;
            kart.rouletteDisplayItem = ALL_ITEMS[Math.floor(Math.random() * ALL_ITEMS.length)];
          }
          break;
        }
      }
    }

    // 2. Advance item roulette animations for each kart
    for (const kart of karts) {
      if (kart.rouletteTimer > 0) {
        const prevTick = Math.floor(kart.rouletteTimer * 10);
        kart.rouletteTimer = Math.max(0, kart.rouletteTimer - dt);
        const currTick = Math.floor(kart.rouletteTimer * 10);

        if (currTick !== prevTick && kart.rouletteTimer > 0) {
          kart.rouletteDisplayItem = ALL_ITEMS[Math.floor(Math.random() * ALL_ITEMS.length)];
          itemEvents.onRouletteTick?.(kart);
        }

        if (kart.rouletteTimer <= 0 && kart.pendingItem) {
          kart.currentItem = kart.pendingItem;
          kart.pendingItem = null;
          kart.rouletteDisplayItem = null;
          itemEvents.onItemLocked?.(kart, kart.currentItem);
        }
      }
    }

    // 3. Check kart-to-kart Invincible Star ramming & trailing shield collision!
    for (let i = 0; i < karts.length; i++) {
      for (let j = i + 1; j < karts.length; j++) {
        const a = karts[i];
        const b = karts[j];
        if (a.rescueTimer > 0 || b.rescueTimer > 0) continue;
        const dSq = a.position.distanceToSquared(b.position);
        if (dSq < 2.25 * 2.25) {
          if (a.invincibleTimer > 0 && b.invincibleTimer <= 0) {
            if (b.applyHit('launch', kartEvents)) {
              particles.emitStarBurst(b.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 22);
              if (a.isPlayer && b.isRemoteHuman) itemEvents.onRemoteHit?.(b, 'launch');
            }
          } else if (b.invincibleTimer > 0 && a.invincibleTimer <= 0) {
            if (a.applyHit('launch', kartEvents)) {
              particles.emitStarBurst(a.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 22);
              if (b.isPlayer && a.isRemoteHuman) itemEvents.onRemoteHit?.(a, 'launch');
            }
          } else {
            // Soft elastic bumper push between karts!
            const push = new THREE.Vector3().subVectors(a.position, b.position);
            push.y = 0;
            if (push.lengthSq() > 0.0001) {
              push.normalize().multiplyScalar(0.18);
              if (!a.isRemote) a.position.add(push);
              if (!b.isRemote) b.position.sub(push);
            }
          }
        }
      }
    }

    // 4. Update active world items (bananas, green shells, red homing stars, chimeras!)
    for (let idx = this.activeItems.length - 1; idx >= 0; idx--) {
      const it = this.activeItems[idx];
      it.age += dt;
      if (it.age >= it.maxAge) {
        this.destroyWorldItem(idx);
        continue;
      }

      if (it.type === 'banana') {
        it.mesh.rotation.y += dt * 1.4;
      } else if (it.type === 'green_shell') {
        this.updateGreenShell(it, dt, particles, itemEvents);
        if (it.bouncesLeft < 0) {
          particles.emitStarBurst(it.position, 14, ['#5CE882', '#FFFFFF']);
          this.destroyWorldItem(idx);
          continue;
        }
      } else if (it.type === 'red_star') {
        this.updateRedStar(it, dt, karts, particles);
      } else if (it.type === 'chimera') {
        const exploded = this.updateChimera(it, dt, elapsed, karts, particles, kartEvents, itemEvents);
        if (exploded) {
          this.destroyWorldItem(idx);
          continue;
        }
      }

      // Check collision against karts (and their trailing rear shields!)
      if (it.type !== 'chimera') {
        let hitSomething = false;
        for (const kart of karts) {
          if (kart.rescueTimer > 0) continue;
          if (it.ownerId === kart.id && it.age < 0.42) continue;

          // First check rear trailing shield!
          if (kart.trailingItem) {
            const shieldPos = new THREE.Vector3();
            kart.visual.trailAnchor.getWorldPosition(shieldPos);
            if (shieldPos.distanceToSquared(it.position) < 1.85 * 1.85) {
              kart.trailingItem = null;
              kart.currentItem = null;
              this.clearTrailingVisual(kart);
              particles.emitStarBurst(shieldPos, 20, ['#FFFFFF', '#FFE45E', '#5EF2FF']);
              itemEvents.onShieldBlock?.(kart);
              hitSomething = true;
              break;
            }
          }

          // Then check kart body collision
          const dx = kart.position.x - it.position.x;
          const dy = kart.position.y + 0.8 - it.position.y;
          const dz = kart.position.z - it.position.z;
          if (dx * dx + dy * dy + dz * dz < 1.95 * 1.95) {
            const hitKind = it.type === 'banana' ? 'spin' : 'launch';
            kart.applyHit(hitKind, kartEvents);
            const ownerKart = karts.find((k) => k.id === it.ownerId);
            if (ownerKart?.isPlayer && kart.isRemoteHuman) {
              itemEvents.onRemoteHit?.(kart, hitKind);
            }
            particles.emitStarBurst(
              it.position,
              20,
              it.type === 'banana'
                ? ['#FFE455', '#FFF8AA']
                : it.type === 'red_star'
                  ? ['#FF4C68', '#FFE466']
                  : ['#4DE87A', '#FFFFFF']
            );
            hitSomething = true;
            break;
          }
        }
        if (hitSomething) {
          this.destroyWorldItem(idx);
        }
      }
    }
  }

  private updateGreenShell(
    it: ActiveWorldItem,
    dt: number,
    particles: ParticleSystem,
    itemEvents: ItemEvents
  ): void {
    it.position.addScaledVector(it.velocity, dt);
    const proj = this.spline.projectPoint(it.position, it.splineIndex);
    it.splineIndex = proj.sampleIndex;
    it.trackT = proj.t;
    it.lateralOffset = proj.lateralOffset;
    it.position.y = proj.surfacePos.y + 0.58;

    const bound = proj.halfWidth + 1.0;
    if (Math.abs(proj.lateralOffset) > bound) {
      const sign = Math.sign(proj.lateralOffset);
      const clamped = proj.surfacePos.clone().addScaledVector(proj.right, sign * bound - proj.lateralOffset);
      it.position.x = clamped.x;
      it.position.z = clamped.z;

      // Reflect velocity across track right normal!
      const n = proj.right.clone().multiplyScalar(-sign);
      const dot = it.velocity.dot(n);
      if (dot < 0) {
        it.velocity.addScaledVector(n, -2 * dot);
      }
      it.bouncesLeft -= 1;
      particles.emitStarBurst(it.position, 8, ['#6BFF94', '#FFFFFF']);
      itemEvents.onShellBounce?.(it.position);
    }

    it.mesh.position.copy(it.position);
    it.mesh.rotation.y += dt * 16;
  }

  private updateRedStar(
    it: ActiveWorldItem,
    dt: number,
    karts: KartController[],
    particles: ParticleSystem
  ): void {
    // Acquire or track nearest kart ahead of the shell
    let target: KartController | null = null;
    if (it.targetKartId) {
      target = karts.find((k) => k.id === it.targetKartId && !k.finished && k.rescueTimer <= 0) ?? null;
    }
    if (!target) {
      let bestDist = Infinity;
      for (const k of karts) {
        if (k.id === it.ownerId || k.finished || k.rescueTimer > 0) continue;
        const signed = this.spline.getSignedTDistance(it.trackT, k.trackT);
        if (signed > 0.004 && signed < 0.35 && signed < bestDist) {
          bestDist = signed;
          target = k;
        }
      }
      it.targetKartId = target?.id ?? null;
    }

    const speed = 74;
    if (target) {
      const distToTarget = it.position.distanceTo(target.position);
      if (distToTarget < 42) {
        target.incomingWarning = target.incomingWarning === 'chimera' ? 'chimera' : 'red_star';
      }

      if (distToTarget < 24) {
        // Direct homing dive!
        const dir = new THREE.Vector3().subVectors(target.position, it.position);
        dir.y = 0;
        if (dir.lengthSq() > 0.01) dir.normalize();
        it.velocity.lerp(dir.multiplyScalar(speed), 1 - Math.exp(-dt * 12));
        it.position.addScaledVector(it.velocity, dt);
        const proj = this.spline.projectPoint(it.position, it.splineIndex);
        it.splineIndex = proj.sampleIndex;
        it.trackT = proj.t;
        it.position.y = proj.surfacePos.y + 0.75;
      } else {
        // Follow spline smoothly towards target's lane!
        const nextT = (it.trackT + (speed * dt) / this.spline.totalLength) % 1;
        const frame = this.spline.getInterpolatedFrame(nextT);
        it.lateralOffset += (target.lateralOffset - it.lateralOffset) * (1 - Math.exp(-dt * 4));
        it.position
          .copy(frame.position)
          .addScaledVector(frame.right, it.lateralOffset)
          .addScaledVector(frame.up, 0.78);
        it.trackT = nextT;
        it.splineIndex = Math.floor(nextT * this.spline.sampleCount) % this.spline.sampleCount;
      }
    } else {
      // Follow center of track forward
      const nextT = (it.trackT + (speed * dt) / this.spline.totalLength) % 1;
      const frame = this.spline.getInterpolatedFrame(nextT);
      it.lateralOffset *= Math.exp(-dt * 3);
      it.position
        .copy(frame.position)
        .addScaledVector(frame.right, it.lateralOffset)
        .addScaledVector(frame.up, 0.78);
      it.trackT = nextT;
      it.splineIndex = Math.floor(nextT * this.spline.sampleCount) % this.spline.sampleCount;
    }

    it.mesh.position.copy(it.position);
    it.mesh.rotation.y += dt * 10;
    it.mesh.rotation.z = Math.sin(it.age * 14) * 0.25;

    if (Math.random() < 0.55) {
      particles.emitExhaustFlame(it.position, new THREE.Vector3(0, 0.2, 0), '#FF4C68');
    }
  }

  private updateChimera(
    it: ActiveWorldItem,
    dt: number,
    elapsed: number,
    karts: KartController[],
    particles: ParticleSystem,
    kartEvents: KartEvents,
    itemEvents: ItemEvents
  ): boolean {
    // Lock onto current 1st place active racer!
    let leader: KartController | null = null;
    let bestProgress = -Infinity;
    for (const k of karts) {
      if (k.finished) continue;
      if (k.raceProgress > bestProgress) {
        bestProgress = k.raceProgress;
        leader = k;
      }
    }
    if (!leader) return true;

    const distToLeader = it.position.distanceTo(leader.position);
    if (distToLeader < 65 || it.chimeraPhase !== 'chase') {
      leader.incomingWarning = 'chimera';
    }

    // Flap cute menacing chimera wings!
    const wings = it.mesh.getObjectByName('chimeraWings');
    if (wings) {
      wings.rotation.z = Math.sin(elapsed * 26) * 0.45;
    }

    if (it.chimeraPhase === 'chase') {
      const speed = 88;
      if (distToLeader < 18) {
        const dir = new THREE.Vector3().subVectors(leader.position, it.position);
        dir.y = 0;
        if (dir.lengthSq() > 0.01) dir.normalize();
        it.position.addScaledVector(dir, speed * dt);
        it.position.y = THREE.MathUtils.lerp(it.position.y, leader.position.y + 3.4, dt * 8);
        if (distToLeader < 4.5) {
          it.chimeraPhase = 'hover';
          it.chimeraHoverTimer = 0.65;
        }
      } else {
        const nextT = (it.trackT + (speed * dt) / this.spline.totalLength) % 1;
        const frame = this.spline.getInterpolatedFrame(nextT);
        it.lateralOffset *= Math.exp(-dt * 4);
        it.position
          .copy(frame.position)
          .addScaledVector(frame.right, it.lateralOffset)
          .addScaledVector(frame.up, 2.8);
        it.trackT = nextT;
        it.splineIndex = Math.floor(nextT * this.spline.sampleCount) % this.spline.sampleCount;
      }
    } else if (it.chimeraPhase === 'hover') {
      it.chimeraHoverTimer = (it.chimeraHoverTimer ?? 0.65) - dt;
      const angle = elapsed * 14;
      it.position.set(
        leader.position.x + Math.cos(angle) * 1.4,
        leader.position.y + 3.6,
        leader.position.z + Math.sin(angle) * 1.4
      );
      if (it.chimeraHoverTimer <= 0) {
        it.chimeraPhase = 'dive';
      }
    } else {
      // Dive impact explosion!
      it.position.lerp(leader.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 1 - Math.exp(-dt * 18));
      if (it.position.distanceTo(leader.position) < 2.2) {
        particles.emitExplosion(leader.position.clone().add(new THREE.Vector3(0, 1.2, 0)), '#6C8CFF');
        itemEvents.onChimeraExplode?.(leader.position);
        // AoE blast knocks everyone within 7.5m!
        const ownerKart = karts.find((k) => k.id === it.ownerId);
        for (const k of karts) {
          if (k.position.distanceTo(leader.position) < 7.5) {
            k.applyHit('launch', kartEvents);
            if (ownerKart?.isPlayer && k.isRemoteHuman) {
              itemEvents.onRemoteHit?.(k, 'launch');
            }
          }
        }
        return true;
      }
    }

    it.mesh.position.copy(it.position);
    it.mesh.rotation.y += dt * 7;
    if (Math.random() < 0.7) {
      particles.emitExhaustFlame(it.position, new THREE.Vector3(0, -0.5, 0), '#7B6BFF');
    }
    return false;
  }

  private spawnBanana(kart: KartController, throwForward: boolean): void {
    const mesh = this.createBananaMesh();
    const pos = kart.position
      .clone()
      .addScaledVector(kart.forward, throwForward ? 3.5 : -2.6);
    const proj = this.spline.projectPoint(pos, kart.splineIndex);
    pos.y = proj.surfacePos.y + 0.1;
    mesh.position.copy(pos);
    this.group.add(mesh);

    this.activeItems.push({
      id: this.nextItemId++,
      type: 'banana',
      ownerId: kart.id,
      mesh,
      position: pos,
      velocity: new THREE.Vector3(),
      splineIndex: proj.sampleIndex,
      trackT: proj.t,
      lateralOffset: proj.lateralOffset,
      age: 0,
      maxAge: 36,
      bouncesLeft: 0,
      targetKartId: null,
    });
  }

  private spawnGreenShell(kart: KartController): void {
    const mesh = this.createGreenShellMesh();
    const pos = kart.position.clone().addScaledVector(kart.forward, 2.3);
    const proj = this.spline.projectPoint(pos, kart.splineIndex);
    pos.y = proj.surfacePos.y + 0.58;
    mesh.position.copy(pos);
    this.group.add(mesh);

    const vel = kart.forward.clone().setY(0).normalize().multiplyScalar(78);
    this.activeItems.push({
      id: this.nextItemId++,
      type: 'green_shell',
      ownerId: kart.id,
      mesh,
      position: pos,
      velocity: vel,
      splineIndex: proj.sampleIndex,
      trackT: proj.t,
      lateralOffset: proj.lateralOffset,
      age: 0,
      maxAge: 10,
      bouncesLeft: 5,
      targetKartId: null,
    });
  }

  private spawnRedStar(kart: KartController, karts: KartController[]): void {
    const mesh = this.createRedStarMesh();
    const pos = kart.position.clone().addScaledVector(kart.forward, 2.5);
    const proj = this.spline.projectPoint(pos, kart.splineIndex);
    pos.y = proj.surfacePos.y + 0.78;
    mesh.position.copy(pos);
    this.group.add(mesh);

    // Find immediate nearest kart ahead
    let targetId: string | null = null;
    let bestDelta = Infinity;
    for (const k of karts) {
      if (k.id === kart.id || k.finished) continue;
      const d = this.spline.getSignedTDistance(proj.t, k.trackT);
      if (d > 0.004 && d < 0.4 && d < bestDelta) {
        bestDelta = d;
        targetId = k.id;
      }
    }

    this.activeItems.push({
      id: this.nextItemId++,
      type: 'red_star',
      ownerId: kart.id,
      mesh,
      position: pos,
      velocity: kart.forward.clone().multiplyScalar(74),
      splineIndex: proj.sampleIndex,
      trackT: proj.t,
      lateralOffset: proj.lateralOffset,
      age: 0,
      maxAge: 12,
      bouncesLeft: 0,
      targetKartId: targetId,
    });
  }

  private spawnChimera(kart: KartController, _karts: KartController[]): void {
    const mesh = this.createChimeraMesh();
    const pos = kart.position.clone().addScaledVector(kart.forward, 2.5).add(new THREE.Vector3(0, 2.4, 0));
    const proj = this.spline.projectPoint(pos, kart.splineIndex);
    mesh.position.copy(pos);
    this.group.add(mesh);

    this.activeItems.push({
      id: this.nextItemId++,
      type: 'chimera',
      ownerId: kart.id,
      mesh,
      position: pos,
      velocity: new THREE.Vector3(),
      splineIndex: proj.sampleIndex,
      trackT: proj.t,
      lateralOffset: proj.lateralOffset,
      age: 0,
      maxAge: 18,
      bouncesLeft: 0,
      targetKartId: null,
      chimeraPhase: 'chase',
    });
  }

  private attachTrailingVisual(kart: KartController, item: ItemType): void {
    this.clearTrailingVisual(kart);
    let mesh: THREE.Group;
    if (item === 'banana') mesh = this.createBananaMesh();
    else if (item === 'green_shell') mesh = this.createGreenShellMesh();
    else mesh = this.createRedStarMesh();

    kart.visual.trailAnchor.add(mesh);
    this.trailedMeshes.set(kart.id, mesh);
  }

  private clearTrailingVisual(kart: KartController): void {
    const old = this.trailedMeshes.get(kart.id);
    if (old) {
      kart.visual.trailAnchor.remove(old);
      this.trailedMeshes.delete(kart.id);
    }
  }

  private destroyWorldItem(idx: number): void {
    const it = this.activeItems[idx];
    this.group.remove(it.mesh);
    this.activeItems.splice(idx, 1);
  }

  private rollWeightedItem(rank: number, totalRacers: number): ItemType {
    const r = Math.random();
    if (rank <= 1) {
      // 1st place: defensive bias
      if (r < 0.45) return 'banana';
      if (r < 0.8) return 'green_shell';
      return 'pudding';
    }
    if (rank <= 3) {
      if (r < 0.3) return 'pudding';
      if (r < 0.56) return 'red_star';
      if (r < 0.8) return 'green_shell';
      return 'banana';
    }
    if (rank < totalRacers) {
      if (r < 0.3) return 'pudding';
      if (r < 0.58) return 'red_star';
      if (r < 0.78) return 'invincible_star';
      if (r < 0.94) return 'chimera';
      return 'green_shell';
    }
    // Last place: comeback powerhouses!
    if (r < 0.36) return 'invincible_star';
    if (r < 0.66) return 'chimera';
    if (r < 0.9) return 'pudding';
    return 'red_star';
  }

  private createBananaMesh(): THREE.Group {
    const g = new THREE.Group();
    const yellowMat = new THREE.MeshStandardMaterial({ color: '#FFE047', roughness: 0.38 });
    const tipMat = new THREE.MeshStandardMaterial({ color: '#7D542E', roughness: 0.7 });

    // Stem top
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.36, 8), tipMat);
    stem.position.y = 0.72;
    g.add(stem);

    // 3 cute outward-curling banana peel petals
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.56, 6, 10), yellowMat);
      petal.position.set(Math.cos(a) * 0.3, 0.32, Math.sin(a) * 0.3);
      petal.rotation.y = -a;
      petal.rotation.z = -0.78;
      petal.castShadow = true;
      g.add(petal);
    }
    return g;
  }

  private createGreenShellMesh(): THREE.Group {
    const g = new THREE.Group();
    const tex = getProceduralTextures();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 16, 14),
      new THREE.MeshStandardMaterial({
        map: tex.shellPattern,
        emissive: '#22AA55',
        emissiveIntensity: 0.35,
        roughness: 0.25,
      })
    );
    dome.scale.set(1, 0.78, 1);
    dome.castShadow = true;
    g.add(dome);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.12, 8, 18),
      new THREE.MeshStandardMaterial({ color: '#FFFDF0', roughness: 0.4 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.15;
    g.add(rim);
    return g;
  }

  private createRedStarMesh(): THREE.Group {
    const g = new THREE.Group();
    const starMat = new THREE.MeshStandardMaterial({
      color: '#F05874',
      emissive: '#D63856',
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), starMat);
    const cross = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), starMat);
    cross.rotation.set(Math.PI / 4, Math.PI / 4, 0);
    g.add(core, cross);
    return g;
  }

  private createChimeraMesh(): THREE.Group {
    const glbChimera = cloneChimeraModel();
    if (glbChimera) {
      const wrap = new THREE.Group();
      glbChimera.position.y = -0.55;
      glbChimera.scale.setScalar(1.15);
      wrap.add(glbChimera);
      return wrap;
    }

    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#5C6EE6',
      emissive: '#4554C4',
      emissiveIntensity: 0.42,
      roughness: 0.35,
    });
    const spikeMat = new THREE.MeshStandardMaterial({
      color: '#FAF6EE',
      roughness: 0.4,
    });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.82, 16, 14), bodyMat);
    g.add(body);

    // Cute spikey shell horns!
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.45, 8), spikeMat);
      spike.position.set(Math.cos(a) * 0.72, 0.35, Math.sin(a) * 0.72);
      spike.lookAt(Math.cos(a) * 2, 1.2, Math.sin(a) * 2);
      g.add(spike);
    }

    // Flapping angel/chimera wings!
    const wings = new THREE.Group();
    wings.name = 'chimeraWings';
    const wingMat = new THREE.MeshStandardMaterial({
      color: '#FAF8F4',
      emissive: '#C2E4F5',
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 0.55), wingMat);
      w.position.set(side * 1.12, 0.2, 0);
      w.rotation.z = side * 0.28;
      wings.add(w);
    }
    g.add(wings);

    return g;
  }
}
