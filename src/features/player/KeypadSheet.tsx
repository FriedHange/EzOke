import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CornerDownRight, Delete, ListPlus } from 'lucide-react';
import { Badge, Button, MobileBottomSheet, useToastStore } from '@/components';
import { useLibraryStore } from '@/store/libraryStore';
import { useQueueStore } from '@/store/queueStore';
import type { MediaSourceType, Track } from '@/types/track';

export interface KeypadSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenSongbook?: () => void;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const MAX_CODE_LENGTH = 5;

function formatSourceLabel(sourceType: MediaSourceType): string {
  switch (sourceType) {
    case 'local-midi-kar':
      return '.kar MIDI';
    case 'remote-audio':
      return 'Remote -1';
    case 'local-video':
      return 'Video';
    case 'youtube-pip':
      return 'YT PiP';
    case 'youtube-video':
      return 'YT Video';
    default:
      return '-1 Audio';
  }
}

export function KeypadSheet({ open, onClose, onOpenSongbook }: KeypadSheetProps) {
  const tracks = useLibraryStore((state) => state.tracks);
  const isHydrated = useLibraryStore((state) => state.isHydrated);
  const hydrate = useLibraryStore((state) => state.hydrate);
  const findTrackBySongCode = useLibraryStore((state) => state.findTrackBySongCode);
  const enqueue = useQueueStore((state) => state.enqueue);
  const playNext = useQueueStore((state) => state.playNext);
  const showToast = useToastStore((state) => state.showToast);

  const [code, setCode] = useState('');

  useEffect(() => {
    if (open && !isHydrated) {
      void hydrate();
    }
  }, [open, isHydrated, hydrate]);

  const matchedTrack: Track | undefined = useMemo(() => {
    const normalized = code.trim();
    if (normalized.length !== MAX_CODE_LENGTH) {
      return undefined;
    }
    const direct = tracks.find((track) => track.songCode?.trim() === normalized);
    return direct ?? findTrackBySongCode(normalized);
  }, [code, tracks, findTrackBySongCode]);

  const appendDigit = (digit: string) => {
    setCode((prev) => (prev.length >= MAX_CODE_LENGTH ? prev : `${prev}${digit}`));
  };

  const handleBackspace = () => {
    setCode((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setCode('');
  };

  const handleReserve = (priority: 'normal' | 'first') => {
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

    if (priority === 'first') {
      playNext(matchedTrack);
      showToast({
        title: `Playing #${matchedTrack.songCode} next`,
        description: matchedTrack.title,
        variant: 'info',
        durationMs: 2200,
      });
    } else {
      enqueue(matchedTrack);
      showToast({
        title: `Reserved #${matchedTrack.songCode}`,
        description: matchedTrack.title,
        variant: 'success',
        durationMs: 2200,
      });
    }

    setCode('');
  };

  const paddedCode = code.padEnd(MAX_CODE_LENGTH, '-').split('').join(' ');

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title="Song Code Keypad"
      description="Enter a 5-digit songbook number to reserve a track."
      size="md"
    >
      <div className="flex flex-col gap-3.5">
        {/* 5-Digit LED Preview */}
        <div className="rounded-xl border border-seam bg-chrome/70 p-3 flex flex-col gap-2">
          <div
            aria-live="polite"
            aria-label="Entered song code"
            className="kf-led-code rounded-lg py-2.5 text-center text-2xl font-bold tracking-widest"
          >
            {paddedCode}
          </div>

          <div className="min-h-10 flex items-center justify-between gap-2">
            {code.length < MAX_CODE_LENGTH ? (
              <p className="text-xs text-muted">
                Tap a 5-digit code from the Songbook (for example, 10001).
              </p>
            ) : matchedTrack ? (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">
                    {matchedTrack.songCode} — {matchedTrack.title}
                  </p>
                  <Badge variant="emerald" className="shrink-0">
                    {formatSourceLabel(matchedTrack.sourceType)}
                  </Badge>
                </div>
                <p className="text-xs text-muted truncate">{matchedTrack.artist}</p>
              </div>
            ) : !isHydrated && tracks.length === 0 ? (
              <p className="text-xs text-muted">Loading songbook...</p>
            ) : (
              <div className="flex w-full items-center justify-between gap-2">
                <p className="text-xs text-crimson">No song registered for code {code}</p>
                {onOpenSongbook && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onOpenSongbook}
                    leftIcon={<BookOpen className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Songbook
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Thumb-Friendly 0-9 Videoke Grid */}
        <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Videoke numeric keypad">
          {KEYPAD_DIGITS.map((digit) => (
            <Button
              key={digit}
              variant="secondary"
              size="lg"
              onClick={() => appendDigit(digit)}
              className="min-h-13 kf-tabular text-xl font-bold"
            >
              {digit}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="lg"
            disabled={code.length === 0}
            onClick={handleClear}
            className="min-h-13 text-sm font-semibold"
          >
            CLEAR
          </Button>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => appendDigit('0')}
            className="min-h-13 kf-tabular text-xl font-bold"
          >
            0
          </Button>
          <Button
            variant="ghost"
            size="lg"
            disabled={code.length === 0}
            onClick={handleBackspace}
            aria-label="Delete last digit"
            className="min-h-13"
          >
            <Delete className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        {/* Reserve Actions */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Button
            variant="secondary"
            size="md"
            disabled={!matchedTrack}
            onClick={() => handleReserve('first')}
            aria-label="Play 1st (reserve next)"
            leftIcon={<CornerDownRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
            className="min-h-12 px-3 text-sm whitespace-nowrap"
          >
            Play 1st
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!matchedTrack}
            onClick={() => handleReserve('normal')}
            leftIcon={<ListPlus className="h-4 w-4 shrink-0" aria-hidden="true" />}
            className="min-h-12 px-3 text-sm whitespace-nowrap"
          >
            RESERVE
          </Button>
        </div>
      </div>
    </MobileBottomSheet>
  );
}
