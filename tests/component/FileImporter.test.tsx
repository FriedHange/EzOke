import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components';
import { db } from '@/core/storage/db';
import { storageRepository } from '@/core/storage/StorageRepository';
import { FileImporter } from '@/features/library/FileImporter';
import { LibraryView } from '@/features/library/LibraryView';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';

const ORIGINAL_INNER_WIDTH = window.innerWidth;
const ORIGINAL_IMPORT_FILES = useLibraryStore.getState().importFiles;
const ORIGINAL_LOAD_TRACK = usePlayerStore.getState().loadTrack;

function createSampleTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    songCode: '10001',
    sourceType: 'local-audio',
    title: 'Neon Highway',
    artist: 'The Synths',
    album: 'Night Drive',
    durationMs: 185000,
    hasBlobInDb: true,
    syncOffsetMs: 0,
    lyricsId: 'track-1',
    isFavorite: false,
    createdAt: 1000,
    ...overrides,
  };
}

async function resetDbAndStores() {
  usePlayerStore.setState({ loadTrack: ORIGINAL_LOAD_TRACK });
  usePlayerStore.getState().reset();
  useQueueStore.setState({ items: [], history: [], currentQueueId: null });
  useToastStore.getState().clearToasts();
  await db.tracks.clear();
  await db.mediaBlobs.clear();
  await db.lyrics.clear();
  await db.settings.clear();

  useLibraryStore.setState({
    tracks: [],
    isHydrated: true,
    isImporting: false,
    importProgress: { completed: 0, total: 0, currentFile: null },
    searchQuery: '',
    filter: 'all',
    errorMessage: null,
    importErrors: [],
    importFiles: ORIGINAL_IMPORT_FILES,
  });
}

describe('FileImporter', () => {
  beforeEach(async () => {
    await resetDbAndStores();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: ORIGINAL_INNER_WIDTH,
    });
  });

  it('invokes libraryStore.importFiles with paired song.mp3 and song.lrc from multi-file picker', async () => {
    const user = userEvent.setup();
    const importSpy = vi.fn().mockResolvedValue({
      importedTracks: [createSampleTrack({ title: 'song' })],
      updatedLyricsCount: 0,
      errors: [],
    });
    useLibraryStore.setState({ importFiles: importSpy });

    render(<FileImporter />);

    const multiFileInput = screen.getByLabelText(
      /import audio, video, or lyrics files/i,
    ) as HTMLInputElement;
    const folderInput = screen.getByLabelText(
      /import folder of media and lyrics files/i,
    ) as HTMLInputElement;

    expect(multiFileInput.multiple).toBe(true);
    expect(multiFileInput.accept).toContain('.kar');
    expect(folderInput.hasAttribute('webkitdirectory')).toBe(true);

    const mp3File = new File(['audio-bytes'], 'song.mp3', { type: 'audio/mpeg' });
    const lrcFile = new File(['[00:05.00]Hello stage'], 'song.lrc', { type: 'text/plain' });

    await user.upload(multiFileInput, [mp3File, lrcFile]);

    expect(importSpy).toHaveBeenCalledTimes(1);
    const passedFiles = Array.from(importSpy.mock.calls[0][0] as FileList | File[]);
    expect(passedFiles.map((file) => file.name)).toEqual(['song.mp3', 'song.lrc']);
  });

  it('pairs dropped song.mp3 and song.lrc into libraryStore and IndexedDB', async () => {
    render(<FileImporter />);

    const dropzone = screen.getByRole('region', { name: /local media importer/i });
    const mp3File = new File(['audio-bytes'], 'Artist - Midnight Song.mp3', {
      type: 'audio/mpeg',
    });
    const lrcFile = new File(
      ['[00:04.00]First line\n[00:08.50]Second line'],
      'Artist - Midnight Song.lrc',
      { type: 'text/plain' },
    );

    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [mp3File, lrcFile],
      },
    });

    await waitFor(
      () => {
        expect(useLibraryStore.getState().tracks).toHaveLength(1);
      },
      { timeout: 5000 },
    );

    const [savedTrack] = useLibraryStore.getState().tracks;
    expect(savedTrack.title).toBe('Midnight Song');
    expect(savedTrack.artist).toBe('Artist');
    expect(savedTrack.lyricsId).toBe(savedTrack.id);

    const storedLyrics = await storageRepository.getLyricsByTrackId(savedTrack.id);
    expect(storedLyrics?.isSynced).toBe(true);
    expect(storedLyrics?.lines).toHaveLength(2);
  });

  it('shows progress bar while importing and displays dismissible error summary for unsupported files', async () => {
    const user = userEvent.setup();
    render(<FileImporter />);

    const dropzone = screen.getByRole('region', { name: /local media importer/i });
    const unsupported = new File(['%PDF-1.4'], 'sheet.pdf', { type: 'application/pdf' });

    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [unsupported],
      },
    });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/sheet\.pdf/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /dismiss import errors/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    act(() => {
      useLibraryStore.setState({
        isImporting: true,
        importProgress: { completed: 1, total: 3, currentFile: 'track2.mp3' },
      });
    });

    const status = await screen.findByRole('status');
    expect(within(status).getByText(/importing track2\.mp3/i)).toBeInTheDocument();
    expect(within(status).getByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /file import progress/i })).toBeInTheDocument();
  });
});

describe('LibraryView', () => {
  beforeEach(async () => {
    await resetDbAndStores();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: ORIGINAL_INNER_WIDTH,
    });
  });

  it('filters tracks by search query and category chips (All, Favorites, Audio, Video)', async () => {
    const user = userEvent.setup();
    const audioFav = createSampleTrack({
      id: 't-audio-fav',
      title: 'Starlight Ballad',
      artist: 'Clara',
      sourceType: 'local-audio',
      isFavorite: true,
      lyricsId: 't-audio-fav',
    });
    const videoPlain = createSampleTrack({
      id: 't-video-plain',
      title: 'City Lights Live',
      artist: 'Metro Band',
      sourceType: 'local-video',
      isFavorite: false,
      lyricsId: 't-video-plain',
    });
    const audioNone = createSampleTrack({
      id: 't-audio-none',
      title: 'Instrumental Jam',
      artist: 'Soloist',
      sourceType: 'local-audio',
      isFavorite: false,
      lyricsId: undefined,
    });

    const plainLyrics: LyricsDocument = {
      id: 't-video-plain',
      trackId: 't-video-plain',
      title: 'City Lights Live',
      artist: 'Metro Band',
      isSynced: false,
      lines: [],
      plainText: 'Unsynced verse',
      source: 'local-file',
      updatedAt: 1000,
    };

    await storageRepository.saveTrack(audioFav);
    await storageRepository.saveTrack(videoPlain);
    await storageRepository.saveTrack(audioNone);
    await storageRepository.saveLyrics(plainLyrics);

    useLibraryStore.setState({
      tracks: [audioFav, videoPlain, audioNone],
      isHydrated: true,
    });

    render(<LibraryView />);

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Starlight Ballad')).toBeInTheDocument();
    expect(screen.getByText('City Lights Live')).toBeInTheDocument();
    expect(screen.getByText('Instrumental Jam')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Plain')).toBeInTheDocument();
    });
    expect(screen.getByText('Synced')).toBeInTheDocument();
    expect(screen.getByText('None')).toBeInTheDocument();

    const filterGroup = screen.getByRole('group', { name: /filter library tracks/i });

    await user.click(within(filterGroup).getByRole('button', { name: /favorites/i }));
    expect(screen.getByText('Starlight Ballad')).toBeInTheDocument();
    expect(screen.queryByText('City Lights Live')).not.toBeInTheDocument();

    await user.click(within(filterGroup).getByRole('button', { name: /video/i }));
    expect(screen.getByText('City Lights Live')).toBeInTheDocument();
    expect(screen.queryByText('Starlight Ballad')).not.toBeInTheDocument();

    await user.click(within(filterGroup).getByRole('button', { name: /all/i }));
    const searchInput = screen.getByLabelText(/search local library/i);
    fireEvent.change(searchInput, { target: { value: 'Metro' } });
    expect(screen.getByText('City Lights Live')).toBeInTheDocument();
    expect(screen.queryByText('Starlight Ballad')).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'Does Not Exist' } });
    expect(screen.getByText(/no matching tracks/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /reset filters/i }));
    expect(screen.getByText('Starlight Ballad')).toBeInTheDocument();
  });

  it('toggles favorite, triggers Play Now, and deletes track via ConfirmDialog', async () => {
    const user = userEvent.setup();
    const track = createSampleTrack({
      id: 'track-del',
      title: 'Acoustic Morning',
      artist: 'Elena',
      isFavorite: false,
    });

    await storageRepository.saveTrackWithMedia(
      track,
      new Blob(['audio'], { type: 'audio/mpeg' }),
      'audio/mpeg',
    );
    useLibraryStore.setState({ tracks: [track], isHydrated: true });

    const loadTrackSpy = vi.fn().mockResolvedValue(undefined);
    usePlayerStore.setState({ loadTrack: loadTrackSpy });
    const onPlayTrack = vi.fn();

    render(<LibraryView onPlayTrack={onPlayTrack} />);

    const favButton = screen.getByRole('button', { name: /add acoustic morning to favorites/i });
    expect(favButton).toHaveAttribute('aria-pressed', 'false');
    await user.click(favButton);

    await waitFor(() => {
      expect(useLibraryStore.getState().tracks[0].isFavorite).toBe(true);
    });
    expect(
      screen.getByRole('button', { name: /remove acoustic morning from favorites/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /^play acoustic morning$/i }));
    expect(loadTrackSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'track-del' }),
      expect.objectContaining({
        autoplay: true,
      }),
    );
    expect(onPlayTrack).toHaveBeenCalledWith(expect.objectContaining({ id: 'track-del' }));

    expect(useQueueStore.getState().items).toHaveLength(1);

    const queueButton = screen.getByRole('button', { name: /add acoustic morning to queue/i });
    expect(queueButton).toBeEnabled();
    await user.click(queueButton);
    expect(useQueueStore.getState().items).toHaveLength(2);
    expect(useQueueStore.getState().items[1].track.id).toBe('track-del');

    const playNextButton = screen.getByRole('button', { name: /play acoustic morning next/i });
    await user.click(playNextButton);
    expect(useQueueStore.getState().items).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: /delete acoustic morning/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/acoustic morning/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useLibraryStore.getState().tracks).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: /delete acoustic morning/i }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /delete track/i }),
    );

    await waitFor(() => {
      expect(useLibraryStore.getState().tracks).toHaveLength(0);
    });
    expect(await storageRepository.getTrack('track-del')).toBeUndefined();
    expect(screen.getByText(/your offline library is empty/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /restore starter songs/i })).toBeInTheDocument();
  });

  it('renders mobile card layout below 1024px without table overflow', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });

    const track = createSampleTrack({ id: 'mobile-1', title: 'Pocket Stage' });
    useLibraryStore.setState({ tracks: [track], isHydrated: true });

    render(<LibraryView />);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText('Pocket Stage')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^play pocket stage$/i })).toBeInTheDocument();
  });
});
