import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playbackController } from '@/core/adapters/PlaybackController';
import { storageRepository } from '@/core/storage/StorageRepository';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useSettingsStore } from '@/store/settingsStore';

function createTextFile(content: string, name: string, type: string): File {
  const file = new File([content], name, { type });
  Object.defineProperty(file, 'text', {
    value: async () => content,
    configurable: true,
  });
  return file;
}

describe('Phase 2 persistence (libraryStore + playerStore + settingsStore + StorageRepository)', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    await storageRepository.clearAllData();
    usePlayerStore.getState().reset();
    useSettingsStore.getState().resetSettings();
    useLibraryStore.setState({
      tracks: [],
      isHydrated: false,
      isImporting: false,
      importProgress: { completed: 0, total: 0, currentFile: null },
      searchQuery: '',
      filter: 'all',
      errorMessage: null,
      importErrors: [],
    });
  });

  it('imports paired media + .lrc files, skips unsupported files, and persists across reload', async () => {
    const audioFile = new File(['mock-mp3-bytes'], 'Neon Band - Midnight Stage.mp3', {
      type: 'audio/mpeg',
    });
    const lrcFile = createTextFile(
      '[00:04.00] Lights up on stage\n[00:09.50] Sing every word',
      'Neon Band - Midnight Stage.lrc',
      'text/plain',
    );
    const badFile = new File(['not-audio'], 'cover.png', { type: 'image/png' });

    const result = await useLibraryStore.getState().importFiles([audioFile, lrcFile, badFile]);

    expect(result.importedTracks).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].fileName).toBe('cover.png');

    const imported = result.importedTracks[0];
    expect(imported.title).toBe('Midnight Stage');
    expect(imported.artist).toBe('Neon Band');
    expect(imported.hasBlobInDb).toBe(true);
    expect(imported.lyricsId).toBe(imported.id);

    // Simulate fresh browser reload by clearing in-memory Zustand state and re-hydrating from Dexie
    useLibraryStore.setState({ tracks: [], isHydrated: false });
    await useLibraryStore.getState().hydrate();

    const hydratedTracks = useLibraryStore.getState().tracks;
    expect(hydratedTracks).toHaveLength(1);
    expect(hydratedTracks[0].id).toBe(imported.id);

    const storedBlob = await storageRepository.getMediaBlob(imported.id);
    expect(storedBlob).not.toBeNull();

    const storedLyrics = await storageRepository.getLyricsByTrackId(imported.id);
    expect(storedLyrics?.isSynced).toBe(true);
    expect(storedLyrics?.lines).toHaveLength(2);
  });

  it('persists syncOffsetMs, lyrics lookup, and settings across reload', async () => {
    const audioFile = new File(['mock-mp3-bytes'], 'Solo - Echoes.mp3', {
      type: 'audio/mpeg',
    });
    const lrcFile = createTextFile('[00:02.00] Echoing line', 'Solo - Echoes.lrc', 'text/plain');

    const { importedTracks } = await useLibraryStore.getState().importFiles([audioFile, lrcFile]);
    const track = importedTracks[0];

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    vi.spyOn(playbackController, 'getDurationMs').mockReturnValue(125000);
    vi.spyOn(playbackController, 'supportsAudioDsp').mockReturnValue(true);

    await usePlayerStore.getState().loadTrack(track);
    expect(usePlayerStore.getState().lyricsDoc?.lines[0].text).toBe('Echoing line');

    usePlayerStore.getState().setSyncOffsetMs(600);
    // Allow fire-and-forget Dexie update to settle
    await new Promise((resolve) => setTimeout(resolve, 25));

    // Reset player store (simulate reload) and load stale track reference
    usePlayerStore.getState().reset();
    await usePlayerStore.getState().loadTrack(track);

    expect(usePlayerStore.getState().syncOffsetMs).toBe(600);
    expect(usePlayerStore.getState().lyricsDoc?.lines[0].text).toBe('Echoing line');

    // Settings persistence across localStorage wipe + IndexedDB hydrate
    useSettingsStore.getState().setTheme('light');
    useSettingsStore.getState().setLyricFontScale(1.35);
    await new Promise((resolve) => setTimeout(resolve, 25));

    window.localStorage.clear();
    useSettingsStore.setState({ theme: 'dark', lyricFontScale: 1.0, isHydrated: false });
    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState().theme).toBe('light');
    expect(useSettingsStore.getState().lyricFontScale).toBe(1.35);
    expect(useSettingsStore.getState().isHydrated).toBe(true);
  });

  it('toggles favorites and deletes track + blob + lyrics atomically', async () => {
    const audioFile = new File(['mock-mp3-bytes'], 'Track One.mp3', { type: 'audio/mpeg' });
    const lrcFile = createTextFile('[00:01.00] Line', 'Track One.lrc', 'text/plain');

    const { importedTracks } = await useLibraryStore.getState().importFiles([audioFile, lrcFile]);
    const track = importedTracks[0];

    await useLibraryStore.getState().toggleFavorite(track.id);
    expect(useLibraryStore.getState().tracks[0].isFavorite).toBe(true);
    expect((await storageRepository.getTrack(track.id))?.isFavorite).toBe(true);

    vi.spyOn(playbackController, 'load').mockResolvedValue();
    const unregisterSpy = vi.spyOn(playbackController, 'unregisterLocalBlob');
    await usePlayerStore.getState().loadTrack(track);

    await useLibraryStore.getState().deleteTrack(track.id);

    expect(unregisterSpy).toHaveBeenCalledWith(track.id);
    expect(useLibraryStore.getState().tracks).toHaveLength(0);
    expect(usePlayerStore.getState().activeTrack).toBeNull();
    expect(await storageRepository.getTrack(track.id)).toBeUndefined();
    expect(await storageRepository.getMediaBlob(track.id)).toBeNull();
    expect(await storageRepository.getLyricsByTrackId(track.id)).toBeUndefined();
  });
});
