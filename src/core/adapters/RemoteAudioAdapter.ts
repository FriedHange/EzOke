import type { MediaSourceType, Track } from '@/types/track';
import type { MediaSourceAdapter } from './MediaSourceAdapter';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class RemoteAudioAdapter implements MediaSourceAdapter {
  readonly type: MediaSourceType = 'remote-audio';
  readonly supportsAudioDsp = true;

  private audioElement: HTMLAudioElement | null = null;
  private elementCleanup: (() => void) | null = null;
  private volume = 1;
  private playbackRate = 1;
  private loadGeneration = 0;

  private readonly endedListeners = new Set<() => void>();
  private readonly errorListeners = new Set<(err: Error) => void>();

  getMediaElement(): HTMLMediaElement | null {
    return this.audioElement;
  }

  async load(track: Track): Promise<void> {
    if (track.sourceType !== 'remote-audio' || !track.remoteAudioUrl) {
      throw new Error('RemoteAudioAdapter requires a remote-audio track with remoteAudioUrl.');
    }

    const generation = ++this.loadGeneration;
    this.cleanupElement();

    const element = document.createElement('audio');
    element.preload = 'metadata';
    element.crossOrigin = 'anonymous';
    element.volume = this.volume;
    element.playbackRate = this.playbackRate;
    this.audioElement = element;

    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        element.removeEventListener('loadedmetadata', onLoadedMetadata);
        element.removeEventListener('error', onError);
      };

      const onLoadedMetadata = () => {
        cleanup();
        resolve();
      };

      const onError = () => {
        cleanup();
        if (generation !== this.loadGeneration) {
          resolve();
          return;
        }
        const detail = element.error?.message || 'Unable to stream remote audio track.';
        reject(new Error(detail));
      };

      element.addEventListener('loadedmetadata', onLoadedMetadata);
      element.addEventListener('error', onError);
      element.src = track.remoteAudioUrl!;

      if (element.readyState >= 1) {
        cleanup();
        resolve();
      }
    });

    if (generation !== this.loadGeneration) {
      return;
    }

    const handleEnded = () => {
      for (const listener of this.endedListeners) {
        listener();
      }
    };

    const handleError = () => {
      const error = new Error(element.error?.message || 'Remote audio playback failed.');
      for (const listener of this.errorListeners) {
        listener(error);
      }
    };

    element.addEventListener('ended', handleEnded);
    element.addEventListener('error', handleError);
    this.elementCleanup = () => {
      element.removeEventListener('ended', handleEnded);
      element.removeEventListener('error', handleError);
    };
  }

  async play(): Promise<void> {
    if (!this.audioElement) {
      throw new Error('No remote audio loaded.');
    }
    await this.audioElement.play();
  }

  pause(): void {
    this.audioElement?.pause();
  }

  stop(): void {
    this.loadGeneration++;
    this.cleanupElement();
  }

  seekTo(ms: number): void {
    if (!this.audioElement) {
      return;
    }
    const durationMs = this.getDurationMs();
    const maxMs = durationMs > 0 ? durationMs : Number.POSITIVE_INFINITY;
    this.audioElement.currentTime = clamp(ms, 0, maxMs) / 1000;
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.audioElement) {
      this.audioElement.volume = this.volume;
    }
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = clamp(rate, 0.5, 1.5);
    if (this.audioElement) {
      this.audioElement.playbackRate = this.playbackRate;
    }
  }

  getCurrentTimeMs(): number {
    if (!this.audioElement) {
      return 0;
    }
    const current = this.audioElement.currentTime;
    return Number.isFinite(current) ? Math.max(0, current * 1000) : 0;
  }

  getDurationMs(): number {
    if (!this.audioElement) {
      return 0;
    }
    const duration = this.audioElement.duration;
    return Number.isFinite(duration) ? Math.max(0, duration * 1000) : 0;
  }

  onEnded(cb: () => void): () => void {
    this.endedListeners.add(cb);
    return () => {
      this.endedListeners.delete(cb);
    };
  }

  onError(cb: (err: Error) => void): () => void {
    this.errorListeners.add(cb);
    return () => {
      this.errorListeners.delete(cb);
    };
  }

  destroy(): void {
    this.loadGeneration++;
    this.cleanupElement();
    this.endedListeners.clear();
    this.errorListeners.clear();
  }

  private cleanupElement(): void {
    if (this.elementCleanup) {
      this.elementCleanup();
      this.elementCleanup = null;
    }

    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.removeAttribute('src');
      this.audioElement.load();
      this.audioElement = null;
    }
  }
}
