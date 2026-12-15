import './style.css';
import { preloadAllCharacterModels } from './entities/CharacterModels';
import { GameManager } from './game/GameManager';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas) return;

  // Show adorable quick loading badge while parallel-fetching lightweight (~260KB) GLB character models
  if (uiRoot) {
    uiRoot.innerHTML = `
      <div class="boot-loader">
        <div class="boot-card">
          <div class="boot-spinner"></div>
          <div class="boot-title">Chiikawa Kart</div>
          <div class="boot-sub">正在召唤吉伊卡哇小伙伴们的 3D 模型…</div>
        </div>
      </div>
    `;
  }

  // Wait up to 4.5s for GLB preload; if network is offline, seamlessly fallback to procedural characters!
  await Promise.race([
    preloadAllCharacterModels(),
    new Promise<void>((resolve) => window.setTimeout(resolve, 4500)),
  ]);

  new GameManager(canvas);
}

bootstrap();
