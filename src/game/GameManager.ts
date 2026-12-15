import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { ALL_CHARACTER_IDS, CHARACTERS } from '../data/characters';
import { TRACKS } from '../data/tracks';
import { CameraController } from '../engine/CameraController';
import { ParticleSystem } from '../engine/ParticleSystem';
import { detectMobileDevice, GameRenderer, QualityPreset } from '../engine/Renderer';
import { AIController } from '../entities/AIController';
import { KartController, KartEvents } from '../entities/KartController';
import { ItemEvents, ItemSystem } from '../items/ItemSystem';
import { MultiplayerManager, RaceGridSlot, RaceStartPayload } from '../net/MultiplayerManager';
import { PodiumScene } from '../scenes/PodiumScene';
import { ShowcaseScene } from '../scenes/ShowcaseScene';
import { TrackSceneBuilder } from '../track/TrackBuilder';
import { TrackSpline } from '../track/TrackSpline';
import {
  CharacterId,
  GameState,
  InputState,
  KartHudSnapshot,
  RaceResultEntry,
  TrackId,
} from '../types/game';
import { UIManager } from '../ui/UIManager';

export class GameManager {
  private readonly renderer: GameRenderer;
  private readonly cameraCtrl: CameraController;
  private readonly audio: AudioEngine;
  private readonly ui: UIManager;
  private readonly ai = new AIController();
  private readonly multiplayer: MultiplayerManager;

  private readonly showcaseScene: ShowcaseScene;
  private readonly podiumScene: PodiumScene;

  // Active race world objects
  private raceScene: THREE.Scene | null = null;
  private spline: TrackSpline | null = null;
  private trackBuilder: TrackSceneBuilder | null = null;
  private particles: ParticleSystem | null = null;
  private itemSystem: ItemSystem | null = null;
  private karts: KartController[] = [];
  private kartsByPeerId = new Map<string, KartController>();
  private playerKart: KartController | null = null;
  private isOnlineRace = false;

  // Game flow state
  private state: GameState = 'TITLE';
  private selectedChar: CharacterId = 'chiikawa';
  private selectedTrack: TrackId = 'sunflower_meadow';
  private soloAiCount = 7;
  private loadedTrackId: TrackId | null = null;

  private elapsed = 0;
  private stateTimer = 0;
  private raceTime = 0;
  private lastCountdownStep = 4;
  private goBannerTimer = 0;
  private lastFrameTime = performance.now();
  private finishConfettiAcc = 0;

  // Input state tracking
  private keys = new Set<string>();
  private touchSteerAxis = 0;
  private isTouchMode =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);
  private autoAccel = this.isTouchMode;
  private steerSensitivity = this.loadSavedSensitivity();
  private qualityPreset: QualityPreset = this.loadSavedQuality();
  private prevDriftDown = false;
  private prevItemDown = false;
  private prevTauntDown = false;

  constructor(canvas: HTMLCanvasElement) {
    this.cameraCtrl = new CameraController();
    this.audio = new AudioEngine();

    const tempScene = new THREE.Scene();
    this.renderer = new GameRenderer(
      canvas,
      tempScene,
      this.cameraCtrl.camera,
      this.qualityPreset
    );

    this.showcaseScene = new ShowcaseScene(this.renderer);
    this.podiumScene = new PodiumScene(this.renderer);

    this.multiplayer = new MultiplayerManager({
      onLobbyUpdated: (snap) => {
        this.ui.updateOnlineLobby(snap);
        if (this.isOnlineRace && snap.roomCode) {
          this.ui.setOnlineBadge({
            roomCode: snap.roomCode,
            humanCount: Math.max(1, snap.players.length),
            isHost: snap.isHost,
            transportMode: snap.transportMode,
            pingMs: snap.pingMs,
          });
        }
      },
      onRaceStarted: (payload) => {
        this.audio.playUiClick();
        this.startOnlineRace(payload);
      },
      onRemoteKartState: (snap) => {
        const kart = this.kartsByPeerId.get(snap.peerId);
        if (kart && kart.isRemote) {
          kart.applyRemoteSnapshot(snap);
        }
      },
      onRemoteTaunt: (peerId, text) => {
        const kart = this.kartsByPeerId.get(peerId);
        if (kart && this.particles) {
          kart.triggerRemoteTauntVisual(text, this.particles);
          if (this.playerKart && kart.position.distanceTo(this.playerKart.position) < 34) {
            this.audio.playTaunt(kart.config.tauntVoice, false);
          }
        }
      },
      onRemoteHit: (targetPeerId, kind) => {
        if (
          targetPeerId === this.multiplayer.myPeerId &&
          this.playerKart &&
          (this.state === 'RACING' || this.state === 'PAUSED')
        ) {
          this.playerKart.applyHit(kind, this.makeKartEvents());
          if (this.particles) {
            this.particles.emitStarBurst(
              this.playerKart.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
              20
            );
          }
        }
      },
      onRemoteItemVisual: (peerId, item, forwardThrow) => {
        const kart = this.kartsByPeerId.get(peerId);
        if (kart && this.itemSystem && this.particles) {
          this.itemSystem.spawnRemoteItem(kart, item, forwardThrow, this.karts, this.particles);
        }
      },
      onReturnToLobby: () => {
        this.enterOnlineLobby();
      },
    });

    this.ui = new UIManager({
      onStartFromTitle: () => {
        this.audio.playUiClick();
        this.isOnlineRace = false;
        this.ui.setOnlineBadge(null);
        this.enterCharSelect();
      },
      onOpenOnlineLobby: () => {
        this.audio.playUiClick();
        this.enterOnlineLobby();
      },
      onSelectCharacter: (id) => {
        this.audio.playUiClick();
        this.audio.playTaunt(CHARACTERS[id].tauntVoice, false);
        this.selectedChar = id;
        this.showcaseScene.setCharacter(id);
        if (this.state === 'ONLINE_LOBBY') {
          this.multiplayer.setCharacter(id);
        }
      },
      onConfirmCharacter: () => {
        this.audio.playUiClick();
        this.enterTrackSelect();
      },
      onBackToTitle: () => {
        this.audio.playUiClick();
        if (this.multiplayer.getRoomCode()) {
          this.multiplayer.leaveRoom();
        }
        this.isOnlineRace = false;
        this.ui.setOnlineBadge(null);
        this.enterTitleDemo();
      },
      onSelectTrack: (id) => {
        this.audio.playUiClick();
        this.selectedTrack = id;
        if (this.state === 'ONLINE_LOBBY') {
          this.multiplayer.setTrack(id);
        }
      },
      onChangeSoloAiCount: (count) => {
        this.audio.playUiClick();
        this.soloAiCount = Math.max(0, Math.min(7, Math.round(count)));
      },
      onStartRace: () => {
        this.audio.playUiClick();
        this.isOnlineRace = false;
        this.ui.setOnlineBadge(null);
        this.startNewRace();
      },
      onBackToCharSelect: () => {
        this.audio.playUiClick();
        this.enterCharSelect();
      },
      onTogglePause: () => {
        this.audio.playUiClick();
        this.togglePause();
      },
      onRestartRace: () => {
        this.audio.playUiClick();
        this.startNewRace();
      },
      onQuitToTrackSelect: () => {
        this.audio.playUiClick();
        this.enterTrackSelect();
      },
      onToggleMute: () => {
        this.audio.unlock();
        return this.audio.toggleMute();
      },
      onOnlineSetNickname: (name) => {
        this.multiplayer.setNickname(name);
      },
      onOnlineCreateRoom: () => {
        this.audio.playUiClick();
        void this.multiplayer.createRoom(this.selectedChar, this.selectedTrack);
      },
      onOnlineSetAiCount: (count) => {
        this.audio.playUiClick();
        this.multiplayer.setAiCount(count);
      },
      onOnlineJoinRoom: (code) => {
        this.audio.playUiClick();
        void this.multiplayer.joinRoom(code, this.selectedChar);
      },
      onOnlineLeaveRoom: () => {
        this.audio.playUiClick();
        this.multiplayer.leaveRoom();
        this.isOnlineRace = false;
        this.ui.setOnlineBadge(null);
        if (this.state === 'ONLINE_LOBBY') {
          this.ui.updateOnlineLobby(this.multiplayer.getSnapshot());
        } else {
          this.enterTitleDemo();
        }
      },
      onOnlineToggleReady: () => {
        this.audio.playUiClick();
        this.multiplayer.toggleReady();
      },
      onOnlineStartRace: () => {
        this.audio.playUiClick();
        const payload = this.multiplayer.hostStartRace();
        if (payload) {
          this.startOnlineRace(payload);
        }
      },
      onOnlineReturnToLobby: () => {
        this.audio.playUiClick();
        this.multiplayer.hostReturnToLobby();
        this.enterOnlineLobby();
      },
      onVirtualKey: (code, pressed) => {
        this.audio.unlock();
        if (!this.isTouchMode) {
          this.isTouchMode = true;
          this.autoAccel = true;
          this.ui.setTouchOptions(this.isTouchMode, this.autoAccel);
        }
        if (pressed) this.keys.add(code);
        else this.keys.delete(code);
      },
      onTouchSteer: (axis) => {
        this.audio.unlock();
        this.touchSteerAxis = axis;
      },
      onToggleAutoAccel: () => {
        this.audio.playUiClick();
        this.autoAccel = !this.autoAccel;
        this.ui.setTouchOptions(this.isTouchMode, this.autoAccel);
        return this.autoAccel;
      },
      onChangeSensitivity: (value) => {
        const clamped = Math.round(THREE.MathUtils.clamp(value, 0.5, 1.8) * 10) / 10;
        this.steerSensitivity = clamped;
        this.saveSensitivity(clamped);
        if (this.playerKart) {
          this.playerKart.steerSensitivity = clamped;
        }
      },
      onToggleQuality: () => {
        this.audio.playUiClick();
        const next: QualityPreset = this.qualityPreset === 'performance' ? 'high' : 'performance';
        this.qualityPreset = next;
        this.saveQuality(next);
        this.renderer.setQuality(next);
        this.ui.setQuality(next);
        return next;
      },
    });
    this.ui.setTouchOptions(this.isTouchMode, this.autoAccel);
    this.ui.setSensitivity(this.steerSensitivity);
    this.ui.setQuality(this.qualityPreset);

    this.bindEvents();
    this.exposeDebugHook();

    // Auto-open Online Lobby & join room when opened via a shared invite link (?room=XXXX)!
    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom && urlRoom.trim().length >= 4) {
      this.enterOnlineLobby();
      void this.multiplayer.joinRoom(urlRoom.trim(), this.selectedChar);
    } else {
      this.enterTitleDemo();
    }
    this.loop(performance.now());
  }

  private bindEvents(): void {
    const handleViewportChange = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.cameraCtrl.resize(w, h);
      this.renderer.resize(w, h);
      this.applyResponsiveStageCamera();
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', () => {
      window.setTimeout(handleViewportChange, 120);
    });

    const unlockAudio = (e: PointerEvent) => {
      this.audio.unlock();
      if (e.pointerType === 'touch' && !this.isTouchMode) {
        this.isTouchMode = true;
        this.autoAccel = true;
        this.ui.setTouchOptions(true, true);
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', (e) => {
      this.audio.unlock();
      if (
        ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) &&
        (this.state === 'RACING' || this.state === 'COUNTDOWN' || this.state === 'INTRO')
      ) {
        e.preventDefault();
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.state === 'RACING' || this.state === 'PAUSED') {
          this.togglePause();
        }
        return;
      }

      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchSteerAxis = 0;
      this.prevDriftDown = false;
      this.prevItemDown = false;
      this.prevTauntDown = false;
    });
  }

  private applyResponsiveStageCamera(): void {
    const portrait = window.innerWidth < window.innerHeight;
    this.showcaseScene.setPortraitLayout(portrait);
    this.podiumScene.setPortraitLayout(portrait);

    if (
      this.state === 'SELECT_CHAR' ||
      this.state === 'SELECT_TRACK' ||
      this.state === 'ONLINE_LOBBY'
    ) {
      if (portrait) {
        // Center character in the upper half of portrait viewport above the bottom drawer
        this.cameraCtrl.setFixedView(
          new THREE.Vector3(0, 3.0, 8.2),
          new THREE.Vector3(0, -0.35, 0),
          48
        );
      } else {
        this.cameraCtrl.setFixedView(
          new THREE.Vector3(0.45, 2.55, 6.6),
          new THREE.Vector3(-0.75, 1.15, 0),
          42
        );
      }
    } else if (this.state === 'PODIUM') {
      if (portrait) {
        this.cameraCtrl.setFixedView(
          new THREE.Vector3(0, 4.6, 13.8),
          new THREE.Vector3(0, 0.2, 0),
          50
        );
      } else {
        this.cameraCtrl.setFixedView(
          new THREE.Vector3(0.4, 4.1, 10.6),
          new THREE.Vector3(-0.7, 2.2, 0),
          44
        );
      }
    }
  }

  private readPlayerInput(): InputState {
    const manualForward = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const backward = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const drift = this.keys.has('Space') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const item =
      this.keys.has('KeyE') ||
      this.keys.has('KeyJ') ||
      this.keys.has('KeyX') ||
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight') ||
      this.keys.has('Enter');
    const tauntDown = this.keys.has('KeyC') || this.keys.has('KeyF');

    // Touch Auto-Accel during racing (and allow holding Drift button during countdown to rev for Rocket Start!)
    const forward =
      this.state === 'COUNTDOWN'
        ? manualForward || (this.isTouchMode && drift)
        : manualForward || (this.autoAccel && !backward);

    const driftJustPressed = drift && !this.prevDriftDown;
    const itemJustPressed = item && !this.prevItemDown;
    const itemJustReleased = !item && this.prevItemDown;
    const tauntJustPressed = tauntDown && !this.prevTauntDown;

    this.prevDriftDown = drift;
    this.prevItemDown = item;
    this.prevTauntDown = tauntDown;

    return {
      forward,
      backward,
      left,
      right,
      steerAxis: this.touchSteerAxis,
      drift,
      driftJustPressed,
      item,
      itemJustPressed,
      itemJustReleased,
      tauntJustPressed,
    };
  }

  private buildRaceWorld(
    trackId: TrackId,
    isTitleDemo: boolean,
    onlineGrid?: RaceGridSlot[]
  ): void {
    const cfg = TRACKS[trackId];
    this.loadedTrackId = trackId;
    this.kartsByPeerId.clear();

    this.raceScene = new THREE.Scene();
    this.raceScene.fog = new THREE.Fog(cfg.fogColor, cfg.fogNear, cfg.fogFar);
    this.renderer.setupSceneLighting(this.raceScene, cfg.theme);
    this.renderer.configurePost({
      bloomStrength: cfg.bloomStrength,
      bloomThreshold: cfg.bloomThreshold,
      exposure: cfg.exposure,
    });

    const lowPower = this.qualityPreset === 'performance';
    this.spline = new TrackSpline(cfg, lowPower ? 840 : 1080);
    this.ui.setTrackSpline(this.spline);

    this.trackBuilder = new TrackSceneBuilder(this.spline, lowPower);
    this.raceScene.add(this.trackBuilder.root);

    this.particles = new ParticleSystem(lowPower);
    this.raceScene.add(this.particles.group);

    this.itemSystem = new ItemSystem(this.spline);
    this.raceScene.add(this.itemSystem.group);

    if (onlineGrid && onlineGrid.length > 0) {
      const myPeerId = this.multiplayer.myPeerId;
      const isHost = this.multiplayer.getIsHost();

      this.karts = onlineGrid.map((slot, idx) => {
        const isLocalHuman = slot.kind === 'human' && slot.peerId === myPeerId;
        const isRemoteHuman = slot.kind === 'human' && slot.peerId !== myPeerId;
        const isRemoteAi = slot.kind === 'ai' && !isHost;
        const kart = new KartController(`kart_${idx}_${slot.peerId}`, slot.characterId, isLocalHuman, {
          isRemote: isRemoteHuman || isRemoteAi,
          isRemoteHuman,
          peerId: slot.peerId,
          displayName: slot.name,
          isHostTag: slot.kind === 'human' && slot.slotIndex === 0,
        });
        kart.placeOnStartGrid(this.spline!, idx, onlineGrid.length);
        this.raceScene!.add(kart.visual.root);
        this.kartsByPeerId.set(slot.peerId, kart);
        return kart;
      });
    } else {
      // Spawn player + chosen soloAiCount AI opponents (title demo always shows full 8 karts!)
      const aiTarget = isTitleDemo ? ALL_CHARACTER_IDS.length - 1 : this.soloAiCount;
      const aiChars = ALL_CHARACTER_IDS.filter((id) => id !== this.selectedChar).slice(0, aiTarget);
      const roster: CharacterId[] = [...aiChars, this.selectedChar];

      this.karts = roster.map((charId, idx) => {
        const isPlayer = !isTitleDemo && charId === this.selectedChar;
        const kart = new KartController(`kart_${idx}_${charId}`, charId, isPlayer);
        kart.placeOnStartGrid(this.spline!, idx, roster.length);
        this.raceScene!.add(kart.visual.root);
        return kart;
      });
    }

    this.playerKart = isTitleDemo ? null : this.karts.find((k) => k.isPlayer) ?? null;
    if (this.playerKart) {
      this.playerKart.steerSensitivity = this.steerSensitivity;
    }
    this.ai.initForKarts(this.karts);

    // If title demo, scatter karts slightly forward and give cruise speed right away!
    if (isTitleDemo) {
      this.karts.forEach((k, idx) => {
        const startT = (0.04 + idx * 0.015) % 1;
        const frame = this.spline!.getInterpolatedFrame(startT);
        k.position
          .copy(frame.position)
          .addScaledVector(frame.right, ((idx % 3) - 1) * 3.4)
          .addScaledVector(frame.up, 0.05);
        k.heading = Math.atan2(frame.tangent.x, frame.tangent.z);
        k.forward.copy(frame.tangent);
        k.speed = 32;
        const proj = this.spline!.projectPoint(k.position);
        k.splineIndex = proj.sampleIndex;
        k.trackT = proj.t;
      });
    }

    this.renderer.setSceneAndCamera(this.raceScene, this.cameraCtrl.camera);
  }

  private enterTitleDemo(): void {
    this.state = 'TITLE';
    this.stateTimer = 0;
    this.buildRaceWorld('sunflower_meadow', true);
    this.ui.setState('TITLE');
    this.audio.updateEngine(false, 0, false, 0, false, 0.016);
    this.audio.setBgmTheme('title');
  }

  private enterCharSelect(): void {
    this.state = 'SELECT_CHAR';
    this.stateTimer = 0;
    this.showcaseScene.setCharacter(this.selectedChar);
    this.renderer.configurePost({ bloomStrength: 0.1, bloomThreshold: 1.25, exposure: 1.02 });
    this.renderer.setSceneAndCamera(this.showcaseScene.scene, this.cameraCtrl.camera);
    this.applyResponsiveStageCamera();
    this.ui.setState('SELECT_CHAR', { selectedChar: this.selectedChar });
    this.audio.updateEngine(false, 0, false, 0, false, 0.016);
    this.audio.setBgmTheme('title');
  }

  private enterTrackSelect(): void {
    this.state = 'SELECT_TRACK';
    this.stateTimer = 0;
    // Keep bright showcase spinning softly behind the translucent modal
    this.renderer.setSceneAndCamera(this.showcaseScene.scene, this.cameraCtrl.camera);
    this.ui.setState('SELECT_TRACK', {
      selectedChar: this.selectedChar,
      selectedTrack: this.selectedTrack,
      soloAiCount: this.soloAiCount,
    });
    this.audio.updateEngine(false, 0, false, 0, false, 0.016);
    this.audio.setBgmTheme('title');
  }

  private enterOnlineLobby(): void {
    this.state = 'ONLINE_LOBBY';
    this.stateTimer = 0;
    this.isOnlineRace = false;
    this.multiplayer.setLocalRaceState(false);
    this.ui.setOnlineBadge(null);
    this.showcaseScene.setCharacter(this.selectedChar);
    this.renderer.configurePost({ bloomStrength: 0.1, bloomThreshold: 1.25, exposure: 1.02 });
    this.renderer.setSceneAndCamera(this.showcaseScene.scene, this.cameraCtrl.camera);
    this.applyResponsiveStageCamera();
    this.ui.updateOnlineLobby(this.multiplayer.getSnapshot());
    this.ui.setState('ONLINE_LOBBY', {
      selectedChar: this.selectedChar,
      selectedTrack: this.selectedTrack,
    });
    this.audio.updateEngine(false, 0, false, 0, false, 0.016);
    this.audio.setBgmTheme('title');
  }

  private startOnlineRace(payload: RaceStartPayload): void {
    this.isOnlineRace = true;
    this.selectedTrack = payload.trackId;
    const roomCode = this.multiplayer.getRoomCode();
    if (roomCode) {
      this.ui.setOnlineBadge({
        roomCode,
        humanCount: payload.gridSlots.filter((s) => s.kind === 'human').length,
        isHost: this.multiplayer.getIsHost(),
        transportMode: this.multiplayer.getTransportMode(),
        pingMs: this.multiplayer.getPingMs(),
      });
    }

    this.buildRaceWorld(payload.trackId, false, payload.gridSlots);
    this.state = 'INTRO';
    this.stateTimer = 0;
    this.raceTime = 0;
    this.lastCountdownStep = 4;
    this.goBannerTimer = 0;
    this.finishConfettiAcc = 0;
    this.prevDriftDown = false;
    this.prevItemDown = false;
    this.prevTauntDown = false;
    this.touchSteerAxis = 0;

    this.trackBuilder?.setStartLightStage(0);
    this.ui.setState('INTRO');

    const cfg = TRACKS[payload.trackId];
    this.audio.setBgmTheme(cfg.theme === 'night_rainbow' ? 'rainbow' : 'meadow');
  }

  private startNewRace(): void {
    this.isOnlineRace = false;
    this.ui.setOnlineBadge(null);
    this.buildRaceWorld(this.selectedTrack, false);
    this.state = 'INTRO';
    this.stateTimer = 0;
    this.raceTime = 0;
    this.lastCountdownStep = 4;
    this.goBannerTimer = 0;
    this.finishConfettiAcc = 0;
    this.prevDriftDown = false;
    this.prevItemDown = false;
    this.prevTauntDown = false;
    this.touchSteerAxis = 0;

    this.trackBuilder?.setStartLightStage(0);
    this.ui.setState('INTRO');

    const cfg = TRACKS[this.selectedTrack];
    this.audio.setBgmTheme(cfg.theme === 'night_rainbow' ? 'rainbow' : 'meadow');
  }

  private togglePause(): void {
    if (this.state === 'RACING') {
      this.state = 'PAUSED';
      this.audio.updateEngine(false, 0, false, 0, false, 0.016);
      this.ui.setState('PAUSED');
    } else if (this.state === 'PAUSED') {
      this.state = 'RACING';
      this.ui.setState('RACING');
    }
  }

  private enterPodium(): void {
    this.state = 'PODIUM';
    this.stateTimer = 0;
    this.audio.updateEngine(false, 0, false, 0, false, 0.016);
    this.audio.setBgmTheme('podium');

    const results = this.buildFinalResults();
    const top3 = results.slice(0, 3).map((r) => r.characterId);
    this.podiumScene.setTopThree(top3);

    this.renderer.configurePost({ bloomStrength: 0.1, bloomThreshold: 1.25, exposure: 1.02 });
    this.renderer.setSceneAndCamera(this.podiumScene.scene, this.cameraCtrl.camera);
    this.applyResponsiveStageCamera();

    this.ui.setState('PODIUM', {
      results,
      trackConfig: TRACKS[this.selectedTrack],
    });
  }

  private buildFinalResults(): RaceResultEntry[] {
    const sorted = [...this.karts].sort((a, b) => a.rank - b.rank);
    const totalLaps = this.spline?.config.laps ?? 3;
    const baseFinishTime = this.playerKart?.finishTime ?? this.raceTime;

    return sorted.map((k, idx) => {
      let totalTime = k.finishTime;
      if (!k.finished) {
        // Estimate crisp finish time for trailing AI still completing final meters
        const remainingLaps = Math.max(0.02, totalLaps - Math.max(0, k.raceProgress));
        totalTime = baseFinishTime + remainingLaps * 24 + idx * 0.4;
      }
      return {
        kartId: k.id,
        characterId: k.characterId,
        name: k.displayName,
        isPlayer: k.isPlayer,
        isRemoteHuman: k.isRemoteHuman,
        rank: idx + 1,
        finished: true,
        totalTime,
        bestLapTime: k.bestLapTime,
        uiColor: k.config.uiColor,
      };
    });
  }

  private makeKartEvents(): KartEvents {
    return {
      onHop: (kart) => {
        if (kart.isPlayer) this.audio.playHop();
      },
      onDriftTierUp: (kart, tier) => {
        if (kart.isPlayer) this.audio.playDriftTierUp(tier);
      },
      onBoostStart: (kart, kind) => {
        if (kart.isPlayer) {
          this.audio.playBoost(kind === 'ultra' || kind === 'rocket' || kind === 'pudding');
          this.cameraCtrl.addShake(kind === 'ultra' || kind === 'rocket' ? 0.24 : 0.12, 0.22);
        }
      },
      onTrick: (kart) => {
        if (kart.isPlayer) this.audio.playTrick();
      },
      onHit: (kart, kind) => {
        if (kart.isPlayer) {
          this.audio.playHit();
          this.cameraCtrl.addShake(kind === 'launch' ? 0.55 : 0.34, 0.38);
        }
      },
      onWallBump: (kart) => {
        if (kart.isPlayer) {
          this.audio.playWallBump();
          this.cameraCtrl.addShake(0.16, 0.14);
        }
      },
      onEngineStall: (kart) => {
        if (kart.isPlayer) {
          this.audio.playStall();
          this.cameraCtrl.addShake(0.28, 0.35);
        }
      },
      onRescue: (kart) => {
        if (kart.isPlayer) this.audio.playHit();
      },
      onTaunt: (kart, styleBonus) => {
        if (kart.isPlayer && this.isOnlineRace) {
          this.multiplayer.broadcastTaunt(kart.config.tauntText);
        }
        if (
          kart.isPlayer ||
          (this.playerKart && kart.position.distanceTo(this.playerKart.position) < 26)
        ) {
          this.audio.playTaunt(kart.config.tauntVoice, styleBonus);
        }
      },
      onLapComplete: (kart, newLap) => {
        if (kart.isPlayer && this.spline) {
          const isFinal = newLap === this.spline.config.laps;
          this.audio.playLapComplete(isFinal);
          if (isFinal) {
            kart.boostFlashText = 'FINAL LAP!!';
          }
        }
      },
      onFinishRace: (kart) => {
        if (kart.isPlayer && this.state === 'RACING') {
          this.state = 'FINISHED';
          this.stateTimer = 0;
          this.audio.playFinishFanfare(kart.rank <= 3);
          this.ui.setState('FINISHED', { playerRank: kart.rank });
        }
      },
    };
  }

  private makeItemEvents(): ItemEvents {
    return {
      onBoxPickup: (kart) => {
        if (kart.isPlayer) this.audio.playItemBox();
      },
      onRouletteTick: (kart) => {
        if (kart.isPlayer) this.audio.playRouletteTick();
      },
      onItemLocked: (kart) => {
        if (kart.isPlayer) this.audio.playItemLocked();
      },
      onItemUsed: (kart, item, forwardThrow) => {
        if (!kart.isPlayer) return;
        if (this.isOnlineRace) {
          this.multiplayer.broadcastItemUsed(item, Boolean(forwardThrow));
        }
        if (item === 'invincible_star') {
          this.audio.playBoost(true);
        } else if (item !== 'pudding') {
          this.audio.playItemThrow();
        }
      },
      onRemoteHit: (target, kind) => {
        if (this.isOnlineRace && target.peerId) {
          this.multiplayer.broadcastHitTarget(target.peerId, kind);
        }
      },
      onShieldBlock: (kart) => {
        if (kart.isPlayer) this.audio.playItemLocked();
      },
      onShellBounce: (pos) => {
        if (this.playerKart && this.playerKart.position.distanceTo(pos) < 42) {
          this.audio.playWallBump();
        }
      },
      onChimeraExplode: (pos) => {
        this.audio.playExplosion();
        if (this.playerKart && this.playerKart.position.distanceTo(pos) < 50) {
          this.cameraCtrl.addShake(0.68, 0.45);
        }
      },
    };
  }

  private updateRankings(): void {
    const sorted = [...this.karts].sort((a, b) => b.raceProgress - a.raceProgress);
    sorted.forEach((k, idx) => {
      k.rank = idx + 1;
    });
  }

  private buildHudSnapshot(): KartHudSnapshot {
    const p = this.playerKart!;
    const speedRatio = Math.max(0, p.speed / p.config.physics.maxSpeed);
    const driftChargeProgress = p.driftDir !== 0 ? Math.min(1, p.driftCharge / 2.55) : 0;

    return {
      rank: p.rank,
      totalRacers: this.karts.length,
      lap: p.lap,
      totalLaps: this.spline?.config.laps ?? 3,
      raceTime: this.raceTime,
      speedKmh: Math.round(Math.abs(p.speed) * 3.4),
      speedRatio,
      driftLevel: p.driftLevel,
      driftChargeProgress,
      currentItem: p.currentItem,
      rouletteItem: p.rouletteDisplayItem,
      isRouletteSpinning: p.rouletteTimer > 0,
      trailingItem: p.trailingItem,
      incomingWarning: p.incomingWarning,
      wrongWay: p.wrongWay,
      startBoostHeat: p.startBoostHeat,
      boostFlashText: p.boostFlashText,
      tauntReady: p.tauntCooldown <= 0,
      tauntCooldownRatio: Math.max(0, Math.min(1, p.tauntCooldown / 1.85)),
      minimapRacers: this.karts.map((k) => ({
        x: k.position.x,
        z: k.position.z,
        color: k.config.uiColor,
        isPlayer: k.isPlayer,
        isRemoteHuman: k.isRemoteHuman,
        rank: k.rank,
      })),
    };
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsed += dt;

    if (this.state === 'TITLE') {
      this.stepTitleDemo(dt);
    } else if (
      this.state === 'SELECT_CHAR' ||
      this.state === 'SELECT_TRACK' ||
      this.state === 'ONLINE_LOBBY'
    ) {
      this.showcaseScene.update(dt, this.elapsed);
      const sx = window.innerWidth < window.innerHeight ? 0 : -2;
      this.renderer.updateShadowFocus(new THREE.Vector3(sx, 0, 0));
    } else if (this.state === 'INTRO') {
      this.stepIntro(dt);
    } else if (this.state === 'COUNTDOWN') {
      this.stepCountdown(dt);
    } else if (this.state === 'RACING') {
      this.stepRacing(dt, false);
    } else if (this.state === 'PAUSED' && this.isOnlineRace) {
      // Keep live multiplayer simulation running smoothly while settings overlay is open!
      this.stepRacing(dt, true);
    } else if (this.state === 'FINISHED') {
      this.stepFinished(dt);
    } else if (this.state === 'PODIUM') {
      this.podiumScene.update(dt, this.elapsed);
      const px = window.innerWidth < window.innerHeight ? 0 : -2.2;
      this.renderer.updateShadowFocus(new THREE.Vector3(px, 1.5, 0));
    }

    this.renderer.render();
  };

  private stepTitleDemo(dt: number): void {
    if (!this.spline || !this.trackBuilder || !this.particles || !this.itemSystem) return;
    this.stateTimer += dt;
    this.trackBuilder.update(dt, this.elapsed);

    const noEvents: KartEvents = {};
    for (const k of this.karts) {
      const { input, speedMultiplier } = this.ai.computeInput(
        k,
        this.karts,
        null,
        this.spline,
        this.itemSystem,
        dt,
        true
      );
      k.update(dt, this.elapsed, this.stateTimer, input, this.spline, this.particles, noEvents, speedMultiplier);
    }
    this.particles.update(dt);
    this.itemSystem.update(dt, this.elapsed, this.karts, this.particles, noEvents, {});

    // Follow Chiikawa or first kart cinematically!
    const hero = this.karts[0];
    if (hero) {
      this.cameraCtrl.updateTitleCruise(hero.position, hero.forward, this.elapsed, dt);
      this.renderer.updateShadowFocus(hero.position);
    }
  }

  private stepIntro(dt: number): void {
    if (!this.spline || !this.trackBuilder || !this.particles || !this.playerKart) return;
    this.stateTimer += dt;
    this.trackBuilder.update(dt, this.elapsed);
    this.particles.update(dt);

    const introDur = 2.1;
    const progress = Math.min(1, this.stateTimer / introDur);
    this.cameraCtrl.updateIntroPan(this.playerKart.position, this.playerKart.forward, progress);
    this.renderer.updateShadowFocus(this.playerKart.position);
    this.ui.updateHud(this.buildHudSnapshot(), null, false);

    if (this.stateTimer >= introDur) {
      this.state = 'COUNTDOWN';
      this.stateTimer = 0;
      this.lastCountdownStep = 4;
      this.cameraCtrl.snapToFollow({
        position: this.playerKart.position,
        forward: this.playerKart.forward,
        up: this.playerKart.up,
        speedRatio: 0,
        isBoosting: false,
        driftDir: 0,
        isTaunting: false,
      });
    }
  }

  private stepCountdown(dt: number): void {
    if (!this.spline || !this.trackBuilder || !this.particles || !this.playerKart) return;
    this.stateTimer += dt;
    this.trackBuilder.update(dt, this.elapsed);
    this.particles.update(dt);

    const remaining = 3.0 - this.stateTimer;
    const step = remaining > 2 ? 3 : remaining > 1 ? 2 : remaining > 0 ? 1 : 0;

    if (step !== this.lastCountdownStep) {
      this.lastCountdownStep = step;
      if (step === 3) {
        this.trackBuilder.setStartLightStage(1);
        this.audio.playCountdown(false);
      } else if (step === 2) {
        this.trackBuilder.setStartLightStage(2);
        this.audio.playCountdown(false);
      } else if (step === 1) {
        this.trackBuilder.setStartLightStage(3);
        this.audio.playCountdown(false);
      } else {
        this.trackBuilder.setStartLightStage(4);
        this.audio.playCountdown(true);
      }
    }

    const input = this.readPlayerInput();
    this.playerKart.updateCountdownRev(input, Math.max(0, remaining), dt, this.elapsed, this.particles);

    this.audio.updateEngine(
      true,
      input.forward ? 0.35 + this.playerKart.startBoostHeat * 0.45 : 0.05,
      false,
      0,
      false,
      dt
    );

    this.cameraCtrl.updateFollow(
      {
        position: this.playerKart.position,
        forward: this.playerKart.forward,
        up: this.playerKart.up,
        speedRatio: 0,
        isBoosting: false,
        driftDir: 0,
        isTaunting: false,
      },
      dt
    );
    this.renderer.updateShadowFocus(this.playerKart.position);

    const countdownText = step > 0 ? String(step) : 'GO!';
    this.ui.updateHud(this.buildHudSnapshot(), countdownText, false);

    if (this.stateTimer >= 3.0) {
      this.state = 'RACING';
      this.goBannerTimer = 0.85;
      this.playerKart.resolveRocketStart(this.makeKartEvents());
    }
  }

  private stepRacing(dt: number, menuOpen = false): void {
    if (!this.spline || !this.trackBuilder || !this.particles || !this.itemSystem || !this.playerKart) {
      return;
    }

    this.raceTime += dt;
    if (this.goBannerTimer > 0) this.goBannerTimer = Math.max(0, this.goBannerTimer - dt);

    this.trackBuilder.update(dt, this.elapsed);

    const playerInput: InputState = menuOpen
      ? {
          forward: false,
          backward: false,
          left: false,
          right: false,
          steerAxis: 0,
          drift: false,
          driftJustPressed: false,
          item: false,
          itemJustPressed: false,
          itemJustReleased: false,
          tauntJustPressed: false,
        }
      : this.readPlayerInput();
    const kartEvents = this.makeKartEvents();
    const itemEvents = this.makeItemEvents();
    const nowPerfMs = performance.now();
    const hostAiStates: Array<{
      peerId: string;
      snap: ReturnType<KartController['getNetworkSnapshot']>;
    }> = [];

    // Update all karts (local player + remote friends + AI rivals)
    for (const k of this.karts) {
      if (k.isPlayer) {
        this.itemSystem.handleKartItemInput(
          k,
          playerInput.itemJustPressed,
          playerInput.itemJustReleased,
          playerInput.forward,
          this.karts,
          this.particles,
          kartEvents,
          itemEvents
        );
        k.update(
          dt,
          this.elapsed,
          this.raceTime,
          playerInput,
          this.spline,
          this.particles,
          kartEvents,
          1.0,
          this.karts
        );
        if (this.isOnlineRace) {
          this.multiplayer.maybeBroadcastLocalKart(dt, k.getNetworkSnapshot());
        }
      } else if (k.isRemote) {
        if (!k.isRemoteHuman && k.isRemoteStale(nowPerfMs, 1600)) {
          // Graceful local AI coasting fallback if Host AI packets pause briefly
          const { input, speedMultiplier } = this.ai.computeInput(
            k,
            this.karts,
            this.playerKart,
            this.spline,
            this.itemSystem,
            dt,
            false
          );
          k.update(
            dt,
            this.elapsed,
            this.raceTime,
            input,
            this.spline,
            this.particles,
            kartEvents,
            speedMultiplier,
            this.karts
          );
        } else {
          k.stepRemoteInterpolation(dt, this.elapsed, this.spline, this.particles);
        }
      } else {
        const { input, speedMultiplier } = this.ai.computeInput(
          k,
          this.karts,
          this.playerKart,
          this.spline,
          this.itemSystem,
          dt,
          false
        );
        this.itemSystem.handleKartItemInput(
          k,
          input.itemJustPressed,
          input.itemJustReleased,
          input.forward,
          this.karts,
          this.particles,
          kartEvents,
          itemEvents
        );
        k.update(
          dt,
          this.elapsed,
          this.raceTime,
          input,
          this.spline,
          this.particles,
          kartEvents,
          speedMultiplier,
          this.karts
        );
        if (this.isOnlineRace && this.multiplayer.getIsHost() && k.peerId) {
          hostAiStates.push({ peerId: k.peerId, snap: k.getNetworkSnapshot() });
        }
      }
    }

    if (this.isOnlineRace && this.multiplayer.getIsHost() && hostAiStates.length > 0) {
      this.multiplayer.maybeBroadcastAiBatch(dt, hostAiStates);
    }

    this.itemSystem.update(dt, this.elapsed, this.karts, this.particles, kartEvents, itemEvents);
    this.particles.update(dt);
    this.updateRankings();

    // Dynamic Star BGM switching + incoming threat alert beep
    const cfg = TRACKS[this.selectedTrack];
    const desiredBgm =
      this.playerKart.invincibleTimer > 0
        ? 'star'
        : cfg.theme === 'night_rainbow'
          ? 'rainbow'
          : 'meadow';
    this.audio.setBgmTheme(desiredBgm);

    if (this.playerKart.incomingWarning !== 'none') {
      this.audio.playWarningBeep(this.playerKart.incomingWarning === 'chimera');
    }

    const isBoosting = this.playerKart.boostTimer > 0 || this.playerKart.invincibleTimer > 0;
    const speedRatio = Math.max(0, this.playerKart.speed / this.playerKart.config.physics.maxSpeed);

    this.audio.updateEngine(
      true,
      speedRatio,
      this.playerKart.driftDir !== 0 && this.playerKart.isGrounded,
      this.playerKart.driftLevel,
      isBoosting,
      dt
    );

    this.cameraCtrl.updateFollow(
      {
        position: this.playerKart.position,
        forward: this.playerKart.forward,
        up: this.playerKart.up,
        speedRatio,
        isBoosting,
        driftDir: this.playerKart.driftDir,
        isTaunting: this.playerKart.tauntTimer > 0,
      },
      dt
    );
    this.renderer.updateShadowFocus(this.playerKart.position);

    this.ui.updateHud(
      this.buildHudSnapshot(),
      this.goBannerTimer > 0 ? 'GO!' : null,
      isBoosting
    );
  }

  private stepFinished(dt: number): void {
    if (!this.spline || !this.trackBuilder || !this.particles || !this.itemSystem || !this.playerKart) {
      return;
    }

    this.stateTimer += dt;
    this.raceTime += dt;
    this.trackBuilder.update(dt, this.elapsed);

    // Let AI coast the player's kart smoothly while the celebration camera orbits (and keep syncing remote friends!)
    const noEvents: KartEvents = {};
    for (const k of this.karts) {
      if (k.isRemote) {
        k.stepRemoteInterpolation(dt, this.elapsed, this.spline, this.particles);
        continue;
      }
      const { input, speedMultiplier } = this.ai.computeInput(
        k,
        this.karts,
        null,
        this.spline,
        this.itemSystem,
        dt,
        true
      );
      k.update(
        dt,
        this.elapsed,
        this.raceTime,
        input,
        this.spline,
        this.particles,
        noEvents,
        k.isPlayer ? 0.62 : speedMultiplier
      );
      if (k.isPlayer && this.isOnlineRace) {
        this.multiplayer.maybeBroadcastLocalKart(dt, k.getNetworkSnapshot());
      }
    }

    // Celebratory finish-line confetti shower!
    this.finishConfettiAcc += dt;
    if (this.finishConfettiAcc > 0.14) {
      this.finishConfettiAcc = 0;
      this.particles.emitConfetti(this.playerKart.position, 6.5, 9);
    }

    this.particles.update(dt);
    this.audio.updateEngine(true, 0.25, false, 0, false, dt);
    this.cameraCtrl.updateFinishOrbit(this.playerKart.position, this.playerKart.forward, dt);
    this.renderer.updateShadowFocus(this.playerKart.position);

    if (this.stateTimer >= 3.4) {
      this.enterPodium();
    }
  }

  private loadSavedSensitivity(): number {
    try {
      const raw = window.localStorage.getItem('chiikawa_kart_sensitivity');
      if (!raw) return 1.0;
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed)) {
        return Math.round(THREE.MathUtils.clamp(parsed, 0.5, 1.8) * 10) / 10;
      }
    } catch {
      // Ignore storage access errors in private browsing
    }
    return 1.0;
  }

  private saveSensitivity(value: number): void {
    try {
      window.localStorage.setItem('chiikawa_kart_sensitivity', value.toFixed(1));
    } catch {
      // Ignore storage errors
    }
  }

  private loadSavedQuality(): QualityPreset {
    try {
      const raw = window.localStorage.getItem('chiikawa_kart_quality');
      if (raw === 'performance' || raw === 'high') return raw;
    } catch {
      // Ignore storage errors
    }
    return detectMobileDevice() ? 'performance' : 'high';
  }

  private saveQuality(q: QualityPreset): void {
    try {
      window.localStorage.setItem('chiikawa_kart_quality', q);
    } catch {
      // Ignore storage errors
    }
  }

  private exposeDebugHook(): void {
    // Non-intrusive live telemetry helper for automated testing & QA verification
    (window as unknown as Record<string, unknown>).__CHIIKAWA_KART__ = {
      getState: () => ({
        state: this.state,
        selectedChar: this.selectedChar,
        selectedTrack: this.selectedTrack,
        raceTime: this.raceTime,
        online: this.multiplayer.getSnapshot(),
        player: this.playerKart
          ? {
              rank: this.playerKart.rank,
              lap: this.playerKart.lap,
              speed: this.playerKart.speed,
              driftLevel: this.playerKart.driftLevel,
              driftCharge: this.playerKart.driftCharge,
              boostTimer: this.playerKart.boostTimer,
              currentItem: this.playerKart.currentItem,
              trailingItem: this.playerKart.trailingItem,
              invincibleTimer: this.playerKart.invincibleTimer,
              trackT: this.playerKart.trackT,
              tauntTimer: this.playerKart.tauntTimer,
              trackLength: this.spline?.totalLength ?? 0,
              finished: this.playerKart.finished,
              position: this.playerKart.position.toArray(),
            }
          : null,
        racerCount: this.karts.length,
      }),
      giveTestItem: (item: import('../types/game').ItemType) => {
        if (this.playerKart) {
          this.playerKart.rouletteTimer = 0;
          this.playerKart.currentItem = item;
        }
      },
      advanceToFinalStretchForTest: () => {
        if (this.playerKart && this.spline && this.state === 'RACING') {
          this.playerKart.lap = this.spline.config.laps;
          this.playerKart.maxCheckpointPassed = 5;
          const frame = this.spline.getInterpolatedFrame(0.96);
          this.playerKart.position.copy(frame.position).addScaledVector(frame.up, 0.1);
          this.playerKart.heading = Math.atan2(frame.tangent.x, frame.tangent.z);
          this.playerKart.forward.copy(frame.tangent);
          this.playerKart.speed = 42;
          const proj = this.spline.projectPoint(this.playerKart.position);
          this.playerKart.splineIndex = proj.sampleIndex;
          this.playerKart.trackT = proj.t;
        }
      },
    };
  }
}
