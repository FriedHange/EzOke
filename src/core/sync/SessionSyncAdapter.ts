import type { SyncEnvelope } from '@/types/sync';

export type SyncTransportMode = 'online' | 'lan';
export type SyncConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface SessionSyncAdapter {
  readonly mode: SyncTransportMode;
  connect(roomId: string, clientId: string, role: 'host' | 'client'): Promise<void>;
  disconnect(): Promise<void>;
  send(envelope: SyncEnvelope): Promise<void>;
  onMessage(cb: (envelope: SyncEnvelope) => void): () => void;
  onStatusChange(cb: (status: SyncConnectionStatus, detail?: string) => void): () => void;
  getStatus(): SyncConnectionStatus;
}
