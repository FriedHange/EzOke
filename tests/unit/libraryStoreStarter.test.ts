import { beforeEach, describe, expect, it } from 'vitest';
import { STARTER_SONGBOOK_COUNT } from '@/core/storage/starterSongbook';
import { storageRepository } from '@/core/storage/StorageRepository';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';

describe('libraryStore starter songbook seeding & settingsStore startupRolePreference', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await storageRepository.clearAllData();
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

  it('seeds 10 starter .kar tracks once on empty DB and does not re-seed after deletion', async () => {
    await useLibraryStore.getState().hydrate();

    const seededTracks = useLibraryStore.getState().tracks;
    expect(seededTracks).toHaveLength(STARTER_SONGBOOK_COUNT);
    expect(await storageRepository.getSetting<boolean>('starterCatalogSeeded')).toBe(true);

    const bahayKubo = useLibraryStore.getState().findTrackBySongCode('10001');
    expect(bahayKubo?.title).toBe('Bahay Kubo');
    expect(bahayKubo?.sourceType).toBe('local-midi-kar');
    expect(await storageRepository.getMediaBlob(bahayKubo!.id)).not.toBeNull();
    const lyrics = await storageRepository.getLyricsByTrackId(bahayKubo!.id);
    expect(lyrics?.isSynced).toBe(true);
    expect(lyrics?.lines[0]?.words?.length).toBeGreaterThan(0);

    // Delete 2 starter tracks and re-hydrate -> must NOT re-seed deleted items
    const happyBirthday = useLibraryStore.getState().findTrackBySongCode('10010')!;
    await useLibraryStore.getState().deleteTrack(bahayKubo!.id);
    await useLibraryStore.getState().deleteTrack(happyBirthday.id);
    expect(useLibraryStore.getState().tracks).toHaveLength(8);

    useLibraryStore.setState({ tracks: [], isHydrated: false });
    await useLibraryStore.getState().hydrate();
    expect(useLibraryStore.getState().tracks).toHaveLength(8);
    expect(useLibraryStore.getState().findTrackBySongCode('10001')).toBeUndefined();

    // restoreStarterSongbook restores only the 2 missing tracks without duplicating existing 8
    const addedCount = await useLibraryStore.getState().restoreStarterSongbook();
    expect(addedCount).toBe(2);
    expect(useLibraryStore.getState().tracks).toHaveLength(10);
    expect(useLibraryStore.getState().findTrackBySongCode('10001')?.title).toBe('Bahay Kubo');

    // Calling restore again adds 0 duplicates
    expect(await useLibraryStore.getState().restoreStarterSongbook()).toBe(0);
    expect(useLibraryStore.getState().tracks).toHaveLength(10);
  });

  it('persists startupRolePreference across reload/hydrate', async () => {
    expect(useSettingsStore.getState().startupRolePreference).toBe('ask');

    useSettingsStore.getState().setStartupRolePreference('join');
    expect(useSettingsStore.getState().startupRolePreference).toBe('join');
    await new Promise((resolve) => setTimeout(resolve, 25));

    window.localStorage.clear();
    useSettingsStore.setState({ startupRolePreference: 'ask', isHydrated: false });
    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState().startupRolePreference).toBe('join');
    expect(useSettingsStore.getState().isHydrated).toBe(true);
  });
});
