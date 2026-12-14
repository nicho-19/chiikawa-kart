import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type LightingTheme = 'day_meadow' | 'night_rainbow' | 'studio_pastel';

export class GameRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;
  private readonly pmrem: THREE.PMREMGenerator;

  private envCache = new Map<LightingTheme, THREE.Texture>();
  private sunLight: THREE.DirectionalLight | null = null;
  private sunOffset = new THREE.Vector3(48, 72, 36);

  constructor(canvas: HTMLCanvasElement, initialScene: THREE.Scene, initialCamera: THREE.Camera) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(window.innerWidth * dpr)),
      Math.max(1, Math.floor(window.innerHeight * dpr)),
      {
        type: THREE.HalfFloatType,
        samples: 4,
      }
    );

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.renderPass = new RenderPass(initialScene, initialCamera);
    // Ultra-restrained selective bloom: ZERO light pollution or washed-out whites!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.11, // gentle strength
      0.26, // tight crisp radius
      1.25  // high HDR threshold so normal surfaces NEVER bloom!
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
  }

  public setSceneAndCamera(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
  }

  public configurePost(options: { bloomStrength: number; bloomThreshold: number; exposure: number }): void {
    this.bloomPass.strength = Math.min(0.16, options.bloomStrength);
    this.bloomPass.threshold = Math.max(1.18, options.bloomThreshold);
    this.renderer.toneMappingExposure = options.exposure;
  }

  public getEnvironmentTexture(theme: LightingTheme): THREE.Texture {
    const existing = this.envCache.get(theme);
    if (existing) return existing;

    const envScene = new THREE.Scene();

    const skyGeo = new THREE.SphereGeometry(20, 24, 16);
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

    // Soft studio softboxes for subtle matte-ceramic specular highlights (no harsh glare)
    const panelSpecs =
      theme === 'night_rainbow'
        ? [
            { pos: [10, 12, 8], color: '#C6E6FA', scale: [6, 3.5, 1] },
            { pos: [-11, 8, -7], color: '#ECC4E4', scale: [5, 3.5, 1] },
          ]
        : [
            { pos: [11, 13, 8], color: '#FAF8EE', scale: [7, 4, 1] },
            { pos: [-12, 9, -6], color: '#F9E6EE', scale: [6, 3.5, 1] },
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
    scene.environmentIntensity = theme === 'night_rainbow' ? 0.58 : 0.65;

    if (theme === 'day_meadow') {
      const hemi = new THREE.HemisphereLight('#CAE8FC', '#96D48A', 0.95);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight('#FFF3DC', 1.72);
      sun.position.set(55, 78, 38);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.near = 10;
      sun.shadow.camera.far = 230;
      const d = 54;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.035;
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
      moon.castShadow = true;
      moon.shadow.mapSize.set(2048, 2048);
      moon.shadow.camera.near = 10;
      moon.shadow.camera.far = 230;
      const d = 54;
      moon.shadow.camera.left = -d;
      moon.shadow.camera.right = d;
      moon.shadow.camera.top = d;
      moon.shadow.camera.bottom = -d;
      moon.shadow.bias = -0.0004;
      moon.shadow.normalBias = 0.035;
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
      key.shadow.mapSize.set(1024, 1024);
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
    if (!this.sunLight) return;
    this.sunLight.target.position.copy(targetPos);
    this.sunLight.position.copy(targetPos).add(this.sunOffset);
    this.sunLight.target.updateMatrixWorld();
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(width, height);
  }

  public render(): void {
    this.composer.render();
  }
}
