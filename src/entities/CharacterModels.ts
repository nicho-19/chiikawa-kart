import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getProceduralTextures } from '../textures/ProceduralTextures';
import { CharacterId, ExpressionType } from '../types/game';

const MODEL_FILE_MAP: Record<CharacterId, string> = {
  chiikawa: 'chiikawa.glb',
  hachiware: 'hachiware.glb',
  usagi: 'usagi.glb',
  kurimanju: 'kurimanju.glb',
  momonga: 'momonga.glb',
  shisa: 'shisa.glb',
  rakko: 'rakko.glb',
  kani: 'furuhonya.glb',
};

const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: '#4A3530',
  side: THREE.BackSide,
});

export interface LoadedModelAsset {
  template: THREE.Group;
  expressionTextures: Record<ExpressionType, THREE.Texture> | null;
}

const characterCache = new Map<CharacterId, LoadedModelAsset>();
let chimeraTemplate: THREE.Group | null = null;
let preloadPromise: Promise<void> | null = null;

/**
 * Parallel-preloads all 8 Chiikawa character GLBs + Chimera GLB from ./models/.
 * Safely resolves even if any individual file fails (falls back gracefully to procedural rig).
 */
export function preloadAllCharacterModels(): Promise<void> {
  if (preloadPromise) return preloadPromise;

  const loader = new GLTFLoader();
  const resolveUrl = (file: string) => `./models/${file}`;

  const tasks: Promise<void>[] = [];

  (Object.keys(MODEL_FILE_MAP) as CharacterId[]).forEach((charId) => {
    const url = resolveUrl(MODEL_FILE_MAP[charId]);
    tasks.push(
      new Promise<void>((resolve) => {
        loader.load(
          url,
          (gltf) => {
            try {
              const asset = processCharacterGltf(charId, gltf.scene);
              characterCache.set(charId, asset);
            } catch {
              // Ignore malformed asset and allow procedural fallback
            }
            resolve();
          },
          undefined,
          () => resolve()
        );
      })
    );
  });

  // Also preload the authentic 3D Chimera model for the Blue-Shell item!
  tasks.push(
    new Promise<void>((resolve) => {
      loader.load(
        resolveUrl('chimera.glb'),
        (gltf) => {
          try {
            const root = gltf.scene;
            upgradeGlbMaterialsAndOutline(root, false);
            chimeraTemplate = root;
          } catch {
            // Fallback to procedural chimera
          }
          resolve();
        },
        undefined,
        () => resolve()
      );
    })
  );

  preloadPromise = Promise.all(tasks).then(() => undefined);
  return preloadPromise;
}

export function getLoadedCharacterAsset(id: CharacterId): LoadedModelAsset | null {
  return characterCache.get(id) ?? null;
}

export function cloneChimeraModel(): THREE.Group | null {
  if (!chimeraTemplate) return null;
  const clone = chimeraTemplate.clone(true);
  clone.scale.setScalar(0.95);
  return clone;
}

/**
 * Normalizes scale, upgrades materials to velvety plush PBR + subtle toon outline,
 * recenter limb/ear/tail pivots so animations bend naturally around joints,
 * and derives 6 dynamic expression textures from the authentic base UV texture!
 */
function processCharacterGltf(id: CharacterId, scene: THREE.Group): LoadedModelAsset {
  let baseHeadTex: THREE.Texture | null = null;

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material as THREE.MeshStandardMaterial | undefined;
    if (mat && mat.map && !baseHeadTex) {
      baseHeadTex = mat.map;
    }
  });

  // Re-center limb / ear / tail pivots FIRST so the normal-extruded outline inherits exact joint origins!
  recenterJointPivot(scene, 'Ear_L', 'bottom');
  recenterJointPivot(scene, 'Ear_R', 'bottom');
  recenterJointPivot(scene, 'EarInner_L', 'bottom');
  recenterJointPivot(scene, 'EarInner_R', 'bottom');
  recenterJointPivot(scene, 'Arm_L', 'inner_top');
  recenterJointPivot(scene, 'Arm_R', 'inner_top');
  recenterJointPivot(scene, 'Tail', 'front');
  recenterJointPivot(scene, 'Tail_Big', 'front');

  upgradeGlbMaterialsAndOutline(scene, id === 'kurimanju');

  const expressionTextures = baseHeadTex ? buildDynamicExpressionVariants(id, baseHeadTex) : null;
  return { template: scene, expressionTextures };
}

/**
 * Creates a uniform world-space inverted-hull outline geometry by extruding vertices
 * along welded smooth normals (prevents UV-seam cracks and uneven scaling on off-center meshes!).
 */
function createNormalExtrudedOutlineGeometry(
  srcGeo: THREE.BufferGeometry,
  thickness: number
): THREE.BufferGeometry {
  const posAttr = srcGeo.getAttribute('position');
  let normAttr = srcGeo.getAttribute('normal');
  if (!normAttr) {
    srcGeo.computeVertexNormals();
    normAttr = srcGeo.getAttribute('normal');
  }

  // Weld smooth normals across identical vertex positions (closes UV seam splits cleanly)
  const smoothMap = new Map<string, [number, number, number]>();
  const count = posAttr.count;
  const keys = new Array<string>(count);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
    keys[i] = key;

    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    const acc = smoothMap.get(key);
    if (acc) {
      acc[0] += nx;
      acc[1] += ny;
      acc[2] += nz;
    } else {
      smoothMap.set(key, [nx, ny, nz]);
    }
  }

  const outPos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const acc = smoothMap.get(keys[i])!;
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    outPos[i * 3] = posAttr.getX(i) + (acc[0] / len) * thickness;
    outPos[i * 3 + 1] = posAttr.getY(i) + (acc[1] / len) * thickness;
    outPos[i * 3 + 2] = posAttr.getZ(i) + (acc[2] / len) * thickness;
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  if (srcGeo.index) {
    outGeo.setIndex(srcGeo.index.clone());
  }
  return outGeo;
}

function upgradeGlbMaterialsAndOutline(root: THREE.Group, glazedCap: boolean): void {
  const tex = getProceduralTextures();
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });

  for (const mesh of meshes) {
    const oldMat = mesh.material as THREE.MeshStandardMaterial;
    const isTextured = Boolean(oldMat?.map);
    const col = oldMat?.color ? oldMat.color.clone() : new THREE.Color('#FFFFFF');

    if (isTextured && oldMat.map) {
      oldMat.map.colorSpace = THREE.SRGBColorSpace;
      oldMat.map.needsUpdate = true;
    }

    const upgraded = new THREE.MeshPhysicalMaterial({
      color: isTextured ? new THREE.Color('#FFFFFF') : col,
      map: isTextured ? oldMat.map : null,
      normalMap: tex.plushNormal,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: glazedCap && !isTextured ? 0.45 : 0.78,
      metalness: 0.0,
      sheen: 0.36,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color('#FFF8FA'),
      clearcoat: glazedCap && !isTextured ? 0.3 : 0.0,
    });

    mesh.material = upgraded;
    mesh.castShadow = true;
    mesh.receiveShadow = false;

    // Add uniform storybook cocoa-brown toon contour via welded-normal extrusion!
    const n = mesh.name || '';
    if (!n.includes('Inner') && !n.includes('EarInner')) {
      const outlineThickness = n === 'Head' ? 0.0145 : 0.013;
      const outlineGeo = createNormalExtrudedOutlineGeometry(mesh.geometry, outlineThickness);
      const outline = new THREE.Mesh(outlineGeo, OUTLINE_MAT);
      outline.name = '__outline__';
      outline.renderOrder = -1;
      mesh.add(outline);
    }
  }
}

function recenterJointPivot(
  root: THREE.Group,
  nodeName: string,
  anchorMode: 'bottom' | 'inner_top' | 'front'
): void {
  const obj = root.getObjectByName(nodeName);
  if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;

  obj.geometry = obj.geometry.clone();
  obj.geometry.computeBoundingBox();
  const bb = obj.geometry.boundingBox;
  if (!bb) return;

  const center = new THREE.Vector3();
  bb.getCenter(center);

  const pivot = new THREE.Vector3(center.x, center.y, center.z);
  if (anchorMode === 'bottom') {
    pivot.y = bb.min.y + 0.02;
  } else if (anchorMode === 'inner_top') {
    pivot.x = center.x < 0 ? bb.max.x - 0.03 : bb.min.x + 0.03;
    pivot.y = bb.max.y - 0.04;
  } else if (anchorMode === 'front') {
    pivot.z = bb.max.z - 0.03;
  }

  obj.geometry.translate(-pivot.x, -pivot.y, -pivot.z);
  obj.position.add(pivot);

  // Sync outline child geometry to match translated mesh!
  const outline = obj.getObjectByName('__outline__');
  if (outline instanceof THREE.Mesh) {
    outline.geometry = obj.geometry;
  }
}

/**
 * Uses the authentic GLB UV head texture as the 'normal' expression and creates
 * 5 expressive animated face variants (boost, drift, hit, win, taunt) while
 * preserving each character's exact forehead bangs, scars, ears, and cheek colors!
 */
function buildDynamicExpressionVariants(
  id: CharacterId,
  baseTex: THREE.Texture
): Record<ExpressionType, THREE.Texture> | null {
  const img = baseTex.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined;
  if (!img || !('width' in img) || !img.width) return null;

  const w = img.width;
  const h = img.height;

  // Sample exact face background skin color right below the mouth on the original UV texture!
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = w;
  probeCanvas.height = h;
  const pCtx = probeCanvas.getContext('2d')!;
  pCtx.drawImage(img, 0, 0, w, h);
  const samplePx = pCtx.getImageData(Math.floor(w * 0.5), Math.floor(h * 0.56), 1, 1).data;
  const skinHex = `rgb(${samplePx[0]}, ${samplePx[1]}, ${samplePx[2]})`;

  const makeVariant = (expr: ExpressionType): THREE.Texture => {
    if (expr === 'normal') return baseTex;

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);

    const sx = w / 1024;
    const sy = h / 512;
    const ink = '#332421';

    // Cleanly mask ONLY the eyes & mouth center patch with the exact sampled cheek/skin color!
    // Keeps forehead bangs (Hachiware/Shisa/Momonga/Kurimanju), Rakko's forehead X-scar, and rosy hatched cheeks intact!
    ctx.fillStyle = skinHex;
    // Left eye mask
    ctx.beginPath();
    ctx.ellipse(456 * sx, 222 * sy, 26 * sx, 24 * sy, 0, 0, Math.PI * 2);
    ctx.fill();
    // Right eye mask
    ctx.beginPath();
    ctx.ellipse(568 * sx, 222 * sy, 26 * sx, 24 * sy, 0, 0, Math.PI * 2);
    ctx.fill();
    // Mouth mask
    ctx.beginPath();
    ctx.ellipse(512 * sx, 250 * sy, 24 * sx, 24 * sy, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const lx = 456 * sx;
    const rx = 568 * sx;
    const ey = 222 * sy;
    const mx = 512 * sx;
    const my = 244 * sy;

    if (expr === 'boost') {
      // Sparkling star-eyes + joyful open mouth!
      for (const ex of [lx, rx]) {
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(ex, ey, 19 * sx, 0, Math.PI * 2);
        ctx.fill();
        drawStar(ctx, ex, ey, 13 * sx, '#FFF078');
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex - 6 * sx, ey - 6 * sy, 4.5 * sx, 0, Math.PI * 2);
        ctx.fill();
      }
      drawOpenHappyMouth(ctx, mx, my, sx, sy, ink);
    } else if (expr === 'win') {
      // Joyful curved ^_^ eyes + happy open mouth!
      ctx.lineWidth = 8.5 * sx;
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        ctx.arc(ex, ey + 8 * sy, 18 * sx, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
      drawOpenHappyMouth(ctx, mx, my, sx, sy, ink);
    } else if (expr === 'drift') {
      // Focused determined eyes + cute ":3" grit grin!
      for (const [ex, tilt] of [
        [lx, -0.18],
        [rx, 0.18],
      ] as const) {
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.ellipse(ex, ey + 2 * sy, 18 * sx, 14 * sy, tilt, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex - 4 * sx, ey - 2 * sy, 5 * sx, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineWidth = 6.5 * sx;
      ctx.beginPath();
      ctx.moveTo(mx - 16 * sx, my + 4 * sy);
      ctx.quadraticCurveTo(mx - 6 * sx, my + 12 * sy, mx, my + 3 * sy);
      ctx.quadraticCurveTo(mx + 6 * sx, my + 12 * sy, mx + 16 * sx, my + 4 * sy);
      ctx.stroke();
    } else if (expr === 'hit') {
      // Classic Chiikawa teary "> <" crying face with blue teardrops!
      ctx.lineWidth = 8 * sx;
      ctx.beginPath();
      ctx.moveTo(lx - 17 * sx, ey - 12 * sy);
      ctx.lineTo(lx + 9 * sx, ey);
      ctx.lineTo(lx - 17 * sx, ey + 12 * sy);
      ctx.moveTo(rx + 17 * sx, ey - 12 * sy);
      ctx.lineTo(rx - 9 * sx, ey);
      ctx.lineTo(rx + 17 * sx, ey + 12 * sy);
      ctx.stroke();

      // Sparkling cartoon tear drops
      ctx.fillStyle = '#6ED6FA';
      for (const [tx, ty] of [
        [lx - 22 * sx, ey + 18 * sy],
        [rx + 22 * sx, ey + 18 * sy],
      ]) {
        ctx.beginPath();
        ctx.arc(tx, ty, 7.5 * sx, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(tx - 2 * sx, ty - 2 * sy, 2.5 * sx, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6ED6FA';
      }

      // Wobbly crying mouth
      ctx.fillStyle = '#F5849E';
      ctx.lineWidth = 6 * sx;
      ctx.beginPath();
      ctx.ellipse(mx, my + 9 * sy, 14 * sx, 16 * sy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expr === 'taunt') {
      // Mischievous cheeky wink + wide grin (or blissful sip for Kurimanju!)
      ctx.lineWidth = 8 * sx;
      if (id === 'kurimanju') {
        for (const ex of [lx, rx]) {
          ctx.beginPath();
          ctx.arc(ex, ey + 2 * sy, 15 * sx, Math.PI * 0.15, Math.PI * 0.85);
          ctx.stroke();
        }
      } else {
        // Playful wink on left eye, bright sparkly eye on right!
        ctx.beginPath();
        ctx.arc(lx, ey + 6 * sy, 17 * sx, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();

        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(rx, ey, 18 * sx, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(rx - 5 * sx, ey - 5 * sy, 6 * sx, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(rx + 4 * sx, ey + 6 * sy, 3 * sx, 0, Math.PI * 2);
        ctx.fill();
      }
      drawOpenHappyMouth(ctx, mx, my, sx, sy, ink);
    }

    const outTex = new THREE.CanvasTexture(c);
    outTex.colorSpace = THREE.SRGBColorSpace;
    outTex.flipY = baseTex.flipY;
    outTex.wrapS = baseTex.wrapS;
    outTex.wrapT = baseTex.wrapT;
    outTex.needsUpdate = true;
    return outTex;
  };

  return {
    normal: makeVariant('normal'),
    boost: makeVariant('boost'),
    drift: makeVariant('drift'),
    hit: makeVariant('hit'),
    win: makeVariant('win'),
    taunt: makeVariant('taunt'),
  };
}

function drawOpenHappyMouth(
  ctx: CanvasRenderingContext2D,
  mx: number,
  my: number,
  sx: number,
  sy: number,
  ink: string
): void {
  ctx.fillStyle = '#F5849E';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 6 * sx;
  ctx.beginPath();
  ctx.moveTo(mx - 17 * sx, my);
  ctx.quadraticCurveTo(mx, my + 5 * sy, mx + 17 * sx, my);
  ctx.quadraticCurveTo(mx + 14 * sx, my + 24 * sy, mx, my + 24 * sy);
  ctx.quadraticCurveTo(mx - 14 * sx, my + 24 * sy, mx - 17 * sx, my);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.28, y - r * 0.28);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + r * 0.28, y + r * 0.28);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.28, y + r * 0.28);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - r * 0.28, y - r * 0.28);
  ctx.closePath();
  ctx.fill();
}
