import './style.css';
import { GameManager } from './game/GameManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
if (canvas) {
  new GameManager(canvas);
}
