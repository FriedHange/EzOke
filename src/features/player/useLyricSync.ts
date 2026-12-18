import { useCallback, useEffect, useRef, useState } from 'react';
import { playbackController } from '@/core/adapters/PlaybackController';
import {
  computeEffectiveTimeMs,
  findActiveLineIndex,
  findActiveWordIndex,
  getInstrumentalGapInfo,
  type InstrumentalGapInfo,
} from '@/core/lyrics/syncEngine';
import { usePlayerStore } from '@/store/playerStore';

export interface LyricSyncState {
  activeLineIndex: number;
  activeWordIndex: number;
  instrumentalGap: InstrumentalGapInfo;
  syncNow: () => void;
}

const INITIAL_GAP: InstrumentalGapInfo = {
  isInstrumental: false,
  isOutro: false,
  gapStartMs: 0,
  gapEndMs: 0,
  durationMs: 0,
  remainingMs: 0,
  progress: 0,
  nextLineIndex: -1,
};

export function useLyricSync(): LyricSyncState {
  const lyricsDoc = usePlayerStore((state) => state.lyricsDoc);
  const status = usePlayerStore((state) => state.status);
  const syncOffsetMs = usePlayerStore((state) => state.syncOffsetMs);
  const activeTrackId = usePlayerStore((state) => state.activeTrack?.id ?? null);

  const [syncState, setSyncState] = useState<{
    activeLineIndex: number;
    activeWordIndex: number;
    instrumentalGap: InstrumentalGapInfo;
  }>({
    activeLineIndex: -1,
    activeWordIndex: -1,
    instrumentalGap: INITIAL_GAP,
  });

  // Keep mutable doc ref for optional lookup while live state comes directly from store.
  const lyricsDocRef = useRef(lyricsDoc);
  useEffect(() => {
    lyricsDocRef.current = lyricsDoc;
  }, [lyricsDoc]);

  const lastSnapshotRef = useRef({
    activeLineIndex: -1,
    activeWordIndex: -1,
    isInstrumental: false,
    isOutro: false,
    remainingSec: -1,
    nextLineIndex: -1,
  });

  const syncNow = useCallback(() => {
    const { lyricsDoc: liveDoc, syncOffsetMs: liveSyncOffsetMs } = usePlayerStore.getState();
    const doc = liveDoc ?? lyricsDocRef.current;
    if (!doc || !doc.isSynced || doc.lines.length === 0) {
      const prev = lastSnapshotRef.current;
      if (prev.activeLineIndex !== -1 || prev.activeWordIndex !== -1 || prev.isInstrumental) {
        lastSnapshotRef.current = {
          activeLineIndex: -1,
          activeWordIndex: -1,
          isInstrumental: false,
          isOutro: false,
          remainingSec: -1,
          nextLineIndex: -1,
        };
        setSyncState({
          activeLineIndex: -1,
          activeWordIndex: -1,
          instrumentalGap: INITIAL_GAP,
        });
      }
      return;
    }

    const currentTimeMs = playbackController.getCurrentTimeMs();
    const effectiveTimeMs = computeEffectiveTimeMs(currentTimeMs, liveSyncOffsetMs);
    const activeLineIndex = findActiveLineIndex(doc.lines, effectiveTimeMs);
    const activeLine = activeLineIndex >= 0 ? doc.lines[activeLineIndex] : undefined;
    const activeWordIndex = findActiveWordIndex(activeLine, effectiveTimeMs);
    const instrumentalGap = getInstrumentalGapInfo(doc.lines, effectiveTimeMs);

    // Quantize remaining time to whole seconds so instrumental countdowns never trigger 60fps renders.
    const remainingSec = instrumentalGap.isInstrumental
      ? Math.ceil(instrumentalGap.remainingMs / 1000)
      : -1;

    const prev = lastSnapshotRef.current;
    if (
      prev.activeLineIndex !== activeLineIndex ||
      prev.activeWordIndex !== activeWordIndex ||
      prev.isInstrumental !== instrumentalGap.isInstrumental ||
      prev.isOutro !== Boolean(instrumentalGap.isOutro) ||
      prev.remainingSec !== remainingSec ||
      prev.nextLineIndex !== instrumentalGap.nextLineIndex
    ) {
      lastSnapshotRef.current = {
        activeLineIndex,
        activeWordIndex,
        isInstrumental: instrumentalGap.isInstrumental,
        isOutro: Boolean(instrumentalGap.isOutro),
        remainingSec,
        nextLineIndex: instrumentalGap.nextLineIndex,
      };
      setSyncState({
        activeLineIndex,
        activeWordIndex,
        instrumentalGap,
      });
    }
  }, []);

  useEffect(() => {
    lastSnapshotRef.current = {
      activeLineIndex: -1,
      activeWordIndex: -1,
      isInstrumental: false,
      isOutro: false,
      remainingSec: -1,
      nextLineIndex: -1,
    };
  }, [activeTrackId, lyricsDoc]);

  useEffect(() => {
    syncNow();
  }, [syncNow, activeTrackId, status, lyricsDoc, syncOffsetMs]);

  useEffect(() => {
    const mediaEl = playbackController.getLocalMediaElement();
    if (!mediaEl) {
      return;
    }
    const handleSeeked = () => {
      syncNow();
    };
    mediaEl.addEventListener('seeked', handleSeeked);
    return () => {
      mediaEl.removeEventListener('seeked', handleSeeked);
    };
  }, [activeTrackId, status, syncNow]);

  useEffect(() => {
    if (status !== 'playing' || !lyricsDoc?.isSynced) {
      return;
    }

    let rafId = 0;
    const tick = () => {
      syncNow();
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [status, lyricsDoc?.isSynced, syncNow]);

  return {
    activeLineIndex: syncState.activeLineIndex,
    activeWordIndex: syncState.activeWordIndex,
    instrumentalGap: syncState.instrumentalGap,
    syncNow,
  };
}
