import { useState } from 'react';
import { BookmarkCheck, BookmarkPlus, Minus, Plus, RotateCcw } from 'lucide-react';
import { Badge, Button, useToastStore } from '@/components';
import { MAX_SYNC_OFFSET_MS, MIN_SYNC_OFFSET_MS } from '@/core/lyrics/syncEngine';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { formatOffsetMs } from './timeFormat';

export interface SyncOffsetControlProps {
  syncOffsetMs?: number;
  disabled?: boolean;
  onOffsetChange?: (nextOffsetMs: number) => void;
  onNudge?: (deltaMs: number) => void;
}

export function SyncOffsetControl({
  syncOffsetMs: propOffset,
  disabled: propDisabled,
  onOffsetChange,
  onNudge,
}: SyncOffsetControlProps) {
  const storeOffset = usePlayerStore((state) => state.syncOffsetMs);
  const setStoreOffset = usePlayerStore((state) => state.setSyncOffsetMs);
  const nudgeStoreOffset = usePlayerStore((state) => state.nudgeSyncOffset);
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const lyricsDoc = usePlayerStore((state) => state.lyricsDoc);
  const libraryTracks = useLibraryStore((state) => state.tracks);
  const saveOnlineTrackToSongbook = useLibraryStore((state) => state.saveOnlineTrackToSongbook);
  const showToast = useToastStore((state) => state.showToast);
  const [isSaving, setIsSaving] = useState(false);
  const hasTrack = activeTrack !== null;
  const savedMatch = activeTrack
    ? libraryTracks.find(
        (t) =>
          t.id === activeTrack.id ||
          (Boolean(activeTrack.youtubeVideoId) &&
            t.youtubeVideoId === activeTrack.youtubeVideoId),
      )
    : undefined;
  const isOnlineOrUnsaved = Boolean(
    activeTrack && (!savedMatch || !activeTrack.hasBlobInDb),
  );
  const handleSaveToSongbook = async () => {
    if (!activeTrack) return;
    setIsSaving(true);
    try {
      const saved = await saveOnlineTrackToSongbook(activeTrack, {
        syncOffsetMs: offsetMs,
        lyricsDoc,
      });
      usePlayerStore.setState((state) => ({
        activeTrack:
          state.activeTrack && state.activeTrack.id === activeTrack.id
            ? { ...state.activeTrack, songCode: saved.songCode, syncOffsetMs: saved.syncOffsetMs }
            : state.activeTrack,
      }));
      showToast({
        title: savedMatch
          ? `Updated #${saved.songCode} sync (${formatOffsetMs(offsetMs)})`
          : `Saved to Songbook as #${saved.songCode}`,
        description: `${saved.title} · Sync ${formatOffsetMs(offsetMs)}`,
        variant: 'success',
        durationMs: 3000,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const offsetMs = propOffset ?? storeOffset;
  const disabled = propDisabled ?? !hasTrack;

  const nudge = (deltaMs: number) => {
    if (onNudge) {
      onNudge(deltaMs);
      return;
    }
    if (onOffsetChange) {
      onOffsetChange(Math.max(MIN_SYNC_OFFSET_MS, Math.min(MAX_SYNC_OFFSET_MS, offsetMs + deltaMs)));
      return;
    }
    nudgeStoreOffset(deltaMs);
  };

  const reset = () => {
    if (onOffsetChange) {
      onOffsetChange(0);
      return;
    }
    setStoreOffset(0);
  };

  return (
    <div className="w-full max-w-full min-w-0 rounded-xl border border-seam bg-deck px-3 sm:px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-xs font-medium text-ink">Lyric sync</span>
        <Badge variant={offsetMs === 0 ? 'neutral' : 'accent'} mono>
          {formatOffsetMs(offsetMs)}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || offsetMs <= MIN_SYNC_OFFSET_MS}
          onClick={() => nudge(-2000)}
          aria-label="Delay lyrics by 2 seconds"
          className="kf-tabular"
        >
          -2s
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || offsetMs <= MIN_SYNC_OFFSET_MS}
          onClick={() => nudge(-500)}
          aria-label="Delay lyrics by 500ms"
          className="kf-tabular"
        >
          -500
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || offsetMs <= MIN_SYNC_OFFSET_MS}
          onClick={() => nudge(-100)}
          aria-label="Delay lyrics by 100ms"
          leftIcon={<Minus className="h-3.5 w-3.5" aria-hidden="true" />}
          className="kf-tabular"
        >
          100ms
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || offsetMs >= MAX_SYNC_OFFSET_MS}
          onClick={() => nudge(100)}
          aria-label="Advance lyrics by 100ms"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          className="kf-tabular"
        >
          100ms
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || offsetMs >= MAX_SYNC_OFFSET_MS}
          onClick={() => nudge(500)}
          aria-label="Advance lyrics by 500ms"
          className="kf-tabular"
        >
          +500
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || offsetMs >= MAX_SYNC_OFFSET_MS}
          onClick={() => nudge(2000)}
          aria-label="Advance lyrics by 2 seconds"
          className="kf-tabular"
        >
          +2s
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || offsetMs === 0}
          onClick={reset}
          aria-label="Reset lyric sync offset to 0ms"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Reset
        </Button>
        {!onOffsetChange && !onNudge && isOnlineOrUnsaved && (
          <Button
            variant={savedMatch ? 'secondary' : 'primary'}
            size="sm"
            loading={isSaving}
            disabled={disabled || isSaving}
            onClick={() => void handleSaveToSongbook()}
            aria-label="Save track and lyric sync to Songbook"
            leftIcon={
              savedMatch ? (
                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
          >
            {savedMatch ? `Save Sync (#${savedMatch.songCode})` : 'Save to Songbook'}
          </Button>
        )}
      </div>
    </div>
  );
}
