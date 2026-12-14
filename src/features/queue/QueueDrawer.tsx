import { useRef, useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Film,
  Globe,
  GripVertical,
  ListMusic,
  Music,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Tv,
  User,
  X,
} from 'lucide-react';
import { Badge, Button, ConfirmDialog, EmptyState, useToastStore } from '@/components';
import { formatTimeMs } from '@/features/player/timeFormat';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { QueueItem } from '@/types/queue';
import { isYouTubeSource, type Track } from '@/types/track';

export interface QueueDrawerProps {
  onTrackSelect?: (item: QueueItem) => void;
  onJumpToLibrary?: () => void;
  onJumpToYouTube?: () => void;
  itemsOverride?: QueueItem[];
  currentQueueIdOverride?: string | null;
  clientId?: string;
  canManageAll?: boolean;
  onCancelItem?: (queueId: string) => void;
  onReorderItem?: (fromIndex: number, toIndex: number) => void;
  onPlayItem?: (item: QueueItem) => void;
  onClearQueue?: () => void;
  className?: string;
}

function SourceBadge({ track }: { track: Track }) {
  const { sourceType, guideVocalBlobKey } = track;

  if (sourceType === 'youtube-pip') {
    return (
      <Badge variant="sky" icon={<Tv className="h-3 w-3" aria-hidden="true" />}>
        YT PiP
      </Badge>
    );
  }
  if (isYouTubeSource(sourceType)) {
    return (
      <Badge variant="sky" icon={<Tv className="h-3 w-3" aria-hidden="true" />}>
        YT Video
      </Badge>
    );
  }
  if (sourceType === 'local-video') {
    return (
      <Badge variant="emerald" icon={<Film className="h-3 w-3" aria-hidden="true" />}>
        Video
      </Badge>
    );
  }
  if (sourceType === 'local-midi-kar') {
    return (
      <Badge variant="emerald" icon={<Music className="h-3 w-3" aria-hidden="true" />}>
        MIDI
      </Badge>
    );
  }
  if (sourceType === 'remote-audio') {
    return (
      <Badge variant="emerald" icon={<Globe className="h-3 w-3" aria-hidden="true" />}>
        Remote
      </Badge>
    );
  }

  return (
    <Badge variant="emerald" icon={<Music className="h-3 w-3" aria-hidden="true" />}>
      {guideVocalBlobKey ? 'Dual -1' : '-1'}
    </Badge>
  );
}

export function QueueDrawer({
  onTrackSelect,
  onJumpToLibrary,
  onJumpToYouTube,
  itemsOverride,
  currentQueueIdOverride,
  clientId,
  canManageAll = true,
  onCancelItem,
  onReorderItem,
  onPlayItem,
  onClearQueue,
  className = '',
}: QueueDrawerProps) {
  const storeItems = useQueueStore((state) => state.items);
  const history = useQueueStore((state) => state.history);
  const storeCurrentQueueId = useQueueStore((state) => state.currentQueueId);
  const hasActiveTrack = usePlayerStore((state) => state.activeTrack !== null);
  const playQueueItem = useQueueStore((state) => state.playQueueItem);
  const reorder = useQueueStore((state) => state.reorder);
  const moveItem = useQueueStore((state) => state.moveItem);
  const remove = useQueueStore((state) => state.remove);
  const stopCurrent = useQueueStore((state) => state.stopCurrent);
  const clear = useQueueStore((state) => state.clear);
  const advanceNext = useQueueStore((state) => state.advanceNext);
  const playPrevious = useQueueStore((state) => state.playPrevious);

  const showToast = useToastStore((state) => state.showToast);

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const [singerDraft, setSingerDraft] = useState('');
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const dragFromIndexRef = useRef<number | null>(null);

  const items = itemsOverride ?? storeItems;
  const currentQueueId =
    currentQueueIdOverride !== undefined ? currentQueueIdOverride : storeCurrentQueueId;
  const isClientMode = itemsOverride !== undefined || clientId !== undefined;

  const nextItem = (() => {
    if (items.length === 0) return null;
    if (!currentQueueId) return items[0];
    const idx = items.findIndex((item) => item.queueId === currentQueueId);
    return idx >= 0 ? (items[idx + 1] ?? null) : items[0];
  })();

  const hasPrevious = !isClientMode && history.length > 0;

  const handlePlayItem = async (item: QueueItem) => {
    if (onPlayItem) {
      onPlayItem(item);
    } else {
      await playQueueItem(item.queueId);
    }
    onTrackSelect?.(item);
  };

  const handleRemoveItem = (queueId: string) => {
    if (onCancelItem) {
      onCancelItem(queueId);
      return;
    }
    remove(queueId);
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    if (onReorderItem) {
      onReorderItem(fromIndex, toIndex);
      return;
    }
    reorder(fromIndex, toIndex);
  };

  const handleSaveSinger = (queueId: string) => {
    const trimmed = singerDraft.trim();
    useQueueStore.setState((state) => ({
      items: state.items.map((item) => {
        if (item.queueId !== queueId) {
          return item;
        }
        if (!trimmed) {
          const rest = { ...item };
          delete rest.addedBy;
          return rest;
        }
        return { ...item, addedBy: trimmed };
      }),
    }));
    setEditingQueueId(null);
    setSingerDraft('');
  };

  const handleConfirmClear = () => {
    const count = items.length;
    if (onClearQueue) {
      onClearQueue();
    } else {
      clear();
    }
    setConfirmClearOpen(false);
    showToast({
      title: 'Queue cleared',
      description: `Removed ${count} ${count === 1 ? 'track' : 'tracks'} from the party queue.`,
      variant: 'info',
    });
  };

  const handleDragStart = (event: DragEvent<HTMLLIElement>, index: number) => {
    if (!canManageAll) return;
    dragFromIndexRef.current = index;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (event: DragEvent<HTMLLIElement>, index: number) => {
    if (!canManageAll) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>, toIndex: number) => {
    if (!canManageAll) return;
    event.preventDefault();
    const rawIndex = event.dataTransfer.getData('text/plain');
    const parsedFrom = rawIndex !== '' ? Number(rawIndex) : dragFromIndexRef.current;
    dragFromIndexRef.current = null;
    setDragOverIndex(null);

    if (parsedFrom !== null && Number.isInteger(parsedFrom) && parsedFrom !== toIndex) {
      handleReorder(parsedFrom, toIndex);
    }
  };

  const handleDragEnd = () => {
    dragFromIndexRef.current = null;
    setDragOverIndex(null);
  };

  return (
    <div className={['h-full flex flex-col gap-3 min-h-0', className].filter(Boolean).join(' ')}>
      {canManageAll && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-seam">
          <div className="flex items-center gap-1.5">
            {!isClientMode && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!hasPrevious}
                  onClick={() => void playPrevious()}
                  leftIcon={<SkipBack className="h-3.5 w-3.5" aria-hidden="true" />}
                  aria-label="Play previous queued track"
                  className="min-h-11 lg:min-h-9"
                >
                  Prev
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!nextItem}
                  onClick={() => void advanceNext()}
                  leftIcon={<SkipForward className="h-3.5 w-3.5" aria-hidden="true" />}
                  aria-label="Skip to next queued track"
                  className="min-h-11 lg:min-h-9"
                >
                  Next
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!currentQueueId && !hasActiveTrack}
                  onClick={stopCurrent}
                  leftIcon={<Square className="h-3.5 w-3.5" aria-hidden="true" />}
                  aria-label="Stop and dequeue current track"
                  className="min-h-11 lg:min-h-9"
                >
                  Stop
                </Button>
              </>
            )}
          </div>

          <Button
            variant="ghost"
            size="sm"
            disabled={items.length === 0}
            onClick={() => setConfirmClearOpen(true)}
            leftIcon={<Trash2 className="h-3.5 w-3.5 text-crimson" aria-hidden="true" />}
            aria-label="Clear party queue"
            className="min-h-11 lg:min-h-9 text-crimson"
          >
            Clear
          </Button>
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<ListMusic className="h-5 w-5" />}
          title="Queue is empty"
          description="Queue local tracks, MIDI files, or online songs to build your party lineup."
          action={
            onJumpToLibrary ? (
              <Button variant="secondary" size="sm" onClick={onJumpToLibrary}>
                Browse songbook
              </Button>
            ) : undefined
          }
          secondaryAction={
            onJumpToYouTube ? (
              <Button variant="primary" size="sm" onClick={onJumpToYouTube}>
                Online search
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ol
          aria-label="Queued tracks"
          className="flex-1 min-h-0 overflow-y-auto kf-scroll-contain flex flex-col gap-2.5 pr-0.5"
        >
          {items.map((item, index) => {
            const isCurrent = item.queueId === currentQueueId;
            const isNext = nextItem?.queueId === item.queueId && !isCurrent;
            const isEditingSinger = editingQueueId === item.queueId;
            const isDropTarget = dragOverIndex === index;
            const isOwner = Boolean(clientId && item.addedByClientId === clientId);
            const canCancel = canManageAll || isOwner;

            return (
              <li
                key={item.queueId}
                draggable={canManageAll}
                onDragStart={(event) => handleDragStart(event, index)}
                onDragOver={(event) => handleDragOver(event, index)}
                onDrop={(event) => handleDrop(event, index)}
                onDragEnd={handleDragEnd}
                className={[
                  'rounded-xl border p-3 flex flex-col gap-2.5 transition-colors',
                  isCurrent ? 'border-accent/60 bg-amber-tint/20' : 'border-seam bg-deck',
                  isDropTarget ? 'ring-2 ring-accent' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="flex items-start gap-2 min-w-0">
                  {canManageAll && (
                    <span
                      className="mt-1 text-muted cursor-grab active:cursor-grabbing shrink-0"
                      aria-hidden="true"
                      title="Drag to reorder"
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="kf-tabular text-xs text-muted shrink-0">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="kf-tabular text-xs font-semibold text-accent shrink-0">
                        {item.track.songCode}
                      </span>
                      <p className="text-sm font-medium text-ink truncate">{item.track.title}</p>
                    </div>
                    <p className="text-xs text-muted truncate">{item.track.artist}</p>
                  </div>

                  {canCancel && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemoveItem(item.queueId)}
                      aria-label={`Remove ${item.track.title} from queue`}
                      className="-mr-1 -mt-1 min-h-10 min-w-10 lg:min-h-8 lg:min-w-8 p-1 text-muted shrink-0"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <SourceBadge track={item.track} />
                  {isCurrent && <Badge variant="accent">Playing</Badge>}
                  {isNext && <Badge variant="neutral">Up Next</Badge>}
                  {item.addedBy && (
                    <Badge variant="neutral" icon={<User className="h-3 w-3" aria-hidden="true" />}>
                      {item.addedBy}
                    </Badge>
                  )}
                  <span className="kf-tabular text-xs text-muted ml-auto">
                    {item.track.durationMs > 0 ? formatTimeMs(item.track.durationMs) : '--:--'}
                  </span>
                </div>

                {canManageAll && !isClientMode && isEditingSinger ? (
                  <form
                    className="flex items-center gap-1.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      handleSaveSinger(item.queueId);
                    }}
                  >
                    <input
                      type="text"
                      value={singerDraft}
                      onChange={(event) => setSingerDraft(event.target.value)}
                      placeholder="Singer name"
                      aria-label={`Singer name for ${item.track.title}`}
                      className="flex-1 min-w-0 min-h-10 rounded-lg border border-seam bg-chrome px-2.5 py-1.5 text-base lg:text-xs text-ink placeholder:text-muted focus:border-accent"
                    />
                    <Button type="submit" variant="primary" size="sm">
                      Save
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingQueueId(null);
                        setSingerDraft('');
                      }}
                    >
                      Cancel
                    </Button>
                  </form>
                ) : null}

                {canManageAll && (
                  <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0 pt-1 border-t border-seam/60">
                    <div className="flex items-center gap-1 min-w-0">
                      <Button
                        variant="secondary"
                        size="icon"
                        disabled={index === 0}
                        onClick={() =>
                          onReorderItem
                            ? handleReorder(index, index - 1)
                            : moveItem(item.queueId, 'up')
                        }
                        aria-label={`Move ${item.track.title} up`}
                        className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 p-1.5 shrink-0"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="icon"
                        disabled={index === items.length - 1}
                        onClick={() =>
                          onReorderItem
                            ? handleReorder(index, index + 1)
                            : moveItem(item.queueId, 'down')
                        }
                        aria-label={`Move ${item.track.title} down`}
                        className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 p-1.5 shrink-0"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      {!isClientMode && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditingQueueId(item.queueId);
                            setSingerDraft(item.addedBy ?? '');
                          }}
                          leftIcon={<User className="h-3.5 w-3.5" aria-hidden="true" />}
                          aria-label={`Tag singer for ${item.track.title}`}
                          className="min-h-11 lg:min-h-8 px-2 text-xs"
                        >
                          {item.addedBy ? 'Edit' : 'Singer'}
                        </Button>
                      )}
                    </div>

                    <Button
                      variant={isCurrent ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => void handlePlayItem(item)}
                      leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                      aria-label={`Play ${item.track.title} now`}
                      className="min-h-11 lg:min-h-8 px-2.5 text-xs shrink-0"
                    >
                      Play Now
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear party queue"
        description={`Remove all ${items.length} ${items.length === 1 ? 'track' : 'tracks'} from the queue?`}
        confirmLabel="Clear queue"
        variant="danger"
        onConfirm={handleConfirmClear}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
