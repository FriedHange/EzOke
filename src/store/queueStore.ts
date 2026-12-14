import { create } from 'zustand';
import { registerQueueNavigationHooks, usePlayerStore } from '@/store/playerStore';
import type { QueueItem } from '@/types/queue';
import type { Track } from '@/types/track';

const MAX_HISTORY_ITEMS = 50;

let queueSeq = 0;

function shouldAutoStartOnQueueAdd(): boolean {
  const playerState = usePlayerStore.getState();
  if (playerState.status === 'ended') {
    return true;
  }
  return (
    playerState.activeTrack !== null &&
    playerState.durationMs > 0 &&
    playerState.getCurrentTimeMs() >= playerState.durationMs - 250
  );
}

function createQueueItem(track: Track, addedBy?: string, addedByClientId?: string): QueueItem {
  queueSeq += 1;
  const cleanAddedBy = addedBy?.trim();
  const cleanClientId = addedByClientId?.trim();
  return {
    queueId: `q-${Date.now()}-${queueSeq}`,
    track,
    ...(cleanAddedBy ? { addedBy: cleanAddedBy } : {}),
    ...(cleanClientId ? { addedByClientId: cleanClientId } : {}),
    addedAt: Date.now(),
  };
}

export interface EnqueueWithLimitOptions {
  addedBy?: string;
  addedByClientId?: string;
  maxSongsPerGuest: number;
  priority?: 'normal' | 'first';
}

export type EnqueueWithLimitResult = { ok: true; item: QueueItem } | { ok: false; reason: string };

export interface QueueStoreState {
  items: QueueItem[];
  history: QueueItem[];
  currentQueueId: string | null;

  enqueue: (track: Track, addedBy?: string, addedByClientId?: string) => QueueItem;
  playNext: (track: Track, addedBy?: string, addedByClientId?: string) => QueueItem;
  playNow: (track: Track, addedBy?: string, addedByClientId?: string) => Promise<QueueItem>;
  playQueueItem: (queueId: string) => Promise<QueueItem | null>;
  hasTrackInQueue: (trackId: string) => boolean;
  countByClientId: (clientId: string) => number;
  enqueueWithLimit: (track: Track, options: EnqueueWithLimitOptions) => EnqueueWithLimitResult;
  reorder: (fromIndex: number, toIndex: number) => void;
  moveItem: (queueId: string, direction: 'up' | 'down') => void;
  remove: (queueId: string) => void;
  stopCurrent: () => void;
  clear: () => void;
  advanceNext: () => Promise<QueueItem | null>;
  playPrevious: () => Promise<QueueItem | null>;
  getNextItem: () => QueueItem | null;
}

export const useQueueStore = create<QueueStoreState>((set, get) => ({
  items: [],
  history: [],
  currentQueueId: null,

  enqueue: (track, addedBy, addedByClientId) => {
    const shouldAutoStart = shouldAutoStartOnQueueAdd();
    const newItem = createQueueItem(track, addedBy, addedByClientId);
    set((state) => ({
      items: [...state.items, newItem],
    }));
    if (shouldAutoStart) {
      void get().advanceNext();
    }
    return newItem;
  },

  playNext: (track, addedBy, addedByClientId) => {
    const shouldAutoStart = shouldAutoStartOnQueueAdd();
    const newItem = createQueueItem(track, addedBy, addedByClientId);
    set((state) => {
      const currentIdx = state.currentQueueId
        ? state.items.findIndex((item) => item.queueId === state.currentQueueId)
        : -1;
      const insertAt = currentIdx >= 0 ? currentIdx + 1 : 0;
      const nextItems = [...state.items];
      nextItems.splice(insertAt, 0, newItem);
      return { items: nextItems };
    });
    if (shouldAutoStart) {
      void get().advanceNext();
    }
    return newItem;
  },

  playNow: async (track, addedBy, addedByClientId) => {
    const newItem = createQueueItem(track, addedBy, addedByClientId);
    set((state) => {
      const currentIdx = state.currentQueueId
        ? state.items.findIndex((item) => item.queueId === state.currentQueueId)
        : -1;
      let nextHistory = state.history;
      const remaining = [...state.items];

      if (currentIdx >= 0) {
        const [previousCurrent] = remaining.splice(currentIdx, 1);
        nextHistory = [...nextHistory.slice(-(MAX_HISTORY_ITEMS - 1)), previousCurrent];
      }

      return {
        items: [newItem, ...remaining],
        history: nextHistory,
        currentQueueId: newItem.queueId,
      };
    });

    await usePlayerStore
      .getState()
      .loadTrack(newItem.track, { autoplay: true, autoPlay: true, singer: newItem.addedBy });
    return newItem;
  },

  playQueueItem: async (queueId) => {
    const state = get();
    const target = state.items.find((item) => item.queueId === queueId);
    if (!target) {
      return null;
    }

    set((prev) => {
      const remaining = [...prev.items];
      let nextHistory = prev.history;

      if (prev.currentQueueId && prev.currentQueueId !== queueId) {
        const currentIdx = remaining.findIndex((item) => item.queueId === prev.currentQueueId);
        if (currentIdx >= 0) {
          const [finished] = remaining.splice(currentIdx, 1);
          nextHistory = [...nextHistory.slice(-(MAX_HISTORY_ITEMS - 1)), finished];
        }
      }

      return {
        items: remaining,
        history: nextHistory,
        currentQueueId: queueId,
      };
    });

    await usePlayerStore
      .getState()
      .loadTrack(target.track, { autoplay: true, autoPlay: true, singer: target.addedBy });
    return target;
  },

  hasTrackInQueue: (trackId) => get().items.some((item) => item.track.id === trackId),

  countByClientId: (clientId) => {
    const cleanId = clientId.trim();
    if (!cleanId) {
      return 0;
    }
    return get().items.filter(
      (item) => item.addedByClientId === cleanId && item.queueId !== get().currentQueueId,
    ).length;
  },

  enqueueWithLimit: (track, options) => {
    if (get().hasTrackInQueue(track.id)) {
      return { ok: false, reason: 'This song is already reserved in the queue.' };
    }

    const clientId = options.addedByClientId?.trim();
    if (clientId && get().countByClientId(clientId) >= options.maxSongsPerGuest) {
      return {
        ok: false,
        reason: `Guest limit reached (${options.maxSongsPerGuest} active songs max).`,
      };
    }

    const item =
      options.priority === 'first'
        ? get().playNext(track, options.addedBy, clientId)
        : get().enqueue(track, options.addedBy, clientId);
    return { ok: true, item };
  },

  reorder: (fromIndex, toIndex) => {
    set((state) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.items.length ||
        toIndex >= state.items.length
      ) {
        return state;
      }
      const nextItems = [...state.items];
      const [moved] = nextItems.splice(fromIndex, 1);
      nextItems.splice(toIndex, 0, moved);
      return { items: nextItems };
    });
  },

  moveItem: (queueId, direction) => {
    const { items, reorder } = get();
    const index = items.findIndex((item) => item.queueId === queueId);
    if (index < 0) {
      return;
    }
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    reorder(index, targetIndex);
  },

  remove: (queueId) => {
    set((state) => ({
      items: state.items.filter((item) => item.queueId !== queueId),
      currentQueueId: state.currentQueueId === queueId ? null : state.currentQueueId,
    }));
  },

  stopCurrent: () => {
    set((state) => {
      if (!state.currentQueueId) {
        return state;
      }
      const currentIdx = state.items.findIndex((item) => item.queueId === state.currentQueueId);
      if (currentIdx < 0) {
        return { currentQueueId: null };
      }
      const remaining = [...state.items];
      const [stoppedItem] = remaining.splice(currentIdx, 1);
      const nextHistory = stoppedItem
        ? [...state.history.slice(-(MAX_HISTORY_ITEMS - 1)), stoppedItem]
        : state.history;
      return {
        items: remaining,
        history: nextHistory,
        currentQueueId: null,
      };
    });
    usePlayerStore.getState().reset();
  },

  clear: () => {
    set({
      items: [],
      currentQueueId: null,
    });
  },

  getNextItem: () => {
    const { items, currentQueueId } = get();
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
  },

  advanceNext: async () => {
    const state = get();
    if (state.items.length === 0) {
      set({ currentQueueId: null });
      return null;
    }

    const currentIdx = state.currentQueueId
      ? state.items.findIndex((item) => item.queueId === state.currentQueueId)
      : -1;

    if (currentIdx >= 0) {
      const remaining = [...state.items];
      const [finished] = remaining.splice(currentIdx, 1);
      const nextHistory = [...state.history.slice(-(MAX_HISTORY_ITEMS - 1)), finished];
      const nextItem = remaining[currentIdx] ?? remaining[0] ?? null;

      set({
        items: remaining,
        history: nextHistory,
        currentQueueId: nextItem?.queueId ?? null,
      });

      if (nextItem) {
        await usePlayerStore
          .getState()
          .loadTrack(nextItem.track, { autoplay: true, autoPlay: true, singer: nextItem.addedBy });
      } else {
        usePlayerStore.getState().clearStageAfterEnd();
      }
      return nextItem;
    }

    const firstItem = state.items[0];
    set({ currentQueueId: firstItem.queueId });
    await usePlayerStore
      .getState()
      .loadTrack(firstItem.track, { autoplay: true, autoPlay: true, singer: firstItem.addedBy });
    return firstItem;
  },

  playPrevious: async () => {
    const state = get();
    if (state.history.length === 0) {
      if (usePlayerStore.getState().activeTrack) {
        await usePlayerStore.getState().restart();
      }
      return null;
    }

    const prevItem = state.history[state.history.length - 1];
    const restHistory = state.history.slice(0, -1);

    set((prev) => {
      const currentIdx = prev.currentQueueId
        ? prev.items.findIndex((item) => item.queueId === prev.currentQueueId)
        : -1;
      const insertAt = currentIdx >= 0 ? currentIdx : 0;
      const nextItems = [...prev.items];
      nextItems.splice(insertAt, 0, prevItem);
      return {
        items: nextItems,
        history: restHistory,
        currentQueueId: prevItem.queueId,
      };
    });

    await usePlayerStore
      .getState()
      .loadTrack(prevItem.track, { autoplay: true, autoPlay: true, singer: prevItem.addedBy });
    return prevItem;
  },
}));

registerQueueNavigationHooks({
  hasNextItem: () => Boolean(useQueueStore.getState().getNextItem()),
  hasActiveQueueItem: () => useQueueStore.getState().currentQueueId !== null,
  skipToNext: () => useQueueStore.getState().advanceNext(),
  getCurrentSinger: () => {
    const { items, currentQueueId } = useQueueStore.getState();
    if (!currentQueueId) {
      return undefined;
    }
    return items.find((item) => item.queueId === currentQueueId)?.addedBy;
  },
  onTrackEnded: () => {
    const nextItem = useQueueStore.getState().getNextItem();
    if (nextItem || useQueueStore.getState().currentQueueId !== null) {
      void useQueueStore.getState().advanceNext();
    }
  },
});
