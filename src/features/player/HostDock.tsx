import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Clock,
  FileText,
  ListMusic,
  Maximize2,
  Minimize2,
  Palette,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  Settings,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Badge, Button, Slider } from '@/components';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { isYouTubeSource } from '@/types/track';
import { formatTimeMs } from './timeFormat';

export interface HostDockProps {
  isFullscreen: boolean;
  keepVisible?: boolean;
  queueCount: number;
  isRoomActive?: boolean;
  isRoomLocked?: boolean;
  onToggleFullscreen: () => void;
  onOpenSongbook: () => void;
  onOpenTheme: () => void;
  onOpenRemote?: () => void;
  onOpenQueue: () => void;
  onOpenLyrics: () => void;
  onOpenSync: () => void;
  onOpenAudioFx: () => void;
  onOpenRoom: () => void;
  onOpenSettings: () => void;
}

const IDLE_HIDE_MS = 3000;

export function HostDock({
  isFullscreen,
  keepVisible = false,
  queueCount,
  isRoomActive = false,
  isRoomLocked = false,
  onToggleFullscreen,
  onOpenSongbook,
  onOpenTheme,
  onOpenQueue,
  onOpenLyrics,
  onOpenSync,
  onOpenAudioFx,
  onOpenRoom,
  onOpenSettings,
}: HostDockProps) {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const status = usePlayerStore((state) => state.status);
  const durationMs = usePlayerStore((state) => state.durationMs);
  const volume = usePlayerStore((state) => state.volume);
  const youtubeDisplayMode = usePlayerStore((state) => state.youtubeDisplayMode);
  const togglePlayPause = usePlayerStore((state) => state.togglePlayPause);
  const toggleYouTubeDisplayMode = usePlayerStore((state) => state.toggleYouTubeDisplayMode);
  const seekTo = usePlayerStore((state) => state.seekTo);
  const restart = usePlayerStore((state) => state.restart);
  const setVolume = usePlayerStore((state) => state.setVolume);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);

  const queueItems = useQueueStore((state) => state.items);
  const currentQueueId = useQueueStore((state) => state.currentQueueId);
  const advanceNext = useQueueStore((state) => state.advanceNext);
  const stopCurrent = useQueueStore((state) => state.stopCurrent);

  const progressRef = useRef<HTMLProgressElement | null>(null);
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);
  const previousVolumeRef = useRef(0.85);
  const hoverLockRef = useRef(false);

  const [isVisible, setIsVisible] = useState(true);

  const hasTrack = activeTrack !== null;
  const isYouTubeTrack = activeTrack ? isYouTubeSource(activeTrack.sourceType) : false;
  const isPlaying = status === 'playing';
  const isLoading = status === 'loading';
  const safeDurationMs = durationMs > 0 ? durationMs : 1;

  const hasNextTrack = (() => {
    if (queueItems.length === 0) return false;
    if (!currentQueueId) return true;
    const idx = queueItems.findIndex((item) => item.queueId === currentQueueId);
    return idx >= 0 ? idx + 1 < queueItems.length : true;
  })();

  // Auto-hide after 3s idle only while playing and no overlay/hover locks it open
  useEffect(() => {
    let timerId: number | null = null;

    const clearHideTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleHide = () => {
      clearHideTimer();
      if (!isPlaying || keepVisible || hoverLockRef.current) {
        return;
      }
      timerId = window.setTimeout(() => {
        if (!hoverLockRef.current) {
          setIsVisible(false);
        }
      }, IDLE_HIDE_MS);
    };

    const wake = () => {
      setIsVisible(true);
      scheduleHide();
    };

    wake();

    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('pointerdown', wake, { passive: true });
    window.addEventListener('keydown', wake);

    return () => {
      clearHideTimer();
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [isPlaying, keepVisible]);

  // rAF DOM-ref seekbar clock (zero 60fps React re-renders)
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

  const handleToggleMute = () => {
    if (volume > 0) {
      previousVolumeRef.current = volume;
      setVolume(0);
      return;
    }
    setVolume(previousVolumeRef.current > 0 ? previousVolumeRef.current : 0.85);
  };

  const volumePercent = Math.round(volume * 100);
  const dockShown = isVisible || !isPlaying || keepVisible;

  return (
    <div
      onMouseEnter={() => {
        hoverLockRef.current = true;
        setIsVisible(true);
      }}
      onMouseLeave={() => {
        hoverLockRef.current = false;
      }}
      className={[
        'kf-host-dock fixed inset-x-0 bottom-0 z-30 px-3 sm:px-5 pb-3 kf-safe-bottom pointer-events-none',
        'transition-all duration-200 ease-out',
        dockShown ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4',
      ].join(' ')}
    >
      <div
        className={[
          'mx-auto max-w-[min(94vw,84rem)] rounded-2xl border border-seam bg-chrome/92 backdrop-blur-md shadow-2xl',
          'px-3 sm:px-4 py-2.5 flex flex-col gap-2',
          dockShown ? 'pointer-events-auto' : 'pointer-events-none',
        ].join(' ')}
      >
        {/* Row 1: Unified Seekbar + Clock */}
        <div className="flex items-center gap-2.5 w-full min-w-0">
          <span
            ref={timeTextRef}
            className="text-xs text-muted kf-tabular w-11 shrink-0 text-right"
          >
            00:00
          </span>
          <div className="relative flex-1 min-w-0 flex items-center min-h-8 kf-control">
            <progress
              ref={progressRef}
              aria-hidden="true"
              value={0}
              max={safeDurationMs}
              data-disabled={!hasTrack ? 'true' : 'false'}
              className="kf-slider-progress pointer-events-none"
            />
            <input
              ref={rangeRef}
              type="range"
              min={0}
              max={safeDurationMs}
              step={100}
              defaultValue={0}
              disabled={!hasTrack || durationMs <= 0}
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
                const targetMs = Number(event.currentTarget.value);
                seekTo(targetMs);
                isScrubbingRef.current = false;
              }}
              className="kf-slider-input absolute inset-0 w-full h-full m-0"
            />
          </div>
          <span className="text-xs text-muted kf-tabular w-11 shrink-0">
            {formatTimeMs(durationMs)}
          </span>
        </div>

        {/* Row 2: Single Transport + Videoke Dock Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 w-full min-w-0">
          {/* Left: Transport + Volume */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <Button
              variant="secondary"
              size="icon"
              disabled={!hasTrack || isLoading}
              onClick={() => void restart()}
              aria-label="Restart track"
              title="Restart"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={!hasTrack}
              loading={isLoading}
              onClick={() => void togglePlayPause()}
              aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
              leftIcon={
                isPlaying ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )
              }
            >
              {isPlaying ? 'Pause' : 'Play'}
            </Button>
            <Button
              variant="secondary"
              size="icon"
              disabled={!hasTrack && !currentQueueId}
              onClick={stopCurrent}
              aria-label="Stop and dequeue current track"
              title="Stop & dequeue"
            >
              <Square className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              disabled={!hasNextTrack}
              onClick={() => void advanceNext()}
              aria-label="Next track in queue"
              title="Next track"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </Button>

            <div className="hidden md:flex items-center gap-1.5 pl-2 w-40">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleToggleMute}
                aria-label={volume === 0 ? 'Unmute audio' : 'Mute audio'}
              >
                {volume === 0 ? (
                  <VolumeX className="h-4 w-4 text-crimson" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4 text-muted" aria-hidden="true" />
                )}
              </Button>
              <div className="flex-1 min-w-0">
                <Slider
                  label="Volume"
                  aria-label="Master volume"
                  value={volumePercent}
                  min={0}
                  max={100}
                  hideLabel
                  showValue={false}
                  onChange={(pct) => setVolume(pct / 100)}
                />
              </div>
            </div>
          </div>

          {/* Right: Videoke Overlays & Controls */}
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenSongbook}
              title="Open Songbook (F2)"
              leftIcon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
            >
              Songbook
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenTheme}
              title="Stage Theme & Lyrics"
              leftIcon={<Palette className="h-4 w-4" aria-hidden="true" />}
            >
              Theme
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenQueue}
              title="Reserved Queue (F4)"
              leftIcon={<ListMusic className="h-4 w-4" aria-hidden="true" />}
            >
              <span>Queue</span>
              {queueCount > 0 && (
                <Badge variant="accent" mono>
                  {queueCount}
                </Badge>
              )}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!hasTrack}
              onClick={onOpenLyrics}
              title="Find or edit lyrics"
              leftIcon={<FileText className="h-4 w-4" aria-hidden="true" />}
            >
              Lyrics
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!hasTrack}
              onClick={onOpenSync}
              title="Adjust lyric sync offset"
              leftIcon={<Clock className="h-4 w-4" aria-hidden="true" />}
            >
              Sync
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onOpenAudioFx}
              title="Audio FX & Mic Mixer"
              leftIcon={<Sliders className="h-4 w-4" aria-hidden="true" />}
            >
              Audio FX
            </Button>
            {isYouTubeTrack && (
              <Button
                variant={youtubeDisplayMode === 'fullscreen' ? 'primary' : 'secondary'}
                size="sm"
                onClick={toggleYouTubeDisplayMode}
                aria-pressed={youtubeDisplayMode === 'fullscreen'}
                aria-label={
                  youtubeDisplayMode === 'fullscreen'
                    ? 'Switch to Stage Lyrics mode'
                    : 'Switch to Video mode'
                }
                title="Toggle Video / Stage Lyrics"
                leftIcon={
                  youtubeDisplayMode === 'fullscreen' ? (
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Tv className="h-4 w-4" aria-hidden="true" />
                  )
                }
              >
                {youtubeDisplayMode === 'fullscreen' ? 'Stage' : 'Video'}
              </Button>
            )}
            <Button
              variant={isRoomActive ? 'primary' : 'secondary'}
              size="sm"
              onClick={onOpenRoom}
              title="Room QR & Guest Security"
              leftIcon={<QrCode className="h-4 w-4" aria-hidden="true" />}
            >
              {isRoomLocked ? 'Locked' : 'Room'}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onOpenSettings}
              aria-label="Open settings"
              title="Settings"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen stage' : 'Enter fullscreen stage'}
              title="Toggle Fullscreen (F)"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
