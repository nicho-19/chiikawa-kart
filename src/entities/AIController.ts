import * as THREE from 'three';
import { KartController } from './KartController';
import { ItemSystem } from '../items/ItemSystem';
import { TrackSpline } from '../track/TrackSpline';
import { InputState } from '../types/game';

interface AIDriverState {
  preferredLane: number;
  laneTimer: number;
  baseSkill: number; // 0.94..1.02
  itemDelay: number;
  wasHoldingItem: boolean;
  wasDrifting: boolean;
}

export class AIController {
  private states = new Map<string, AIDriverState>();

  public initForKarts(karts: KartController[]): void {
    this.states.clear();
    karts.forEach((k, idx) => {
      this.states.set(k.id, {
        preferredLane: ((idx % 5) - 2) * 2.1,
        laneTimer: 2 + Math.random() * 4,
        baseSkill: 0.94 + ((idx * 17) % 9) * 0.0095,
        itemDelay: 1.5 + Math.random() * 2.5,
        wasHoldingItem: false,
        wasDrifting: false,
      });
    });
  }

  public computeInput(
    kart: KartController,
    allKarts: KartController[],
    playerKart: KartController | null,
    spline: TrackSpline,
    items: ItemSystem,
    dt: number,
    isTitleDemo: boolean
  ): { input: InputState; speedMultiplier: number } {
    let st = this.states.get(kart.id);
    if (!st) {
      st = {
        preferredLane: 0,
        laneTimer: 3,
        baseSkill: 0.97,
        itemDelay: 2,
        wasHoldingItem: false,
        wasDrifting: false,
      };
      this.states.set(kart.id, st);
    }

    // Periodically shift preferred racing line for lively pack racing
    st.laneTimer -= dt;
    if (st.laneTimer <= 0) {
      st.laneTimer = 2.8 + Math.random() * 3.5;
      st.preferredLane = (Math.random() - 0.5) * 9.5;
    }

    // Look ahead along the 3D spline
    const lookAheadDist = THREE.MathUtils.clamp(16 + kart.speed * 0.42, 16, 36);
    const lookAheadT = (kart.trackT + lookAheadDist / spline.totalLength) % 1;
    const frame = spline.getInterpolatedFrame(lookAheadT);

    // Clamp target lane safely inside road
    let targetLane = THREE.MathUtils.clamp(st.preferredLane, -(frame.halfWidth - 2.4), frame.halfWidth - 2.4);

    // Gently steer toward nearby boost pads if close!
    for (const pad of spline.config.boostPads) {
      const d = spline.getSignedTDistance(kart.trackT, pad.t);
      if (d > 0.005 && d < 0.065) {
        targetLane = THREE.MathUtils.lerp(targetLane, pad.lateralOffset, 0.72);
        break;
      }
    }

    // Simple obstacle avoidance against bananas on the road!
    const hazards = items.getHazards();
    for (const h of hazards) {
      if (h.type !== 'banana') continue;
      const dist = kart.position.distanceTo(h.position);
      if (dist < 14) {
        const toHaz = new THREE.Vector3().subVectors(h.position, kart.position);
        if (toHaz.dot(kart.forward) > 0) {
          const right = new THREE.Vector3().crossVectors(kart.forward, new THREE.Vector3(0, 1, 0)).normalize();
          const side = toHaz.dot(right);
          if (Math.abs(side) < 2.6) {
            targetLane += side >= 0 ? -3.4 : 3.4;
          }
        }
      }
    }

    const targetPos = frame.position.clone().addScaledVector(frame.right, targetLane);
    const toTarget = new THREE.Vector3().subVectors(targetPos, kart.position);
    const desiredHeading = Math.atan2(toTarget.x, toTarget.z);
    let angleDiff = desiredHeading - kart.heading;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

    const left = angleDiff > 0.065;
    const right = angleDiff < -0.065;

    // Corner curvature drift logic (looks authentic and fun!)
    const wantsDrift =
      !isTitleDemo &&
      kart.speed > kart.config.physics.maxSpeed * 0.65 &&
      (Math.abs(frame.curvature) > 0.012 || Math.abs(angleDiff) > 0.34) &&
      kart.driftLevel < 2;

    const driftJustPressed = (wantsDrift && !st.wasDrifting) || (kart.canTrick && !kart.didTrick);
    st.wasDrifting = wantsDrift;

    // Smart item usage
    let item = false;
    let itemJustPressed = false;
    let itemJustReleased = false;

    if (!isTitleDemo && kart.currentItem && !kart.finished) {
      if (!st.wasHoldingItem) {
        st.itemDelay -= dt;
        if (st.itemDelay <= 0) {
          item = true;
          itemJustPressed = true;
          st.wasHoldingItem = true;
          st.itemDelay = 0.55 + Math.random() * 0.8;
        }
      } else {
        // Release trailed item after short hold
        st.itemDelay -= dt;
        item = true;
        if (st.itemDelay <= 0) {
          item = false;
          itemJustReleased = true;
          st.wasHoldingItem = false;
          st.itemDelay = 1.6 + Math.random() * 2.4;
        }
      }
    } else {
      st.wasHoldingItem = false;
    }

    // Gentle Rubber-banding so 3-lap races always feel exciting yet fair!
    let rubberMult = st.baseSkill;
    if (!isTitleDemo && playerKart && !playerKart.finished && !kart.finished) {
      const deltaProgress = playerKart.raceProgress - kart.raceProgress;
      // If AI is behind player -> mild catch-up boost; if far ahead -> slight ease-off
      const adjustment = THREE.MathUtils.clamp(deltaProgress * 0.24, -0.075, 0.085);
      rubberMult = THREE.MathUtils.clamp(st.baseSkill + adjustment, 0.89, 1.07);
    } else if (isTitleDemo) {
      rubberMult = 0.88 + (st.baseSkill - 0.94) * 1.2;
    }

    // Occasional playful AI taunt when overtaking near the player or boosting!
    let tauntJustPressed = false;
    if (!isTitleDemo && playerKart && kart.tauntCooldown <= 0 && !kart.finished) {
      const nearPlayer = kart.position.distanceToSquared(playerKart.position) < 16 * 16;
      if ((nearPlayer && Math.random() < dt * 0.22) || (kart.boostTimer > 0.5 && Math.random() < dt * 0.14)) {
        tauntJustPressed = true;
      }
    }

    return {
      input: {
        forward: true,
        backward: false,
        left,
        right,
        drift: wantsDrift,
        driftJustPressed,
        item,
        itemJustPressed,
        itemJustReleased,
        tauntJustPressed,
      },
      speedMultiplier: rubberMult,
    };
  }
}
