import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type { SyncEnvelope } from '@/types/sync';
import type { SessionSyncAdapter, SyncConnectionStatus } from './SessionSyncAdapter';

export class SupabaseRealtimeSyncAdapter implements SessionSyncAdapter {
  readonly mode = 'online' as const;

  private readonly supabaseUrlOverride?: string;
  private readonly supabaseKeyOverride?: string;
  private client: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private status: SyncConnectionStatus = 'disconnected';

  private readonly messageListeners = new Set<(envelope: SyncEnvelope) => void>();
  private readonly statusListeners = new Set<
    (status: SyncConnectionStatus, detail?: string) => void
  >();

  constructor(options?: { supabaseUrl?: string; supabaseAnonKey?: string }) {
    this.supabaseUrlOverride = options?.supabaseUrl;
    this.supabaseKeyOverride = options?.supabaseAnonKey;
  }

  private getCredentials(): { url: string; anonKey: string } {
    const url = (this.supabaseUrlOverride ?? import.meta.env.VITE_SUPABASE_URL ?? '').trim();
    const publishable = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
    const legacyAnon = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
    const anonKey = (this.supabaseKeyOverride ?? '').trim() || publishable || legacyAnon;
    return { url, anonKey };
  }

  isConfigured(): boolean {
    const { url, anonKey } = this.getCredentials();
    return url.length > 0 && anonKey.length > 0;
  }

  getStatus(): SyncConnectionStatus {
    return this.status;
  }

  async connect(roomId: string, clientId: string, role: 'host' | 'client'): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const msg = 'No internet connection. Switch to Offline LAN Mode for local Wi-Fi sync.';
      this.setStatus('error', msg);
      throw new Error(msg);
    }

    const { url, anonKey } = this.getCredentials();
    if (!url || !anonKey) {
      const msg =
        'Supabase Realtime is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) to .env, or use Offline LAN Mode.';
      this.setStatus('error', msg);
      throw new Error(msg);
    }

    await this.disconnect();
    this.setStatus('connecting');

    this.client = createClient(url, anonKey, {
      realtime: {
        params: { eventsPerSecond: 20 },
      },
    });

    const channelName = `karaoke:room:${roomId.trim().toUpperCase()}`;
    const channel = this.client.channel(channelName, {
      config: {
        broadcast: { self: false },
        presence: { key: clientId },
      },
    });

    channel.on('broadcast', { event: 'sync' }, (event) => {
      const payload = event.payload as SyncEnvelope | undefined;
      if (payload && typeof payload.type === 'string') {
        for (const listener of this.messageListeners) {
          listener(payload);
        }
      }
    });

    this.channel = channel;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      channel.subscribe((subscribeStatus, err) => {
        if (subscribeStatus === 'SUBSCRIBED') {
          this.setStatus('connected');
          void channel.track({ clientId, role, onlineAt: Date.now() }).catch(() => {});
          if (!settled) {
            settled = true;
            resolve();
          }
        } else if (subscribeStatus === 'CHANNEL_ERROR' || subscribeStatus === 'TIMED_OUT') {
          const message = err?.message || `Realtime channel ${subscribeStatus.toLowerCase()}.`;
          this.setStatus('error', message);
          if (!settled) {
            settled = true;
            reject(new Error(message));
          }
        } else if (subscribeStatus === 'CLOSED') {
          this.setStatus('disconnected');
        }
      });
    });
  }

  async disconnect(): Promise<void> {
    if (this.channel && this.client) {
      try {
        await this.client.removeChannel(this.channel);
      } catch {
        // Ignore cleanup errors.
      }
    }
    this.channel = null;
    if (this.client) {
      try {
        await this.client.realtime.disconnect();
      } catch {
        // Ignore cleanup errors.
      }
      this.client = null;
    }
    this.setStatus('disconnected');
  }

  async send(envelope: SyncEnvelope): Promise<void> {
    if (!this.channel || this.status !== 'connected') {
      throw new Error('Not connected to Supabase Realtime room.');
    }
    await this.channel.send({
      type: 'broadcast',
      event: 'sync',
      payload: envelope,
    });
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
