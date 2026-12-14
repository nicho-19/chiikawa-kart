import * as THREE from 'three';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  options: {
    repeatX?: number;
    repeatY?: number;
    srgb?: boolean;
    clamp?: boolean;
  } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (options.clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  } else {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  if (options.repeatX !== undefined || options.repeatY !== undefined) {
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  const isCoarse =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));
  tex.anisotropy = isCoarse ? 2 : 8;
  tex.needsUpdate = true;
  return tex;
}

export interface TextureBundle {
  meadowRoad: THREE.CanvasTexture;
  meadowRoadBump: THREE.CanvasTexture;
  bridgeRoad: THREE.CanvasTexture;
  bridgeRoadBump: THREE.CanvasTexture;
  rainbowRoad: THREE.CanvasTexture;
  rainbowRoadBump: THREE.CanvasTexture;
  curbRedWhite: THREE.CanvasTexture;
  curbPastelStar: THREE.CanvasTexture;
  startChecker: THREE.CanvasTexture;
  meadowGrass: THREE.CanvasTexture;
  meadowGrassBump: THREE.CanvasTexture;
  boostPad: THREE.CanvasTexture;
  rampChevron: THREE.CanvasTexture;
  turnSignLeft: THREE.CanvasTexture;
  turnSignRight: THREE.CanvasTexture;
  skyDay: THREE.CanvasTexture;
  skyNight: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  particleGlow: THREE.CanvasTexture;
  particleStar: THREE.CanvasTexture;
  particleSmoke: THREE.CanvasTexture;
  itemBoxFace: THREE.CanvasTexture;
  shellPattern: THREE.CanvasTexture;
  bannerStripe: THREE.CanvasTexture;
  ramenSign: THREE.CanvasTexture;
  coffeeSign: THREE.CanvasTexture;
  sakeCup: THREE.CanvasTexture;
}

let cachedBundle: TextureBundle | null = null;
const bubbleTexCache = new Map<string, THREE.CanvasTexture>();

export function getProceduralTextures(): TextureBundle {
  if (cachedBundle) return cachedBundle;

  cachedBundle = {
    meadowRoad: makeMeadowRoadTexture(),
    meadowRoadBump: makeNoiseBumpTexture(512, 32),
    bridgeRoad: makeBridgeRoadTexture(),
    bridgeRoadBump: makeBridgeBumpTexture(),
    rainbowRoad: makeRainbowRoadTexture(),
    rainbowRoadBump: makeTileBumpTexture(),
    curbRedWhite: makeCurbTexture('#EC6D86', '#FAF6EE'),
    curbPastelStar: makeCurbTexture('#84C8F2', '#F2A3CE'),
    startChecker: makeStartCheckerTexture(),
    meadowGrass: makeMeadowGrassTexture(),
    meadowGrassBump: makeNoiseBumpTexture(512, 48),
    boostPad: makeBoostPadTexture(),
    rampChevron: makeRampChevronTexture(),
    turnSignLeft: makeTurnSignTexture('left'),
    turnSignRight: makeTurnSignTexture('right'),
    skyDay: makeSkyDayTexture(),
    skyNight: makeSkyNightTexture(),
    contactShadow: makeContactShadowTexture(),
    particleGlow: makeParticleGlowTexture(),
    particleStar: makeParticleStarTexture(),
    particleSmoke: makeParticleSmokeTexture(),
    itemBoxFace: makeItemBoxTexture(),
    shellPattern: makeShellPatternTexture(),
    bannerStripe: makeBannerStripeTexture(),
    ramenSign: makeShopSignTexture('郎 ラーメン', '#F9DF7B', '#4A2B1D', '#E8636E'),
    coffeeSign: makeShopSignTexture('むちゃうま珈琲', '#FFF5E2', '#523424', '#7DB88E'),
    sakeCup: makeSakeCupTexture(),
  };
  return cachedBundle;
}

/**
 * Generates crisp Chiikawa storybook-style comic speech bubbles for Taunts & AI reactions!
 */
export function getComicBubbleTexture(text: string, accentColor = '#F4729C'): THREE.CanvasTexture {
  const key = `${text}|${accentColor}`;
  const existing = bubbleTexCache.get(key);
  if (existing) return existing;

  const [c, ctx] = createCanvas(512, 220);
  ctx.clearRect(0, 0, 512, 220);

  // Hand-drawn soft rounded comic bubble + speech tail
  ctx.save();
  ctx.fillStyle = '#FFFDF9';
  ctx.strokeStyle = '#3A2A28';
  ctx.lineWidth = 12;
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.roundRect(24, 22, 464, 134, 62);
  ctx.fill();
  ctx.stroke();

  // Cute speech pointer triangle
  ctx.beginPath();
  ctx.moveTo(228, 150);
  ctx.lineTo(256, 198);
  ctx.lineTo(286, 150);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Seamless interior fill mask over triangle seam
  ctx.fillStyle = '#FFFDF9';
  ctx.beginPath();
  ctx.roundRect(30, 28, 452, 122, 56);
  ctx.fill();

  // Pastel inner accent border
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(38, 36, 436, 106, 48);
  ctx.stroke();

  // Crisp expressive text
  const fontSize = text.length <= 3 ? 64 : text.length <= 7 ? 48 : 38;
  ctx.font = `900 ${fontSize}px "Arial Rounded MT Bold", "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#3A2A28';
  ctx.fillText(text, 256, 91);
  ctx.restore();

  const tex = finalizeTexture(c, { clamp: true });
  bubbleTexCache.set(key, tex);
  return tex;
}

function makeMeadowRoadTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 1024);

  // Warm storybook slate-stone asphalt (gentle contrast, zero harsh glare)
  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0.0, '#687182');
  grad.addColorStop(0.1, '#778091');
  grad.addColorStop(0.5, '#828B9C');
  grad.addColorStop(0.9, '#778091');
  grad.addColorStop(1.0, '#687182');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Fine mineral grain speckles
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 20000; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const sz = 1.2 + rand() * 2.6;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,242,0.065)' : 'rgba(34,40,56,0.08)';
    ctx.fillRect(x, y, sz, sz);
  }

  // Soft tire-track patina along left & right lanes
  ctx.fillStyle = 'rgba(255, 250, 240, 0.035)';
  ctx.fillRect(210, 0, 145, 1024);
  ctx.fillRect(669, 0, 145, 1024);

  // Scattered delicate fallen sakura petals along road edges!
  for (let i = 0; i < 42; i++) {
    const onLeft = rand() > 0.5;
    const px = onLeft ? 85 + rand() * 145 : 790 + rand() * 145;
    const py = rand() * 1024;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.fillStyle = rand() > 0.4 ? 'rgba(255, 198, 218, 0.65)' : 'rgba(255, 224, 236, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7 + rand() * 4, 4 + rand() * 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Crisp cream outer lane borders + soft pink inner pinstripe
  ctx.fillStyle = '#FBF8F1';
  ctx.fillRect(30, 0, 24, 1024);
  ctx.fillRect(970, 0, 24, 1024);

  ctx.fillStyle = 'rgba(247, 178, 200, 0.62)';
  ctx.fillRect(62, 0, 8, 1024);
  ctx.fillRect(954, 0, 8, 1024);

  // Soft rounded cream dashed centerline
  ctx.fillStyle = '#FAF3DC';
  for (let y = 32; y < 1024; y += 256) {
    ctx.beginPath();
    ctx.roundRect(500, y, 24, 136, 12);
    ctx.fill();
  }

  return finalizeTexture(c, { repeatX: 1, repeatY: 1 });
}

function makeNoiseBumpTexture(size: number, contrast: number): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  let seed = 5151;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (rand() - 0.5) * contrast * 2;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, { srgb: false });
}

function makeBridgeRoadTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 1024);
  ctx.fillStyle = '#CE965E';
  ctx.fillRect(0, 0, 1024, 1024);

  const plankCount = 10;
  const plankH = 1024 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const y = i * plankH;
    const tone = i % 3 === 0 ? 8 : i % 3 === 1 ? -7 : 2;
    ctx.fillStyle = `rgb(${208 + tone}, ${152 + tone}, ${96 + tone})`;
    ctx.fillRect(0, y + 3, 1024, plankH - 6);

    // Rich wood grain
    ctx.strokeStyle = 'rgba(116, 68, 32, 0.16)';
    ctx.lineWidth = 3;
    for (let g = 0; g < 8; g++) {
      const gy = y + 12 + g * 11;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(320, gy + (g % 2 ? 6 : -6), 680, gy + (g % 2 ? -5 : 5), 1024, gy);
      ctx.stroke();
    }

    // Plank seam
    ctx.fillStyle = '#7E4D28';
    ctx.fillRect(0, y, 1024, 5);

    // Brass rivets
    ctx.fillStyle = '#F6DC9B';
    for (const nx of [78, 946]) {
      ctx.beginPath();
      ctx.arc(nx, y + plankH * 0.5, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8F5B2E';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Painted cream borders for effortless corner reading
  ctx.fillStyle = '#FAF5E6';
  ctx.fillRect(24, 0, 22, 1024);
  ctx.fillRect(978, 0, 22, 1024);

  return finalizeTexture(c);
}

function makeBridgeBumpTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#B8B8B8';
  ctx.fillRect(0, 0, 512, 512);
  const plankH = 512 / 10;
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = '#303030';
    ctx.fillRect(0, i * plankH, 512, 4);
  }
  return finalizeTexture(c, { srgb: false });
}

function makeRainbowRoadTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 1024);

  // Soft, refined Frosted Macaron Rainbow Glass (ZERO harsh neon eye-burn!)
  const stripes = [
    '#E895BE', // pastel rose
    '#F0B58E', // warm peach
    '#F2DF96', // buttercream yellow
    '#9ADBB8', // soft mint
    '#8BCFF0', // pastel sky
    '#B5A6E8', // lavender
    '#E89AC8', // sakura pink
  ];
  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  stripes.forEach((col, idx) => grad.addColorStop(idx / (stripes.length - 1), col));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Gentle deep-indigo translucent glaze in center so karts & drift sparks stand out cleanly!
  const glaze = ctx.createLinearGradient(0, 0, 1024, 0);
  glaze.addColorStop(0.0, 'rgba(255, 252, 245, 0.14)');
  glaze.addColorStop(0.1, 'rgba(30, 34, 82, 0.42)');
  glaze.addColorStop(0.5, 'rgba(26, 30, 74, 0.36)');
  glaze.addColorStop(0.9, 'rgba(30, 34, 82, 0.42)');
  glaze.addColorStop(1.0, 'rgba(255, 252, 245, 0.14)');
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, 1024, 1024);

  // Crisp subtle frosted glass grid tiles
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 1024; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1024);
    ctx.stroke();
  }
  for (let y = 0; y <= 1024; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  // Delicate tiny storybook starlight specks (not overbright!)
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 60; i++) {
    const sx = 90 + rand() * 844;
    const sy = rand() * 1024;
    const r = 4 + rand() * 6;
    ctx.fillStyle = 'rgba(255, 252, 240, 0.48)';
    ctx.beginPath();
    ctx.moveTo(sx, sy - r);
    ctx.lineTo(sx + r * 0.28, sy - r * 0.28);
    ctx.lineTo(sx + r, sy);
    ctx.lineTo(sx + r * 0.28, sy + r * 0.28);
    ctx.lineTo(sx, sy + r);
    ctx.lineTo(sx - r * 0.28, sy + r * 0.28);
    ctx.lineTo(sx - r, sy);
    ctx.lineTo(sx - r * 0.28, sy - r * 0.28);
    ctx.closePath();
    ctx.fill();
  }

  // Clean pearl-gold edge rails for unmistakable corner readability
  ctx.fillStyle = '#FAF5E6';
  ctx.fillRect(22, 0, 26, 1024);
  ctx.fillRect(976, 0, 26, 1024);

  // Subtle center guiding chevrons
  ctx.strokeStyle = 'rgba(255, 252, 240, 0.45)';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let y = 128; y < 1024; y += 256) {
    ctx.beginPath();
    ctx.moveTo(458, y + 36);
    ctx.lineTo(512, y - 24);
    ctx.lineTo(566, y + 36);
    ctx.stroke();
  }

  return finalizeTexture(c);
}

function makeTileBumpTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#C0C0C0';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#606060';
  ctx.lineWidth = 4;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  return finalizeTexture(c, { srgb: false });
}

function makeCurbTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(128, 256);
  ctx.fillStyle = colorB;
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 128, 128);
  const bevel = ctx.createLinearGradient(0, 0, 128, 0);
  bevel.addColorStop(0, 'rgba(255,255,255,0.2)');
  bevel.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  bevel.addColorStop(1, 'rgba(40,30,50,0.12)');
  ctx.fillStyle = bevel;
  ctx.fillRect(0, 0, 128, 256);
  return finalizeTexture(c);
}

function makeStartCheckerTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 128);
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#FAF6EE' : '#353C52';
      ctx.fillRect(col * cw, r * ch, cw, ch);
    }
  }
  ctx.fillStyle = '#F2C957';
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 120, 512, 8);
  return finalizeTexture(c, { clamp: true });
}

function makeMeadowGrassTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 1024);
  ctx.fillStyle = '#88CF74';
  ctx.fillRect(0, 0, 1024, 1024);

  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 120; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = 38 + rand() * 90;
    const g = ctx.createRadialGradient(x, y, 8, x, y, r);
    const light = rand() > 0.48;
    g.addColorStop(0, light ? 'rgba(176, 226, 126, 0.32)' : 'rgba(98, 178, 86, 0.26)');
    g.addColorStop(1, 'rgba(136, 207, 116, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hand-painted grass blades
  ctx.strokeStyle = 'rgba(72, 148, 64, 0.34)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 4, y - 13);
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4, y - 11);
    ctx.stroke();
  }

  // Tiny storybook daisies & clover flowers
  const flowerColors = ['#FAF7EE', '#F7E07E', '#F8B6CD'];
  for (let i = 0; i < 95; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    ctx.fillStyle = flowerColors[i % flowerColors.length];
    ctx.beginPath();
    ctx.arc(x, y, 3.5 + rand() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(c, { repeatX: 38, repeatY: 38 });
}

function makeBoostPadTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 512);
  ctx.fillStyle = '#2A365A';
  ctx.fillRect(0, 0, 256, 512);

  // Clean pastel borders
  ctx.fillStyle = '#7EDCF2';
  ctx.fillRect(8, 0, 12, 512);
  ctx.fillRect(236, 0, 12, 512);

  // Crisp, non-blinding candy chevrons
  const colors = ['#6EE2F5', '#96E89C', '#F7DC6F', '#F79BC8'];
  for (let i = 0; i < 4; i++) {
    const cy = 64 + i * 128;
    ctx.strokeStyle = colors[i];
    ctx.lineWidth = 24;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(46, cy + 38);
    ctx.lineTo(128, cy - 28);
    ctx.lineTo(210, cy + 38);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 253, 248, 0.85)';
    ctx.lineWidth = 7;
    ctx.stroke();
  }

  return finalizeTexture(c);
}

function makeRampChevronTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  const bg = ctx.createLinearGradient(0, 256, 0, 0);
  bg.addColorStop(0, '#E88A4B');
  bg.addColorStop(0.5, '#F2BE54');
  bg.addColorStop(1, '#F8E38C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#FFFDF8';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let y = 70; y <= 210; y += 70) {
    ctx.beginPath();
    ctx.moveTo(44, y + 24);
    ctx.lineTo(128, y - 32);
    ctx.lineTo(212, y + 24);
    ctx.stroke();
  }
  return finalizeTexture(c, { clamp: true });
}

function makeTurnSignTexture(dir: 'left' | 'right'): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 160);
  ctx.fillStyle = '#2B3B66';
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 152, 22);
  ctx.fill();

  ctx.lineWidth = 10;
  ctx.strokeStyle = '#FAF6EE';
  ctx.stroke();

  ctx.strokeStyle = '#F7D45E';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < 3; i++) {
    const cx = 62 + i * 66;
    ctx.beginPath();
    if (dir === 'right') {
      ctx.moveTo(cx - 18, 44);
      ctx.lineTo(cx + 18, 80);
      ctx.lineTo(cx - 18, 116);
    } else {
      ctx.moveTo(cx + 18, 44);
      ctx.lineTo(cx - 18, 80);
      ctx.lineTo(cx + 18, 116);
    }
    ctx.stroke();
  }

  return finalizeTexture(c, { clamp: true });
}

function makeSkyDayTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#58A8EB');
  grad.addColorStop(0.32, '#86C9F5');
  grad.addColorStop(0.54, '#C2E8FC');
  grad.addColorStop(0.68, '#EAF7FF');
  grad.addColorStop(0.76, '#FBF4E8');
  grad.addColorStop(1.0, '#CBEAC0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft painterly sun halo (never blinding)
  const sun = ctx.createRadialGradient(260, 165, 12, 260, 165, 145);
  sun.addColorStop(0, 'rgba(255, 252, 232, 0.85)');
  sun.addColorStop(0.4, 'rgba(255, 244, 204, 0.35)');
  sun.addColorStop(1, 'rgba(255, 244, 204, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(80, 0, 360, 340);

  // Gentle storybook wispy clouds
  ctx.fillStyle = 'rgba(255, 253, 249, 0.32)';
  for (let i = 0; i < 16; i++) {
    const cx = (i * 141) % 1024;
    const cy = 135 + ((i * 53) % 140);
    const rx = 55 + (i % 4) * 26;
    const ry = 13 + (i % 3) * 7;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(c, { clamp: true });
}

function makeSkyNightTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 512);
  // Calm, velvety storybook midnight-aurora sky
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#0D1333');
  grad.addColorStop(0.36, '#1B2559');
  grad.addColorStop(0.64, '#2E3473');
  grad.addColorStop(0.8, '#463E80');
  grad.addColorStop(1.0, '#1C1F4A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft pastel watercolor aurora ribbons
  const auroraColors = [
    'rgba(116, 224, 212, 0.16)',
    'rgba(232, 148, 212, 0.15)',
    'rgba(148, 178, 242, 0.14)',
  ];
  for (let b = 0; b < 3; b++) {
    ctx.save();
    ctx.strokeStyle = auroraColors[b];
    ctx.lineWidth = 38 - b * 6;
    ctx.filter = 'blur(18px)';
    ctx.beginPath();
    for (let x = 0; x <= 1024; x += 32) {
      const y = 175 + b * 28 + Math.sin(x * 0.012 + b * 1.9) * 32;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Calm twinkling stars
  let seed = 7777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 400; i++) {
    const x = rand() * 1024;
    const y = rand() * 380;
    const r = 0.7 + rand() * 1.9;
    const colors = ['#FFFDF8', '#F8E7AF', '#B9E8FA', '#F7CBEB'];
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = 0.35 + rand() * 0.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  return finalizeTexture(c, { clamp: true });
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 28, 128, 128, 122);
  grad.addColorStop(0.0, 'rgba(34, 28, 56, 0.58)');
  grad.addColorStop(0.55, 'rgba(34, 28, 56, 0.32)');
  grad.addColorStop(0.86, 'rgba(34, 28, 56, 0.08)');
  grad.addColorStop(1.0, 'rgba(34, 28, 56, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  return finalizeTexture(c, { clamp: true });
}

function makeParticleGlowTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.65)');
  grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.14)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(c, { clamp: true });
}

function makeParticleStarTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(128, 128);
  ctx.translate(64, 64);
  const spikes = 5;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? 52 : 24;
    const angle = (i * Math.PI) / spikes - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  return finalizeTexture(c, { clamp: true });
}

function makeParticleSmokeTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(128, 128);
  const puffs = [
    [64, 64, 38],
    [46, 58, 26],
    [82, 60, 26],
    [62, 46, 24],
    [64, 80, 24],
  ];
  for (const [x, y, r] of puffs) {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, 'rgba(255, 253, 248, 0.62)');
    g.addColorStop(1, 'rgba(255, 253, 248, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(c, { clamp: true });
}

function makeItemBoxTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, 'rgba(245, 166, 208, 0.88)');
  grad.addColorStop(0.35, 'rgba(250, 228, 146, 0.88)');
  grad.addColorStop(0.7, 'rgba(154, 232, 226, 0.88)');
  grad.addColorStop(1, 'rgba(186, 174, 242, 0.88)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#FFFDF8';
  ctx.lineWidth = 16;
  ctx.strokeRect(8, 8, 240, 240);

  ctx.font = '900 150px "Arial Rounded MT Bold", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#3A2A28';
  ctx.strokeText('?', 128, 138);
  ctx.fillStyle = '#FFFDF8';
  ctx.fillText('?', 128, 138);

  return finalizeTexture(c, { clamp: true });
}

function makeShellPatternTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#42B86B';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#FAF6EC';
  ctx.lineWidth = 8;
  const r = 34;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const cx = col * 60 + (row % 2 ? 30 : 0);
      const cy = row * 54;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6;
        const px = cx + Math.cos(a) * r * 0.86;
        const py = cy + Math.sin(a) * r * 0.86;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  return finalizeTexture(c);
}

function makeBannerStripeTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 64);
  const colors = ['#F48CB0', '#F7D76B', '#7FD2F2', '#A0DF86', '#BEA2F0'];
  const w = 256 / colors.length;
  colors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(i * w, 0, w + 1, 64);
  });
  return finalizeTexture(c, { repeatX: 4, repeatY: 1 });
}

function makeShopSignTexture(
  label: string,
  bg: string,
  fg: string,
  border: string
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 160);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = border;
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 146);

  ctx.font = '900 58px "Arial Rounded MT Bold", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.fillText(label, 256, 84);
  return finalizeTexture(c, { clamp: true });
}

function makeSakeCupTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 128);
  ctx.fillStyle = '#FAF5E8';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#3A2A28';
  ctx.fillRect(0, 0, 256, 12);
  ctx.fillRect(0, 116, 256, 12);
  ctx.strokeStyle = '#3A2A28';
  ctx.lineWidth = 6;
  ctx.strokeRect(86, 24, 84, 80);
  ctx.font = '900 54px "PingFang SC", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('酒', 128, 66);
  return finalizeTexture(c);
}
