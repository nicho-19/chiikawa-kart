import * as THREE from 'three';
import { BoostPadDef, JumpRampDef, TrackConfig, TrackSample, TrackSegmentStyle } from '../types/game';

export interface TrackProjection {
  sampleIndex: number;
  t: number;
  distance: number;
  lateralOffset: number;
  surfacePos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  halfWidth: number;
  hasRail: boolean;
  style: TrackSegmentStyle;
  heightAboveSurface: number;
  curvature: number;
}

export interface RampQueryResult {
  onRamp: boolean;
  extraHeight: number;
  slopeAngle: number;
  atLaunchLip: boolean;
}

export class TrackSpline {
  public readonly config: TrackConfig;
  public readonly curve: THREE.CatmullRomCurve3;
  public readonly samples: TrackSample[] = [];
  public readonly totalLength: number;
  public readonly sampleCount: number;
  public readonly minimapPoints: Array<{ x: number; z: number }> = [];
  public readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };

  private readonly worldUp = new THREE.Vector3(0, 1, 0);

  constructor(config: TrackConfig, sampleCount = 1080) {
    this.config = config;
    this.sampleCount = sampleCount;

    const pts = config.controlPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    const cpCount = config.controlPoints.length;

    // Precompute equidistant samples along closed spline
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < sampleCount; i++) {
      const t = i / sampleCount;
      const pos = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();

      // Interpolate metadata from nearest control points
      const cpFloat = t * cpCount;
      const cpIdxA = Math.floor(cpFloat) % cpCount;
      const cpIdxB = (cpIdxA + 1) % cpCount;
      const cpFrac = cpFloat - Math.floor(cpFloat);
      const smoothFrac = cpFrac * cpFrac * (3 - 2 * cpFrac);

      const cpA = config.controlPoints[cpIdxA];
      const cpB = config.controlPoints[cpIdxB];

      const halfWidth = THREE.MathUtils.lerp(
        cpA.halfWidth ?? config.defaultHalfWidth,
        cpB.halfWidth ?? config.defaultHalfWidth,
        smoothFrac
      );
      const bank = THREE.MathUtils.lerp(cpA.bank ?? 0, cpB.bank ?? 0, smoothFrac);
      const style: TrackSegmentStyle = cpFrac < 0.5 ? (cpA.style ?? 'normal') : (cpB.style ?? 'normal');
      const hasRail = cpFrac < 0.5 ? (cpA.hasRail ?? true) : (cpB.hasRail ?? true);

      // Build twist-free right/up basis (projected from worldUp, then tilted by bank)
      const right = new THREE.Vector3().crossVectors(tangent, this.worldUp);
      if (right.lengthSq() < 1e-5) {
        right.set(1, 0, 0);
      } else {
        right.normalize();
      }
      if (Math.abs(bank) > 1e-4) {
        right.applyAxisAngle(tangent, bank).normalize();
      }
      const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

      this.samples.push({
        index: i,
        t,
        distance: t * this.totalLength,
        position: pos,
        tangent,
        right,
        up,
        halfWidth,
        bank,
        curvature: 0,
        style,
        hasRail,
      });

      if (i % 6 === 0) {
        this.minimapPoints.push({ x: pos.x, z: pos.z });
      }
      if (pos.x < minX) minX = pos.x;
      if (pos.x > maxX) maxX = pos.x;
      if (pos.z < minZ) minZ = pos.z;
      if (pos.z > maxZ) maxZ = pos.z;
    }

    // Compute signed horizontal curvature (+ = right turn, - = left turn)
    const span = 6;
    for (let i = 0; i < sampleCount; i++) {
      const prev = this.samples[(i - span + sampleCount) % sampleCount];
      const curr = this.samples[i];
      const next = this.samples[(i + span) % sampleCount];

      const dtDist = Math.max(0.1, (span * 2 * this.totalLength) / sampleCount);
      const dTan = new THREE.Vector3().subVectors(next.tangent, prev.tangent);
      curr.curvature = dTan.dot(curr.right) / dtDist;
    }

    this.bounds = {
      minX: minX - 24,
      maxX: maxX + 24,
      minZ: minZ - 24,
      maxZ: maxZ + 24,
    };
  }

  public getSampleAtT(t: number): TrackSample {
    const wrapped = ((t % 1) + 1) % 1;
    const idx = Math.floor(wrapped * this.sampleCount) % this.sampleCount;
    return this.samples[idx];
  }

  public getInterpolatedFrame(t: number): {
    position: THREE.Vector3;
    tangent: THREE.Vector3;
    right: THREE.Vector3;
    up: THREE.Vector3;
    halfWidth: number;
    hasRail: boolean;
    style: TrackSegmentStyle;
    curvature: number;
  } {
    const wrapped = ((t % 1) + 1) % 1;
    const fIdx = wrapped * this.sampleCount;
    const i0 = Math.floor(fIdx) % this.sampleCount;
    const i1 = (i0 + 1) % this.sampleCount;
    const alpha = fIdx - Math.floor(fIdx);

    const s0 = this.samples[i0];
    const s1 = this.samples[i1];

    const position = new THREE.Vector3().lerpVectors(s0.position, s1.position, alpha);
    const tangent = new THREE.Vector3().lerpVectors(s0.tangent, s1.tangent, alpha).normalize();
    const right = new THREE.Vector3().lerpVectors(s0.right, s1.right, alpha).normalize();
    const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

    return {
      position,
      tangent,
      right,
      up,
      halfWidth: THREE.MathUtils.lerp(s0.halfWidth, s1.halfWidth, alpha),
      hasRail: alpha < 0.5 ? s0.hasRail : s1.hasRail,
      style: alpha < 0.5 ? s0.style : s1.style,
      curvature: THREE.MathUtils.lerp(s0.curvature, s1.curvature, alpha),
    };
  }

  /**
   * Projects a 3D world position onto the spline surface.
   * Uses a local circular search window around hintIndex first so multi-level overpasses never snap across layers!
   */
  public projectPoint(worldPos: THREE.Vector3, hintIndex?: number): TrackProjection {
    let bestIdx = 0;
    let bestScore = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0) {
      const windowBack = 30;
      const windowFwd = 45;
      for (let offset = -windowBack; offset <= windowFwd; offset++) {
        const idx = ((hintIndex + offset) % this.sampleCount + this.sampleCount) % this.sampleCount;
        const s = this.samples[idx];
        const dx = worldPos.x - s.position.x;
        const dy = (worldPos.y - s.position.y) * 1.6; // penalize vertical layer mismatch
        const dz = worldPos.z - s.position.z;
        const score = dx * dx + dy * dy + dz * dz;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      }
    }

    // Fallback global search only if no hint or very far away
    if (hintIndex === undefined || bestScore > 32 * 32) {
      bestScore = Infinity;
      for (let i = 0; i < this.sampleCount; i++) {
        const s = this.samples[i];
        const dx = worldPos.x - s.position.x;
        const dy = (worldPos.y - s.position.y) * 1.4;
        const dz = worldPos.z - s.position.z;
        const score = dx * dx + dy * dy + dz * dz;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }

    // Sub-sample refinement between neighbor samples
    const sCurr = this.samples[bestIdx];
    const rel = new THREE.Vector3().subVectors(worldPos, sCurr.position);
    const segLen = this.totalLength / this.sampleCount;
    const along = THREE.MathUtils.clamp(rel.dot(sCurr.tangent), -segLen, segLen);
    const refinedT = (((bestIdx + along / segLen) / this.sampleCount) % 1 + 1) % 1;

    const frame = this.getInterpolatedFrame(refinedT);
    const delta = new THREE.Vector3().subVectors(worldPos, frame.position);
    const lateralOffset = delta.dot(frame.right);

    const surfacePos = frame.position.clone().addScaledVector(frame.right, lateralOffset);
    const heightAboveSurface = new THREE.Vector3().subVectors(worldPos, surfacePos).dot(frame.up);

    return {
      sampleIndex: bestIdx,
      t: refinedT,
      distance: refinedT * this.totalLength,
      lateralOffset,
      surfacePos,
      tangent: frame.tangent,
      right: frame.right,
      up: frame.up,
      halfWidth: frame.halfWidth,
      hasRail: frame.hasRail,
      style: frame.style,
      heightAboveSurface,
      curvature: frame.curvature,
    };
  }

  public getSignedTDistance(fromT: number, toT: number): number {
    let diff = toT - fromT;
    if (diff > 0.5) diff -= 1;
    if (diff < -0.5) diff += 1;
    return diff;
  }

  public getBoostPadAt(t: number, lateralOffset: number): BoostPadDef | null {
    for (const pad of this.config.boostPads) {
      const halfTLen = (pad.length * 0.55) / this.totalLength;
      const dt = Math.abs(this.getSignedTDistance(t, pad.t));
      if (dt <= halfTLen && Math.abs(lateralOffset - pad.lateralOffset) <= pad.width * 0.58) {
        return pad;
      }
    }
    return null;
  }

  public queryJumpRamp(t: number, lateralOffset: number): RampQueryResult {
    for (const ramp of this.config.jumpRamps) {
      const halfTLen = (ramp.length * 0.5) / this.totalLength;
      const signedDt = this.getSignedTDistance(ramp.t, t); // -half..+half as kart traverses forward
      if (
        signedDt >= -halfTLen &&
        signedDt <= halfTLen &&
        Math.abs(lateralOffset - ramp.lateralOffset) <= ramp.width * 0.54
      ) {
        const progress = (signedDt + halfTLen) / (halfTLen * 2); // 0 entry -> 1 launch lip
        const extraHeight = progress * ramp.height;
        const slopeAngle = Math.atan2(ramp.height, ramp.length);
        return {
          onRamp: true,
          extraHeight,
          slopeAngle,
          atLaunchLip: progress > 0.84,
        };
      }
    }
    return { onRamp: false, extraHeight: 0, slopeAngle: 0, atLaunchLip: false };
  }

  public getDistanceToTrack2D(x: number, z: number): number {
    let minSq = Infinity;
    for (let i = 0; i < this.sampleCount; i += 3) {
      const p = this.samples[i].position;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) minSq = dSq;
    }
    return Math.sqrt(minSq);
  }
}
