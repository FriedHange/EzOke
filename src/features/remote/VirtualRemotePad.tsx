import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Delete,
  ListPlus,
  Minus,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Square,
} from 'lucide-react';
import { Badge, Button, useToastStore } from '@/components';
import { useThemeStore } from '@/core/theme/themeStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { RemoteCommandType, TrackSummary } from '@/types/sync';
import type { Track } from '@/types/track';

export interface VirtualRemotePadProps {
  role?: 'host' | 'cohost' | 'guest';
  allowGuestRemoteControls?: boolean;
  catalogLookup?: (code: string) => TrackSummary | Track | undefined;
  onReserveCode?: (
    track: TrackSummary | Track,
    priority: 'normal' | 'first',
  ) => void | Promise<void>;
  onCommand?: (
    command: RemoteCommandType,
    value?: number | string | boolean,
  ) => void | Promise<void>;
  statusSnapshot?: {
    isPlaying: boolean;
    keyShift: number;
    syncOffsetMs: number;
  };
  className?: string;
}

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const MAX_CODE_LENGTH = 5;

export function VirtualRemotePad({
  role = 'host',
  allowGuestRemoteControls = false,
  catalogLookup,
  onReserveCode,
  onCommand,
  statusSnapshot,
  className = '',
}: VirtualRemotePadProps) {
  const tracks = useLibraryStore((state) => state.tracks);
  const isHydrated = useLibraryStore((state) => state.isHydrated);
  const hydrate = useLibraryStore((state) => state.hydrate);
  const findTrackBySongCode = useLibraryStore((state) => state.findTrackBySongCode);
  const enqueue = useQueueStore((state) => state.enqueue);
  const playNext = useQueueStore((state) => state.playNext);
  const advanceNext = useQueueStore((state) => state.advanceNext);
  const stopCurrent = useQueueStore((state) => state.stopCurrent);

  const playerStatus = usePlayerStore((state) => state.status);
  const playerKeyShift = usePlayerStore((state) => state.keyShift);
  const playerSyncOffsetMs = usePlayerStore((state) => state.syncOffsetMs);
  const togglePlayPause = usePlayerStore((state) => state.togglePlayPause);
  const restart = usePlayerStore((state) => state.restart);
  const nudgeKeyShift = usePlayerStore((state) => state.nudgeKeyShift);
  const nudgeSyncOffset = usePlayerStore((state) => state.nudgeSyncOffset);
  const triggerCompletedScore = usePlayerStore((state) => state.triggerCompletedScore);

  const cycleThemePreset = useThemeStore((state) => state.cycleThemePreset);
  const cycleBackgroundPreset = useThemeStore((state) => state.cycleBackgroundPreset);
  const showToast = useToastStore((state) => state.showToast);

  const [code, setCode] = useState('');

  const canFirstReserve = role === 'host' || role === 'cohost';
  const canUseRemoteControls = role === 'host' || role === 'cohost' || allowGuestRemoteControls;

  const isPlaying = statusSnapshot ? statusSnapshot.isPlaying : playerStatus === 'playing';
  const keyShift = statusSnapshot ? statusSnapshot.keyShift : playerKeyShift;
  const syncOffsetMs = statusSnapshot ? statusSnapshot.syncOffsetMs : playerSyncOffsetMs;

  useEffect(() => {
    if (!catalogLookup && !isHydrated) {
      void hydrate();
    }
  }, [catalogLookup, isHydrated, hydrate]);

  const matchedTrack = useMemo(() => {
    const normalized = code.trim();
    if (normalized.length !== MAX_CODE_LENGTH) {
      return undefined;
    }
    if (catalogLookup) {
      return catalogLookup(normalized);
    }
    const direct = tracks.find((track) => track.songCode?.trim() === normalized);
    return direct ?? findTrackBySongCode(normalized);
  }, [code, catalogLookup, tracks, findTrackBySongCode]);

  const appendDigit = (digit: string) => {
    setCode((prev) => (prev.length >= MAX_CODE_LENGTH ? prev : `${prev}${digit}`));
  };

  const handleBackspace = () => {
    setCode((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setCode('');
  };

  const handleReserve = async (priority: 'normal' | 'first') => {
    if (!matchedTrack) {
      showToast({
        title:
          code.length === MAX_CODE_LENGTH
            ? `Song code ${code} not found`
            : 'Enter a 5-digit song code',
        variant: 'warning',
        durationMs: 2200,
      });
      return;
    }

    if (onReserveCode) {
      await onReserveCode(matchedTrack, priority);
      setCode('');
      return;
    }

    const fullTrack = matchedTrack as Track;
    if (priority === 'first') {
      playNext(fullTrack);
      showToast({
        title: `Playing #${fullTrack.songCode} next`,
        description: fullTrack.title,
        variant: 'info',
        durationMs: 2200,
      });
    } else {
      enqueue(fullTrack);
      showToast({
        title: `Reserved #${fullTrack.songCode}`,
        description: fullTrack.title,
        variant: 'success',
        durationMs: 2200,
      });
    }
    setCode('');
  };

  const dispatchCommand = async (command: RemoteCommandType, value?: number | string | boolean) => {
    if (!canUseRemoteControls) {
      return;
    }
    if (onCommand) {
      await onCommand(command, value);
      return;
    }

    switch (command) {
      case 'toggle-play':
        await togglePlayPause();
        break;
      case 'stop':
        stopCurrent();
        break;
      case 'next':
        await advanceNext();
        break;
      case 'restart':
        await restart();
        break;
      case 'key-shift':
        nudgeKeyShift(typeof value === 'number' ? value : 0);
        break;
      case 'sync-offset':
        nudgeSyncOffset(typeof value === 'number' ? value : 0);
        break;
      case 'cycle-theme':
        cycleThemePreset();
        break;
      case 'cycle-bg':
        cycleBackgroundPreset();
        break;
      case 'trigger-score':
        triggerCompletedScore();
        break;
      default:
        break;
    }
  };

  const paddedCode = code.padEnd(MAX_CODE_LENGTH, '_').split('').join(' ');

  return (
    <div
      className={['rounded-xl border border-seam bg-chrome p-4 flex flex-col gap-4', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="rounded-xl border border-seam bg-canvas p-3.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted">Song Code</span>
          <Badge variant={canUseRemoteControls ? 'emerald' : 'neutral'}>
            {role === 'host' ? 'Host' : role === 'cohost' ? 'Co-Host' : 'Guest'}
          </Badge>
        </div>
        <div
          aria-live="polite"
          aria-label="Entered song code"
          className="kf-led-code text-center py-2 text-2xl tracking-widest rounded-lg"
        >
          {paddedCode}
        </div>
        <p className="text-xs text-center truncate min-h-4 text-muted">
          {code.length < MAX_CODE_LENGTH
            ? 'Type a 5-digit song code from the songbook'
            : matchedTrack
              ? `${matchedTrack.title} — ${matchedTrack.artist}`
              : !catalogLookup && !isHydrated && tracks.length === 0
                ? 'Loading songbook...'
                : `No song registered for code ${code}`}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Song code numeric keypad">
        {KEYPAD_KEYS.map((digit) => (
          <Button
            key={digit}
            variant="secondary"
            size="lg"
            onClick={() => appendDigit(digit)}
            className="min-h-12 kf-tabular text-lg font-semibold"
          >
            {digit}
          </Button>
        ))}
        <Button
          variant="ghost"
          size="lg"
          onClick={handleClear}
          disabled={code.length === 0}
          aria-label="Clear code"
          className="min-h-12 text-xs font-semibold"
        >
          CLR
        </Button>
        <Button
          variant="secondary"
          size="lg"
          onClick={() => appendDigit('0')}
          className="min-h-12 kf-tabular text-lg font-semibold"
        >
          0
        </Button>
        <Button
          variant="ghost"
          size="lg"
          onClick={handleBackspace}
          disabled={code.length === 0}
          aria-label="Backspace digit"
          className="min-h-12"
        >
          <Delete className="h-5 w-5" aria-hidden="true" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="primary"
          size="lg"
          disabled={!matchedTrack}
          onClick={() => void handleReserve('normal')}
          leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
          className={canFirstReserve ? 'min-h-12' : 'col-span-2 min-h-12'}
        >
          RESERVE
        </Button>
        {canFirstReserve && (
          <Button
            variant="secondary"
            size="lg"
            disabled={!matchedTrack}
            onClick={() => void handleReserve('first')}
            className="min-h-12"
          >
            1ST RESERVE
          </Button>
        )}
      </div>

      <div className="border-t border-seam pt-3 flex flex-col gap-2.5">
        {!canUseRemoteControls && (
          <div className="flex items-center gap-2 rounded-lg border border-seam bg-deck px-3 py-2 text-xs text-muted">
            <ShieldAlert className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            <span>Transport and stage controls require Co-Host or Host permission.</span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('toggle-play')}
            leftIcon={
              isPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )
            }
            className="min-h-12 text-xs"
          >
            {isPlaying ? 'Pause' : 'Play'}
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('stop')}
            leftIcon={<Square className="h-4 w-4" aria-hidden="true" />}
            aria-label="Stop and dequeue current track"
            className="min-h-12 text-xs"
          >
            Stop
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('restart')}
            leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12 text-xs"
          >
            Restart
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('next')}
            leftIcon={<SkipForward className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12 text-xs"
          >
            Next
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('key-shift', -1)}
            leftIcon={<Minus className="h-3.5 w-3.5" aria-hidden="true" />}
            aria-label="Key down"
            className="min-h-12 text-xs"
          >
            Key
          </Button>
          <div className="flex items-center justify-center rounded-lg border border-seam bg-deck text-xs font-medium text-ink kf-tabular">
            Key {keyShift > 0 ? `+${keyShift}` : keyShift}
          </div>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('key-shift', 1)}
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            aria-label="Key up"
            className="min-h-12 text-xs"
          >
            Key
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('sync-offset', -100)}
            leftIcon={<Minus className="h-3.5 w-3.5" aria-hidden="true" />}
            aria-label="Sync earlier"
            className="min-h-12 text-xs"
          >
            Sync
          </Button>
          <div className="flex items-center justify-center rounded-lg border border-seam bg-deck text-xs font-medium text-ink kf-tabular">
            {syncOffsetMs > 0 ? `+${syncOffsetMs}` : syncOffsetMs}ms
          </div>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('sync-offset', 100)}
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            aria-label="Sync later"
            className="min-h-12 text-xs"
          >
            Sync
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('cycle-theme')}
            leftIcon={<Palette className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12 text-xs"
          >
            Theme
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('cycle-bg')}
            leftIcon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12 text-xs"
          >
            BG
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!canUseRemoteControls}
            onClick={() => void dispatchCommand('trigger-score')}
            leftIcon={<Award className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12 text-xs"
          >
            Score
          </Button>
        </div>
      </div>
    </div>
  );
}
