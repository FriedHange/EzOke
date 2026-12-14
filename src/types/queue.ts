import type { Track } from './track';

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';

export interface QueueItem {
  queueId: string; // Unique per queue entry (allows duplicate songs)
  track: Track;
  addedBy?: string; // Optional singer name in Party Mode
  addedByClientId?: string; // Authoritative guest clientId for self-cancel & limits
  addedAt: number;
}
