import type { PlaybackStatus, QueueItem } from './queue';
import type { SessionSecurityConfig } from './settings';
import type { StageThemeConfig } from './theme';
import type { MediaSourceType } from './track';

export type ClientRole = 'guest' | 'cohost';

export interface TrackSummary {
  id: string;
  songCode: string;
  title: string;
  artist: string;
  durationMs: number;
  sourceType: MediaSourceType;
  thumbnailUrl?: string;
  youtubeVideoId?: string;
  remoteAudioUrl?: string;
  remoteProvider?: string;
}

export interface GuestSessionInfo {
  clientId: string;
  nickname: string;
  role: ClientRole;
  status: 'approved' | 'pending' | 'banned';
  joinedAt: number;
  lastActiveAt: number;
}

export interface JoinRequestPayload {
  roomId: string;
  clientId: string;
  nickname: string;
  joinSecret?: string;
  joinPin?: string;
}

export interface JoinResultPayload {
  clientId: string;
  status: 'approved' | 'pending' | 'rejected';
  sessionToken?: string;
  role?: ClientRole;
  reason?: string;
}

export interface ReserveSongPayload {
  clientId: string;
  sessionToken: string;
  track: TrackSummary;
  priority: 'normal' | 'first';
}

export interface CancelReservationPayload {
  clientId: string;
  sessionToken: string;
  queueId: string;
}

export type RemoteCommandType =
  | 'play'
  | 'pause'
  | 'toggle-play'
  | 'stop'
  | 'restart'
  | 'next'
  | 'seek'
  | 'volume'
  | 'key-shift'
  | 'tempo-rate'
  | 'guide-melody-toggle'
  | 'guide-vocal-level'
  | 'sync-offset'
  | 'cycle-theme'
  | 'cycle-bg'
  | 'trigger-score';

export interface RemoteCommandPayload {
  clientId: string;
  sessionToken: string;
  command: RemoteCommandType;
  value?: number | string | boolean;
}

export interface StateSnapshotPayload {
  roomId: string;
  isRoomLocked: boolean;
  hostOnline: boolean;
  nowPlaying: TrackSummary | null;
  playbackStatus: PlaybackStatus;
  currentTimeMs: number;
  durationMs: number;
  volume: number;
  syncOffsetMs: number;
  keyShift: number;
  tempoRate: number;
  guideMelodyEnabled: boolean;
  guideVocalLevel: number;
  theme: StageThemeConfig;
  queue: QueueItem[];
  guests: GuestSessionInfo[];
  security: SessionSecurityConfig;
}

export interface CatalogSyncPayload {
  tracks: TrackSummary[];
}

export interface ToastEventPayload {
  targetClientId?: string;
  message: string;
  kind: 'reserve' | 'info' | 'error';
}

export type SyncEnvelope =
  | { type: 'JOIN_REQUEST'; payload: JoinRequestPayload; timestamp: number }
  | { type: 'JOIN_RESULT'; payload: JoinResultPayload; timestamp: number }
  | { type: 'RESERVE_SONG'; payload: ReserveSongPayload; timestamp: number }
  | { type: 'CANCEL_RESERVATION'; payload: CancelReservationPayload; timestamp: number }
  | { type: 'REMOTE_COMMAND'; payload: RemoteCommandPayload; timestamp: number }
  | { type: 'STATE_SNAPSHOT'; payload: StateSnapshotPayload; timestamp: number }
  | { type: 'CATALOG_SYNC'; payload: CatalogSyncPayload; timestamp: number }
  | { type: 'TOAST_EVENT'; payload: ToastEventPayload; timestamp: number };
