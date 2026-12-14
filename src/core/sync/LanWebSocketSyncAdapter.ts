import type { SyncEnvelope } from '@/types/sync';
import type { SessionSyncAdapter, SyncConnectionStatus } from './SessionSyncAdapter';

interface RelayWireMessage {
  kind: 'join' | 'envelope';
  roomId: string;
  clientId?: string;
  role?: 'host' | 'client';
  envelope?: SyncEnvelope;
}

export function getDefaultLanRelayUrl(): string {
  if (typeof window === 'undefined') {
    return 'ws://localhost:8787';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.hostname || 'localhost';
  return `${proto}//${host}:8787`;
}

export class LanWebSocketSyncAdapter implements SessionSyncAdapter {
  readonly mode = 'lan' as const;

  private readonly urlOverride?: string;
  private socket: WebSocket | null = null;
  private roomId = '';
  private status: SyncConnectionStatus = 'disconnected';

  private readonly messageListeners = new Set<(envelope: SyncEnvelope) => void>();
  private readonly statusListeners = new Set<
    (status: SyncConnectionStatus, detail?: string) => void
  >();

  constructor(options?: { url?: string }) {
    this.urlOverride = options?.url;
  }

  getStatus(): SyncConnectionStatus {
    return this.status;
  }

  async connect(roomId: string, clientId: string, role: 'host' | 'client'): Promise<void> {
    if (typeof WebSocket === 'undefined') {
      const msg = 'WebSocket is not supported in this environment.';
      this.setStatus('error', msg);
      throw new Error(msg);
    }

    await this.disconnect();
    this.roomId = roomId.trim().toUpperCase();
    this.setStatus('connecting');

    const url = (this.urlOverride?.trim() || getDefaultLanRelayUrl()).replace(/\/+$/, '');

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      this.socket = ws;

      ws.addEventListener('open', () => {
        const joinFrame: RelayWireMessage = {
          kind: 'join',
          roomId: this.roomId,
          clientId,
          role,
        };
        ws.send(JSON.stringify(joinFrame));
        this.setStatus('connected');
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.addEventListener('message', (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as RelayWireMessage;
          if (parsed.kind === 'envelope' && parsed.envelope) {
            for (const listener of this.messageListeners) {
              listener(parsed.envelope);
            }
          }
        } catch {
          // Ignore malformed relay frames.
        }
      });

      ws.addEventListener('error', () => {
        const msg = `Unable to reach local LAN relay at ${url}. Start it with "npm run relay".`;
        this.setStatus('error', msg);
        if (!settled) {
          settled = true;
          reject(new Error(msg));
        }
      });

      ws.addEventListener('close', () => {
        if (this.socket === ws) {
          this.socket = null;
          this.setStatus('disconnected');
        }
      });
    });
  }

  async disconnect(): Promise<void> {
    const current = this.socket;
    this.socket = null;
    if (current && current.readyState <= WebSocket.OPEN) {
      current.close();
    }
    this.setStatus('disconnected');
  }

  async send(envelope: SyncEnvelope): Promise<void> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('LAN relay WebSocket is not connected.');
    }
    const frame: RelayWireMessage = {
      kind: 'envelope',
      roomId: this.roomId,
      envelope,
    };
    this.socket.send(JSON.stringify(frame));
  }

  onMessage(cb: (envelope: SyncEnvelope) => void): () => void {
    this.messageListeners.add(cb);
    return () => {
      this.messageListeners.delete(cb);
    };
  }

  onStatusChange(cb: (status: SyncConnectionStatus, detail?: string) => void): () => void {
    this.statusListeners.add(cb);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  private setStatus(status: SyncConnectionStatus, detail?: string): void {
    this.status = status;
    for (const listener of this.statusListeners) {
      listener(status, detail);
    }
  }
}
