import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components';
import type { UnifiedSearchService } from '@/core/search/UnifiedSearchService';
import type { YouTubeSearchService } from '@/core/youtube';
import { SoloSongbookDrawer } from '@/features/host/SoloSongbookDrawer';
import { QueueDrawer, UpNextBanner } from '@/features/queue';
import { VirtualRemotePad } from '@/features/remote';
import { UnifiedSearchPanel, YouTubeSearchView } from '@/features/search';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { useSettingsStore } from '@/store/settingsStore';
import { createAppError } from '@/types/result';
import type { Track } from '@/types/track';

const ORIGINAL_LOAD_TRACK = usePlayerStore.getState().loadTrack;
const ORIGINAL_GET_CURRENT_TIME = usePlayerStore.getState().getCurrentTimeMs;
const ORIGINAL_ADVANCE_NEXT = useQueueStore.getState().advanceNext;
const ORIGINAL_ON_LINE = navigator.onLine;

function setNavigatorOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: online,
  });
}

function makeLocalTrack(id = 'local-1', title = 'Acoustic Drift', songCode = '10001'): Track {
  return {
    id,
    songCode,
    sourceType: 'local-audio',
    title,
    artist: 'Local Artist',
    durationMs: 180000,
    hasBlobInDb: true,
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: 1000,
  };
}

function makeYouTubeTrack(
  videoId = 'abc123',
  title = 'Midnight Karaoke',
  sourceType: 'youtube-pip' | 'youtube-video' = 'youtube-video',
): Track {
  return {
    id: `yt:${videoId}`,
    songCode: '10002',
    sourceType,
    youtubeVideoId: videoId,
    title,
    artist: 'Karaoke Channel',
    durationMs: 215000,
    thumbnailUrl: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg',
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: 2000,
  };
}

function makeRemoteTrack(id = 'ia:sample', title = 'Open Backing Mix'): Track {
  return {
    id,
    songCode: '90001',
    sourceType: 'remote-audio',
    title,
    artist: 'Studio Backing',
    durationMs: 195000,
    remoteAudioUrl: 'https://catalog.example.com/audio/sample-track.mp3',
    remoteProvider: 'Self-Hosted',
    syncOffsetMs: 0,
    isFavorite: false,
    createdAt: 1500,
  };
}

function resetStores() {
  usePlayerStore.setState({
    loadTrack: ORIGINAL_LOAD_TRACK,
    getCurrentTimeMs: ORIGINAL_GET_CURRENT_TIME,
  });
  usePlayerStore.getState().reset();
  useLibraryStore.setState({ tracks: [], isHydrated: true });
  useQueueStore.setState({
    items: [],
    history: [],
    currentQueueId: null,
    advanceNext: ORIGINAL_ADVANCE_NEXT,
  });
  useToastStore.getState().clearToasts();
  useSettingsStore.setState({ preferKaraokeSearchSuffix: true });
  setNavigatorOnline(true);
}

describe('QueueDrawer', () => {
  beforeEach(() => {
    resetStores();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setNavigatorOnline(ORIGINAL_ON_LINE);
  });

  it('renders empty state with navigation actions when queue has no items', async () => {
    const user = userEvent.setup();
    const onJumpToLibrary = vi.fn();
    const onJumpToYouTube = vi.fn();

    render(<QueueDrawer onJumpToLibrary={onJumpToLibrary} onJumpToYouTube={onJumpToYouTube} />);

    expect(screen.getByText(/queue is empty/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /browse songbook/i }));
    await user.click(screen.getByRole('button', { name: /online search/i }));

    expect(onJumpToLibrary).toHaveBeenCalledTimes(1);
    expect(onJumpToYouTube).toHaveBeenCalledTimes(1);
  });

  it('displays songCode, tier badges, move up/down, singer edit, remove, and clear dialog', async () => {
    const user = userEvent.setup();
    const localTrack = makeLocalTrack('local-1', 'Local Ballad', '10001');
    const ytTrack = makeYouTubeTrack('yt-1', 'YouTube Anthem', 'youtube-video');

    usePlayerStore.setState({ loadTrack: vi.fn().mockResolvedValue(undefined) });
    useQueueStore.getState().enqueue(localTrack, 'Maya');
    useQueueStore.getState().enqueue(ytTrack);

    render(<QueueDrawer />);

    expect(screen.getByText('10001')).toBeInTheDocument();
    expect(screen.getByText('10002')).toBeInTheDocument();
    expect(screen.getByText('-1')).toBeInTheDocument();
    expect(screen.getByText('YT Video')).toBeInTheDocument();
    expect(screen.getByText('Maya')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /move youtube anthem up/i }));
    expect(useQueueStore.getState().items.map((item) => item.track.id)).toEqual([
      'yt:yt-1',
      'local-1',
    ]);

    await user.click(screen.getByRole('button', { name: /tag singer for youtube anthem/i }));
    const singerInput = screen.getByLabelText(/singer name for youtube anthem/i);
    fireEvent.change(singerInput, { target: { value: 'Leo' } });
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    expect(useQueueStore.getState().items[0].addedBy).toBe('Leo');

    await user.click(screen.getByRole('button', { name: /remove local ballad from queue/i }));
    expect(useQueueStore.getState().items).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: /clear party queue/i }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /clear queue/i }));

    expect(useQueueStore.getState().items).toHaveLength(0);
    expect(screen.getByText(/queue is empty/i)).toBeInTheDocument();
  });

  it('restricts guest client cancellations to own reservations', async () => {
    const user = userEvent.setup();
    const onCancelItem = vi.fn();
    const mine = makeLocalTrack('t-mine', 'My Song', '10004');
    const theirs = makeLocalTrack('t-theirs', 'Other Song', '10005');

    render(
      <QueueDrawer
        clientId="client-a"
        canManageAll={false}
        onCancelItem={onCancelItem}
        itemsOverride={[
          { queueId: 'q-1', track: mine, addedBy: 'Me', addedByClientId: 'client-a', addedAt: 1 },
          {
            queueId: 'q-2',
            track: theirs,
            addedBy: 'Other',
            addedByClientId: 'client-b',
            addedAt: 2,
          },
        ]}
        currentQueueIdOverride={null}
      />,
    );

    expect(screen.getByRole('button', { name: /remove my song from queue/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /remove other song from queue/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /clear party queue/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /remove my song from queue/i }));
    expect(onCancelItem).toHaveBeenCalledWith('q-1');
  });
});

describe('UpNextBanner', () => {
  beforeEach(() => {
    resetStores();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('appears within final 10s when next queue item exists and triggers Skip now', async () => {
    const user = userEvent.setup();
    const current = makeLocalTrack('local-cur', 'Current Track');
    const next = makeYouTubeTrack('yt-next', 'Next Chorus', 'youtube-video');

    const first = useQueueStore.getState().enqueue(current);
    useQueueStore.getState().enqueue(next, 'Sam');
    useQueueStore.setState({ currentQueueId: first.queueId });

    const advanceSpy = vi.fn().mockResolvedValue(null);
    useQueueStore.setState({ advanceNext: advanceSpy });

    usePlayerStore.setState({
      activeTrack: current,
      status: 'playing',
      durationMs: 180000,
      getCurrentTimeMs: () => 173500,
    });

    render(<UpNextBanner />);

    const banner = await screen.findByRole('status', { name: /up next in queue/i });
    expect(within(banner).getByText(/next chorus/i)).toBeInTheDocument();
    expect(within(banner).getByText('YouTube')).toBeInTheDocument();
    expect(within(banner).getByText('Sam')).toBeInTheDocument();
    expect(within(banner).getByText('7s')).toBeInTheDocument();

    await user.click(within(banner).getByRole('button', { name: /skip now/i }));
    expect(advanceSpy).toHaveBeenCalledTimes(1);
  });

  it('stays hidden when more than 10s remain', () => {
    const current = makeLocalTrack('local-cur', 'Current Track');
    const next = makeYouTubeTrack('yt-next', 'Next Chorus');

    const first = useQueueStore.getState().enqueue(current);
    useQueueStore.getState().enqueue(next);
    useQueueStore.setState({ currentQueueId: first.queueId });

    usePlayerStore.setState({
      activeTrack: current,
      status: 'playing',
      durationMs: 180000,
      getCurrentTimeMs: () => 120000,
    });

    render(<UpNextBanner />);
    expect(screen.queryByRole('status', { name: /up next in queue/i })).not.toBeInTheDocument();
  });
});

describe('YouTubeSearchView (4-tier non-YouTube-first)', () => {
  beforeEach(() => {
    resetStores();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setNavigatorOnline(ORIGINAL_ON_LINE);
  });

  it('shows offline notice and jumps to local library when offline', async () => {
    const user = userEvent.setup();
    setNavigatorOnline(false);
    const onJumpToLibrary = vi.fn();

    const mockUnified = {
      search: vi.fn().mockResolvedValue({
        query: '',
        tier1: [],
        tier2: [],
        tier3: [],
        tier4: [],
        all: [],
        tierErrors: {},
      }),
    } as unknown as UnifiedSearchService;

    render(<YouTubeSearchView onJumpToLibrary={onJumpToLibrary} unifiedService={mockUnified} />);

    expect(screen.getByText(/you are offline/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /open local library/i }));
    expect(onJumpToLibrary).toHaveBeenCalledTimes(1);
  });

  it('renders Self-Hosted -1 Catalog only when tier2 results or catalog URL exist', async () => {
    const user = userEvent.setup();
    const selfHostedTrack = makeRemoteTrack('sh:harana', 'Harana Minus One');

    const unifiedMock = {
      search: vi.fn().mockResolvedValue({
        query: 'Harana',
        tier1: [],
        tier2: [{ tier: 2, track: selfHostedTrack, customThemeReady: true }],
        tier3: [],
        tier4: [],
        all: [],
        tierErrors: {},
      }),
    } as unknown as UnifiedSearchService;

    const mockYtService = {
      isConfigured: () => true,
    } as unknown as YouTubeSearchService;

    render(<YouTubeSearchView searchService={mockYtService} unifiedService={unifiedMock} />);

    fireEvent.change(screen.getByLabelText(/search karaoke tracks/i), {
      target: { value: 'Harana' },
    });
    await user.click(screen.getByRole('button', { name: /^search$/i }));

    expect(await screen.findByText('Self-Hosted -1 Catalog')).toBeInTheDocument();
    expect(screen.getByText('Harana Minus One')).toBeInTheDocument();
    expect(screen.getAllByText('Custom Stage').length).toBeGreaterThan(0);
  });

  it('omits Self-Hosted section when unconfigured, keeps YouTube search open, and badges App Lyrics Ready vs Opens Video', async () => {
    const user = userEvent.setup();
    const ytPipTrack = makeYouTubeTrack('vid-pip', 'Open Arms', 'youtube-pip');
    const ytKaraokeTrack = makeYouTubeTrack('vid-99', 'Unlisted Jam', 'youtube-video');

    const unifiedMock = {
      search: vi.fn().mockResolvedValue({
        query: 'Open Arms',
        tier1: [],
        tier2: [],
        tier3: [
          {
            tier: 3,
            track: ytPipTrack,
            lyricsDoc: {
              id: 'lyr-open-arms',
              trackId: ytPipTrack.id,
              source: 'lrclib',
              isSynced: true,
              lines: [{ startTimeMs: 100, text: 'Open arms lyric line' }],
              rawLrc: '[00:00.10] Open arms lyric line',
              fetchedAt: 1000,
            },
            customThemeReady: true,
          },
        ],
        tier4: [{ tier: 4, track: ytKaraokeTrack, customThemeReady: false }],
        all: [],
        tierErrors: {},
      }),
    } as unknown as UnifiedSearchService;

    const mockYtService = {
      isConfigured: () => true,
    } as unknown as YouTubeSearchService;

    const loadTrackSpy = vi.fn().mockResolvedValue(undefined);
    usePlayerStore.setState({ loadTrack: loadTrackSpy });
    const onPlayTrack = vi.fn();

    render(
      <YouTubeSearchView
        onPlayTrack={onPlayTrack}
        searchService={mockYtService}
        unifiedService={unifiedMock}
      />,
    );

    // Online Karaoke Search and zero-key URL paste are immediately visible (no collapsed accordion)
    expect(
      screen.getByRole('heading', { level: 1, name: /online karaoke search/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/paste youtube link or video id/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search karaoke tracks/i), {
      target: { value: 'Open Arms' },
    });
    fireEvent.change(screen.getByLabelText(/^singer name$/i), {
      target: { value: 'Ava' },
    });
    await user.click(screen.getByRole('button', { name: /^search$/i }));

    const instHeading = await screen.findByText('Open Arms');
    const videoHeading = screen.getByText('Unlisted Jam');
    expect(
      Boolean(instHeading.compareDocumentPosition(videoHeading) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Self-Hosted -1 Catalog hidden when unconfigured and empty
    expect(screen.queryByText(/self-hosted -1 catalog/i)).not.toBeInTheDocument();

    // Clear badges distinguish synced stage lyrics vs full video fallback
    expect(screen.getByText('App Lyrics Ready')).toBeInTheDocument();
    expect(screen.getByText('Custom Stage')).toBeInTheDocument();
    expect(screen.getByText('Opens Video')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /play open arms next/i }));
    expect(useQueueStore.getState().items).toHaveLength(1);
    expect(useQueueStore.getState().items[0].addedBy).toBe('Ava');

    await user.click(screen.getByRole('button', { name: /play open arms now/i }));
    expect(loadTrackSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'yt:vid-pip' }),
      expect.objectContaining({
        autoplay: true,
        singer: 'Ava',
      }),
    );
    expect(onPlayTrack).toHaveBeenCalledWith(expect.objectContaining({ id: 'yt:vid-pip' }));
  });

  it('shows missing API key guide directly and parses title when pasting a YouTube URL without an API key', async () => {
    const user = userEvent.setup();
    const unifiedMock = {
      search: vi.fn().mockResolvedValue({
        query: 'Take On Me',
        tier1: [],
        tier2: [],
        tier3: [],
        tier4: [],
        all: [],
        tierErrors: {
          3: createAppError('VALIDATION_ERROR', 'Missing VITE_YOUTUBE_API_KEY'),
        },
      }),
    } as unknown as UnifiedSearchService;

    const mockYtService = {
      isConfigured: () => false,
    } as unknown as YouTubeSearchService;

    const loadTrackSpy = vi.fn().mockResolvedValue(undefined);
    usePlayerStore.setState({ loadTrack: loadTrackSpy });
    const onPlayTrack = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        title: 'Take On Me Instrumental',
        author_name: 'Karaoke Channel',
        thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      }),
    } as Response);

    render(
      <YouTubeSearchView
        onPlayTrack={onPlayTrack}
        searchService={mockYtService}
        unifiedService={unifiedMock}
      />,
    );

    const input = screen.getByLabelText(/search karaoke tracks/i);
    fireEvent.change(input, { target: { value: 'Take On Me' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    expect(await screen.findByText(/online keyword search unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/keyword search is not set up on this host yet/i)).toBeInTheDocument();
    expect(screen.getByText(/paste youtube link or video id/i)).toBeInTheDocument();

    // Validation check on invalid input
    const pasteInput = screen.getByLabelText(/youtube link or video id/i);
    fireEvent.change(pasteInput, { target: { value: 'not-a-valid-url' } });
    await user.click(screen.getByRole('button', { name: /^play now$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid youtube video url/i);

    // Valid youtu.be URL queues/plays in default Auto (App Lyrics -> Video) mode with cleaned title
    fireEvent.change(pasteInput, { target: { value: 'https://youtu.be/dQw4w9WgXcQ?t=15' } });
    await user.click(screen.getByRole('button', { name: /^play now$/i }));

    expect(loadTrackSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'yt:dQw4w9WgXcQ',
        sourceType: 'youtube-pip',
        youtubeVideoId: 'dQw4w9WgXcQ',
        title: 'Take On Me',
      }),
      expect.objectContaining({ autoplay: true }),
    );
    expect(onPlayTrack).toHaveBeenCalledWith(
      expect.objectContaining({ youtubeVideoId: 'dQw4w9WgXcQ' }),
    );
  });

  it('shows 403 API error recovery directly and supports client-mode Force Video direct URL reserve', async () => {
    const user = userEvent.setup();
    const unifiedMock = {
      search: vi.fn().mockResolvedValue({
        query: 'Spoliarium',
        tier1: [],
        tier2: [],
        tier3: [],
        tier4: [],
        all: [],
        tierErrors: {
          3: createAppError('API_ERROR', 'YouTube Data API v3 request failed (403)'),
        },
      }),
    } as unknown as UnifiedSearchService;

    const mockYtService = {
      isConfigured: () => true,
    } as unknown as YouTubeSearchService;

    const onReserveTrack = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        title: 'Spoliarium Karaoke',
        author_name: 'Pinoy Sing',
      }),
    } as Response);

    render(
      <UnifiedSearchPanel
        searchService={mockYtService}
        unifiedService={unifiedMock}
        onReserveTrack={onReserveTrack}
        canFirstReserve
      />,
    );

    const input = screen.getByLabelText(/search karaoke tracks/i);
    fireEvent.change(input, { target: { value: 'Spoliarium' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    expect(await screen.findByText(/youtube search failed/i)).toBeInTheDocument();
    expect(
      screen.getByText(/could not load online search results right now/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^force video$/i }));
    fireEvent.change(screen.getByLabelText(/youtube link or video id/i), {
      target: { value: 'https://www.youtube.com/watch?v=9bZkp7q19f0' },
    });
    await user.click(screen.getByRole('button', { name: /^1st reserve$/i }));

    expect(onReserveTrack).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'yt:9bZkp7q19f0',
        sourceType: 'youtube-video',
        youtubeVideoId: '9bZkp7q19f0',
        title: 'Spoliarium',
      }),
      'first',
      undefined,
    );
  });
});

describe('SoloSongbookDrawer & VirtualRemotePad', () => {
  beforeEach(() => {
    resetStores();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('filters SoloSongbookDrawer by 5-digit songCode and reserves into queueStore', async () => {
    const user = userEvent.setup();
    const t1 = makeLocalTrack('id-1', 'Tadhana', '10001');
    const t2 = makeLocalTrack('id-2', 'Harana', '10002');
    useLibraryStore.setState({ tracks: [t1, t2], isHydrated: true });

    render(<SoloSongbookDrawer open onClose={vi.fn()} />);

    expect(screen.getByText('Tadhana')).toBeInTheDocument();
    expect(screen.getByText('Harana')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search offline songbook/i), {
      target: { value: '10002' },
    });
    expect(screen.queryByText('Tadhana')).not.toBeInTheDocument();
    expect(screen.getByText('Harana')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^reserve harana$/i }));
    expect(useQueueStore.getState().items).toHaveLength(1);
    expect(useQueueStore.getState().items[0].track.songCode).toBe('10002');
  });

  it('drives 5-digit LED code lookup in VirtualRemotePad and enforces guest vs host permissions', async () => {
    const user = userEvent.setup();
    const song = makeLocalTrack('id-9', 'Kundiman', '10009');
    useLibraryStore.setState({ tracks: [song], isHydrated: true });

    const onReserveCode = vi.fn();
    const { rerender } = render(
      <VirtualRemotePad
        role="guest"
        allowGuestRemoteControls={false}
        onReserveCode={onReserveCode}
      />,
    );

    // Guest cannot 1st reserve or click transport Play
    expect(screen.queryByRole('button', { name: /1st reserve/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^play$/i })).toBeDisabled();

    // Enter 10009 on numpad
    for (const digit of ['1', '0', '0', '0', '9']) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${digit}$`) }));
    }

    expect(screen.getByText(/kundiman — local artist/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^reserve$/i }));
    expect(onReserveCode).toHaveBeenCalledWith(
      expect.objectContaining({ songCode: '10009' }),
      'normal',
    );

    // Host role enables 1ST RESERVE and transport
    rerender(<VirtualRemotePad role="host" />);
    expect(screen.getByRole('button', { name: /1st reserve/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^play$/i })).toBeEnabled();
  });
});
