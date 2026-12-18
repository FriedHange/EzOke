import { create } from 'zustand';
import { useToastStore } from '@/components/toastStore';
import { playbackController } from '@/core/adapters/PlaybackController';
import { YouTubePlayerError } from '@/core/adapters/YouTubeMediaAdapter';
import { parseLrc, serializeLrc } from '@/core/lyrics/lrcParser';
import { stripParentheticalsFromDocument } from '@/core/lyrics/parentheticalFilter';
import type { LyricsCandidate } from '@/core/lyrics/LyricsProvider';
import { lyricsService } from '@/core/lyrics/LyricsService';
import {
  computeAutoDurationOffsetMs,
  MAX_SYNC_OFFSET_MS,
  MIN_SYNC_OFFSET_MS,
} from '@/core/lyrics/syncEngine';
import { PlaybackCompletionTracker } from '@/core/player/completionTracker';
import { storageRepository } from '@/core/storage/StorageRepository';
import {
  detectLocalSourceType,
  extractMetadataFromFilename,
} from '@/core/storage/metadataExtractor';
import { useThemeStore } from '@/core/theme/themeStore';
import type { LyricsDocument } from '@/types/lyrics';
import type { PlaybackStatus } from '@/types/queue';
import { ok, type Result } from '@/types/result';
import { isYouTubeSource, type Track } from '@/types/track';

const MIN_KEY_SHIFT = -6;
const MAX_KEY_SHIFT = 6;

export type YouTubeDisplayMode = 'hidden' | 'pip' | 'fullscreen';

export interface CompletedScoreInfo {
  score: number;
  trackTitle: string;
  singer?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function generateLocalTrackId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeFileNamePart(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, '_').trim();
}

function computeVideokeScore(track: Track): number {
  let hash = 0;
  for (let i = 0; i < track.id.length; i += 1) {
    hash = (hash * 31 + track.id.charCodeAt(i)) | 0;
  }
  const jitter = Math.abs(hash + Math.floor(Date.now() / 1000)) % 15;
  return 85 + jitter;
}

function defaultYouTubeDisplayMode(track: Track | null): YouTubeDisplayMode {
  if (!track || !isYouTubeSource(track.sourceType)) {
    return 'hidden';
  }
  return 'pip';
}

export interface QueueNavigationHooks {
  hasNextItem: () => boolean;
  hasActiveQueueItem?: () => boolean;
  skipToNext: () => Promise<unknown>;
  getCurrentSinger?: () => string | undefined;
  onTrackEnded?: () => void;
}

let queueNavigationHooks: QueueNavigationHooks | null = null;

export function registerQueueNavigationHooks(hooks: QueueNavigationHooks | null): void {
  queueNavigationHooks = hooks;
}

export interface TrackCompletionPayload {
  track: Track;
  durationMs: number;
  syncOffsetMs: number;
  lyricsDoc: LyricsDocument | null;
}

export type TrackCompletionHook = (payload: TrackCompletionPayload) => void | Promise<void>;

let trackCompletionHook: TrackCompletionHook | null = null;

export function registerTrackCompletionHook(hook: TrackCompletionHook | null): void {
  trackCompletionHook = hook;
}

export type SyncOffsetHook = (trackId: string, syncOffsetMs: number) => void;

let syncOffsetHook: SyncOffsetHook | null = null;

export function registerSyncOffsetHook(hook: SyncOffsetHook | null): void {
  syncOffsetHook = hook;
}

function notifyEmbedBlockedIfNeeded(error: unknown): boolean {
  if (!(error instanceof YouTubePlayerError) || !error.isEmbedBlocked) {
    return false;
  }

  const canSkip = queueNavigationHooks?.hasNextItem() ?? false;
  useToastStore.getState().showToast({
    title: 'YouTube video cannot be embedded',
    description: error.message,
    variant: 'error',
    durationMs: 8000,
    ...(canSkip
      ? {
          action: {
            label: 'Skip to next',
            onClick: () => {
              void queueNavigationHooks?.skipToNext();
            },
          },
        }
      : {}),
  });
  return true;
}

export interface IntroCountdownState {
  track: Track;
  singer?: string;
  totalSec: number;
  remainingSec: number;
}

export interface LoadTrackOptions {
  lyrics?: LyricsDocument | null;
  autoplay?: boolean;
  autoPlay?: boolean;
  skipIntroDelay?: boolean;
  singer?: string;
}

export interface LoadLocalFilesOptions {
  autoplay?: boolean;
}

export interface ExportedLrcFile {
  filename: string;
  content: string;
}

export interface PlayerStoreState {
  activeTrack: Track | null;
  status: PlaybackStatus;
  durationMs: number;
  volume: number;
  playbackRate: number;
  syncOffsetMs: number;
  keyShift: number;
  tempoRate: number;
  guideMelodyEnabled: boolean;
  guideVocalLevel: number;
  youtubeDisplayMode: YouTubeDisplayMode;
  lyricsDoc: LyricsDocument | null;
  isLyricsLoading: boolean;
  supportsAudioDsp: boolean;
  isEmbedBlocked: boolean;
  errorMessage: string | null;
  lastCompletedScore: CompletedScoreInfo | null;
  introCountdown: IntroCountdownState | null;

  loadTrack: (track: Track, options?: LoadTrackOptions) => Promise<void>;
  skipIntroDelay: () => Promise<void>;
  loadLocalFiles: (
    mediaFile: File,
    lrcFile?: File | null,
    options?: LoadLocalFilesOptions,
  ) => Promise<Track | null>;
  loadLrcFile: (lrcFile: File) => Promise<LyricsDocument | null>;
  setLyricsDoc: (lyricsDoc: LyricsDocument | null) => void;
  searchLyricsCandidates: (
    title: string,
    artist: string,
    durationSec?: number,
  ) => Promise<Result<LyricsCandidate[]>>;
  applyLyrics: (doc: LyricsDocument) => Promise<Result<LyricsDocument>>;
  exportCurrentLrc: (docOverride?: LyricsDocument) => ExportedLrcFile | null;
  play: () => Promise<void>;
  pause: () => void;
  togglePlayPause: () => Promise<void>;
  seekTo: (ms: number) => void;
  restart: () => Promise<void>;
  setVolume: (volume: number) => void;
  setPlaybackRate: (rate: number) => void;
  setKeyShift: (semitones: number) => void;
  nudgeKeyShift: (delta: number) => void;
  setTempoRate: (rate: number) => void;
  setGuideMelodyEnabled: (enabled: boolean) => void;
  setGuideVocalLevel: (level: number) => void;
  setYouTubeDisplayMode: (mode: YouTubeDisplayMode) => void;
  toggleYouTubeDisplayMode: () => void;
  clearCompletedScore: () => void;
  triggerCompletedScore: (scoreOverride?: number) => void;
  setSyncOffsetMs: (offsetMs: number) => void;
  nudgeSyncOffset: (deltaMs: number) => void;
  attachVideoContainer: (container: HTMLElement | null) => void;
  attachYouTubeContainer: (container: HTMLElement | null) => void;
  getCurrentTimeMs: () => number;
  getAudioFrequencyData: (target: Uint8Array<ArrayBuffer>) => boolean;
  clearStageAfterEnd: () => void;
  reset: () => void;
}

let activeLoadSequence = 0;
let activeLyricsSequence = 0;
let endedHandledLoadSeq = -1;
let introCountdownTimer: ReturnType<typeof setInterval> | null = null;
const completionTracker = new PlaybackCompletionTracker();

function clearIntroCountdownTimer(): void {
  if (introCountdownTimer !== null) {
    clearInterval(introCountdownTimer);
    introCountdownTimer = null;
  }
}

function handlePlaybackEnded(options?: { triggeredBySeek?: boolean }): void {
  if (endedHandledLoadSeq === activeLoadSequence) {
    return;
  }
  endedHandledLoadSeq = activeLoadSequence;
  clearIntroCountdownTimer();

  const { activeTrack, durationMs, syncOffsetMs, lyricsDoc } = usePlayerStore.getState();
  const effectiveDurationMs = durationMs || activeTrack?.durationMs || 0;
  const isVerifiedComplete =
    Boolean(activeTrack) &&
    completionTracker.evaluateCompletion({
      triggeredBySeek: options?.triggeredBySeek,
      durationMs: effectiveDurationMs,
    });

  if (activeTrack) {
    const singer = queueNavigationHooks?.getCurrentSinger?.();
    usePlayerStore.setState({
      status: 'ended',
      introCountdown: null,
      lastCompletedScore: {
        score: computeVideokeScore(activeTrack),
        trackTitle: activeTrack.title,
        ...(singer ? { singer } : {}),
      },
    });

    if (isVerifiedComplete && trackCompletionHook) {
      void Promise.resolve(
        trackCompletionHook({
          track: activeTrack,
          durationMs: effectiveDurationMs,
          syncOffsetMs,
          lyricsDoc,
        }),
      ).catch(() => {});
    }
  }

  queueNavigationHooks?.onTrackEnded?.();
  if (!queueNavigationHooks?.hasNextItem() && !queueNavigationHooks?.hasActiveQueueItem?.()) {
    usePlayerStore.getState().clearStageAfterEnd();
  }
}

export const usePlayerStore = create<PlayerStoreState>((set, get) => ({
  activeTrack: null,
  status: 'idle',
  durationMs: 0,
  volume: 1,
  playbackRate: 1,
  syncOffsetMs: 0,
  keyShift: 0,
  tempoRate: 1,
  guideMelodyEnabled: true,
  guideVocalLevel: 0,
  youtubeDisplayMode: 'hidden',
  lyricsDoc: null,
  isLyricsLoading: false,
  supportsAudioDsp: false,
  isEmbedBlocked: false,
  errorMessage: null,
  lastCompletedScore: null,
  introCountdown: null,

  loadTrack: async (track, options) => {
    const seq = ++activeLoadSequence;
    const lyricsSeq = ++activeLyricsSequence;
    endedHandledLoadSeq = -1;
    clearIntroCountdownTimer();
    completionTracker.onLoad(track.id, track.durationMs);
    const previousTrack = get().activeTrack;

    if (previousTrack && previousTrack.id !== track.id && !previousTrack.hasBlobInDb) {
      playbackController.unregisterLocalBlob(previousTrack.id);
    }

    set({
      activeTrack: track,
      status: 'loading',
      durationMs: track.durationMs,
      syncOffsetMs: 0,
      youtubeDisplayMode: defaultYouTubeDisplayMode(track),
      lyricsDoc: options?.lyrics ?? null,
      isLyricsLoading: false,
      supportsAudioDsp: false,
      isEmbedBlocked: false,
      errorMessage: null,
      lastCompletedScore: null,
      introCountdown: null,
    });

    try {
      const [persistedTrack, persistedLyrics] = await Promise.all([
        storageRepository.getTrack(track.id).catch(() => undefined),
        options?.lyrics === undefined
          ? storageRepository.getLyricsByTrackId(track.id).catch(() => undefined)
          : Promise.resolve(undefined),
      ]);

      if (seq !== activeLoadSequence) {
        return;
      }

      const savedTrackOffset =
        persistedTrack &&
        persistedTrack.id === track.id &&
        Number.isFinite(persistedTrack.syncOffsetMs)
          ? clamp(persistedTrack.syncOffsetMs, MIN_SYNC_OFFSET_MS, MAX_SYNC_OFFSET_MS)
          : Number.isFinite(track.syncOffsetMs)
            ? clamp(track.syncOffsetMs, MIN_SYNC_OFFSET_MS, MAX_SYNC_OFFSET_MS)
            : 0;
      const hydratedTrack: Track = persistedTrack
        ? { ...track, ...persistedTrack, syncOffsetMs: savedTrackOffset }
        : { ...track, syncOffsetMs: savedTrackOffset };
      const hasManualOffset = savedTrackOffset !== 0;
      const rawResolvedLyrics =
        options?.lyrics !== undefined ? options.lyrics : (persistedLyrics ?? null);
      const resolvedLyrics = rawResolvedLyrics
        ? stripParentheticalsFromDocument(rawResolvedLyrics)
        : null;
      const resolvedOffset = savedTrackOffset;
      const isYt = isYouTubeSource(hydratedTrack.sourceType);
      const hasResolvedSyncedLyrics = Boolean(
        resolvedLyrics?.isSynced && resolvedLyrics.lines.length > 0,
      );
      const preloadedDurationMs = hydratedTrack.durationMs;
      const initialAutoOffset =
        !hasManualOffset && hasResolvedSyncedLyrics
          ? computeAutoDurationOffsetMs(preloadedDurationMs, resolvedLyrics?.durationSec)
          : 0;
      const effectiveInitialOffset = resolvedOffset !== 0 ? resolvedOffset : initialAutoOffset;
      const initialDisplayMode: YouTubeDisplayMode = !isYt
        ? 'hidden'
        : options?.lyrics !== undefined
          ? hasResolvedSyncedLyrics
            ? 'pip'
            : 'fullscreen'
          : resolvedLyrics
            ? hasResolvedSyncedLyrics
              ? 'pip'
              : 'fullscreen'
            : 'pip';

      set({
        activeTrack: hydratedTrack,
        syncOffsetMs: effectiveInitialOffset,
        youtubeDisplayMode: initialDisplayMode,
        lyricsDoc: resolvedLyrics,
      });

      await playbackController.load(hydratedTrack);
      if (seq !== activeLoadSequence) {
        return;
      }

      const midiLyrics =
        !resolvedLyrics && hydratedTrack.sourceType === 'local-midi-kar'
          ? playbackController.getExtractedMidiLyrics()
          : null;
      const finalInitialLyrics = resolvedLyrics
        ? resolvedLyrics
        : midiLyrics
          ? stripParentheticalsFromDocument(midiLyrics)
          : null;

      const resolvedDurationMs = playbackController.getDurationMs() || hydratedTrack.durationMs;
      completionTracker.updateDuration(resolvedDurationMs);
      const runtimeAutoOffset =
        !hasManualOffset && hasResolvedSyncedLyrics && effectiveInitialOffset === 0
          ? computeAutoDurationOffsetMs(resolvedDurationMs, finalInitialLyrics?.durationSec)
          : 0;
      const liveOffsetBeforeReady = get().syncOffsetMs;
      const userNudgedDuringLoad = liveOffsetBeforeReady !== effectiveInitialOffset;
      const finalOffset = userNudgedDuringLoad
        ? liveOffsetBeforeReady
        : effectiveInitialOffset !== 0
          ? effectiveInitialOffset
          : runtimeAutoOffset;
      const lastPlayedAt = Date.now();
      const updatedTrack: Track = {
        ...hydratedTrack,
        ...(resolvedDurationMs > 0 ? { durationMs: resolvedDurationMs } : {}),
        ...(finalInitialLyrics ? { lyricsId: finalInitialLyrics.id } : {}),
        syncOffsetMs: finalOffset,
        lastPlayedAt,
      };

      set({
        activeTrack: updatedTrack,
        status: 'paused',
        durationMs: resolvedDurationMs,
        syncOffsetMs: finalOffset,
        lyricsDoc: finalInitialLyrics,
        supportsAudioDsp: playbackController.supportsAudioDsp(),
        isEmbedBlocked: false,
        errorMessage: null,
      });

      if (persistedTrack) {
        void storageRepository
          .updateTrack(updatedTrack.id, {
            lastPlayedAt,
            ...(resolvedDurationMs > 0 && resolvedDurationMs !== persistedTrack.durationMs
              ? { durationMs: resolvedDurationMs }
              : {}),
          })
          .catch(() => {});
      }

      // Resolve external lyrics asynchronously; YouTube starts in PiP and falls back to fullscreen video when no synced lyrics exist
      if (options?.lyrics === undefined && !finalInitialLyrics) {
        set({ isLyricsLoading: true });
        void lyricsService
          .resolveLyrics(updatedTrack, { forceRefresh: true })
          .then((result) => {
            if (
              seq !== activeLoadSequence ||
              lyricsSeq !== activeLyricsSequence ||
              get().status === 'error'
            ) {
              return;
            }
            const doc = result.ok ? result.value : null;
            const hasSynced = Boolean(doc?.isSynced && doc.lines.length > 0);
            const isYtTrack = isYouTubeSource(updatedTrack.sourceType);

            if (doc) {
              const autoOffset =
                !hasManualOffset && hasSynced && get().syncOffsetMs === 0
                  ? computeAutoDurationOffsetMs(resolvedDurationMs, doc.durationSec)
                  : 0;
              set((state) => ({
                lyricsDoc: doc,
                isLyricsLoading: false,
                ...(autoOffset !== 0 ? { syncOffsetMs: autoOffset } : {}),
                youtubeDisplayMode: isYtTrack
                  ? hasSynced
                    ? 'pip'
                    : 'fullscreen'
                  : state.youtubeDisplayMode,
                activeTrack: state.activeTrack
                  ? {
                      ...state.activeTrack,
                      lyricsId: doc.id,
                      ...(autoOffset !== 0 ? { syncOffsetMs: autoOffset } : {}),
                    }
                  : state.activeTrack,
              }));
              if (autoOffset !== 0) {
                useToastStore.getState().showToast({
                  title: `Auto-aligned lyrics · ${autoOffset < 0 ? 'delayed' : 'advanced'} ${(Math.abs(autoOffset) / 1000).toFixed(1)}s`,
                  variant: 'info',
                  durationMs: 3200,
                });
              }
            } else {
              set((state) => ({
                isLyricsLoading: false,
                youtubeDisplayMode: isYtTrack ? 'fullscreen' : state.youtubeDisplayMode,
              }));
            }

            if (isYtTrack && !hasSynced) {
              useToastStore.getState().showToast({
                title: 'No synced lyrics found — showing YouTube video',
                variant: 'info',
                durationMs: 4000,
              });
            }
          })
          .catch(() => {
            if (seq === activeLoadSequence && lyricsSeq === activeLyricsSequence) {
              const isYtTrack = isYouTubeSource(updatedTrack.sourceType);
              set((state) => ({
                isLyricsLoading: false,
                youtubeDisplayMode: isYtTrack ? 'fullscreen' : state.youtubeDisplayMode,
              }));
            }
          });
      }

      const shouldAutoPlay = Boolean(options?.autoplay || options?.autoPlay);
      if (shouldAutoPlay) {
        const delaySec = options?.skipIntroDelay ? 0 : useThemeStore.getState().introDelaySec;
        if (delaySec > 0) {
          const countdownSeq = seq;
          set({
            introCountdown: {
              track: updatedTrack,
              ...(options?.singer ? { singer: options.singer } : {}),
              totalSec: delaySec,
              remainingSec: delaySec,
            },
          });

          introCountdownTimer = setInterval(() => {
            if (countdownSeq !== activeLoadSequence) {
              clearIntroCountdownTimer();
              return;
            }
            const currentCountdown = get().introCountdown;
            if (!currentCountdown) {
              clearIntroCountdownTimer();
              return;
            }
            const nextRemaining = currentCountdown.remainingSec - 1;
            if (nextRemaining <= 0) {
              clearIntroCountdownTimer();
              set({ introCountdown: null });
              void get().play();
            } else {
              set({
                introCountdown: {
                  ...currentCountdown,
                  remainingSec: nextRemaining,
                },
              });
            }
          }, 1000);
        } else {
          await get().play();
        }
      }
    } catch (error) {
      if (seq !== activeLoadSequence) {
        return;
      }
      clearIntroCountdownTimer();
      const isEmbedBlocked = notifyEmbedBlockedIfNeeded(error);
      const message = error instanceof Error ? error.message : 'Failed to load track.';
      set({
        status: 'error',
        isLyricsLoading: false,
        supportsAudioDsp: false,
        isEmbedBlocked,
        errorMessage: message,
        introCountdown: null,
      });
    }
  },

  skipIntroDelay: async () => {
    clearIntroCountdownTimer();
    const current = get().introCountdown;
    if (!current && !get().activeTrack) {
      return;
    }
    set({ introCountdown: null });
    await get().play();
  },

  loadLocalFiles: async (mediaFile, lrcFile, options) => {
    const id = generateLocalTrackId();
    const meta = extractMetadataFromFilename(mediaFile);
    const sourceType = detectLocalSourceType(mediaFile);
    const songCode = await storageRepository.getNextSongCode().catch(() => '10001');

    let parsedLyrics: LyricsDocument | null = null;
    if (lrcFile) {
      try {
        const rawLrc = await lrcFile.text();
        parsedLyrics = parseLrc(rawLrc, {
          id,
          trackId: id,
          title: meta.title,
          artist: meta.artist,
          source: 'local-file',
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to read lyrics file.';
        set({ errorMessage: message });
      }
    }

    const title = parsedLyrics?.title || meta.title;
    const artist =
      parsedLyrics?.artist && meta.artist === 'Local File' ? parsedLyrics.artist : meta.artist;

    const track: Track = {
      id,
      songCode,
      sourceType,
      title,
      artist,
      ...(parsedLyrics?.album ? { album: parsedLyrics.album } : {}),
      durationMs: meta.durationMs,
      syncOffsetMs: 0,
      ...(parsedLyrics ? { lyricsId: parsedLyrics.id } : {}),
      isFavorite: false,
      createdAt: Date.now(),
    };

    playbackController.registerLocalBlob(track.id, mediaFile);
    await get().loadTrack(track, {
      ...(parsedLyrics ? { lyrics: parsedLyrics } : {}),
      autoplay: options?.autoplay ?? false,
    });

    return get().status === 'error' ? null : get().activeTrack;
  },

  loadLrcFile: async (lrcFile) => {
    const activeTrack = get().activeTrack;
    try {
      const rawLrc = await lrcFile.text();
      const doc = parseLrc(rawLrc, {
        ...(activeTrack ? { id: activeTrack.id, trackId: activeTrack.id } : {}),
        title: activeTrack?.title,
        artist: activeTrack?.artist,
        source: 'local-file',
      });
      activeLyricsSequence += 1;
      set({ lyricsDoc: doc, isLyricsLoading: false, errorMessage: null });

      if (activeTrack?.hasBlobInDb) {
        void storageRepository.saveLyrics(doc).catch(() => {});
      }

      return doc;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to parse LRC file.';
      set({ errorMessage: message });
      return null;
    }
  },

  setLyricsDoc: (lyricsDoc) => {
    activeLyricsSequence += 1;
    const cleaned = lyricsDoc ? stripParentheticalsFromDocument(lyricsDoc) : null;
    set((state) => {
      const shouldSwitchToPip = Boolean(
        state.activeTrack &&
        isYouTubeSource(state.activeTrack.sourceType) &&
        cleaned?.isSynced &&
        cleaned.lines.length > 0,
      );
      return {
        lyricsDoc: cleaned,
        isLyricsLoading: false,
        ...(shouldSwitchToPip ? { youtubeDisplayMode: 'pip' as const } : {}),
      };
    });
  },

  searchLyricsCandidates: async (title, artist, durationSec) => {
    const cleanArtist = artist.trim();
    const cleanTitle = title.trim();
    const query = [cleanArtist, cleanTitle].filter(Boolean).join(' ');
    const activeDurationMs = get().durationMs || get().activeTrack?.durationMs || 0;
    const resolvedDurationSec =
      durationSec !== undefined
        ? durationSec
        : activeDurationMs > 0
          ? activeDurationMs / 1000
          : undefined;
    const videoId = get().activeTrack?.youtubeVideoId?.trim();
    return lyricsService.searchCandidates(
      query,
      resolvedDurationSec,
      cleanTitle || cleanArtist || videoId
        ? {
            ...(cleanTitle ? { title: cleanTitle } : {}),
            ...(cleanArtist ? { artist: cleanArtist } : {}),
            ...(videoId ? { videoId } : {}),
          }
        : undefined,
    );
  },

  applyLyrics: async (doc) => {
    activeLyricsSequence += 1;
    const activeTrack = get().activeTrack;
    const cleanedDoc = stripParentheticalsFromDocument(doc);
    const hasSynced = Boolean(cleanedDoc.isSynced && cleanedDoc.lines.length > 0);
    const hasRenderableLyrics = hasSynced || (cleanedDoc.plainText?.trim().length ?? 0) > 0;

    if (!activeTrack) {
      const fallbackDoc: LyricsDocument = { ...cleanedDoc, updatedAt: Date.now() };
      set({ lyricsDoc: fallbackDoc, isLyricsLoading: false, errorMessage: null });
      return ok(fallbackDoc);
    }

    const result = await lyricsService.saveTrackLyrics(activeTrack, cleanedDoc);
    const appliedDoc: LyricsDocument = result.ok
      ? result.value
      : {
          ...cleanedDoc,
          id: activeTrack.id,
          trackId: activeTrack.id,
          updatedAt: Date.now(),
        };

    const targetDurationMs = get().durationMs || activeTrack.durationMs;
    const autoOffset =
      hasSynced && get().syncOffsetMs === 0
        ? computeAutoDurationOffsetMs(targetDurationMs, appliedDoc.durationSec)
        : 0;
    set((state) => ({
      lyricsDoc: appliedDoc,
      isLyricsLoading: false,
      errorMessage: null,
      ...(autoOffset !== 0 ? { syncOffsetMs: autoOffset } : {}),
      youtubeDisplayMode:
        isYouTubeSource(activeTrack.sourceType) && hasRenderableLyrics
          ? 'pip'
          : state.youtubeDisplayMode,
      activeTrack: state.activeTrack
        ? {
            ...state.activeTrack,
            lyricsId: appliedDoc.id,
            ...(autoOffset !== 0 ? { syncOffsetMs: autoOffset } : {}),
          }
        : state.activeTrack,
    }));
    if (autoOffset !== 0) {
      useToastStore.getState().showToast({
        title: `Auto-aligned lyrics · ${autoOffset < 0 ? 'delayed' : 'advanced'} ${(Math.abs(autoOffset) / 1000).toFixed(1)}s`,
        variant: 'info',
        durationMs: 3200,
      });
    }
    return result.ok ? result : ok(appliedDoc);
  },

  exportCurrentLrc: (docOverride) => {
    const doc = docOverride ?? get().lyricsDoc;
    if (!doc) {
      return null;
    }
    const activeTrack = get().activeTrack;
    const artist = sanitizeFileNamePart(doc.artist || activeTrack?.artist || '');
    const title = sanitizeFileNamePart(doc.title || activeTrack?.title || 'lyrics');
    const baseName =
      artist && artist.toLowerCase() !== 'local file' ? `${artist} - ${title}` : title;
    return {
      filename: `${baseName || 'lyrics'}.lrc`,
      content: serializeLrc(doc),
    };
  },

  play: async () => {
    const { activeTrack } = get();
    if (!activeTrack) {
      return;
    }
    clearIntroCountdownTimer();
    try {
      await playbackController.play();
      completionTracker.onPlay(playbackController.getCurrentTimeMs(), get().playbackRate);
      set({
        status: 'playing',
        isEmbedBlocked: false,
        errorMessage: null,
        lastCompletedScore: null,
        introCountdown: null,
      });
    } catch (error) {
      const isAutoplayBlocked = error instanceof DOMException && error.name === 'NotAllowedError';
      const isEmbedBlocked = notifyEmbedBlockedIfNeeded(error);
      const message = error instanceof Error ? error.message : 'Failed to start playback.';
      set({
        status: isAutoplayBlocked ? 'paused' : 'error',
        isEmbedBlocked,
        errorMessage: isAutoplayBlocked ? null : message,
        introCountdown: null,
      });
    }
  },

  pause: () => {
    clearIntroCountdownTimer();
    completionTracker.onPause();
    playbackController.pause();
    const { status, introCountdown } = get();
    if (status === 'playing' || status === 'loading' || introCountdown !== null) {
      set({
        status: status === 'loading' || status === 'playing' ? 'paused' : status,
        introCountdown: null,
      });
    }
  },

  togglePlayPause: async () => {
    const { status } = get();
    if (status === 'playing') {
      get().pause();
    } else {
      await get().play();
    }
  },

  seekTo: (ms) => {
    const { activeTrack, durationMs, status } = get();
    const prevMs = playbackController.getCurrentTimeMs();
    const maxMs = durationMs > 0 ? durationMs : Number.POSITIVE_INFINITY;
    const clampedMs = clamp(ms, 0, maxMs);
    playbackController.seekTo(clampedMs);
    completionTracker.onSeek(prevMs, clampedMs);
    if (activeTrack && durationMs > 0 && clampedMs >= durationMs - 250) {
      playbackController.pause();
      handlePlaybackEnded({ triggeredBySeek: true });
      return;
    }
    if (status === 'ended') {
      endedHandledLoadSeq = -1;
      set({ status: 'paused' });
    }
  },

  restart: async () => {
    endedHandledLoadSeq = -1;
    completionTracker.onRestart();
    playbackController.seekTo(0);
    await get().play();
  },

  setVolume: (volume) => {
    const clamped = clamp(volume, 0, 1);
    playbackController.setVolume(clamped);
    set({ volume: clamped });
  },

  setPlaybackRate: (rate) => {
    const clamped = clamp(rate, 0.5, 1.5);
    completionTracker.onRateChange(clamped);
    playbackController.setPlaybackRate(clamped);
    set({ playbackRate: clamped, tempoRate: clamped });
  },

  setKeyShift: (semitones) => {
    const clamped = Math.round(clamp(semitones, MIN_KEY_SHIFT, MAX_KEY_SHIFT));
    playbackController.setKeyShift(clamped);
    set({ keyShift: clamped });
  },

  nudgeKeyShift: (delta) => {
    get().setKeyShift(get().keyShift + delta);
  },

  setTempoRate: (rate) => {
    const clamped = Math.round(clamp(rate, 0.5, 1.5) * 100) / 100;
    completionTracker.onRateChange(clamped);
    playbackController.setTempoRate(clamped);
    set({ tempoRate: clamped, playbackRate: clamped });
  },

  setGuideMelodyEnabled: (enabled) => {
    playbackController.setGuideMelodyEnabled(enabled);
    set({ guideMelodyEnabled: enabled });
  },

  setGuideVocalLevel: (level) => {
    const clamped = clamp(level, 0, 1);
    playbackController.setGuideVocalLevel(clamped);
    set({ guideVocalLevel: clamped });
  },

  setYouTubeDisplayMode: (mode) => {
    set({ youtubeDisplayMode: mode });
  },

  toggleYouTubeDisplayMode: () => {
    set((state) => {
      if (!state.activeTrack || !isYouTubeSource(state.activeTrack.sourceType)) {
        return state;
      }
      return {
        youtubeDisplayMode: state.youtubeDisplayMode === 'pip' ? 'fullscreen' : 'pip',
      };
    });
  },

  clearCompletedScore: () => {
    set({ lastCompletedScore: null });
  },

  triggerCompletedScore: (scoreOverride) => {
    const track = get().activeTrack;
    if (!track) {
      return;
    }
    const singer = queueNavigationHooks?.getCurrentSinger?.();
    const score =
      typeof scoreOverride === 'number'
        ? Math.round(clamp(scoreOverride, 85, 100))
        : computeVideokeScore(track);
    set({
      lastCompletedScore: {
        score,
        trackTitle: track.title,
        ...(singer ? { singer } : {}),
      },
    });
  },

  setSyncOffsetMs: (offsetMs) => {
    const safeOffset = Number.isFinite(offsetMs) ? offsetMs : 0;
    const clamped = Math.round(clamp(safeOffset, MIN_SYNC_OFFSET_MS, MAX_SYNC_OFFSET_MS));
    const activeTrack = get().activeTrack;

    set((state) => ({
      syncOffsetMs: clamped,
      activeTrack: state.activeTrack ? { ...state.activeTrack, syncOffsetMs: clamped } : null,
    }));

    if (activeTrack) {
      void storageRepository.updateTrack(activeTrack.id, { syncOffsetMs: clamped }).catch(() => {});
      syncOffsetHook?.(activeTrack.id, clamped);
    }
  },

  nudgeSyncOffset: (deltaMs) => {
    get().setSyncOffsetMs(get().syncOffsetMs + deltaMs);
  },

  attachVideoContainer: (container) => {
    playbackController.attachVideoContainer(container);
  },

  attachYouTubeContainer: (container) => {
    playbackController.attachYouTubeContainer(container);
  },

  getCurrentTimeMs: () => playbackController.getCurrentTimeMs(),
  getAudioFrequencyData: (target) => playbackController.getAudioFrequencyData(target),

  clearStageAfterEnd: () => {
    activeLyricsSequence += 1;
    clearIntroCountdownTimer();
    const previousTrack = get().activeTrack;
    playbackController.unload();
    if (previousTrack && !previousTrack.hasBlobInDb) {
      playbackController.unregisterLocalBlob(previousTrack.id);
    }
    set({
      activeTrack: null,
      durationMs: 0,
      syncOffsetMs: 0,
      youtubeDisplayMode: 'hidden',
      lyricsDoc: null,
      isLyricsLoading: false,
      supportsAudioDsp: false,
      isEmbedBlocked: false,
      errorMessage: null,
      introCountdown: null,
    });
  },

  reset: () => {
    activeLoadSequence += 1;
    activeLyricsSequence += 1;
    endedHandledLoadSeq = -1;
    clearIntroCountdownTimer();
    completionTracker.onReset();
    const previousTrack = get().activeTrack;
    playbackController.unload();
    if (previousTrack && !previousTrack.hasBlobInDb) {
      playbackController.unregisterLocalBlob(previousTrack.id);
    }
    set({
      activeTrack: null,
      status: 'idle',
      durationMs: 0,
      syncOffsetMs: 0,
      keyShift: 0,
      tempoRate: 1,
      guideMelodyEnabled: true,
      guideVocalLevel: 0,
      youtubeDisplayMode: 'hidden',
      lyricsDoc: null,
      isLyricsLoading: false,
      supportsAudioDsp: false,
      isEmbedBlocked: false,
      errorMessage: null,
      lastCompletedScore: null,
      introCountdown: null,
    });
  },
}));

playbackController.onEnded(() => {
  handlePlaybackEnded();
});

playbackController.onError((err) => {
  const isEmbedBlocked = notifyEmbedBlockedIfNeeded(err);
  usePlayerStore.setState({
    status: 'error',
    isEmbedBlocked,
    errorMessage: err.message || 'Playback error.',
  });
});
