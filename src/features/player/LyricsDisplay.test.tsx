import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STAGE_THEME, useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';
import type { LyricsDocument } from '@/types/lyrics';
import { LyricsDisplay } from './LyricsDisplay';

afterEach(() => {
  cleanup();
});

const SYNCED_DOC: LyricsDocument = {
  id: 'track-1',
  trackId: 'track-1',
  title: 'Test Song',
  artist: 'Test Artist',
  isSynced: true,
  source: 'local-file',
  updatedAt: 1000,
  lines: [
    { timeMs: 1000, text: 'First line' },
    {
      timeMs: 4000,
      text: 'Second line word',
      words: [
        { timeMs: 4000, text: 'Second' },
        { timeMs: 4400, text: 'line' },
        { timeMs: 4800, text: 'word' },
      ],
    },
    { timeMs: 9000, text: 'Third line' },
  ],
};

describe('LyricsDisplay', () => {
  beforeEach(() => {
    useThemeStore.setState({ ...DEFAULT_STAGE_THEME });
    usePlayerStore.setState({
      status: 'paused',
      syncOffsetMs: 0,
      introCountdown: null,
      getCurrentTimeMs: () => 4500,
    });
  });

  it('returns null when lyricsDoc is null so no blocking card covers stage', () => {
    const { container } = render(
      <LyricsDisplay lyricsDoc={null} activeLineIndex={-1} activeWordIndex={-1} />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('No lyrics loaded')).not.toBeInTheDocument();
  });

  it('auto-hides when hidden is true (Tier 4 YouTube karaoke video)', () => {
    const { container } = render(
      <LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={1} activeWordIndex={1} hidden />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders plain text lines cleanly when lyrics are unsynced', () => {
    const plainDoc: LyricsDocument = {
      id: 'plain-1',
      title: 'Plain Song',
      artist: 'Artist',
      isSynced: false,
      lines: [],
      plainText: 'Verse one\nVerse two',
      source: 'local-file',
      updatedAt: 1000,
    };

    render(<LyricsDisplay lyricsDoc={plainDoc} activeLineIndex={-1} activeWordIndex={-1} />);

    expect(screen.queryByText('No synced lyrics')).not.toBeInTheDocument();
    expect(screen.getByText('Verse one')).toBeInTheDocument();
    expect(screen.getByText('Verse two')).toBeInTheDocument();
  });

  it('highlights active line with sweep layer and triggers onLineSelect when clicked', async () => {
    const user = userEvent.setup();
    const onLineSelect = vi.fn();

    render(
      <LyricsDisplay
        lyricsDoc={SYNCED_DOC}
        activeLineIndex={1}
        activeWordIndex={1}
        onLineSelect={onLineSelect}
      />,
    );

    const activeButton = screen.getByRole('button', {
      name: 'Second line word',
    });
    expect(activeButton).toHaveAttribute('aria-current', 'true');
    const wordFills = Array.from(activeButton.querySelectorAll<HTMLElement>('.kf-word-fill'));
    expect(wordFills).toHaveLength(3);
    expect(wordFills[0]!.style.getPropertyValue('--kf-word-pct')).toBe('100.0%');
    expect(wordFills[0]!.dataset.sweepState).toBe('done');
    expect(wordFills[1]!.dataset.sweepState).toBe('sweeping');
    expect(wordFills[2]!.style.getPropertyValue('--kf-word-pct')).toBe('0.0%');
    expect(wordFills[2]!.dataset.sweepState).toBe('idle');

    await user.click(screen.getByRole('button', { name: 'Third line' }));
    expect(onLineSelect).toHaveBeenCalledWith(9000);
  });

  it('binds nostalgia-halo outline style attribute when selected', () => {
    useThemeStore.setState({ outlineStyle: 'nostalgia-halo' });
    const { container } = render(
      <LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={1} activeWordIndex={0} />,
    );
    expect(container.querySelector('[data-outline-style="nostalgia-halo"]')).toBeInTheDocument();
  });

  it('shows 4-dot videoke countdown indicator during instrumental break', () => {
    render(
      <LyricsDisplay
        lyricsDoc={SYNCED_DOC}
        activeLineIndex={-1}
        activeWordIndex={-1}
        instrumentalGap={{
          isInstrumental: true,
          gapStartMs: 0,
          gapEndMs: 12000,
          durationMs: 12000,
          remainingMs: 3200,
          progress: 0.73,
          nextLineIndex: 0,
        }}
      />,
    );

    const countdown = screen.getByRole('status', { name: 'Vocal entry in 4' });
    expect(countdown).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'First line' })).toBeInTheDocument();
  });

  it('hides lyrics during SongIntroOverlay countdown and binds lyricTransition attribute', () => {
    useThemeStore.setState({ lyricTransition: 'karaoke-flip' });
    const { container, rerender } = render(
      <LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={1} activeWordIndex={0} />,
    );

    expect(container.querySelector('[data-lyric-transition="karaoke-flip"]')).toBeInTheDocument();
    expect(container.querySelector('.kf-lyric-enter')).toBeInTheDocument();

    usePlayerStore.setState({
      introCountdown: {
        track: {
          id: 't-1',
          songCode: '10001',
          title: 'Test Song',
          artist: 'Test Artist',
          sourceType: 'local-midi-kar',
          durationMs: 60000,
          syncOffsetMs: 0,
          isFavorite: false,
          createdAt: 1000,
        },
        totalSec: 3,
        remainingSec: 3,
      },
    });
    rerender(<LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={1} activeWordIndex={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders top-stage, dual-split left/right duet alignment, and 5-line teleprompter layouts', () => {
    const fiveLineDoc: LyricsDocument = {
      ...SYNCED_DOC,
      lines: [
        { timeMs: 1000, text: 'Line zero' },
        { timeMs: 2000, text: 'Line one' },
        { timeMs: 3000, text: 'Line two' },
        { timeMs: 4000, text: 'Line three' },
        { timeMs: 5000, text: 'Line four' },
      ],
    };

    useThemeStore.setState({ lyricLayout: 'dual-split' });
    const { rerender, container } = render(
      <LyricsDisplay lyricsDoc={fiveLineDoc} activeLineIndex={0} activeWordIndex={0} />,
    );
    expect(container.querySelector('[data-lyric-layout="dual-split"]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Line zero' })).toHaveClass('self-start');
    expect(screen.getByRole('button', { name: 'Line one' })).toHaveClass('self-end');

    useThemeStore.setState({ lyricLayout: 'teleprompter' });
    rerender(<LyricsDisplay lyricsDoc={fiveLineDoc} activeLineIndex={1} activeWordIndex={0} />);
    expect(screen.getByRole('button', { name: 'Line zero' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Line two' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Line three' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Line four' })).toBeInTheDocument();

    useThemeStore.setState({ lyricLayout: 'top-stage' });
    rerender(<LyricsDisplay lyricsDoc={fiveLineDoc} activeLineIndex={1} activeWordIndex={0} />);
    expect(container.querySelector('[data-lyric-layout="top-stage"]')).toBeInTheDocument();
  });

  it('highlights line-only lyrics all at once without fake syllable sweep tokens', () => {
    const lineOnlyDoc: LyricsDocument = {
      ...SYNCED_DOC,
      lines: [
        { timeMs: 1000, text: 'Line without word tokens' },
        { timeMs: 5000, text: 'Next plain synced line' },
      ],
    };
    usePlayerStore.setState({ getCurrentTimeMs: () => 2500 });

    const { container } = render(
      <LyricsDisplay lyricsDoc={lineOnlyDoc} activeLineIndex={0} activeWordIndex={-1} />,
    );

    const root = container.querySelector('[data-highlight-mode="line"]');
    expect(root).toBeInTheDocument();

    const activeButton = screen.getByRole('button', { name: 'Line without word tokens' });
    expect(activeButton).toHaveAttribute('aria-current', 'true');
    expect(activeButton.querySelector('.kf-lyric-line-active')).toHaveTextContent(
      'Line without word tokens',
    );
    expect(activeButton.querySelectorAll('.kf-word-fill')).toHaveLength(0);
  });

  it('groups intra-word syllables in .kf-word-group without inserting spaces', () => {
    const syllableDoc: LyricsDocument = {
      ...SYNCED_DOC,
      lines: [
        {
          timeMs: 1000,
          text: 'Pantropiko na',
          words: [
            { timeMs: 1000, endTimeMs: 1300, text: 'Pan', joinNext: true },
            { timeMs: 1300, endTimeMs: 1600, text: 'tro', joinNext: true },
            { timeMs: 1600, endTimeMs: 1900, text: 'pi', joinNext: true },
            { timeMs: 1900, endTimeMs: 2200, text: 'ko' },
            { timeMs: 2300, endTimeMs: 2600, text: 'na' },
          ],
        },
        { timeMs: 5000, text: 'Next' },
      ],
    };
    usePlayerStore.setState({ getCurrentTimeMs: () => 1500 });

    const { container } = render(
      <LyricsDisplay lyricsDoc={syllableDoc} activeLineIndex={0} activeWordIndex={0} />,
    );
    expect(container.querySelector('[data-highlight-mode="token"]')).toBeInTheDocument();
    const groups = container.querySelectorAll('.kf-word-group');
    expect(groups).toHaveLength(2);
    const baseText = Array.from(groups[0]!.querySelectorAll('.kf-word-base'))
      .map((el) => el.textContent)
      .join('');
    expect(baseText).toBe('Pantropiko');
    expect(groups[0]!.querySelectorAll('.kf-word-token').length).toBe(4);
  });

  it('preserves DOM element identity on promoted next->active line for smooth transitions', () => {
    const { rerender } = render(
      <LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={1} activeWordIndex={0} />,
    );
    const nextButtonBefore = screen.getByRole('button', { name: 'Third line' });
    expect(nextButtonBefore).toHaveAttribute('data-line-role', 'next');

    rerender(<LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={2} activeWordIndex={0} />);
    const activeButtonAfter = screen.getByRole('button', { name: 'Third line' });
    expect(activeButtonAfter).toBe(nextButtonBefore);
    expect(activeButtonAfter).toHaveAttribute('data-line-role', 'active');
  });

  it('binds all four lyricFont presets onto stage container without clipping', () => {
    const fonts = ['classic-bold', 'modern-sans', 'neon-rounded', 'high-contrast'] as const;
    const { container, rerender } = render(
      <LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={1} activeWordIndex={0} />,
    );
    for (const font of fonts) {
      useThemeStore.setState({ lyricFont: font });
      rerender(<LyricsDisplay lyricsDoc={SYNCED_DOC} activeLineIndex={1} activeWordIndex={0} />);
      expect(container.querySelector(`[data-lyric-font="${font}"]`)).toBeInTheDocument();
    }
  });
});
