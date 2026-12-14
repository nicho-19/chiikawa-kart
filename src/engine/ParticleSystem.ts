import * as THREE from 'three';
import { getProceduralTextures } from '../textures/ProceduralTextures';

interface ParticleSlot {
  active: boolean;
  age: number;
  life: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  sizeStart: number;
  sizeEnd: number;
  r: number;
  g: number;
  b: number;
  alphaStart: number;
}

class ParticleLayer {
  public readonly points: THREE.Points;
  private readonly maxCount: number;
  private readonly slots: ParticleSlot[] = [];
  private cursor = 0;

  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly geometry: THREE.BufferGeometry;

  constructor(maxCount: number, texture: THREE.Texture, additive: boolean) {
    this.maxCount = maxCount;
    this.positions = new Float32Array(maxCount * 3);
    this.colors = new Float32Array(maxCount * 3);
    this.sizes = new Float32Array(maxCount);
    this.alphas = new Float32Array(maxCount);

    for (let i = 0; i < maxCount; i++) {
      this.slots.push({
        active: false,
        age: 0,
        life: 1,
        px: 0,
        py: -9999,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        drag: 0.96,
        sizeStart: 1,
        sizeEnd: 0,
        r: 1,
        g: 1,
        b: 1,
        alphaStart: 1,
      });
      this.positions[i * 3 + 1] = -9999;
      this.alphas[i] = 0;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uMap: { value: texture },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (310.0 / max(1.0, -mvPosition.z));
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float alpha = tex.a * vAlpha;
          if (alpha <= 0.01) discard;
          gl_FragColor = vec4(tex.rgb * vColor, alpha);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
  }

  public spawn(opts: {
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    color: THREE.Color;
    hdrBoost?: number;
    life: number;
    sizeStart: number;
    sizeEnd: number;
    gravity?: number;
    drag?: number;
    alpha?: number;
  }): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxCount;

    const boost = opts.hdrBoost ?? 1.0;
    slot.active = true;
    slot.age = 0;
    slot.life = opts.life;
    slot.px = opts.pos.x;
    slot.py = opts.pos.y;
    slot.pz = opts.pos.z;
    slot.vx = opts.vel.x;
    slot.vy = opts.vel.y;
    slot.vz = opts.vel.z;
    slot.gravity = opts.gravity ?? 0;
    slot.drag = opts.drag ?? 0.96;
    slot.sizeStart = opts.sizeStart;
    slot.sizeEnd = opts.sizeEnd;
    slot.r = opts.color.r * boost;
    slot.g = opts.color.g * boost;
    slot.b = opts.color.b * boost;
    slot.alphaStart = opts.alpha ?? 0.85;
  }

  public update(dt: number): void {
    const dampBase = Math.pow(0.95, dt * 60);
    let anyChanged = false;
    for (let i = 0; i < this.maxCount; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      anyChanged = true;

      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.alphas[i] = 0;
        this.positions[i * 3 + 1] = -9999;
        continue;
      }

      const t = s.age / s.life;
      s.vy -= s.gravity * dt;
      const damp = s.drag === 0.95 ? dampBase : Math.pow(s.drag, dt * 60);
      s.vx *= damp;
      s.vy *= damp;
      s.vz *= damp;

      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;

      const idx = i * 3;
      this.positions[idx] = s.px;
      this.positions[idx + 1] = s.py;
      this.positions[idx + 2] = s.pz;

      this.colors[idx] = s.r;
      this.colors[idx + 1] = s.g;
      this.colors[idx + 2] = s.b;

      this.sizes[i] = s.sizeStart + (s.sizeEnd - s.sizeStart) * t;
      this.alphas[i] = s.alphaStart * (1 - t * t);
    }

    if (!anyChanged) return;
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  public clear(): void {
    for (let i = 0; i < this.maxCount; i++) {
      this.slots[i].active = false;
      this.alphas[i] = 0;
      this.positions[i * 3 + 1] = -9999;
    }
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }
}

export class ParticleSystem {
  public readonly group = new THREE.Group();
  private readonly glowLayer: ParticleLayer;
  private readonly starLayer: ParticleLayer;
  private readonly smokeLayer: ParticleLayer;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  constructor(lowPower = false) {
    const tex = getProceduralTextures();
    // Use NormalBlending for stars too so colorful storybook stars stay crisp & never wash out white!
    this.glowLayer = new ParticleLayer(lowPower ? 300 : 800, tex.particleGlow, true);
    this.starLayer = new ParticleLayer(lowPower ? 280 : 720, tex.particleStar, false);
    this.smokeLayer = new ParticleLayer(lowPower ? 200 : 560, tex.particleSmoke, false);

    this.group.add(this.smokeLayer.points);
    this.group.add(this.starLayer.points);
    this.group.add(this.glowLayer.points);
  }

  public update(dt: number): void {
    this.glowLayer.update(dt);
    this.starLayer.update(dt);
    this.smokeLayer.update(dt);
  }

  public clear(): void {
    this.glowLayer.clear();
    this.starLayer.clear();
    this.smokeLayer.clear();
  }

  public emitDriftSpark(pos: THREE.Vector3, backwardDir: THREE.Vector3, tier: 1 | 2 | 3): void {
    const colorHex = tier === 1 ? '#48C8F5' : tier === 2 ? '#F59832' : '#E85AE0';
    const hdr = tier === 1 ? 1.05 : tier === 2 ? 1.15 : 1.3;
    const count = tier === 3 ? 2 : 1;
    this.tmpColor.set(colorHex);

    for (let i = 0; i < count; i++) {
      this.tmpPos.copy(pos);
      this.tmpPos.x += (Math.random() - 0.5) * 0.22;
      this.tmpPos.y += Math.random() * 0.18;
      this.tmpPos.z += (Math.random() - 0.5) * 0.22;

      this.tmpVel
        .copy(backwardDir)
        .multiplyScalar(4.2 + Math.random() * 4.6)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 3.2,
            1.4 + Math.random() * 2.1,
            (Math.random() - 0.5) * 3.2
          )
        );

      const layer = Math.random() > 0.45 ? this.starLayer : this.glowLayer;
      layer.spawn({
        pos: this.tmpPos,
        vel: this.tmpVel,
        color: this.tmpColor,
        hdrBoost: hdr,
        life: 0.2 + Math.random() * 0.18,
        sizeStart: 0.36 + tier * 0.12,
        sizeEnd: 0.08,
        gravity: 9.5,
        drag: 0.94,
        alpha: 0.82,
      });
    }
  }

  public emitDriftTierFlash(pos: THREE.Vector3, tier: 1 | 2 | 3): void {
    const colorHex = tier === 1 ? '#5AD8FA' : tier === 2 ? '#F7A838' : '#ED6AE6';
    this.tmpColor.set(colorHex);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this.tmpVel.set(Math.cos(a) * 5.2, 2.0 + Math.random() * 2.0, Math.sin(a) * 5.2);
      this.starLayer.spawn({
        pos,
        vel: this.tmpVel,
        color: this.tmpColor,
        hdrBoost: 1.15,
        life: 0.34,
        sizeStart: 0.7 + tier * 0.12,
        sizeEnd: 0.1,
        gravity: 4,
        drag: 0.92,
        alpha: 0.92,
      });
    }
  }

  public emitExhaustFlame(pos: THREE.Vector3, backwardDir: THREE.Vector3, colorHex = '#F5A642'): void {
    this.tmpColor.set(colorHex);
    this.tmpVel
      .copy(backwardDir)
      .multiplyScalar(7.5 + Math.random() * 3.5)
      .add(new THREE.Vector3((Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 1.1));

    this.glowLayer.spawn({
      pos,
      vel: this.tmpVel,
      color: this.tmpColor,
      hdrBoost: 1.12,
      life: 0.15 + Math.random() * 0.08,
      sizeStart: 0.62,
      sizeEnd: 0.12,
      gravity: -1.0,
      drag: 0.9,
      alpha: 0.72,
    });
  }

  public emitExhaustSmoke(pos: THREE.Vector3, backwardDir: THREE.Vector3, dark = false): void {
    this.tmpColor.set(dark ? '#525666' : '#FAF7F0');
    this.tmpVel
      .copy(backwardDir)
      .multiplyScalar(2.0 + Math.random() * 1.2)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.1 + Math.random() * 0.8, (Math.random() - 0.5) * 0.9));

    this.smokeLayer.spawn({
      pos,
      vel: this.tmpVel,
      color: this.tmpColor,
      hdrBoost: 1.0,
      life: dark ? 0.6 : 0.38,
      sizeStart: dark ? 0.75 : 0.42,
      sizeEnd: dark ? 1.8 : 0.98,
      gravity: -1.6,
      drag: 0.94,
      alpha: dark ? 0.68 : 0.4,
    });
  }

  public emitGrassSplash(pos: THREE.Vector3, backwardDir: THREE.Vector3): void {
    this.tmpColor.set(Math.random() > 0.35 ? '#7EC96B' : '#F2DA74');
    this.tmpVel
      .copy(backwardDir)
      .multiplyScalar(2.8 + Math.random() * 3.5)
      .add(new THREE.Vector3((Math.random() - 0.5) * 3.0, 2.5 + Math.random() * 2.2, (Math.random() - 0.5) * 3.0));
    this.smokeLayer.spawn({
      pos,
      vel: this.tmpVel,
      color: this.tmpColor,
      life: 0.36,
      sizeStart: 0.38,
      sizeEnd: 0.14,
      gravity: 12,
      drag: 0.95,
      alpha: 0.82,
    });
  }

  public emitRainbowTrail(pos: THREE.Vector3, elapsed: number): void {
    const hue = (elapsed * 1.3 + Math.random() * 0.25) % 1;
    this.tmpColor.setHSL(hue, 0.78, 0.68);
    this.tmpPos.copy(pos);
    this.tmpPos.x += (Math.random() - 0.5) * 1.3;
    this.tmpPos.y += 0.4 + Math.random() * 0.8;
    this.tmpPos.z += (Math.random() - 0.5) * 1.3;
    this.tmpVel.set((Math.random() - 0.5) * 2.2, 1.3 + Math.random() * 1.6, (Math.random() - 0.5) * 2.2);

    this.starLayer.spawn({
      pos: this.tmpPos,
      vel: this.tmpVel,
      color: this.tmpColor,
      hdrBoost: 1.08,
      life: 0.44,
      sizeStart: 0.72,
      sizeEnd: 0.1,
      gravity: 1.5,
      drag: 0.94,
      alpha: 0.92,
    });
  }

  public emitTauntSparkles(pos: THREE.Vector3, accentHex: string): void {
    const palette = [accentHex, '#F8D458', '#FFFFFF', '#82D8F5'];
    for (let i = 0; i < 14; i++) {
      this.tmpColor.set(palette[i % palette.length]);
      const a = (i / 14) * Math.PI * 2;
      this.tmpVel.set(Math.cos(a) * 3.8, 3.2 + Math.random() * 2.2, Math.sin(a) * 3.8);
      this.starLayer.spawn({
        pos,
        vel: this.tmpVel,
        color: this.tmpColor,
        hdrBoost: 1.05,
        life: 0.52,
        sizeStart: 0.68,
        sizeEnd: 0.12,
        gravity: 4.5,
        drag: 0.94,
        alpha: 0.95,
      });
    }
  }

  public emitStarBurst(pos: THREE.Vector3, count = 16, palette?: string[]): void {
    const colors = palette ?? ['#F586B6', '#F8DA68', '#7ADCF5', '#9BE08B', '#B89CF2'];
    for (let i = 0; i < count; i++) {
      this.tmpColor.set(colors[i % colors.length]);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.75;
      const spd = 3.8 + Math.random() * 7.5;
      this.tmpVel.set(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd + 2.2,
        Math.sin(phi) * Math.sin(theta) * spd
      );
      this.starLayer.spawn({
        pos,
        vel: this.tmpVel,
        color: this.tmpColor,
        hdrBoost: 1.05,
        life: 0.42 + Math.random() * 0.3,
        sizeStart: 0.72 + Math.random() * 0.35,
        sizeEnd: 0.08,
        gravity: 10.5,
        drag: 0.94,
        alpha: 0.92,
      });
    }
  }

  public emitExplosion(pos: THREE.Vector3, colorHex = '#7A92F0'): void {
    this.emitStarBurst(pos, 26, [colorHex, '#F286D0', '#F8DF74', '#FFFDF8']);
    this.tmpColor.set(colorHex);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.tmpVel.set(Math.cos(a) * 11, 1.5 + Math.random() * 4.5, Math.sin(a) * 11);
      this.glowLayer.spawn({
        pos,
        vel: this.tmpVel,
        color: this.tmpColor,
        hdrBoost: 1.2,
        life: 0.48,
        sizeStart: 1.65,
        sizeEnd: 0.2,
        gravity: 2,
        drag: 0.9,
        alpha: 0.72,
      });
    }
  }

  public emitConfetti(origin: THREE.Vector3, radius = 8.5, count = 10): void {
    const palette = ['#F482AE', '#F8D458', '#6ECFF2', '#8FD97E', '#BEA0F0', '#FFFDF8'];
    for (let i = 0; i < count; i++) {
      this.tmpColor.set(palette[Math.floor(Math.random() * palette.length)]);
      this.tmpPos.set(
        origin.x + (Math.random() - 0.5) * radius * 2,
        origin.y + 4 + Math.random() * 4.5,
        origin.z + (Math.random() - 0.5) * radius * 2
      );
      this.tmpVel.set((Math.random() - 0.5) * 3.0, -1.4 - Math.random() * 2.0, (Math.random() - 0.5) * 3.0);
      this.starLayer.spawn({
        pos: this.tmpPos,
        vel: this.tmpVel,
        color: this.tmpColor,
        hdrBoost: 1.0,
        life: 1.4 + Math.random() * 0.8,
        sizeStart: 0.58,
        sizeEnd: 0.42,
        gravity: 2.4,
        drag: 0.97,
        alpha: 0.95,
      });
    }
  }
}
