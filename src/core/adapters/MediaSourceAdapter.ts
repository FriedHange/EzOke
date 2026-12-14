import type { MediaSourceType, Track } from '@/types/track';

export interface MediaSourceAdapter {
  readonly type: MediaSourceType;
  readonly supportsAudioDsp: boolean;
  load(track: Track): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  stop?(): void;
  seekTo(ms: number): void;
  setVolume(volume: number): void; // 0.0 - 1.0
  setPlaybackRate(rate: number): void; // 0.5 - 1.5
  getCurrentTimeMs(): number;
  getDurationMs(): number;
  onEnded(cb: () => void): () => void;
  onError(cb: (err: Error) => void): () => void;
  destroy(): void;
}
