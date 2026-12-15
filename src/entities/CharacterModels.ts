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

const MANGA_INK = '#3B2824';

const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: '#46312C',
  side: THREE.BackSide,
});

export interface LoadedModelAsset {
  template: THREE.Group;
  expressionTextures: Record<ExpressionType, THREE.Texture>;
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

  // Also preload the 3D Chimera model for the Blue-Shell item
  tasks.push(
    new Promise<void>((resolve) => {
      loader.load(
        resolveUrl('chimera.glb'),
        (gltf) => {
          try {
            const root = gltf.scene;
            upgradeGlbMaterialsAndOutline(root, null, null);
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
 * Processes each GLB character:
 * 1. Recenters limb/ear/tail pivots so animations bend naturally around joints.
 * 2. Paints 100% manga-faithful Nagano-style 2048x1024 UV head textures for all 6 expressions.
 * 3. Corrects limb/ear/tail colors to match the official Chiikawa manga palette (e.g. fluffy white Rakko,
 *    sky-blue tail & white ears on Momonga, warm golden mane on Shisa).
 * 4. Adds velvety plush PBR shading + uniform welded-normal storybook ink outline.
 */
function processCharacterGltf(id: CharacterId, scene: THREE.Group): LoadedModelAsset {
  let baseFlipY = false;
  let baseWrapS: THREE.Wrapping = THREE.RepeatWrapping;
  let baseWrapT: THREE.Wrapping = THREE.RepeatWrapping;

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material as THREE.MeshStandardMaterial | undefined;
    if (mat && mat.map) {
      baseFlipY = mat.map.flipY;
      baseWrapS = mat.map.wrapS;
      baseWrapT = mat.map.wrapT;
    }
  });

  // Re-center limb / ear / tail pivots FIRST so the normal-extruded outline inherits exact joint origins
  recenterJointPivot(scene, 'Ear_L', 'bottom');
  recenterJointPivot(scene, 'Ear_R', 'bottom');
  recenterJointPivot(scene, 'EarInner_L', 'bottom');
  recenterJointPivot(scene, 'EarInner_R', 'bottom');
  recenterJointPivot(scene, 'Arm_L', 'inner_top');
  recenterJointPivot(scene, 'Arm_R', 'inner_top');
  recenterJointPivot(scene, 'Tail', 'front');
  recenterJointPivot(scene, 'Tail_Big', 'front');

  const expressionTextures = buildMangaExpressionSet(id, baseFlipY, baseWrapS, baseWrapT);
  upgradeGlbMaterialsAndOutline(scene, id, expressionTextures.normal);

  return { template: scene, expressionTextures };
}

/**
 * Creates a uniform world-space inverted-hull outline geometry by extruding vertices
 * along welded smooth normals (prevents UV-seam cracks and uneven scaling on off-center meshes).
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

/**
 * Manga-accurate limb / ear / tail color overrides so every character matches Nagano's official illustration!
 */
function getMangaPartColorOverride(
  id: CharacterId | null,
  nodeName: string,
  fallback: THREE.Color
): THREE.Color {
  if (!id) return fallback;
  if (id === 'chiikawa') return new THREE.Color('#FFFEFC');
  if (id === 'hachiware') {
    if (nodeName.startsWith('Ear') || nodeName === 'Tail') return new THREE.Color('#80ACC8');
    return new THREE.Color('#FFFEFC');
  }
  if (id === 'usagi') {
    if (nodeName.startsWith('EarInner')) return new THREE.Color('#F8C2CE');
    if (nodeName === 'Tail') return new THREE.Color('#FFFBF0');
    return new THREE.Color('#FFF1C9');
  }
  if (id === 'kurimanju') {
    if (nodeName === 'Tail') return new THREE.Color('#975D38');
    return new THREE.Color('#F9ECCF');
  }
  if (id === 'momonga') {
    // Official manga Momonga: pure snowy-white body/ears + fluffy pale sky-blue tail!
    if (nodeName === 'Tail_Big' || nodeName === 'Tail') return new THREE.Color('#CAE4F7');
    return new THREE.Color('#FDFEFF');
  }
  if (id === 'shisa') {
    if (nodeName.startsWith('Mane') || nodeName.startsWith('Ear') || nodeName === 'Tail') {
      return new THREE.Color('#E6A259');
    }
    return new THREE.Color('#FDF0CE');
  }
  if (id === 'rakko') {
    // Official manga Rakko: fluffy creamy-white fur all over + dark brown sword sheath & gold hilt!
    if (nodeName === 'Sword_Sheath') return new THREE.Color('#5A433C');
    if (nodeName === 'Sword_Hilt') return new THREE.Color('#F5CF6B');
    return new THREE.Color('#FCF9F2');
  }
  if (id === 'kani') {
    if (nodeName.startsWith('Crab_')) return new THREE.Color('#E8686E');
    return new THREE.Color('#FCE0E8');
  }
  return fallback;
}

function upgradeGlbMaterialsAndOutline(
  root: THREE.Group,
  id: CharacterId | null,
  headTexture: THREE.Texture | null
): void {
  const tex = getProceduralTextures();
  const glazedCap = id === 'kurimanju';
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });

  for (const mesh of meshes) {
    const oldMat = mesh.material as THREE.MeshStandardMaterial;
    const isHeadTextured = Boolean(oldMat?.map) || mesh.name === 'Head';
    const rawCol = oldMat?.color ? oldMat.color.clone() : new THREE.Color('#FFFFFF');
    const finalCol = getMangaPartColorOverride(id, mesh.name, rawCol);

    const activeMap = isHeadTextured && headTexture ? headTexture : oldMat?.map ?? null;
    if (activeMap) {
      activeMap.colorSpace = THREE.SRGBColorSpace;
      activeMap.needsUpdate = true;
    }

    const isMetallicProp = mesh.name === 'Sword_Hilt';
    const upgraded = new THREE.MeshPhysicalMaterial({
      color: activeMap ? new THREE.Color('#FFFFFF') : finalCol,
      map: activeMap,
      normalMap: isMetallicProp ? null : tex.plushNormal,
      normalScale: new THREE.Vector2(0.1, 0.1),
      roughness: isMetallicProp ? 0.28 : glazedCap && !activeMap ? 0.48 : 0.82,
      metalness: isMetallicProp ? 0.55 : 0.0,
      sheen: isMetallicProp ? 0.0 : 0.28,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color('#FFF9FB'),
      clearcoat: glazedCap && !activeMap ? 0.22 : 0.0,
    });

    mesh.material = upgraded;
    mesh.castShadow = true;
    mesh.receiveShadow = false;

    const n = mesh.name || '';
    if (!n.includes('Inner') && !n.includes('EarInner')) {
      const outlineThickness = n === 'Head' ? 0.0155 : 0.0135;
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
}

// ============================================================================
// 100% Nagano Chiikawa Manga-Faithful 2048x1024 UV Face & Head Paint Engine
// ============================================================================

function buildMangaExpressionSet(
  id: CharacterId,
  flipY: boolean,
  wrapS: THREE.Wrapping,
  wrapT: THREE.Wrapping
): Record<ExpressionType, THREE.Texture> {
  const make = (expr: ExpressionType): THREE.Texture => {
    const canvas = document.createElement('canvas');
    // High-DPI 2048x1024 rendered in logical 1024x512 equirectangular UV coordinates!
    canvas.width = 2048;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(2, 2);

    paintMangaHeadBase(ctx, id);
    paintMangaCheeks(ctx, id, expr);
    paintMangaBrowsAndMarks(ctx, id, expr);
    paintMangaEyes(ctx, id, expr);
    paintMangaMouth(ctx, id, expr);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = flipY;
    tex.wrapS = wrapS;
    tex.wrapT = wrapT;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    normal: make('normal'),
    boost: make('boost'),
    drift: make('drift'),
    hit: make('hit'),
    win: make('win'),
    taunt: make('taunt'),
  };
}

/**
 * Paints the character's exact manga fur base, hair bangs, roasted cap, or belt markings.
 * Logical coordinates: 1024 x 512 (face center at x=512, y=224).
 */
function paintMangaHeadBase(ctx: CanvasRenderingContext2D, id: CharacterId): void {
  const baseColors: Record<CharacterId, string> = {
    chiikawa: '#FFFEFC',
    hachiware: '#FFFEFC',
    usagi: '#FFF1C9',
    kurimanju: '#F9ECCF',
    momonga: '#FDFEFF',
    shisa: '#FDF0CE',
    rakko: '#FCF9F2',
    kani: '#FCE0E8',
  };

  ctx.fillStyle = baseColors[id];
  ctx.fillRect(0, 0, 1024, 512);

  ctx.strokeStyle = MANGA_INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (id === 'hachiware') {
    // Classic crisp slate-blue Hachiware M/V-parted bangs with clean Nagano outline!
    ctx.fillStyle = '#80ACC8';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(1024, 0);
    ctx.lineTo(1024, 158);
    ctx.bezierCurveTo(840, 158, 690, 174, 628, 168);
    ctx.quadraticCurveTo(568, 156, 512, 82);
    ctx.quadraticCurveTo(456, 156, 396, 168);
    ctx.bezierCurveTo(334, 174, 184, 158, 0, 158);
    ctx.closePath();
    ctx.fill();

    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(0, 158);
    ctx.bezierCurveTo(184, 158, 334, 174, 396, 168);
    ctx.quadraticCurveTo(456, 156, 512, 82);
    ctx.quadraticCurveTo(568, 156, 628, 168);
    ctx.bezierCurveTo(690, 174, 840, 158, 1024, 158);
    ctx.stroke();
  } else if (id === 'kurimanju') {
    // Warm glazed chestnut-brown roasted dome cap with gentle curved Nagano hairline!
    const grad = ctx.createLinearGradient(0, 0, 0, 156);
    grad.addColorStop(0, '#8C522E');
    grad.addColorStop(0.65, '#9F623B');
    grad.addColorStop(1, '#925733');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(1024, 0);
    ctx.lineTo(1024, 148);
    ctx.bezierCurveTo(820, 164, 675, 134, 512, 134);
    ctx.bezierCurveTo(349, 134, 204, 164, 0, 148);
    ctx.closePath();
    ctx.fill();

    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(310, 152);
    ctx.quadraticCurveTo(512, 126, 714, 152);
    ctx.stroke();
  } else if (id === 'momonga') {
    // Pure snowy-white head + Momonga's iconic 3 fluffy pale sky-blue forehead tufts (exact manga look!)
    ctx.fillStyle = '#C6E2F6';
    ctx.strokeStyle = '#89A8C2';
    ctx.lineWidth = 3.2;

    const tufts: Array<[number, number, number, number]> = [
      [482, 148, -0.22, 1.0],
      [512, 142, 0.0, 1.15],
      [542, 148, 0.22, 1.0],
    ];
    for (const [tx, ty, rot, sc] of tufts) {
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(rot);
      ctx.scale(sc, sc);
      ctx.beginPath();
      ctx.moveTo(-10, 16);
      ctx.quadraticCurveTo(-8, -8, 0, -14);
      ctx.quadraticCurveTo(8, -8, 10, 16);
      ctx.quadraticCurveTo(0, 10, -10, 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Subtle fluffy powder-blue cheek curl accents at far sides of face
    ctx.strokeStyle = '#A8CBE4';
    ctx.lineWidth = 3.5;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(512 + side * 124, 226, 12, side < 0 ? 1.2 : 0.6, side < 0 ? 4.4 : 3.8);
      ctx.stroke();
    }
  } else if (id === 'rakko') {
    // Official manga Rakko: creamy-white fluffy body + dark-brown belt/cape strap around lower torso!
    ctx.fillStyle = '#6E554B';
    ctx.fillRect(0, 388, 1024, 26);
    ctx.strokeStyle = MANGA_INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 388);
    ctx.lineTo(1024, 388);
    ctx.moveTo(0, 414);
    ctx.lineTo(1024, 414);
    ctx.stroke();

    // Small warm cape clasp knot in front
    ctx.fillStyle = '#8A6B5D';
    ctx.beginPath();
    ctx.ellipse(512, 401, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (id === 'kani') {
    // Soft cute scalloped bangs + little red crab headband strip across top
    ctx.fillStyle = '#F6C7D6';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(1024, 0);
    ctx.lineTo(1024, 146);
    ctx.quadraticCurveTo(750, 152, 620, 146);
    ctx.quadraticCurveTo(566, 164, 512, 142);
    ctx.quadraticCurveTo(458, 164, 404, 146);
    ctx.quadraticCurveTo(274, 152, 0, 146);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Soft pastel pink blush ovals with delicate Nagano slanted ink hatch lines (///).
 */
function paintMangaCheeks(
  ctx: CanvasRenderingContext2D,
  id: CharacterId,
  expr: ExpressionType
): void {
  const blushColors: Record<CharacterId, string> = {
    chiikawa: '#FFBFD0',
    hachiware: '#FFC0D0',
    usagi: '#FFBFBE',
    kurimanju: '#F8BCAC',
    momonga: '#FFBFD4',
    shisa: '#FBBBA8',
    rakko: '#F8C4C4',
    kani: '#F9ADC2',
  };

  const isExtraRosy = expr === 'boost' || expr === 'win' || expr === 'taunt' || expr === 'hit';
  const rx = isExtraRosy ? 26 : 23;
  const ry = isExtraRosy ? 13.5 : 12;
  const cy = 242;

  for (const cx of [420, 604]) {
    ctx.fillStyle = blushColors[id];
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3 delicate Nagano diagonal ink hatch strokes
    ctx.strokeStyle = '#4B3430';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    for (const dx of [-8.5, 0, 8.5]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx + 3.2, cy - 5.5);
      ctx.lineTo(cx + dx - 3.2, cy + 5.5);
      ctx.stroke();
    }
  }
}

/**
 * Character-authentic Nagano eyebrows & signature forehead marks (e.g. Shisa's curly brows, Rakko's X-scar).
 */
function paintMangaBrowsAndMarks(
  ctx: CanvasRenderingContext2D,
  id: CharacterId,
  expr: ExpressionType
): void {
  ctx.strokeStyle = MANGA_INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const lx = 464;
  const rx = 560;

  // Rakko's iconic small forehead X-scar stays in every expression!
  if (id === 'rakko') {
    ctx.strokeStyle = '#6D4339';
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(501, 152);
    ctx.lineTo(523, 174);
    ctx.moveTo(523, 152);
    ctx.lineTo(501, 174);
    ctx.stroke();
    ctx.strokeStyle = MANGA_INK;
  }

  // Shisa's iconic thick fluffy curly golden-orange lion-dog eyebrows!
  if (id === 'shisa') {
    const lift = expr === 'boost' || expr === 'win' ? -5 : expr === 'hit' ? 3 : 0;
    const tilt = expr === 'drift' ? 0.18 : expr === 'hit' ? -0.22 : 0.08;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side < 0 ? lx - 2 : rx + 2, 184 + lift);
      ctx.rotate(side * tilt);
      ctx.fillStyle = '#E69F52';
      ctx.strokeStyle = MANGA_INK;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      // Cute 3-lobe fluffy cloud-shaped Shisa brow
      ctx.moveTo(-22, 6);
      ctx.quadraticCurveTo(-24, -8, -10, -8);
      ctx.quadraticCurveTo(0, -13, 10, -8);
      ctx.quadraticCurveTo(24, -8, 22, 6);
      ctx.quadraticCurveTo(10, 10, 0, 7);
      ctx.quadraticCurveTo(-10, 10, -22, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    return;
  }

  // Kurimanju has clean calm hairline without heavy separate brows (just gentle subtle brows on drift/hit)
  if (id === 'kurimanju') {
    if (expr === 'drift' || expr === 'hit') {
      ctx.lineWidth = 4.0;
      const dy = expr === 'hit' ? -4 : 4;
      ctx.beginPath();
      ctx.moveTo(lx - 10, 186 - dy);
      ctx.lineTo(lx + 10, 186 + dy);
      ctx.moveTo(rx + 10, 186 - dy);
      ctx.lineTo(rx - 10, 186 + dy);
      ctx.stroke();
    }
    return;
  }

  // Standard delicate Nagano eyebrows per character + expression nuance
  ctx.lineWidth = id === 'rakko' ? 5.2 : 4.2;
  const browY = id === 'usagi' ? 174 : 182;

  if (expr === 'hit') {
    // Worried / crying tilted-up inner brows ("八")
    ctx.beginPath();
    ctx.moveTo(lx - 13, browY + 6);
    ctx.quadraticCurveTo(lx, browY, lx + 11, browY - 5);
    ctx.moveTo(rx + 13, browY + 6);
    ctx.quadraticCurveTo(rx, browY, rx - 11, browY - 5);
    ctx.stroke();
  } else if (expr === 'drift' || id === 'rakko') {
    // Determined inward-angled brows
    const extra = expr === 'drift' ? 3 : 0;
    ctx.beginPath();
    ctx.moveTo(lx - 14, browY - 4 - extra);
    ctx.lineTo(lx + 10, browY + 6 + extra * 0.5);
    ctx.moveTo(rx + 14, browY - 4 - extra);
    ctx.lineTo(rx - 10, browY + 6 + extra * 0.5);
    ctx.stroke();
  } else if (id === 'usagi') {
    // Usagi's lively high arched brows
    const lift = expr === 'boost' || expr === 'taunt' ? -5 : 0;
    ctx.beginPath();
    ctx.arc(lx - 2, browY + 12 + lift, 18, Math.PI * 1.15, Math.PI * 1.78);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx + 2, browY + 12 + lift, 18, Math.PI * 1.22, Math.PI * 1.85);
    ctx.stroke();
  } else if (id === 'hachiware') {
    // Hachiware's signature cute slightly worried/earnest short eyebrows!
    const lift = expr === 'boost' || expr === 'win' ? -4 : 0;
    ctx.beginPath();
    ctx.moveTo(lx - 10, browY + 2 + lift);
    ctx.quadraticCurveTo(lx, browY - 3 + lift, lx + 9, browY - 1 + lift);
    ctx.moveTo(rx + 10, browY + 2 + lift);
    ctx.quadraticCurveTo(rx, browY - 3 + lift, rx - 9, browY - 1 + lift);
    ctx.stroke();
  } else {
    // Chiikawa / Momonga / Kani: tiny dainty curved Nagano brows
    const lift = expr === 'boost' || expr === 'win' ? -4 : 0;
    ctx.beginPath();
    ctx.moveTo(lx - 11, browY + 3 + lift);
    ctx.quadraticCurveTo(lx, browY - 5 + lift, lx + 10, browY + 2 + lift);
    ctx.moveTo(rx + 11, browY + 3 + lift);
    ctx.quadraticCurveTo(rx, browY - 5 + lift, rx - 10, browY + 2 + lift);
    ctx.stroke();
  }
}

/**
 * Draws compact, 100% authentic Nagano Chiikawa eyes tailored to each character's personality!
 */
function paintMangaEyes(
  ctx: CanvasRenderingContext2D,
  id: CharacterId,
  expr: ExpressionType
): void {
  const lx = 464;
  const rx = 560;
  const ey = 219;

  ctx.strokeStyle = MANGA_INK;
  ctx.fillStyle = MANGA_INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. HIT / CRYING — Iconic delicate Chiikawa "> <" scrunched eyes + glistening tiny tear drops!
  if (expr === 'hit') {
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(lx - 12, ey - 8);
    ctx.lineTo(lx + 7, ey);
    ctx.lineTo(lx - 12, ey + 8);
    ctx.moveTo(rx + 12, ey - 8);
    ctx.lineTo(rx - 7, ey);
    ctx.lineTo(rx + 12, ey + 8);
    ctx.stroke();

    // Cute glistening manga tears right at outer eye corners
    for (const [tx, ty] of [
      [lx - 18, ey + 11],
      [rx + 18, ey + 11],
    ]) {
      ctx.fillStyle = '#8AD9FA';
      ctx.strokeStyle = '#539CC0';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(tx, ty, 6.2, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(tx - 1.8, ty - 1.5, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  // 2. KURIMANJU — Always keeps his signature relaxed zen eyes from the manga!
  if (id === 'kurimanju') {
    ctx.lineWidth = 5.2;
    if (expr === 'win' || expr === 'boost') {
      // Happy curved zen arches ◠ ◠
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        ctx.arc(ex, ey + 5, 13, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
    } else if (expr === 'taunt') {
      // Blissful deep "ハーッ" relaxed downward curves ︶ ︶
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        ctx.arc(ex, ey - 5, 13, Math.PI * 0.16, Math.PI * 0.84);
        ctx.stroke();
      }
    } else {
      // Exact manga Kurimanju: calm gentle horizontal relaxed eyes (—  —)
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        ctx.moveTo(ex - 13, ey + 1);
        ctx.quadraticCurveTo(ex, ey - 2, ex + 13, ey + 1);
        ctx.stroke();
      }
    }
    return;
  }

  // 3. WIN — Pure Nagano joyful crescent smiles (◠ ◠)
  if (expr === 'win') {
    ctx.lineWidth = 5.5;
    for (const ex of [lx, rx]) {
      ctx.beginPath();
      ctx.arc(ex, ey + 6, 13.5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    return;
  }

  // 4. MOMONGA — Iconic Nagano half-lidded droopy cute/smug anime eyes!
  if (id === 'momonga') {
    for (const [ex, side] of [
      [lx, -1],
      [rx, 1],
    ] as const) {
      ctx.save();
      ctx.translate(ex, ey);

      // Soft lower rounded eye iris
      ctx.fillStyle = MANGA_INK;
      ctx.beginPath();
      ctx.ellipse(0, 2, 14.5, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cute crisp white upper highlight + soft lower white gleam (Momonga's starry pleading look!)
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-4.2, -1.5, expr === 'taunt' || expr === 'boost' ? 5.2 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(1.5, 7.2, 7.2, 3.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // White upper eyelid mask cutting diagonally across top of eye -> iconic half-lidded Momonga!
      ctx.fillStyle = '#FDFEFF';
      ctx.beginPath();
      ctx.moveTo(-18, -14);
      ctx.lineTo(18, -14);
      ctx.lineTo(18, side > 0 ? -3.5 : -1.0);
      ctx.quadraticCurveTo(0, -6.0, -18, side < 0 ? -3.5 : -1.0);
      ctx.closePath();
      ctx.fill();

      // Crisp dark upper eyelid stroke with tiny outer lash flick
      ctx.strokeStyle = MANGA_INK;
      ctx.lineWidth = 4.4;
      ctx.beginPath();
      ctx.moveTo(-16, side < 0 ? -3.5 : -1.0);
      ctx.quadraticCurveTo(0, -6.2, 16, side > 0 ? -3.5 : -1.0);
      ctx.stroke();

      if (expr === 'boost' || expr === 'taunt') {
        drawTinyWhiteSparkle(ctx, 5.5, 0.5, 3.8);
      }

      ctx.restore();
    }
    return;
  }

  // 5. TAUNT — Character-specific authentic manga expressions (never awkward oversized winks!)
  if (expr === 'taunt' && (id === 'chiikawa' || id === 'hachiware' || id === 'shisa' || id === 'kani')) {
    ctx.lineWidth = 5.4;
    for (const ex of [lx, rx]) {
      ctx.beginPath();
      ctx.arc(ex, ey + 6, 13.5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    return;
  }

  // 6. CLASSIC NAGANO COMPACT SPARKLING EYES (Chiikawa, Hachiware, Usagi, Shisa, Rakko, Kani)
  const isCompactBead = id === 'usagi' || id === 'rakko';
  const eyeRx = isCompactBead ? 13.8 : 15.2;
  const eyeRy = expr === 'drift' ? (isCompactBead ? 12.2 : 13.5) : isCompactBead ? 13.8 : 15.0;

  for (const ex of [lx, rx]) {
    // Rich cocoa-ink oval eye
    ctx.fillStyle = MANGA_INK;
    ctx.beginPath();
    ctx.ellipse(ex, ey, eyeRx, eyeRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Primary crisp white upper-left Nagano highlight dot
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex - 3.6, ey - 3.8, isCompactBead ? 4.8 : 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Delicate thin lower crescent reflection inside bottom rim (authentic anime/manga Chiikawa shine!)
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(ex, ey + 1.2, eyeRx * 0.62, Math.PI * 0.22, Math.PI * 0.78);
    ctx.stroke();

    // Boost sparkle: tiny crisp star gleam inside the eye without inflating eye size!
    if (expr === 'boost' || (expr === 'taunt' && id === 'usagi')) {
      drawTinyWhiteSparkle(ctx, ex + 4.8, ey + 2.4, 4.0);
    }
  }
}

/**
 * Draws compact, delicate Nagano Chiikawa mouths matching the reference manga chart!
 */
function paintMangaMouth(
  ctx: CanvasRenderingContext2D,
  id: CharacterId,
  expr: ExpressionType
): void {
  const mx = 512;
  const my = 240;

  ctx.strokeStyle = MANGA_INK;
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // HIT — Iconic quivering Chiikawa crying mouth (tiny wobbly frown / trembling open mouth)
  if (expr === 'hit') {
    ctx.fillStyle = '#F39CB0';
    ctx.beginPath();
    ctx.moveTo(mx - 10, my + 7);
    ctx.quadraticCurveTo(mx - 4, my + 1, mx, my + 4);
    ctx.quadraticCurveTo(mx + 4, my + 1, mx + 10, my + 7);
    ctx.quadraticCurveTo(mx + 7, my + 17, mx, my + 17);
    ctx.quadraticCurveTo(mx - 7, my + 17, mx - 10, my + 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }

  // BOOST / WIN / ENERGETIC TAUNT — Cute compact Nagano "cat-w + tiny open pink v" happy mouth!
  const isJoyOpen =
    expr === 'boost' ||
    expr === 'win' ||
    (expr === 'taunt' && id !== 'momonga' && id !== 'rakko') ||
    (expr === 'normal' && (id === 'hachiware' || id === 'usagi'));

  if (isJoyOpen) {
    const mouthDepth = id === 'usagi' ? 16.5 : 13.5;
    const mouthHalf = id === 'usagi' ? 11.5 : 10.0;

    // Tiny soft pastel pink open tongue v
    ctx.fillStyle = '#F59BB0';
    ctx.beginPath();
    ctx.moveTo(mx - mouthHalf * 0.78, my + 2);
    ctx.quadraticCurveTo(mx, my + 6, mx + mouthHalf * 0.78, my + 2);
    ctx.quadraticCurveTo(mx + mouthHalf * 0.45, my + mouthDepth, mx, my + mouthDepth);
    ctx.quadraticCurveTo(mx - mouthHalf * 0.45, my + mouthDepth, mx - mouthHalf * 0.78, my + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Signature tiny upper Nagano cat-lip "ω"
    ctx.beginPath();
    ctx.moveTo(mx - mouthHalf, my - 1);
    ctx.quadraticCurveTo(mx - mouthHalf * 0.5, my + 7, mx, my + 1);
    ctx.quadraticCurveTo(mx + mouthHalf * 0.5, my + 7, mx + mouthHalf, my - 1);
    ctx.stroke();
    return;
  }

  // KURIMANJU normal / drift — Calm tiny flat-curved serene smile
  if (id === 'kurimanju') {
    ctx.beginPath();
    ctx.moveTo(mx - 8, my + 3);
    ctx.quadraticCurveTo(mx, my + 7, mx + 8, my + 3);
    ctx.stroke();
    return;
  }

  // RAKKO normal / drift / taunt — Cool, compact determined mouth (subtle confident smirk on taunt)
  if (id === 'rakko') {
    ctx.beginPath();
    if (expr === 'taunt') {
      ctx.moveTo(mx - 9, my + 4);
      ctx.quadraticCurveTo(mx + 1, my + 8, mx + 10, my + 1);
    } else {
      ctx.moveTo(mx - 9, my + 4);
      ctx.quadraticCurveTo(mx, my + 2, mx + 9, my + 4);
    }
    ctx.stroke();
    return;
  }

  // CHIIKAWA / MOMONGA / SHISA / KANI normal & drift — Iconic dainty tiny "ω" cat-smile!
  ctx.beginPath();
  ctx.moveTo(mx - 10.5, my + 1);
  ctx.quadraticCurveTo(mx - 5.2, my + 8.5, mx, my + 2);
  ctx.quadraticCurveTo(mx + 5.2, my + 8.5, mx + 10.5, my + 1);
  ctx.stroke();

  // Tiny cheerful open pink dot for Chiikawa's classic sweet "ω + tiny v" from the manga chart!
  if (id === 'chiikawa' && expr === 'normal') {
    ctx.fillStyle = '#F59BB0';
    ctx.beginPath();
    ctx.moveTo(mx - 4.5, my + 5);
    ctx.quadraticCurveTo(mx, my + 13.5, mx + 4.5, my + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawTinyWhiteSparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number
): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.3, y - r * 0.3);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + r * 0.3, y + r * 0.3);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.3, y + r * 0.3);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - r * 0.3, y - r * 0.3);
  ctx.closePath();
  ctx.fill();
}
