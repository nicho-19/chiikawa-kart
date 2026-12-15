import * as THREE from 'three';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function isMobileClient(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent))
  );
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
  tex.anisotropy = isMobileClient() ? 2 : 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a heightfield Float32Array into a true tangent-space RGB NormalMap CanvasTexture!
 */
function heightToNormalTexture(
  size: number,
  heights: Float32Array,
  strength: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, { srgb: false, repeatX, repeatY });
}

export interface TextureBundle {
  meadowRoad: THREE.CanvasTexture;
  meadowRoadNormal: THREE.CanvasTexture;
  meadowRoadRoughness: THREE.CanvasTexture;
  bridgeRoad: THREE.CanvasTexture;
  bridgeRoadNormal: THREE.CanvasTexture;
  bridgeRoadRoughness: THREE.CanvasTexture;
  rainbowRoad: THREE.CanvasTexture;
  rainbowRoadNormal: THREE.CanvasTexture;
  curbRedWhite: THREE.CanvasTexture;
  curbPastelStar: THREE.CanvasTexture;
  startChecker: THREE.CanvasTexture;
  meadowGrass: THREE.CanvasTexture;
  meadowGrassNormal: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  plushNormal: THREE.CanvasTexture;
  tireTreadNormal: THREE.CanvasTexture;
  seatFabricBump: THREE.CanvasTexture;
  dashboardGauge: THREE.CanvasTexture;
  stageChecker: THREE.CanvasTexture;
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
  chiikawaCrest: THREE.CanvasTexture;
  auroraCurtain: THREE.CanvasTexture;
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
    meadowRoadNormal: makeAsphaltNormalTexture(),
    meadowRoadRoughness: makeMeadowRoadRoughnessTexture(),
    bridgeRoad: makeBridgeRoadTexture(),
    bridgeRoadNormal: makeBridgeNormalTexture(),
    bridgeRoadRoughness: makeBridgeRoughnessTexture(),
    rainbowRoad: makeRainbowRoadTexture(),
    rainbowRoadNormal: makeFacetTileNormalTexture(),
    curbRedWhite: makeCurbTexture('#EC6D86', '#FAF6EE'),
    curbPastelStar: makeCurbTexture('#84C8F2', '#F2A3CE'),
    startChecker: makeStartCheckerTexture(),
    meadowGrass: makeMeadowGrassTexture(),
    meadowGrassNormal: makeGrassNormalTexture(),
    waterNormal: makeWaterNormalTexture(),
    plushNormal: makePlushNormalTexture(),
    tireTreadNormal: makeTireTreadNormalTexture(),
    seatFabricBump: makeSeatFabricBumpTexture(),
    dashboardGauge: makeDashboardGaugeTexture(),
    stageChecker: makeStageCheckerTexture(),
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
    chiikawaCrest: makeChiikawaCrestTexture(),
    auroraCurtain: makeAuroraCurtainTexture(),
    ramenSign: makeShopSignTexture('郎 ラーメン', '#F9DF7B', '#4A2B1D', '#E8636E'),
    coffeeSign: makeShopSignTexture('むちゃうま珈琲', '#FFF5E2', '#523424', '#7DB88E'),
    sakeCup: makeSakeCupTexture(),
  };
  return cachedBundle;
}

/**
 * Hand-drawn Chiikawa storybook comic speech bubbles for Taunts & AI reactions!
 */
export function getComicBubbleTexture(text: string, accentColor = '#F4729C'): THREE.CanvasTexture {
  const key = `${text}|${accentColor}`;
  const existing = bubbleTexCache.get(key);
  if (existing) return existing;

  const [c, ctx] = createCanvas(512, 220);
  ctx.clearRect(0, 0, 512, 220);

  ctx.save();
  ctx.fillStyle = '#FFFDF9';
  ctx.strokeStyle = '#3E2B27';
  ctx.lineWidth = 12;
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.roundRect(24, 22, 464, 134, 62);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(228, 150);
  ctx.lineTo(256, 198);
  ctx.lineTo(286, 150);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFDF9';
  ctx.beginPath();
  ctx.roundRect(30, 28, 452, 122, 56);
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(38, 36, 436, 106, 48);
  ctx.stroke();

  const fontSize = text.length <= 3 ? 64 : text.length <= 7 ? 48 : 38;
  ctx.font = `900 ${fontSize}px "Arial Rounded MT Bold", "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#3E2B27';
  ctx.fillText(text, 256, 91);
  ctx.restore();

  const tex = finalizeTexture(c, { clamp: true });
  bubbleTexCache.set(key, tex);
  return tex;
}

function makeMeadowRoadTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 1024);

  // Warm Nintendo-style sunlit slate asphalt with natural subtle tonal depth
  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0.0, '#626B7E');
  grad.addColorStop(0.09, '#737C8F');
  grad.addColorStop(0.32, '#7D8699');
  grad.addColorStop(0.5, '#848DA0');
  grad.addColorStop(0.68, '#7D8699');
  grad.addColorStop(0.91, '#737C8F');
  grad.addColorStop(1.0, '#626B7E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle asphalt stone aggregate & warm sunlight micro-variation
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 24000; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const sz = 1.1 + rand() * 2.4;
    ctx.fillStyle = rand() > 0.48 ? 'rgba(255,250,240,0.07)' : 'rgba(30,36,52,0.085)';
    ctx.fillRect(x, y, sz, sz);
  }

  // Polished darker rubber racing grooves along both lanes
  const groove = (cx: number) => {
    const g = ctx.createLinearGradient(cx - 85, 0, cx + 85, 0);
    g.addColorStop(0, 'rgba(38,44,62,0)');
    g.addColorStop(0.5, 'rgba(38,44,62,0.11)');
    g.addColorStop(1, 'rgba(38,44,62,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 85, 0, 170, 1024);
  };
  groove(280);
  groove(744);

  // Delicate fallen sakura petals near road curbs
  for (let i = 0; i < 52; i++) {
    const onLeft = rand() > 0.5;
    const px = onLeft ? 82 + rand() * 135 : 805 + rand() * 135;
    const py = rand() * 1024;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.fillStyle = rand() > 0.4 ? 'rgba(255, 198, 218, 0.72)' : 'rgba(255, 228, 238, 0.62)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.5 + rand() * 4, 4.2 + rand() * 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Crisp cream outer lane borders + rose accent line
  ctx.fillStyle = '#FBF8F1';
  ctx.fillRect(28, 0, 26, 1024);
  ctx.fillRect(970, 0, 26, 1024);

  ctx.fillStyle = 'rgba(247, 174, 198, 0.68)';
  ctx.fillRect(62, 0, 8, 1024);
  ctx.fillRect(954, 0, 8, 1024);

  // Warm cream rounded center dashed lines
  ctx.fillStyle = '#FAF2D8';
  for (let y = 32; y < 1024; y += 256) {
    ctx.beginPath();
    ctx.roundRect(499, y, 26, 138, 13);
    ctx.fill();
  }

  return finalizeTexture(c);
}

function makeAsphaltNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);
  let seed = 8812;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < heights.length; i++) {
    heights[i] = rand();
  }
  return heightToNormalTexture(size, heights, 1.45, 2, 2);
}

function makeMeadowRoadRoughnessTexture(): THREE.CanvasTexture {
  // Darker = smoother/slight warm sun sheen along tire grooves; brighter = matte stone edges!
  const [c, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#D8D8D8'; // matte asphalt base (~0.85 roughness)
  ctx.fillRect(0, 0, 256, 256);

  const groove = (cx: number) => {
    const g = ctx.createLinearGradient(cx - 28, 0, cx + 28, 0);
    g.addColorStop(0, 'rgba(135,135,135,0)');
    g.addColorStop(0.5, 'rgba(135,135,135,0.65)'); // polished subtle sheen (~0.6 roughness)
    g.addColorStop(1, 'rgba(135,135,135,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 28, 0, 56, 256);
  };
  groove(70);
  groove(186);

  // Painted markings slightly smoother
  ctx.fillStyle = '#A8A8A8';
  ctx.fillRect(7, 0, 7, 256);
  ctx.fillRect(242, 0, 7, 256);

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
    const tone = i % 3 === 0 ? 10 : i % 3 === 1 ? -8 : 3;
    const pGrad = ctx.createLinearGradient(0, y, 0, y + plankH);
    pGrad.addColorStop(0, `rgb(${214 + tone}, ${158 + tone}, ${102 + tone})`);
    pGrad.addColorStop(0.5, `rgb(${206 + tone}, ${150 + tone}, ${94 + tone})`);
    pGrad.addColorStop(1, `rgb(${194 + tone}, ${139 + tone}, ${84 + tone})`);
    ctx.fillStyle = pGrad;
    ctx.fillRect(0, y + 4, 1024, plankH - 8);

    // Organic curved oak wood grain
    ctx.strokeStyle = 'rgba(116, 68, 32, 0.18)';
    ctx.lineWidth = 3;
    for (let g = 0; g < 9; g++) {
      const gy = y + 10 + g * 10.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(320, gy + (g % 2 ? 7 : -7), 680, gy + (g % 2 ? -5 : 6), 1024, gy);
      ctx.stroke();
    }

    // Deep bevel seam
    ctx.fillStyle = '#6F4220';
    ctx.fillRect(0, y, 1024, 6);

    // Detailed antique brass rivets with highlight
    for (const nx of [78, 946]) {
      ctx.fillStyle = '#F6DC9B';
      ctx.beginPath();
      ctx.arc(nx, y + plankH * 0.5, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7A4D24';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#FFFDF5';
      ctx.beginPath();
      ctx.arc(nx - 2.5, y + plankH * 0.5 - 2.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = '#FAF5E6';
  ctx.fillRect(24, 0, 22, 1024);
  ctx.fillRect(978, 0, 22, 1024);
  return finalizeTexture(c);
}

function makeBridgeNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);
  const plankH = size / 10;
  for (let y = 0; y < size; y++) {
    const localY = y % plankH;
    const isSeam = localY < 2.2 || localY > plankH - 1.5;
    for (let x = 0; x < size; x++) {
      const grain = Math.sin(y * 0.65 + Math.sin(x * 0.05) * 2.0) * 0.08;
      heights[y * size + x] = isSeam ? 0.0 : 0.8 + grain;
    }
  }
  return heightToNormalTexture(size, heights, 3.2);
}

function makeBridgeRoughnessTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#C8C8C8';
  ctx.fillRect(0, 0, 256, 256);
  const plankH = 256 / 10;
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#BEBEBE' : '#D0D0D0';
    ctx.fillRect(0, i * plankH + 2, 256, plankH - 4);
    ctx.fillStyle = '#F5F5F5'; // deep seam matte
    ctx.fillRect(0, i * plankH, 256, 2);
  }
  return finalizeTexture(c, { srgb: false });
}

function makeRainbowRoadTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 1024);

  // Pearlescent Frosted Macaron Rainbow Glass (rich pastel depth, zero harsh neon glare)
  const stripes = [
    '#E895BE',
    '#F0B58E',
    '#F2DF96',
    '#9ADBB8',
    '#8BCFF0',
    '#B5A6E8',
    '#E89AC8',
  ];
  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  stripes.forEach((col, idx) => grad.addColorStop(idx / (stripes.length - 1), col));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  const glaze = ctx.createLinearGradient(0, 0, 1024, 0);
  glaze.addColorStop(0.0, 'rgba(255, 252, 245, 0.16)');
  glaze.addColorStop(0.1, 'rgba(28, 32, 78, 0.40)');
  glaze.addColorStop(0.5, 'rgba(24, 28, 70, 0.34)');
  glaze.addColorStop(0.9, 'rgba(28, 32, 78, 0.40)');
  glaze.addColorStop(1.0, 'rgba(255, 252, 245, 0.16)');
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, 1024, 1024);

  // Elegant diagonal crystal glass bevel grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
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

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 72; i++) {
    const sx = 90 + rand() * 844;
    const sy = rand() * 1024;
    const r = 4 + rand() * 6;
    ctx.fillStyle = 'rgba(255, 252, 240, 0.52)';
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

  ctx.fillStyle = '#FAF5E6';
  ctx.fillRect(22, 0, 26, 1024);
  ctx.fillRect(976, 0, 26, 1024);

  ctx.strokeStyle = 'rgba(255, 252, 240, 0.48)';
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

function makeFacetTileNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);
  const tile = 32;
  for (let y = 0; y < size; y++) {
    const ly = y % tile;
    const dy = Math.min(ly, tile - 1 - ly);
    for (let x = 0; x < size; x++) {
      const lx = x % tile;
      const dx = Math.min(lx, tile - 1 - lx);
      const bevel = Math.min(1, Math.min(dx, dy) / 3.0);
      heights[y * size + x] = bevel;
    }
  }
  return heightToNormalTexture(size, heights, 1.8);
}

function makeGrassNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);
  let seed = 3141;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave = Math.sin(x * 0.14) * Math.cos(y * 0.14) * 0.35;
      heights[y * size + x] = 0.5 + wave + (rand() - 0.5) * 0.45;
    }
  }
  return heightToNormalTexture(size, heights, 1.35, 32, 32);
}

function makeWaterNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * Math.PI * 2;
      heights[y * size + x] =
        0.5 +
        Math.sin(nx * 4 + ny * 2) * 0.22 +
        Math.cos(nx * 3 - ny * 5) * 0.18 +
        Math.sin(nx * 8 + ny * 6) * 0.08;
    }
  }
  return heightToNormalTexture(size, heights, 2.2, 6, 3);
}

/**
 * Ultra-fine velvety felt / plush toy surface micro-normal for Chiikawa characters!
 */
function makePlushNormalTexture(): THREE.CanvasTexture {
  const size = 128;
  const heights = new Float32Array(size * size);
  let seed = 6283;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < heights.length; i++) {
    heights[i] = rand() * 0.75 + 0.125;
  }
  return heightToNormalTexture(size, heights, 0.55, 5, 5);
}

/**
 * Realistic sculpted racing kart rubber tire chevron tread normal map!
 */
function makeTireTreadNormalTexture(): THREE.CanvasTexture {
  const size = 128;
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const chevron = Math.sin((y / size) * Math.PI * 16 + Math.abs(u - 0.5) * 14);
      const centerGroove = Math.abs(u - 0.5) < 0.06 ? 0.0 : 1.0;
      heights[y * size + x] = centerGroove * (chevron > -0.25 ? 0.9 : 0.25);
    }
  }
  return heightToNormalTexture(size, heights, 2.6, 1, 2);
}

function makeSeatFabricBumpTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(128, 128);
  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#505050';
  ctx.lineWidth = 2;
  for (let i = -128; i < 256; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.moveTo(i + 128, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
  }
  return finalizeTexture(c, { srgb: false, repeatX: 2, repeatY: 2 });
}

function makeDashboardGaugeTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#2B3147';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.fill();

  // Cute pastel speedometer ticks
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.78 + (i / 10) * Math.PI * 1.44;
    ctx.strokeStyle = i >= 8 ? '#FF5E88' : '#3E3354';
    ctx.lineWidth = i % 2 === 0 ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 76, 128 + Math.sin(a) * 76);
    ctx.lineTo(128 + Math.cos(a) * 98, 128 + Math.sin(a) * 98);
    ctx.stroke();
  }

  // Red sporty needle
  ctx.strokeStyle = '#FF5E88';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(186, 86);
  ctx.stroke();

  ctx.fillStyle = '#3E3354';
  ctx.beginPath();
  ctx.arc(128, 128, 14, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(c, { clamp: true });
}

function makeStageCheckerTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 512);
  const cells = 8;
  const s = 512 / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#FFFDF9' : '#F8EDF4';
      ctx.fillRect(x * s, y * s, s, s);
    }
  }
  return finalizeTexture(c, { repeatX: 5, repeatY: 5 });
}

function makeCurbTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(128, 256);
  ctx.fillStyle = colorB;
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 128, 128);
  const bevel = ctx.createLinearGradient(0, 0, 128, 0);
  bevel.addColorStop(0, 'rgba(255,255,255,0.22)');
  bevel.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  bevel.addColorStop(1, 'rgba(40,30,50,0.14)');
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
  ctx.fillStyle = '#86CE72';
  ctx.fillRect(0, 0, 1024, 1024);

  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 140; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = 38 + rand() * 94;
    const g = ctx.createRadialGradient(x, y, 8, x, y, r);
    const light = rand() > 0.48;
    g.addColorStop(0, light ? 'rgba(178, 230, 128, 0.34)' : 'rgba(94, 174, 82, 0.28)');
    g.addColorStop(1, 'rgba(134, 206, 114, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(68, 144, 60, 0.36)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let i = 0; i < 580; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 4, y - 13);
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4, y - 11);
    ctx.stroke();
  }

  const flowerColors = ['#FAF7EE', '#F7E07E', '#F8B6CD'];
  for (let i = 0; i < 110; i++) {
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

  ctx.fillStyle = '#7EDCF2';
  ctx.fillRect(8, 0, 12, 512);
  ctx.fillRect(236, 0, 12, 512);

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
  // Solid warm cream background fills entire panel so zero black transparent triangles appear!
  ctx.fillStyle = '#FAF6EE';
  ctx.fillRect(0, 0, 256, 160);

  ctx.fillStyle = '#2A3B68';
  ctx.beginPath();
  ctx.roundRect(10, 10, 236, 140, 20);
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#6D85C2';
  ctx.beginPath();
  ctx.roundRect(18, 18, 220, 124, 14);
  ctx.stroke();

  ctx.strokeStyle = '#FAD961';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < 3; i++) {
    const cx = 62 + i * 66;
    ctx.beginPath();
    if (dir === 'right') {
      ctx.moveTo(cx - 17, 46);
      ctx.lineTo(cx + 17, 80);
      ctx.lineTo(cx - 17, 114);
    } else {
      ctx.moveTo(cx + 17, 46);
      ctx.lineTo(cx - 17, 80);
      ctx.lineTo(cx + 17, 114);
    }
    ctx.stroke();
  }

  return finalizeTexture(c, { clamp: true });
}

function makeSkyDayTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#4CA2EA');
  grad.addColorStop(0.28, '#7DC5F5');
  grad.addColorStop(0.52, '#BCE6FC');
  grad.addColorStop(0.67, '#EAF7FF');
  grad.addColorStop(0.75, '#FDF3E5');
  grad.addColorStop(1.0, '#C7EABC');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  const sun = ctx.createRadialGradient(260, 165, 14, 260, 165, 165);
  sun.addColorStop(0, 'rgba(255, 252, 232, 0.88)');
  sun.addColorStop(0.38, 'rgba(255, 243, 200, 0.36)');
  sun.addColorStop(1, 'rgba(255, 243, 200, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(80, 0, 360, 340);

  ctx.fillStyle = 'rgba(255, 253, 249, 0.34)';
  for (let i = 0; i < 18; i++) {
    const cx = (i * 139) % 1024;
    const cy = 132 + ((i * 53) % 144);
    const rx = 56 + (i % 4) * 28;
    const ry = 13 + (i % 3) * 7;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(c, { clamp: true });
}

function makeSkyNightTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#0C1232');
  grad.addColorStop(0.36, '#1B2559');
  grad.addColorStop(0.64, '#2F3675');
  grad.addColorStop(0.8, '#4A4086');
  grad.addColorStop(1.0, '#1C1F4A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  const auroraColors = [
    'rgba(116, 224, 212, 0.17)',
    'rgba(232, 148, 212, 0.16)',
    'rgba(148, 178, 242, 0.15)',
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

  let seed = 7777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 420; i++) {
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
  ctx.strokeStyle = '#3E2B27';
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
  const [c, ctx] = createCanvas(1024, 160);
  const bg = ctx.createLinearGradient(0, 0, 1024, 0);
  bg.addColorStop(0.0, '#F68FB4');
  bg.addColorStop(0.25, '#F9DA74');
  bg.addColorStop(0.5, '#7FD4F5');
  bg.addColorStop(0.75, '#A0E08A');
  bg.addColorStop(1.0, '#C2A6F2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 160);

  // Cream top/bottom trim + checkered racing edge accents
  ctx.fillStyle = '#FFFDF8';
  ctx.fillRect(0, 0, 1024, 16);
  ctx.fillRect(0, 144, 1024, 16);

  for (let x = 0; x < 1024; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? '#3E2B27' : '#FFFDF8';
    ctx.fillRect(x, 16, 32, 14);
    ctx.fillRect(x, 130, 32, 14);
  }

  // Crisp center pill plaque with CHIIKAWA GRAND PRIX lettering
  ctx.fillStyle = 'rgba(255, 253, 248, 0.94)';
  ctx.strokeStyle = '#3E2B27';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(222, 34, 580, 92, 46);
  ctx.fill();
  ctx.stroke();

  ctx.font = '900 50px "Arial Rounded MT Bold", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#E8528A';
  ctx.fillText('★ CHIIKAWA GP ★', 512, 82);

  return finalizeTexture(c, { clamp: true });
}

function makeChiikawaCrestTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#FFFEFC';
  ctx.fillRect(0, 0, 512, 512);

  const ink = '#3B2824';
  // Rosy hatched cheeks
  for (const cx of [146, 366]) {
    ctx.fillStyle = '#FFBFD0';
    ctx.beginPath();
    ctx.ellipse(cx, 286, 44, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4B3430';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (const dx of [-16, 0, 16]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx + 6, 276);
      ctx.lineTo(cx + dx - 6, 296);
      ctx.stroke();
    }
  }

  // Delicate curved brows
  ctx.strokeStyle = ink;
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(174, 186);
  ctx.quadraticCurveTo(196, 170, 218, 184);
  ctx.moveTo(338, 186);
  ctx.quadraticCurveTo(316, 170, 294, 184);
  ctx.stroke();

  // Compact Nagano sparkling eyes
  for (const ex of [198, 314]) {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(ex, 244, 24, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex - 6, 238, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(ex, 246, 15, Math.PI * 0.22, Math.PI * 0.78);
    ctx.stroke();
  }

  // Cute tiny cat-w happy mouth
  ctx.fillStyle = '#F59BB0';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(240, 288);
  ctx.quadraticCurveTo(256, 314, 272, 288);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(234, 278);
  ctx.quadraticCurveTo(245, 294, 256, 282);
  ctx.quadraticCurveTo(267, 294, 278, 278);
  ctx.stroke();

  return finalizeTexture(c, { clamp: true });
}

function makeAuroraCurtainTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);

  for (let x = 0; x < 512; x += 4) {
    const wave = 0.5 + 0.5 * Math.sin(x * 0.045) * Math.cos(x * 0.017);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    const hue = 175 + Math.sin(x * 0.014) * 58; // mint-cyan -> lavender-pink
    g.addColorStop(0.0, `hsla(${hue}, 82%, 74%, 0)`);
    g.addColorStop(0.28, `hsla(${hue}, 82%, 74%, ${0.08 + wave * 0.14})`);
    g.addColorStop(0.68, `hsla(${hue + 22}, 78%, 70%, ${0.14 + wave * 0.18})`);
    g.addColorStop(1.0, `hsla(${hue + 30}, 78%, 68%, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 5, 256);
  }
  return finalizeTexture(c);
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
  ctx.fillStyle = '#3E2B27';
  ctx.fillRect(0, 0, 256, 12);
  ctx.fillRect(0, 116, 256, 12);
  ctx.strokeStyle = '#3E2B27';
  ctx.lineWidth = 6;
  ctx.strokeRect(86, 24, 84, 80);
  ctx.font = '900 54px "PingFang SC", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('酒', 128, 66);
  return finalizeTexture(c);
}
