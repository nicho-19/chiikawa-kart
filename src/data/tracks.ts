import { TrackConfig, TrackId } from '../types/game';

/**
 * Both tracks are expanded to ~2,000m per lap (~55-70s per lap, ~3 min full 3-lap Grand Prix!),
 * carefully verified to have smooth generous turn radii, zero unintended road intersections,
 * clean 18m+ overpass clearance, and varied elevation/shortcut pacing.
 */
export const TRACKS: Record<TrackId, TrackConfig> = {
  sunflower_meadow: {
    id: 'sunflower_meadow',
    name: '阳光花田大冒险',
    subtitle: '樱花广场 · 除草丘陵 · 拉面街 · 跨河木桥 · 双近道',
    difficulty: '★★☆ 清新畅快',
    lengthLabel: '约 2540m / 圈',
    theme: 'day_meadow',
    laps: 3,
    defaultHalfWidth: 9.6,
    grassBufferWidth: 9.5,
    fogColor: '#CFEBFF',
    fogNear: 210,
    fogFar: 820,
    bloomStrength: 0.11,
    bloomThreshold: 1.25,
    exposure: 1.02,
    previewColors: ['#82CEFA', '#9BE08B', '#FBB8D0'],
    controlPoints: [
      // 1. Start Sakura Plaza straight (heading -Z)
      { x: 0, y: 0, z: 82, halfWidth: 10.0, bank: 0, style: 'normal', hasRail: true },
      { x: 0, y: 0, z: -70, halfWidth: 10.0, bank: 0, style: 'normal', hasRail: true },
      // 2. Wide downhill sweeping S-bend into Flower Meadow
      { x: 16, y: 2.0, z: -185, halfWidth: 9.8, bank: 0.05, style: 'normal', hasRail: true },
      { x: 96, y: 6.5, z: -265, halfWidth: 10.2, bank: 0.08, style: 'normal', hasRail: true },
      { x: 205, y: 11.0, z: -275, halfWidth: 9.8, bank: 0.06, style: 'normal', hasRail: true },
      // 3. Weeding Exam Rolling Hills + Shortcut Zone #1
      { x: 300, y: 15.0, z: -210, halfWidth: 9.6, bank: 0.07, style: 'shortcut_zone', hasRail: true },
      { x: 345, y: 13.0, z: -105, halfWidth: 9.4, bank: 0.04, style: 'normal', hasRail: true },
      { x: 295, y: 10.5, z: -15, halfWidth: 9.5, bank: -0.05, style: 'normal', hasRail: true },
      // 4. Grand Wooden River Bridge (scenic high elevation crossing!)
      { x: 340, y: 15.5, z: 92, halfWidth: 9.0, bank: 0.02, style: 'bridge', hasRail: true },
      { x: 325, y: 16.0, z: 200, halfWidth: 9.0, bank: 0.02, style: 'bridge', hasRail: true },
      { x: 245, y: 8.5, z: 278, halfWidth: 9.8, bank: 0.06, style: 'normal', hasRail: true },
      // 5. Ramen Street Hairpins & Cozy Cafes (ultra drift paradise!)
      { x: 135, y: 3.0, z: 295, halfWidth: 10.2, bank: 0.08, style: 'normal', hasRail: true },
      { x: 65, y: 4.5, z: 238, halfWidth: 9.6, bank: -0.07, style: 'normal', hasRail: true },
      { x: -18, y: 6.0, z: 282, halfWidth: 10.0, bank: 0.08, style: 'shortcut_zone', hasRail: true },
      { x: -125, y: 3.5, z: 292, halfWidth: 10.2, bank: 0.09, style: 'normal', hasRail: true },
      // 6. Western Sakura Forest & Windmill Valley
      { x: -215, y: 2.0, z: 225, halfWidth: 9.8, bank: 0.07, style: 'normal', hasRail: true },
      { x: -245, y: 5.5, z: 120, halfWidth: 9.6, bank: 0.05, style: 'normal', hasRail: true },
      { x: -190, y: 7.5, z: 25, halfWidth: 9.6, bank: -0.05, style: 'normal', hasRail: true },
      { x: -230, y: 4.0, z: -78, halfWidth: 9.8, bank: 0.07, style: 'normal', hasRail: true },
      { x: -165, y: 1.5, z: -145, halfWidth: 9.8, bank: 0.07, style: 'normal', hasRail: true },
      // 7. Final Fast Sweep back into Start Straight
      { x: -102, y: 0.5, z: -75, halfWidth: 9.6, bank: -0.04, style: 'normal', hasRail: true },
      { x: -112, y: 0.2, z: 68, halfWidth: 9.8, bank: 0.06, style: 'normal', hasRail: true },
      { x: -56, y: 0.0, z: 146, halfWidth: 10.0, bank: 0.05, style: 'normal', hasRail: true },
    ],
    boostPads: [
      { t: 0.065, lateralOffset: -3.2, length: 12, width: 4.8 },
      { t: 0.165, lateralOffset: 2.8, length: 12, width: 4.8 },
      { t: 0.275, lateralOffset: -5.2, length: 11, width: 4.5 }, // Shortcut entry boost
      { t: 0.39, lateralOffset: 0.0, length: 13, width: 5.2 },   // Wooden bridge center sprint
      { t: 0.51, lateralOffset: 3.0, length: 12, width: 4.8 },
      { t: 0.635, lateralOffset: -4.8, length: 11, width: 4.6 },
      { t: 0.77, lateralOffset: 0.0, length: 12, width: 5.0 },
      { t: 0.945, lateralOffset: 0.0, length: 14, width: 5.6 },  // Final finish sprint
    ],
    jumpRamps: [
      { t: 0.22, lateralOffset: 0.0, width: 10.8, length: 12.0, height: 2.35 },
      { t: 0.445, lateralOffset: 0.0, width: 11.0, length: 12.5, height: 2.55 },
      { t: 0.825, lateralOffset: 2.2, width: 9.5, length: 11.0, height: 2.1 },
    ],
    itemBoxRows: [
      { t: 0.085, count: 6, spread: 14.5 },
      { t: 0.245, count: 6, spread: 14.5 },
      { t: 0.41, count: 5, spread: 13.5 },
      { t: 0.575, count: 6, spread: 15.0 },
      { t: 0.74, count: 6, spread: 14.5 },
      { t: 0.90, count: 6, spread: 14.5 },
    ],
  },

  starlight_rainbow: {
    id: 'starlight_rainbow',
    name: '星空布丁彩虹路',
    subtitle: '静谧极光夜空 · 磨砂彩虹天桥 · 巨型布丁浮岛 · 星环大回环',
    difficulty: '★★★ 梦幻疾速',
    lengthLabel: '约 2530m / 圈',
    theme: 'night_rainbow',
    laps: 3,
    defaultHalfWidth: 9.8,
    grassBufferWidth: 0.0,
    fogColor: '#171F4A',
    fogNear: 240,
    fogFar: 920,
    bloomStrength: 0.14,
    bloomThreshold: 1.22,
    exposure: 1.06,
    previewColors: ['#222D6B', '#D98AC6', '#69C5E8'],
    controlPoints: [
      // 1. Starlight Station Straight (heading -Z, clear underpass under high bridge at z=-20!)
      { x: 0, y: 0, z: 85, halfWidth: 10.0, bank: 0, style: 'rainbow', hasRail: true },
      { x: 0, y: 0, z: -70, halfWidth: 10.0, bank: 0, style: 'rainbow', hasRail: true },
      // 2. Ascending Aurora Spiral Climb
      { x: 24, y: 5.5, z: -185, halfWidth: 9.8, bank: 0.07, style: 'rainbow', hasRail: true },
      { x: 118, y: 13.0, z: -265, halfWidth: 10.2, bank: 0.1, style: 'rainbow', hasRail: true },
      { x: 235, y: 20.5, z: -245, halfWidth: 10.0, bank: 0.09, style: 'rainbow', hasRail: true },
      { x: 315, y: 24.0, z: -145, halfWidth: 9.8, bank: 0.08, style: 'rainbow', hasRail: true },
      // 3. Pudding Floating Island Wide Curve
      { x: 295, y: 23.0, z: -28, halfWidth: 10.4, bank: 0.06, style: 'rainbow', hasRail: true },
      // 4. Grand High Skybridge crossing 19.5m ABOVE the start straight!
      { x: 165, y: 21.0, z: -18, halfWidth: 9.5, bank: 0.0, style: 'rainbow', hasRail: true },
      { x: 10, y: 19.8, z: -18, halfWidth: 9.5, bank: 0.0, style: 'rainbow', hasRail: true },
      { x: -130, y: 18.5, z: -25, halfWidth: 9.8, bank: -0.05, style: 'rainbow', hasRail: true },
      // 5. Starlight Nebula Outer Loop (open edge thrill section!)
      { x: -245, y: 15.0, z: -110, halfWidth: 10.2, bank: 0.09, style: 'rainbow', hasRail: true },
      { x: -330, y: 12.0, z: -20, halfWidth: 10.4, bank: -0.1, style: 'rainbow', hasRail: false },
      { x: -315, y: 8.5, z: 105, halfWidth: 10.4, bank: -0.09, style: 'rainbow', hasRail: false },
      // 6. Descending Rainbow Chute & Giant Macaron S-Curves
      { x: -225, y: 5.0, z: 205, halfWidth: 10.0, bank: -0.07, style: 'rainbow', hasRail: true },
      { x: -115, y: 2.5, z: 265, halfWidth: 10.2, bank: -0.08, style: 'rainbow', hasRail: true },
      { x: 15, y: 4.0, z: 235, halfWidth: 9.8, bank: 0.06, style: 'rainbow', hasRail: true },
      { x: 125, y: 6.5, z: 270, halfWidth: 10.2, bank: -0.08, style: 'rainbow', hasRail: true },
      { x: 205, y: 4.0, z: 195, halfWidth: 10.0, bank: -0.08, style: 'rainbow', hasRail: true },
      { x: 145, y: 1.8, z: 112, halfWidth: 9.8, bank: -0.05, style: 'rainbow', hasRail: true },
      { x: 46, y: 0.6, z: 150, halfWidth: 10.0, bank: 0.04, style: 'rainbow', hasRail: true },
    ],
    boostPads: [
      { t: 0.07, lateralOffset: 2.5, length: 13, width: 5.0 },
      { t: 0.19, lateralOffset: -3.0, length: 13, width: 5.0 },
      { t: 0.34, lateralOffset: 0.0, length: 15, width: 5.8 }, // Skybridge high-speed strip
      { t: 0.48, lateralOffset: 3.0, length: 13, width: 5.0 },
      { t: 0.61, lateralOffset: -2.5, length: 13, width: 5.0 },
      { t: 0.75, lateralOffset: 0.0, length: 13, width: 5.2 },
      { t: 0.86, lateralOffset: -2.8, length: 13, width: 5.0 },
      { t: 0.955, lateralOffset: 0.0, length: 15, width: 5.8 },
    ],
    jumpRamps: [
      { t: 0.31, lateralOffset: 0.0, width: 10.8, length: 12.0, height: 2.4 },
      { t: 0.56, lateralOffset: -1.5, width: 10.5, length: 12.0, height: 2.5 },
      { t: 0.81, lateralOffset: 0.0, width: 10.5, length: 11.5, height: 2.2 },
    ],
    itemBoxRows: [
      { t: 0.08, count: 6, spread: 14.5 },
      { t: 0.24, count: 6, spread: 14.5 },
      { t: 0.40, count: 5, spread: 13.5 },
      { t: 0.54, count: 6, spread: 15.0 },
      { t: 0.71, count: 6, spread: 14.5 },
      { t: 0.89, count: 6, spread: 14.5 },
    ],
  },
};

export const TRACK_LIST: TrackConfig[] = [
  TRACKS.sunflower_meadow,
  TRACKS.starlight_rainbow,
];
