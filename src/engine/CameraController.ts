import * as THREE from 'three';

export interface CameraTargetState {
  position: THREE.Vector3;
  forward: THREE.Vector3;
  up: THREE.Vector3;
  speedRatio: number;
  isBoosting: boolean;
  driftDir: number;
  isTaunting: boolean;
}

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private currentPos = new THREE.Vector3(0, 6, 14);
  private currentLookAt = new THREE.Vector3(0, 2, 0);
  private currentFov = 60;
  private shakeTimer = 0;
  private shakeDuration = 0.001;
  private shakeIntensity = 0;
  private orbitAngle = 0;

  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpTargetLook = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpWorldUp = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.camera = new THREE.PerspectiveCamera(
      60,
      window.innerWidth / window.innerHeight,
      0.2,
      1400
    );
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  public isPortrait(): boolean {
    return this.camera.aspect < 0.95;
  }

  private getPortraitFovBonus(): number {
    if (this.camera.aspect >= 0.95) return 0;
    // Smoothly widen vertical FOV in portrait so horizontal track view stays generous
    return THREE.MathUtils.clamp((0.95 - this.camera.aspect) * 40, 4, 20);
  }

  public snapToFollow(target: CameraTargetState): void {
    this.computeFollowDesired(target, this.tmpTargetPos, this.tmpTargetLook);
    this.currentPos.copy(this.tmpTargetPos);
    this.currentLookAt.copy(this.tmpTargetLook);
    this.currentFov = 60;
    this.camera.fov = this.currentFov;
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    this.camera.updateProjectionMatrix();
  }

  public addShake(intensity: number, duration = 0.24): void {
    if (intensity >= this.shakeIntensity || this.shakeTimer <= 0) {
      this.shakeIntensity = intensity;
      this.shakeDuration = Math.max(0.05, duration);
      this.shakeTimer = this.shakeDuration;
    }
  }

  public updateFollow(target: CameraTargetState, dt: number): void {
    this.computeFollowDesired(target, this.tmpTargetPos, this.tmpTargetLook);

    const posLerp = 1 - Math.exp(-dt * 8.5);
    const lookLerp = 1 - Math.exp(-dt * 12.5);

    this.currentPos.lerp(this.tmpTargetPos, posLerp);
    this.currentLookAt.lerp(this.tmpTargetLook, lookLerp);

    const portraitBoost = this.getPortraitFovBonus();
    const desiredFov =
      (target.isBoosting
        ? 71
        : target.isTaunting
          ? 57
          : 60 + Math.min(1, Math.max(0, target.speedRatio)) * 5.5) + portraitBoost;
    this.currentFov += (desiredFov - this.currentFov) * (1 - Math.exp(-dt * 7.0));
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();

    this.camera.position.copy(this.currentPos);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer / this.shakeDuration;
      const amp = this.shakeIntensity * decay;
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp * 0.72;
      this.camera.position.z += (Math.random() - 0.5) * amp;
    }

    this.camera.lookAt(this.currentLookAt);
  }

  private computeFollowDesired(
    target: CameraTargetState,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3
  ): void {
    const portrait = this.isPortrait();
    const dist =
      (target.isBoosting
        ? 8.5
        : target.isTaunting
          ? 6.9
          : 7.7 + target.speedRatio * 0.55) + (portrait ? 1.35 : 0);
    const height =
      (target.isBoosting ? 3.55 : target.isTaunting ? 3.45 : 3.9) + (portrait ? 0.65 : 0);

    this.tmpRight.crossVectors(target.forward, this.tmpWorldUp).normalize();
    const driftShift = -target.driftDir * (portrait ? 0.65 : 1.05);

    outPos
      .copy(target.position)
      .addScaledVector(target.forward, -dist)
      .addScaledVector(this.tmpRight, driftShift);
    outPos.y += height;

    outLook
      .copy(target.position)
      .addScaledVector(target.forward, target.isTaunting ? 6.5 : portrait ? 8.5 : 10.0);
    // In portrait, look slightly lower so the kart sits nicely above the bottom thumb controls
    outLook.y += target.isTaunting ? 1.8 : portrait ? 0.95 : 1.5;
  }

  public updateTitleCruise(
    focusPos: THREE.Vector3,
    focusForward: THREE.Vector3,
    elapsed: number,
    dt: number
  ): void {
    const angle = Math.sin(elapsed * 0.24) * 0.52;
    const dist = 12.2 + Math.sin(elapsed * 0.36) * 1.8;
    const right = new THREE.Vector3().crossVectors(focusForward, this.tmpWorldUp).normalize();

    this.tmpTargetPos
      .copy(focusPos)
      .addScaledVector(focusForward, -Math.cos(angle) * dist)
      .addScaledVector(right, Math.sin(angle) * dist);
    this.tmpTargetPos.y += 5.2 + Math.sin(elapsed * 0.45) * 1.1;

    this.tmpTargetLook.copy(focusPos).addScaledVector(focusForward, 8.5);
    this.tmpTargetLook.y += 1.65;

    const k = 1 - Math.exp(-dt * 4.5);
    this.currentPos.lerp(this.tmpTargetPos, k);
    this.currentLookAt.lerp(this.tmpTargetLook, k);
    const targetFov = 56 + this.getPortraitFovBonus();
    this.currentFov += (targetFov - this.currentFov) * k;
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
  }

  public updateIntroPan(
    startPos: THREE.Vector3,
    startForward: THREE.Vector3,
    progress: number
  ): void {
    const p = THREE.MathUtils.smoothstep(progress, 0, 1);
    const angle = THREE.MathUtils.lerp(-1.1, 0.0, p);
    const radius = THREE.MathUtils.lerp(19.5, 8.1, p);
    const height = THREE.MathUtils.lerp(9.2, 4.0, p);

    const right = new THREE.Vector3().crossVectors(startForward, this.tmpWorldUp).normalize();
    this.currentPos
      .copy(startPos)
      .addScaledVector(startForward, -Math.cos(angle) * radius + (1 - p) * 10)
      .addScaledVector(right, Math.sin(angle) * radius);
    this.currentPos.y += height;

    this.currentLookAt.copy(startPos).addScaledVector(startForward, 6.5 * p);
    this.currentLookAt.y += 1.8;

    this.currentFov = THREE.MathUtils.lerp(55, 60, p);
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
  }

  public updateFinishOrbit(targetPos: THREE.Vector3, targetForward: THREE.Vector3, dt: number): void {
    this.orbitAngle += dt * 0.9;
    const right = new THREE.Vector3().crossVectors(targetForward, this.tmpWorldUp).normalize();
    const r = 7.2;

    this.tmpTargetPos
      .copy(targetPos)
      .addScaledVector(targetForward, Math.cos(this.orbitAngle) * r)
      .addScaledVector(right, Math.sin(this.orbitAngle) * r);
    this.tmpTargetPos.y += 2.85;

    this.tmpTargetLook.copy(targetPos);
    this.tmpTargetLook.y += 1.35;

    const k = 1 - Math.exp(-dt * 5.0);
    this.currentPos.lerp(this.tmpTargetPos, k);
    this.currentLookAt.lerp(this.tmpTargetLook, k);
    this.currentFov += (52 - this.currentFov) * k;
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
  }

  public setFixedView(pos: THREE.Vector3, lookAt: THREE.Vector3, fov = 42): void {
    this.currentPos.copy(pos);
    this.currentLookAt.copy(lookAt);
    this.currentFov = fov;
    this.camera.fov = fov;
    this.camera.position.copy(pos);
    this.camera.lookAt(lookAt);
    this.camera.updateProjectionMatrix();
  }
}
