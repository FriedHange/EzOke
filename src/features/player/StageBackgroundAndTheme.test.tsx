import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STAGE_THEME, useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';
import type { Track } from '@/types/track';
import { SongIntroOverlay } from './SongIntroOverlay';
import { StageBackground } from './StageBackground';
import { ThemeCustomizerModal } from './ThemeCustomizerModal';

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

describe('SongIntroOverlay, StageBackground & ThemeCustomizerModal', () => {
  beforeEach(() => {
    useThemeStore.setState({
      ...DEFAULT_STAGE_THEME,
      savedBackgrounds: [],
      customBackgrounds: [],
      refreshSavedBackgrounds: vi.fn().mockResolvedValue([]),
    });
    usePlayerStore.setState({
      introCountdown: null,
    });
  });

  it('renders SongIntroOverlay with song metadata and Start Now trigger', async () => {
    const user = userEvent.setup();
    const skipSpy = vi.fn().mockResolvedValue(undefined);

    usePlayerStore.setState({
      introCountdown: {
        track: SAMPLE_TRACK,
        singer: 'Carlo',
        totalSec: 3,
        remainingSec: 2,
      },
      skipIntroDelay: skipSpy,
    });

    render(<SongIntroOverlay />);

    expect(screen.getByText('1 0 0 0 1')).toBeInTheDocument();
    expect(screen.getByText('Bahay Kubo')).toBeInTheDocument();
    expect(screen.getByText('Reserved by Carlo')).toBeInTheDocument();
    expect(screen.getByText('Starting in 2s')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start Now' }));
    expect(skipSpy).toHaveBeenCalledTimes(1);
  });

  it('renders YouTube backdrop when active and suspends cleanly during YouTube song playback', () => {
    useThemeStore.setState({
      backgroundPreset: 'youtube-bg',
      youtubeBackgroundVideoId: 'dQw4w9WgXcQ',
    });

    const { rerender } = render(<StageBackground />);
    const iframe = screen.getByTitle('YouTube stage background');
    expect(iframe).toHaveAttribute(
      'src',
      expect.stringContaining('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'),
    );

    rerender(<StageBackground suspendYouTubeBg />);
    expect(screen.queryByTitle('YouTube stage background')).not.toBeInTheDocument();
  });

  it('renders remote image/video background URLs and switches tabs in ThemeCustomizerModal', async () => {
    const user = userEvent.setup();
    const setYouTubeBgSpy = vi.fn().mockReturnValue({ ok: true, value: 'aqz-KE-bpKQ' });
    const setRemoteBgSpy = vi
      .fn()
      .mockReturnValue({ ok: true, value: 'https://cdn.example.com/bg.mp4' });
    const setTransitionSpy = vi.fn();
    const setIntroDelaySpy = vi.fn();

    useThemeStore.setState({
      setYouTubeBackground: setYouTubeBgSpy,
      setRemoteBackground: setRemoteBgSpy,
      setLyricTransition: setTransitionSpy,
      setIntroDelaySec: setIntroDelaySpy,
    });

    render(<ThemeCustomizerModal open onClose={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Boracay Waves' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aurora Drift' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'YouTube' }));
    fireEvent.change(screen.getByLabelText('YouTube background URL or video ID'), {
      target: { value: 'https://youtu.be/aqz-KE-bpKQ' },
    });
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(setYouTubeBgSpy).toHaveBeenCalledWith('https://youtu.be/aqz-KE-bpKQ');

    await user.click(screen.getByRole('tab', { name: 'Any URL' }));
    fireEvent.change(screen.getByLabelText('Remote image or video background URL'), {
      target: { value: 'https://cdn.example.com/bg.mp4' },
    });
    await user.click(screen.getByRole('button', { name: 'Video' }));
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(setRemoteBgSpy).toHaveBeenCalledWith('https://cdn.example.com/bg.mp4', 'video');

    await user.click(screen.getByRole('button', { name: 'Flip In' }));
    expect(setTransitionSpy).toHaveBeenCalledWith('karaoke-flip');

    await user.click(screen.getByRole('button', { name: '5s' }));
    expect(setIntroDelaySpy).toHaveBeenCalledWith(5);
  });

  it('renders Nostalgia SongIntroOverlay with Popularized By banner and speaker icon', () => {
    useThemeStore.setState({ introCardStyle: 'nostalgia' });
    usePlayerStore.setState({
      introCountdown: {
        track: {
          ...SAMPLE_TRACK,
          sourceType: 'youtube-pip',
          youtubeVideoId: 'aqz-KE-bpKQ',
          title: 'HERE I AM [ AIR SUPPLY ] INSTRUMENTAL | MINUS ONE',
          artist: 'SYNCTUNADO',
        },
        totalSec: 3,
        remainingSec: 3,
      },
    });

    render(<SongIntroOverlay />);

    expect(screen.getByText('HERE I AM')).toBeInTheDocument();
    expect(screen.getByText('Popularized By :')).toBeInTheDocument();
    expect(screen.getByText('AIR SUPPLY')).toBeInTheDocument();
    expect(screen.queryByText(/SYNCTUNADO/i)).not.toBeInTheDocument();
    expect(document.querySelector('.kf-nostalgia-speaker')).toBeInTheDocument();
  });

  it('applies curated Nostalgia preset and outline/intro controls in ThemeCustomizerModal', async () => {
    const user = userEvent.setup();
    const applyPresetSpy = vi.fn();
    const setOutlineSpy = vi.fn();
    const setIntroStyleSpy = vi.fn();

    useThemeStore.setState({
      applyThemePreset: applyPresetSpy,
      setOutlineStyle: setOutlineSpy,
      setIntroCardStyle: setIntroStyleSpy,
    });

    render(<ThemeCustomizerModal open onClose={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Nostalgia Meadow' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retro Variety Stage' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Videoke Orange' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Classic sunny meadow/i }));
    expect(applyPresetSpy).toHaveBeenCalledWith('nostalgia');

    await user.click(screen.getByRole('button', { name: 'Nostalgia White Halo' }));
    expect(setOutlineSpy).toHaveBeenCalledWith('nostalgia-halo');

    await user.click(screen.getByRole('button', { name: /Nostalgia \("Popularized By"\)/i }));
    expect(setIntroStyleSpy).toHaveBeenCalledWith('nostalgia');
  });

  it('supports new stage layouts, live transition replay, remote no-referrer fallback, and custom upload URL', async () => {
    const user = userEvent.setup();
    const updateThemeSpy = vi.fn();
    useThemeStore.setState({ updateTheme: updateThemeSpy });

    render(<ThemeCustomizerModal open onClose={vi.fn()} />);

    expect(screen.getByText('Stage Live Preview')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Top Theater' }));
    expect(updateThemeSpy).toHaveBeenCalledWith({ lyricLayout: 'top-stage' });
    await user.click(screen.getByRole('button', { name: 'Duet Split L/R' }));
    expect(updateThemeSpy).toHaveBeenCalledWith({ lyricLayout: 'dual-split' });
    await user.click(screen.getByRole('button', { name: '5-Line Prompter' }));
    expect(updateThemeSpy).toHaveBeenCalledWith({ lyricLayout: 'teleprompter' });
    await user.click(screen.getByRole('button', { name: /Replay transition/i }));

    cleanup();

    useThemeStore.setState({
      backgroundPreset: 'remote-url',
      remoteBackgroundUrl: 'https://cdn.example.com/stage-clip',
      remoteBackgroundKind: 'image',
    });
    const { container } = render(<StageBackground />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');

    // First image error falls back to trying <video> before dropping preset
    fireEvent.error(img!);
    expect(container.querySelector('video')).toBeInTheDocument();

    // Custom media renders immediately when URL & kind are set
    cleanup();
    useThemeStore.setState({
      backgroundPreset: 'custom-media',
      customBackgroundId: 'bg-99',
      customBackgroundUrl: 'blob:http://localhost/custom-bg-99',
      customBackgroundKind: 'video',
    });
    const { container: customContainer } = render(<StageBackground />);
    const video = customContainer.querySelector('video');
    expect(video).toHaveAttribute('src', 'blob:http://localhost/custom-bg-99');
  });

  it('binds tempo-reactive stage aura and motion layers based on playback state', () => {
    useThemeStore.setState({ backgroundPreset: 'manila-neon' });
    usePlayerStore.setState({ status: 'paused' });

    const { container, rerender } = render(<StageBackground />);
    expect(container.querySelector('.kf-stage-bg-motion')).toHaveAttribute(
      'data-bg-preset',
      'manila-neon',
    );
    expect(container.querySelector('.kf-stage-reactive-wrap')).toHaveAttribute(
      'data-reactive-active',
      'false',
    );

    usePlayerStore.setState({ status: 'playing', activeTrack: SAMPLE_TRACK });
    rerender(<StageBackground />);
    const bgLayer = container.querySelector('.kf-stage-bg-layer');
    const reactiveWrap = container.querySelector('.kf-stage-reactive-wrap') as HTMLElement | null;
    expect(reactiveWrap).toHaveAttribute('data-reactive-active', 'true');
    // Must stay sibling outside blurred .kf-stage-bg-layer so blur never re-rasterizes at 30/60fps
    expect(bgLayer?.contains(reactiveWrap as Node)).toBe(false);
    expect(reactiveWrap?.style.getPropertyValue('--kf-aura-1')).toContain('hsla(');
    expect(reactiveWrap?.style.getPropertyValue('--kf-song-tint')).toContain('hsla(');
    expect(container.querySelector('.kf-stage-reactive-tint')).toBeInTheDocument();
    expect(container.querySelector('.kf-stage-reactive-aura')).toBeInTheDocument();
    expect(container.querySelector('.kf-stage-reactive-accent')).toBeInTheDocument();

    usePlayerStore.setState({ activeTrack: null, status: 'idle' });
    rerender(<StageBackground />);
    expect(reactiveWrap?.style.getPropertyValue('--kf-aura-1')).toBe('');
  });
});
