import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupabaseRealtimeSyncAdapter } from '@/core/sync/SupabaseRealtimeSyncAdapter';

const { createClientMock, channelMock, trackMock, sendMock, removeChannelMock } = vi.hoisted(() => {
  const track = vi.fn().mockResolvedValue('ok');
  const send = vi.fn().mockResolvedValue('ok');
  const channelObj = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn((cb: (status: string) => void) => {
      cb('SUBSCRIBED');
      return channelObj;
    }),
    track,
    send,
  };
  const removeChannel = vi.fn().mockResolvedValue('ok');
  const client = {
    channel: vi.fn(() => channelObj),
    removeChannel,
    realtime: { disconnect: vi.fn().mockResolvedValue(undefined) },
  };
  return {
    createClientMock: vi.fn(() => client),
    channelMock: channelObj,
    trackMock: track,
    sendMock: send,
    removeChannelMock: removeChannel,
  };
});

vi.mock('@supabase/supabase-js', () => ({
  createClient: createClientMock,
}));

describe('SupabaseRealtimeSyncAdapter env key resolution', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    channelMock.subscribe.mockImplementation((cb: (status: string) => void) => {
      cb('SUBSCRIBED');
      return channelMock;
    });
  });

  it('prefers VITE_SUPABASE_PUBLISHABLE_KEY and falls back to VITE_SUPABASE_ANON_KEY', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_primary');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'legacy_anon_key');

    const adapter = new SupabaseRealtimeSyncAdapter();
    expect(adapter.isConfigured()).toBe(true);

    await adapter.connect('K7M9P2X4', 'host-1', 'host');
    expect(createClientMock).toHaveBeenCalledWith(
      'https://example.supabase.co',
      'sb_publishable_primary',
      expect.objectContaining({
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        realtime: expect.objectContaining({
          timeout: 20_000,
          heartbeatIntervalMs: 15_000,
        }),
      }),
    );
    expect(channelMock.subscribe).toHaveBeenCalledWith(expect.any(Function), 20_000);
    expect(trackMock).toHaveBeenCalled();
    await adapter.disconnect();
    expect(removeChannelMock).toHaveBeenCalled();
  });

  it('retries once when first channel subscribe hits TIMED_OUT and succeeds on retry', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_retry');

    channelMock.subscribe
      .mockImplementationOnce((cb: (status: string) => void) => {
        cb('TIMED_OUT');
        return channelMock;
      })
      .mockImplementationOnce((cb: (status: string) => void) => {
        cb('SUBSCRIBED');
        return channelMock;
      });

    const adapter = new SupabaseRealtimeSyncAdapter();
    await adapter.connect('K7M9P2X4', 'guest-1', 'client');

    expect(channelMock.subscribe).toHaveBeenCalledTimes(2);
    expect(adapter.getStatus()).toBe('connected');
    await adapter.disconnect();
  });

  it('rejects cleanly when both channel subscribe attempts hit TIMED_OUT', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_fail');

    channelMock.subscribe.mockImplementation((cb: (status: string) => void) => {
      cb('TIMED_OUT');
      return channelMock;
    });

    const adapter = new SupabaseRealtimeSyncAdapter();
    await expect(adapter.connect('K7M9P2X4', 'guest-1', 'client')).rejects.toThrow(/timed_out/i);
    expect(channelMock.subscribe).toHaveBeenCalledTimes(2);
    expect(removeChannelMock).toHaveBeenCalled();
  });

  it('uses VITE_SUPABASE_ANON_KEY when VITE_SUPABASE_PUBLISHABLE_KEY is empty', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'legacy_anon_key');

    const adapter = new SupabaseRealtimeSyncAdapter();
    expect(adapter.isConfigured()).toBe(true);

    await adapter.connect('K7M9P2X4', 'guest-1', 'client');
    expect(createClientMock).toHaveBeenCalledWith(
      'https://example.supabase.co',
      'legacy_anon_key',
      expect.any(Object),
    );
    await adapter.send({
      type: 'TOAST_EVENT',
      payload: { message: 'hi', kind: 'info' },
      timestamp: 1,
    });
    expect(sendMock).toHaveBeenCalled();
    await adapter.disconnect();
  });

  it('reports helpful error mentioning VITE_SUPABASE_PUBLISHABLE_KEY when unconfigured', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');

    const adapter = new SupabaseRealtimeSyncAdapter();
    expect(adapter.isConfigured()).toBe(false);
    await expect(adapter.connect('K7M9P2X4', 'host-1', 'host')).rejects.toThrow(
      'VITE_SUPABASE_PUBLISHABLE_KEY',
    );
  });
});
