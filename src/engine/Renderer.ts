import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type LightingTheme = 'day_meadow' | 'night_rainbow' | 'studio_pastel';
export type QualityPreset = 'performance' | 'high';

export function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent)
  );
}

export class GameRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isMobile: boolean;
  private quality: QualityPreset;

  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;

  private activeScene: THREE.Scene;
  private activeCamera: THREE.Camera;
  private readonly pmrem: THREE.PMREMGenerator;

  private envCache = new Map<LightingTheme, THREE.Texture>();
  private sunLight: THREE.DirectionalLight | null = null;
  private sunOffset = new THREE.Vector3(48, 72, 36);
  private lastPostOpts = { bloomStrength: 0.11, bloomThreshold: 1.25, exposure: 1.02 };

  constructor(
    canvas: HTMLCanvasElement,
    initialScene: THREE.Scene,
    initialCamera: THREE.Camera,
    initialQuality?: QualityPreset
  ) {
    this.isMobile = detectMobileDevice();
    this.quality = initialQuality ?? (this.isMobile ? 'performance' : 'high');
    this.activeScene = initialScene;
    this.activeCamera = initialCamera;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type =
      this.quality === 'performance' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    this.applyPixelRatioAndSize(window.innerWidth, window.innerHeight);
    if (this.quality === 'high') {
      this.ensureComposer();
    }
  }

  public getQuality(): QualityPreset {
    return this.quality;
  }

  public setQuality(preset: QualityPreset): void {
    if (this.quality === preset) return;
    this.quality = preset;
    this.renderer.shadowMap.type =
      preset === 'performance' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.needsUpdate = true;

    if (preset === 'high') {
      this.ensureComposer();
    }
    this.applyPixelRatioAndSize(window.innerWidth, window.innerHeight);
    this.configurePost(this.lastPostOpts);
  }

  private getTargetDpr(): number {
    const raw = window.devicePixelRatio || 1;
    if (this.quality === 'performance') {
      // Crisp enough on phones while cutting GPU fill-rate by ~60%!
      return Math.min(raw, this.isMobile ? 1.25 : 1.5);
    }
    return Math.min(raw, 2);
  }

  private ensureComposer(): void {
    if (this.composer) return;
    const dpr = this.getTargetDpr();
    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(window.innerWidth * dpr)),
      Math.max(1, Math.floor(window.innerHeight * dpr)),
      {
        type: THREE.HalfFloatType,
        samples: this.isMobile ? 0 : 4,
      }
    );

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.renderPass = new RenderPass(this.activeScene, this.activeCamera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      this.lastPostOpts.bloomStrength,
      0.26,
      this.lastPostOpts.bloomThreshold
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
  }

  private applyPixelRatioAndSize(width: number, height: number): void {
    const dpr = this.getTargetDpr();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    if (this.composer && this.bloomPass) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
      this.bloomPass.resolution.set(width, height);
    }
  }

  public setSceneAndCamera(scene: THREE.Scene, camera: THREE.Camera): void {
    this.activeScene = scene;
    this.activeCamera = camera;
    if (this.renderPass) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
    }
  }

  public configurePost(options: { bloomStrength: number; bloomThreshold: number; exposure: number }): void {
    this.lastPostOpts = { ...options };
    this.renderer.toneMappingExposure = options.exposure;
    if (this.bloomPass) {
      this.bloomPass.strength = Math.min(0.16, options.bloomStrength);
      this.bloomPass.threshold = Math.max(1.18, options.bloomThreshold);
    }
  }

  public getEnvironmentTexture(theme: LightingTheme): THREE.Texture {
    const existing = this.envCache.get(theme);
    if (existing) return existing;

    const envScene = new THREE.Scene();

    const skyGeo = new THREE.SphereGeometry(20, 20, 14);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        topColor: {
          value: new THREE.Color(
            theme === 'night_rainbow' ? '#243072' : theme === 'studio_pastel' ? '#FBEBF3' : '#6DBAF0'
          ),
        },
        midColor: {
          value: new THREE.Color(
            theme === 'night_rainbow' ? '#4C4688' : theme === 'studio_pastel' ? '#FAF6EE' : '#DCF0FC'
          ),
        },
        bottomColor: {
          value: new THREE.Color(
            theme === 'night_rainbow' ? '#212252' : theme === 'studio_pastel' ? '#E4F1FA' : '#9FD894'
          ),
        },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 bottomColor;
        varying vec3 vPos;
        void main() {
          float y = vPos.y;
          vec3 col = y > 0.0
            ? mix(midColor, topColor, pow(y, 0.7))
            : mix(midColor, bottomColor, pow(-y, 0.7));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));

    const panelSpecs =
      theme === 'night_rainbow'
        ? [
            { pos: [10, 12, 8], color: '#CCE8FC', scale: [7, 4, 1] },
            { pos: [-11, 8, -7], color: '#EFC6E8', scale: [6, 3.8, 1] },
            { pos: [0, 15, -9], color: '#FFF0C2', scale: [8, 3, 1] },
          ]
        : [
            { pos: [11, 13, 8], color: '#FFFBF0', scale: [8, 4.5, 1] },
            { pos: [-12, 9, -6], color: '#FCE8F0', scale: [7, 4, 1] },
            { pos: [2, 15, -10], color: '#DFF2FF', scale: [9, 3.8, 1] },
          ];

    for (const p of panelSpecs) {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(p.scale[0], p.scale[1]),
        new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide })
      );
      mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    }

    const rt = this.pmrem.fromScene(envScene, 0.06);
    skyGeo.dispose();
    skyMat.dispose();
    this.envCache.set(theme, rt.texture);
    return rt.texture;
  }

  public setupSceneLighting(scene: THREE.Scene, theme: LightingTheme): void {
    scene.environment = this.getEnvironmentTexture(theme);
    scene.environmentIntensity = theme === 'night_rainbow' ? 0.68 : 0.78;

    const isPerf = this.quality === 'performance';
    const shadowRes = isPerf ? 512 : 2048;

    if (theme === 'day_meadow') {
      const hemi = new THREE.HemisphereLight('#C6E6FC', '#9AD68E', 0.98);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight('#FFF0D4', 1.78);
      sun.position.set(55, 78, 38);
      sun.castShadow = true;
      sun.shadow.mapSize.set(shadowRes, shadowRes);
      sun.shadow.camera.near = 10;
      sun.shadow.camera.far = 210;
      const d = isPerf ? 36 : 54;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.04;
      scene.add(sun);
      scene.add(sun.target);
      this.sunLight = sun;
      this.sunOffset.set(50, 74, 34);

      const rim = new THREE.DirectionalLight('#FCE0EC', 0.48);
      rim.position.set(-60, 36, -50);
      scene.add(rim);
    } else if (theme === 'night_rainbow') {
      const hemi = new THREE.HemisphereLight('#9AC2F5', '#5C4A9E', 1.05);
      scene.add(hemi);

      const moon = new THREE.DirectionalLight('#EAF0FF', 1.48);
      moon.position.set(42, 76, 42);
      moon.castShadow = !isPerf; // Contact shadows already ground every kart on mobile night track!
      if (moon.castShadow) {
        moon.shadow.mapSize.set(shadowRes, shadowRes);
        moon.shadow.camera.near = 10;
        moon.shadow.camera.far = 210;
        const d = 54;
        moon.shadow.camera.left = -d;
        moon.shadow.camera.right = d;
        moon.shadow.camera.top = d;
        moon.shadow.camera.bottom = -d;
        moon.shadow.bias = -0.0005;
        moon.shadow.normalBias = 0.04;
      }
      scene.add(moon);
      scene.add(moon.target);
      this.sunLight = moon;
      this.sunOffset.set(42, 74, 40);

      const rimSoft = new THREE.DirectionalLight('#E8B4E4', 0.45);
      rimSoft.position.set(-55, 32, -40);
      scene.add(rimSoft);
    } else {
      const hemi = new THREE.HemisphereLight('#FAF4F8', '#CBE2F5', 1.0);
      scene.add(hemi);

      const key = new THREE.DirectionalLight('#FFF5E5', 1.65);
      key.position.set(12, 18, 14);
      key.castShadow = true;
      key.shadow.mapSize.set(isPerf ? 512 : 1024, isPerf ? 512 : 1024);
      key.shadow.camera.near = 2;
      key.shadow.camera.far = 55;
      const d = 14;
      key.shadow.camera.left = -d;
      key.shadow.camera.right = d;
      key.shadow.camera.top = d;
      key.shadow.camera.bottom = -d;
      key.shadow.bias = -0.0003;
      key.shadow.normalBias = 0.025;
      scene.add(key);
      scene.add(key.target);
      this.sunLight = key;
      this.sunOffset.set(12, 18, 14);

      const rim = new THREE.DirectionalLight('#CBE8FC', 0.58);
      rim.position.set(-14, 10, -12);
      scene.add(rim);
    }
  }

  public updateShadowFocus(targetPos: THREE.Vector3): void {
    if (!this.sunLight || !this.sunLight.castShadow) return;
    this.sunLight.target.position.copy(targetPos);
    this.sunLight.position.copy(targetPos).add(this.sunOffset);
    this.sunLight.target.updateMatrixWorld();
  }

  public resize(width: number, height: number): void {
    this.applyPixelRatioAndSize(width, height);
  }

  public render(): void {
    if (this.quality === 'high' && this.composer) {
      this.composer.render();
    } else {
      // Direct hardware-accelerated single-pass render on mobile/performance mode!
      this.renderer.render(this.activeScene, this.activeCamera);
    }
  }
}
