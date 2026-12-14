import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackController } from '@/core/adapters/PlaybackController';
import { lyricsService } from '@/core/lyrics/LyricsService';
import type {
  SessionSyncAdapter,
  SyncConnectionStatus,
  SyncTransportMode,
} from '@/core/sync/SessionSyncAdapter';
import { storageRepository } from '@/core/storage/StorageRepository';
import { useThemeStore } from '@/core/theme/themeStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { setSessionSyncAdapterFactory, useSessionStore } from '@/store/sessionStore';
import type { SyncEnvelope } from '@/types/sync';
import type { Track } from '@/types/track';

function createInMemoryBus() {
  const endpoints = new Map<string, Set<(env: SyncEnvelope) => void>>();

  const createAdapter = (mode: SyncTransportMode): SessionSyncAdapter => {
    let status: SyncConnectionStatus = 'disconnected';
    let joinedRoom = '';
    const msgListeners = new Set<(env: SyncEnvelope) => void>();
    const statusListeners = new Set<(s: SyncConnectionStatus, d?: string) => void>();

    const setStatus = (next: SyncConnectionStatus) => {
      status = next;
      for (const cb of statusListeners) {
        cb(next);
      }
    };

    return {
      mode,
      getStatus: () => status,
      connect: async (roomId) => {
        joinedRoom = roomId.toUpperCase();
        let set = endpoints.get(joinedRoom);
        if (!set) {
          set = new Set();
          endpoints.set(joinedRoom, set);
        }
        for (const cb of msgListeners) {
          set.add(cb);
        }
        setStatus('connected');
      },
      disconnect: async () => {
        const set = endpoints.get(joinedRoom);
        if (set) {
          for (const cb of msgListeners) {
            set.delete(cb);
          }
        }
        setStatus('disconnected');
      },
      send: async (envelope) => {
        const set = endpoints.get(joinedRoom);
        if (!set) {
          return;
        }
        for (const listener of [...set]) {
          if (!msgListeners.has(listener)) {
            listener(envelope);
          }
        }
      },
      onMessage: (cb) => {
        msgListeners.add(cb);
        if (joinedRoom) {
          endpoints.get(joinedRoom)?.add(cb);
        }
        return () => {
          msgListeners.delete(cb);
          endpoints.get(joinedRoom)?.delete(cb);
        };
      },
      onStatusChange: (cb) => {
        statusListeners.add(cb);
        return () => {
          statusListeners.delete(cb);
        };
      },
    };
  };

  return { createAdapter };
}

describe('sessionStore Host <-> Client flow', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    await storageRepository.clearAllData();
    usePlayerStore.getState().reset();
    useQueueStore.setState({ items: [], history: [], currentQueueId: null });
    useThemeStore.getState().resetTheme();

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'play').mockResolvedValue();
    vi.spyOn(playbackController, 'pause').mockImplementation(() => {});
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(190000);
    vi.spyOn(lyricsService, 'resolveLyrics').mockResolvedValue({ ok: true, value: null });
  });

  afterEach(async () => {
    await useSessionStore.getState().leaveRoom();
    await useSessionStore.getState().stopHostRoom();
    setSessionSyncAdapterFactory(null);
    vi.restoreAllMocks();
  });

  it('hosts a party room, approves QR join, reserves song, enforces guest remote block, and allows cohost remote', async () => {
    const bus = createInMemoryBus();
    setSessionSyncAdapterFactory((mode) => bus.createAdapter(mode));

    const song: Track = {
      id: 'local-10001',
      songCode: '10001',
      sourceType: 'local-audio',
      title: 'Pare Ko',
      artist: 'Eraserheads',
      durationMs: 240000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: Date.now(),
    };
    useLibraryStore.setState({ tracks: [song], isHydrated: true });

    await useSessionStore.getState().startHostRoom('online');
    const { roomId, joinSecret } = useSessionStore.getState();
    expect(useSessionStore.getState().isHostActive).toBe(true);
    expect(useSessionStore.getState().getJoinUrl()).toContain(
      `/join?room=${roomId}&t=${joinSecret}`,
    );

    // Guest joins via QR secret
    await useSessionStore.getState().joinRoom({
      roomId,
      nickname: 'Carlo',
      joinSecret,
      mode: 'online',
    });

    expect(useSessionStore.getState().clientStatus).toBe('approved');
    expect(useSessionStore.getState().clientRole).toBe('guest');
    expect(useSessionStore.getState().remoteCatalog).toHaveLength(1);
    expect(useSessionStore.getState().remoteCatalog[0].songCode).toBe('10001');

    // Guest reserves song
    const reserved = await useSessionStore.getState().sendReserveSong({
      id: song.id,
      songCode: song.songCode,
      title: song.title,
      artist: song.artist,
      durationMs: song.durationMs,
      sourceType: song.sourceType,
    });
    expect(reserved).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(useQueueStore.getState().items).toHaveLength(1);
    expect(useQueueStore.getState().items[0].addedBy).toBe('Carlo');
    expect(usePlayerStore.getState().activeTrack?.id).toBe('local-10001');

    // Guest remote command blocked by Host
    await useSessionStore.getState().sendRemoteCommand('cycle-bg');
    expect(useThemeStore.getState().backgroundPreset).toBe('tropical-beach');
    expect(useSessionStore.getState().lastToast?.kind).toBe('error');

    // Promote guest to Co-Host -> remote command now succeeds
    const guestId = useSessionStore.getState().clientId;
    useSessionStore.getState().setGuestRole(guestId, 'cohost');
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(useSessionStore.getState().clientRole).toBe('cohost');

    await useSessionStore.getState().sendRemoteCommand('cycle-bg');
    expect(useThemeStore.getState().backgroundPreset).toBe('manila-neon');
  });

  it('rejects join attempts when Host locks the room and supports approval lobby', async () => {
    const bus = createInMemoryBus();
    setSessionSyncAdapterFactory((mode) => bus.createAdapter(mode));

    await useSessionStore.getState().startHostRoom('online');
    useSessionStore.getState().toggleRoomLock();

    const { roomId, joinPin } = useSessionStore.getState();
    await useSessionStore.getState().joinRoom({
      roomId,
      nickname: 'Intruder',
      joinPin,
      mode: 'online',
    });

    expect(useSessionStore.getState().clientStatus).toBe('rejected');
    expect(useSessionStore.getState().clientError).toContain('locked');

    // Unlock and enable Host approval lobby
    useSessionStore.getState().toggleRoomLock();
    useSessionStore.getState().updateSecuritySettings({ requireHostApproval: true });

    await useSessionStore.getState().joinRoom({
      roomId,
      nickname: 'Mika',
      joinPin,
      mode: 'online',
    });

    expect(useSessionStore.getState().clientStatus).toBe('pending');
    const guestId = useSessionStore.getState().clientId;
    useSessionStore.getState().approvePendingGuest(guestId);
    expect(useSessionStore.getState().clientStatus).toBe('approved');
  });

  it('defers Room Code and PIN generation until startHostRoom and clears them on stopHostRoom', async () => {
    const bus = createInMemoryBus();
    setSessionSyncAdapterFactory((mode) => bus.createAdapter(mode));

    expect(useSessionStore.getState().isHostActive).toBe(false);
    expect(useSessionStore.getState().roomId).toBe('');
    expect(useSessionStore.getState().joinSecret).toBe('');
    expect(useSessionStore.getState().joinPin).toBe('');
    expect(useSessionStore.getState().getJoinUrl()).toBe('');

    useSessionStore.getState().rotatePinAndSecret();
    await useSessionStore.getState().newPartySession();
    expect(useSessionStore.getState().roomId).toBe('');
    expect(useSessionStore.getState().joinPin).toBe('');

    await useSessionStore.getState().startHostRoom('online');
    const { roomId, joinSecret, joinPin } = useSessionStore.getState();
    expect(roomId).toMatch(/^[A-Z0-9]{8}$/);
    expect(joinSecret.length).toBeGreaterThan(0);
    expect(joinPin).toMatch(/^\d{4}$/);
    expect(useSessionStore.getState().getJoinUrl()).toContain(`/join?room=${roomId}`);

    await useSessionStore.getState().stopHostRoom();
    expect(useSessionStore.getState().isHostActive).toBe(false);
    expect(useSessionStore.getState().roomId).toBe('');
    expect(useSessionStore.getState().joinSecret).toBe('');
    expect(useSessionStore.getState().joinPin).toBe('');
    expect(useSessionStore.getState().getJoinUrl()).toBe('');
  });
});
