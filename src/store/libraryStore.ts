import { create } from 'zustand';
import { useToastStore } from '@/components/toastStore';
import { parseMidiKaraoke } from '@/core/adapters/MidiKaraokeAdapter';
import { playbackController } from '@/core/adapters/PlaybackController';
import { parseLrc } from '@/core/lyrics/lrcParser';
import { storageRepository } from '@/core/storage/StorageRepository';
import { loadBundledYouTubeCatalog } from '@/core/storage/bundledCatalog';
import { supabaseSongbookRepository } from '@/core/storage/SupabaseSongbookRepository';
import { extractTrackMetadata, stripFileExtension } from '@/core/storage/metadataExtractor';
import { createStarterSongbookEntries } from '@/core/storage/starterSongbook';
import { extractYouTubeVideoId } from '@/core/youtube/youtubeUrl';
import {
  registerSyncOffsetHook,
  registerTrackCompletionHook,
  usePlayerStore,
  type TrackCompletionPayload,
} from '@/store/playerStore';
import type { LyricsDocument } from '@/types/lyrics';
import { createAppError, err, ok, type AppError, type Result } from '@/types/result';
import type { TrackSummary } from '@/types/sync';
import { getTrackYouTubeUrl, type Track } from '@/types/track';

export type LibraryFilter = 'all' | 'favorites' | 'audio' | 'video';

export interface ImportProgress {
  completed: number;
  total: number;
  currentFile: string | null;
}

export interface ImportFileError {
  fileName: string;
  reason: string;
}

export interface ImportFilesResult {
  importedTracks: Track[];
  updatedLyricsCount: number;
  errors: ImportFileError[];
}

export interface AddYouTubeSongInput {
  youtubeInput: string;
  title: string;
  artist: string;
  songCode?: string;
  durationMs?: number;
  sourceType?: 'youtube-pip' | 'youtube-video';
}

export interface UpdateSongDetailsInput {
  title: string;
  artist: string;
  youtubeInput?: string;
  songCode?: string;
  syncOffsetMs?: number;
}

export interface LibraryStoreState {
  tracks: Track[];
  isHydrated: boolean;
  isImporting: boolean;
  importProgress: ImportProgress;
  searchQuery: string;
  filter: LibraryFilter;
  errorMessage: string | null;
  importErrors: ImportFileError[];

  hydrate: (options?: { seedStarterIfEmpty?: boolean; seedBundledCatalog?: boolean }) => Promise<void>;
  restoreStarterSongbook: () => Promise<number>;
  reloadBundledCatalog: () => Promise<number>;
  addYouTubeSong: (input: AddYouTubeSongInput) => Promise<Result<Track, AppError>>;
  updateSongDetails: (
    trackId: string,
    patch: UpdateSongDetailsInput,
  ) => Promise<Result<Track, AppError>>;
  importFiles: (files: FileList | File[]) => Promise<ImportFilesResult>;
  saveOnlineTrackToSongbook: (
    track: Track,
    options?: { syncOffsetMs?: number; lyricsDoc?: LyricsDocument | null; verifiedAt?: number },
  ) => Promise<Track>;
  recordVerifiedCompletedTrack: (
    payload: TrackCompletionPayload,
  ) => Promise<{ track: Track; added: boolean } | null>;
  toggleFavorite: (trackId: string) => Promise<void>;
  deleteTrack: (trackId: string) => Promise<void>;
  findTrackBySongCode: (code: string) => Track | undefined;
  getCatalogSummary: () => TrackSummary[];
  setSearchQuery: (query: string) => void;
  setFilter: (filter: LibraryFilter) => void;
  clearImportErrors: () => void;
}

const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.ogg',
  '.flac',
  '.m4a',
  '.aac',
  '.opus',
  '.weba',
]);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.m4v', '.ogv', '.avi']);
const MIDI_EXTENSIONS = new Set(['.kar', '.mid', '.midi']);
const LYRIC_EXTENSIONS = new Set(['.lrc', '.elrc', '.txt']);

const GUIDE_VOCAL_SUFFIX_REGEX = /^(.+?)(?:[_\s-]+vocals|\s*\(vocals\)|\s*\[vocals\])$/i;
const INSTRUMENTAL_SUFFIX_REGEX =
  /^(.+?)(?:[_\s-]+(?:instrumental|no[_\s-]?vocals|-1)|\s*\((?:instrumental|-1)\)|\s*\[(?:instrumental|-1)\])$/i;

function getExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';
}

function isMediaFile(file: File): boolean {
  const ext = getExtension(file.name);
  if (
    file.type.startsWith('audio/') ||
    file.type.startsWith('video/') ||
    file.type === 'audio/midi' ||
    file.type === 'audio/x-midi'
  ) {
    return true;
  }
  return AUDIO_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext) || MIDI_EXTENSIONS.has(ext);
}

function isLyricFile(file: File): boolean {
  const ext = getExtension(file.name);
  return LYRIC_EXTENSIONS.has(ext);
}

function normalizeStem(name: string): string {
  return stripFileExtension(name).trim().toLowerCase();
}

function stripStemVariantSuffix(stem: string): string {
  const instrMatch = INSTRUMENTAL_SUFFIX_REGEX.exec(stem);
  if (instrMatch) {
    return instrMatch[1].trim();
  }
  const vocalMatch = GUIDE_VOCAL_SUFFIX_REGEX.exec(stem);
  if (vocalMatch) {
    return vocalMatch[1].trim();
  }
  return stem;
}

function isGuideVocalStemFile(file: File): boolean {
  const ext = getExtension(file.name);
  if (VIDEO_EXTENSIONS.has(ext) || MIDI_EXTENSIONS.has(ext)) {
    return false;
  }
  const stem = normalizeStem(file.name);
  return GUIDE_VOCAL_SUFFIX_REGEX.test(stem);
}

function getPairingKeys(file: File): {
  dirStemKey: string | null;
  stemKey: string;
  baseDirStemKey: string | null;
  baseStemKey: string;
} {
  const stemKey = normalizeStem(file.name);
  const baseStemKey = stripStemVariantSuffix(stemKey);
  const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  if (relPath && relPath.includes('/')) {
    const dir = relPath.slice(0, relPath.lastIndexOf('/')).toLowerCase();
    return {
      dirStemKey: `${dir}/${stemKey}`,
      stemKey,
      baseDirStemKey: `${dir}/${baseStemKey}`,
      baseStemKey,
    };
  }
  return { dirStemKey: null, stemKey, baseDirStemKey: null, baseStemKey };
}

function lyricPriority(file: File): number {
  const ext = getExtension(file.name);
  if (ext === '.elrc') return 3;
  if (ext === '.lrc') return 2;
  return 1;
}

function generateTrackId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file.'));
    reader.readAsText(file);
  });
}

function findMatchingTrackByStem(
  tracks: readonly Track[],
  stem: string,
  parsedTitle = '',
): Track | undefined {
  const normStem = stripStemVariantSuffix(stem);
  const normTitle = parsedTitle.trim().toLowerCase();
  return tracks.find((track) => {
    const trackTitle = track.title.trim().toLowerCase();
    const artistTitle = `${track.artist.trim().toLowerCase()} - ${trackTitle}`;
    return (
      trackTitle === stem ||
      trackTitle === normStem ||
      artistTitle === stem ||
      artistTitle === normStem ||
      (normTitle.length > 0 && trackTitle === normTitle)
    );
  });
}

const STARTER_SEEDED_SETTING_KEY = 'starterCatalogSeeded';
const BUNDLED_CATALOG_VERSION_KEY = 'bundledYouTubeCatalogVersion';

function computeNextSongCodeAllocator(existingTracks: readonly Track[]): () => string {
  const usedCodes = new Set<number>();
  for (const track of existingTracks) {
    if (typeof track.songCode === 'string' && /^\d{5,}$/.test(track.songCode)) {
      usedCodes.add(Number(track.songCode));
    }
  }
  let candidate = 10001;
  return () => {
    while (usedCodes.has(candidate)) {
      candidate += 1;
    }
    usedCodes.add(candidate);
    return String(candidate).padStart(5, '0');
  };
}

async function mergeMissingBundledCatalogTracks(
  existingTracks: Track[],
  forceMerge: boolean,
): Promise<{ tracks: Track[]; addedCount: number }> {
  const loaded = await loadBundledYouTubeCatalog();
  if (!loaded || loaded.tracks.length === 0) {
    return { tracks: existingTracks, addedCount: 0 };
  }

  const savedVersion = await storageRepository.getSetting<string>(BUNDLED_CATALOG_VERSION_KEY);
  if (!forceMerge && savedVersion === loaded.version && existingTracks.length >= 50) {
    return { tracks: existingTracks, addedCount: 0 };
  }

  const existingIds = new Set(existingTracks.map((track) => track.id));
  const existingVideoIds = new Set(
    existingTracks.map((track) => track.youtubeVideoId).filter((id): id is string => Boolean(id)),
  );
  const existingCodes = new Set(existingTracks.map((track) => track.songCode));
  const allocateNextCode = computeNextSongCodeAllocator(existingTracks);

  const toInsert: Track[] = [];
  for (const track of loaded.tracks) {
    if (existingIds.has(track.id)) {
      continue;
    }
    if (track.youtubeVideoId && existingVideoIds.has(track.youtubeVideoId)) {
      continue;
    }
    const resolvedCode = existingCodes.has(track.songCode)
      ? allocateNextCode()
      : track.songCode;
    existingCodes.add(resolvedCode);
    existingIds.add(track.id);
    if (track.youtubeVideoId) {
      existingVideoIds.add(track.youtubeVideoId);
    }
    toInsert.push({ ...track, songCode: resolvedCode });
  }

  if (toInsert.length > 0) {
    await storageRepository.bulkPutTracks(toInsert);
  }
  await storageRepository.setSetting(BUNDLED_CATALOG_VERSION_KEY, loaded.version);

  const refreshed = toInsert.length > 0 ? await storageRepository.listTracks() : existingTracks;
  return { tracks: refreshed, addedCount: toInsert.length };
}

const INITIAL_PROGRESS: ImportProgress = {
  completed: 0,
  total: 0,
  currentFile: null,
};

export const useLibraryStore = create<LibraryStoreState>((set, get) => ({
  tracks: [],
  isHydrated: false,
  isImporting: false,
  importProgress: INITIAL_PROGRESS,
  searchQuery: '',
  filter: 'all',
  errorMessage: null,
  importErrors: [],

  hydrate: async (options) => {
    try {
      let existingTracks = await storageRepository.listTracks();
      const shouldSeedStarter =
        options?.seedStarterIfEmpty !== false &&
        existingTracks.length === 0 &&
        (await storageRepository.getSetting<boolean>(STARTER_SEEDED_SETTING_KEY)) !== true;

      if (shouldSeedStarter) {
        const starterEntries = createStarterSongbookEntries();
        for (const entry of starterEntries) {
          await storageRepository.saveTrackWithMedia(
            { ...entry.track, catalogOrigin: 'starter' },
            entry.blob,
            entry.mimeType,
            entry.lyrics,
          );
        }
        await storageRepository.setSetting(STARTER_SEEDED_SETTING_KEY, true);
        existingTracks = await storageRepository.listTracks();
      }

      const shouldSeedBundled =
        options?.seedBundledCatalog ?? (import.meta.env.MODE !== 'test');
      if (shouldSeedBundled) {
        const merged = await mergeMissingBundledCatalogTracks(existingTracks, false);
        existingTracks = merged.tracks;
      }

      set({ tracks: existingTracks, isHydrated: true, errorMessage: null });

      if (shouldSeedBundled && supabaseSongbookRepository.isConfigured()) {
        void (async () => {
          const remoteSongs = await supabaseSongbookRepository.listSongs();
          if (remoteSongs.length === 0) {
            return;
          }
          const currentTracks = await storageRepository.listTracks();
          const currentById = new Map(currentTracks.map((t) => [t.id, t]));
          const toPut: Track[] = [];
          for (const remote of remoteSongs) {
            const local = currentById.get(remote.id);
            if (!local) {
              toPut.push(remote);
            }
          }
          if (toPut.length > 0) {
            await storageRepository.bulkPutTracks(toPut);
            const refreshed = await storageRepository.listTracks();
            set({ tracks: refreshed });
          }
        })();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load library.';
      set({ isHydrated: true, errorMessage: message });
    }
  },

  reloadBundledCatalog: async () => {
    try {
      const existingTracks = await storageRepository.listTracks();
      const { tracks, addedCount } = await mergeMissingBundledCatalogTracks(existingTracks, true);
      set({ tracks, isHydrated: true, errorMessage: null });
      return addedCount;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to reload YouTube catalog.';
      set({ errorMessage: message });
      return 0;
    }
  },

  addYouTubeSong: async (input) => {
    const videoId = extractYouTubeVideoId(input.youtubeInput);
    if (!videoId) {
      return err(
        createAppError(
          'VALIDATION_ERROR',
          'Enter a valid YouTube watch link, youtu.be link, or 11-character video ID.',
        ),
      );
    }

    const cleanTitle = input.title.trim();
    const cleanArtist = input.artist.trim();
    if (!cleanTitle || !cleanArtist) {
      return err(
        createAppError('VALIDATION_ERROR', 'Both Song Title and Singer / Author are required.'),
      );
    }

    const customCode = input.songCode?.trim();
    if (customCode && !/^\d{5,}$/.test(customCode)) {
      return err(
        createAppError('VALIDATION_ERROR', 'Song Code must be at least 5 digits (e.g. 10011).'),
      );
    }

    const existing = get().tracks.find(
      (item) => item.id === `yt:${videoId}` || item.youtubeVideoId === videoId,
    );
    const resolvedCode =
      customCode ||
      existing?.songCode ||
      (await storageRepository.getNextSongCode());

    const track: Track = {
      ...(existing ?? {}),
      id: existing?.id ?? `yt:${videoId}`,
      songCode: resolvedCode,
      sourceType: input.sourceType ?? existing?.sourceType ?? 'youtube-pip',
      title: cleanTitle,
      artist: cleanArtist,
      durationMs: input.durationMs ?? existing?.durationMs ?? 0,
      youtubeVideoId: videoId,
      youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      syncOffsetMs: existing?.syncOffsetMs ?? 0,
      isFavorite: existing?.isFavorite ?? false,
      ...(existing?.verifiedAt !== undefined ? { verifiedAt: existing.verifiedAt } : {}),
      catalogOrigin: 'user',
      createdAt: existing ? existing.createdAt : Date.now(),
    };

    try {
      await storageRepository.saveTrack(track);
      const tracks = await storageRepository.listTracks();
      set({ tracks, isHydrated: true, errorMessage: null });
      void supabaseSongbookRepository.upsertSong(track);
      return ok(track);
    } catch (error) {
      return err(
        createAppError(
          'STORAGE_ERROR',
          error instanceof Error ? error.message : 'Failed to save song to database.',
        ),
      );
    }
  },

  updateSongDetails: async (trackId, patchInput) => {
    const existing =
      get().tracks.find((item) => item.id === trackId) ??
      (await storageRepository.getTrack(trackId));
    if (!existing) {
      return err(createAppError('NOT_FOUND', 'Songbook entry could not be found.'));
    }

    const cleanTitle = patchInput.title.trim();
    const cleanArtist = patchInput.artist.trim();
    if (!cleanTitle || !cleanArtist) {
      return err(
        createAppError('VALIDATION_ERROR', 'Song Title and Singer / Author cannot be empty.'),
      );
    }

    const patch: Partial<Track> = {
      title: cleanTitle,
      artist: cleanArtist,
    };

    const rawYoutube = patchInput.youtubeInput?.trim();
    if (rawYoutube !== undefined && rawYoutube.length > 0) {
      const videoId = extractYouTubeVideoId(rawYoutube);
      if (!videoId) {
        return err(
          createAppError(
            'VALIDATION_ERROR',
            'Enter a valid YouTube link or 11-character video ID.',
          ),
        );
      }
      patch.youtubeVideoId = videoId;
      patch.youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;
      patch.thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    }

    const rawCode = patchInput.songCode?.trim();
    if (rawCode) {
      if (!/^\d{5,}$/.test(rawCode)) {
        return err(
          createAppError('VALIDATION_ERROR', 'Song Code must be at least 5 digits.'),
        );
      }
      patch.songCode = rawCode;
    }

    if (
      patchInput.syncOffsetMs !== undefined &&
      Number.isFinite(patchInput.syncOffsetMs)
    ) {
      patch.syncOffsetMs = Math.round(patchInput.syncOffsetMs);
    }

    try {
      await storageRepository.updateTrack(trackId, patch);
      const updatedTrack: Track = {
        ...existing,
        ...patch,
        catalogOrigin: existing.catalogOrigin === 'bundled' ? 'user' : existing.catalogOrigin,
      };
      set((state) => ({
        tracks: state.tracks.map((item) => (item.id === trackId ? updatedTrack : item)),
        errorMessage: null,
      }));
      void supabaseSongbookRepository.upsertSong(updatedTrack);
      return ok(updatedTrack);
    } catch (error) {
      return err(
        createAppError(
          'STORAGE_ERROR',
          error instanceof Error ? error.message : 'Failed to update song details.',
        ),
      );
    }
  },

  restoreStarterSongbook: async () => {
    try {
      const existingTracks = await storageRepository.listTracks();
      const existingIds = new Set(existingTracks.map((track) => track.id));
      const existingCodes = new Set(existingTracks.map((track) => track.songCode));

      const starterEntries = createStarterSongbookEntries();
      let addedCount = 0;

      for (const entry of starterEntries) {
        if (existingIds.has(entry.track.id)) {
          continue;
        }
        const songCode = existingCodes.has(entry.track.songCode)
          ? await storageRepository.getNextSongCode()
          : entry.track.songCode;
        existingCodes.add(songCode);

        await storageRepository.saveTrackWithMedia(
          { ...entry.track, songCode },
          entry.blob,
          entry.mimeType,
          entry.lyrics,
        );
        addedCount += 1;
      }

      await storageRepository.setSetting(STARTER_SEEDED_SETTING_KEY, true);
      const refreshedTracks = await storageRepository.listTracks();
      set({ tracks: refreshedTracks, isHydrated: true, errorMessage: null });
      return addedCount;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to restore starter songbook.';
      set({ errorMessage: message });
      return 0;
    }
  },

  importFiles: async (fileList) => {
    const allFiles = Array.from(fileList);
    const mediaFiles: File[] = [];
    const guideVocalFiles: File[] = [];
    const lyricFiles: File[] = [];
    const errors: ImportFileError[] = [];

    for (const file of allFiles) {
      if (isMediaFile(file)) {
        if (isGuideVocalStemFile(file)) {
          guideVocalFiles.push(file);
        } else {
          mediaFiles.push(file);
        }
      } else if (isLyricFile(file)) {
        lyricFiles.push(file);
      } else {
        errors.push({
          fileName: file.name,
          reason:
            'Unsupported file format. Select audio, video, .kar/.mid, or .lrc/.elrc/.txt files.',
        });
      }
    }

    // If a vocal stem was dropped alone without an instrumental counterpart in this batch,
    // check if it should pair with an existing track or be treated as standalone audio if unmatched later.
    const lyricsByDirStem = new Map<string, File>();
    const lyricsByStem = new Map<string, File>();
    const consumedLyricFiles = new Set<File>();

    for (const lyricFile of lyricFiles) {
      const { dirStemKey, stemKey, baseDirStemKey, baseStemKey } = getPairingKeys(lyricFile);
      for (const dirKey of [dirStemKey, baseDirStemKey]) {
        if (dirKey) {
          const existing = lyricsByDirStem.get(dirKey);
          if (!existing || lyricPriority(lyricFile) > lyricPriority(existing)) {
            lyricsByDirStem.set(dirKey, lyricFile);
          }
        }
      }
      for (const sKey of [stemKey, baseStemKey]) {
        const existingStem = lyricsByStem.get(sKey);
        if (!existingStem || lyricPriority(lyricFile) > lyricPriority(existingStem)) {
          lyricsByStem.set(sKey, lyricFile);
        }
      }
    }

    const vocalsByDirStem = new Map<string, File>();
    const vocalsByStem = new Map<string, File>();
    const consumedVocalFiles = new Set<File>();

    for (const vocalFile of guideVocalFiles) {
      const { baseDirStemKey, baseStemKey } = getPairingKeys(vocalFile);
      if (baseDirStemKey) {
        vocalsByDirStem.set(baseDirStemKey, vocalFile);
      }
      vocalsByStem.set(baseStemKey, vocalFile);
    }

    const totalWork = mediaFiles.length + lyricFiles.length;
    set({
      isImporting: true,
      importProgress: { completed: 0, total: totalWork, currentFile: null },
      errorMessage: null,
      importErrors: errors,
    });

    const importedTracks: Track[] = [];
    let completed = 0;
    let nextSongCodeNum = Number(await storageRepository.getNextSongCode());

    for (const mediaFile of mediaFiles) {
      set({
        importProgress: {
          completed,
          total: totalWork,
          currentFile: mediaFile.name,
        },
      });

      try {
        const trackId = generateTrackId();
        const songCode = String(nextSongCodeNum).padStart(5, '0');
        nextSongCodeNum += 1;

        const meta = await extractTrackMetadata(mediaFile);
        const { dirStemKey, stemKey, baseDirStemKey, baseStemKey } = getPairingKeys(mediaFile);
        const pairedLyricFile =
          (dirStemKey ? lyricsByDirStem.get(dirStemKey) : undefined) ??
          (baseDirStemKey ? lyricsByDirStem.get(baseDirStemKey) : undefined) ??
          lyricsByStem.get(stemKey) ??
          lyricsByStem.get(baseStemKey);

        let parsedLyrics: LyricsDocument | undefined;
        if (pairedLyricFile) {
          consumedLyricFiles.add(pairedLyricFile);
          try {
            const rawLrc = await readFileText(pairedLyricFile);
            parsedLyrics = parseLrc(rawLrc, {
              id: trackId,
              trackId,
              title: meta.title,
              artist: meta.artist,
              album: meta.album,
              source: 'local-file',
            });
          } catch (lyricErr) {
            errors.push({
              fileName: pairedLyricFile.name,
              reason:
                lyricErr instanceof Error ? lyricErr.message : 'Failed to parse paired lyrics.',
            });
          }
        } else if (meta.sourceType === 'local-midi-kar') {
          try {
            const midiBuf = await mediaFile.arrayBuffer();
            const parsedMidi = parseMidiKaraoke(new Uint8Array(midiBuf), {
              title: meta.title,
              artist: meta.artist,
              trackId,
            });
            if (parsedMidi.lyrics.lines.length > 0 || parsedMidi.lyrics.plainText) {
              parsedLyrics = {
                ...parsedMidi.lyrics,
                id: trackId,
                trackId,
              };
            }
          } catch {
            // Non-fatal: MIDI adapter also extracts lyrics at load time
          }
        }

        const pairedVocalFile =
          (baseDirStemKey ? vocalsByDirStem.get(baseDirStemKey) : undefined) ??
          vocalsByStem.get(baseStemKey);

        const title =
          parsedLyrics?.title && meta.title === stripFileExtension(mediaFile.name)
            ? parsedLyrics.title
            : meta.title;
        const artist =
          parsedLyrics?.artist && meta.artist === 'Local File' ? parsedLyrics.artist : meta.artist;
        const album = meta.album || parsedLyrics?.album;

        const track: Track = {
          id: trackId,
          songCode,
          sourceType: meta.sourceType,
          title,
          artist,
          ...(album ? { album } : {}),
          durationMs: meta.durationMs,
          ...(meta.thumbnailUrl ? { thumbnailUrl: meta.thumbnailUrl } : {}),
          hasBlobInDb: true,
          syncOffsetMs: 0,
          ...(parsedLyrics ? { lyricsId: parsedLyrics.id } : {}),
          isFavorite: false,
          createdAt: Date.now(),
        };

        const mimeType =
          mediaFile.type ||
          (meta.sourceType === 'local-video'
            ? 'video/mp4'
            : meta.sourceType === 'local-midi-kar'
              ? 'audio/midi'
              : 'audio/mpeg');
        await storageRepository.saveTrackWithMedia(track, mediaFile, mimeType, parsedLyrics);

        if (pairedVocalFile) {
          consumedVocalFiles.add(pairedVocalFile);
          await storageRepository.saveGuideVocalBlob(
            track.id,
            pairedVocalFile,
            pairedVocalFile.type || 'audio/mpeg',
          );
        }

        const savedTrack = (await storageRepository.getTrack(track.id)) ?? track;
        importedTracks.push(savedTrack);
      } catch (err) {
        errors.push({
          fileName: mediaFile.name,
          reason: err instanceof Error ? err.message : 'Failed to import media file.',
        });
      }

      completed += 1;
      if (pairedLyricWasCounted(mediaFile, lyricsByDirStem, lyricsByStem, consumedLyricFiles)) {
        completed += 1;
      }
    }

    // Attach remaining guide vocal stems to existing library tracks if matched
    const standaloneVocals = guideVocalFiles.filter((file) => !consumedVocalFiles.has(file));
    if (standaloneVocals.length > 0) {
      const existingTracks = await storageRepository.listTracks();
      for (const vocalFile of standaloneVocals) {
        const matched = findMatchingTrackByStem(existingTracks, normalizeStem(vocalFile.name));
        if (matched) {
          await storageRepository.saveGuideVocalBlob(
            matched.id,
            vocalFile,
            vocalFile.type || 'audio/mpeg',
          );
        }
      }
    }

    // Attach remaining standalone .lrc/.elrc/.txt files to existing library tracks when matched
    let updatedLyricsCount = 0;
    const standaloneLyrics = lyricFiles.filter((file) => !consumedLyricFiles.has(file));
    if (standaloneLyrics.length > 0) {
      const allTracks = await storageRepository.listTracks();
      for (const lyricFile of standaloneLyrics) {
        set({
          importProgress: {
            completed,
            total: totalWork,
            currentFile: lyricFile.name,
          },
        });
        try {
          const rawLrc = await readFileText(lyricFile);
          const previewDoc = parseLrc(rawLrc);
          const matchedTrack = findMatchingTrackByStem(
            allTracks,
            normalizeStem(lyricFile.name),
            previewDoc.title,
          );
          if (matchedTrack) {
            const doc: LyricsDocument = {
              ...previewDoc,
              id: matchedTrack.id,
              trackId: matchedTrack.id,
              title: previewDoc.title || matchedTrack.title,
              artist: previewDoc.artist || matchedTrack.artist,
              source: 'local-file',
            };
            await storageRepository.saveLyrics(doc);
            updatedLyricsCount += 1;

            if (usePlayerStore.getState().activeTrack?.id === matchedTrack.id) {
              usePlayerStore.getState().setLyricsDoc(doc);
            }
          }
        } catch (err) {
          errors.push({
            fileName: lyricFile.name,
            reason: err instanceof Error ? err.message : 'Failed to import lyrics file.',
          });
        }
        completed += 1;
      }
    }

    try {
      const tracks = await storageRepository.listTracks();
      set({
        tracks,
        isHydrated: true,
        isImporting: false,
        importProgress: INITIAL_PROGRESS,
        importErrors: [...errors],
        errorMessage: errors.length > 0 ? `${errors.length} file(s) had import issues.` : null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to refresh library.';
      set({
        isImporting: false,
        importProgress: INITIAL_PROGRESS,
        importErrors: [...errors],
        errorMessage: message,
      });
    }

    return { importedTracks, updatedLyricsCount, errors };
  },

  saveOnlineTrackToSongbook: async (track, options) => {
    const existing =
      get().tracks.find(
        (item) =>
          item.id === track.id ||
          (Boolean(track.youtubeVideoId) && item.youtubeVideoId === track.youtubeVideoId) ||
          (Boolean(track.remoteAudioUrl) && item.remoteAudioUrl === track.remoteAudioUrl),
      ) ?? (await storageRepository.getTrack(track.id));

    const hasPermanentIncomingCode =
      Boolean(track.songCode?.trim()) && !/^9\d{4}$/.test(track.songCode.trim());
    const existingValidCode =
      existing?.songCode && existing.songCode.trim() && !/^9\d{4}$/.test(existing.songCode.trim())
        ? existing.songCode
        : hasPermanentIncomingCode
          ? track.songCode
          : await storageRepository.getNextSongCode();

    const resolvedOffset =
      options?.syncOffsetMs !== undefined
        ? options.syncOffsetMs
        : (track.syncOffsetMs ?? existing?.syncOffsetMs ?? 0);

    const resolvedVerifiedAt =
      options?.verifiedAt ?? existing?.verifiedAt ?? track.verifiedAt;

    const youtubeUrl = getTrackYouTubeUrl(track);
    const savedTrack: Track = {
      ...(existing ?? {}),
      ...track,
      id: existing?.id ?? track.id,
      songCode: existingValidCode,
      ...(youtubeUrl ? { youtubeUrl } : {}),
      syncOffsetMs: resolvedOffset,
      ...(resolvedVerifiedAt !== undefined ? { verifiedAt: resolvedVerifiedAt } : {}),
      ...(options?.lyricsDoc ? { lyricsId: existing?.id ?? track.id } : {}),
      catalogOrigin: existing?.catalogOrigin ?? track.catalogOrigin ?? 'user',
      createdAt: existing?.createdAt ?? track.createdAt ?? Date.now(),
    };

    await storageRepository.saveTrack(savedTrack);
    void supabaseSongbookRepository.upsertSong(savedTrack);
    if (options?.lyricsDoc) {
      await storageRepository.saveLyrics({
        ...options.lyricsDoc,
        id: savedTrack.id,
        trackId: savedTrack.id,
        title: options.lyricsDoc.title || savedTrack.title,
        artist: options.lyricsDoc.artist || savedTrack.artist,
        updatedAt: Date.now(),
      });
    }

    const tracks = await storageRepository.listTracks();
    set({ tracks, isHydrated: true, errorMessage: null });
    return savedTrack;
  },

  recordVerifiedCompletedTrack: async (payload) => {
    const { track, durationMs, syncOffsetMs, lyricsDoc } = payload;
    const existing =
      get().tracks.find(
        (item) =>
          item.id === track.id ||
          (Boolean(track.youtubeVideoId) && item.youtubeVideoId === track.youtubeVideoId) ||
          (Boolean(track.remoteAudioUrl) && item.remoteAudioUrl === track.remoteAudioUrl),
      ) ?? (await storageRepository.getTrack(track.id).catch(() => undefined));

    if (existing) {
      const verifiedAt = existing.verifiedAt ?? Date.now();
      const patch: Partial<Track> = {
        verifiedAt,
        ...(durationMs > 0 && durationMs !== existing.durationMs ? { durationMs } : {}),
        ...(syncOffsetMs !== existing.syncOffsetMs ? { syncOffsetMs } : {}),
      };
      await storageRepository.updateTrack(existing.id, patch).catch(() => {});
      const updatedTrack: Track = { ...existing, ...patch };
      void supabaseSongbookRepository.upsertSong(updatedTrack);
      set((state) => ({
        tracks: state.tracks.map((item) => (item.id === existing.id ? updatedTrack : item)),
      }));
      return { track: updatedTrack, added: false };
    }

    const isPersistableReplaySource =
      Boolean(track.youtubeVideoId) ||
      Boolean(track.remoteAudioUrl) ||
      Boolean(track.hasBlobInDb) ||
      Boolean(track.localFileUri);

    if (!isPersistableReplaySource) {
      return null;
    }

    const saved = await get().saveOnlineTrackToSongbook(
      {
        ...track,
        ...(durationMs > 0 ? { durationMs } : {}),
      },
      {
        syncOffsetMs,
        lyricsDoc,
        verifiedAt: Date.now(),
      },
    );

    useToastStore.getState().showToast({
      title: `Added to Songbook as #${saved.songCode}`,
      description: `${saved.title} verified start-to-end`,
      variant: 'success',
      durationMs: 3500,
    });

    return { track: saved, added: true };
  },

  toggleFavorite: async (trackId) => {
    const current = get().tracks.find((item) => item.id === trackId);
    if (!current) {
      return;
    }
    const nextFavorite = !current.isFavorite;
    set((state) => ({
      tracks: state.tracks.map((item) =>
        item.id === trackId ? { ...item, isFavorite: nextFavorite } : item,
      ),
    }));

    try {
      await storageRepository.updateTrack(trackId, { isFavorite: nextFavorite });
      const updated = get().tracks.find((item) => item.id === trackId);
      if (updated) {
        void supabaseSongbookRepository.upsertSong(updated);
      }
    } catch (error) {
      set((state) => ({
        tracks: state.tracks.map((item) =>
          item.id === trackId ? { ...item, isFavorite: current.isFavorite } : item,
        ),
        errorMessage: error instanceof Error ? error.message : 'Failed to update favorite.',
      }));
    }
  },

  deleteTrack: async (trackId) => {
    try {
      await storageRepository.deleteTrack(trackId);
      void supabaseSongbookRepository.deleteSong(trackId);
      playbackController.unregisterLocalBlob(trackId);

      if (usePlayerStore.getState().activeTrack?.id === trackId) {
        usePlayerStore.getState().reset();
      }

      set((state) => ({
        tracks: state.tracks.filter((item) => item.id !== trackId),
        errorMessage: null,
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete track.';
      set({ errorMessage: message });
    }
  },

  findTrackBySongCode: (code) => {
    const normalized = code.trim();
    if (!normalized) {
      return undefined;
    }
    return get().tracks.find((track) => track.songCode?.trim() === normalized);
  },

  getCatalogSummary: () =>
    get().tracks.map((track) => ({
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
    })),

  setSearchQuery: (searchQuery) => {
    set({ searchQuery });
  },

  setFilter: (filter) => {
    set({ filter });
  },

  clearImportErrors: () => {
    set({ importErrors: [], errorMessage: null });
  },
}));

function pairedLyricWasCounted(
  mediaFile: File,
  lyricsByDirStem: Map<string, File>,
  lyricsByStem: Map<string, File>,
  consumedLyricFiles: Set<File>,
): boolean {
  const { dirStemKey, stemKey, baseDirStemKey, baseStemKey } = getPairingKeys(mediaFile);
  const candidate =
    (dirStemKey ? lyricsByDirStem.get(dirStemKey) : undefined) ??
    (baseDirStemKey ? lyricsByDirStem.get(baseDirStemKey) : undefined) ??
    lyricsByStem.get(stemKey) ??
    lyricsByStem.get(baseStemKey);
  return Boolean(candidate && consumedLyricFiles.has(candidate));
}

registerTrackCompletionHook((payload) => {
  void useLibraryStore.getState().recordVerifiedCompletedTrack(payload);
});

registerSyncOffsetHook((trackId, syncOffsetMs) => {
  useLibraryStore.setState((state) => {
    const idx = state.tracks.findIndex((t) => t.id === trackId);
    if (idx === -1 || state.tracks[idx].syncOffsetMs === syncOffsetMs) {
      return state;
    }
    const nextTracks = [...state.tracks];
    nextTracks[idx] = { ...nextTracks[idx], syncOffsetMs };
    return { tracks: nextTracks };
  });
});
