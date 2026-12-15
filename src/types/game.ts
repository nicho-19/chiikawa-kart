import * as THREE from 'three';

export type GameState =
  | 'TITLE'
  | 'SELECT_CHAR'
  | 'SELECT_TRACK'
  | 'ONLINE_LOBBY'
  | 'INTRO'
  | 'COUNTDOWN'
  | 'RACING'
  | 'PAUSED'
  | 'FINISHED'
  | 'PODIUM';

export type CharacterId =
  | 'chiikawa'
  | 'hachiware'
  | 'usagi'
  | 'kurimanju'
  | 'momonga'
  | 'shisa'
  | 'rakko'
  | 'kani';

export type ExpressionType = 'normal' | 'boost' | 'drift' | 'hit' | 'win' | 'taunt';

export type ItemType =
  | 'pudding'
  | 'banana'
  | 'green_shell'
  | 'red_star'
  | 'chimera'
  | 'invincible_star';

export type TrackId = 'sunflower_meadow' | 'starlight_rainbow';

export interface CharacterStats {
  speed: number;
  acceleration: number;
  handling: number;
  drift: number;
}

export interface CharacterPhysics {
  maxSpeed: number;
  acceleration: number;
  turnSpeed: number;
  driftChargeRate: number;
  driftTurnBonus: number;
}

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  jpName: string;
  title: string;
  description: string;
  tauntText: string;
  tauntVoice: 'cute' | 'bright' | 'yaha' | 'sigh' | 'smug' | 'energetic' | 'knight';
  playable: boolean;
  bodyColor: string;
  secondaryColor: string;
  earInnerColor: string;
  blushColor: string;
  kartPrimary: string;
  kartSecondary: string;
  kartAccent: string;
  uiColor: string;
  earStyle: 'round' | 'cat' | 'rabbit' | 'squirrel' | 'otter' | 'lion' | 'sea_otter' | 'crab';
  stats: CharacterStats;
  physics: CharacterPhysics;
}

export type TrackSegmentStyle = 'normal' | 'bridge' | 'rainbow' | 'shortcut_zone';

export interface TrackControlPoint {
  x: number;
  y: number;
  z: number;
  halfWidth?: number;
  bank?: number;
  style?: TrackSegmentStyle;
  hasRail?: boolean;
}

export interface BoostPadDef {
  t: number;
  lateralOffset: number;
  length: number;
  width: number;
}

export interface JumpRampDef {
  t: number;
  lateralOffset: number;
  width: number;
  length: number;
  height: number;
}

export interface ItemBoxRowDef {
  t: number;
  count: number;
  spread: number;
}

export interface TrackConfig {
  id: TrackId;
  name: string;
  subtitle: string;
  difficulty: string;
  lengthLabel: string;
  theme: 'day_meadow' | 'night_rainbow';
  laps: number;
  defaultHalfWidth: number;
  grassBufferWidth: number;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  bloomStrength: number;
  bloomThreshold: number;
  exposure: number;
  controlPoints: TrackControlPoint[];
  boostPads: BoostPadDef[];
  jumpRamps: JumpRampDef[];
  itemBoxRows: ItemBoxRowDef[];
  previewColors: [string, string, string];
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  /** Optional continuous analog steer [-1 (right) .. +1 (left)] for smooth touch steering */
  steerAxis?: number;
  drift: boolean;
  driftJustPressed: boolean;
  item: boolean;
  itemJustPressed: boolean;
  itemJustReleased: boolean;
  tauntJustPressed: boolean;
}

export interface RaceResultEntry {
  kartId: string;
  characterId: CharacterId;
  name: string;
  isPlayer: boolean;
  isRemoteHuman?: boolean;
  rank: number;
  finished: boolean;
  totalTime: number;
  bestLapTime: number;
  uiColor: string;
}

export interface KartHudSnapshot {
  rank: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  raceTime: number;
  speedKmh: number;
  speedRatio: number;
  driftLevel: 0 | 1 | 2 | 3;
  driftChargeProgress: number;
  currentItem: ItemType | null;
  rouletteItem: ItemType | null;
  isRouletteSpinning: boolean;
  trailingItem: ItemType | null;
  incomingWarning: 'none' | 'red_star' | 'chimera';
  wrongWay: boolean;
  startBoostHeat: number;
  boostFlashText: string | null;
  tauntReady: boolean;
  tauntCooldownRatio: number;
  minimapRacers: Array<{
    x: number;
    z: number;
    color: string;
    isPlayer: boolean;
    isRemoteHuman?: boolean;
    rank: number;
  }>;
}

export interface TrackSample {
  index: number;
  t: number;
  distance: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  halfWidth: number;
  bank: number;
  curvature: number;
  style: TrackSegmentStyle;
  hasRail: boolean;
}
