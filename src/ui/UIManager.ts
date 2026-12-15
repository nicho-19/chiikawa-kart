import { CHARACTERS, PLAYABLE_CHARACTER_IDS } from '../data/characters';
import { TRACK_LIST } from '../data/tracks';
import type { LobbySnapshot } from '../net/MultiplayerManager';
import { TrackSpline } from '../track/TrackSpline';
import {
  CharacterId,
  GameState,
  ItemType,
  KartHudSnapshot,
  RaceResultEntry,
  TrackConfig,
  TrackId,
} from '../types/game';
import {
  getItemSvg,
  ICON_CROWN,
  ICON_PAUSE,
  ICON_SETTINGS,
  ICON_VOLUME_OFF,
  ICON_VOLUME_ON,
  ITEM_LABELS,
} from './Icons';

export interface UICallbacks {
  onStartFromTitle: () => void;
  onOpenOnlineLobby: () => void;
  onSelectCharacter: (id: CharacterId) => void;
  onConfirmCharacter: () => void;
  onBackToTitle: () => void;
  onSelectTrack: (id: TrackId) => void;
  onChangeSoloAiCount: (count: number) => void;
  onStartRace: () => void;
  onBackToCharSelect: () => void;
  onTogglePause: () => void;
  onRestartRace: () => void;
  onQuitToTrackSelect: () => void;
  onToggleMute: () => boolean;
  onOnlineSetNickname: (name: string) => void;
  onOnlineCreateRoom: () => void;
  onOnlineJoinRoom: (code: string) => void;
  onOnlineLeaveRoom: () => void;
  onOnlineSetAiCount: (count: number) => void;
  onOnlineToggleReady: () => void;
  onOnlineStartRace: () => void;
  onOnlineReturnToLobby: () => void;
  onVirtualKey?: (code: string, pressed: boolean) => void;
  onTouchSteer?: (axis: number) => void;
  onToggleAutoAccel?: () => boolean;
  onChangeSensitivity?: (value: number) => void;
  onToggleQuality?: () => 'performance' | 'high';
}

export class UIManager {
  private readonly root: HTMLElement;
  private readonly speedLines: HTMLElement;
  private readonly callbacks: UICallbacks;
  private audioBtn!: HTMLButtonElement;
  private settingsBtn!: HTMLButtonElement;
  private settingsModal: HTMLDivElement | null = null;
  private screenContainer!: HTMLDivElement;

  private selectedChar: CharacterId = 'chiikawa';
  private selectedTrack: TrackId = 'sunflower_meadow';
  private soloAiCount = 7;
  private currentState: GameState = 'TITLE';
  private isTouchMode = false;
  private autoAccel = false;
  private sensitivity = 1.0;
  private quality: 'performance' | 'high' = 'performance';
  private minimapFrameSkip = 0;
  private lobbySnapshot: LobbySnapshot | null = null;
  private onlineBadgeInfo: {
    roomCode: string;
    humanCount: number;
    isHost: boolean;
    transportMode: 'p2p' | 'relay';
    pingMs: number | null;
  } | null = null;
  private joinCodeDraft = '';
  private copyToastTimer: number | null = null;

  // Cached HUD DOM references for 60FPS zero-layout-thrash updates
  private hudRefs: {
    itemBox: HTMLElement;
    itemMeta: HTMLElement;
    itemName: HTMLElement;
    itemHint: HTMLElement;
    trailBadge: HTMLElement;
    lapVal: HTMLElement;
    timeVal: HTMLElement;
    rankBadge: HTMLElement;
    speedNum: HTMLElement;
    driftBar: HTMLElement;
    driftFill: HTMLElement;
    tauntPill: HTMLElement;
    touchControls: HTMLElement;
    touchDriftBtn: HTMLElement;
    touchItemBtn: HTMLElement;
    touchTauntBtn: HTMLElement;
    touchGasBtn: HTMLElement;
    autoAccelBtn: HTMLElement;
    hudSensBtn: HTMLElement;
    minimapCanvas: HTMLCanvasElement;
    minimapCtx: CanvasRenderingContext2D;
    centerStage: HTMLElement;
  } | null = null;

  private lastRenderedItemKey = '';
  private lastCountdownDisplay = '';
  private lastCenterBannerKey = '';
  private currentSpline: TrackSpline | null = null;

  constructor(callbacks: UICallbacks) {
    this.callbacks = callbacks;
    this.root = document.getElementById('ui-root')!;
    this.speedLines = document.getElementById('speed-lines-overlay')!;

    this.root.innerHTML = '';

    // Persistent top-right mute button
    this.audioBtn = document.createElement('button');
    this.audioBtn.className = 'global-audio-btn';
    this.audioBtn.title = '切换音效/BGM';
    this.audioBtn.innerHTML = ICON_VOLUME_ON;
    this.audioBtn.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute();
      this.audioBtn.innerHTML = muted ? ICON_VOLUME_OFF : ICON_VOLUME_ON;
      this.audioBtn.classList.toggle('muted', muted);
    });
    this.root.appendChild(this.audioBtn);

    // Quick steering sensitivity pill button (visible on menu screens; in-race HUD has its own live pill!)
    this.settingsBtn = document.createElement('button');
    this.settingsBtn.className = 'global-settings-btn';
    this.settingsBtn.title = '调整转向灵敏度';
    this.settingsBtn.innerHTML = `${ICON_SETTINGS}<span class="settings-btn-text">灵敏度 1.0×</span>`;
    this.settingsBtn.addEventListener('click', () => this.openStandaloneSettingsModal());
    this.root.appendChild(this.settingsBtn);

    this.screenContainer = document.createElement('div');
    this.root.appendChild(this.screenContainer);
  }

  public setTrackSpline(spline: TrackSpline): void {
    this.currentSpline = spline;
  }

  public setSensitivity(value: number): void {
    this.sensitivity = value;
    const textEl = this.settingsBtn?.querySelector('.settings-btn-text');
    if (textEl) textEl.textContent = `灵敏度 ${value.toFixed(1)}×`;
    if (this.hudRefs?.hudSensBtn) {
      this.hudRefs.hudSensBtn.textContent = `🎛 ${value.toFixed(1)}×`;
    }
  }

  public setQuality(q: 'performance' | 'high'): void {
    this.quality = q;
  }

  public setOnlineBadge(
    info: {
      roomCode: string;
      humanCount: number;
      isHost: boolean;
      transportMode: 'p2p' | 'relay';
      pingMs: number | null;
    } | null
  ): void {
    this.onlineBadgeInfo = info;
    const badgeEl = this.screenContainer?.querySelector<HTMLElement>('#hud-online-badge');
    if (badgeEl && info) {
      badgeEl.textContent = this.formatOnlineBadgeText(info);
      badgeEl.classList.toggle('is-p2p', info.transportMode === 'p2p');
    }
  }

  private formatOnlineBadgeText(info: {
    roomCode: string;
    humanCount: number;
    transportMode: 'p2p' | 'relay';
    pingMs: number | null;
  }): string {
    const pingPart = info.pingMs !== null ? ` ${info.pingMs}ms` : '';
    if (info.transportMode === 'p2p') {
      return `⚡ P2P直连${pingPart} · 房号 ${info.roomCode}`;
    }
    return `🌐 房号 ${info.roomCode} · ${info.humanCount}人${pingPart}`;
  }

  public updateOnlineLobby(snapshot: LobbySnapshot): void {
    this.lobbySnapshot = snapshot;
    this.selectedChar = snapshot.myChar;
    this.selectedTrack = snapshot.selectedTrack;
    if (this.currentState !== 'ONLINE_LOBBY') return;

    // Avoid interrupting user typing inside nickname / room-code inputs before joining
    const active = document.activeElement;
    if (
      !snapshot.roomCode &&
      active instanceof HTMLInputElement &&
      (active.id === 'online-nick-input' || active.id === 'online-code-input')
    ) {
      const errEl = this.screenContainer.querySelector<HTMLElement>('#online-err-msg');
      if (errEl) {
        errEl.textContent = snapshot.errorMsg ?? '';
        errEl.style.display = snapshot.errorMsg ? 'block' : 'none';
      }
      return;
    }

    this.renderOnlineLobbyScreen();
  }

  public setTouchOptions(isTouchMode: boolean, autoAccel: boolean): void {
    this.isTouchMode = isTouchMode;
    this.autoAccel = autoAccel;
    this.root.classList.toggle('is-touch-mode', isTouchMode);
    if (this.hudRefs) {
      this.hudRefs.touchControls.classList.toggle('touch-active', isTouchMode);
      this.hudRefs.touchGasBtn.style.display = autoAccel ? 'none' : 'flex';
      this.hudRefs.autoAccelBtn.classList.toggle('on', autoAccel);
      this.hudRefs.autoAccelBtn.textContent = autoAccel ? '⚡自动加速' : '手动油门';
    }
  }

  public setState(
    state: GameState,
    extra?: {
      selectedChar?: CharacterId;
      selectedTrack?: TrackId;
      soloAiCount?: number;
      results?: RaceResultEntry[];
      playerRank?: number;
      trackConfig?: TrackConfig;
    }
  ): void {
    this.currentState = state;
    if (extra?.selectedChar) this.selectedChar = extra.selectedChar;
    if (extra?.selectedTrack) this.selectedTrack = extra.selectedTrack;
    if (extra?.soloAiCount !== undefined) this.soloAiCount = extra.soloAiCount;

    this.speedLines.classList.remove('active');
    this.hudRefs = null;
    this.lastRenderedItemKey = '';
    this.lastCountdownDisplay = '';
    this.lastCenterBannerKey = '';
    this.closeStandaloneSettingsModal();

    const showQuickSettings =
      state === 'TITLE' ||
      state === 'SELECT_CHAR' ||
      state === 'SELECT_TRACK' ||
      state === 'ONLINE_LOBBY' ||
      state === 'PODIUM';
    this.settingsBtn.style.display = showQuickSettings ? 'flex' : 'none';

    if (state === 'TITLE') {
      this.renderTitleScreen();
    } else if (state === 'SELECT_CHAR') {
      this.renderCharSelectScreen();
    } else if (state === 'SELECT_TRACK') {
      this.renderTrackSelectScreen();
    } else if (state === 'ONLINE_LOBBY') {
      this.renderOnlineLobbyScreen();
    } else if (state === 'INTRO' || state === 'COUNTDOWN' || state === 'RACING') {
      this.renderRacingHud();
    } else if (state === 'PAUSED') {
      this.renderRacingHud();
      this.renderPauseOverlay();
    } else if (state === 'FINISHED') {
      this.renderFinishBanner(extra?.playerRank ?? 1);
    } else if (state === 'PODIUM') {
      this.renderPodiumResults(extra?.results ?? [], extra?.trackConfig);
    }
  }

  private renderTitleScreen(): void {
    this.screenContainer.innerHTML = `
      <div class="title-screen">
        <div class="title-logo-wrap">
          <div class="title-badge">CHIIKAWA GRAND PRIX · 3D KART RACING</div>
          <h1 class="title-main">Chiikawa Kart</h1>
          <p class="title-sub">吉伊卡哇大冒险赛车</p>
        </div>

        <div class="title-actions">
          <div class="title-cta-row">
            <button class="candy-btn pink title-cta" id="btn-start-adventure">
              🏁 单人冒险竞速 ▶
            </button>
            <button class="candy-btn sky title-cta" id="btn-open-online">
              🌐 好友联机对战
            </button>
          </div>
          <div class="title-feature-pills">
            <span class="feature-pill">🐻 7 大漫画还原主角</span>
            <span class="feature-pill">🌐 4 位房号零门槛联机</span>
            <span class="feature-pill">💬 C/F 专属嘲讽气泡</span>
            <span class="feature-pill">📱 手机 / 电脑跨端同玩</span>
          </div>
        </div>
      </div>
    `;

    this.screenContainer
      .querySelector('#btn-start-adventure')
      ?.addEventListener('click', () => this.callbacks.onStartFromTitle());
    this.screenContainer
      .querySelector('#btn-open-online')
      ?.addEventListener('click', () => this.callbacks.onOpenOnlineLobby());
  }

  private renderOnlineLobbyScreen(): void {
    const snap = this.lobbySnapshot;
    const myChar = snap?.myChar ?? this.selectedChar;
    const myName = snap?.myName ?? '吉伊车手';
    const roomCode = snap?.roomCode ?? null;
    const isHost = snap?.isHost ?? false;
    const selectedTrack = snap?.selectedTrack ?? this.selectedTrack;
    const status = snap?.status ?? 'disconnected';
    const players = snap?.players ?? [];

    const charChipsHtml = PLAYABLE_CHARACTER_IDS.map((id) => {
      const c = CHARACTERS[id];
      const active = id === myChar ? 'selected' : '';
      return `
        <button type="button" class="online-char-chip ${active}" data-ochar="${id}" style="--char-color:${c.uiColor}">
          <span class="char-dot" style="background:${c.uiColor}"></span>
          <span>${c.name}</span>
        </button>
      `;
    }).join('');

    if (!roomCode) {
      const connecting = status === 'connecting';
      this.screenContainer.innerHTML = `
        <div class="select-char-screen online-lobby-screen">
          <div class="select-panel online-panel">
            <div class="panel-header">
              <h2 class="panel-title">🌐 好友联机对战大厅</h2>
              <span class="panel-step">PC / 手机跨端联机</span>
            </div>

            <div class="online-field">
              <label class="online-label" for="online-nick-input">你的车手昵称</label>
              <input
                type="text"
                id="online-nick-input"
                class="online-input"
                maxlength="10"
                value="${escapeHtml(myName)}"
                placeholder="输入昵称（最多10字）"
              />
            </div>

            <div class="online-field">
              <div class="online-label">先选一只出战小可爱</div>
              <div class="online-char-grid">${charChipsHtml}</div>
            </div>

            <div class="online-entry-box">
              <button type="button" class="candy-btn pink online-create-btn" id="btn-create-room" ${connecting ? 'disabled' : ''}>
                ${connecting ? '⏳ 正在连接联机节点…' : '🏠 创建新房间（生成 4 位房号）'}
              </button>

              <div class="online-divider"><span>或者输入好友房间号</span></div>

              <div class="online-join-row">
                <input
                  type="text"
                  id="online-code-input"
                  class="online-input online-code-input"
                  inputmode="numeric"
                  maxlength="6"
                  value="${escapeHtml(this.joinCodeDraft)}"
                  placeholder="输入 4 位房间号，如 4829"
                />
                <button type="button" class="candy-btn sky" id="btn-join-room" ${connecting ? 'disabled' : ''}>
                  加入房间
                </button>
              </div>
              <div class="online-err-msg" id="online-err-msg" style="display:${snap?.errorMsg ? 'block' : 'none'}">
                ${escapeHtml(snap?.errorMsg ?? '')}
              </div>
            </div>

            <div class="online-hint-tip">
              💡 无需注册账号！房主创建房间后，把<strong>4 位房间号</strong>或<strong>邀请链接</strong>发给朋友即可同场飙车（空位自动用 AI 补满 8 车）。
            </div>

            <div class="panel-footer">
              <button type="button" class="candy-btn cream" id="btn-online-back">← 返回标题</button>
            </div>
          </div>
        </div>
      `;

      const nickInput = this.screenContainer.querySelector<HTMLInputElement>('#online-nick-input');
      nickInput?.addEventListener('change', () => {
        this.callbacks.onOnlineSetNickname(nickInput.value);
      });
      nickInput?.addEventListener('blur', () => {
        this.callbacks.onOnlineSetNickname(nickInput.value);
      });

      const codeInput = this.screenContainer.querySelector<HTMLInputElement>('#online-code-input');
      codeInput?.addEventListener('input', () => {
        this.joinCodeDraft = codeInput.value.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 6);
        codeInput.value = this.joinCodeDraft;
      });
      codeInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          if (nickInput) this.callbacks.onOnlineSetNickname(nickInput.value);
          this.callbacks.onOnlineJoinRoom(codeInput.value);
        }
      });

      this.screenContainer.querySelectorAll<HTMLButtonElement>('.online-char-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.ochar as CharacterId;
          this.selectedChar = id;
          this.callbacks.onSelectCharacter(id);
          this.renderOnlineLobbyScreen();
        });
      });

      this.screenContainer.querySelector('#btn-create-room')?.addEventListener('click', () => {
        if (nickInput) this.callbacks.onOnlineSetNickname(nickInput.value);
        this.callbacks.onOnlineCreateRoom();
      });
      this.screenContainer.querySelector('#btn-join-room')?.addEventListener('click', () => {
        if (nickInput) this.callbacks.onOnlineSetNickname(nickInput.value);
        this.callbacks.onOnlineJoinRoom(codeInput?.value ?? this.joinCodeDraft);
      });
      this.screenContainer.querySelector('#btn-online-back')?.addEventListener('click', () => {
        this.callbacks.onBackToTitle();
      });
      return;
    }

    // INSIDE A ROOM!
    const pingText = snap?.pingMs !== null && snap?.pingMs !== undefined ? ` · ${snap.pingMs}ms` : '';
    const statusLabel =
      status === 'connected'
        ? snap?.transportMode === 'p2p'
          ? `⚡ P2P UDP 直连${pingText}`
          : `🟢 ${snap?.brokerName ?? '云端节点'}${pingText}`
        : status === 'connecting'
          ? '🟡 正在连接联机节点…'
          : '🔴 连接中断，请重新进房';

    const rosterHtml = players
      .map((p) => {
        const c = CHARACTERS[p.characterId] ?? CHARACTERS.chiikawa;
        const isMe = p.peerId === snap?.myPeerId;
        return `
          <div class="online-player-row ${isMe ? 'is-me' : ''}">
            <div class="online-player-left">
              <span class="char-dot" style="background:${c.uiColor}"></span>
              <span class="online-player-name">
                ${p.isHost ? '👑 ' : ''}${escapeHtml(p.name)}${isMe ? ' (你)' : ''}
              </span>
              <span class="online-player-char">${c.name}</span>
            </div>
            <span class="online-ready-pill ${p.ready ? 'ready' : ''}">
              ${p.isHost ? '房主' : p.ready ? '已准备 ✓' : '挑车中…'}
            </span>
          </div>
        `;
      })
      .join('');

    const tracksHtml = TRACK_LIST.map((t) => {
      const active = t.id === selectedTrack ? 'selected' : '';
      return `
        <button
          type="button"
          class="online-track-pill ${active}"
          data-otrack="${t.id}"
          ${isHost ? '' : 'disabled'}
        >
          <span>${t.theme === 'night_rainbow' ? '🌌' : '🌻'} ${t.name}</span>
          <small>${t.lengthLabel}</small>
        </button>
      `;
    }).join('');

    const myEntry = players.find((p) => p.peerId === snap?.myPeerId);
    const aiCount = snap?.aiCount ?? 0;
    const maxAi = snap?.maxAiCount ?? Math.max(0, 8 - players.length);
    const totalCars = players.length + aiCount;
    const aiSummary =
      aiCount === 0
        ? `仅好友竞速（共 ${totalCars} 车）`
        : `+${aiCount} 名 AI（共 ${totalCars} 车）`;

    const aiPresetValues = Array.from(new Set([0, 2, 4, maxAi])).filter((v) => v <= maxAi);
    const aiPresetsHtml = aiPresetValues
      .map((v) => {
        const label = v === 0 ? '0 纯好友' : v === maxAi && maxAi > 0 ? `满编(${v})` : `${v}`;
        return `<button type="button" class="ai-preset-btn ${aiCount === v ? 'active' : ''}" data-oai="${v}">${label}</button>`;
      })
      .join('');

    this.screenContainer.innerHTML = `
      <div class="select-char-screen online-lobby-screen">
        <div class="select-panel online-panel">
          <div class="online-room-banner">
            <div>
              <div class="online-room-label">房间号（发给好友即可加入）</div>
              <div class="online-room-code">${escapeHtml(roomCode)}</div>
            </div>
            <div class="online-room-right">
              <button type="button" class="candy-btn gold online-copy-btn" id="btn-copy-invite">
                📋 复制邀请链接
              </button>
              <div class="online-status-line ${snap?.transportMode === 'p2p' ? 'p2p-active' : ''}">${statusLabel}</div>
            </div>
          </div>

          <div class="online-section-head">
            <span>在线车手（${players.length} / 8 人）</span>
            <span class="online-ai-badge">🤖 ${aiSummary}</span>
          </div>
          <div class="online-roster">${rosterHtml}</div>

          <div class="ai-picker-bar online-ai-bar">
            <div class="ai-picker-top">
              <span class="ai-picker-label">🤖 电脑 AI 对手数量${isHost ? '' : '（房主设定）'}</span>
              ${
                isHost
                  ? `<div class="ai-stepper">
                      <button type="button" class="ai-step-btn" id="btn-oai-dec" ${aiCount <= 0 ? 'disabled' : ''}>−</button>
                      <span class="ai-step-val">${aiCount} 名</span>
                      <button type="button" class="ai-step-btn" id="btn-oai-inc" ${aiCount >= maxAi ? 'disabled' : ''}>+</button>
                    </div>`
                  : `<span class="ai-step-val">${aiCount} 名 AI</span>`
              }
            </div>
            ${isHost ? `<div class="ai-preset-row">${aiPresetsHtml}</div>` : ''}
          </div>

          <div class="online-field" style="margin-top:8px">
            <div class="online-label">切换你的出战角色</div>
            <div class="online-char-grid">${charChipsHtml}</div>
          </div>

          <div class="online-field" style="margin-top:8px">
            <div class="online-label">比赛赛道${isHost ? '（房主可切换）' : '（由房主选择）'}</div>
            <div class="online-track-row">${tracksHtml}</div>
          </div>

          <div class="panel-footer online-room-footer">
            <button type="button" class="candy-btn cream" id="btn-leave-room">← 退出房间</button>
            ${
              isHost
                ? `<button type="button" class="candy-btn pink" id="btn-host-start" ${status !== 'connected' ? 'disabled' : ''}>
                    🏁 全员发车！（${totalCars}车）
                  </button>`
                : `<button type="button" class="candy-btn ${myEntry?.ready ? 'sky' : 'pink'}" id="btn-guest-ready">
                    ${myEntry?.ready ? '⏳ 等待房主发车（取消准备）' : '✅ 我已准备好'}
                  </button>`
            }
          </div>
        </div>
      </div>
    `;

    const copyBtn = this.screenContainer.querySelector<HTMLButtonElement>('#btn-copy-invite');
    copyBtn?.addEventListener('click', () => {
      const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomCode)}`;
      const shareText = `快来一起玩《Chiikawa Kart 吉伊卡哇大冒险赛车》！房间号：${roomCode}，直接点链接加入：${inviteUrl}`;
      navigator.clipboard?.writeText(inviteUrl).catch(() => {
        window.prompt('复制下方链接发送给好友：', shareText);
      });
      copyBtn.textContent = '✅ 已复制链接！';
      if (this.copyToastTimer !== null) window.clearTimeout(this.copyToastTimer);
      this.copyToastTimer = window.setTimeout(() => {
        copyBtn.textContent = '📋 复制邀请链接';
      }, 1800);
    });

    this.screenContainer.querySelectorAll<HTMLButtonElement>('.online-char-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.ochar as CharacterId;
        this.selectedChar = id;
        this.callbacks.onSelectCharacter(id);
      });
    });

    if (isHost) {
      this.screenContainer.querySelectorAll<HTMLButtonElement>('.online-track-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tid = btn.dataset.otrack as TrackId;
          this.selectedTrack = tid;
          this.callbacks.onSelectTrack(tid);
        });
      });

      this.screenContainer.querySelector('#btn-oai-dec')?.addEventListener('click', () => {
        this.callbacks.onOnlineSetAiCount(Math.max(0, aiCount - 1));
      });
      this.screenContainer.querySelector('#btn-oai-inc')?.addEventListener('click', () => {
        this.callbacks.onOnlineSetAiCount(Math.min(maxAi, aiCount + 1));
      });
      this.screenContainer.querySelectorAll<HTMLButtonElement>('[data-oai]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onOnlineSetAiCount(Number(btn.dataset.oai ?? 0));
        });
      });
    }

    this.screenContainer.querySelector('#btn-leave-room')?.addEventListener('click', () => {
      this.callbacks.onOnlineLeaveRoom();
    });
    this.screenContainer.querySelector('#btn-host-start')?.addEventListener('click', () => {
      this.callbacks.onOnlineStartRace();
    });
    this.screenContainer.querySelector('#btn-guest-ready')?.addEventListener('click', () => {
      this.callbacks.onOnlineToggleReady();
    });
  }

  private renderCharSelectScreen(): void {
    const cfg = CHARACTERS[this.selectedChar];
    const cardsHtml = PLAYABLE_CHARACTER_IDS.map((id) => {
      const c = CHARACTERS[id];
      const active = id === this.selectedChar ? 'selected' : '';
      return `
        <button class="char-card ${active}" data-char="${id}" style="--char-color:${c.uiColor}">
          <div class="char-swatch">
            <span class="char-dot" style="background:${c.uiColor}"></span>
            <span class="char-name">${c.name}</span>
            <span class="char-jp">${c.jpName}</span>
          </div>
          <div class="char-role">${c.title}</div>
        </button>
      `;
    }).join('');

    const statBar = (label: string, val: number, color: string) => `
      <div class="stat-row">
        <span>${label}</span>
        <div class="stat-bar-bg">
          <div class="stat-bar-fill" style="width:${val * 10}%; background:${color}"></div>
        </div>
        <span>${val}</span>
      </div>
    `;

    this.screenContainer.innerHTML = `
      <div class="select-char-screen">
        <div class="select-panel">
          <div class="panel-header">
            <h2 class="panel-title">选择萌系车手（7 位图鉴主角）</h2>
            <span class="panel-step">STEP 1 / 2</span>
          </div>

          <div class="char-grid">${cardsHtml}</div>

          <p class="char-desc">
            ${cfg.description}<br/>
            <span class="char-taunt-preview">💬 嘲讽台词：「${cfg.tauntText}」</span>
          </p>

          <div class="stats-box">
            ${statBar('极速', cfg.stats.speed, 'linear-gradient(90deg, #ff7eb3, #ff5088)')}
            ${statBar('加速', cfg.stats.acceleration, 'linear-gradient(90deg, #ffd447, #ff9924)')}
            ${statBar('操控', cfg.stats.handling, 'linear-gradient(90deg, #5be3ff, #369eff)')}
            ${statBar('漂移', cfg.stats.drift, 'linear-gradient(90deg, #b88cff, #8c52ff)')}
          </div>

          <div class="panel-footer">
            <button class="candy-btn cream" id="btn-back-title">← 返回标题</button>
            <button class="candy-btn pink" id="btn-next-track">选择赛道 →</button>
          </div>
        </div>
      </div>
    `;

    this.screenContainer.querySelectorAll<HTMLButtonElement>('.char-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.char as CharacterId;
        this.selectedChar = id;
        this.callbacks.onSelectCharacter(id);
        this.renderCharSelectScreen();
      });
    });

    this.screenContainer
      .querySelector('#btn-back-title')
      ?.addEventListener('click', () => this.callbacks.onBackToTitle());
    this.screenContainer
      .querySelector('#btn-next-track')
      ?.addEventListener('click', () => this.callbacks.onConfirmCharacter());
  }

  private renderTrackSelectScreen(): void {
    const cardsHtml = TRACK_LIST.map((t) => {
      const sel = t.id === this.selectedTrack ? 'selected' : '';
      const bg = `linear-gradient(135deg, ${t.previewColors[0]}, ${t.previewColors[1]} 55%, ${t.previewColors[2]})`;
      return `
        <button class="track-card ${sel}" data-track="${t.id}">
          <div class="track-preview-banner" style="background:${bg}">
            <canvas class="track-preview-canvas" width="240" height="155" data-preview-track="${t.id}"></canvas>
            <span class="track-diff-badge">${t.difficulty}</span>
            <span class="track-len-badge">🏁 ${t.lengthLabel}</span>
          </div>
          <div class="track-card-body">
            <h3 class="track-card-title">${t.name}</h3>
            <p class="track-card-sub">${t.subtitle}</p>
          </div>
        </button>
      `;
    }).join('');

    this.screenContainer.innerHTML = `
      <div class="select-track-screen">
        <div class="track-modal">
          <div class="panel-header">
            <h2 class="panel-title">选择冒险赛道（3 圈制）</h2>
            <span class="panel-step">STEP 2 / 2 · ${CHARACTERS[this.selectedChar].name}</span>
          </div>

          <div class="track-cards">${cardsHtml}</div>

          <div class="ai-picker-bar solo-ai-bar">
            <div class="ai-picker-top">
              <span class="ai-picker-label">🤖 电脑 AI 选手数量（共 ${this.soloAiCount + 1} 车同场）</span>
              <div class="ai-stepper">
                <button type="button" class="ai-step-btn" id="btn-sai-dec" ${this.soloAiCount <= 0 ? 'disabled' : ''}>−</button>
                <span class="ai-step-val">${this.soloAiCount} 名 AI</span>
                <button type="button" class="ai-step-btn" id="btn-sai-inc" ${this.soloAiCount >= 7 ? 'disabled' : ''}>+</button>
              </div>
            </div>
            <div class="ai-preset-row">
              <button type="button" class="ai-preset-btn ${this.soloAiCount === 0 ? 'active' : ''}" data-sai="0">0 独自练车</button>
              <button type="button" class="ai-preset-btn ${this.soloAiCount === 3 ? 'active' : ''}" data-sai="3">3 名 AI</button>
              <button type="button" class="ai-preset-btn ${this.soloAiCount === 5 ? 'active' : ''}" data-sai="5">5 名 AI</button>
              <button type="button" class="ai-preset-btn ${this.soloAiCount === 7 ? 'active' : ''}" data-sai="7">7 满编8车</button>
            </div>
          </div>

          <div class="panel-footer">
            <button class="candy-btn cream" id="btn-back-char">← 重选角色</button>
            <button class="candy-btn gold" id="btn-launch-race">🏁 立刻发车！</button>
          </div>
        </div>
      </div>
    `;

    // Draw crisp spline minimap silhouettes inside each track card
    for (const track of TRACK_LIST) {
      const canvas = this.screenContainer.querySelector<HTMLCanvasElement>(
        `canvas[data-preview-track="${track.id}"]`
      );
      if (canvas) {
        this.drawTrackPreviewSilhouette(canvas, new TrackSpline(track, 160));
      }
    }

    this.screenContainer.querySelectorAll<HTMLButtonElement>('.track-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.track as TrackId;
        this.selectedTrack = id;
        this.callbacks.onSelectTrack(id);
        this.renderTrackSelectScreen();
      });
    });

    const updateSoloAi = (next: number) => {
      this.soloAiCount = Math.max(0, Math.min(7, next));
      this.callbacks.onChangeSoloAiCount(this.soloAiCount);
      this.renderTrackSelectScreen();
    };
    this.screenContainer.querySelector('#btn-sai-dec')?.addEventListener('click', () => {
      updateSoloAi(this.soloAiCount - 1);
    });
    this.screenContainer.querySelector('#btn-sai-inc')?.addEventListener('click', () => {
      updateSoloAi(this.soloAiCount + 1);
    });
    this.screenContainer.querySelectorAll<HTMLButtonElement>('[data-sai]').forEach((btn) => {
      btn.addEventListener('click', () => {
        updateSoloAi(Number(btn.dataset.sai ?? 7));
      });
    });

    this.screenContainer
      .querySelector('#btn-back-char')
      ?.addEventListener('click', () => this.callbacks.onBackToCharSelect());
    this.screenContainer
      .querySelector('#btn-launch-race')
      ?.addEventListener('click', () => this.callbacks.onStartRace());
  }

  private drawTrackPreviewSilhouette(canvas: HTMLCanvasElement, spline: TrackSpline): void {
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const { minX, maxX, minZ, maxZ } = spline.bounds;
    const pad = 20;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((canvas.width - pad * 2) / spanX, (canvas.height - pad * 2) / spanZ);
    const ox = (canvas.width - spanX * scale) * 0.5;
    const oz = (canvas.height - spanZ * scale) * 0.5;

    const mapPt = (p: { x: number; z: number }) => ({
      x: ox + (p.x - minX) * scale,
      y: oz + (p.z - minZ) * scale,
    });

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer white border
    ctx.beginPath();
    spline.minimapPoints.forEach((pt, idx) => {
      const m = mapPt(pt);
      if (idx === 0) ctx.moveTo(m.x, m.y);
      else ctx.lineTo(m.x, m.y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = 13;
    ctx.stroke();

    // Inner track stroke
    ctx.strokeStyle = spline.config.theme === 'night_rainbow' ? '#5848C4' : '#53607A';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Start marker
    const sp = mapPt(spline.minimapPoints[0]);
    ctx.fillStyle = '#FFE047';
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  private renderRacingHud(): void {
    this.screenContainer.innerHTML = `
      <div class="hud-root">
        <div class="hud-item-wrap">
          <div class="hud-item-box" id="hud-item-box">
            <span class="hud-item-empty">?</span>
          </div>
          <div class="hud-item-meta" id="hud-item-meta" style="display:none">
            <div class="hud-item-name" id="hud-item-name"></div>
            <div class="hud-item-hint" id="hud-item-hint"></div>
            <div class="hud-trail-badge" id="hud-trail-badge" style="display:none">🛡 车尾挂载防御中</div>
          </div>
        </div>

        <div class="hud-top-right">
          ${
            this.onlineBadgeInfo
              ? `<div class="hud-online-badge ${this.onlineBadgeInfo.transportMode === 'p2p' ? 'is-p2p' : ''}" id="hud-online-badge">${escapeHtml(this.formatOnlineBadgeText(this.onlineBadgeInfo))}</div>`
              : ''
          }
          <div class="hud-pill hud-lap-pill">
            <span class="hud-pill-label">LAP</span>
            <span class="hud-pill-val" id="hud-lap-val">1/3</span>
          </div>
          <div class="hud-pill hud-time-pill">
            <span class="hud-pill-label">TIME</span>
            <span class="hud-pill-val" id="hud-time-val">00:00.0</span>
          </div>
          <button class="hud-sens-btn" id="btn-hud-sens" title="调整转向灵敏度">
            🎛 ${this.sensitivity.toFixed(1)}×
          </button>
          <button class="hud-auto-btn ${this.autoAccel ? 'on' : ''}" id="btn-auto-accel" title="切换自动加速">
            ${this.autoAccel ? '⚡自动加速' : '手动油门'}
          </button>
          <button class="hud-pause-btn" id="btn-hud-pause" title="暂停 (Esc)">${ICON_PAUSE}</button>
        </div>

        <div class="hud-center-stage" id="hud-center-stage"></div>

        <div class="hud-minimap-card">
          <canvas class="hud-minimap-canvas" id="hud-minimap" width="150" height="150"></canvas>
        </div>

        <div class="hud-controls-bar">
          <span><span class="keycap">WASD</span>驾驶</span>
          <span><span class="keycap">Space/Shift</span>小跳·三段漂移·特技</span>
          <span><span class="keycap">E/J</span>道具(长按挂尾防)</span>
          <span class="taunt-pill-hud" id="hud-taunt-pill"><span class="keycap">C/F</span>💬 嘲讽挑衅</span>
        </div>

        <div class="hud-bottom-right">
          <div class="hud-drift-bar" id="hud-drift-bar">
            <div class="hud-drift-fill" id="hud-drift-fill" style="width:0%"></div>
          </div>
          <div class="hud-rank-speed">
            <div class="hud-rank-badge" id="hud-rank-badge">1<span class="hud-rank-suffix">st</span></div>
            <div class="hud-speed-pill">
              <div class="hud-speed-num" id="hud-speed-num">0</div>
              <div class="hud-speed-unit">KM/H</div>
            </div>
          </div>
        </div>

        <div class="touch-controls ${this.isTouchMode ? 'touch-active' : ''}" id="hud-touch-controls">
          <div class="touch-left-zone">
            <div class="steer-pad" id="touch-steer-pad" role="slider" aria-label="转向滑盘">
              <span class="steer-arrow left">◀</span>
              <div class="steer-thumb" id="touch-steer-thumb"></div>
              <span class="steer-arrow right">▶</span>
            </div>
          </div>

          <div class="touch-right-zone">
            <button class="touch-btn touch-brake" data-vkey="KeyS">刹车</button>
            <button class="touch-btn touch-taunt" id="touch-taunt-btn" data-vkey="KeyC">💬</button>
            <button class="touch-btn touch-item" id="touch-item-btn" data-vkey="KeyE">
              <span class="touch-item-label">道具</span>
            </button>
            <button class="touch-btn touch-gas" id="touch-gas-btn" data-vkey="KeyW" style="display:${this.autoAccel ? 'none' : 'flex'}">加速</button>
            <button class="touch-btn touch-drift" id="touch-drift-btn" data-vkey="Space">
              <span class="touch-drift-title">漂移</span>
              <span class="touch-drift-sub">跳 / 特技</span>
            </button>
          </div>
        </div>
      </div>
    `;

    const minimapCanvas = this.screenContainer.querySelector<HTMLCanvasElement>('#hud-minimap')!;
    this.hudRefs = {
      itemBox: this.screenContainer.querySelector('#hud-item-box')!,
      itemMeta: this.screenContainer.querySelector('#hud-item-meta')!,
      itemName: this.screenContainer.querySelector('#hud-item-name')!,
      itemHint: this.screenContainer.querySelector('#hud-item-hint')!,
      trailBadge: this.screenContainer.querySelector('#hud-trail-badge')!,
      lapVal: this.screenContainer.querySelector('#hud-lap-val')!,
      timeVal: this.screenContainer.querySelector('#hud-time-val')!,
      rankBadge: this.screenContainer.querySelector('#hud-rank-badge')!,
      speedNum: this.screenContainer.querySelector('#hud-speed-num')!,
      driftBar: this.screenContainer.querySelector('#hud-drift-bar')!,
      driftFill: this.screenContainer.querySelector('#hud-drift-fill')!,
      tauntPill: this.screenContainer.querySelector('#hud-taunt-pill')!,
      touchControls: this.screenContainer.querySelector('#hud-touch-controls')!,
      touchDriftBtn: this.screenContainer.querySelector('#touch-drift-btn')!,
      touchItemBtn: this.screenContainer.querySelector('#touch-item-btn')!,
      touchTauntBtn: this.screenContainer.querySelector('#touch-taunt-btn')!,
      touchGasBtn: this.screenContainer.querySelector('#touch-gas-btn')!,
      autoAccelBtn: this.screenContainer.querySelector('#btn-auto-accel')!,
      hudSensBtn: this.screenContainer.querySelector('#btn-hud-sens')!,
      minimapCanvas,
      minimapCtx: minimapCanvas.getContext('2d')!,
      centerStage: this.screenContainer.querySelector('#hud-center-stage')!,
    };

    this.screenContainer
      .querySelector('#btn-hud-pause')
      ?.addEventListener('click', () => this.callbacks.onTogglePause());

    this.hudRefs.hudSensBtn.addEventListener('click', () => {
      if (this.currentState === 'RACING') {
        this.callbacks.onTogglePause();
      } else {
        this.openStandaloneSettingsModal();
      }
    });

    this.hudRefs.autoAccelBtn.addEventListener('click', () => {
      this.callbacks.onToggleAutoAccel?.();
    });

    // Continuous multi-touch Analog Steering Pad (zero drop-outs on rapid S-curves!)
    const steerPad = this.screenContainer.querySelector<HTMLElement>('#touch-steer-pad')!;
    const steerThumb = this.screenContainer.querySelector<HTMLElement>('#touch-steer-thumb')!;
    let steerPointerId: number | null = null;

    const updateSteerFromEvent = (e: PointerEvent) => {
      const rect = steerPad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const half = Math.max(1, rect.width * 0.42);
      const raw = (e.clientX - cx) / half; // -1 left .. +1 right
      const clamped = Math.max(-1, Math.min(1, raw));
      const deadzone = 0.08;
      let shaped = 0;
      if (Math.abs(clamped) > deadzone) {
        const norm = (Math.abs(clamped) - deadzone) / (1 - deadzone);
        // Adapt touch curve smoothly to user sensitivity: softer center at low sens, snappy response at high sens!
        const exponent = Math.max(0.55, Math.min(1.5, 1.08 - (this.sensitivity - 1.0) * 0.52));
        shaped = Math.sign(clamped) * Math.pow(norm, exponent);
      }
      // Left = +1, Right = -1 in game steering axis
      this.callbacks.onTouchSteer?.(-shaped);

      const maxVisualOffset = rect.width * 0.31;
      steerThumb.style.transform = `translate3d(${clamped * maxVisualOffset}px, 0, 0)`;
      steerPad.classList.toggle('steer-left', shaped < -0.1);
      steerPad.classList.toggle('steer-right', shaped > 0.1);
    };

    const releaseSteer = (e: PointerEvent) => {
      if (steerPointerId === null || e.pointerId !== steerPointerId) return;
      steerPointerId = null;
      this.callbacks.onTouchSteer?.(0);
      steerThumb.style.transform = 'translate3d(0, 0, 0)';
      steerPad.classList.remove('active', 'steer-left', 'steer-right');
    };

    steerPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (steerPointerId !== null) return;
      steerPointerId = e.pointerId;
      steerPad.setPointerCapture(e.pointerId);
      steerPad.classList.add('active');
      updateSteerFromEvent(e);
    });
    steerPad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== steerPointerId) return;
      e.preventDefault();
      updateSteerFromEvent(e);
    });
    steerPad.addEventListener('pointerup', releaseSteer);
    steerPad.addEventListener('pointercancel', releaseSteer);
    steerPad.addEventListener('lostpointercapture', releaseSteer);

    // Independent multi-touch action buttons with dedicated pointer capture!
    this.screenContainer.querySelectorAll<HTMLButtonElement>('.touch-btn').forEach((btn) => {
      const code = btn.dataset.vkey!;
      let activePid: number | null = null;

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (activePid !== null) return;
        activePid = e.pointerId;
        btn.setPointerCapture(e.pointerId);
        btn.classList.add('active');
        this.callbacks.onVirtualKey?.(code, true);
      });

      const release = (e: PointerEvent) => {
        if (activePid === null || e.pointerId !== activePid) return;
        activePid = null;
        btn.classList.remove('active');
        this.callbacks.onVirtualKey?.(code, false);
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    });
  }

  private buildSensitivityControlsHtml(): string {
    const label =
      this.sensitivity <= 0.8
        ? '柔和稳健'
        : this.sensitivity <= 1.2
          ? '标准推荐'
          : '疾速灵敏';
    return `
      <div class="sens-box">
        <div class="sens-header">
          <span>🎮 转向灵敏度（触屏 / 键盘）</span>
          <span class="sens-value-badge"><strong id="sens-val-text">${this.sensitivity.toFixed(1)}×</strong> · <span id="sens-tier-text">${label}</span></span>
        </div>
        <div class="sens-slider-row">
          <button type="button" class="sens-step-btn" id="sens-dec-btn" aria-label="降低灵敏度">−</button>
          <input
            type="range"
            id="sens-range-input"
            class="sens-slider"
            min="0.5"
            max="1.8"
            step="0.1"
            value="${this.sensitivity.toFixed(1)}"
          />
          <button type="button" class="sens-step-btn" id="sens-inc-btn" aria-label="提高灵敏度">+</button>
        </div>
        <div class="sens-presets">
          <button type="button" class="sens-preset-btn ${Math.abs(this.sensitivity - 0.7) < 0.05 ? 'active' : ''}" data-sens="0.7">柔和 0.7×</button>
          <button type="button" class="sens-preset-btn ${Math.abs(this.sensitivity - 1.0) < 0.05 ? 'active' : ''}" data-sens="1.0">标准 1.0×</button>
          <button type="button" class="sens-preset-btn ${Math.abs(this.sensitivity - 1.4) < 0.05 ? 'active' : ''}" data-sens="1.4">灵敏 1.4×</button>
        </div>
        <div class="sens-auto-row">
          <span>⚡ 自动加速（手机推荐开启）</span>
          <button type="button" class="sens-toggle-btn ${this.autoAccel ? 'on' : ''}" id="modal-auto-toggle">
            ${this.autoAccel ? '已开启 ON' : '已关闭 OFF'}
          </button>
        </div>
        <div class="sens-auto-row" style="margin-top:8px">
          <span>🚀 画面性能模式</span>
          <button type="button" class="sens-toggle-btn ${this.quality === 'performance' ? 'on' : ''}" id="modal-quality-toggle">
            ${this.quality === 'performance' ? '流畅高帧（推荐手机）' : '高清泛光（电脑）'}
          </button>
        </div>
      </div>
    `;
  }

  private bindSensitivityControls(container: HTMLElement): void {
    const slider = container.querySelector<HTMLInputElement>('#sens-range-input');
    const decBtn = container.querySelector<HTMLButtonElement>('#sens-dec-btn');
    const incBtn = container.querySelector<HTMLButtonElement>('#sens-inc-btn');
    const valText = container.querySelector<HTMLElement>('#sens-val-text');
    const tierText = container.querySelector<HTMLElement>('#sens-tier-text');
    const presets = container.querySelectorAll<HTMLButtonElement>('.sens-preset-btn');
    const autoBtn = container.querySelector<HTMLButtonElement>('#modal-auto-toggle');
    const qualityBtn = container.querySelector<HTMLButtonElement>('#modal-quality-toggle');

    const applyVal = (v: number) => {
      const rounded = Math.round(Math.max(0.5, Math.min(1.8, v)) * 10) / 10;
      this.setSensitivity(rounded);
      if (slider) slider.value = rounded.toFixed(1);
      if (valText) valText.textContent = `${rounded.toFixed(1)}×`;
      if (tierText) {
        tierText.textContent =
          rounded <= 0.8 ? '柔和稳健' : rounded <= 1.2 ? '标准推荐' : '疾速灵敏';
      }
      presets.forEach((b) => {
        b.classList.toggle('active', Math.abs(Number(b.dataset.sens) - rounded) < 0.05);
      });
      this.callbacks.onChangeSensitivity?.(rounded);
    };

    slider?.addEventListener('input', () => {
      applyVal(Number.parseFloat(slider.value));
    });
    slider?.addEventListener('change', () => {
      applyVal(Number.parseFloat(slider.value));
    });

    decBtn?.addEventListener('click', () => applyVal(this.sensitivity - 0.1));
    incBtn?.addEventListener('click', () => applyVal(this.sensitivity + 0.1));

    presets.forEach((btn) => {
      btn.addEventListener('click', () => {
        applyVal(Number.parseFloat(btn.dataset.sens ?? '1.0'));
      });
    });

    autoBtn?.addEventListener('click', () => {
      const next = this.callbacks.onToggleAutoAccel?.() ?? !this.autoAccel;
      autoBtn.classList.toggle('on', next);
      autoBtn.textContent = next ? '已开启 ON' : '已关闭 OFF';
    });

    qualityBtn?.addEventListener('click', () => {
      const next = this.callbacks.onToggleQuality?.() ?? this.quality;
      qualityBtn.classList.toggle('on', next === 'performance');
      qualityBtn.textContent = next === 'performance' ? '流畅高帧（推荐手机）' : '高清泛光（电脑）';
    });
  }

  private openStandaloneSettingsModal(): void {
    this.closeStandaloneSettingsModal();
    const overlay = document.createElement('div');
    overlay.className = 'pause-overlay';
    overlay.innerHTML = `
      <div class="pause-card">
        <h2>操控与灵敏度设置</h2>
        ${this.buildSensitivityControlsHtml()}
        <div class="pause-btns">
          <button class="candy-btn pink" id="btn-close-settings">完成 ✓</button>
        </div>
      </div>
    `;
    this.bindSensitivityControls(overlay);
    overlay.querySelector('#btn-close-settings')?.addEventListener('click', () => {
      this.closeStandaloneSettingsModal();
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) this.closeStandaloneSettingsModal();
    });
    this.settingsModal = overlay;
    this.root.appendChild(overlay);
  }

  private closeStandaloneSettingsModal(): void {
    if (this.settingsModal) {
      this.settingsModal.remove();
      this.settingsModal = null;
    }
  }

  private renderPauseOverlay(): void {
    const isOnline = Boolean(this.onlineBadgeInfo);
    const overlay = document.createElement('div');
    overlay.className = 'pause-overlay';
    overlay.innerHTML = `
      <div class="pause-card">
        <h2>${isOnline ? '联机菜单（赛况实时同步中）' : '游戏暂停'}</h2>
        ${this.buildSensitivityControlsHtml()}
        <div class="pause-btns">
          <button class="candy-btn pink" id="btn-resume">继续竞速 ▶</button>
          ${
            isOnline
              ? `<button class="candy-btn cream" id="btn-quit-online">退出联机房间</button>`
              : `<button class="candy-btn sky" id="btn-restart">重新开始本局</button>
                 <button class="candy-btn cream" id="btn-quit-tracks">更换赛道 / 角色</button>`
          }
        </div>
      </div>
    `;
    this.bindSensitivityControls(overlay);
    overlay.querySelector('#btn-resume')?.addEventListener('click', () => this.callbacks.onTogglePause());
    overlay.querySelector('#btn-restart')?.addEventListener('click', () => this.callbacks.onRestartRace());
    overlay
      .querySelector('#btn-quit-tracks')
      ?.addEventListener('click', () => this.callbacks.onQuitToTrackSelect());
    overlay
      .querySelector('#btn-quit-online')
      ?.addEventListener('click', () => this.callbacks.onOnlineLeaveRoom());
    this.screenContainer.appendChild(overlay);
  }

  private renderFinishBanner(rank: number): void {
    const suffix = this.ordinal(rank);
    const cheer = rank === 1 ? '冠军诞生！太棒啦！' : rank <= 3 ? '登上领奖台啦！' : '完赛辛苦啦！';
    this.screenContainer.innerHTML = `
      <div class="finish-overlay-banner">
        <div class="finish-big">FINISH!</div>
        <div class="finish-sub">第 ${rank}${suffix} 名 · ${cheer}</div>
      </div>
    `;
  }

  private renderPodiumResults(results: RaceResultEntry[], track?: TrackConfig): void {
    const playerEntry = results.find((r) => r.isPlayer);
    const rowsHtml = results
      .map((r) => {
        const crown = r.rank === 1 ? ICON_CROWN : '';
        const tag = r.isPlayer ? ' (你)' : r.isRemoteHuman ? ' ★好友' : '';
        return `
          <div class="result-row ${r.isPlayer ? 'is-player' : ''} ${r.isRemoteHuman ? 'is-friend' : ''}">
            <div class="result-rank">#${r.rank}</div>
            <div class="result-name">
              <span class="char-dot" style="background:${r.uiColor}"></span>
              <span>${escapeHtml(r.name)}${tag}</span>
              ${crown}
            </div>
            <div class="result-time">${r.finished ? this.formatTime(r.totalTime) : '竞速中'}</div>
          </div>
        `;
      })
      .join('');

    const bestLapStr =
      playerEntry && Number.isFinite(playerEntry.bestLapTime)
        ? this.formatTime(playerEntry.bestLapTime)
        : '--:--.-';

    const titleText =
      playerEntry?.rank === 1
        ? '🏆 冠军大奖杯！'
        : (playerEntry?.rank ?? 6) <= 3
          ? '🎉 闪耀登台！'
          : '🌟 冒险完赛！';

    this.screenContainer.innerHTML = `
      <div class="podium-banner-top">
        <h2>${titleText}</h2>
        <p>${track?.name ?? '吉伊卡哇大奖赛'} · 3 圈完整结算</p>
      </div>

      <div class="podium-screen">
        <div class="results-panel">
          <div class="panel-header">
            <h2 class="panel-title">比赛成绩榜</h2>
            <span class="panel-step">你的名次：第 ${playerEntry?.rank ?? 1} 名</span>
          </div>

          <div class="results-list">${rowsHtml}</div>

          <div class="best-lap-pill">
            <span>⏱ 你的最快单圈</span>
            <span>${bestLapStr}</span>
          </div>

          <div class="results-actions">
            ${
              this.onlineBadgeInfo
                ? this.onlineBadgeInfo.isHost
                  ? `<button class="candy-btn pink" id="btn-online-rematch">🔄 返回房间再来一局</button>
                     <button class="candy-btn cream" id="btn-online-exit">退出联机房间</button>`
                  : `<button class="candy-btn sky" id="btn-online-wait" disabled>⏳ 等待房主开启下一局…</button>
                     <button class="candy-btn cream" id="btn-online-exit">退出联机房间</button>`
                : `<button class="candy-btn pink" id="btn-play-again">再来一局</button>
                   <button class="candy-btn sky" id="btn-change-track">更换赛道</button>
                   <button class="candy-btn cream" id="btn-change-char">重选角色</button>`
            }
          </div>
        </div>
      </div>
    `;

    this.screenContainer
      .querySelector('#btn-play-again')
      ?.addEventListener('click', () => this.callbacks.onRestartRace());
    this.screenContainer
      .querySelector('#btn-change-track')
      ?.addEventListener('click', () => this.callbacks.onQuitToTrackSelect());
    this.screenContainer
      .querySelector('#btn-change-char')
      ?.addEventListener('click', () => this.callbacks.onBackToCharSelect());
    this.screenContainer
      .querySelector('#btn-online-rematch')
      ?.addEventListener('click', () => this.callbacks.onOnlineReturnToLobby());
    this.screenContainer
      .querySelector('#btn-online-exit')
      ?.addEventListener('click', () => this.callbacks.onOnlineLeaveRoom());
  }

  public updateHud(
    snap: KartHudSnapshot,
    countdownText: string | null,
    isSpeedBoostVisual: boolean
  ): void {
    this.speedLines.classList.toggle('active', isSpeedBoostVisual && this.currentState === 'RACING');
    if (!this.hudRefs) return;

    const h = this.hudRefs;

    // Lap & Time
    h.lapVal.textContent = `${snap.lap}/${snap.totalLaps}`;
    h.timeVal.textContent = this.formatTime(snap.raceTime);

    // Speed
    h.speedNum.textContent = String(Math.max(0, Math.round(snap.speedKmh)));

    // Rank badge
    const suffix = this.ordinal(snap.rank);
    const rankClass =
      snap.rank === 1
        ? ''
        : snap.rank === 2
          ? 'rank-2'
          : snap.rank === 3
            ? 'rank-3'
            : 'rank-other';
    h.rankBadge.className = `hud-rank-badge ${rankClass}`;
    h.rankBadge.innerHTML = `${snap.rank}<span class="hud-rank-suffix">${suffix}</span>`;

    // Drift charge bar visual feedback + touch drift button tier glow!
    const showDrift = snap.driftChargeProgress > 0.02;
    h.driftBar.classList.toggle('visible', showDrift);
    if (showDrift) {
      h.driftFill.style.width = `${Math.min(100, Math.round(snap.driftChargeProgress * 100))}%`;
      h.driftFill.className = `hud-drift-fill ${snap.driftLevel > 0 ? `tier-${snap.driftLevel}` : ''}`;
    }
    h.touchDriftBtn.classList.toggle('tier-1', snap.driftLevel === 1);
    h.touchDriftBtn.classList.toggle('tier-2', snap.driftLevel === 2);
    h.touchDriftBtn.classList.toggle('tier-3', snap.driftLevel === 3);

    // Taunt cooldown indicator pill & touch button
    h.tauntPill.classList.toggle('cooling', !snap.tauntReady);
    h.touchTauntBtn.classList.toggle('cooling', !snap.tauntReady);

    // Item Roulette / Held Item box + live icon mirror inside Touch Item Button!
    const shownItem: ItemType | null = snap.isRouletteSpinning
      ? snap.rouletteItem
      : snap.currentItem;
    const itemKey = `${shownItem ?? 'none'}|${snap.isRouletteSpinning}|${snap.trailingItem ?? 'none'}`;
    if (itemKey !== this.lastRenderedItemKey) {
      this.lastRenderedItemKey = itemKey;
      h.itemBox.classList.toggle('spinning', snap.isRouletteSpinning);
      h.itemBox.classList.toggle('ready', Boolean(snap.currentItem && !snap.isRouletteSpinning));
      h.touchItemBtn.classList.toggle('has-item', Boolean(snap.currentItem && !snap.isRouletteSpinning));
      h.touchItemBtn.classList.toggle('trailing', Boolean(snap.trailingItem));

      if (shownItem) {
        const svg = getItemSvg(shownItem);
        h.itemBox.innerHTML = svg;
        h.touchItemBtn.innerHTML = svg;
      } else {
        h.itemBox.innerHTML = `<span class="hud-item-empty">?</span>`;
        h.touchItemBtn.innerHTML = `<span class="touch-item-label">道具</span>`;
      }

      if (snap.currentItem && !snap.isRouletteSpinning) {
        const info = ITEM_LABELS[snap.currentItem];
        h.itemMeta.style.display = 'block';
        h.itemName.textContent = info.name;
        h.itemHint.textContent = info.hint;
        h.trailBadge.style.display = snap.trailingItem ? 'inline-block' : 'none';
      } else {
        h.itemMeta.style.display = 'none';
      }
    }

    // Center stage banners (Countdown + Rocket Start meter / Boost Flash / Warning / Wrong Way)
    const bannerKey = `${countdownText ?? ''}|${snap.boostFlashText ?? ''}|${snap.incomingWarning}|${snap.wrongWay}|${Math.round(snap.startBoostHeat * 40)}|${this.isTouchMode}`;
    if (bannerKey !== this.lastCenterBannerKey) {
      this.lastCenterBannerKey = bannerKey;
      let html = '';

      if (countdownText) {
        const isGo = countdownText === 'GO!';
        html += `<div class="countdown-num ${isGo ? 'go' : ''}">${countdownText}</div>`;
        if (!isGo) {
          const pct = Math.min(100, Math.round(snap.startBoostHeat * 100));
          const tip = this.isTouchMode
            ? '🚀 倒计时「2」时按住右下【漂移】触发火箭起步！'
            : '🚀 在倒计时「2」时按住 W 触发火箭起步！';
          html += `
            <div class="rocket-tip">${tip}</div>
            <div class="rocket-meter">
              <div class="rocket-sweetzone"></div>
              <div class="rocket-meter-fill" style="width:${pct}%"></div>
            </div>
          `;
        }
      } else if (snap.boostFlashText) {
        html += `<div class="boost-flash-banner">${snap.boostFlashText}</div>`;
      }

      if (snap.incomingWarning === 'chimera') {
        html += `<div class="warning-banner">⚠️ 暴走奇美拉锁定第 1 名！即将爆破！</div>`;
      } else if (snap.incomingWarning === 'red_star') {
        const warnTip = this.isTouchMode ? '长按【道具】挂尾防御！' : '长按 E 挂尾防御！';
        html += `<div class="warning-banner">⚠️ 追踪红星星来袭！${warnTip}</div>`;
      }

      if (snap.wrongWay) {
        html += `<div class="wrongway-banner">↺ 逆行！请调头前进</div>`;
      }

      h.centerStage.innerHTML = html;
    }

    // Minimap update (throttle to 30FPS on mobile performance mode for smoother GPU compositing)
    this.minimapFrameSkip = (this.minimapFrameSkip + 1) % (this.quality === 'performance' ? 2 : 1);
    if (this.minimapFrameSkip === 0) {
      this.drawLiveMinimap(h.minimapCanvas, h.minimapCtx, snap.minimapRacers);
    }
  }

  private drawLiveMinimap(
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    racers: KartHudSnapshot['minimapRacers']
  ): void {
    if (!this.currentSpline) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const { minX, maxX, minZ, maxZ } = this.currentSpline.bounds;
    const pad = 14;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((canvas.width - pad * 2) / spanX, (canvas.height - pad * 2) / spanZ);
    const ox = (canvas.width - spanX * scale) * 0.5;
    const oz = (canvas.height - spanZ * scale) * 0.5;

    const toPx = (x: number, z: number) => ({
      x: ox + (x - minX) * scale,
      y: oz + (z - minZ) * scale,
    });

    // Track outline
    ctx.beginPath();
    this.currentSpline.minimapPoints.forEach((p, idx) => {
      const m = toPx(p.x, p.z);
      if (idx === 0) ctx.moveTo(m.x, m.y);
      else ctx.lineTo(m.x, m.y);
    });
    ctx.closePath();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.lineWidth = 7.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(62, 74, 128, 0.9)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Start finish dot
    const startPt = toPx(this.currentSpline.minimapPoints[0].x, this.currentSpline.minimapPoints[0].z);
    ctx.fillStyle = '#FFE047';
    ctx.fillRect(startPt.x - 4, startPt.y - 2, 8, 4);

    // Draw AI dots first, remote human friends next, then local player dot on top!
    const layer = (r: { isPlayer: boolean; isRemoteHuman?: boolean }) =>
      r.isPlayer ? 2 : r.isRemoteHuman ? 1 : 0;
    const sorted = [...racers].sort((a, b) => layer(a) - layer(b));
    for (const r of sorted) {
      const p = toPx(r.x, r.z);
      if (r.isRemoteHuman) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7.6, 0, Math.PI * 2);
        ctx.strokeStyle = '#FFE055';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, r.isPlayer ? 6.2 : r.isRemoteHuman ? 5.2 : 4.0, 0, Math.PI * 2);
      ctx.fillStyle = r.color;
      ctx.fill();
      ctx.lineWidth = r.isPlayer ? 2.5 : 1.6;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
    }
  }

  private formatTime(sec: number): string {
    const clamped = Math.max(0, sec);
    const mins = Math.floor(clamped / 60);
    const secs = Math.floor(clamped % 60);
    const tenths = Math.floor((clamped * 10) % 10);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  }

  private ordinal(rank: number): string {
    if (rank === 1) return 'st';
    if (rank === 2) return 'nd';
    if (rank === 3) return 'rd';
    return 'th';
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
