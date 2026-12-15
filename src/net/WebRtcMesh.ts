/**
 * Serverless WebRTC DataChannel P2P Mesh for ultra-low-latency kart telemetry.
 * Uses unreliable/unordered DataChannels (ordered: false, maxRetransmits: 0)
 * so dropped packets NEVER cause TCP Head-of-Line blocking!
 * Signaling (SDP offer/answer + ICE candidates) rides over the existing MQTT room channel.
 */

export interface RtcSignalPayload {
  kind: 'offer' | 'answer' | 'ice';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface PeerLink {
  peerId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  open: boolean;
  lastActivity: number;
  pendingIce: RTCIceCandidateInit[];
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.miwifi.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 2,
};

export class WebRtcMesh {
  private readonly myPeerId: string;
  private readonly sendSignal: (toPeerId: string, sig: RtcSignalPayload) => void;
  private readonly onFastMessage: (fromPeerId: string, payload: string) => void;
  private readonly onConnectionChange: () => void;

  private links = new Map<string, PeerLink>();

  constructor(opts: {
    myPeerId: string;
    sendSignal: (toPeerId: string, sig: RtcSignalPayload) => void;
    onFastMessage: (fromPeerId: string, payload: string) => void;
    onConnectionChange: () => void;
  }) {
    this.myPeerId = opts.myPeerId;
    this.sendSignal = opts.sendSignal;
    this.onFastMessage = opts.onFastMessage;
    this.onConnectionChange = opts.onConnectionChange;
  }

  public isSupported(): boolean {
    return typeof window !== 'undefined' && typeof window.RTCPeerConnection === 'function';
  }

  public getOpenPeerCount(): number {
    let n = 0;
    for (const l of this.links.values()) {
      if (l.open) n++;
    }
    return n;
  }

  public isPeerOpen(peerId: string): boolean {
    return Boolean(this.links.get(peerId)?.open);
  }

  /**
   * Ensures a P2P connection attempt exists with remotePeerId.
   * Deterministic initiator: lexicographically smaller peerId creates the offer.
   */
  public ensurePeer(remotePeerId: string): void {
    if (!this.isSupported() || remotePeerId === this.myPeerId) return;
    if (this.links.has(remotePeerId)) return;

    const shouldOffer = this.myPeerId < remotePeerId;
    if (!shouldOffer) return; // Wait cleanly for the smaller peerId to initiate offer

    const link = this.createPeerLink(remotePeerId);
    const dc = link.pc.createDataChannel('kart_udp', {
      ordered: false,
      maxRetransmits: 0,
    });
    this.attachDataChannel(link, dc);

    link.pc
      .createOffer()
      .then((offer) => link.pc.setLocalDescription(offer).then(() => offer))
      .then((offer) => {
        this.sendSignal(remotePeerId, { kind: 'offer', sdp: offer });
      })
      .catch(() => {
        this.removePeer(remotePeerId);
      });
  }

  public async handleSignal(fromPeerId: string, sig: RtcSignalPayload): Promise<void> {
    if (!this.isSupported() || fromPeerId === this.myPeerId) return;

    try {
      if (sig.kind === 'offer' && sig.sdp) {
        // Replace stale connection if peer reconnected
        if (this.links.has(fromPeerId)) {
          this.removePeer(fromPeerId);
        }
        const link = this.createPeerLink(fromPeerId);
        link.pc.ondatachannel = (ev) => {
          this.attachDataChannel(link, ev.channel);
        };
        await link.pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        await this.flushPendingIce(link);
        const answer = await link.pc.createAnswer();
        await link.pc.setLocalDescription(answer);
        this.sendSignal(fromPeerId, { kind: 'answer', sdp: answer });
      } else if (sig.kind === 'answer' && sig.sdp) {
        const link = this.links.get(fromPeerId);
        if (!link || link.pc.signalingState !== 'have-local-offer') return;
        await link.pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        await this.flushPendingIce(link);
      } else if (sig.kind === 'ice' && sig.candidate) {
        const link = this.links.get(fromPeerId);
        if (!link) return;
        if (link.pc.remoteDescription) {
          await link.pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
        } else {
          link.pendingIce.push(sig.candidate);
        }
      }
    } catch {
      // Ignore transient signaling errors; MQTT fallback stays active seamlessly
    }
  }

  /**
   * Sends fast telemetry over open WebRTC UDP channels.
   * Returns true if ALL specified remote human peers received it via P2P (so MQTT relay can be skipped!).
   */
  public broadcastFast(payload: string, expectedRemotePeerIds: string[]): boolean {
    if (expectedRemotePeerIds.length === 0) return true;
    let allSentViaP2p = true;
    for (const pid of expectedRemotePeerIds) {
      const link = this.links.get(pid);
      if (link && link.open && link.dc && link.dc.readyState === 'open') {
        try {
          // Drop frame if channel buffer momentarily backed up instead of building latency
          if (link.dc.bufferedAmount < 16384) {
            link.dc.send(payload);
          }
        } catch {
          allSentViaP2p = false;
        }
      } else {
        allSentViaP2p = false;
      }
    }
    return allSentViaP2p;
  }

  public removePeer(peerId: string): void {
    const link = this.links.get(peerId);
    if (!link) return;
    this.links.delete(peerId);
    const wasOpen = link.open;
    link.open = false;
    try {
      link.dc?.close();
    } catch {
      // Ignore
    }
    try {
      link.pc.close();
    } catch {
      // Ignore
    }
    if (wasOpen) {
      this.onConnectionChange();
    }
  }

  public closeAll(): void {
    for (const pid of [...this.links.keys()]) {
      this.removePeer(pid);
    }
  }

  private createPeerLink(remotePeerId: string): PeerLink {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const link: PeerLink = {
      peerId: remotePeerId,
      pc,
      dc: null,
      open: false,
      lastActivity: Date.now(),
      pendingIce: [],
    };
    this.links.set(remotePeerId, link);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendSignal(remotePeerId, { kind: 'ice', candidate: ev.candidate.toJSON() });
      }
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed') {
        this.removePeer(remotePeerId);
      } else if (st === 'disconnected') {
        // Give mobile Wi-Fi/5G handoff 4s before cleaning up
        window.setTimeout(() => {
          const cur = this.links.get(remotePeerId);
          if (cur && cur.pc === pc && pc.connectionState === 'disconnected') {
            this.removePeer(remotePeerId);
          }
        }, 4000);
      }
    };

    return link;
  }

  private attachDataChannel(link: PeerLink, dc: RTCDataChannel): void {
    link.dc = dc;
    dc.onopen = () => {
      link.open = true;
      link.lastActivity = Date.now();
      this.onConnectionChange();
    };
    dc.onclose = () => {
      const wasOpen = link.open;
      link.open = false;
      if (wasOpen) this.onConnectionChange();
    };
    dc.onerror = () => {
      const wasOpen = link.open;
      link.open = false;
      if (wasOpen) this.onConnectionChange();
    };
    dc.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        link.lastActivity = Date.now();
        this.onFastMessage(link.peerId, ev.data);
      }
    };
  }

  private async flushPendingIce(link: PeerLink): Promise<void> {
    const list = link.pendingIce.splice(0, link.pendingIce.length);
    for (const cand of list) {
      try {
        await link.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale candidate
      }
    }
  }
}
