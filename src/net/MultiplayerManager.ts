import { ALL_CHARACTER_IDS, CHARACTERS } from '../data/characters';
import { CharacterId, ExpressionType, ItemType, TrackId } from '../types/game';
import { MqttStatus, MqttWssClient } from './MqttWssClient';
import { RtcSignalPayload, WebRtcMesh } from './WebRtcMesh';

export interface OnlinePlayerInfo {
  peerId: string;
  name: string;
  characterId: CharacterId;
  ready: boolean;
  isHost: boolean;
  joinedAt: number;
  lastSeen: number;
}

export interface RaceGridSlot {
  slotIndex: number;
  kind: 'human' | 'ai';
  peerId: string;
  name: string;
  characterId: CharacterId;
}

export interface RemoteKartSnapshot {
  peerId: string;
  seq: number;
  sentAt: number; // Sender monotonic ms (performance.now())
  viaP2p: boolean;
  x: number;
  y: number;
  z: number;
  heading: number;
  yawRate: number;
  speed: number;
  steer: number;
  driftDir: -1 | 0 | 1;
  driftLevel: 0 | 1 | 2 | 3;
  isBoosting: boolean;
  isInvincible: boolean;
  isHit: boolean;
  isTaunting: boolean;
  lap: number;
  progress: number;
  finished: boolean;
  finishTime: number;
  bestLapTime: number;
  expr: ExpressionType;
  receivedAt: number; // Receiver monotonic ms (performance.now())
}

export type LocalKartTelemetry = Omit<RemoteKartSnapshot, 'peerId' | 'seq' | 'sentAt' | 'viaP2p' | 'receivedAt'>;

export interface RaceStartPayload {
  raceId: string;
  trackId: TrackId;
  gridSlots: RaceGridSlot[];
}

export interface LobbySnapshot {
  status: MqttStatus;
  brokerName: string;
  transportMode: 'p2p' | 'relay';
  p2pCount: number;
  pingMs: number | null;
  roomCode: string | null;
  myPeerId: string;
  myName: string;
  myChar: CharacterId;
  isHost: boolean;
  selectedTrack: TrackId;
  aiCount: number;
  maxAiCount: number;
  players: OnlinePlayerInfo[];
  errorMsg: string | null;
}

export interface MultiplayerCallbacks {
  onLobbyUpdated: (snapshot: LobbySnapshot) => void;
  onRaceStarted: (payload: RaceStartPayload) => void;
  onRemoteKartState: (snapshot: RemoteKartSnapshot) => void;
  onRemoteTaunt: (peerId: string, text: string) => void;
  onRemoteHit: (targetPeerId: string, kind: 'spin' | 'launch', attackerPeerId: string) => void;
  onRemoteItemVisual: (peerId: string, item: ItemType, forwardThrow: boolean) => void;
  onReturnToLobby: () => void;
}

const MAX_RACERS = 8;

export class MultiplayerManager {
  private readonly client: MqttWssClient;
  private readonly rtc: WebRtcMesh;
  private readonly callbacks: MultiplayerCallbacks;

  public readonly myPeerId: string;
  private myName: string;
  private myChar: CharacterId = 'chiikawa';
  private myReady = true;
  private myJoinedAt = Date.now();

  private roomCode: string | null = null;
  private isHost = false;
  private selectedTrack: TrackId = 'sunflower_meadow';
  private aiCount = 4; // Configurable AI opponent count (0..maxAiCount)
  private activeRaceId: string | null = null;
  private errorMsg: string | null = null;
  private pingMs: number | null = null;

  private players = new Map<string, OnlinePlayerInfo>();
  private heartbeatTimer: number | null = null;
  private stateSendAcc = 0;
  private aiBatchSendAcc = 0;
  private localSeq = 0;
  private aiSeq = 0;
  private inRace = false;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
    this.myPeerId = this.loadOrCreatePeerId();
    this.myName = this.loadSavedNickname();
    this.client = new MqttWssClient(`ck_${this.myPeerId}`);

    this.rtc = new WebRtcMesh({
      myPeerId: this.myPeerId,
      sendSignal: (toPeerId, sig) => {
        if (!this.isActiveInRoom()) return;
        this.sendJson({ t: 'rtc', p: this.myPeerId, to: toPeerId, sig });
      },
      onFastMessage: (_fromPeerId, payload) => {
        this.handlePacket(payload, true);
      },
      onConnectionChange: () => {
        this.emitLobbyUpdate();
      },
    });

    this.client.onStatusChange = (status) => {
      if (status === 'error') {
        this.errorMsg = '联机节点连接失败，请检查网络后重试';
      }
      this.emitLobbyUpdate();
    };

    this.client.onMessage = (_topic, payload) => {
      this.handlePacket(payload, false);
    };
  }

  public isActiveInRoom(): boolean {
    return this.roomCode !== null && this.client.getStatus() === 'connected';
  }

  public getIsHost(): boolean {
    return this.isHost;
  }

  public getRoomCode(): string | null {
    return this.roomCode;
  }

  public getActiveRaceId(): string | null {
    return this.activeRaceId;
  }

  public getHumanCount(): number {
    return Math.max(1, this.players.size);
  }

  public getMyName(): string {
    return this.myName;
  }

  public getTransportMode(): 'p2p' | 'relay' {
    const remoteHumans = this.getRemoteHumanPeerIds();
    return remoteHumans.length > 0 && this.rtc.getOpenPeerCount() >= remoteHumans.length
      ? 'p2p'
      : 'relay';
  }

  public getPingMs(): number | null {
    return this.pingMs;
  }

  public getSnapshot(): LobbySnapshot {
    const list = [...this.players.values()].sort((a, b) => {
      if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
      return a.joinedAt - b.joinedAt;
    });
    const maxAiCount = Math.max(0, MAX_RACERS - Math.max(1, list.length));
    const effectiveAi = Math.max(0, Math.min(maxAiCount, this.aiCount));
    const p2pCount = this.rtc.getOpenPeerCount();

    return {
      status: this.client.getStatus(),
      brokerName: this.client.getBrokerName(),
      transportMode: p2pCount > 0 ? 'p2p' : 'relay',
      p2pCount,
      pingMs: this.pingMs,
      roomCode: this.roomCode,
      myPeerId: this.myPeerId,
      myName: this.myName,
      myChar: this.myChar,
      isHost: this.isHost,
      selectedTrack: this.selectedTrack,
      aiCount: effectiveAi,
      maxAiCount,
      players: list,
      errorMsg: this.errorMsg,
    };
  }

  public setNickname(name: string): void {
    const clean = name.trim().slice(0, 10) || '吉伊车手';
    this.myName = clean;
    try {
      window.localStorage.setItem('chiikawa_kart_nickname', clean);
    } catch {
      // Ignore storage error
    }
    this.upsertSelf();
    if (this.isActiveInRoom()) {
      this.publishPresence();
    }
    this.emitLobbyUpdate();
  }

  public setCharacter(charId: CharacterId): void {
    this.myChar = charId;
    this.upsertSelf();
    if (this.isActiveInRoom()) {
      this.publishPresence();
    }
    this.emitLobbyUpdate();
  }

  public setTrack(trackId: TrackId): void {
    if (this.roomCode && !this.isHost) return;
    this.selectedTrack = trackId;
    if (this.isActiveInRoom()) {
      this.publishHostSync();
    }
    this.emitLobbyUpdate();
  }

  public setAiCount(count: number): void {
    if (this.roomCode && !this.isHost) return;
    const maxAi = Math.max(0, MAX_RACERS - Math.max(1, this.players.size));
    this.aiCount = Math.max(0, Math.min(maxAi, Math.round(count)));
    if (this.isActiveInRoom()) {
      this.publishHostSync();
    }
    this.emitLobbyUpdate();
  }

  public toggleReady(): void {
    if (this.isHost) return;
    this.myReady = !this.myReady;
    this.upsertSelf();
    if (this.isActiveInRoom()) {
      this.publishPresence();
    }
    this.emitLobbyUpdate();
  }

  public async createRoom(charId: CharacterId, trackId: TrackId, initialAiCount?: number): Promise<boolean> {
    if (initialAiCount !== undefined) {
      this.aiCount = Math.max(0, Math.min(7, Math.round(initialAiCount)));
    }
    const code = String(1000 + Math.floor(Math.random() * 9000));
    return this.enterRoom(code, true, charId, trackId);
  }

  public async joinRoom(rawCode: string, charId: CharacterId): Promise<boolean> {
    const cleaned = rawCode.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 6);
    if (cleaned.length < 4) {
      this.errorMsg = '请输入 4 位数字房间号';
      this.emitLobbyUpdate();
      return false;
    }
    return this.enterRoom(cleaned, false, charId, this.selectedTrack);
  }

  private async enterRoom(
    code: string,
    asHost: boolean,
    charId: CharacterId,
    trackId: TrackId
  ): Promise<boolean> {
    this.leaveRoom(false);

    this.roomCode = code;
    this.isHost = asHost;
    this.myChar = charId;
    this.myReady = true;
    this.myJoinedAt = Date.now();
    this.selectedTrack = trackId;
    this.errorMsg = null;
    this.pingMs = null;
    this.inRace = false;
    this.activeRaceId = null;
    this.players.clear();
    this.upsertSelf();
    this.emitLobbyUpdate();

    const ok = await this.client.connect();
    if (!ok) {
      this.roomCode = null;
      this.isHost = false;
      this.players.clear();
      this.emitLobbyUpdate();
      return false;
    }

    this.client.subscribe(this.getRoomTopic());
    this.publishHello();
    window.setTimeout(() => {
      if (this.isActiveInRoom()) {
        this.publishHello();
        if (this.isHost) this.publishHostSync();
      }
    }, 350);

    this.startHeartbeat();
    this.emitLobbyUpdate();
    return true;
  }

  public leaveRoom(notify = true): void {
    if (notify && this.isActiveInRoom()) {
      this.sendJson({ t: 'leave', p: this.myPeerId });
    }
    this.stopHeartbeat();
    this.rtc.closeAll();
    this.client.disconnect();
    this.roomCode = null;
    this.isHost = false;
    this.inRace = false;
    this.activeRaceId = null;
    this.pingMs = null;
    this.players.clear();
    this.errorMsg = null;
    this.emitLobbyUpdate();
  }

  /**
   * Host builds the canonical starting grid: all connected humans + exact chosen aiCount!
   */
  public hostStartRace(): RaceStartPayload | null {
    if (!this.isHost || !this.isActiveInRoom()) return null;

    const humans = [...this.players.values()]
      .sort((a, b) => {
        if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
        return a.joinedAt - b.joinedAt;
      })
      .slice(0, MAX_RACERS);

    const usedChars = new Set<CharacterId>(humans.map((h) => h.characterId));
    const gridSlots: RaceGridSlot[] = [];

    humans.forEach((h, idx) => {
      gridSlots.push({
        slotIndex: idx,
        kind: 'human',
        peerId: h.peerId,
        name: h.name,
        characterId: h.characterId,
      });
    });

    const targetAi = Math.max(0, Math.min(MAX_RACERS - humans.length, this.aiCount));
    const aiPool = ALL_CHARACTER_IDS.filter((id) => !usedChars.has(id));
    for (let aiIdx = 0; aiIdx < targetAi; aiIdx++) {
      const charId = aiPool[aiIdx] ?? ALL_CHARACTER_IDS[aiIdx % ALL_CHARACTER_IDS.length];
      gridSlots.push({
        slotIndex: gridSlots.length,
        kind: 'ai',
        peerId: `ai_${aiIdx}`,
        name: CHARACTERS[charId].name,
        characterId: charId,
      });
    }

    const raceId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const payload: RaceStartPayload = {
      raceId,
      trackId: this.selectedTrack,
      gridSlots,
    };

    this.activeRaceId = raceId;
    this.inRace = true;
    this.localSeq = 0;
    this.aiSeq = 0;

    // Broadcast 3x over 300ms for bulletproof delivery!
    const msg = { t: 'start', raceId, trackId: this.selectedTrack, gridSlots };
    this.sendJson(msg);
    window.setTimeout(() => {
      if (this.activeRaceId === raceId) this.sendJson(msg);
    }, 140);
    window.setTimeout(() => {
      if (this.activeRaceId === raceId) this.sendJson(msg);
    }, 300);

    return payload;
  }

  public hostReturnToLobby(): void {
    this.inRace = false;
    this.activeRaceId = null;
    if (this.isHost && this.isActiveInRoom()) {
      this.sendJson({ t: 'back_lobby', p: this.myPeerId });
      this.publishHostSync();
    }
    this.emitLobbyUpdate();
  }

  public setLocalRaceState(inRace: boolean): void {
    this.inRace = inRace;
    if (!inRace) this.activeRaceId = null;
  }

  /**
   * High-frequency kart telemetry broadcast:
   * - 30 Hz (33ms) directly over WebRTC UDP DataChannel (zero TCP HoL blocking!)
   * - 24 Hz (42ms) seamlessly over MQTT fallback if any peer hasn't completed P2P punch.
   */
  public maybeBroadcastLocalKart(dt: number, snap: LocalKartTelemetry): void {
    if (!this.isActiveInRoom() || !this.activeRaceId) return;
    const remoteHumans = this.getRemoteHumanPeerIds();
    if (remoteHumans.length === 0) return;

    const p2pReady = this.rtc.getOpenPeerCount() >= remoteHumans.length;
    const interval = p2pReady ? 0.033 : 0.042;
    this.stateSendAcc += dt;
    if (this.stateSendAcc < interval) return;
    this.stateSendAcc = 0;

    this.localSeq++;
    const sentAt = Math.round(performance.now());
    const payload = JSON.stringify({
      t: 'ks',
      r: this.activeRaceId,
      p: this.myPeerId,
      q: this.localSeq,
      ts: sentAt,
      d: packKartState(snap),
    });

    const allViaP2p = this.rtc.broadcastFast(payload, remoteHumans);
    if (!allViaP2p) {
      this.client.publish(this.getRoomTopic(), payload);
    }
  }

  /**
   * Host broadcasts AI kart batch at 15Hz (P2P) / 12Hz (MQTT) with monotonic sender timestamps.
   */
  public maybeBroadcastAiBatch(
    dt: number,
    aiStates: Array<{ peerId: string; snap: LocalKartTelemetry }>
  ): void {
    if (!this.isHost || !this.isActiveInRoom() || !this.activeRaceId || aiStates.length === 0) {
      return;
    }
    const remoteHumans = this.getRemoteHumanPeerIds();
    if (remoteHumans.length === 0) return;

    const p2pReady = this.rtc.getOpenPeerCount() >= remoteHumans.length;
    const interval = p2pReady ? 0.066 : 0.085;
    this.aiBatchSendAcc += dt;
    if (this.aiBatchSendAcc < interval) return;
    this.aiBatchSendAcc = 0;

    this.aiSeq++;
    const sentAt = Math.round(performance.now());
    const payload = JSON.stringify({
      t: 'aib',
      r: this.activeRaceId,
      p: this.myPeerId,
      q: this.aiSeq,
      ts: sentAt,
      list: aiStates.map((item) => [item.peerId, packKartState(item.snap)]),
    });

    const allViaP2p = this.rtc.broadcastFast(payload, remoteHumans);
    if (!allViaP2p) {
      this.client.publish(this.getRoomTopic(), payload);
    }
  }

  public broadcastTaunt(text: string): void {
    if (!this.isActiveInRoom() || !this.activeRaceId) return;
    this.sendJson({ t: 'taunt', r: this.activeRaceId, p: this.myPeerId, txt: text });
  }

  public broadcastItemUsed(item: ItemType, forwardThrow: boolean): void {
    if (!this.isActiveInRoom() || !this.activeRaceId) return;
    this.sendJson({
      t: 'item',
      r: this.activeRaceId,
      p: this.myPeerId,
      it: item,
      fw: forwardThrow ? 1 : 0,
    });
  }

  public broadcastHitTarget(targetPeerId: string, kind: 'spin' | 'launch'): void {
    if (!this.isActiveInRoom() || !this.activeRaceId) return;
    this.sendJson({
      t: 'hit',
      r: this.activeRaceId,
      p: this.myPeerId,
      to: targetPeerId,
      k: kind,
    });
  }

  private getRemoteHumanPeerIds(): string[] {
    const out: string[] = [];
    for (const pid of this.players.keys()) {
      if (pid !== this.myPeerId) out.push(pid);
    }
    return out;
  }

  private getRoomTopic(): string {
    return `chiikawa_kart_v1/r/${this.roomCode}`;
  }

  private sendJson(obj: Record<string, unknown>): void {
    if (!this.roomCode) return;
    this.client.publish(this.getRoomTopic(), JSON.stringify(obj));
  }

  private upsertSelf(): void {
    this.players.set(this.myPeerId, {
      peerId: this.myPeerId,
      name: this.myName,
      characterId: this.myChar,
      ready: this.isHost ? true : this.myReady,
      isHost: this.isHost,
      joinedAt: this.myJoinedAt,
      lastSeen: Date.now(),
    });
  }

  private publishHello(): void {
    this.sendJson({
      t: 'hello',
      p: this.myPeerId,
      n: this.myName,
      c: this.myChar,
      rd: this.isHost ? 1 : this.myReady ? 1 : 0,
      h: this.isHost ? 1 : 0,
      ja: this.myJoinedAt,
    });
  }

  private publishPresence(): void {
    this.sendJson({
      t: 'pres',
      p: this.myPeerId,
      n: this.myName,
      c: this.myChar,
      rd: this.isHost ? 1 : this.myReady ? 1 : 0,
      h: this.isHost ? 1 : 0,
      ja: this.myJoinedAt,
    });
  }

  private publishHostSync(): void {
    if (!this.isHost) return;
    this.sendJson({
      t: 'hsync',
      p: this.myPeerId,
      tr: this.selectedTrack,
      ai: this.aiCount,
      inRace: this.inRace ? 1 : 0,
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.isActiveInRoom()) return;
      this.upsertSelf();
      this.publishPresence();
      if (this.isHost) this.publishHostSync();

      // Send lightweight ping probe to measure live RTT over P2P (or MQTT fallback)
      const remoteHumans = this.getRemoteHumanPeerIds();
      if (remoteHumans.length > 0) {
        const pingPayload = JSON.stringify({
          t: 'ping',
          p: this.myPeerId,
          to: remoteHumans[0],
          ts: Math.round(performance.now()),
        });
        if (!this.rtc.broadcastFast(pingPayload, [remoteHumans[0]])) {
          this.client.publish(this.getRoomTopic(), pingPayload);
        }
      }

      // Prune timed-out peers
      const now = Date.now();
      const timeout = this.inRace ? 12000 : 6500;
      let changed = false;
      for (const [pid, info] of this.players.entries()) {
        if (pid === this.myPeerId) continue;
        if (now - info.lastSeen > timeout) {
          this.players.delete(pid);
          this.rtc.removePeer(pid);
          changed = true;
        } else {
          // Retry P2P mesh connection gently if peer is still present
          this.rtc.ensurePeer(pid);
        }
      }

      // Promote earliest peer if Host left
      if (!this.inRace && this.players.size > 0) {
        const hasHost = [...this.players.values()].some((p) => p.isHost);
        if (!hasHost) {
          const earliest = [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
          if (earliest && earliest.peerId === this.myPeerId) {
            this.isHost = true;
            this.myReady = true;
            this.upsertSelf();
            this.publishHostSync();
            changed = true;
          }
        }
      }

      if (changed) {
        this.emitLobbyUpdate();
      }
    }, 1500);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private handlePacket(raw: string, viaP2p: boolean): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    const type = msg.t as string;
    const sender = msg.p as string | undefined;
    if (!type || sender === this.myPeerId) return;

    const nowWall = Date.now();
    const nowPerf = performance.now();

    if (type === 'rtc') {
      if (sender && msg.to === this.myPeerId && msg.sig) {
        void this.rtc.handleSignal(sender, msg.sig as RtcSignalPayload);
      }
      return;
    }

    if (type === 'ping') {
      if (sender && msg.to === this.myPeerId && typeof msg.ts === 'number') {
        const pong = JSON.stringify({ t: 'pong', p: this.myPeerId, to: sender, ts: msg.ts });
        if (!this.rtc.broadcastFast(pong, [sender])) {
          this.client.publish(this.getRoomTopic(), pong);
        }
      }
      return;
    }

    if (type === 'pong') {
      if (msg.to === this.myPeerId && typeof msg.ts === 'number') {
        const rtt = Math.max(1, Math.round(nowPerf - msg.ts));
        this.pingMs = this.pingMs === null ? rtt : Math.round(this.pingMs * 0.6 + rtt * 0.4);
        this.emitLobbyUpdate();
      }
      return;
    }

    if (type === 'hello' || type === 'pres') {
      if (!sender) return;
      const charId = (msg.c as CharacterId) || 'chiikawa';
      const senderIsHost = msg.h === 1;
      const info: OnlinePlayerInfo = {
        peerId: sender,
        name: String(msg.n || '吉伊车手').slice(0, 10),
        characterId: CHARACTERS[charId] ? charId : 'chiikawa',
        ready: msg.rd === 1,
        isHost: senderIsHost,
        joinedAt: typeof msg.ja === 'number' ? msg.ja : nowWall,
        lastSeen: nowWall,
      };

      if (senderIsHost && this.isHost && info.joinedAt < this.myJoinedAt) {
        this.isHost = false;
        this.upsertSelf();
      }

      const prev = this.players.get(sender);
      const changed =
        !prev ||
        prev.name !== info.name ||
        prev.characterId !== info.characterId ||
        prev.ready !== info.ready ||
        prev.isHost !== info.isHost;

      this.players.set(sender, info);
      // Kick off WebRTC UDP DataChannel handshake immediately when discovering a friend!
      this.rtc.ensurePeer(sender);

      if (type === 'hello') {
        this.publishPresence();
        if (this.isHost) this.publishHostSync();
      }
      if (changed || type === 'hello') {
        this.emitLobbyUpdate();
      }
    } else if (type === 'hsync') {
      let dirty = false;
      const tr = msg.tr as TrackId;
      if ((tr === 'sunflower_meadow' || tr === 'starlight_rainbow') && this.selectedTrack !== tr) {
        this.selectedTrack = tr;
        dirty = true;
      }
      if (typeof msg.ai === 'number') {
        const clampedAi = Math.max(0, Math.min(7, Math.round(msg.ai)));
        if (this.aiCount !== clampedAi) {
          this.aiCount = clampedAi;
          dirty = true;
        }
      }
      if (dirty) this.emitLobbyUpdate();
    } else if (type === 'leave') {
      if (sender && this.players.delete(sender)) {
        this.rtc.removePeer(sender);
        this.emitLobbyUpdate();
      }
    } else if (type === 'start') {
      const raceId = msg.raceId as string;
      const trackId = msg.trackId as TrackId;
      const gridSlots = msg.gridSlots as RaceGridSlot[];
      if (!raceId || !Array.isArray(gridSlots) || this.activeRaceId === raceId) return;
      this.activeRaceId = raceId;
      this.selectedTrack = trackId;
      this.inRace = true;
      this.callbacks.onRaceStarted({ raceId, trackId, gridSlots });
    } else if (type === 'back_lobby') {
      this.inRace = false;
      this.activeRaceId = null;
      this.callbacks.onReturnToLobby();
      this.emitLobbyUpdate();
    } else if (type === 'ks') {
      if (!sender || msg.r !== this.activeRaceId || !Array.isArray(msg.d)) return;
      const pInfo = this.players.get(sender);
      if (pInfo) pInfo.lastSeen = nowWall;
      const seq = Number(msg.q) || 0;
      const sentAt = typeof msg.ts === 'number' ? msg.ts : nowPerf;
      const snap = unpackKartState(sender, seq, sentAt, viaP2p, msg.d as unknown[], nowPerf);
      if (snap) this.callbacks.onRemoteKartState(snap);
    } else if (type === 'aib') {
      if (this.isHost || msg.r !== this.activeRaceId || !Array.isArray(msg.list)) return;
      const seq = Number(msg.q) || 0;
      const sentAt = typeof msg.ts === 'number' ? msg.ts : nowPerf;
      for (const entry of msg.list as Array<[string, unknown[]]>) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const snap = unpackKartState(entry[0], seq, sentAt, viaP2p, entry[1], nowPerf);
        if (snap) this.callbacks.onRemoteKartState(snap);
      }
    } else if (type === 'taunt') {
      if (!sender || msg.r !== this.activeRaceId) return;
      this.callbacks.onRemoteTaunt(sender, String(msg.txt || '呀哈!!'));
    } else if (type === 'item') {
      if (!sender || msg.r !== this.activeRaceId) return;
      this.callbacks.onRemoteItemVisual(sender, msg.it as ItemType, msg.fw === 1);
    } else if (type === 'hit') {
      if (!sender || msg.r !== this.activeRaceId) return;
      const target = msg.to as string;
      const kind = msg.k === 'launch' ? 'launch' : 'spin';
      this.callbacks.onRemoteHit(target, kind, sender);
    }
  }

  private emitLobbyUpdate(): void {
    this.callbacks.onLobbyUpdated(this.getSnapshot());
  }

  private loadOrCreatePeerId(): string {
    try {
      const existing = window.sessionStorage.getItem('chiikawa_kart_peer_id');
      if (existing) return existing;
      const created = Math.random().toString(36).slice(2, 10);
      window.sessionStorage.setItem('chiikawa_kart_peer_id', created);
      return created;
    } catch {
      return Math.random().toString(36).slice(2, 10);
    }
  }

  private loadSavedNickname(): string {
    try {
      const saved = window.localStorage.getItem('chiikawa_kart_nickname');
      if (saved && saved.trim()) return saved.trim().slice(0, 10);
    } catch {
      // Ignore
    }
    const defaults = ['吉伊车手', '小八车神', '乌萨奇王', '飞鼠漂移', '海獭剑士', '狮萨学徒'];
    return defaults[Math.floor(Math.random() * defaults.length)];
  }
}

const EXPR_LIST: ExpressionType[] = ['normal', 'boost', 'drift', 'hit', 'win', 'taunt'];

function packKartState(s: LocalKartTelemetry): unknown[] {
  const flags =
    (s.isBoosting ? 1 : 0) |
    (s.isInvincible ? 2 : 0) |
    (s.isHit ? 4 : 0) |
    (s.isTaunting ? 8 : 0) |
    (s.finished ? 16 : 0);

  return [
    Math.round(s.x * 100) / 100,
    Math.round(s.y * 100) / 100,
    Math.round(s.z * 100) / 100,
    Math.round(s.heading * 1000) / 1000,
    Math.round(s.yawRate * 100) / 100,
    Math.round(s.speed * 10) / 10,
    Math.round(s.steer * 100) / 100,
    s.driftDir,
    s.driftLevel,
    flags,
    s.lap,
    Math.round(s.progress * 10000) / 10000,
    Math.round(s.finishTime * 100) / 100,
    Number.isFinite(s.bestLapTime) ? Math.round(s.bestLapTime * 100) / 100 : -1,
    Math.max(0, EXPR_LIST.indexOf(s.expr)),
  ];
}

function unpackKartState(
  peerId: string,
  seq: number,
  sentAt: number,
  viaP2p: boolean,
  d: unknown[],
  receivedAt: number
): RemoteKartSnapshot | null {
  if (d.length < 15) return null;
  const flags = Number(d[9]) || 0;
  const bestRaw = Number(d[13]);
  return {
    peerId,
    seq,
    sentAt,
    viaP2p,
    x: Number(d[0]) || 0,
    y: Number(d[1]) || 0,
    z: Number(d[2]) || 0,
    heading: Number(d[3]) || 0,
    yawRate: Number(d[4]) || 0,
    speed: Number(d[5]) || 0,
    steer: Number(d[6]) || 0,
    driftDir: (Number(d[7]) === -1 ? -1 : Number(d[7]) === 1 ? 1 : 0) as -1 | 0 | 1,
    driftLevel: Math.max(0, Math.min(3, Number(d[8]) || 0)) as 0 | 1 | 2 | 3,
    isBoosting: (flags & 1) !== 0,
    isInvincible: (flags & 2) !== 0,
    isHit: (flags & 4) !== 0,
    isTaunting: (flags & 8) !== 0,
    finished: (flags & 16) !== 0,
    lap: Number(d[10]) || 1,
    progress: Number(d[11]) || 0,
    finishTime: Number(d[12]) || 0,
    bestLapTime: bestRaw > 0 ? bestRaw : Infinity,
    expr: EXPR_LIST[Number(d[14]) || 0] ?? 'normal',
    receivedAt,
  };
}
