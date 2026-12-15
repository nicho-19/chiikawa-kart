import * as THREE from 'three';
import { CHARACTERS } from '../data/characters';
import { CharacterId, ExpressionType } from '../types/game';

const EXPRESSIONS: ExpressionType[] = ['normal', 'boost', 'drift', 'hit', 'win', 'taunt'];

const faceCache = new Map<CharacterId, Record<ExpressionType, THREE.CanvasTexture>>();

export function getCharacterFaceTextures(
  id: CharacterId
): Record<ExpressionType, THREE.CanvasTexture> {
  const existing = faceCache.get(id);
  if (existing) return existing;

  const map = {} as Record<ExpressionType, THREE.CanvasTexture>;
  for (const expr of EXPRESSIONS) {
    map[expr] = renderFaceTexture(id, expr);
  }
  faceCache.set(id, map);
  return map;
}

function renderFaceTexture(id: CharacterId, expr: ExpressionType): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 768, 768);
  // Crisp high-DPI 1.5x coordinate scale for razor-sharp storybook eyes & linework!
  ctx.scale(1.5, 1.5);

  const cfg = CHARACTERS[id];
  const ink = '#3A2A28';

  // Character-faithful forehead markings from the official Chiikawa chart!
  if (id === 'hachiware') {
    // Classic split blue bangs forming the signature inverted-V "Hachi" forehead!
    ctx.fillStyle = '#6EAEE0';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(512, 0);
    ctx.lineTo(512, 168);
    ctx.quadraticCurveTo(375, 160, 256, 78);
    ctx.quadraticCurveTo(137, 160, 0, 168);
    ctx.closePath();
    ctx.fill();

    // Hand-drawn brown outline along the bangs edge
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, 168);
    ctx.quadraticCurveTo(137, 160, 256, 78);
    ctx.quadraticCurveTo(375, 160, 512, 168);
    ctx.stroke();
  } else if (id === 'kurimanju') {
    // Smooth roasted-chestnut brown cap across top forehead
    ctx.fillStyle = '#9E6B42';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(512, 0);
    ctx.lineTo(512, 128);
    ctx.quadraticCurveTo(256, 178, 0, 128);
    ctx.closePath();
    ctx.fill();
  } else if (id === 'momonga') {
    // Momonga's cute three pale-blue forehead fur wisps!
    ctx.strokeStyle = '#9BC2E6';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    for (const [fx, fy] of [
      [228, 172],
      [256, 162],
      [284, 172],
    ]) {
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx, fy + 26);
      ctx.stroke();
    }
  } else if (id === 'rakko') {
    // Master Rakko's iconic heroic diagonal forehead scar!
    ctx.strokeStyle = ink;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(318, 118);
    ctx.lineTo(278, 176);
    ctx.stroke();
    // Little cross-stitch hatch marks
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(298, 130);
    ctx.lineTo(314, 142);
    ctx.moveTo(286, 148);
    ctx.lineTo(302, 160);
    ctx.stroke();
  }

  // Soft storybook rosy cheeks
  const drawCheek = (cx: number, cy: number, rx: number, ry: number, alpha = 0.72) => {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    g.addColorStop(0, cfg.blushColor);
    g.addColorStop(0.65, cfg.blushColor + '88');
    g.addColorStop(1, cfg.blushColor + '00');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const cheekAlpha = expr === 'win' || expr === 'boost' || expr === 'taunt' ? 0.9 : 0.72;
  drawCheek(136, 298, 46, 28, cheekAlpha);
  drawCheek(376, 298, 46, 28, cheekAlpha);

  // Signature Chiikawa hand-drawn diagonal cheek hatch lines!
  ctx.strokeStyle = 'rgba(235, 108, 135, 0.5)';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  for (const baseX of [120, 360]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(baseX + i * 14, 290);
      ctx.lineTo(baseX + i * 14 - 4, 306);
      ctx.stroke();
    }
  }

  const eyeY = 238;
  const leftEyeX = 184;
  const rightEyeX = 328;

  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Character-specific eyebrows
  drawEyebrows(ctx, id, expr, ink);

  // Eyes by expression & character personality
  if (expr === 'normal') {
    if (id === 'kurimanju') {
      // Kurimanju's signature chill horizontal sleepy eyes
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ctx.moveTo(leftEyeX - 20, eyeY + 4);
      ctx.lineTo(leftEyeX + 18, eyeY + 4);
      ctx.moveTo(rightEyeX - 18, eyeY + 4);
      ctx.lineTo(rightEyeX + 20, eyeY + 4);
      ctx.stroke();
    } else if (id === 'momonga') {
      drawMomongaEye(ctx, leftEyeX, eyeY, ink, -1);
      drawMomongaEye(ctx, rightEyeX, eyeY, ink, 1);
    } else if (id === 'shisa' || id === 'rakko') {
      drawCuteEye(ctx, leftEyeX, eyeY, 24, ink, false);
      drawCuteEye(ctx, rightEyeX, eyeY, 24, ink, false);
    } else {
      drawCuteEye(ctx, leftEyeX, eyeY, 21, ink, id === 'usagi');
      drawCuteEye(ctx, rightEyeX, eyeY, 21, ink, id === 'usagi');
    }
  } else if (expr === 'boost') {
    drawStarEye(ctx, leftEyeX, eyeY, 25, ink);
    drawStarEye(ctx, rightEyeX, eyeY, 25, ink);
  } else if (expr === 'drift') {
    drawFocusedEye(ctx, leftEyeX, eyeY, 22, ink, -1);
    drawFocusedEye(ctx, rightEyeX, eyeY, 22, ink, 1);
  } else if (expr === 'taunt') {
    // Expressive personality-packed TAUNT eyes!
    if (id === 'usagi' || id === 'momonga') {
      // Cheeky smug wink / mischievous half-lids!
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(leftEyeX, eyeY + 8, 22, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      drawCuteEye(ctx, rightEyeX, eyeY, 24, ink, true);
      drawTinySparkle(ctx, 412, 206, 16, '#F7D24B');
    } else if (id === 'kurimanju') {
      // Blissful relaxed "Haaa~!" after a sip
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ctx.arc(leftEyeX, eyeY + 6, 20, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rightEyeX, eyeY + 6, 20, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    } else if (id === 'rakko') {
      // Cool heroic glint!
      drawFocusedEye(ctx, leftEyeX, eyeY, 23, ink, -1);
      drawFocusedEye(ctx, rightEyeX, eyeY, 23, ink, 1);
      drawTinySparkle(ctx, 404, 186, 20, '#FFE46B');
    } else {
      // Joyful sparkling wink!
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(leftEyeX, eyeY + 10, 22, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      drawStarEye(ctx, rightEyeX, eyeY, 24, ink);
    }
  } else if (expr === 'hit') {
    // Teary crying > < eyes + big storybook teardrops
    ctx.lineWidth = 10.5;
    ctx.beginPath();
    ctx.moveTo(leftEyeX - 24, eyeY - 16);
    ctx.lineTo(leftEyeX + 12, eyeY);
    ctx.lineTo(leftEyeX - 24, eyeY + 16);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(rightEyeX + 24, eyeY - 16);
    ctx.lineTo(rightEyeX - 12, eyeY);
    ctx.lineTo(rightEyeX + 24, eyeY + 16);
    ctx.stroke();

    ctx.fillStyle = '#7FD6FA';
    for (const [tx, ty, rot] of [
      [leftEyeX - 38, eyeY + 34, -0.5],
      [rightEyeX + 38, eyeY + 34, 0.5],
    ]) {
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(14, 6, 0, 18);
      ctx.quadraticCurveTo(-14, 6, 0, -16);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-3, 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (expr === 'win') {
    ctx.lineWidth = 10.5;
    for (const ex of [leftEyeX, rightEyeX]) {
      ctx.beginPath();
      ctx.arc(ex, eyeY + 12, 23, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    drawTinySparkle(ctx, 102, 222, 14, '#F8D458');
    drawTinySparkle(ctx, 410, 222, 14, '#F8D458');
  }

  // Mouth
  drawMouth(ctx, id, expr, ink);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawEyebrows(
  ctx: CanvasRenderingContext2D,
  id: CharacterId,
  expr: ExpressionType,
  ink: string
) {
  const by = 188;

  if (id === 'shisa') {
    // Shisa's iconic chunky warm-orange lion eyebrows!
    ctx.fillStyle = '#E5964C';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 6;
    for (const [bx, rot] of [
      [182, expr === 'drift' ? 0.24 : -0.14],
      [330, expr === 'drift' ? -0.24 : 0.14],
    ]) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.roundRect(-28, -12, 56, 22, 10);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    return;
  }

  ctx.strokeStyle = ink;
  ctx.lineWidth = id === 'rakko' ? 9 : 6.5;

  if (expr === 'drift' || (expr === 'taunt' && id === 'rakko')) {
    ctx.beginPath();
    ctx.moveTo(156, by - 4);
    ctx.lineTo(206, by + 10);
    ctx.moveTo(356, by - 4);
    ctx.lineTo(306, by + 10);
    ctx.stroke();
  } else if (expr === 'hit') {
    ctx.beginPath();
    ctx.moveTo(154, by + 12);
    ctx.lineTo(202, by - 6);
    ctx.moveTo(358, by + 12);
    ctx.lineTo(310, by - 6);
    ctx.stroke();
  } else if (id === 'chiikawa' || id === 'hachiware' || id === 'rakko' || id === 'kani') {
    ctx.beginPath();
    ctx.moveTo(164, by + 2);
    ctx.quadraticCurveTo(186, by - 8, 204, by);
    ctx.moveTo(348, by + 2);
    ctx.quadraticCurveTo(326, by - 8, 308, by);
    ctx.stroke();
  }
}

function drawMomongaEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ink: string,
  side: -1 | 1
) {
  // Momonga's signature glossy, slightly droopy cute-bratty eyes
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 26, 20, side * -0.16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x - 7, y - 3, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + 8, y + 8, 4.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawCuteEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  ink: string,
  mischievous: boolean
) {
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.92, mischievous ? r * 0.86 : r * 1.02, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.3, r * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + r * 0.24, y + r * 0.32, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function drawStarEye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, ink: string) {
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  drawTinySparkle(ctx, x, y, r * 0.72, '#FBE97A');
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
}

function drawFocusedEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  ink: string,
  side: -1 | 1
) {
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, r * 0.95, r * 0.78, side * -0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x - r * 0.25, y - r * 0.12, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
}

function drawMouth(
  ctx: CanvasRenderingContext2D,
  id: CharacterId,
  expr: ExpressionType,
  ink: string
) {
  const mx = 256;
  const my = 286;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 8.5;

  // Cute tiny dot nose for Rakko / Kurimanju
  if (id === 'rakko' || id === 'kurimanju') {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(mx, my - 10, 7, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (expr === 'boost' || expr === 'win' || (expr === 'taunt' && id !== 'rakko')) {
    ctx.fillStyle = '#F5849E';
    ctx.beginPath();
    ctx.moveTo(mx - 26, my - 2);
    ctx.quadraticCurveTo(mx, my + 8, mx + 26, my - 2);
    ctx.quadraticCurveTo(mx + 22, my + 42, mx, my + 42);
    ctx.quadraticCurveTo(mx - 22, my + 42, mx - 26, my - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F9B4C4';
    ctx.beginPath();
    ctx.ellipse(mx, my + 28, 12, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expr === 'hit') {
    ctx.fillStyle = '#F5849E';
    ctx.beginPath();
    ctx.ellipse(mx, my + 16, 20, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'drift' || (expr === 'taunt' && id === 'rakko')) {
    ctx.beginPath();
    ctx.moveTo(mx - 22, my + 8);
    ctx.quadraticCurveTo(mx - 8, my + 18, mx, my + 6);
    ctx.quadraticCurveTo(mx + 8, my + 18, mx + 22, my + 8);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(mx - 24, my + 4);
    ctx.quadraticCurveTo(mx - 12, my + 20, mx, my + 6);
    ctx.quadraticCurveTo(mx + 12, my + 20, mx + 24, my + 4);
    ctx.stroke();
  }
}

function drawTinySparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string
) {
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
