import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eraser,
  FastForward,
  Pause,
  Play,
  Rewind,
  Stamp,
  Undo2,
} from 'lucide-react';
import { Badge, Button, Modal, useToastStore } from '@/components';
import { parseLrc, serializeLrc } from '@/core/lyrics/lrcParser';
import { formatTimeMs } from '@/features/player/timeFormat';
import { usePlayerStore } from '@/store/playerStore';
import type { LyricLine, LyricsDocument } from '@/types/lyrics';

export interface SyncEditorModalProps {
  open: boolean;
  onClose: () => void;
}

type EditorTab = 'tap' | 'raw';

interface TapLineItem {
  id: string;
  timeMs: number | null;
  text: string;
}

function formatLrcTimestamp(timeMs: number | null): string {
  if (timeMs === null || !Number.isFinite(timeMs) || timeMs < 0) {
    return '--:--.--';
  }
  const safeMs = Math.max(0, Math.round(timeMs));
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const centiseconds = Math.floor((safeMs % 1000) / 10);

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}

function buildTapItemsFromDoc(doc: LyricsDocument | null): TapLineItem[] {
  if (!doc) {
    return [];
  }
  if (doc.lines.length > 0) {
    return doc.lines.map((line, index) => ({
      id: `line-${index}-${line.timeMs}`,
      timeMs: line.timeMs,
      text: line.text,
    }));
  }
  const plainLines = (doc.plainText ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return plainLines.map((text, index) => ({
    id: `plain-${index}`,
    timeMs: null,
    text,
  }));
}

function buildTapItemsFromPlainText(text: string): TapLineItem[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((lineText, index) => ({
      id: `draft-${Date.now()}-${index}`,
      timeMs: null,
      text: lineText,
    }));
}

function SyncEditorModalContent({ onClose }: { onClose: () => void }) {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const lyricsDoc = usePlayerStore((state) => state.lyricsDoc);
  const status = usePlayerStore((state) => state.status);
  const togglePlayPause = usePlayerStore((state) => state.togglePlayPause);
  const seekTo = usePlayerStore((state) => state.seekTo);
  const getCurrentTimeMs = usePlayerStore((state) => state.getCurrentTimeMs);
  const applyLyrics = usePlayerStore((state) => state.applyLyrics);
  const exportCurrentLrc = usePlayerStore((state) => state.exportCurrentLrc);
  const showToast = useToastStore((state) => state.showToast);

  const [tab, setTab] = useState<EditorTab>('tap');
  const [tapLines, setTapLines] = useState<TapLineItem[]>(() => buildTapItemsFromDoc(lyricsDoc));
  const [cursorIndex, setCursorIndex] = useState(0);
  const [plainDraft, setPlainDraft] = useState(() =>
    buildTapItemsFromDoc(lyricsDoc)
      .map((item) => item.text)
      .join('\n'),
  );
  const [showPlainInput, setShowPlainInput] = useState(
    () => buildTapItemsFromDoc(lyricsDoc).length === 0,
  );
  const [rawLrcText, setRawLrcText] = useState(() =>
    lyricsDoc ? (lyricsDoc.rawLrc ?? serializeLrc(lyricsDoc)) : '',
  );
  const [isSaving, setIsSaving] = useState(false);

  const clockRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const paintClock = () => {
      if (clockRef.current) {
        clockRef.current.textContent = formatTimeMs(getCurrentTimeMs());
      }
    };

    paintClock();

    if (status !== 'playing') {
      return;
    }

    let rafId = 0;
    const tick = () => {
      paintClock();
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [status, getCurrentTimeMs]);

  const buildDocumentFromTap = (): LyricsDocument => {
    const title = activeTrack?.title ?? lyricsDoc?.title ?? 'Untitled';
    const artist = activeTrack?.artist ?? lyricsDoc?.artist ?? '';
    const stampedLines: LyricLine[] = tapLines
      .filter((item): item is TapLineItem & { timeMs: number } => item.timeMs !== null)
      .map((item) => ({
        timeMs: item.timeMs,
        text: item.text,
      }))
      .sort((a, b) => a.timeMs - b.timeMs);

    const plainText = tapLines.map((item) => item.text).join('\n');
    const doc: LyricsDocument = {
      id: activeTrack?.id ?? lyricsDoc?.id ?? `manual-${Date.now()}`,
      ...(activeTrack ? { trackId: activeTrack.id } : {}),
      title,
      artist,
      isSynced: stampedLines.length > 0,
      lines: stampedLines,
      ...(plainText ? { plainText } : {}),
      source: 'manual',
      updatedAt: Date.now(),
    };

    return {
      ...doc,
      rawLrc: serializeLrc(doc),
    };
  };

  const buildDocumentFromRaw = (): LyricsDocument => {
    const parsed = parseLrc(rawLrcText, {
      ...(activeTrack ? { id: activeTrack.id, trackId: activeTrack.id } : {}),
      title: activeTrack?.title ?? lyricsDoc?.title,
      artist: activeTrack?.artist ?? lyricsDoc?.artist,
      source: 'manual',
    });
    return {
      ...parsed,
      rawLrc: rawLrcText,
    };
  };

  const rawParsePreview = useMemo(() => {
    return parseLrc(rawLrcText, {
      title: activeTrack?.title ?? lyricsDoc?.title,
      artist: activeTrack?.artist ?? lyricsDoc?.artist,
      source: 'manual',
    });
  }, [rawLrcText, activeTrack?.title, activeTrack?.artist, lyricsDoc?.title, lyricsDoc?.artist]);

  const handleTabChange = (nextTab: EditorTab) => {
    if (nextTab === tab) {
      return;
    }
    if (nextTab === 'raw') {
      const doc = buildDocumentFromTap();
      setRawLrcText(serializeLrc(doc));
    } else {
      const doc = buildDocumentFromRaw();
      const items = buildTapItemsFromDoc(doc);
      setTapLines(items);
      setPlainDraft(items.map((item) => item.text).join('\n'));
      setCursorIndex(0);
      setShowPlainInput(items.length === 0);
    }
    setTab(nextTab);
  };

  const handleTapNextLine = () => {
    if (tapLines.length === 0 || cursorIndex >= tapLines.length) {
      return;
    }
    const stampMs = Math.max(0, Math.round(getCurrentTimeMs()));
    setTapLines((prev) =>
      prev.map((item, idx) => (idx === cursorIndex ? { ...item, timeMs: stampMs } : item)),
    );
    setCursorIndex((prev) => Math.min(tapLines.length - 1, prev + 1));
  };

  const handleStepBack = () => {
    setCursorIndex((prev) => Math.max(0, prev - 1));
  };

  const handleClearTimestamp = () => {
    if (tapLines.length === 0) {
      return;
    }
    setTapLines((prev) =>
      prev.map((item, idx) => (idx === cursorIndex ? { ...item, timeMs: null } : item)),
    );
  };

  useEffect(() => {
    if (tab !== 'tap' || showPlainInput) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      handleTapNextLine();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  });

  const handleApplyPlainDraft = () => {
    const nextItems = buildTapItemsFromPlainText(plainDraft);
    setTapLines(nextItems);
    setCursorIndex(0);
    setShowPlainInput(false);
  };

  const handleSeekRelative = (deltaMs: number) => {
    const nextMs = Math.max(0, getCurrentTimeMs() + deltaMs);
    seekTo(nextMs);
    if (clockRef.current) {
      clockRef.current.textContent = formatTimeMs(nextMs);
    }
  };

  const getCurrentEditorDoc = (): LyricsDocument => {
    return tab === 'tap' ? buildDocumentFromTap() : buildDocumentFromRaw();
  };

  const handleSave = async () => {
    const doc = getCurrentEditorDoc();
    setIsSaving(true);
    const result = await applyLyrics(doc);
    setIsSaving(false);

    if (!result.ok) {
      showToast({
        title: 'Failed to save lyrics',
        description: result.error.message,
        variant: 'error',
      });
      return;
    }

    showToast({
      title: 'Lyrics saved',
      description: result.value.isSynced
        ? `${result.value.lines.length} synced lines applied.`
        : 'Saved as plain text lyrics.',
      variant: 'success',
    });
    onClose();
  };

  const handleExport = () => {
    const doc = getCurrentEditorDoc();
    const exported = exportCurrentLrc(doc);
    if (!exported) {
      return;
    }

    const blob = new Blob([exported.content], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = exported.filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);

    showToast({
      title: `Exported ${exported.filename}`,
      variant: 'success',
    });
  };

  const isPlaying = status === 'playing';
  const stampedCount = tapLines.filter((item) => item.timeMs !== null).length;

  return (
    <Modal
      open
      onClose={onClose}
      title="Sync editor"
      description="Tap timestamps in real time as the track plays or edit raw LRC tags directly."
      size="xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
          <Button
            variant="secondary"
            onClick={handleExport}
            leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
          >
            Export .lrc
          </Button>
          <div className="flex items-center gap-2.5">
            <Button variant="secondary" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={isSaving}
              onClick={() => void handleSave()}
              leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
            >
              Save lyrics
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Sync editor modes"
            className="inline-flex rounded-lg border border-seam bg-chrome p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tap'}
              onClick={() => handleTabChange('tap')}
              className={[
                'px-3.5 py-2 rounded-md text-sm font-medium kf-control',
                tab === 'tap'
                  ? 'bg-deck text-ink border border-seam'
                  : 'text-muted kf-hover-surface',
              ].join(' ')}
            >
              Tap-to-Sync
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'raw'}
              onClick={() => handleTabChange('raw')}
              className={[
                'px-3.5 py-2 rounded-md text-sm font-medium kf-control',
                tab === 'raw'
                  ? 'bg-deck text-ink border border-seam'
                  : 'text-muted kf-hover-surface',
              ].join(' ')}
            >
              Raw LRC
            </button>
          </div>

          {tab === 'tap' ? (
            <Badge variant={stampedCount > 0 ? 'emerald' : 'neutral'} mono>
              {stampedCount}/{tapLines.length} stamped
            </Badge>
          ) : (
            <Badge variant={rawParsePreview.isSynced ? 'emerald' : 'neutral'} mono>
              {rawParsePreview.isSynced
                ? `${rawParsePreview.lines.length} synced lines`
                : 'Plain text'}
            </Badge>
          )}
        </div>

        {tab === 'tap' && (
          <div className="flex flex-col gap-3">
            <div className="rounded-lg border border-seam bg-chrome px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!activeTrack}
                  onClick={() => void togglePlayPause()}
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
                  size="sm"
                  disabled={!activeTrack}
                  onClick={() => handleSeekRelative(-5000)}
                  aria-label="Seek back 5 seconds"
                  leftIcon={<Rewind className="h-4 w-4" aria-hidden="true" />}
                >
                  -5s
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!activeTrack}
                  onClick={() => handleSeekRelative(5000)}
                  aria-label="Seek forward 5 seconds"
                  leftIcon={<FastForward className="h-4 w-4" aria-hidden="true" />}
                >
                  +5s
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <span
                  ref={clockRef}
                  className="text-sm font-semibold text-ink kf-tabular px-2.5 py-1 rounded-md bg-deck border border-seam"
                >
                  00:00
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (!showPlainInput) {
                      setPlainDraft(tapLines.map((item) => item.text).join('\n'));
                    }
                    setShowPlainInput((prev) => !prev);
                  }}
                >
                  {showPlainInput ? 'Back to cues' : 'Edit text lines'}
                </Button>
              </div>
            </div>

            {showPlainInput ? (
              <div className="flex flex-col gap-3">
                <label htmlFor="sync-plain-lines" className="text-xs font-medium text-muted">
                  Paste or edit one lyric line per row, then load into the tap timeline.
                </label>
                <textarea
                  id="sync-plain-lines"
                  rows={8}
                  value={plainDraft}
                  onChange={(event) => setPlainDraft(event.target.value)}
                  placeholder="Paste lyric lines here..."
                  className="w-full rounded-lg border border-seam bg-canvas p-3 text-base sm:text-sm text-ink placeholder:text-muted/70"
                />
                <div className="flex justify-end gap-2">
                  {tapLines.length > 0 && (
                    <Button variant="secondary" size="sm" onClick={() => setShowPlainInput(false)}>
                      Keep existing cues
                    </Button>
                  )}
                  <Button variant="primary" size="sm" onClick={handleApplyPlainDraft}>
                    Load lines for tapping
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={tapLines.length === 0}
                    onClick={handleTapNextLine}
                    leftIcon={<Stamp className="h-4 w-4" aria-hidden="true" />}
                  >
                    Tap Next Line (Space)
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={cursorIndex <= 0}
                    onClick={handleStepBack}
                    leftIcon={<Undo2 className="h-4 w-4" aria-hidden="true" />}
                  >
                    Step Back
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={tapLines.length === 0}
                    onClick={handleClearTimestamp}
                    leftIcon={<Eraser className="h-4 w-4" aria-hidden="true" />}
                  >
                    Clear stamp
                  </Button>
                </div>

                <div className="max-h-72 overflow-y-auto rounded-lg border border-seam bg-canvas p-2 flex flex-col gap-1.5 kf-scroll-contain">
                  {tapLines.length === 0 ? (
                    <p className="p-6 text-center text-sm text-muted">
                      No lyric lines yet. Click &ldquo;Edit text lines&rdquo; to paste lyrics.
                    </p>
                  ) : (
                    tapLines.map((item, idx) => {
                      const isCursor = idx === cursorIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setCursorIndex(idx)}
                          aria-current={isCursor ? 'true' : undefined}
                          className={[
                            'w-full text-left rounded-lg border px-3 py-2.5 min-h-12 flex items-center gap-3 kf-control',
                            isCursor
                              ? 'bg-deck border-accent text-ink'
                              : 'bg-chrome/50 border-transparent text-muted kf-hover-deck',
                          ].join(' ')}
                        >
                          <span
                            className={[
                              'kf-tabular text-xs shrink-0 px-2 py-0.5 rounded border',
                              item.timeMs !== null
                                ? 'bg-emerald-tint text-emerald border-emerald/30'
                                : 'bg-deck text-muted border-seam',
                            ].join(' ')}
                          >
                            {formatLrcTimestamp(item.timeMs)}
                          </span>
                          <span className="text-sm text-ink truncate">{item.text}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'raw' && (
          <div className="flex flex-col gap-2">
            <label htmlFor="raw-lrc-textarea" className="text-xs font-medium text-muted">
              Raw LRC / Enhanced LRC source
            </label>
            <textarea
              id="raw-lrc-textarea"
              rows={12}
              value={rawLrcText}
              onChange={(event) => setRawLrcText(event.target.value)}
              placeholder="[00:12.00]First lyric line"
              className="w-full rounded-lg border border-seam bg-canvas p-3 font-mono text-base sm:text-sm text-ink placeholder:text-muted/70"
            />
          </div>
        )}
      </div>
    </Modal>
  );
}

export function SyncEditorModal({ open, onClose }: SyncEditorModalProps) {
  const activeTrackId = usePlayerStore((state) => state.activeTrack?.id ?? 'no-track');
  const lyricsUpdatedAt = usePlayerStore((state) => state.lyricsDoc?.updatedAt ?? 0);

  if (!open) {
    return null;
  }

  return <SyncEditorModalContent key={`${activeTrackId}-${lyricsUpdatedAt}`} onClose={onClose} />;
}
