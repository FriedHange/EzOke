import { useEffect, useMemo, useState } from 'react';
import { Film, Music, SkipForward, Tv, User, X } from 'lucide-react';
import { Badge, Button } from '@/components';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { QueueItem } from '@/types/queue';
import { isYouTubeSource } from '@/types/track';

const UP_NEXT_WINDOW_MS = 10000;
const POLL_INTERVAL_MS = 250;

function findNextQueueItem(
  items: readonly QueueItem[],
  currentQueueId: string | null,
): QueueItem | null {
  if (items.length === 0) {
    return null;
  }
  if (!currentQueueId) {
    return items[0];
  }
  const currentIdx = items.findIndex((item) => item.queueId === currentQueueId);
  if (currentIdx < 0) {
    return items[0];
  }
  return items[currentIdx + 1] ?? null;
}

export function UpNextBanner() {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const status = usePlayerStore((state) => state.status);
  const durationMs = usePlayerStore((state) => state.durationMs);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);

  const items = useQueueStore((state) => state.items);
  const currentQueueId = useQueueStore((state) => state.currentQueueId);
  const advanceNext = useQueueStore((state) => state.advanceNext);

  const nextItem = useMemo(() => findNextQueueItem(items, currentQueueId), [items, currentQueueId]);

  const transitionKey = activeTrack && nextItem ? `${activeTrack.id}::${nextItem.queueId}` : '';

  const [bannerState, setBannerState] = useState<{
    visible: boolean;
    secondsLeft: number;
  }>({ visible: false, secondsLeft: 0 });
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const canShowBanner =
    Boolean(activeTrack && nextItem) &&
    durationMs > 0 &&
    (status === 'playing' || status === 'paused');

  useEffect(() => {
    if (!canShowBanner) {
      return;
    }

    const evaluate = () => {
      const currentMs = getCurrentTimeMs();
      const remainingMs = durationMs - currentMs;
      const shouldShow = currentMs > 0 && remainingMs > 0 && remainingMs <= UP_NEXT_WINDOW_MS;
      const nextSeconds = shouldShow ? Math.max(1, Math.ceil(remainingMs / 1000)) : 0;

      setBannerState((prev) => {
        if (prev.visible === shouldShow && prev.secondsLeft === nextSeconds) {
          return prev;
        }
        return { visible: shouldShow, secondsLeft: nextSeconds };
      });
    };

    const initialTimerId = window.setTimeout(evaluate, 0);
    const intervalId = status === 'playing' ? window.setInterval(evaluate, POLL_INTERVAL_MS) : null;

    return () => {
      window.clearTimeout(initialTimerId);
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
    };
  }, [canShowBanner, durationMs, status, getCurrentTimeMs, transitionKey]);

  if (!canShowBanner || !bannerState.visible || !nextItem || dismissedKey === transitionKey) {
    return null;
  }

  const isYouTube = isYouTubeSource(nextItem.track.sourceType);
  const isVideo = nextItem.track.sourceType === 'local-video';
  const sourceLabel = isYouTube
    ? 'YouTube'
    : isVideo
      ? 'Local Video'
      : nextItem.track.sourceType === 'local-midi-kar'
        ? 'Local MIDI'
        : nextItem.track.sourceType === 'remote-audio'
          ? 'Remote Audio'
          : 'Local Audio';

  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label="Up next in queue"
      className="rounded-xl border border-accent/40 bg-deck px-4 py-3 shadow-xl flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="flex flex-col min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-accent">
              Up next in <span className="kf-tabular">{bannerState.secondsLeft}s</span>
            </span>
            <Badge
              variant={isYouTube ? 'sky' : 'emerald'}
              icon={
                isYouTube ? (
                  <Tv className="h-3 w-3" aria-hidden="true" />
                ) : isVideo ? (
                  <Film className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Music className="h-3 w-3" aria-hidden="true" />
                )
              }
            >
              {sourceLabel}
            </Badge>
            {nextItem.addedBy && (
              <Badge variant="neutral" icon={<User className="h-3 w-3" aria-hidden="true" />}>
                {nextItem.addedBy}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm font-medium text-ink truncate">
            {nextItem.track.title}{' '}
            <span className="text-muted font-normal">— {nextItem.track.artist}</span>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <Button
          variant="primary"
          size="sm"
          onClick={() => void advanceNext()}
          leftIcon={<SkipForward className="h-4 w-4" aria-hidden="true" />}
          className="min-h-12 lg:min-h-9"
        >
          Skip now
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setDismissedKey(transitionKey)}
          aria-label="Dismiss up next banner"
          className="min-h-12 min-w-12 lg:min-h-9 lg:min-w-9"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </aside>
  );
}
