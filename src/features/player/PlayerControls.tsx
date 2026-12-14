import { useEffect, useRef } from 'react';
import { Maximize2, Minimize2, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { Button, Slider } from '@/components';
import { usePlayerStore } from '@/store/playerStore';
import { formatTimeMs } from './timeFormat';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5] as const;

export interface PlayerControlsProps {
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  compact?: boolean;
}

export function PlayerControls({
  isFullscreen = false,
  onToggleFullscreen,
  compact = false,
}: PlayerControlsProps) {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const status = usePlayerStore((state) => state.status);
  const durationMs = usePlayerStore((state) => state.durationMs);
  const volume = usePlayerStore((state) => state.volume);
  const playbackRate = usePlayerStore((state) => state.playbackRate);
  const togglePlayPause = usePlayerStore((state) => state.togglePlayPause);
  const seekTo = usePlayerStore((state) => state.seekTo);
  const restart = usePlayerStore((state) => state.restart);
  const setVolume = usePlayerStore((state) => state.setVolume);
  const setPlaybackRate = usePlayerStore((state) => state.setPlaybackRate);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);

  const progressRef = useRef<HTMLProgressElement | null>(null);
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);
  const previousVolumeRef = useRef(0.85);

  const hasTrack = activeTrack !== null;
  const isPlaying = status === 'playing';
  const isLoading = status === 'loading';
  const safeDurationMs = durationMs > 0 ? durationMs : 1;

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

  const handleCycleRate = () => {
    const currentIndex = PLAYBACK_RATES.findIndex((rate) => rate === playbackRate);
    const nextRate = PLAYBACK_RATES[(currentIndex + 1) % PLAYBACK_RATES.length];
    setPlaybackRate(nextRate);
  };

  const volumePercent = Math.round(volume * 100);

  return (
    <div className="w-full max-w-full min-w-0 rounded-xl border border-seam bg-chrome px-3 sm:px-4 py-3 flex flex-col gap-3">
      {/* Seekbar Row */}
      <div className="flex items-center gap-2.5 sm:gap-3 w-full min-w-0">
        <span ref={timeTextRef} className="text-xs text-muted kf-tabular w-11 shrink-0 text-right">
          00:00
        </span>
        <div className="relative flex-1 min-w-0 flex items-center min-h-9 kf-control">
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

      {/* Transport Buttons + Speed + Volume + Fullscreen */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 w-full min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Button
            variant="secondary"
            size="icon"
            disabled={!hasTrack || isLoading}
            onClick={() => void restart()}
            aria-label="Restart track"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="primary"
            size={compact ? 'md' : 'lg'}
            disabled={!hasTrack}
            loading={isLoading}
            onClick={() => void togglePlayPause()}
            aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
            leftIcon={
              isPlaying ? (
                <Pause className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Play className="h-5 w-5" aria-hidden="true" />
              )
            }
          >
            {isPlaying ? 'Pause' : 'Play'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!hasTrack}
            onClick={handleCycleRate}
            aria-label={`Playback speed ${playbackRate}x`}
            className="kf-tabular"
          >
            {playbackRate}x
          </Button>
        </div>

        <div className="flex items-center gap-2.5 ml-auto">
          <div className="hidden sm:flex items-center gap-2 w-40">
            <Button
              variant="ghost"
              size="icon"
              onClick={handleToggleMute}
              aria-label={volume === 0 ? 'Unmute audio' : 'Mute audio'}
            >
              {volume === 0 ? (
                <VolumeX className="h-4 w-4 text-crimson" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
            <div className="flex-1">
              <Slider
                label="Volume"
                aria-label="Playback volume"
                value={volumePercent}
                min={0}
                max={100}
                hideLabel
                showValue={false}
                onChange={(pct) => setVolume(pct / 100)}
              />
            </div>
            <span className="text-xs text-muted kf-tabular w-9 text-right">{volumePercent}%</span>
          </div>

          {onToggleFullscreen && (
            <Button
              variant="secondary"
              size="icon"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen stage' : 'Enter fullscreen stage'}
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
