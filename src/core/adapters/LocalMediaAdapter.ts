import type { MediaSourceType, Track } from '@/types/track';
import type { MediaSourceAdapter } from './MediaSourceAdapter';

export type BlobResolver = (trackId: string) => Promise<Blob | null>;
export type NativeSrcConverter = (uri: string) => string;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class LocalMediaAdapter implements MediaSourceAdapter {
  readonly supportsAudioDsp = true;

  private currentType: 'local-audio' | 'local-video' = 'local-audio';
  private mediaElement: HTMLMediaElement | null = null;
  private guideVocalElement: HTMLAudioElement | null = null;
  private videoContainer: HTMLElement | null = null;
  private activeObjectUrl: string | null = null;
  private activeGuideVocalUrl: string | null = null;
  private volume = 1;
  private playbackRate = 1;
  private guideVocalLevel = 0;
  private loadGeneration = 0;

  private readonly inMemoryBlobs = new Map<string, Blob>();
  private readonly inMemoryGuideVocalBlobs = new Map<string, Blob>();
  private blobResolver: BlobResolver | null = null;
  private guideVocalResolver: BlobResolver | null = null;
  private nativeSrcConverter: NativeSrcConverter | null = null;

  private readonly endedListeners = new Set<() => void>();
  private readonly errorListeners = new Set<(err: Error) => void>();
  private elementCleanup: (() => void) | null = null;

  constructor(options?: {
    blobResolver?: BlobResolver;
    guideVocalResolver?: BlobResolver;
    nativeSrcConverter?: NativeSrcConverter;
  }) {
    this.blobResolver = options?.blobResolver ?? null;
    this.guideVocalResolver = options?.guideVocalResolver ?? null;
    this.nativeSrcConverter = options?.nativeSrcConverter ?? null;
  }

  get type(): MediaSourceType {
    return this.currentType;
  }

  setBlobResolver(resolver: BlobResolver | null): void {
    this.blobResolver = resolver;
  }

  setGuideVocalResolver(resolver: BlobResolver | null): void {
    this.guideVocalResolver = resolver;
  }

  setNativeSrcConverter(converter: NativeSrcConverter | null): void {
    this.nativeSrcConverter = converter;
  }

  registerBlob(trackId: string, blob: Blob): void {
    this.inMemoryBlobs.set(trackId, blob);
  }

  unregisterBlob(trackId: string): void {
    this.inMemoryBlobs.delete(trackId);
    this.inMemoryGuideVocalBlobs.delete(trackId);
  }

  registerGuideVocalBlob(trackId: string, blob: Blob): void {
    this.inMemoryGuideVocalBlobs.set(trackId, blob);
  }

  getMediaElement(): HTMLMediaElement | null {
    return this.mediaElement;
  }

  attachVideoContainer(container: HTMLElement | null): void {
    this.videoContainer = container;
    if (!(this.mediaElement instanceof HTMLVideoElement)) {
      return;
    }

    if (container) {
      if (this.mediaElement.parentNode !== container) {
        container.appendChild(this.mediaElement);
      }
    } else if (this.mediaElement.parentNode) {
      this.mediaElement.parentNode.removeChild(this.mediaElement);
    }
  }

  async load(track: Track): Promise<void> {
    if (track.sourceType !== 'local-audio' && track.sourceType !== 'local-video') {
      throw new Error(`LocalMediaAdapter cannot load track sourceType "${track.sourceType}".`);
    }

    const generation = ++this.loadGeneration;
    this.cleanupMediaElement();
    this.currentType = track.sourceType;

    const srcUrl = await this.resolveMediaUrl(track, generation);
    if (generation !== this.loadGeneration) {
      return;
    }

    const element =
      track.sourceType === 'local-video'
        ? document.createElement('video')
        : document.createElement('audio');

    element.preload = 'metadata';
    element.crossOrigin = 'anonymous';
    element.volume = this.volume;
    element.playbackRate = this.playbackRate;

    if (element instanceof HTMLVideoElement) {
      element.playsInline = true;
      element.className = 'h-full w-full object-contain';
      if (this.videoContainer) {
        this.videoContainer.appendChild(element);
      }
    }

    this.mediaElement = element;

    await this.loadElementMetadata(element, srcUrl, generation);
    if (generation !== this.loadGeneration) {
      return;
    }

    await this.loadGuideVocalIfPresent(track, generation);
    if (generation !== this.loadGeneration) {
      return;
    }

    const handleEnded = () => {
      this.guideVocalElement?.pause();
      for (const listener of this.endedListeners) {
        listener();
      }
    };

    const handleError = () => {
      const mediaErrorMessage = element.error?.message || 'Local media playback error.';
      const error = new Error(mediaErrorMessage);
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
    if (!this.mediaElement) {
      throw new Error('No local media loaded.');
    }
    await this.mediaElement.play();
    if (this.guideVocalElement) {
      if (Math.abs(this.guideVocalElement.currentTime - this.mediaElement.currentTime) > 0.08) {
        this.guideVocalElement.currentTime = this.mediaElement.currentTime;
      }
      await this.guideVocalElement.play().catch(() => {});
    }
  }

  pause(): void {
    this.mediaElement?.pause();
    this.guideVocalElement?.pause();
  }

  stop(): void {
    this.loadGeneration++;
    this.cleanupMediaElement();
  }

  seekTo(ms: number): void {
    if (!this.mediaElement) {
      return;
    }
    const durationMs = this.getDurationMs();
    const maxMs = durationMs > 0 ? durationMs : Number.POSITIVE_INFINITY;
    const clampedMs = clamp(ms, 0, maxMs);
    const targetSec = clampedMs / 1000;
    this.mediaElement.currentTime = targetSec;
    if (this.guideVocalElement) {
      this.guideVocalElement.currentTime = targetSec;
    }
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.mediaElement) {
      this.mediaElement.volume = this.volume;
    }
    if (this.guideVocalElement) {
      this.guideVocalElement.volume = clamp(this.volume * this.guideVocalLevel, 0, 1);
    }
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = clamp(rate, 0.5, 1.5);
    if (this.mediaElement) {
      this.mediaElement.playbackRate = this.playbackRate;
    }
    if (this.guideVocalElement) {
      this.guideVocalElement.playbackRate = this.playbackRate;
    }
  }

  setGuideVocalLevel(level: number): void {
    this.guideVocalLevel = clamp(level, 0, 1);
    if (this.guideVocalElement) {
      this.guideVocalElement.volume = clamp(this.volume * this.guideVocalLevel, 0, 1);
    }
  }

  getGuideVocalLevel(): number {
    return this.guideVocalLevel;
  }

  getCurrentTimeMs(): number {
    if (!this.mediaElement) {
      return 0;
    }
    const current = this.mediaElement.currentTime;
    return Number.isFinite(current) ? Math.max(0, current * 1000) : 0;
  }

  getDurationMs(): number {
    if (!this.mediaElement) {
      return 0;
    }
    const duration = this.mediaElement.duration;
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
    this.cleanupMediaElement();
    this.endedListeners.clear();
    this.errorListeners.clear();
  }

  private async resolveMediaUrl(track: Track, generation: number): Promise<string> {
    const inMemoryBlob = this.inMemoryBlobs.get(track.id) ?? null;
    const blob =
      inMemoryBlob ?? (this.blobResolver ? await this.blobResolver(track.id) : null);

    if (generation !== this.loadGeneration) {
      return '';
    }

    if (blob) {
      const objectUrl = URL.createObjectURL(blob);
      this.activeObjectUrl = objectUrl;
      return objectUrl;
    }

    if (track.localFileUri) {
      return this.nativeSrcConverter
        ? this.nativeSrcConverter(track.localFileUri)
        : track.localFileUri;
    }

    throw new Error(`No media blob or local file URI available for "${track.title}".`);
  }

  private async loadGuideVocalIfPresent(track: Track, generation: number): Promise<void> {
    const inMemory = this.inMemoryGuideVocalBlobs.get(track.id) ?? null;
    const key = track.guideVocalBlobKey;
    const guideBlob =
      inMemory ?? (key && this.guideVocalResolver ? await this.guideVocalResolver(key) : null);

    if (generation !== this.loadGeneration || !guideBlob) {
      return;
    }

    const url = URL.createObjectURL(guideBlob);
    this.activeGuideVocalUrl = url;

    const guideAudio = document.createElement('audio');
    guideAudio.preload = 'metadata';
    guideAudio.crossOrigin = 'anonymous';
    guideAudio.volume = clamp(this.volume * this.guideVocalLevel, 0, 1);
    guideAudio.playbackRate = this.playbackRate;
    this.guideVocalElement = guideAudio;

    try {
      await this.loadElementMetadata(guideAudio, url, generation);
    } catch {
      // Non-fatal: continue playing the primary -1 instrumental track if guide stem fails.
      this.cleanupGuideVocalElement();
    }
  }

  private loadElementMetadata(
    element: HTMLMediaElement,
    srcUrl: string,
    generation: number,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        element.removeEventListener('loadedmetadata', onLoadedMetadata);
        element.removeEventListener('error', onLoadError);
      };

      const onLoadedMetadata = () => {
        cleanup();
        resolve();
      };

      const onLoadError = () => {
        cleanup();
        if (generation !== this.loadGeneration) {
          resolve();
          return;
        }
        const message = element.error?.message || 'Failed to load local media file.';
        reject(new Error(message));
      };

      element.addEventListener('loadedmetadata', onLoadedMetadata);
      element.addEventListener('error', onLoadError);
      element.src = srcUrl;

      if (element.readyState >= 1) {
        cleanup();
        resolve();
      }
    });
  }

  private cleanupGuideVocalElement(): void {
    if (this.guideVocalElement) {
      this.guideVocalElement.pause();
      this.guideVocalElement.removeAttribute('src');
      this.guideVocalElement.load();
      this.guideVocalElement = null;
    }

    if (this.activeGuideVocalUrl) {
      URL.revokeObjectURL(this.activeGuideVocalUrl);
      this.activeGuideVocalUrl = null;
    }
  }

  private cleanupMediaElement(): void {
    if (this.elementCleanup) {
      this.elementCleanup();
      this.elementCleanup = null;
    }

    if (this.mediaElement) {
      this.mediaElement.pause();
      this.mediaElement.removeAttribute('src');
      this.mediaElement.load();
      if (this.mediaElement.parentNode) {
        this.mediaElement.parentNode.removeChild(this.mediaElement);
      }
      this.mediaElement = null;
    }

    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }

    this.cleanupGuideVocalElement();
  }
}
