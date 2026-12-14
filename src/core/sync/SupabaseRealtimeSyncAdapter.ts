import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type { SyncEnvelope } from '@/types/sync';
import type { SessionSyncAdapter, SyncConnectionStatus } from './SessionSyncAdapter';

export const REALTIME_CONNECT_TIMEOUT_MS = 20_000;
const REALTIME_HEARTBEAT_INTERVAL_MS = 15_000;
const MAX_SUBSCRIBE_ATTEMPTS = 2;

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

    let lastError: Error | null = null;

    for (let attempt = 0; attempt < MAX_SUBSCRIBE_ATTEMPTS; attempt += 1) {
      try {
        await this.connectAttempt(url, anonKey, roomId, clientId, role);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Realtime connection failed.';
        const isRetryableTimeout =
          /timed[_\s]?out|closed before subscribing/i.test(message) &&
          attempt + 1 < MAX_SUBSCRIBE_ATTEMPTS;

        lastError = err instanceof Error ? err : new Error(message);
        await this.disconnect();

        if (!isRetryableTimeout) {
          this.setStatus('error', lastError.message);
          throw lastError;
        }
      }
    }

    const finalError =
      lastError ??
      new Error(
        'Could not reach the cloud room server in time (Realtime channel timed_out). Check your internet connection or switch to Offline LAN Mode.',
      );
    this.setStatus('error', finalError.message);
    throw finalError;
  }

  private async connectAttempt(
    url: string,
    anonKey: string,
    roomId: string,
    clientId: string,
    role: 'host' | 'client',
  ): Promise<void> {
    await this.disconnect();
    this.setStatus('connecting');

    this.client = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: {
        timeout: REALTIME_CONNECT_TIMEOUT_MS,
        heartbeatIntervalMs: REALTIME_HEARTBEAT_INTERVAL_MS,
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
        } else if (subscribeStatus === 'TIMED_OUT') {
          if (!settled) {
            settled = true;
            reject(
              new Error(
                'Could not reach the cloud room server in time (Realtime channel timed_out). Check your internet connection or switch to Offline LAN Mode.',
              ),
            );
          }
        } else if (subscribeStatus === 'CHANNEL_ERROR') {
          const message = err?.message || 'Realtime channel channel_error.';
          if (!settled) {
            settled = true;
            reject(new Error(message));
          }
        } else if (subscribeStatus === 'CLOSED') {
          if (!settled) {
            settled = true;
            reject(new Error('Realtime channel closed before subscribing.'));
          } else {
            this.setStatus('disconnected');
          }
        }
      }, REALTIME_CONNECT_TIMEOUT_MS);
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
