import { create } from 'zustand';
import { useToastStore } from '@/components/toastStore';
import {
  CLIENT_ID_COOKIE,
  clearClientSessionCookie,
  clearHostSessionCookie,
  getSessionCookie,
  loadHostSessionCookie,
  saveClientSessionCookie,
  saveHostSessionCookie,
  setSessionCookie,
} from '@/core/platform/sessionCookies';
import { SessionSecurityManager, generateSecretToken } from '@/core/sync/SessionSecurityManager';
import type {
  SessionSyncAdapter,
  SyncConnectionStatus,
  SyncTransportMode,
} from '@/core/sync/SessionSyncAdapter';
import { LanWebSocketSyncAdapter } from '@/core/sync/LanWebSocketSyncAdapter';
import { SupabaseRealtimeSyncAdapter } from '@/core/sync/SupabaseRealtimeSyncAdapter';
import { useThemeStore } from '@/core/theme/themeStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { DEFAULT_SECURITY_CONFIG, useSettingsStore } from '@/store/settingsStore';
import type { SessionSecurityConfig } from '@/types/settings';
import type {
  ClientRole,
  GuestSessionInfo,
  RemoteCommandType,
  StateSnapshotPayload,
  SyncEnvelope,
  ToastEventPayload,
  TrackSummary,
} from '@/types/sync';
import type { Track } from '@/types/track';

const CLIENT_ID_STORAGE_KEY = 'karaokeflow:client-id:v1';

export type ClientJoinStatus =
  'idle' | 'connecting' | 'pending' | 'approved' | 'rejected' | 'error';

export interface JoinRoomParams {
  roomId: string;
  nickname: string;
  joinSecret?: string;
  joinPin?: string;
  mode?: SyncTransportMode;
  lanUrl?: string;
}

export type SyncAdapterFactory = (mode: SyncTransportMode, lanUrl?: string) => SessionSyncAdapter;

const defaultAdapterFactory: SyncAdapterFactory = (mode, lanUrl) =>
  mode === 'lan'
    ? new LanWebSocketSyncAdapter({ url: lanUrl ?? useSettingsStore.getState().lanRelayUrl })
    : new SupabaseRealtimeSyncAdapter();

let activeAdapterFactory: SyncAdapterFactory = defaultAdapterFactory;
let lastClientToastKey = '';
let lastClientToastAtMs = 0;

export function setSessionSyncAdapterFactory(factory: SyncAdapterFactory | null): void {
  activeAdapterFactory = factory ?? defaultAdapterFactory;
}

function getOrCreateClientId(): string {
  const fromCookie = getSessionCookie(CLIENT_ID_COOKIE);
  if (fromCookie && fromCookie.trim().length > 0) {
    return fromCookie.trim();
  }
  if (typeof window !== 'undefined') {
    try {
      const existing = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY);
      if (existing && existing.trim().length > 0) {
        setSessionCookie(CLIENT_ID_COOKIE, existing);
        return existing;
      }
      const created = `client-${generateSecretToken(8)}`;
      window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
      setSessionCookie(CLIENT_ID_COOKIE, created);
      return created;
    } catch {
      // Fallback when localStorage is unavailable
    }
  }
  const created = `client-${generateSecretToken(8)}`;
  setSessionCookie(CLIENT_ID_COOKIE, created);
  return created;
}

function trackToSummary(track: Track | null): TrackSummary | null {
  if (!track) {
    return null;
  }
  return {
    id: track.id,
    songCode: track.songCode,
    title: track.title,
    artist: track.artist,
    durationMs: track.durationMs,
    sourceType: track.sourceType,
    ...(track.thumbnailUrl ? { thumbnailUrl: track.thumbnailUrl } : {}),
    ...(track.youtubeVideoId ? { youtubeVideoId: track.youtubeVideoId } : {}),
    ...(track.remoteAudioUrl ? { remoteAudioUrl: track.remoteAudioUrl } : {}),
    ...(track.remoteProvider ? { remoteProvider: track.remoteProvider } : {}),
  };
}

function summaryToTrack(summary: TrackSummary): Track {
  return {
    id: summary.id,
    songCode: summary.songCode,
    sourceType: summary.sourceType,
    title: summary.title,
    artist: summary.artist,
    durationMs: summary.durationMs,
    ...(summary.thumbnailUrl ? { thumbnailUrl: summary.thumbnailUrl } : {}),
    ...(summary.youtubeVideoId ? { youtubeVideoId: summary.youtubeVideoId } : {}),
    ...(summary.remoteAudioUrl ? { remoteAudioUrl: summary.remoteAudioUrl } : {}),
    ...(summary.remoteProvider ? { remoteProvider: summary.remoteProvider } : {}),
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: Date.now(),
  };
}

export interface SessionStoreState {
  // Shared transport state
  transportMode: SyncTransportMode;
  connectionStatus: SyncConnectionStatus;
  connectionError: string | null;

  // Host state
  isHostActive: boolean;
  roomId: string;
  joinSecret: string;
  joinPin: string;
  isRoomLocked: boolean;
  guests: GuestSessionInfo[];
  securityConfig: SessionSecurityConfig;

  // Client state
  clientId: string;
  clientStatus: ClientJoinStatus;
  clientError: string | null;
  clientRole: ClientRole;
  clientSessionToken: string | null;
  clientRoomId: string | null;
  remoteSnapshot: StateSnapshotPayload | null;
  remoteCatalog: TrackSummary[];
  lastToast: ToastEventPayload | null;

  // Host actions
  startHostRoom: (mode?: SyncTransportMode) => Promise<void>;
  restoreHostSessionIfSaved: () => Promise<void>;
  stopHostRoom: () => Promise<void>;
  toggleRoomLock: () => void;
  rotatePinAndSecret: () => void;
  newPartySession: () => Promise<void>;
  setTransportMode: (mode: SyncTransportMode) => Promise<void>;
  approvePendingGuest: (clientId: string) => void;
  denyPendingGuest: (clientId: string) => void;
  setGuestRole: (clientId: string, role: ClientRole) => void;
  kickGuest: (clientId: string, ban?: boolean) => void;
  updateSecuritySettings: (patch: Partial<SessionSecurityConfig>) => void;
  getJoinUrl: () => string;

  // Client actions
  joinRoom: (params: JoinRoomParams) => Promise<void>;
  leaveRoom: () => Promise<void>;
  sendReserveSong: (track: TrackSummary, priority?: 'normal' | 'first') => Promise<boolean>;
  sendCancelReservation: (queueId: string) => Promise<boolean>;
  sendRemoteCommand: (
    command: RemoteCommandType,
    value?: number | string | boolean,
  ) => Promise<boolean>;
  clearLastToast: () => void;
}

const hostSecurity = new SessionSecurityManager({
  config: useSettingsStore.getState().securityConfig,
});
const savedHostSessionOnBoot = loadHostSessionCookie();
let hasRestoredPendingHostSession = false;
if (savedHostSessionOnBoot) {
  hostSecurity.restoreSession(savedHostSessionOnBoot);
  hasRestoredPendingHostSession = savedHostSessionOnBoot.isHostActive;
}
let hostAdapter: SessionSyncAdapter | null = null;
let hostAdapterUnsubs: Array<() => void> = [];
let hostStoreUnsubs: Array<() => void> = [];
let snapshotBroadcastTimer: ReturnType<typeof setTimeout> | null = null;

let clientAdapter: SessionSyncAdapter | null = null;
let clientAdapterUnsubs: Array<() => void> = [];
let clientJoinTimers: Array<ReturnType<typeof setTimeout>> = [];

function clearClientJoinTimers(): void {
  for (const timer of clientJoinTimers) {
    clearTimeout(timer);
  }
  clientJoinTimers = [];
}

function cleanupHostListeners(): void {
  if (snapshotBroadcastTimer !== null) {
    clearTimeout(snapshotBroadcastTimer);
    snapshotBroadcastTimer = null;
  }
  for (const unsub of hostAdapterUnsubs) {
    unsub();
  }
  hostAdapterUnsubs = [];
  for (const unsub of hostStoreUnsubs) {
    unsub();
  }
  hostStoreUnsubs = [];
}

function cleanupClientListeners(): void {
  clearClientJoinTimers();
  for (const unsub of clientAdapterUnsubs) {
    unsub();
  }
  clientAdapterUnsubs = [];
}

function buildHostSnapshotPayload(): StateSnapshotPayload {
  const player = usePlayerStore.getState();
  const queue = useQueueStore.getState();
  const theme = useThemeStore.getState();

  return hostSecurity.buildSafeStateSnapshot({
    hostOnline: true,
    nowPlaying: trackToSummary(player.activeTrack),
    playbackStatus: player.status,
    currentTimeMs: player.getCurrentTimeMs(),
    durationMs: player.durationMs,
    volume: player.volume,
    syncOffsetMs: player.syncOffsetMs,
    keyShift: player.keyShift,
    tempoRate: player.tempoRate,
    guideMelodyEnabled: player.guideMelodyEnabled,
    guideVocalLevel: player.guideVocalLevel,
    theme: {
      ...(theme.activePresetId ? { activePresetId: theme.activePresetId } : {}),
      backgroundPreset: theme.backgroundPreset,
      ...(theme.customBackgroundId ? { customBackgroundId: theme.customBackgroundId } : {}),
      ...(theme.youtubeBackgroundVideoId
        ? { youtubeBackgroundVideoId: theme.youtubeBackgroundVideoId }
        : {}),
      ...(theme.remoteBackgroundUrl
        ? {
            remoteBackgroundUrl: theme.remoteBackgroundUrl,
            remoteBackgroundKind: theme.remoteBackgroundKind,
          }
        : {}),
      dimPercent: theme.dimPercent,
      blurPx: theme.blurPx,
      lyricFont: theme.lyricFont,
      lyricFontScale: theme.lyricFontScale,
      sweepColor: theme.sweepColor,
      upcomingColor: theme.upcomingColor,
      strokeWidthPx: theme.strokeWidthPx,
      outlineStyle: theme.outlineStyle,
      lyricLayout: theme.lyricLayout,
      lyricTransition: theme.lyricTransition,
      introDelaySec: theme.introDelaySec,
      introCardStyle: theme.introCardStyle,
      showScoreOverlay: theme.showScoreOverlay,
    },
    queue: queue.items,
  });
}

async function sendHostEnvelope(envelope: SyncEnvelope): Promise<void> {
  if (!hostAdapter || hostAdapter.getStatus() !== 'connected') {
    return;
  }
  try {
    await hostAdapter.send(envelope);
  } catch {
    // Ignore transient send errors when disconnected
  }
}

function broadcastHostSnapshotImmediate(): void {
  if (!useSessionStore.getState().isHostActive) {
    return;
  }
  void sendHostEnvelope({
    type: 'STATE_SNAPSHOT',
    payload: buildHostSnapshotPayload(),
    timestamp: Date.now(),
  });
}

function scheduleHostSnapshotBroadcast(): void {
  if (!useSessionStore.getState().isHostActive) {
    return;
  }
  if (snapshotBroadcastTimer !== null) {
    return;
  }
  snapshotBroadcastTimer = setTimeout(() => {
    snapshotBroadcastTimer = null;
    broadcastHostSnapshotImmediate();
  }, 40);
}

function broadcastHostCatalog(): void {
  if (!useSessionStore.getState().isHostActive) {
    return;
  }
  const libraryTracks = useLibraryStore.getState().tracks;
  const fullCatalog = useLibraryStore.getState().getCatalogSummary();
  const MAX_REALTIME_CATALOG_ITEMS = 300;
  let tracks = fullCatalog;

  if (fullCatalog.length > MAX_REALTIME_CATALOG_ITEMS) {
    const priorityIds = new Set(
      libraryTracks
        .filter(
          (track) =>
            track.catalogOrigin !== 'bundled' || Boolean(track.verifiedAt) || track.isFavorite,
        )
        .map((track) => track.id),
    );
    const prioritized = fullCatalog.filter((item) => priorityIds.has(item.id));
    tracks =
      prioritized.length <= MAX_REALTIME_CATALOG_ITEMS
        ? prioritized
        : prioritized.slice(0, MAX_REALTIME_CATALOG_ITEMS);
  }

  void sendHostEnvelope({
    type: 'CATALOG_SYNC',
    payload: { tracks },
    timestamp: Date.now(),
  });
}

function executeRemoteCommandOnHost(
  command: RemoteCommandType,
  value?: number | string | boolean,
): void {
  const player = usePlayerStore.getState();
  const queue = useQueueStore.getState();
  const theme = useThemeStore.getState();

  switch (command) {
    case 'play':
      void player.play();
      break;
    case 'pause':
      player.pause();
      break;
    case 'toggle-play':
      void player.togglePlayPause();
      break;
    case 'stop':
      queue.stopCurrent();
      break;
    case 'restart':
      void player.restart();
      break;
    case 'next':
      void queue.advanceNext();
      break;
    case 'seek':
      if (typeof value === 'number' && Number.isFinite(value)) {
        player.seekTo(value);
      }
      break;
    case 'volume':
      if (typeof value === 'number' && Number.isFinite(value)) {
        player.setVolume(value);
      }
      break;
    case 'key-shift':
      if (typeof value === 'number' && Number.isFinite(value)) {
        player.setKeyShift(value);
      }
      break;
    case 'tempo-rate':
      if (typeof value === 'number' && Number.isFinite(value)) {
        player.setTempoRate(value);
      }
      break;
    case 'guide-melody-toggle':
      player.setGuideMelodyEnabled(typeof value === 'boolean' ? value : !player.guideMelodyEnabled);
      break;
    case 'guide-vocal-level':
      if (typeof value === 'number' && Number.isFinite(value)) {
        player.setGuideVocalLevel(value);
      }
      break;
    case 'sync-offset':
      if (typeof value === 'number' && Number.isFinite(value)) {
        player.nudgeSyncOffset(value);
      }
      break;
    case 'cycle-theme':
      theme.cycleThemePreset();
      break;
    case 'cycle-bg':
      theme.cycleBackgroundPreset();
      break;
    case 'trigger-score':
      player.triggerCompletedScore();
      break;
  }
}

function handleHostEnvelope(envelope: SyncEnvelope): void {
  switch (envelope.type) {
    case 'JOIN_REQUEST': {
      const result = hostSecurity.handleJoinRequest(envelope.payload);
      useSessionStore.setState({ guests: hostSecurity.getPublicGuests() });

      void sendHostEnvelope({
        type: 'JOIN_RESULT',
        payload: result,
        timestamp: Date.now(),
      });

      if (result.status === 'pending') {
        useToastStore.getState().showToast({
          title: 'Guest waiting for approval',
          description: `${envelope.payload.nickname || 'Guest'} requested to join the party room.`,
          variant: 'info',
          durationMs: 6000,
        });
      } else if (result.status === 'approved') {
        broadcastHostSnapshotImmediate();
        broadcastHostCatalog();
      }
      break;
    }

    case 'RESERVE_SONG': {
      const queue = useQueueStore.getState();
      const validation = hostSecurity.validateReserveSong(envelope.payload, queue.items);
      useSessionStore.setState({ guests: hostSecurity.getPublicGuests() });

      if (!validation.ok) {
        void sendHostEnvelope({
          type: 'TOAST_EVENT',
          payload: {
            targetClientId: envelope.payload.clientId,
            message: validation.reason,
            kind: 'error',
          },
          timestamp: Date.now(),
        });
        return;
      }

      const guest = validation.value;
      const localMatch = useLibraryStore
        .getState()
        .tracks.find((t) => t.id === envelope.payload.track.id);
      const track = localMatch ?? summaryToTrack(envelope.payload.track);

      const playerState = usePlayerStore.getState();
      const wasIdle = playerState.activeTrack === null;

      if (envelope.payload.priority === 'first') {
        queue.playNext(track, guest.nickname, guest.clientId);
      } else {
        queue.enqueue(track, guest.nickname, guest.clientId);
      }

      if (wasIdle) {
        void useQueueStore.getState().advanceNext();
      }

      const reserveMsg = `${guest.nickname} reserved ${track.title}`;
      useToastStore.getState().showToast({
        title: 'Song reserved',
        description: reserveMsg,
        variant: 'success',
        durationMs: 3500,
      });

      void sendHostEnvelope({
        type: 'TOAST_EVENT',
        payload: {
          targetClientId: guest.clientId,
          message: `Reserved: ${track.title}`,
          kind: 'reserve',
        },
        timestamp: Date.now(),
      });
      broadcastHostSnapshotImmediate();
      break;
    }

    case 'CANCEL_RESERVATION': {
      const queue = useQueueStore.getState();
      const validation = hostSecurity.validateCancelReservation(envelope.payload, queue.items);
      if (!validation.ok) {
        void sendHostEnvelope({
          type: 'TOAST_EVENT',
          payload: {
            targetClientId: envelope.payload.clientId,
            message: validation.reason,
            kind: 'error',
          },
          timestamp: Date.now(),
        });
        return;
      }

      queue.remove(validation.value.queueId);
      void sendHostEnvelope({
        type: 'TOAST_EVENT',
        payload: {
          targetClientId: envelope.payload.clientId,
          message: `Cancelled ${validation.value.track.title}`,
          kind: 'info',
        },
        timestamp: Date.now(),
      });
      broadcastHostSnapshotImmediate();
      break;
    }

    case 'REMOTE_COMMAND': {
      const validation = hostSecurity.validateRemoteCommand(envelope.payload);
      if (!validation.ok) {
        void sendHostEnvelope({
          type: 'TOAST_EVENT',
          payload: {
            targetClientId: envelope.payload.clientId,
            message: validation.reason,
            kind: 'error',
          },
          timestamp: Date.now(),
        });
        return;
      }

      executeRemoteCommandOnHost(envelope.payload.command, envelope.payload.value);
      broadcastHostSnapshotImmediate();
      break;
    }

    default:
      break;
  }
}

function attachHostStoreSubscriptions(): void {
  hostStoreUnsubs.push(
    usePlayerStore.subscribe(() => scheduleHostSnapshotBroadcast()),
    useQueueStore.subscribe(() => scheduleHostSnapshotBroadcast()),
    useThemeStore.subscribe(() => scheduleHostSnapshotBroadcast()),
    useLibraryStore.subscribe(() => broadcastHostCatalog()),
  );
}

async function connectHostAdapter(mode: SyncTransportMode): Promise<void> {
  cleanupHostListeners();
  if (hostAdapter) {
    await hostAdapter.disconnect().catch(() => {});
  }

  const adapter = activeAdapterFactory(mode, useSettingsStore.getState().lanRelayUrl);
  hostAdapter = adapter;

  hostAdapterUnsubs = [
    adapter.onStatusChange((status, detail) => {
      useSessionStore.setState({
        connectionStatus: status,
        connectionError: status === 'error' ? (detail ?? 'Sync connection error.') : null,
      });
    }),
    adapter.onMessage((envelope) => {
      handleHostEnvelope(envelope);
    }),
  ];

  attachHostStoreSubscriptions();

  try {
    await adapter.connect(hostSecurity.getRoomId(), 'host', 'host');
    useSessionStore.setState({
      connectionStatus: adapter.getStatus(),
      connectionError: null,
    });
    broadcastHostSnapshotImmediate();
    broadcastHostCatalog();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to start sync transport.';
    useSessionStore.setState({
      connectionStatus: 'error',
      connectionError: message,
    });
  }
}

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  transportMode: savedHostSessionOnBoot?.transportMode ?? 'online',
  connectionStatus: 'disconnected',
  connectionError: null,

  isHostActive: false,
  roomId: '',
  joinSecret: '',
  joinPin: '',
  isRoomLocked: false,
  guests: [],
  securityConfig: { ...DEFAULT_SECURITY_CONFIG, ...useSettingsStore.getState().securityConfig },

  clientId: getOrCreateClientId(),
  clientStatus: 'idle',
  clientError: null,
  clientRole: 'guest',
  clientSessionToken: null,
  clientRoomId: null,
  remoteSnapshot: null,
  remoteCatalog: [],
  lastToast: null,

  startHostRoom: async (modeOverride) => {
    const settingsSecurity = useSettingsStore.getState().securityConfig;
    hostSecurity.updateConfig(settingsSecurity);

    if (hasRestoredPendingHostSession) {
      hasRestoredPendingHostSession = false;
    } else if (!get().isHostActive) {
      hostSecurity.newPartySession();
    }

    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const mode: SyncTransportMode = modeOverride ?? (isBrowserOffline ? 'lan' : 'online');

    set({
      isHostActive: true,
      transportMode: mode,
      roomId: hostSecurity.getRoomId(),
      joinSecret: hostSecurity.getJoinSecret(),
      joinPin: hostSecurity.getJoinPin(),
      isRoomLocked: hostSecurity.isLocked(),
      guests: hostSecurity.getPublicGuests(),
      securityConfig: hostSecurity.getConfig(),
      connectionStatus: 'connecting',
      connectionError: null,
    });

    saveHostSessionCookie({
      roomId: hostSecurity.getRoomId(),
      joinSecret: hostSecurity.getJoinSecret(),
      joinPin: hostSecurity.getJoinPin(),
      isRoomLocked: hostSecurity.isLocked(),
      transportMode: mode,
      isHostActive: true,
    });
    await connectHostAdapter(mode);
  },

  restoreHostSessionIfSaved: async () => {
    if (get().isHostActive) {
      return;
    }
    const saved = loadHostSessionCookie();
    if (!saved || !saved.isHostActive) {
      return;
    }
    hostSecurity.restoreSession(saved);
    hasRestoredPendingHostSession = true;
    await get().startHostRoom(saved.transportMode);
  },

  stopHostRoom: async () => {
    hasRestoredPendingHostSession = false;
    clearHostSessionCookie();
    cleanupHostListeners();
    if (hostAdapter) {
      await hostAdapter.disconnect().catch(() => {});
      hostAdapter = null;
    }
    set({
      isHostActive: false,
      roomId: '',
      joinSecret: '',
      joinPin: '',
      isRoomLocked: false,
      guests: [],
      connectionStatus: 'disconnected',
      connectionError: null,
    });
  },

  toggleRoomLock: () => {
    if (!get().isHostActive) {
      return;
    }
    const nextLocked = !hostSecurity.isLocked();
    hostSecurity.setRoomLocked(nextLocked);
    set({ isRoomLocked: nextLocked });
    saveHostSessionCookie({
      roomId: hostSecurity.getRoomId(),
      joinSecret: hostSecurity.getJoinSecret(),
      joinPin: hostSecurity.getJoinPin(),
      isRoomLocked: nextLocked,
      transportMode: get().transportMode,
      isHostActive: true,
    });
    broadcastHostSnapshotImmediate();
  },

  rotatePinAndSecret: () => {
    if (!get().isHostActive) {
      return;
    }
    const { joinSecret, joinPin } = hostSecurity.rotatePinAndSecret();
    set({ joinSecret, joinPin });
    saveHostSessionCookie({
      roomId: hostSecurity.getRoomId(),
      joinSecret,
      joinPin,
      isRoomLocked: hostSecurity.isLocked(),
      transportMode: get().transportMode,
      isHostActive: true,
    });
  },

  newPartySession: async () => {
    if (!get().isHostActive) {
      return;
    }
    const { roomId, joinSecret, joinPin } = hostSecurity.newPartySession();
    set({
      roomId,
      joinSecret,
      joinPin,
      isRoomLocked: false,
      guests: [],
    });

    saveHostSessionCookie({
      roomId,
      joinSecret,
      joinPin,
      isRoomLocked: false,
      transportMode: get().transportMode,
      isHostActive: true,
    });
    await connectHostAdapter(get().transportMode);
  },

  setTransportMode: async (mode) => {
    set({ transportMode: mode, connectionError: null });
    if (get().isHostActive) {
      saveHostSessionCookie({
        roomId: hostSecurity.getRoomId(),
        joinSecret: hostSecurity.getJoinSecret(),
        joinPin: hostSecurity.getJoinPin(),
        isRoomLocked: hostSecurity.isLocked(),
        transportMode: mode,
        isHostActive: true,
      });
      await connectHostAdapter(mode);
    }
  },

  approvePendingGuest: (clientId) => {
    const result = hostSecurity.approveGuest(clientId);
    if (!result) {
      return;
    }
    set({ guests: hostSecurity.getPublicGuests() });
    void sendHostEnvelope({
      type: 'JOIN_RESULT',
      payload: result,
      timestamp: Date.now(),
    });
    broadcastHostSnapshotImmediate();
    broadcastHostCatalog();
  },

  denyPendingGuest: (clientId) => {
    const result = hostSecurity.denyGuest(clientId);
    if (!result) {
      return;
    }
    set({ guests: hostSecurity.getPublicGuests() });
    void sendHostEnvelope({
      type: 'JOIN_RESULT',
      payload: result,
      timestamp: Date.now(),
    });
  },

  setGuestRole: (clientId, role) => {
    const updated = hostSecurity.setGuestRole(clientId, role);
    if (!updated) {
      return;
    }
    set({ guests: hostSecurity.getPublicGuests() });
    broadcastHostSnapshotImmediate();
  },

  kickGuest: (clientId, ban = true) => {
    hostSecurity.kickGuest(clientId, ban);
    set({ guests: hostSecurity.getPublicGuests() });
    void sendHostEnvelope({
      type: 'JOIN_RESULT',
      payload: {
        clientId,
        status: 'rejected',
        reason: 'You have been removed from this party session.',
      },
      timestamp: Date.now(),
    });
    broadcastHostSnapshotImmediate();
  },

  updateSecuritySettings: (patch) => {
    const updated = hostSecurity.updateConfig(patch);
    useSettingsStore.getState().updateSecurityConfig(updated);
    set({ securityConfig: updated });
    broadcastHostSnapshotImmediate();
  },

  getJoinUrl: () => {
    const { isHostActive, roomId, joinSecret } = get();
    if (!isHostActive || !roomId || !joinSecret) {
      return '';
    }
    const envBase =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_PUBLIC_APP_URL
        ? String(import.meta.env.VITE_PUBLIC_APP_URL).trim()
        : '';
    const origin =
      envBase ||
      (typeof window !== 'undefined' ? window.location.origin : 'https://karaokeflow.app');
    const cleanBase = origin.replace(/\/+$/, '');
    return `${cleanBase}/join?room=${encodeURIComponent(roomId)}&t=${encodeURIComponent(joinSecret)}`;
  },

  joinRoom: async ({ roomId, nickname, joinSecret, joinPin, mode, lanUrl }) => {
    const cleanRoomId = roomId.trim().toUpperCase();
    const clientId = get().clientId;
    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const chosenMode: SyncTransportMode = mode ?? (isBrowserOffline ? 'lan' : 'online');

    cleanupClientListeners();
    if (clientAdapter) {
      await clientAdapter.disconnect().catch(() => {});
    }

    const adapter = activeAdapterFactory(chosenMode, lanUrl);
    clientAdapter = adapter;

    set({
      transportMode: chosenMode,
      clientRoomId: cleanRoomId,
      clientStatus: 'connecting',
      clientError: null,
      clientSessionToken: null,
      connectionStatus: 'connecting',
      connectionError: null,
    });

    clientAdapterUnsubs = [
      adapter.onStatusChange((status, detail) => {
        set({
          connectionStatus: status,
          connectionError: status === 'error' ? (detail ?? 'Connection error.') : null,
        });
      }),
      adapter.onMessage((envelope) => {
        const ownClientId = get().clientId;

        if (envelope.type === 'JOIN_RESULT' && envelope.payload.clientId === ownClientId) {
          clearClientJoinTimers();
          const res = envelope.payload;
          if (res.status === 'approved') {
            saveClientSessionCookie({
              roomId: cleanRoomId,
              nickname: nickname.trim() || 'Guest',
              ...(joinSecret ? { joinSecret } : {}),
              ...(joinPin ? { joinPin } : {}),
              mode: chosenMode,
              ...(lanUrl ? { lanUrl } : {}),
            });
            set({
              clientStatus: 'approved',
              clientSessionToken: res.sessionToken ?? null,
              clientRole: res.role ?? 'guest',
              clientError: null,
            });
          } else if (res.status === 'pending') {
            set({
              clientStatus: 'pending',
              clientError: res.reason ?? 'Waiting for Host approval...',
            });
          } else {
            set({
              clientStatus: 'rejected',
              clientSessionToken: null,
              clientError: res.reason ?? 'Unable to join room.',
            });
          }
          return;
        }

        if (envelope.type === 'STATE_SNAPSHOT') {
          const snapshot = envelope.payload;
          const ownGuest = snapshot.guests.find((g) => g.clientId === ownClientId);
          set((state) => ({
            remoteSnapshot: snapshot,
            clientRole: ownGuest ? ownGuest.role : state.clientRole,
          }));
          return;
        }

        if (envelope.type === 'CATALOG_SYNC') {
          set({ remoteCatalog: envelope.payload.tracks });
          return;
        }

        if (envelope.type === 'TOAST_EVENT') {
          const { targetClientId, message, kind } = envelope.payload;
          if (!targetClientId || targetClientId === ownClientId) {
            const dedupKey = `${kind}::${message}`;
            const now = Date.now();
            if (dedupKey === lastClientToastKey && now - lastClientToastAtMs < 500) {
              return;
            }
            lastClientToastKey = dedupKey;
            lastClientToastAtMs = now;
            set({ lastToast: envelope.payload });
            useToastStore.getState().showToast({
              title:
                kind === 'error'
                  ? 'Request rejected'
                  : message,
              ...(kind === 'error' ? { description: message } : {}),
              variant: kind === 'error' ? 'error' : kind === 'reserve' ? 'success' : 'info',
              durationMs: 2800,
            });
          }
        }
      }),
    ];

    try {
      await adapter.connect(cleanRoomId, clientId, 'client');
      const joinRequestEnvelope = () => ({
        type: 'JOIN_REQUEST' as const,
        payload: {
          roomId: cleanRoomId,
          clientId,
          nickname: nickname.trim() || 'Guest',
          ...(joinSecret ? { joinSecret } : {}),
          ...(joinPin ? { joinPin } : {}),
        },
        timestamp: Date.now(),
      });
      await adapter.send(joinRequestEnvelope());

      if (get().clientStatus === 'connecting') {
        const resendIfStillConnecting = () => {
          if (get().clientStatus === 'connecting' && clientAdapter === adapter) {
            void adapter.send(joinRequestEnvelope()).catch(() => {});
          }
        };

        clientJoinTimers = [
          setTimeout(resendIfStillConnecting, 2500),
          setTimeout(resendIfStillConnecting, 6000),
          setTimeout(() => {
            if (get().clientStatus === 'connecting' && clientAdapter === adapter) {
              clearClientJoinTimers();
              set({
                clientStatus: 'error',
                clientError:
                  'Host did not respond. Make sure the Host has started the room and check the Room ID.',
                connectionStatus: 'error',
                connectionError: 'Join request timed out waiting for Host.',
              });
            }
          }, 15000),
        ];
      }
    } catch (error) {
      clearClientJoinTimers();
      const message = error instanceof Error ? error.message : 'Unable to connect to room.';
      set({
        clientStatus: 'error',
        clientError: message,
        connectionStatus: 'error',
        connectionError: message,
      });
    }
  },

  leaveRoom: async () => {
    clearClientSessionCookie();
    cleanupClientListeners();
    if (clientAdapter) {
      await clientAdapter.disconnect().catch(() => {});
      clientAdapter = null;
    }
    set({
      clientStatus: 'idle',
      clientError: null,
      clientRole: 'guest',
      clientSessionToken: null,
      clientRoomId: null,
      remoteSnapshot: null,
      remoteCatalog: [],
      lastToast: null,
      connectionStatus: 'disconnected',
      connectionError: null,
    });
  },

  sendReserveSong: async (track, priority = 'normal') => {
    const { clientId, clientSessionToken } = get();
    if (!clientAdapter || !clientSessionToken) {
      return false;
    }
    try {
      await clientAdapter.send({
        type: 'RESERVE_SONG',
        payload: {
          clientId,
          sessionToken: clientSessionToken,
          track,
          priority,
        },
        timestamp: Date.now(),
      });
      return true;
    } catch {
      return false;
    }
  },

  sendCancelReservation: async (queueId) => {
    const { clientId, clientSessionToken } = get();
    if (!clientAdapter || !clientSessionToken) {
      return false;
    }
    try {
      await clientAdapter.send({
        type: 'CANCEL_RESERVATION',
        payload: {
          clientId,
          sessionToken: clientSessionToken,
          queueId,
        },
        timestamp: Date.now(),
      });
      return true;
    } catch {
      return false;
    }
  },

  sendRemoteCommand: async (command, value) => {
    const { clientId, clientSessionToken } = get();
    if (!clientAdapter || !clientSessionToken) {
      return false;
    }
    try {
      await clientAdapter.send({
        type: 'REMOTE_COMMAND',
        payload: {
          clientId,
          sessionToken: clientSessionToken,
          command,
          ...(value !== undefined ? { value } : {}),
        },
        timestamp: Date.now(),
      });
      return true;
    } catch {
      return false;
    }
  },

  clearLastToast: () => {
    set({ lastToast: null });
  },
}));
