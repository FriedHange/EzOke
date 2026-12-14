import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadBundledYouTubeCatalog,
  parseBundledCatalogPayload,
  resetBundledCatalogCache,
} from '@/core/storage/bundledCatalog';
import { storageRepository } from '@/core/storage/StorageRepository';
import { SoloSongbookDrawer } from '@/features/host/SoloSongbookDrawer';
import { useLibraryStore } from '@/store/libraryStore';
import { useQueueStore } from '@/store/queueStore';
import type { Track } from '@/types/track';

function resetLibraryState() {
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
}

function makeYoutubeTrack(index: number): Track {
  const code = String(10001 + index).padStart(5, '0');
  const videoId = `Vid${String(index).padStart(8, '0')}`;
  return {
    id: `yt:${videoId}`,
    songCode: code,
    sourceType: 'youtube-pip',
    title: `Song ${index + 1}`,
    artist: `Artist ${index + 1}`,
    durationMs: 200_000,
    youtubeVideoId: videoId,
    youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
    syncOffsetMs: 0,
    isFavorite: false,
    catalogOrigin: 'bundled',
    createdAt: 1_700_000_000_000 - index,
  };
}

describe('Functional Songbook Database & CRUD Drawer', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    resetBundledCatalogCache();
    await storageRepository.clearAllData();
    resetLibraryState();
    useQueueStore.setState({ items: [], history: [], currentQueueId: null });
  });

  afterEach(() => {
    cleanup();
    resetBundledCatalogCache();
    vi.unstubAllGlobals();
  });

  it('parses valid bundled YouTube catalog rows and skips invalid entries', () => {
    const parsed = parseBundledCatalogPayload({
      version: '2026-12-14-v1',
      count: 3,
      rows: [
        ['10011', 'dQw4w9WgXcQ', 'Never Gonna Give You Up', 'Rick Astley', 213],
        ['bad-code', 'dQw4w9WgXcQ', 'Broken', 'Artist', 180],
        ['10012', 'invalid-id', 'Broken ID', 'Artist', 180],
        ['10013', '3JZ_D3ELwOQ', 'Open Arms', 'Journey', 201],
      ],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe('2026-12-14-v1');
    expect(parsed?.tracks).toHaveLength(2);
    expect(parsed?.tracks[0]).toMatchObject({
      id: 'yt:dQw4w9WgXcQ',
      songCode: '10011',
      title: 'Never Gonna Give You Up',
      artist: 'Rick Astley',
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      durationMs: 213_000,
      catalogOrigin: 'bundled',
    });
  });

  it('hydrates bundled catalog into Dexie without overwriting existing user edits or verified flags', async () => {
    await storageRepository.saveTrack({
      id: 'yt:dQw4w9WgXcQ',
      songCode: '10011',
      sourceType: 'youtube-pip',
      title: 'Custom Edited Title',
      artist: 'Custom Artist',
      durationMs: 210_000,
      youtubeVideoId: 'dQw4w9WgXcQ',
      youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      syncOffsetMs: 120,
      isFavorite: true,
      verifiedAt: 1_750_000_000_000,
      catalogOrigin: 'user',
      createdAt: 1_750_000_000_000,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          version: '2026-12-14-v1',
          count: 2,
          rows: [
            ['10011', 'dQw4w9WgXcQ', 'Never Gonna Give You Up', 'Rick Astley', 213],
            ['10011', '3JZ_D3ELwOQ', 'Open Arms', 'Journey', 201],
          ],
        }),
      })),
    );

    const loadedPreview = await loadBundledYouTubeCatalog();
    expect(loadedPreview?.tracks).toHaveLength(2);

    await useLibraryStore.getState().hydrate({
      seedStarterIfEmpty: false,
      seedBundledCatalog: true,
    });

    const tracks = useLibraryStore.getState().tracks;
    expect(tracks).toHaveLength(2);

    const existing = tracks.find((t) => t.youtubeVideoId === 'dQw4w9WgXcQ');
    expect(existing?.title).toBe('Custom Edited Title');
    expect(existing?.isFavorite).toBe(true);
    expect(existing?.verifiedAt).toBe(1_750_000_000_000);

    const inserted = tracks.find((t) => t.youtubeVideoId === '3JZ_D3ELwOQ');
    expect(inserted?.songCode).not.toBe('10011');
    expect(inserted?.youtubeUrl).toBe('https://www.youtube.com/watch?v=3JZ_D3ELwOQ');
  });

  it('supports adding, updating, and deleting YouTube songs via store actions', async () => {
    const badResult = await useLibraryStore.getState().addYouTubeSong({
      youtubeInput: 'not-a-valid-link',
      title: 'Test',
      artist: 'Artist',
    });
    expect(badResult.ok).toBe(false);

    const addResult = await useLibraryStore.getState().addYouTubeSong({
      youtubeInput: 'https://youtu.be/dQw4w9WgXcQ',
      title: 'Never Gonna Give You Up',
      artist: 'Rick Astley',
    });
    expect(addResult.ok).toBe(true);
    if (!addResult.ok) return;

    expect(addResult.value.youtubeVideoId).toBe('dQw4w9WgXcQ');
    expect(addResult.value.youtubeUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(addResult.value.songCode).toBe('10001');

    const updateResult = await useLibraryStore.getState().updateSongDetails(addResult.value.id, {
      title: 'Never Gonna Give You Up (Acoustic)',
      artist: 'Rick Astley',
      youtubeInput: 'https://www.youtube.com/watch?v=3JZ_D3ELwOQ',
      songCode: '10088',
    });
    expect(updateResult.ok).toBe(true);
    if (!updateResult.ok) return;

    expect(updateResult.value.title).toBe('Never Gonna Give You Up (Acoustic)');
    expect(updateResult.value.youtubeVideoId).toBe('3JZ_D3ELwOQ');
    expect(updateResult.value.songCode).toBe('10088');

    const stored = await storageRepository.getTrack(addResult.value.id);
    expect(stored?.title).toBe('Never Gonna Give You Up (Acoustic)');
    expect(stored?.songCode).toBe('10088');

    await useLibraryStore.getState().deleteTrack(addResult.value.id);
    expect(useLibraryStore.getState().tracks).toHaveLength(0);
    expect(await storageRepository.getTrack(addResult.value.id)).toBeUndefined();
  });

  it('paginates large songbook lists in SoloSongbookDrawer', async () => {
    const user = userEvent.setup();
    const manyTracks = Array.from({ length: 75 }, (_, i) => makeYoutubeTrack(i));
    await storageRepository.bulkPutTracks(manyTracks);
    useLibraryStore.setState({ tracks: manyTracks, isHydrated: true });

    render(<SoloSongbookDrawer open onClose={vi.fn()} />);

    expect(screen.getByText('Showing 60 of 75 songs')).toBeInTheDocument();
    expect(screen.getByText('Song 1')).toBeInTheDocument();
    expect(screen.queryByText('Song 70')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /load more songs \(15 remaining\)/i }));
    expect(screen.getByText('Showing 75 of 75 songs')).toBeInTheDocument();
    expect(screen.getByText('Song 70')).toBeInTheDocument();
  });

  it('supports Add YT Song, inline Edit, and two-step Delete in SoloSongbookDrawer', async () => {
    const user = userEvent.setup();
    const starter = makeYoutubeTrack(0);
    await storageRepository.saveTrack(starter);
    useLibraryStore.setState({ tracks: [starter], isHydrated: true });

    render(<SoloSongbookDrawer open onClose={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /add yt song/i }));
    fireEvent.change(screen.getByLabelText(/youtube link or video id/i), {
      target: { value: 'https://www.youtube.com/watch?v=kJQP7kiw5Fk' },
    });
    fireEvent.change(screen.getByLabelText(/^song title$/i), {
      target: { value: 'Despacito' },
    });
    fireEvent.change(screen.getByLabelText(/^singer \/ author$/i), {
      target: { value: 'Luis Fonsi' },
    });
    await user.click(screen.getByRole('button', { name: /save to songbook/i }));

    expect(await screen.findByText('Despacito')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^edit despacito$/i }));
    const editTitleInput = screen
      .getByRole('form', { name: /edit form for despacito/i })
      .querySelector('input') as HTMLInputElement;
    fireEvent.change(editTitleInput, { target: { value: 'Despacito Remix' } });
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByText('Despacito Remix')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^delete despacito remix$/i }));
    await user.click(screen.getByRole('button', { name: /^confirm delete despacito remix$/i }));
    await waitFor(() => {
      expect(screen.queryByText('Despacito Remix')).not.toBeInTheDocument();
    });
  });
});
