import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileBottomSheet } from '@/components';
import { DEFAULT_STAGE_THEME, useThemeStore } from '@/core/theme/themeStore';
import { RoleChoiceModal } from '@/features/host/RoleChoiceModal';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { Track } from '@/types/track';
import { KeypadSheet } from './KeypadSheet';
import { MobileMoreSheet, MobileStageControls } from './MobileStageControls';
import { VideokeTopOsd } from './VideokeTopOsd';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_TRACK: Track = {
  id: 'starter-10001',
  songCode: '10001',
  title: 'Bahay Kubo',
  artist: 'Traditional Filipino',
  sourceType: 'local-midi-kar',
  durationMs: 64000,
  syncOffsetMs: 0,
  isFavorite: false,
  createdAt: 1000,
};

describe('Mobile Videoke UI (M1–M5 + RoleChoiceModal)', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/host');
    useThemeStore.setState({ ...DEFAULT_STAGE_THEME });
    usePlayerStore.setState({
      activeTrack: null,
      status: 'idle',
      durationMs: 0,
      getCurrentTimeMs: () => 0,
    });
    useQueueStore.setState({
      items: [],
      currentQueueId: null,
    });
    useLibraryStore.setState({
      tracks: [SAMPLE_TRACK],
      findTrackBySongCode: (code) => (code === '10001' ? SAMPLE_TRACK : undefined),
    });
    useSettingsStore.setState({
      startupRolePreference: 'ask',
    });
  });

  it('renders MobileBottomSheet with dialog semantics and Escape dismissal', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <MobileBottomSheet open onClose={onClose} title="Test Sheet">
        <p>Sheet content</p>
      </MobileBottomSheet>,
    );

    expect(screen.getByRole('dialog', { name: 'Test Sheet' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders VideokeTopOsd mobile Join TV and QR pills plus Standby / Next badge', async () => {
    const user = userEvent.setup();
    const onOpenRoom = vi.fn();

    useQueueStore.setState({
      items: [{ queueId: 'q-1', track: SAMPLE_TRACK, addedAt: 1000 }],
      currentQueueId: null,
    });

    render(<VideokeTopOsd roomId="ABCD1234" onOpenRoom={onOpenRoom} onOpenQueue={vi.fn()} />);

    expect(screen.getByText('Standby')).toBeInTheDocument();
    expect(screen.getByText('Next: 10001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Join a TV Host' })).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Manage room ABCD1234' })[0]!);
    expect(onOpenRoom).toHaveBeenCalledTimes(1);
  });

  it('shows compact playback transport only when activeTrack is loaded and toggles More score', async () => {
    const user = userEvent.setup();
    const onToggleLyrics = vi.fn();

    const { rerender } = render(
      <MobileStageControls
        activeTab={null}
        isFullscreen={false}
        lyricsVisible
        queueCount={2}
        onToggleLyrics={onToggleLyrics}
        onToggleFullscreen={vi.fn()}
        onOpenSongbook={vi.fn()}
        onOpenKeypad={vi.fn()}
        onOpenQueue={vi.fn()}
        onOpenMore={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText('Mobile playback transport')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Songbook/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Keypad/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Queue/i })).toHaveTextContent('2');
    expect(screen.getByRole('button', { name: /More/i })).toBeInTheDocument();

    usePlayerStore.setState({ activeTrack: SAMPLE_TRACK, status: 'paused', durationMs: 64000 });
    rerender(
      <MobileStageControls
        activeTab={null}
        isFullscreen={false}
        lyricsVisible
        queueCount={2}
        onToggleLyrics={onToggleLyrics}
        onToggleFullscreen={vi.fn()}
        onOpenSongbook={vi.fn()}
        onOpenKeypad={vi.fn()}
        onOpenQueue={vi.fn()}
        onOpenMore={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Mobile playback transport')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hide stage lyrics' }));
    expect(onToggleLyrics).toHaveBeenCalledTimes(1);

    const updateThemeSpy = vi.fn();
    useThemeStore.setState({ showScoreOverlay: true, updateTheme: updateThemeSpy });
    render(
      <MobileMoreSheet
        open
        onClose={vi.fn()}
        onSelectTheme={vi.fn()}
        onSelectAudioFx={vi.fn()}
        onSelectSync={vi.fn()}
        onSelectImport={vi.fn()}
        onSelectSettings={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Score: ON/i }));
    expect(updateThemeSpy).toHaveBeenCalledWith({ showScoreOverlay: false });
  });

  it('looks up 5-digit song code in KeypadSheet, hydrates lazily when empty, and reserves to queue', async () => {
    const user = userEvent.setup();
    const enqueueSpy = vi.fn();
    const playNextSpy = vi.fn();
    const hydrateSpy = vi.fn(async () => {
      useLibraryStore.setState({ tracks: [SAMPLE_TRACK], isHydrated: true });
    });
    useLibraryStore.setState({
      tracks: [],
      isHydrated: false,
      hydrate: hydrateSpy,
      findTrackBySongCode: (code) =>
        useLibraryStore.getState().tracks.find((track) => track.songCode === code),
    });
    useQueueStore.setState({ enqueue: enqueueSpy, playNext: playNextSpy });

    render(<KeypadSheet open onClose={vi.fn()} />);
    expect(hydrateSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '1' }));
    await user.click(screen.getByRole('button', { name: '0' }));
    await user.click(screen.getByRole('button', { name: '0' }));
    await user.click(screen.getByRole('button', { name: '0' }));
    await user.click(screen.getByRole('button', { name: '1' }));

    expect(screen.getByText('10001 — Bahay Kubo')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'RESERVE' }));
    expect(enqueueSpy).toHaveBeenCalledWith(SAMPLE_TRACK);
  });

  it('navigates and optionally remembers role preference in RoleChoiceModal', async () => {
    const user = userEvent.setup();
    const setPrefSpy = vi.fn();
    const onDismiss = vi.fn();
    useSettingsStore.setState({ setStartupRolePreference: setPrefSpy });

    render(<RoleChoiceModal open onDismiss={onDismiss} />);

    await user.click(screen.getByLabelText(/Remember my choice/i));
    await user.click(screen.getByRole('button', { name: /Join a TV Host/i }));

    expect(setPrefSpy).toHaveBeenCalledWith('join');
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/join');
  });

  it('toggles YouTube Video vs Stage Lyrics mode from MobileStageControls when YouTube track is active', async () => {
    const user = userEvent.setup();
    const toggleSpy = vi.fn();

    usePlayerStore.setState({
      activeTrack: {
        ...SAMPLE_TRACK,
        id: 'yt-pip-1',
        sourceType: 'youtube-pip',
        youtubeVideoId: 'aqz-KE-bpKQ',
      },
      status: 'paused',
      durationMs: 120000,
      youtubeDisplayMode: 'pip',
      toggleYouTubeDisplayMode: toggleSpy,
    });

    render(
      <MobileStageControls
        activeTab={null}
        isFullscreen={false}
        lyricsVisible
        queueCount={0}
        onToggleLyrics={vi.fn()}
        onToggleFullscreen={vi.fn()}
        onOpenSongbook={vi.fn()}
        onOpenKeypad={vi.fn()}
        onOpenQueue={vi.fn()}
        onOpenMore={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Switch to Video mode' }));
    expect(toggleSpy).toHaveBeenCalledTimes(1);
  });

  it('displays expanded reserved songs strip (+N more) in VideokeTopOsd and triggers stopCurrent from transport', async () => {
    const user = userEvent.setup();
    const stopSpy = vi.fn();

    const manyItems = Array.from({ length: 10 }, (_, idx) => ({
      queueId: `q-${idx + 1}`,
      track: {
        ...SAMPLE_TRACK,
        id: `t-${idx + 1}`,
        songCode: String(10001 + idx),
        title: `Track ${idx + 1}`,
      },
      addedAt: 1000 + idx,
    }));

    useQueueStore.setState({ items: manyItems, currentQueueId: null, stopCurrent: stopSpy });
    render(<VideokeTopOsd onOpenRoom={vi.fn()} onOpenQueue={vi.fn()} />);

    expect(screen.getByText(/Reserved \(10\):/i)).toBeInTheDocument();
    expect(screen.getByText('#8 10008')).toBeInTheDocument();
    expect(screen.getByText('+2 more')).toBeInTheDocument();

    usePlayerStore.setState({ activeTrack: SAMPLE_TRACK, status: 'paused', durationMs: 64000 });
    render(
      <MobileStageControls
        activeTab={null}
        isFullscreen={false}
        lyricsVisible
        queueCount={10}
        onToggleLyrics={vi.fn()}
        onToggleFullscreen={vi.fn()}
        onOpenSongbook={vi.fn()}
        onOpenKeypad={vi.fn()}
        onOpenQueue={vi.fn()}
        onOpenMore={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Stop and dequeue current track' }));
    expect(stopSpy).toHaveBeenCalledTimes(1);
  });
});
