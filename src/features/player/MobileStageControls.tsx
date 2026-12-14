import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Captions,
  Clock,
  Hash,
  LayoutGrid,
  ListMusic,
  Maximize2,
  Minimize2,
  Palette,
  Pause,
  Play,
  Settings,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Trophy,
  Tv,
  Upload,
} from 'lucide-react';
import { Badge, MobileBottomSheet } from '@/components';
import { useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { isYouTubeSource } from '@/types/track';
import { formatTimeMs } from './timeFormat';

export type MobileActiveTab = 'songbook' | 'keypad' | 'queue' | 'more' | null;

export interface MobileStageControlsProps {
  activeTab: MobileActiveTab;
  isFullscreen: boolean;
  keepVisible?: boolean;
  lyricsVisible: boolean;
  queueCount: number;
  onToggleLyrics: () => void;
  onToggleFullscreen: () => void;
  onOpenSongbook: () => void;
  onOpenKeypad: () => void;
  onOpenQueue: () => void;
  onOpenMore: () => void;
}

const IDLE_HIDE_MS = 3000;

export function MobileStageControls({
  activeTab,
  isFullscreen,
  keepVisible = false,
  lyricsVisible,
  queueCount,
  onToggleLyrics,
  onToggleFullscreen,
  onOpenSongbook,
  onOpenKeypad,
  onOpenQueue,
  onOpenMore,
}: MobileStageControlsProps) {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const status = usePlayerStore((state) => state.status);
  const durationMs = usePlayerStore((state) => state.durationMs);
  const youtubeDisplayMode = usePlayerStore((state) => state.youtubeDisplayMode);
  const togglePlayPause = usePlayerStore((state) => state.togglePlayPause);
  const toggleYouTubeDisplayMode = usePlayerStore((state) => state.toggleYouTubeDisplayMode);
  const seekTo = usePlayerStore((state) => state.seekTo);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);

  const queueItems = useQueueStore((state) => state.items);
  const currentQueueId = useQueueStore((state) => state.currentQueueId);
  const advanceNext = useQueueStore((state) => state.advanceNext);
  const stopCurrent = useQueueStore((state) => state.stopCurrent);

  const progressRef = useRef<HTMLProgressElement | null>(null);
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);

  const [isTransportVisible, setIsTransportVisible] = useState(true);
  const [isLandscapeShort, setIsLandscapeShort] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(max-height: 500px) and (orientation: landscape)').matches;
  });

  const hasTrack = activeTrack !== null;
  const isYouTubeTrack = activeTrack ? isYouTubeSource(activeTrack.sourceType) : false;
  const isPlaying = status === 'playing';
  const safeDurationMs = durationMs > 0 ? durationMs : 1;

  const hasNextTrack = (() => {
    if (queueItems.length === 0) return false;
    if (!currentQueueId) return true;
    const idx = queueItems.findIndex((item) => item.queueId === currentQueueId);
    return idx >= 0 ? idx + 1 < queueItems.length : true;
  })();

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-height: 500px) and (orientation: landscape)');
    const handleChange = () => setIsLandscapeShort(mq.matches);
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const shouldAutoHide = isPlaying && !keepVisible && (isFullscreen || isLandscapeShort);

  useEffect(() => {
    if (!shouldAutoHide) {
      return;
    }

    let timerId: number | null = null;

    const scheduleHide = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(() => {
        setIsTransportVisible(false);
      }, IDLE_HIDE_MS);
    };

    const wake = () => {
      setIsTransportVisible(true);
      scheduleHide();
    };

    scheduleHide();
    window.addEventListener('pointerdown', wake, { passive: true });
    window.addEventListener('keydown', wake);

    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [shouldAutoHide]);

  // rAF DOM-ref seekbar clock
  useEffect(() => {
    const paintClock = (timeMs: number) => {
      const clamped = Math.min(safeDurationMs, Math.max(0, timeMs));
      if (progressRef.current) {
        progressRef.current.max = safeDurationMs;
        progressRef.current.value = clamped;
      }
      if (rangeRef.current) {
        rangeRef.current.max = String(safeDurationMs);
        rangeRef.current.value = String(Math.round(clamped));
      }
      if (timeTextRef.current) {
        timeTextRef.current.textContent = formatTimeMs(clamped);
      }
    };

    if (!hasTrack) {
      paintClock(0);
      return;
    }

    if (!isScrubbingRef.current) {
      paintClock(getCurrentTimeMs());
    }

    if (!isPlaying) {
      return;
    }

    let rafId = 0;
    const tick = () => {
      if (!isScrubbingRef.current) {
        paintClock(getCurrentTimeMs());
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [hasTrack, isPlaying, safeDurationMs, status, activeTrack?.id, getCurrentTimeMs]);

  const transportShown = !shouldAutoHide || isTransportVisible;

  return (
    <>
      {/* Compact 1-Row Floating Playback Transport Pill (Only when a track is loaded) */}
      {hasTrack && (
        <div
          className={[
            'kf-mobile-transport-wrap fixed inset-x-3 z-30 pointer-events-none',
            'transition-all duration-200 ease-out',
            transportShown ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3',
          ].join(' ')}
        >
          <div
            aria-label="Mobile playback transport"
            className={[
              'mx-auto max-w-lg rounded-2xl border border-seam bg-chrome/92 backdrop-blur-md shadow-xl',
              'px-1.5 py-1 flex items-center gap-1',
              transportShown ? 'pointer-events-auto' : 'pointer-events-none',
            ].join(' ')}
          >
            <button
              type="button"
              onClick={() => void togglePlayPause()}
              aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink kf-control kf-pressable"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              disabled={!hasTrack && !currentQueueId}
              onClick={stopCurrent}
              aria-label="Stop and dequeue current track"
              title="Stop & dequeue"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink disabled:opacity-40 kf-control kf-pressable"
            >
              <Square className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex flex-1 min-w-0 items-center gap-2 px-1">
              <span
                ref={timeTextRef}
                className="text-xs text-muted kf-tabular shrink-0 w-10 text-right"
              >
                00:00
              </span>
              <div className="relative flex-1 min-w-0 flex items-center min-h-11 kf-control">
                <progress
                  ref={progressRef}
                  aria-hidden="true"
                  value={0}
                  max={safeDurationMs}
                  className="kf-slider-progress pointer-events-none"
                />
                <input
                  ref={rangeRef}
                  type="range"
                  min={0}
                  max={safeDurationMs}
                  step={100}
                  defaultValue={0}
                  disabled={durationMs <= 0}
                  aria-label="Seek track position"
                  onPointerDown={() => {
                    isScrubbingRef.current = true;
                  }}
                  onPointerUp={() => {
                    isScrubbingRef.current = false;
                  }}
                  onPointerCancel={() => {
                    isScrubbingRef.current = false;
                  }}
                  onInput={(event) => {
                    const targetMs = Number(event.currentTarget.value);
                    if (progressRef.current) {
                      progressRef.current.value = targetMs;
                    }
                    if (timeTextRef.current) {
                      timeTextRef.current.textContent = formatTimeMs(targetMs);
                    }
                  }}
                  onChange={(event) => {
                    seekTo(Number(event.currentTarget.value));
                    isScrubbingRef.current = false;
                  }}
                  className="kf-slider-input absolute inset-0 w-full h-full m-0"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!hasNextTrack}
              onClick={() => void advanceNext()}
              aria-label="Next track in queue"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink disabled:opacity-40 kf-control kf-pressable"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onToggleLyrics}
              aria-pressed={lyricsVisible}
              aria-label={lyricsVisible ? 'Hide stage lyrics' : 'Show stage lyrics'}
              className={[
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl kf-control kf-pressable',
                lyricsVisible ? 'text-accent bg-amber-tint' : 'text-muted',
              ].join(' ')}
            >
              <Captions className="h-4 w-4" aria-hidden="true" />
            </button>

            {isYouTubeTrack && (
              <button
                type="button"
                onClick={toggleYouTubeDisplayMode}
                aria-pressed={youtubeDisplayMode === 'fullscreen'}
                aria-label={
                  youtubeDisplayMode === 'fullscreen'
                    ? 'Switch to Stage Lyrics mode'
                    : 'Switch to Video mode'
                }
                title={youtubeDisplayMode === 'fullscreen' ? 'Stage Lyrics' : 'Video'}
                className={[
                  'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl kf-control kf-pressable',
                  youtubeDisplayMode === 'fullscreen'
                    ? 'bg-accent text-accent-ink'
                    : 'text-sky bg-sky-tint',
                ].join(' ')}
              >
                {youtubeDisplayMode === 'fullscreen' ? (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Tv className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen stage' : 'Enter fullscreen stage'}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink kf-control kf-pressable"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Fixed 64px 4-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Mobile stage navigation"
        className="kf-mobile-tabbar kf-mobile-landscape-hide fixed inset-x-0 bottom-0 z-30 border-t border-seam bg-chrome/95 backdrop-blur-md kf-safe-bottom"
      >
        <div className="grid grid-cols-4 h-16 px-1">
          <button
            type="button"
            onClick={onOpenSongbook}
            aria-pressed={activeTab === 'songbook'}
            className={[
              'flex flex-col items-center justify-center gap-1 min-h-11 rounded-lg kf-control kf-pressable',
              activeTab === 'songbook' ? 'text-accent' : 'text-muted',
            ].join(' ')}
          >
            <BookOpen className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-medium">Songbook</span>
          </button>

          <button
            type="button"
            onClick={onOpenKeypad}
            aria-pressed={activeTab === 'keypad'}
            className={[
              'flex flex-col items-center justify-center gap-1 min-h-11 rounded-lg kf-control kf-pressable',
              activeTab === 'keypad' ? 'text-accent' : 'text-muted',
            ].join(' ')}
          >
            <Hash className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-medium">Keypad</span>
          </button>

          <button
            type="button"
            onClick={onOpenQueue}
            aria-pressed={activeTab === 'queue'}
            className={[
              'relative flex flex-col items-center justify-center gap-1 min-h-11 rounded-lg kf-control kf-pressable',
              activeTab === 'queue' ? 'text-accent' : 'text-muted',
            ].join(' ')}
          >
            <div className="relative flex items-center justify-center">
              <ListMusic className="h-5 w-5" aria-hidden="true" />
              {queueCount > 0 && (
                <span className="absolute -top-1.5 -right-3 rounded-full bg-accent px-1.5 text-xs font-bold leading-4 text-accent-ink kf-tabular">
                  {queueCount}
                </span>
              )}
            </div>
            <span className="text-xs font-medium">Queue</span>
          </button>

          <button
            type="button"
            onClick={onOpenMore}
            aria-pressed={activeTab === 'more'}
            className={[
              'flex flex-col items-center justify-center gap-1 min-h-11 rounded-lg kf-control kf-pressable',
              activeTab === 'more' ? 'text-accent' : 'text-muted',
            ].join(' ')}
          >
            <LayoutGrid className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-medium">More</span>
          </button>
        </div>
      </nav>
    </>
  );
}

export interface MobileMoreSheetProps {
  open: boolean;
  onClose: () => void;
  onSelectTheme: () => void;
  onSelectAudioFx: () => void;
  onSelectSync: () => void;
  onSelectImport: () => void;
  onSelectSettings: () => void;
}

export function MobileMoreSheet({
  open,
  onClose,
  onSelectTheme,
  onSelectAudioFx,
  onSelectSync,
  onSelectImport,
  onSelectSettings,
}: MobileMoreSheetProps) {
  const showScoreOverlay = useThemeStore((state) => state.showScoreOverlay);
  const updateTheme = useThemeStore((state) => state.updateTheme);

  const actions = [
    {
      id: 'theme',
      label: 'Theme & BG',
      icon: Palette,
      onClick: onSelectTheme,
    },
    {
      id: 'audiofx',
      label: 'Audio FX',
      icon: Sliders,
      onClick: onSelectAudioFx,
    },
    {
      id: 'sync',
      label: 'Lyric Sync (±ms)',
      icon: Clock,
      onClick: onSelectSync,
    },
    {
      id: 'import',
      label: 'Import Files',
      icon: Upload,
      onClick: onSelectImport,
    },
    {
      id: 'score',
      label: showScoreOverlay ? 'Score: ON' : 'Score: OFF',
      icon: Trophy,
      active: showScoreOverlay,
      onClick: () => updateTheme({ showScoreOverlay: !showScoreOverlay }),
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      onClick: onSelectSettings,
    },
  ] as const;

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title="Stage Tools"
      description="Customize backdrop, audio mixer, lyric timing, and app settings."
      size="md"
    >
      <div className="grid grid-cols-2 gap-3">
        {actions.map((item) => {
          const Icon = item.icon;
          const isToggleActive = 'active' in item && item.active;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-pressed={'active' in item ? item.active : undefined}
              className={[
                'flex flex-col items-start justify-between gap-2 rounded-xl border p-3.5 min-h-20 text-left kf-control kf-pressable',
                isToggleActive
                  ? 'border-accent/60 bg-amber-tint text-ink'
                  : 'border-seam bg-chrome/70 text-ink kf-hover-deck',
              ].join(' ')}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <Icon
                  className={isToggleActive ? 'h-5 w-5 text-accent' : 'h-5 w-5 text-muted'}
                  aria-hidden="true"
                />
                {'active' in item && (
                  <Badge variant={item.active ? 'emerald' : 'neutral'}>
                    {item.active ? 'ON' : 'OFF'}
                  </Badge>
                )}
              </div>
              <span className="text-sm font-semibold text-ink">{item.label}</span>
            </button>
          );
        })}
      </div>
    </MobileBottomSheet>
  );
}
