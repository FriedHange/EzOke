import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LyricsCandidate } from '@/core/lyrics/LyricsProvider';
import { ok } from '@/types/result';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';
import { usePlayerStore } from '@/store/playerStore';
import { LyricsSearchModal } from './LyricsSearchModal';
import { SyncEditorModal } from './SyncEditorModal';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_TRACK: Track = {
  id: 'track-phase3',
  songCode: '10001',
  sourceType: 'local-audio',
  title: 'Midnight Song',
  artist: 'Studio Band',
  durationMs: 180000,
  syncOffsetMs: 0,
  isFavorite: false,
  createdAt: 1000,
};

const CANDIDATE_DOC: LyricsDocument = {
  id: 'lrclib-42',
  title: 'Midnight Song',
  artist: 'Studio Band',
  isSynced: true,
  rawLrc: '[00:10.00]Line one\n[00:20.00]Line two',
  lines: [
    { timeMs: 10000, text: 'Line one' },
    { timeMs: 20000, text: 'Line two' },
  ],
  source: 'lrclib',
  updatedAt: 1000,
};

describe('LyricsSearchModal', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    usePlayerStore.setState({
      activeTrack: SAMPLE_TRACK,
      durationMs: 180000,
      lyricsDoc: null,
      status: 'paused',
    });
  });

  it('shows offline notice and disables search when offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    render(<LyricsSearchModal open onClose={vi.fn()} />);

    expect(screen.getByText(/You are offline/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
  });

  it('searches candidates, previews synced lines, and applies selected lyrics', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const candidate: LyricsCandidate = {
      id: 'lrclib:42',
      title: 'Midnight Song',
      artist: 'Studio Band',
      durationSec: 181,
      isSynced: true,
      source: 'lrclib',
      document: CANDIDATE_DOC,
    };

    const searchSpy = vi.fn().mockResolvedValue(ok([candidate]));
    const applySpy = vi.fn().mockResolvedValue(ok(CANDIDATE_DOC));

    usePlayerStore.setState({
      searchLyricsCandidates: searchSpy,
      applyLyrics: applySpy,
    });

    render(<LyricsSearchModal open onClose={onClose} />);

    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(searchSpy).toHaveBeenCalledWith('Midnight Song', 'Studio Band', 180);
    expect(await screen.findByText('Line one')).toBeInTheDocument();
    expect(screen.getByText('2 lines')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Use these lyrics' }));
    expect(applySpy).toHaveBeenCalledWith(CANDIDATE_DOC);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pre-fills clean parsed title and artist for YouTube tracks instead of channel noise', () => {
    usePlayerStore.setState({
      activeTrack: {
        id: 'yt-1',
        songCode: '10099',
        sourceType: 'youtube-pip',
        youtubeVideoId: 'dQw4w9WgXcQ',
        title: 'Open Arms - Journey (Karaoke Version) [HD]',
        artist: 'Sing King',
        durationMs: 210000,
        syncOffsetMs: 0,
        isFavorite: false,
        createdAt: 1000,
      },
    });

    render(<LyricsSearchModal open onClose={vi.fn()} />);

    const titleInput = screen.getByLabelText('Song title') as HTMLInputElement;
    const artistInput = screen.getByLabelText('Artist') as HTMLInputElement;

    expect(titleInput.value).toBe('Open Arms');
    expect(artistInput.value).toBe('Journey');
    expect(titleInput.value).not.toMatch(/Karaoke/i);
    expect(artistInput.value).not.toMatch(/Sing King/i);
  });

  it('prefers canonical title and artist from loaded lyricsDoc when available', () => {
    usePlayerStore.setState({
      activeTrack: {
        id: 'yt-3',
        songCode: '10101',
        sourceType: 'youtube-pip',
        youtubeVideoId: 'dQw4w9WgXcQ',
        title: 'Air Supply - Here I Am',
        artist: 'Unknown Artist',
        durationMs: 210000,
        syncOffsetMs: 0,
        isFavorite: false,
        createdAt: 1000,
      },
      lyricsDoc: {
        id: 'yt-3',
        trackId: 'yt-3',
        title: 'Here I Am',
        artist: 'Air Supply',
        isSynced: true,
        lines: [{ timeMs: 1000, text: 'Here I am' }],
        source: 'lrclib',
        updatedAt: 1000,
      },
    });

    render(<LyricsSearchModal open onClose={vi.fn()} />);

    const titleInput = screen.getByLabelText('Song title') as HTMLInputElement;
    const artistInput = screen.getByLabelText('Artist') as HTMLInputElement;
    expect(titleInput.value).toBe('Here I Am');
    expect(artistInput.value).toBe('Air Supply');
  });

  it('extracts bracketed Air Supply artist, strips SYNCTUNADO channel, and swaps fields', async () => {
    const user = userEvent.setup();
    usePlayerStore.setState({
      activeTrack: {
        id: 'yt-2',
        songCode: '10100',
        sourceType: 'youtube-pip',
        youtubeVideoId: 'aqz-KE-bpKQ',
        title: 'HERE I AM [ AIR SUPPLY ] INSTRUMENTAL | MINUS ONE',
        artist: 'SYNCTUNADO',
        durationMs: 220000,
        syncOffsetMs: 0,
        isFavorite: false,
        createdAt: 1000,
      },
    });

    render(<LyricsSearchModal open onClose={vi.fn()} />);

    const titleInput = screen.getByLabelText('Song title') as HTMLInputElement;
    const artistInput = screen.getByLabelText('Artist') as HTMLInputElement;

    expect(titleInput.value).toBe('HERE I AM');
    expect(artistInput.value).toBe('AIR SUPPLY');
    expect(artistInput.value).not.toMatch(/SYNCTUNADO/i);

    await user.click(screen.getByRole('button', { name: 'Swap song title and artist' }));
    expect(titleInput.value).toBe('AIR SUPPLY');
    expect(artistInput.value).toBe('HERE I AM');
  });
});

describe('SyncEditorModal', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      activeTrack: SAMPLE_TRACK,
      durationMs: 180000,
      status: 'paused',
      lyricsDoc: {
        id: SAMPLE_TRACK.id,
        trackId: SAMPLE_TRACK.id,
        title: SAMPLE_TRACK.title,
        artist: SAMPLE_TRACK.artist,
        isSynced: false,
        lines: [],
        plainText: 'First verse\nSecond verse',
        source: 'manual',
        updatedAt: 1000,
      },
      getCurrentTimeMs: () => 12500,
    });
  });

  it('stamps timestamps in Tap-to-Sync mode and saves updated LyricsDocument', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const applySpy = vi.fn().mockImplementation(async (doc: LyricsDocument) => ok(doc));
    usePlayerStore.setState({ applyLyrics: applySpy });

    render(<SyncEditorModal open onClose={onClose} />);

    await user.click(screen.getByRole('button', { name: /Tap Next Line/i }));

    expect(screen.getByText('00:12.50')).toBeInTheDocument();
    expect(screen.getByText('1/2 stamped')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save lyrics' }));
    expect(applySpy).toHaveBeenCalledTimes(1);
    const savedDoc = applySpy.mock.calls[0][0] as LyricsDocument;
    expect(savedDoc.isSynced).toBe(true);
    expect(savedDoc.lines).toEqual([{ timeMs: 12500, text: 'First verse' }]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('switches to Lyrics Text mode, validates parse count, and exports .lrc', async () => {
    const user = userEvent.setup();
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:lrc-test');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    render(<SyncEditorModal open onClose={vi.fn()} />);

    await user.click(screen.getByRole('tab', { name: 'Lyrics Text' }));
    const textarea = screen.getByLabelText('Lyrics Text / Enhanced LRC source');
    fireEvent.change(textarea, {
      target: { value: '[00:05.00]Hello\n[00:10.00]World' },
    });

    expect(screen.getByText('2 synced lines')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Export .lrc' }));
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:lrc-test');
  });
});
