import { AudioPipeline, type AudioPipelineState } from '@/core/audio/AudioPipeline';
import { wakeLockManager, type WakeLockManager } from '@/core/platform/wakeLock';
import { resolveNativeMediaSrc } from '@/core/storage/nativeFileBridge';
import { storageRepository } from '@/core/storage/StorageRepository';
import type { LyricsDocument } from '@/types/lyrics';
import type { AudioFxSettings } from '@/types/settings';
import type { MediaSourceType, Track } from '@/types/track';
import { LocalMediaAdapter, type BlobResolver, type NativeSrcConverter } from './LocalMediaAdapter';
import type { MediaSourceAdapter } from './MediaSourceAdapter';
import { MidiKaraokeAdapter } from './MidiKaraokeAdapter';
import { RemoteAudioAdapter } from './RemoteAudioAdapter';
import { YouTubeMediaAdapter } from './YouTubeMediaAdapter';

const DEFAULT_AUDIO_FX: AudioFxSettings = {
  musicGain: 1.0,
  micEnabled: false,
  micGain: 1.0,
  reverbEnabled: false,
  reverbMix: 0.2,
};

export class PlaybackController {
  private readonly adapters = new Map<MediaSourceType, MediaSourceAdapter>();
  private readonly localAdapter: LocalMediaAdapter;
  private readonly midiAdapter: MidiKaraokeAdapter;
  private readonly remoteAudioAdapter: RemoteAudioAdapter;
  private readonly youtubeAdapter: YouTubeMediaAdapter | null;
  private readonly audioPipeline: AudioPipeline;
  private readonly wakeLock: WakeLockManager;
  private activeAdapter: MediaSourceAdapter | null = null;
  private activeAdapterUnsubscribers: Array<() => void> = [];

  private volume = 1;
  private playbackRate = 1;
  private loadSequence = 0;
  private audioFxSettings: AudioFxSettings = { ...DEFAULT_AUDIO_FX };

  private readonly endedListeners = new Set<() => void>();
  private readonly errorListeners = new Set<(err: Error) => void>();

  constructor(options?: {
    localAdapter?: LocalMediaAdapter;
    midiAdapter?: MidiKaraokeAdapter;
    remoteAudioAdapter?: RemoteAudioAdapter;
    youtubeAdapter?: YouTubeMediaAdapter;
    audioPipeline?: AudioPipeline;
    wakeLock?: WakeLockManager;
  }) {
    this.localAdapter = options?.localAdapter ?? new LocalMediaAdapter();
    this.midiAdapter = options?.midiAdapter ?? new MidiKaraokeAdapter();
    this.remoteAudioAdapter = options?.remoteAudioAdapter ?? new RemoteAudioAdapter();
    this.youtubeAdapter = options?.youtubeAdapter ?? new YouTubeMediaAdapter();
    this.audioPipeline = options?.audioPipeline ?? new AudioPipeline();
    this.wakeLock = options?.wakeLock ?? wakeLockManager;

    this.adapters.set('local-audio', this.localAdapter);
    this.adapters.set('local-video', this.localAdapter);
    this.adapters.set('local-midi-kar', this.midiAdapter);
    this.adapters.set('remote-audio', this.remoteAudioAdapter);
    this.adapters.set('youtube-pip', this.youtubeAdapter);
    this.adapters.set('youtube-video', this.youtubeAdapter);
  }

  registerAdapter(sourceType: MediaSourceType, adapter: MediaSourceAdapter): void {
    this.adapters.set(sourceType, adapter);
  }

  setBlobResolver(resolver: BlobResolver | null): void {
    this.localAdapter.setBlobResolver(resolver);
    this.midiAdapter.setBlobResolver(resolver);
  }

  setGuideVocalResolver(resolver: BlobResolver | null): void {
    this.localAdapter.setGuideVocalResolver(resolver);
  }

  setNativeSrcConverter(converter: NativeSrcConverter | null): void {
    this.localAdapter.setNativeSrcConverter(converter);
  }

  registerLocalBlob(trackId: string, blob: Blob): void {
    this.localAdapter.registerBlob(trackId, blob);
    this.midiAdapter.registerBlob(trackId, blob);
  }

  unregisterLocalBlob(trackId: string): void {
    this.localAdapter.unregisterBlob(trackId);
    this.midiAdapter.unregisterBlob(trackId);
  }

  registerGuideVocalBlob(trackId: string, blob: Blob): void {
    this.localAdapter.registerGuideVocalBlob(trackId, blob);
  }

  attachVideoContainer(container: HTMLElement | null): void {
    this.localAdapter.attachVideoContainer(container);
  }

  attachYouTubeContainer(container: HTMLElement | null): void {
    this.youtubeAdapter?.attachContainer(container);
  }

  getActiveAdapter(): MediaSourceAdapter | null {
    return this.activeAdapter;
  }

  supportsAudioDsp(): boolean {
    return this.activeAdapter?.supportsAudioDsp ?? false;
  }

  getLocalMediaElement(): HTMLMediaElement | null {
    if (!this.activeAdapter?.supportsAudioDsp) {
      return null;
    }
    if (this.activeAdapter === this.remoteAudioAdapter) {
      return this.remoteAudioAdapter.getMediaElement();
    }
    return this.localAdapter.getMediaElement();
  }

  getExtractedMidiLyrics(): LyricsDocument | null {
    return this.midiAdapter.getExtractedLyrics();
  }

  setKeyShift(semitones: number): void {
    this.midiAdapter.setKeyShift(semitones);
  }

  setTempoRate(rate: number): void {
    this.playbackRate = Math.min(1.5, Math.max(0.5, rate));
    this.midiAdapter.setTempoRate(this.playbackRate);
    if (this.activeAdapter && this.activeAdapter !== this.midiAdapter) {
      this.activeAdapter.setPlaybackRate(this.playbackRate);
    }
  }

  setGuideMelodyEnabled(enabled: boolean): void {
    this.midiAdapter.setGuideMelodyEnabled(enabled);
  }

  setGuideVocalLevel(level: number): void {
    this.localAdapter.setGuideVocalLevel(level);
  }

  getAudioPipelineState(): AudioPipelineState {
    return this.audioPipeline.getState();
  }

  getAudioFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    return this.audioPipeline.getFrequencyData(target);
  }

  async applyAudioFx(settings: AudioFxSettings): Promise<void> {
    this.audioFxSettings = { ...settings };

    if (!this.supportsAudioDsp()) {
      this.audioPipeline.detach();
      return;
    }

    const element = this.getLocalMediaElement();
    if (!element) {
      return;
    }

    if (!this.audioPipeline.getState().isAttached) {
      await this.audioPipeline.attachLocalElement(element, this.audioFxSettings);
    } else {
      await this.audioPipeline.applySettings(this.audioFxSettings);
    }
  }

  async setMicEnabled(enabled: boolean): Promise<void> {
    await this.applyAudioFx({ ...this.audioFxSettings, micEnabled: enabled });
  }

  async load(track: Track): Promise<void> {
    const adapter = this.adapters.get(track.sourceType);
    if (!adapter) {
      throw new Error(`No media adapter registered for sourceType "${track.sourceType}".`);
    }

    const seq = ++this.loadSequence;

    if (!adapter.supportsAudioDsp) {
      this.audioPipeline.detach();
    }

    if (this.activeAdapter && this.activeAdapter !== adapter) {
      this.clearAdapterSubscriptions();
      this.activeAdapter.pause();
      this.activeAdapter.destroy();
    } else if (!this.activeAdapter || this.activeAdapterUnsubscribers.length === 0) {
      this.clearAdapterSubscriptions();
    }

    this.activeAdapter = adapter;

    if (this.activeAdapterUnsubscribers.length === 0) {
      this.activeAdapterUnsubscribers = [
        adapter.onEnded(() => {
          void this.wakeLock.release();
          for (const listener of this.endedListeners) {
            listener();
          }
        }),
        adapter.onError((err) => {
          void this.wakeLock.release();
          for (const listener of this.errorListeners) {
            listener(err);
          }
        }),
      ];
    }

    adapter.setVolume(this.volume);
    adapter.setPlaybackRate(this.playbackRate);

    await adapter.load(track);
    if (seq !== this.loadSequence) {
      return;
    }

    if (adapter.supportsAudioDsp) {
      await this.audioPipeline.attachLocalElement(
        this.getLocalMediaElement(),
        this.audioFxSettings,
      );
    } else {
      this.audioPipeline.detach();
    }
  }

  async play(): Promise<void> {
    if (!this.activeAdapter) {
      throw new Error('No active track loaded.');
    }
    if (this.supportsAudioDsp()) {
      await this.audioPipeline.resume();
    }
    await this.activeAdapter.play();
    void this.wakeLock.acquire();
  }

  pause(): void {
    this.activeAdapter?.pause();
    this.audioPipeline.suspend();
    void this.wakeLock.release();
  }

  unload(): void {
    this.loadSequence++;
    const current = this.activeAdapter;
    this.clearAdapterSubscriptions();
    this.activeAdapter = null;

    if (current) {
      if (typeof current.stop === 'function') {
        current.stop();
      } else {
        current.pause();
        current.seekTo(0);
      }
    }

    this.localAdapter.stop();
    this.remoteAudioAdapter.stop();
    this.midiAdapter.stop();
    this.youtubeAdapter?.stop();

    void this.wakeLock.release();
    this.audioPipeline.detach();
  }

  seekTo(ms: number): void {
    this.activeAdapter?.seekTo(ms);
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.activeAdapter?.setVolume(this.volume);
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = Math.min(1.5, Math.max(0.5, rate));
    this.activeAdapter?.setPlaybackRate(this.playbackRate);
  }

  getCurrentTimeMs(): number {
    return this.activeAdapter?.getCurrentTimeMs() ?? 0;
  }

  getDurationMs(): number {
    return this.activeAdapter?.getDurationMs() ?? 0;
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
    this.loadSequence++;
    this.clearAdapterSubscriptions();
    void this.wakeLock.release();
    this.audioPipeline.destroy();
    this.activeAdapter?.destroy();
    this.activeAdapter = null;
    this.endedListeners.clear();
    this.errorListeners.clear();
  }

  private clearAdapterSubscriptions(): void {
    for (const unsub of this.activeAdapterUnsubscribers) {
      unsub();
    }
    this.activeAdapterUnsubscribers = [];
  }
}

export const playbackController = new PlaybackController({
  localAdapter: new LocalMediaAdapter({
    blobResolver: (trackId) => storageRepository.getMediaBlob(trackId),
    guideVocalResolver: (key) => storageRepository.getGuideVocalBlob(key),
    nativeSrcConverter: resolveNativeMediaSrc,
  }),
  midiAdapter: new MidiKaraokeAdapter({
    blobResolver: (trackId) => storageRepository.getMediaBlob(trackId),
  }),
});
