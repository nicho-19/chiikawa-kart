import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { ParticleSystem } from '../engine/ParticleSystem';
import { TrackSpline } from '../track/TrackSpline';
import { CharacterConfig, CharacterId, ExpressionType, InputState, ItemType } from '../types/game';
import type { LocalKartTelemetry, RemoteKartSnapshot } from '../net/MultiplayerManager';
import { buildKartVisual, KartVisualRig } from './KartBuilder';

export interface KartEvents {
  onDriftTierUp?: (kart: KartController, tier: 1 | 2 | 3) => void;
  onBoostStart?: (kart: KartController, strength: 'mini' | 'super' | 'ultra' | 'pad' | 'pudding' | 'trick' | 'rocket') => void;
  onHop?: (kart: KartController) => void;
  onTrick?: (kart: KartController) => void;
  onHit?: (kart: KartController, kind: 'spin' | 'launch') => void;
  onLapComplete?: (kart: KartController, newLap: number, lapTime: number) => void;
  onFinishRace?: (kart: KartController) => void;
  onEngineStall?: (kart: KartController) => void;
  onWallBump?: (kart: KartController) => void;
  onRescue?: (kart: KartController) => void;
  onTaunt?: (kart: KartController, styleBonus: boolean) => void;
}

const CHECKPOINT_COUNT = 6;

export class KartController {
  public readonly id: string;
  public readonly characterId: CharacterId;
  public readonly config: CharacterConfig;
  public readonly isPlayer: boolean;
  public readonly isRemote: boolean;
  public readonly isRemoteHuman: boolean;
  public readonly peerId: string | null;
  public displayName: string;
  public readonly visual: KartVisualRig;

  // Remote multiplayer jitter-buffered Hermite interpolation state
  private remoteBuffer: RemoteKartSnapshot[] = [];
  private remoteLastSeq = 0;
  private remoteClockOffsetMs = 0;
  private remoteClockInit = false;
  private remoteJitterMs = 14;
  private remoteLastUpdatePerf = 0;
  private remoteViaP2p = false;
  private remoteExpr: ExpressionType = 'normal';
  private remoteHasSnapshot = false;
  public yawRate = 0;

  // Spatial physics state
  public position = new THREE.Vector3();
  public heading = 0; // radians around Y (0 = +Z, PI = -Z)
  public forward = new THREE.Vector3(0, 0, -1);
  public up = new THREE.Vector3(0, 1, 0);
  public speed = 0;
  public verticalVelocity = 0;
  public isGrounded = true;
  public steerSensitivity = 1.0;

  // Track projection & lap tracking
  public splineIndex = 0;
  public trackT = 0;
  public lateralOffset = 0;
  public lap = 1;
  public maxCheckpointPassed = 0;
  public raceProgress = 0; // monotonic ranking metric
  public rank = 1;
  public finished = false;
  public finishTime = 0;
  public lapStartTime = 0;
  public bestLapTime = Infinity;
  public wrongWay = false;

  // Mario Kart signature mechanics
  public driftDir: -1 | 0 | 1 = 0; // -1 = left, +1 = right
  public driftCharge = 0;
  public driftLevel: 0 | 1 | 2 | 3 = 0;
  private driftVisualAngle = 0;
  private hopTimer = 0;
  private hopHeight = 0;
  private wantDriftOnLand = false;

  // Jump Ramp & Air Trick
  public airTime = 0;
  public canTrick = false;
  public didTrick = false;
  private trickSpinProgress = 0;

  // Boosts & status effects
  public boostTimer = 0;
  public boostSpeedBonus = 0;
  public boostFlashText: string | null = null;
  private boostFlashTimer = 0;

  public invincibleTimer = 0;
  public hitSpinTimer = 0;
  public hitLaunchTimer = 0;
  public stallTimer = 0;
  public invulnBlinkTimer = 0;
  public offRoad = false;

  // Cute Taunt / Provoke system (replaces Look-Back!)
  public tauntTimer = 0;
  public tauntCooldown = 0;
  private readonly tauntDuration = 1.35;
  private readonly tauntMaxCooldown = 1.85;

  // Countdown rocket start state
  public startBoostHeat = 0; // 0..1+
  private startStalled = false;

  // Out-of-bounds rescue state
  public rescueTimer = 0;
  private rescueStartPos = new THREE.Vector3();
  private rescueTargetPos = new THREE.Vector3();
  private rescueTargetHeading = 0;

  // Items
  public currentItem: ItemType | null = null;
  public rouletteTimer = 0;
  public rouletteDisplayItem: ItemType | null = null;
  public pendingItem: ItemType | null = null;
  public trailingItem: ItemType | null = null;
  public incomingWarning: 'none' | 'red_star' | 'chimera' = 'none';

  // Visual smoothing
  private smoothSteer = 0;
  private smoothRoll = 0;
  private smoothPitch = 0;
  private hitSpinAngle = 0;
  private sparkEmitAcc = 0;
  private exhaustEmitAcc = 0;
  private padCooldown = 0;
  private wallBumpCooldown = 0;
  private lastRampLipCooldown = 0;
  private wasOnRamp = false;

  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpBackDir = new THREE.Vector3();

  constructor(
    id: string,
    characterId: CharacterId,
    isPlayer: boolean,
    opts?: {
      isRemote?: boolean;
      isRemoteHuman?: boolean;
      peerId?: string | null;
      displayName?: string;
      isHostTag?: boolean;
    }
  ) {
    this.id = id;
    this.characterId = characterId;
    this.config = CHARACTERS[characterId];
    this.isPlayer = isPlayer;
    this.isRemote = Boolean(opts?.isRemote);
    this.isRemoteHuman = Boolean(opts?.isRemoteHuman);
    this.peerId = opts?.peerId ?? null;
    this.displayName = opts?.displayName ?? this.config.name;
    this.visual = buildKartVisual(characterId);
    if (this.isRemoteHuman) {
      this.visual.setPlayerNameTag(this.displayName, this.config.uiColor, Boolean(opts?.isHostTag));
    }
  }

  public placeOnStartGrid(spline: TrackSpline, gridIndex: number, totalRacers: number): void {
    // 2-column staggered Mario Kart starting grid slightly behind finish line (t ≈ 0.97..0.992)
    const row = Math.floor(gridIndex / 2);
    const col = gridIndex % 2 === 0 ? -1 : 1;
    const distBehind = 8 + row * 6.5 + (col > 0 ? 2.2 : 0);
    const t = (((-distBehind / spline.totalLength) % 1) + 1) % 1;
    const frame = spline.getInterpolatedFrame(t);

    this.position
      .copy(frame.position)
      .addScaledVector(frame.right, col * 3.3)
      .addScaledVector(frame.up, 0.05);

    this.heading = Math.atan2(frame.tangent.x, frame.tangent.z);
    this.forward.copy(frame.tangent);
    this.up.copy(frame.up);
    this.speed = 0;
    this.verticalVelocity = 0;
    this.isGrounded = true;

    const proj = spline.projectPoint(this.position);
    this.splineIndex = proj.sampleIndex;
    this.trackT = proj.t;
    this.lateralOffset = proj.lateralOffset;

    this.lap = 1;
    this.maxCheckpointPassed = 0;
    // Slightly negative progress before crossing start line for initial ranking order
    this.raceProgress = -distBehind / spline.totalLength;
    this.rank = Math.min(totalRacers, gridIndex + 1);
    this.finished = false;
    this.finishTime = 0;
    this.lapStartTime = 0;
    this.bestLapTime = Infinity;
    this.wrongWay = false;

    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftLevel = 0;
    this.driftVisualAngle = 0;
    this.hopTimer = 0;
    this.hopHeight = 0;
    this.wantDriftOnLand = false;
    this.airTime = 0;
    this.canTrick = false;
    this.didTrick = false;
    this.trickSpinProgress = 0;
    this.boostTimer = 0;
    this.boostSpeedBonus = 0;
    this.boostFlashText = null;
    this.boostFlashTimer = 0;
    this.invincibleTimer = 0;
    this.hitSpinTimer = 0;
    this.hitLaunchTimer = 0;
    this.stallTimer = 0;
    this.invulnBlinkTimer = 0;
    this.tauntTimer = 0;
    this.tauntCooldown = 0;
    this.rescueTimer = 0;
    this.startBoostHeat = 0;
    this.startStalled = false;
    this.currentItem = null;
    this.rouletteTimer = 0;
    this.rouletteDisplayItem = null;
    this.pendingItem = null;
    this.trailingItem = null;
    this.incomingWarning = 'none';

    this.remoteHasSnapshot = false;
    this.remoteBuffer = [];
    this.remoteLastSeq = 0;
    this.remoteClockOffsetMs = 0;
    this.remoteClockInit = false;
    this.remoteJitterMs = 14;
    this.remoteLastUpdatePerf = 0;
    this.remoteViaP2p = false;
    this.yawRate = 0;
    this.syncVisualTransform(0.016, 0);
  }

  public getNetworkSnapshot(): LocalKartTelemetry {
    const isHit = this.hitSpinTimer > 0 || this.hitLaunchTimer > 0;
    const isBoosting = this.boostTimer > 0 || this.invincibleTimer > 0;
    let expr: ExpressionType = 'normal';
    if (this.finished && this.rank <= 3) expr = 'win';
    else if (isHit) expr = 'hit';
    else if (this.tauntTimer > 0) expr = 'taunt';
    else if (isBoosting || this.didTrick) expr = 'boost';
    else if (this.driftDir !== 0) expr = 'drift';

    return {
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      heading: this.heading,
      yawRate: this.yawRate,
      speed: this.speed,
      steer: this.smoothSteer,
      driftDir: this.driftDir,
      driftLevel: this.driftLevel,
      isBoosting,
      isInvincible: this.invincibleTimer > 0,
      isHit,
      isTaunting: this.tauntTimer > 0,
      lap: this.lap,
      progress: this.raceProgress,
      finished: this.finished,
      finishTime: this.finishTime,
      bestLapTime: this.bestLapTime,
      expr,
    };
  }

  public applyRemoteSnapshot(snap: RemoteKartSnapshot): void {
    // Discard stale out-of-order UDP packets or duplicates when both P2P & MQTT overlap briefly
    if (snap.seq > 0 && snap.seq <= this.remoteLastSeq) return;
    if (snap.seq > 0) this.remoteLastSeq = snap.seq;

    this.remoteViaP2p = snap.viaP2p;
    this.remoteLastUpdatePerf = snap.receivedAt;
    this.remoteExpr = snap.expr;

    // Asymmetric remote clock offset tracking + arrival jitter EWMA!
    const observedOffset = snap.receivedAt - snap.sentAt;
    if (!this.remoteClockInit) {
      this.remoteClockOffsetMs = observedOffset;
      this.remoteClockInit = true;
    } else {
      const delta = observedOffset - this.remoteClockOffsetMs;
      this.remoteJitterMs = this.remoteJitterMs * 0.84 + Math.min(130, Math.abs(delta)) * 0.16;
      // Converge faster toward lower-latency arrivals (true min RTT) and gently track positive drift
      this.remoteClockOffsetMs += delta < 0 ? delta * 0.28 : delta * 0.04;
    }

    // Push into ordered snapshot ring buffer (max 18 snapshots)
    if (
      this.remoteBuffer.length === 0 ||
      snap.sentAt >= this.remoteBuffer[this.remoteBuffer.length - 1].sentAt
    ) {
      this.remoteBuffer.push(snap);
    } else {
      let idx = this.remoteBuffer.length - 1;
      while (idx > 0 && this.remoteBuffer[idx - 1].sentAt > snap.sentAt) idx--;
      this.remoteBuffer.splice(idx, 0, snap);
    }
    if (this.remoteBuffer.length > 18) {
      this.remoteBuffer.splice(0, this.remoteBuffer.length - 18);
    }

    this.driftDir = snap.driftDir;
    this.driftLevel = snap.driftLevel;
    this.boostTimer = snap.isBoosting ? 0.3 : 0;
    this.invincibleTimer = snap.isInvincible ? 0.4 : 0;
    this.hitSpinTimer = snap.isHit ? 0.3 : 0;
    if (snap.isTaunting && this.tauntTimer <= 0) {
      this.tauntTimer = 0.4;
    }
    this.lap = snap.lap;
    this.raceProgress = snap.progress;
    this.finished = snap.finished;
    if (snap.finishTime > 0) this.finishTime = snap.finishTime;
    if (Number.isFinite(snap.bestLapTime)) this.bestLapTime = snap.bestLapTime;

    if (!this.remoteHasSnapshot) {
      this.remoteHasSnapshot = true;
      this.position.set(snap.x, snap.y, snap.z);
      this.heading = snap.heading;
      this.speed = snap.speed;
    }
  }

  public triggerRemoteTauntVisual(text: string, particles: ParticleSystem): void {
    this.tauntTimer = this.tauntDuration;
    this.visual.showComicBubble(text, this.config.uiColor, 1.55);
    particles.emitTauntSparkles(
      this.position.clone().add(new THREE.Vector3(0, 1.6, 0)),
      this.config.uiColor
    );
  }

  public isRemoteStale(nowPerfMs: number, maxAgeMs = 1500): boolean {
    return !this.remoteHasSnapshot || nowPerfMs - this.remoteLastUpdatePerf > maxAgeMs;
  }

  public stepRemoteInterpolation(
    dt: number,
    elapsed: number,
    spline: TrackSpline,
    particles: ParticleSystem
  ): void {
    if (this.tauntTimer > 0) this.tauntTimer = Math.max(0, this.tauntTimer - dt);
    if (this.hitSpinTimer > 0) {
      this.hitSpinTimer = Math.max(0, this.hitSpinTimer - dt);
      this.hitSpinAngle += dt * 13.5;
    } else {
      this.hitSpinAngle *= Math.exp(-dt * 14);
    }
    this.visual.updateBubble(dt);

    if (this.remoteBuffer.length === 0) {
      this.syncVisualTransform(dt, elapsed);
      return;
    }

    // Adaptive jitter buffer: ~55-75ms over WebRTC UDP P2P, ~95-140ms over MQTT TCP fallback!
    const baseDelay = this.remoteViaP2p ? 52 : 94;
    const maxDelay = this.remoteViaP2p ? 130 : 195;
    const interpDelayMs = THREE.MathUtils.clamp(
      baseDelay + this.remoteJitterMs * 1.45,
      baseDelay,
      maxDelay
    );
    const renderRemoteTime = performance.now() - this.remoteClockOffsetMs - interpDelayMs;

    // Trim consumed snapshots while keeping at least 2 entries for active bracket
    while (this.remoteBuffer.length > 2 && this.remoteBuffer[1].sentAt <= renderRemoteTime) {
      this.remoteBuffer.shift();
    }

    let targetX = this.position.x;
    let targetY = this.position.y;
    let targetZ = this.position.z;
    let targetHeading = this.heading;
    let targetSpeed = this.speed;
    let targetSteer = this.smoothSteer;

    const first = this.remoteBuffer[0];
    const last = this.remoteBuffer[this.remoteBuffer.length - 1];

    if (renderRemoteTime <= first.sentAt) {
      targetX = first.x;
      targetY = first.y;
      targetZ = first.z;
      targetHeading = first.heading;
      targetSpeed = first.speed;
      targetSteer = first.steer;
    } else if (renderRemoteTime >= last.sentAt) {
      // Curved arc extrapolation using sender yawRate (zero sudden braking or corner overshoot!)
      const extraSec = THREE.MathUtils.clamp((renderRemoteTime - last.sentAt) / 1000, 0, 0.42);
      const speedDecay = extraSec > 0.2 ? Math.exp(-(extraSec - 0.2) * 2.2) : 1.0;
      const effSpeed = last.speed * speedDecay;
      const midHeading = last.heading + last.yawRate * extraSec * 0.38;
      targetHeading = last.heading + last.yawRate * extraSec * 0.72;
      targetX = last.x + Math.sin(midHeading) * effSpeed * extraSec;
      targetY = last.y;
      targetZ = last.z + Math.cos(midHeading) * effSpeed * extraSec;
      targetSpeed = effSpeed;
      targetSteer = last.steer;
    } else {
      // Exact bracket [A, B] -> C1-continuous Cubic Hermite Spline interpolation!
      let a = first;
      let b = last;
      for (let i = 0; i < this.remoteBuffer.length - 1; i++) {
        if (
          this.remoteBuffer[i].sentAt <= renderRemoteTime &&
          this.remoteBuffer[i + 1].sentAt >= renderRemoteTime
        ) {
          a = this.remoteBuffer[i];
          b = this.remoteBuffer[i + 1];
          break;
        }
      }

      const spanMs = Math.max(1, b.sentAt - a.sentAt);
      const spanSec = THREE.MathUtils.clamp(spanMs / 1000, 0.001, 0.45);
      const u = THREE.MathUtils.clamp((renderRemoteTime - a.sentAt) / spanMs, 0, 1);
      const u2 = u * u;
      const u3 = u2 * u;

      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;

      const vAx = Math.sin(a.heading) * a.speed * spanSec;
      const vAz = Math.cos(a.heading) * a.speed * spanSec;
      const vBx = Math.sin(b.heading) * b.speed * spanSec;
      const vBz = Math.cos(b.heading) * b.speed * spanSec;

      targetX = h00 * a.x + h10 * vAx + h01 * b.x + h11 * vBx;
      targetZ = h00 * a.z + h10 * vAz + h01 * b.z + h11 * vBz;
      targetY = THREE.MathUtils.lerp(a.y, b.y, u);
      targetHeading = a.heading + this.wrapAngle(b.heading - a.heading) * u;
      targetSpeed = THREE.MathUtils.lerp(a.speed, b.speed, u);
      targetSteer = THREE.MathUtils.lerp(a.steer, b.steer, u);
    }

    const distSq =
      (targetX - this.position.x) * (targetX - this.position.x) +
      (targetZ - this.position.z) * (targetZ - this.position.z);

    if (distSq > 28 * 28) {
      // Clean snap on respawn/rescue teleport
      this.position.set(targetX, targetY, targetZ);
      this.heading = targetHeading;
    } else {
      // Ultra-tight visual spring blends extrapolation-to-interpolation seamlessly with zero jitter!
      const posAlpha = 1 - Math.exp(-dt * 26);
      this.position.x += (targetX - this.position.x) * posAlpha;
      this.position.y += (targetY - this.position.y) * posAlpha;
      this.position.z += (targetZ - this.position.z) * posAlpha;
      this.heading += this.wrapAngle(targetHeading - this.heading) * (1 - Math.exp(-dt * 26));
    }

    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-dt * 18));
    this.smoothSteer += (targetSteer - this.smoothSteer) * (1 - Math.exp(-dt * 16));
    this.forward.set(Math.sin(this.heading), 0, Math.cos(this.heading));

    const proj = spline.projectPoint(this.position, this.splineIndex);
    this.splineIndex = proj.sampleIndex;
    this.trackT = proj.t;
    this.lateralOffset = proj.lateralOffset;
    this.isGrounded = this.position.y <= proj.surfacePos.y + 0.45;
    this.up.lerp(this.isGrounded ? proj.up : new THREE.Vector3(0, 1, 0), 1 - Math.exp(-dt * 12)).normalize();

    const targetDriftAngle = this.driftDir !== 0 ? -this.driftDir * 0.42 : 0;
    this.driftVisualAngle += (targetDriftAngle - this.driftVisualAngle) * (1 - Math.exp(-dt * 10));
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 14, 0.15, 1.0);
    const targetRoll =
      this.driftDir !== 0
        ? this.driftDir * 0.14 - this.smoothSteer * 0.05
        : -this.smoothSteer * 0.09 * speedFactor;
    this.smoothRoll += (targetRoll - this.smoothRoll) * (1 - Math.exp(-dt * 10));
    this.smoothPitch += (0 - this.smoothPitch) * (1 - Math.exp(-dt * 10));

    this.emitKartParticles(dt, elapsed, this.boostTimer > 0 || this.invincibleTimer > 0, this.invincibleTimer > 0, particles);
    this.visual.character.setExpression(this.remoteExpr);
    this.syncVisualTransform(dt, elapsed);
  }

  public updateCountdownRev(
    input: InputState,
    countdownRemaining: number, // 3.0 down to 0.0
    dt: number,
    elapsed: number,
    particles: ParticleSystem
  ): void {
    // Rocket Start window: revving from "2" (~2.0s remaining) down to 0 builds perfect sweet spot [0.42..0.88]
    if (input.forward) {
      if (countdownRemaining <= 2.35) {
        this.startBoostHeat += dt * 0.56;
      } else {
        // Holding way too early (during "3") overheats rapidly!
        this.startBoostHeat += dt * 0.5;
      }

      // Cute revving vibration & exhaust puffs
      this.visual.chassisGroup.position.y = Math.abs(Math.sin(elapsed * 32)) * 0.06;
      this.exhaustEmitAcc += dt;
      if (this.exhaustEmitAcc > 0.07) {
        this.exhaustEmitAcc = 0;
        const back = this.forward.clone().negate();
        for (const ep of this.visual.exhaustPoints) {
          ep.getWorldPosition(this.tmpWorldPos);
          if (this.startBoostHeat > 0.98) {
            particles.emitExhaustSmoke(this.tmpWorldPos, back, true);
          } else if (this.startBoostHeat > 0.42) {
            particles.emitExhaustFlame(this.tmpWorldPos, back, '#5EF2FF');
          } else {
            particles.emitExhaustSmoke(this.tmpWorldPos, back, false);
          }
        }
      }
      this.visual.character.setExpression(this.startBoostHeat > 0.42 ? 'drift' : 'normal');
    } else {
      this.startBoostHeat = Math.max(0, this.startBoostHeat - dt * 0.5);
      this.visual.chassisGroup.position.y = 0;
      this.visual.character.setExpression('normal');
    }

    this.visual.character.updateAnimation({
      dt,
      elapsed,
      steerAngle: 0,
      speedRatio: input.forward ? 0.3 : 0,
      isAirborne: false,
      isCheering: false,
      isHit: false,
    });
  }

  public resolveRocketStart(events: KartEvents): void {
    if (this.startBoostHeat >= 0.4 && this.startBoostHeat <= 0.96) {
      // Perfect Rocket Start!
      this.applyBoost(1.38, 17.5, '火箭起步!!', 'rocket', events);
    } else if (this.startBoostHeat > 0.96) {
      // Overheated engine stall!
      this.stallTimer = 0.85;
      this.startStalled = true;
      this.boostFlashText = '引擎过热!';
      this.boostFlashTimer = 0.9;
      events.onEngineStall?.(this);
    } else if (this.startBoostHeat >= 0.18) {
      // Mild good start
      this.applyBoost(0.65, 9.5, '起步加速!', 'mini', events);
    }
    this.startBoostHeat = 0;
  }

  public applyBoost(
    duration: number,
    bonusSpeed: number,
    label: string | null,
    kind: 'mini' | 'super' | 'ultra' | 'pad' | 'pudding' | 'trick' | 'rocket',
    events?: KartEvents
  ): void {
    this.boostTimer = Math.max(this.boostTimer, duration);
    this.boostSpeedBonus = Math.max(this.boostSpeedBonus, bonusSpeed);
    const targetSpeed = this.config.physics.maxSpeed + bonusSpeed;
    this.speed = Math.max(this.speed, targetSpeed * 0.94);
    if (label) {
      this.boostFlashText = label;
      this.boostFlashTimer = 1.05;
    }
    events?.onBoostStart?.(this, kind);
  }

  public triggerInvincibleStar(duration = 6.5): void {
    this.invincibleTimer = duration;
    this.hitSpinTimer = 0;
    this.hitLaunchTimer = 0;
    this.stallTimer = 0;
    this.boostFlashText = '无敌星冲刺!!';
    this.boostFlashTimer = 1.4;
  }

  public applyHit(kind: 'spin' | 'launch', events?: KartEvents): boolean {
    if (this.invincibleTimer > 0 || this.invulnBlinkTimer > 0 || this.rescueTimer > 0) {
      return false;
    }
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftLevel = 0;
    this.boostTimer = 0;
    this.boostSpeedBonus = 0;

    if (kind === 'launch') {
      this.hitLaunchTimer = 1.35;
      this.verticalVelocity = 11.5;
      this.isGrounded = false;
      this.speed *= 0.22;
    } else {
      this.hitSpinTimer = 1.05;
      this.speed *= 0.35;
    }
    this.invulnBlinkTimer = 2.0;
    events?.onHit?.(this, kind);
    return true;
  }

  public update(
    dt: number,
    elapsed: number,
    raceTime: number,
    input: InputState,
    spline: TrackSpline,
    particles: ParticleSystem,
    events: KartEvents,
    speedMultiplier = 1.0,
    allKarts?: KartController[]
  ): void {
    this.padCooldown = Math.max(0, this.padCooldown - dt);
    this.wallBumpCooldown = Math.max(0, this.wallBumpCooldown - dt);
    this.lastRampLipCooldown = Math.max(0, this.lastRampLipCooldown - dt);
    if (this.invulnBlinkTimer > 0) this.invulnBlinkTimer = Math.max(0, this.invulnBlinkTimer - dt);
    if (this.invincibleTimer > 0) this.invincibleTimer = Math.max(0, this.invincibleTimer - dt);
    if (this.tauntTimer > 0) this.tauntTimer = Math.max(0, this.tauntTimer - dt);
    if (this.tauntCooldown > 0) this.tauntCooldown = Math.max(0, this.tauntCooldown - dt);
    this.visual.updateBubble(dt);
    if (this.boostFlashTimer > 0) {
      this.boostFlashTimer = Math.max(0, this.boostFlashTimer - dt);
      if (this.boostFlashTimer <= 0) this.boostFlashText = null;
    }

    // Handle active out-of-bounds cloud rescue sequence
    if (this.rescueTimer > 0) {
      this.updateRescue(dt, elapsed);
      return;
    }

    // Handle hit spin / launch / stall countdowns
    const incapacitated = this.hitSpinTimer > 0 || this.hitLaunchTimer > 0 || this.stallTimer > 0;
    if (this.hitSpinTimer > 0) {
      this.hitSpinTimer = Math.max(0, this.hitSpinTimer - dt);
      this.hitSpinAngle += dt * 13.5;
    }
    if (this.hitLaunchTimer > 0) {
      this.hitLaunchTimer = Math.max(0, this.hitLaunchTimer - dt);
      this.hitSpinAngle += dt * 15.0;
    }
    if (this.stallTimer > 0) {
      this.stallTimer = Math.max(0, this.stallTimer - dt);
      this.exhaustEmitAcc += dt;
      if (this.exhaustEmitAcc > 0.08) {
        this.exhaustEmitAcc = 0;
        const back = this.forward.clone().negate();
        for (const ep of this.visual.exhaustPoints) {
          ep.getWorldPosition(this.tmpWorldPos);
          particles.emitExhaustSmoke(this.tmpWorldPos, back, true);
        }
      }
    }
    if (!incapacitated) {
      this.hitSpinAngle *= Math.exp(-dt * 14);
      this.startStalled = false;
    }

    // Active boost timers
    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
      if (this.boostTimer <= 0) this.boostSpeedBonus = 0;
    }

    const phys = this.config.physics;
    const isStar = this.invincibleTimer > 0;
    const isBoosting = this.boostTimer > 0 || isStar;

    // Steer input: +1 left (CCW in Y-up), -1 right (CW in Y-up); supports smooth analog touch steering!
    const digitalSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const steerInput =
      input.steerAxis !== undefined && Math.abs(input.steerAxis) > 0.02
        ? THREE.MathUtils.clamp(input.steerAxis, -1, 1)
        : digitalSteer;

    // Trigger Cute Character Taunt (C / F) with playful proximity & airborne style bonus!
    if (!incapacitated && input.tauntJustPressed && this.tauntCooldown <= 0) {
      this.tauntTimer = this.tauntDuration;
      this.tauntCooldown = this.tauntMaxCooldown;
      this.visual.showComicBubble(this.config.tauntText, this.config.uiColor, 1.55);
      particles.emitTauntSparkles(
        this.position.clone().add(new THREE.Vector3(0, 1.6, 0)),
        this.config.uiColor
      );

      let nearbyRival = false;
      if (allKarts) {
        const reactions = ['💢', '❓', '💦', '⁉️'];
        for (const other of allKarts) {
          if (other.id === this.id || other.rescueTimer > 0) continue;
          if (other.position.distanceToSquared(this.position) <= 13 * 13) {
            nearbyRival = true;
            const react = reactions[Math.floor(Math.random() * reactions.length)];
            other.visual.showComicBubble(react, '#F06A78', 1.15);
          }
        }
      }

      const styleBonus = nearbyRival || !this.isGrounded || isBoosting;
      if (styleBonus) {
        this.applyBoost(0.55, 7.5, this.isPlayer ? '挑衅成功!! +加速' : null, 'mini', events);
      }
      events.onTaunt?.(this, styleBonus);
    }

    // Trigger Hop / Drift / Jump Trick!
    if (!incapacitated && input.driftJustPressed) {
      if (!this.isGrounded && this.canTrick && !this.didTrick) {
        // Mid-air Jump Trick!
        this.didTrick = true;
        this.canTrick = false;
        this.trickSpinProgress = 0.001;
        this.boostFlashText = '空中特技!!';
        this.boostFlashTimer = 0.9;
        particles.emitStarBurst(this.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 18);
        events.onTrick?.(this);
      } else if (this.isGrounded && this.hopTimer <= 0 && this.driftDir === 0) {
        // Signature Mario Kart Hop!
        this.hopTimer = 0.2;
        this.wantDriftOnLand = true;
        events.onHop?.(this);
      }
    }

    // Update hop arc
    if (this.hopTimer > 0) {
      this.hopTimer = Math.max(0, this.hopTimer - dt);
      const p = 1 - this.hopTimer / 0.2;
      this.hopHeight = Math.sin(p * Math.PI) * 0.56;
      if (this.hopTimer <= 0) {
        this.hopHeight = 0;
        if (
          this.wantDriftOnLand &&
          input.drift &&
          this.speed > phys.maxSpeed * 0.42 &&
          Math.abs(steerInput) > 0.14 &&
          !incapacitated
        ) {
          this.driftDir = steerInput > 0 ? -1 : 1; // -1 left drift, +1 right drift
          this.driftCharge = 0;
          this.driftLevel = 0;
        }
        this.wantDriftOnLand = false;
      }
    }

    // Maintain or release Drift + 3-tier Mini-Turbo!
    if (this.driftDir !== 0) {
      if (!input.drift || this.speed < phys.maxSpeed * 0.34 || incapacitated) {
        // Release drift -> fire earned Mini-Turbo!
        if (!incapacitated && this.driftLevel > 0) {
          if (this.driftLevel === 1) {
            this.applyBoost(0.85, 11.5, 'MINI TURBO!', 'mini', events);
          } else if (this.driftLevel === 2) {
            this.applyBoost(1.45, 15.5, 'SUPER TURBO!!', 'super', events);
          } else {
            this.applyBoost(2.2, 19.5, 'ULTRA TURBO!!!', 'ultra', events);
          }
        }
        this.driftDir = 0;
        this.driftCharge = 0;
        this.driftLevel = 0;
      } else {
        // Charge drift faster when leaning into the corner!
        const leaningIntoTurn =
          (this.driftDir === -1 && steerInput > 0.18) || (this.driftDir === 1 && steerInput < -0.18);
        const chargeMult = leaningIntoTurn ? 1.38 : Math.abs(steerInput) < 0.15 ? 1.0 : 0.75;
        this.driftCharge += dt * phys.driftChargeRate * chargeMult;

        const prevLevel = this.driftLevel;
        if (this.driftCharge >= 2.55) this.driftLevel = 3;
        else if (this.driftCharge >= 1.52) this.driftLevel = 2;
        else if (this.driftCharge >= 0.7) this.driftLevel = 1;

        if (this.driftLevel > prevLevel && this.driftLevel > 0) {
          events.onDriftTierUp?.(this, this.driftLevel as 1 | 2 | 3);
          particles.emitDriftTierFlash(this.position.clone().add(new THREE.Vector3(0, 0.5, 0)), this.driftLevel as 1 | 2 | 3);
        }
      }
    }

    // Compute steering turn rate & track smooth yawRate for curved multiplayer interpolation!
    const prevHeading = this.heading;
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 14, 0.15, 1.0);
    const reverseSign = this.speed < -0.5 ? -1 : 1;

    if (!incapacitated) {
      const sens = THREE.MathUtils.clamp(this.steerSensitivity, 0.5, 1.8);
      if (this.driftDir !== 0) {
        // Mario Kart drift steering: baseline turn in drift direction, widened or tightened smoothly by steerInput
        const baseDriftTurn = -this.driftDir * phys.turnSpeed * 0.72 * phys.driftTurnBonus;
        const driftSens = THREE.MathUtils.lerp(1.0, sens, 0.85);
        const modTurn = steerInput * phys.turnSpeed * 0.58 * phys.driftTurnBonus * driftSens;
        this.heading += (baseDriftTurn + modTurn) * speedFactor * dt;
      } else {
        this.heading += steerInput * phys.turnSpeed * sens * speedFactor * reverseSign * dt;
      }
    }
    const instYawRate = this.wrapAngle(this.heading - prevHeading) / Math.max(0.001, dt);
    this.yawRate += (instYawRate - this.yawRate) * (1 - Math.exp(-dt * 14));

    // Compute acceleration & target max speed
    let topSpeed = phys.maxSpeed * speedMultiplier;
    if (isStar) topSpeed += 13.5;
    if (this.boostTimer > 0) topSpeed += this.boostSpeedBonus;
    if (this.offRoad && !isBoosting) {
      topSpeed *= 0.62;
    }

    if (!incapacitated) {
      if (input.forward || isBoosting) {
        const accel = phys.acceleration * (isBoosting ? 1.85 : 1.0);
        if (this.speed < topSpeed) {
          this.speed = Math.min(topSpeed, this.speed + accel * dt);
        } else {
          // Smooth decay down to topSpeed after boost ends
          this.speed += (topSpeed - this.speed) * (1 - Math.exp(-dt * 3.8));
        }
      } else if (input.backward) {
        if (this.speed > 0) {
          this.speed = Math.max(0, this.speed - 44 * dt);
        } else {
          this.speed = Math.max(-14, this.speed - 18 * dt);
        }
      } else {
        // Natural rolling resistance
        const drag = this.offRoad ? 24 : 13;
        if (Math.abs(this.speed) < drag * dt) this.speed = 0;
        else this.speed -= Math.sign(this.speed) * drag * dt;
      }
    } else {
      // Decelerate during hit/stall
      this.speed *= Math.exp(-dt * 3.2);
    }

    // Advance horizontal movement
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    this.position.x += fx * this.speed * dt;
    this.position.z += fz * this.speed * dt;

    // Project onto 3D spline surface (using local hint so bridges never cross-snap!)
    const proj = spline.projectPoint(this.position, this.splineIndex);
    this.splineIndex = proj.sampleIndex;
    this.trackT = proj.t;
    this.lateralOffset = proj.lateralOffset;

    // Query jump ramps & boost pads
    const rampInfo = spline.queryJumpRamp(proj.t, proj.lateralOffset);
    const surfaceY = proj.surfacePos.y + (rampInfo.onRamp ? rampInfo.extraHeight : 0);

    // Check launch off jump ramp lip!
    if (
      (rampInfo.atLaunchLip || (this.wasOnRamp && !rampInfo.onRamp)) &&
      this.isGrounded &&
      this.speed > 18 &&
      this.lastRampLipCooldown <= 0
    ) {
      this.verticalVelocity = 11.2 + Math.min(4.5, this.speed * 0.11);
      this.isGrounded = false;
      this.canTrick = true;
      this.didTrick = false;
      this.lastRampLipCooldown = 0.8;
      // Auto-trigger trick if player was holding Space/Shift at lip!
      if (input.drift) {
        this.didTrick = true;
        this.canTrick = false;
        this.trickSpinProgress = 0.001;
        this.boostFlashText = '空中特技!!';
        this.boostFlashTimer = 0.9;
        particles.emitStarBurst(this.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 18);
        events.onTrick?.(this);
      }
    }
    this.wasOnRamp = rampInfo.onRamp;

    // Vertical physics & landing
    const isNight = spline.config.theme === 'night_rainbow';
    const maxSafeEdge = isNight
      ? proj.halfWidth + 1.15
      : proj.halfWidth + 1.3 + spline.config.grassBufferWidth;
    const overVoid = !proj.hasRail && Math.abs(proj.lateralOffset) > maxSafeEdge + 0.6;

    if (!this.isGrounded || overVoid) {
      this.isGrounded = false;
      this.airTime += dt;
      this.verticalVelocity -= 28.5 * dt;
      this.position.y += this.verticalVelocity * dt;

      // Advance trick 360 spin
      if (this.trickSpinProgress > 0 && this.trickSpinProgress < 1) {
        this.trickSpinProgress = Math.min(1, this.trickSpinProgress + dt * 2.1);
      }

      if (!overVoid && this.position.y <= surfaceY + 0.06 && this.verticalVelocity <= 0) {
        this.position.y = surfaceY;
        this.verticalVelocity = 0;
        this.isGrounded = true;
        this.airTime = 0;
        this.canTrick = false;
        this.trickSpinProgress = 0;

        // Reward Trick landing boost!
        if (this.didTrick) {
          this.didTrick = false;
          this.applyBoost(0.95, 13.0, '特技落地加速!', 'trick', events);
        }
      }
    } else {
      // Smooth hug to road elevation
      this.position.y += (surfaceY - this.position.y) * (1 - Math.exp(-dt * 24));
      this.airTime = 0;
    }

    // Soft guardrail bounce OR trigger out-of-bounds rescue!
    const railBound = isNight
      ? proj.halfWidth + 0.6
      : proj.style === 'bridge'
        ? proj.halfWidth + 0.45
        : proj.halfWidth + 4.8;

    if (proj.hasRail && Math.abs(proj.lateralOffset) > railBound) {
      const sign = Math.sign(proj.lateralOffset);
      const clampedLat = sign * railBound;
      const clampedWorld = proj.surfacePos
        .clone()
        .addScaledVector(proj.right, clampedLat - proj.lateralOffset);
      this.position.x = clampedWorld.x;
      this.position.z = clampedWorld.z;
      this.lateralOffset = clampedLat;

      // Keep 84% speed & nudge heading gently back toward track tangent — zero wall-stick!
      this.speed *= 0.86;
      const trackHeading = Math.atan2(proj.tangent.x, proj.tangent.z);
      const diff = this.wrapAngle(trackHeading - this.heading);
      this.heading += diff * 0.28;
      // Nudge inward slightly
      this.position.addScaledVector(proj.right, -sign * 0.35);

      if (this.wallBumpCooldown <= 0 && this.speed > 10) {
        this.wallBumpCooldown = 0.35;
        events.onWallBump?.(this);
      }
    } else if (
      (!proj.hasRail && this.position.y < surfaceY - 7.5) ||
      Math.abs(proj.lateralOffset) > maxSafeEdge + 4.5
    ) {
      this.startRescue(spline, events);
      return;
    }

    // Off-road grass detection (day meadow only)
    this.offRoad =
      !isNight &&
      proj.style !== 'bridge' &&
      this.isGrounded &&
      Math.abs(this.lateralOffset) > proj.halfWidth + 1.35;

    // Boost Pad trigger
    if (this.isGrounded && this.padCooldown <= 0) {
      const pad = spline.getBoostPadAt(proj.t, proj.lateralOffset);
      if (pad) {
        this.padCooldown = 0.7;
        this.applyBoost(1.15, 16.0, '彩虹加速!!', 'pad', events);
      }
    }

    // Align smoothed forward & up vectors to road slope/bank
    this.forward.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const desiredUp = this.isGrounded ? proj.up : new THREE.Vector3(0, 1, 0);
    this.up.lerp(desiredUp, 1 - Math.exp(-dt * 12)).normalize();

    // Update checkpoint & strict lap counting (prevents reverse-lap cheating!)
    this.updateLapProgress(proj.t, proj.tangent, raceTime, spline.config.laps, events);

    // Emit delicious Mario Kart juice particles!
    this.emitKartParticles(dt, elapsed, isBoosting, isStar, particles);

    // Update smooth visuals & character expression
    this.smoothSteer += (steerInput - this.smoothSteer) * (1 - Math.exp(-dt * 12));
    const targetDriftAngle = this.driftDir !== 0 ? -this.driftDir * 0.42 : 0;
    this.driftVisualAngle += (targetDriftAngle - this.driftVisualAngle) * (1 - Math.exp(-dt * 10));

    const targetRoll =
      this.driftDir !== 0
        ? this.driftDir * 0.14 - steerInput * 0.05
        : -this.smoothSteer * 0.09 * speedFactor;
    this.smoothRoll += (targetRoll - this.smoothRoll) * (1 - Math.exp(-dt * 10));

    const targetPitch = rampInfo.onRamp
      ? -rampInfo.slopeAngle
      : !this.isGrounded
        ? THREE.MathUtils.clamp(-this.verticalVelocity * 0.025, -0.35, 0.28)
        : isBoosting
          ? -0.05
          : 0;
    this.smoothPitch += (targetPitch - this.smoothPitch) * (1 - Math.exp(-dt * 10));

    // Character expression selection (including Taunt!)
    let expr: ExpressionType = 'normal';
    if (this.finished && this.rank <= 3) expr = 'win';
    else if (incapacitated) expr = 'hit';
    else if (this.tauntTimer > 0) expr = 'taunt';
    else if (isBoosting || this.didTrick) expr = 'boost';
    else if (this.driftDir !== 0) expr = 'drift';
    this.visual.character.setExpression(expr);

    this.syncVisualTransform(dt, elapsed);
  }

  private startRescue(spline: TrackSpline, events: KartEvents): void {
    this.rescueTimer = 1.2;
    this.rescueStartPos.copy(this.position);

    // Recover slightly behind current spot in the center of the road
    const safeT = (((this.trackT - 0.01) % 1) + 1) % 1;
    const frame = spline.getInterpolatedFrame(safeT);
    this.rescueTargetPos.copy(frame.position).addScaledVector(frame.up, 0.2);
    this.rescueTargetHeading = Math.atan2(frame.tangent.x, frame.tangent.z);

    this.speed = 0;
    this.verticalVelocity = 0;
    this.driftDir = 0;
    this.driftLevel = 0;
    this.driftCharge = 0;
    this.boostTimer = 0;
    this.visual.rescueCloudGroup.visible = true;
    this.visual.character.setExpression('hit');
    events.onRescue?.(this);
  }

  private updateRescue(dt: number, elapsed: number): void {
    this.rescueTimer = Math.max(0, this.rescueTimer - dt);
    const p = 1 - this.rescueTimer / 1.2;
    const ease = p * p * (3 - 2 * p);

    this.position.lerpVectors(this.rescueStartPos, this.rescueTargetPos, ease);
    this.position.y += Math.sin(p * Math.PI) * 5.2;
    const diff = this.wrapAngle(this.rescueTargetHeading - this.heading);
    this.heading += diff * dt * 8;
    this.forward.set(Math.sin(this.heading), 0, Math.cos(this.heading));

    if (this.rescueTimer <= 0) {
      this.position.copy(this.rescueTargetPos);
      this.heading = this.rescueTargetHeading;
      this.isGrounded = true;
      this.invulnBlinkTimer = 1.6;
      this.visual.rescueCloudGroup.visible = false;
    }

    this.syncVisualTransform(dt, elapsed);
  }

  private updateLapProgress(
    t: number,
    trackTangent: THREE.Vector3,
    raceTime: number,
    totalLaps: number,
    events: KartEvents
  ): void {
    // Check wrong-way driving
    const align = this.forward.x * trackTangent.x + this.forward.z * trackTangent.z;
    this.wrongWay = align < -0.35 && this.speed > 4;

    const sector = Math.min(CHECKPOINT_COUNT - 1, Math.floor(t * CHECKPOINT_COUNT));

    // Only advance checkpoints forward (allow skipping at most 1 sector)
    if (sector > this.maxCheckpointPassed && sector <= this.maxCheckpointPassed + 2) {
      this.maxCheckpointPassed = sector;
    }

    // Finish line crossing: came from last sector (>= 4) into sector 0!
    if (this.maxCheckpointPassed >= CHECKPOINT_COUNT - 2 && sector === 0 && t < 0.16) {
      const lapTime = Math.max(1, raceTime - this.lapStartTime);
      if (lapTime < this.bestLapTime) this.bestLapTime = lapTime;
      this.lapStartTime = raceTime;

      this.maxCheckpointPassed = 0;
      if (!this.finished) {
        if (this.lap >= totalLaps) {
          this.finished = true;
          this.finishTime = raceTime;
          this.lap = totalLaps;
          events.onFinishRace?.(this);
        } else {
          this.lap += 1;
          events.onLapComplete?.(this, this.lap, lapTime);
        }
      }
    }

    // Monotonic progress metric for clean live rankings
    if (this.finished) {
      this.raceProgress = totalLaps + 2 - this.finishTime * 0.0001;
    } else if (this.lap === 1 && this.maxCheckpointPassed === 0 && t > 0.85) {
      // Still behind starting line right after launch
      this.raceProgress = t - 1.0;
    } else {
      // Clamp progress within passed checkpoints so reverse-crossing start line never fakes 1st place
      const effectiveT = this.maxCheckpointPassed === 0 && t > 0.7 ? t - 1.0 : t;
      this.raceProgress = (this.lap - 1) + effectiveT;
    }
  }

  private emitKartParticles(
    dt: number,
    elapsed: number,
    isBoosting: boolean,
    isStar: boolean,
    particles: ParticleSystem
  ): void {
    this.tmpBackDir.copy(this.forward).negate();

    // 3-tier Drift Sparks behind rear tires!
    if (this.driftDir !== 0 && this.driftLevel > 0 && this.isGrounded) {
      this.sparkEmitAcc += dt;
      if (this.sparkEmitAcc >= 0.028) {
        this.sparkEmitAcc = 0;
        for (const pt of this.visual.rearWheelSparkPoints) {
          pt.getWorldPosition(this.tmpWorldPos);
          particles.emitDriftSpark(this.tmpWorldPos, this.tmpBackDir, this.driftLevel as 1 | 2 | 3);
        }
      }
    }

    // Exhaust flames on boost / soft smoke on normal acceleration / grass splashes off-road
    this.exhaustEmitAcc += dt;
    if (this.exhaustEmitAcc >= (isBoosting ? 0.026 : 0.08)) {
      this.exhaustEmitAcc = 0;
      if (isBoosting) {
        const flameCol = this.driftLevel === 3 ? '#FF5AF0' : isStar ? '#FFE44D' : '#55EEFF';
        for (const ep of this.visual.exhaustPoints) {
          ep.getWorldPosition(this.tmpWorldPos);
          particles.emitExhaustFlame(this.tmpWorldPos, this.tmpBackDir, flameCol);
        }
      } else if (this.speed > 14 && this.isGrounded) {
        this.visual.exhaustPoints[0].getWorldPosition(this.tmpWorldPos);
        particles.emitExhaustSmoke(this.tmpWorldPos, this.tmpBackDir, false);
      }

      if (this.offRoad && this.speed > 6) {
        for (const pt of this.visual.rearWheelSparkPoints) {
          pt.getWorldPosition(this.tmpWorldPos);
          particles.emitGrassSplash(this.tmpWorldPos, this.tmpBackDir);
        }
      }
    }

    // Invincible Star rainbow trail!
    if (isStar) {
      particles.emitRainbowTrail(this.position, elapsed);
    }
  }

  private syncVisualTransform(dt: number, elapsed: number): void {
    this.visual.root.position.copy(this.position);

    // Orient root along kart heading & road normal
    const right = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
    const orthoForward = new THREE.Vector3().crossVectors(right, this.up).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(right, this.up, orthoForward);
    this.visual.root.quaternion.setFromRotationMatrix(rotMat);

    // Apply hop height, drift yaw slip, cornering roll, trick spin & hit spin to chassis
    const trickAngle = this.trickSpinProgress > 0 ? this.trickSpinProgress * Math.PI * 2 : 0;
    this.visual.chassisGroup.position.y = this.hopHeight;
    this.visual.chassisGroup.rotation.set(
      this.smoothPitch,
      this.driftVisualAngle + this.hitSpinAngle + trickAngle,
      this.smoothRoll
    );

    // Spin wheels proportionally to speed & turn front wheels + steering wheel
    const wheelDelta = (this.speed / 0.4) * dt;
    for (const sp of this.visual.wheelSpinners) {
      sp.rotation.x += wheelDelta;
    }
    const frontSteerAngle = this.smoothSteer * 0.44;
    for (const fp of this.visual.frontWheelSteers) {
      fp.rotation.y = frontSteerAngle;
    }
    this.visual.steeringWheel.rotation.z = -this.smoothSteer * 0.65;

    // Contact shadow shrinks & softens gracefully when kart jumps into the air!
    const groundClear = Math.max(0, this.hopHeight + (this.isGrounded ? 0 : Math.min(4, this.airTime * 4)));
    const shadowScale = THREE.MathUtils.clamp(1 - groundClear * 0.14, 0.35, 1.0);
    this.visual.contactShadow.scale.setScalar(shadowScale);
    this.visual.contactShadow.position.y = 0.04 - Math.min(0.02, groundClear * 0.01);
    (this.visual.contactShadow.material as THREE.MeshBasicMaterial).opacity =
      THREE.MathUtils.clamp(0.82 - groundClear * 0.16, 0.15, 0.85);

    // Dizzy stars spin above character's head when hit
    const isHit = this.hitSpinTimer > 0 || this.hitLaunchTimer > 0;
    this.visual.dizzyStarsGroup.visible = isHit;
    if (isHit) {
      this.visual.dizzyStarsGroup.rotation.y += dt * 7.5;
    }

    // Invincible rainbow glow & post-hit blink
    this.visual.setInvincibleVisual(this.invincibleTimer > 0, elapsed);
    this.visual.setOpacityBlink(this.invulnBlinkTimer > 0 && this.rescueTimer <= 0, elapsed);

    // Update character animation (head looking into turns, bouncy ears, steering arms)
    this.visual.character.updateAnimation({
      dt,
      elapsed,
      steerAngle: this.smoothSteer,
      speedRatio: THREE.MathUtils.clamp(this.speed / this.config.physics.maxSpeed, 0, 1.4),
      isAirborne: !this.isGrounded,
      isCheering: this.finished && this.rank <= 3,
      isHit,
      isTaunting: this.tauntTimer > 0,
      tauntProgress: this.tauntTimer > 0 ? 1 - this.tauntTimer / this.tauntDuration : 0,
    });
  }

  private wrapAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
}
