/**
 * Zero-dependency, lightweight MQTT 3.1.1 over Browser WebSocket (WSS) client.
 * Enables serverless real-time multiplayer directly on static GitHub Pages with
 * automatic broker failover (EMQX Asia/Global -> HiveMQ Global).
 */

export type MqttStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

const DEFAULT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class MqttWssClient {
  private ws: WebSocket | null = null;
  private status: MqttStatus = 'disconnected';
  private brokerUrl = '';
  private clientId: string;
  private packetId = 1;
  private pingTimer: number | null = null;
  private rxBuf: Uint8Array = new Uint8Array(0);
  private subscribedTopics = new Set<string>();
  private manualClose = false;

  public onMessage: ((topic: string, payload: string) => void) | null = null;
  public onStatusChange: ((status: MqttStatus, broker: string) => void) | null = null;

  constructor(clientIdPrefix = 'ck') {
    this.clientId = `${clientIdPrefix}_${Math.random().toString(36).slice(2, 10)}`;
  }

  public getStatus(): MqttStatus {
    return this.status;
  }

  public getBrokerName(): string {
    if (this.brokerUrl.includes('emqx')) return 'EMQX 极速节点';
    if (this.brokerUrl.includes('hivemq')) return 'HiveMQ 备用节点';
    return '云端节点';
  }

  public async connect(brokers = DEFAULT_BROKERS): Promise<boolean> {
    this.disconnect();
    this.manualClose = false;
    this.setStatus('connecting', '');

    for (const url of brokers) {
      if (this.manualClose) return false;
      const ok = await this.tryConnectSingle(url, 6000);
      if (ok) {
        this.brokerUrl = url;
        this.setStatus('connected', url);
        this.startKeepAlive();
        for (const topic of this.subscribedTopics) {
          this.sendSubscribe(topic);
        }
        return true;
      }
    }

    if (!this.manualClose) {
      this.setStatus('error', '');
    }
    return false;
  }

  public subscribe(topic: string): void {
    this.subscribedTopics.add(topic);
    if (this.status === 'connected') {
      this.sendSubscribe(topic);
    }
  }

  public publish(topic: string, payload: string): void {
    if (this.status !== 'connected' || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const topicBytes = encoder.encode(topic);
    const payloadBytes = encoder.encode(payload);
    const remLen = 2 + topicBytes.length + payloadBytes.length;
    const remHeader = encodeRemainingLength(remLen);

    const pkt = new Uint8Array(1 + remHeader.length + remLen);
    let o = 0;
    pkt[o++] = 0x30; // PUBLISH QoS 0
    pkt.set(remHeader, o);
    o += remHeader.length;
    pkt[o++] = (topicBytes.length >> 8) & 0xff;
    pkt[o++] = topicBytes.length & 0xff;
    pkt.set(topicBytes, o);
    o += topicBytes.length;
    pkt.set(payloadBytes, o);

    try {
      this.ws.send(pkt);
    } catch {
      // Ignore transient send error
    }
  }

  public disconnect(): void {
    this.manualClose = true;
    this.stopKeepAlive();
    this.rxBuf = new Uint8Array(0);
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(new Uint8Array([0xe0, 0x00])); // DISCONNECT
        }
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    this.subscribedTopics.clear();
    this.setStatus('disconnected', '');
  }

  private setStatus(status: MqttStatus, broker: string): void {
    this.status = status;
    this.onStatusChange?.(status, broker);
  }

  private tryConnectSingle(url: string, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url, 'mqtt');
        ws.binaryType = 'arraybuffer';
      } catch {
        resolve(false);
        return;
      }

      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (!ok) {
          try {
            ws.onopen = null;
            ws.onmessage = null;
            ws.onerror = null;
            ws.onclose = null;
            ws.close();
          } catch {
            // Ignore
          }
        }
        resolve(ok);
      };

      const timer = window.setTimeout(() => finish(false), timeoutMs);

      ws.onopen = () => {
        const cidBytes = encoder.encode(this.clientId);
        const remLen = 10 + 2 + cidBytes.length;
        const remHeader = encodeRemainingLength(remLen);
        const pkt = new Uint8Array(1 + remHeader.length + remLen);
        let o = 0;
        pkt[o++] = 0x10; // CONNECT
        pkt.set(remHeader, o);
        o += remHeader.length;
        // Protocol Name "MQTT"
        pkt[o++] = 0x00;
        pkt[o++] = 0x04;
        pkt[o++] = 0x4d;
        pkt[o++] = 0x51;
        pkt[o++] = 0x54;
        pkt[o++] = 0x54;
        pkt[o++] = 0x04; // Protocol Level 4 (3.1.1)
        pkt[o++] = 0x02; // Clean Session = 1
        pkt[o++] = 0x00;
        pkt[o++] = 30; // Keep Alive = 30s
        pkt[o++] = (cidBytes.length >> 8) & 0xff;
        pkt[o++] = cidBytes.length & 0xff;
        pkt.set(cidBytes, o);
        ws.send(pkt);
      };

      ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        const chunk = new Uint8Array(ev.data);
        if (!settled) {
          // Expect CONNACK (0x20, 0x02, flags, returnCode=0)
          if (chunk.length >= 4 && chunk[0] === 0x20 && chunk[3] === 0x00) {
            this.ws = ws;
            this.rxBuf = new Uint8Array(0);
            if (chunk.length > 4) {
              this.handleIncomingBytes(chunk.subarray(4));
            }
            ws.onmessage = (msgEv) => {
              if (msgEv.data instanceof ArrayBuffer) {
                this.handleIncomingBytes(new Uint8Array(msgEv.data));
              }
            };
            ws.onclose = () => {
              this.stopKeepAlive();
              if (!this.manualClose) {
                this.setStatus('error', this.brokerUrl);
              }
            };
            finish(true);
          } else {
            finish(false);
          }
        }
      };

      ws.onerror = () => finish(false);
      ws.onclose = () => finish(false);
    });
  }

  private sendSubscribe(topic: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const topicBytes = encoder.encode(topic);
    const pid = this.packetId;
    this.packetId = (this.packetId % 65534) + 1;

    const remLen = 2 + 2 + topicBytes.length + 1;
    const remHeader = encodeRemainingLength(remLen);
    const pkt = new Uint8Array(1 + remHeader.length + remLen);
    let o = 0;
    pkt[o++] = 0x82; // SUBSCRIBE (flags 0010)
    pkt.set(remHeader, o);
    o += remHeader.length;
    pkt[o++] = (pid >> 8) & 0xff;
    pkt[o++] = pid & 0xff;
    pkt[o++] = (topicBytes.length >> 8) & 0xff;
    pkt[o++] = topicBytes.length & 0xff;
    pkt.set(topicBytes, o);
    o += topicBytes.length;
    pkt[o++] = 0x00; // Requested QoS 0
    this.ws.send(pkt);
  }

  private startKeepAlive(): void {
    this.stopKeepAlive();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(new Uint8Array([0xc0, 0x00])); // PINGREQ
        } catch {
          // Ignore
        }
      }
    }, 18000);
  }

  private stopKeepAlive(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private handleIncomingBytes(chunk: Uint8Array): void {
    if (this.rxBuf.length === 0) {
      this.rxBuf = chunk;
    } else {
      const merged = new Uint8Array(this.rxBuf.length + chunk.length);
      merged.set(this.rxBuf, 0);
      merged.set(chunk, this.rxBuf.length);
      this.rxBuf = merged;
    }

    let offset = 0;
    while (offset + 2 <= this.rxBuf.length) {
      const headerByte = this.rxBuf[offset];
      const decodedLen = decodeRemainingLength(this.rxBuf, offset + 1);
      if (!decodedLen) break; // Incomplete varint header

      const totalPacketLen = 1 + decodedLen.bytesUsed + decodedLen.value;
      if (offset + totalPacketLen > this.rxBuf.length) break; // Wait for rest of packet

      const packetType = headerByte >> 4;
      const bodyStart = offset + 1 + decodedLen.bytesUsed;
      const bodyEnd = offset + totalPacketLen;

      if (packetType === 3) {
        // PUBLISH
        const qos = (headerByte >> 1) & 0x03;
        if (bodyStart + 2 <= bodyEnd) {
          const topicLen = (this.rxBuf[bodyStart] << 8) | this.rxBuf[bodyStart + 1];
          const topicStart = bodyStart + 2;
          const topicEnd = topicStart + topicLen;
          if (topicEnd <= bodyEnd) {
            const topic = decoder.decode(this.rxBuf.subarray(topicStart, topicEnd));
            const payloadStart = topicEnd + (qos > 0 ? 2 : 0);
            if (payloadStart <= bodyEnd) {
              const payload = decoder.decode(this.rxBuf.subarray(payloadStart, bodyEnd));
              this.onMessage?.(topic, payload);
            }
          }
        }
      }

      offset += totalPacketLen;
    }

    if (offset > 0) {
      this.rxBuf = offset >= this.rxBuf.length ? new Uint8Array(0) : this.rxBuf.slice(offset);
    }
  }
}

function encodeRemainingLength(len: number): number[] {
  const out: number[] = [];
  let x = len;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 128;
    out.push(encoded);
  } while (x > 0);
  return out;
}

function decodeRemainingLength(
  buf: Uint8Array,
  start: number
): { value: number; bytesUsed: number } | null {
  let multiplier = 1;
  let value = 0;
  let idx = start;
  let bytesUsed = 0;

  while (idx < buf.length && bytesUsed < 4) {
    const encoded = buf[idx++];
    bytesUsed++;
    value += (encoded & 127) * multiplier;
    if ((encoded & 128) === 0) {
      return { value, bytesUsed };
    }
    multiplier *= 128;
  }
  return null;
}
