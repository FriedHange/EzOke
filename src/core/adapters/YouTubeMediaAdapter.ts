import { isYouTubeSource, type MediaSourceType, type Track } from '@/types/track';
import type { MediaSourceAdapter } from './MediaSourceAdapter';
import { loadYouTubeIframeApi, type YTNamespace, type YTPlayer } from './youtubeLoader';

const MAX_INTERPOLATION_EXTRAPOLATION_MS = 400;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function nowPerfMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class YouTubePlayerError extends Error {
  readonly code: number;
  readonly isEmbedBlocked: boolean;

  constructor(code: number, message: string) {
    super(message);
    this.name = 'YouTubePlayerError';
    this.code = code;
    this.isEmbedBlocked = code === 101 || code === 150;
  }
}

export function mapYouTubeError(code: number): YouTubePlayerError {
  switch (code) {
    case 101:
    case 150:
      return new YouTubePlayerError(
        code,
        `This YouTube video cannot be embedded (error ${code}). Try another version or skip to the next track.`,
      );
    case 100:
      return new YouTubePlayerError(
        code,
        'This YouTube video was removed or marked private (error 100).',
      );
    case 2:
      return new YouTubePlayerError(code, 'Invalid YouTube video ID (error 2).');
    case 5:
      return new YouTubePlayerError(
        code,
        'YouTube HTML5 player encountered a playback error (error 5).',
      );
    default:
      return new YouTubePlayerError(code, `YouTube player error (${code}).`);
  }
}

export type YouTubeApiLoader = () => Promise<YTNamespace>;

export class YouTubeMediaAdapter implements MediaSourceAdapter {
  readonly supportsAudioDsp = false;

  private currentType: 'youtube-pip' | 'youtube-video' = 'youtube-video';
  private readonly apiLoader: YouTubeApiLoader;
  private container: HTMLElement | null = null;
  private hostElement: HTMLElement | null = null;
  private player: YTPlayer | null = null;
  private ytNamespace: YTNamespace | null = null;
  private currentTrack: Track | null = null;
  private isPlayerReady = false;
  private isPlaying = false;
  private lastYtTimeMs = 0;
  private lastYtSamplePerfMs = 0;
  private volume = 1;
  private playbackRate = 1;
  private loadGeneration = 0;
  private playerEpoch = 0;

  private containerReadyPromise: Promise<HTMLElement | null> | null = null;
  private containerReadyResolve: ((el: HTMLElement | null) => void) | null = null;
  private initialLoadReject: ((err: Error) => void) | null = null;

  private readonly endedListeners = new Set<() => void>();
  private readonly errorListeners = new Set<(err: Error) => void>();

  constructor(options?: { apiLoader?: YouTubeApiLoader }) {
    this.apiLoader = options?.apiLoader ?? loadYouTubeIframeApi;
  }

  get type(): MediaSourceType {
    return this.currentType;
  }

  private resetClockAnchor(timeMs = 0): void {
    this.lastYtTimeMs = Math.max(0, timeMs);
    this.lastYtSamplePerfMs = nowPerfMs();
  }

  attachContainer(container: HTMLElement | null): void {
    const previousContainer = this.container;
    this.container = container;

    if (container && this.containerReadyResolve) {
      const resolve = this.containerReadyResolve;
      this.containerReadyResolve = null;
      this.containerReadyPromise = null;
      resolve(container);
      return;
    }

    if (!container) {
      this.pause();
      return;
    }

    if (
      this.currentTrack &&
      previousContainer !== container &&
      this.hostElement &&
      this.hostElement.parentNode !== container
    ) {
      const resumeMs = this.getCurrentTimeMs();
      void this.mountPlayerInContainer(this.currentTrack, container, this.loadGeneration, resumeMs);
    }
  }

  async load(track: Track): Promise<void> {
    if (!isYouTubeSource(track.sourceType) || !track.youtubeVideoId) {
      throw new Error(
        'YouTubeMediaAdapter requires a youtube-pip or youtube-video track with youtubeVideoId.',
      );
    }

    const generation = ++this.loadGeneration;
    this.currentType = track.sourceType === 'youtube-pip' ? 'youtube-pip' : 'youtube-video';
    this.currentTrack = track;
    this.isPlaying = false;
    this.resetClockAnchor(0);

    // Reuse existing mounted YT.Player via loadVideoById() when still connected.
    if (this.player && this.isPlayerReady && this.hostElement?.isConnected) {
      this.player.loadVideoById(track.youtubeVideoId);
      this.player.setVolume(Math.round(this.volume * 100));
      this.player.setPlaybackRate(this.playbackRate);
      return;
    }

    this.teardownPlayer();

    const targetContainer = await this.waitForContainer();
    if (generation !== this.loadGeneration || !targetContainer) {
      return;
    }

    await this.mountPlayerInContainer(track, targetContainer, generation);
  }

  async play(): Promise<void> {
    if (!this.player || !this.isPlayerReady) {
      return;
    }
    this.player.playVideo();
    this.isPlaying = true;
    this.resetClockAnchor(this.readRawYouTubeTimeMs());
  }

  pause(): void {
    if (!this.player || !this.isPlayerReady) {
      return;
    }
    this.isPlaying = false;
    this.resetClockAnchor(this.readRawYouTubeTimeMs());
    this.player.pauseVideo();
  }

  stop(): void {
    this.loadGeneration++;
    this.isPlaying = false;
    this.currentTrack = null;
    if (this.containerReadyResolve) {
      const resolve = this.containerReadyResolve;
      this.containerReadyResolve = null;
      this.containerReadyPromise = null;
      resolve(null);
    }
    this.initialLoadReject = null;
    if (this.player && this.isPlayerReady) {
      try {
        if (typeof this.player.stopVideo === 'function') {
          this.player.stopVideo();
        } else {
          this.player.pauseVideo();
        }
      } catch {
        // Ignore player stop errors if iframe was detached.
      }
    }
    this.teardownPlayer();
  }

  seekTo(ms: number): void {
    if (!this.player || !this.isPlayerReady) {
      return;
    }
    const clampedMs = Math.max(0, ms);
    this.resetClockAnchor(clampedMs);
    this.player.seekTo(clampedMs / 1000, true);
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.player && this.isPlayerReady) {
      this.player.setVolume(Math.round(this.volume * 100));
    }
  }

  setPlaybackRate(rate: number): void {
    if (this.isPlaying) {
      this.resetClockAnchor(this.getCurrentTimeMs());
    }
    this.playbackRate = clamp(rate, 0.5, 1.5);
    if (this.player && this.isPlayerReady) {
      this.player.setPlaybackRate(this.playbackRate);
    }
  }

  /**
   * Returns smoothly interpolated playback time in milliseconds.
   * YouTube's IFrame postMessage bridge only updates getCurrentTime() ~4x/sec (~250ms steps);
   * interpolating monotonically with performance.now() between ticks eliminates lyric lag.
   */
  getCurrentTimeMs(): number {
    if (!this.player || !this.isPlayerReady) {
      return 0;
    }
    const rawMs = this.readRawYouTubeTimeMs();
    const now = nowPerfMs();

    if (!this.isPlaying) {
      this.lastYtTimeMs = rawMs;
      this.lastYtSamplePerfMs = now;
      return rawMs;
    }

    if (Math.abs(rawMs - this.lastYtTimeMs) > 1) {
      this.lastYtTimeMs = rawMs;
      this.lastYtSamplePerfMs = now;
      return rawMs;
    }

    const elapsedMs = Math.max(0, now - this.lastYtSamplePerfMs) * this.playbackRate;
    const interpolated = this.lastYtTimeMs + Math.min(MAX_INTERPOLATION_EXTRAPOLATION_MS, elapsedMs);
    const durationMs = this.getDurationMs();
    return durationMs > 0 ? Math.min(durationMs, interpolated) : interpolated;
  }

  getDurationMs(): number {
    if (this.player && this.isPlayerReady) {
      const seconds = this.player.getDuration();
      if (Number.isFinite(seconds) && seconds > 0) {
        return seconds * 1000;
      }
    }
    return this.currentTrack?.durationMs ?? 0;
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
    this.currentTrack = null;
    this.isPlaying = false;
    this.resetClockAnchor(0);
    if (this.containerReadyResolve) {
      const resolve = this.containerReadyResolve;
      this.containerReadyResolve = null;
      this.containerReadyPromise = null;
      resolve(null);
    }
    if (this.initialLoadReject) {
      this.initialLoadReject = null;
    }
    this.teardownPlayer();
    this.endedListeners.clear();
    this.errorListeners.clear();
  }

  private readRawYouTubeTimeMs(): number {
    if (!this.player || !this.isPlayerReady) {
      return 0;
    }
    const seconds = this.player.getCurrentTime();
    return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : 0;
  }

  private waitForContainer(): Promise<HTMLElement | null> {
    if (this.container) {
      return Promise.resolve(this.container);
    }
    if (!this.containerReadyPromise) {
      this.containerReadyPromise = new Promise<HTMLElement | null>((resolve) => {
        this.containerReadyResolve = resolve;
      });
    }
    return this.containerReadyPromise;
  }

  private async mountPlayerInContainer(
    track: Track,
    container: HTMLElement,
    generation: number,
    resumeMs = 0,
  ): Promise<void> {
    const YT = this.ytNamespace ?? (await this.apiLoader());
    this.ytNamespace = YT;
    if (generation !== this.loadGeneration) {
      return;
    }

    this.teardownPlayer();
    const epoch = ++this.playerEpoch;

    const host = document.createElement('div');
    host.className = 'h-full w-full';
    container.replaceChildren(host);
    this.hostElement = host;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      this.initialLoadReject = (err: Error) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      const player = new YT.Player(host, {
        videoId: track.youtubeVideoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          controls: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
        },
        events: {
          onReady: () => {
            if (generation !== this.loadGeneration) {
              return;
            }
            this.isPlayerReady = true;
            this.initialLoadReject = null;
            player.setVolume(Math.round(this.volume * 100));
            player.setPlaybackRate(this.playbackRate);
            if (resumeMs > 0) {
              player.seekTo(resumeMs / 1000, true);
              this.resetClockAnchor(resumeMs);
            } else {
              this.resetClockAnchor(this.readRawYouTubeTimeMs());
            }
            if (!settled) {
              settled = true;
              resolve();
            }
          },
          onStateChange: (event) => {
            if (epoch !== this.playerEpoch) {
              return;
            }
            this.isPlaying = event.data === YT.PlayerState.PLAYING;
            this.resetClockAnchor(this.readRawYouTubeTimeMs());
            if (event.data === YT.PlayerState.ENDED) {
              for (const listener of this.endedListeners) {
                listener();
              }
            }
          },
          onError: (event) => {
            if (epoch !== this.playerEpoch) {
              return;
            }
            this.isPlaying = false;
            const mapped = mapYouTubeError(event.data);
            if (!settled) {
              settled = true;
              this.initialLoadReject = null;
              reject(mapped);
            } else {
              for (const listener of this.errorListeners) {
                listener(mapped);
              }
            }
          },
        },
      });

      this.player = player;
    });
  }

  private teardownPlayer(): void {
    this.playerEpoch++;
    this.isPlayerReady = false;
    this.isPlaying = false;
    this.resetClockAnchor(0);
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // Ignore teardown errors when iframe DOM was already removed.
      }
      this.player = null;
    }
    if (this.hostElement) {
      this.hostElement.parentNode?.removeChild(this.hostElement);
      this.hostElement = null;
    }
  }
}
