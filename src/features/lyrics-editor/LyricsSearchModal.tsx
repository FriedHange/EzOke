import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeftRight, Check, Clock, Search, WifiOff } from 'lucide-react';
import { Badge, Button, EmptyState, Modal, Skeleton, useToastStore } from '@/components';
import type { LyricsCandidate } from '@/core/lyrics/LyricsProvider';
import { computeAutoDurationOffsetMs } from '@/core/lyrics/syncEngine';
import { getDisplaySongMeta } from '@/features/player/displayMeta';
import { formatTimeMs } from '@/features/player/timeFormat';
import { usePlayerStore } from '@/store/playerStore';

export interface LyricsSearchModalProps {
  open: boolean;
  onClose: () => void;
}

function formatLyricsSourceLabel(source: LyricsCandidate['source']): string {
  switch (source) {
    case 'unison':
      return 'Unison';
    case 'better-lyrics-portato':
      return 'Portato';
    case 'better-lyrics':
      return 'Better Lyrics';
    case 'binilyrics':
      return 'BiniLyrics';
    case 'lrclib':
      return 'LRCLib';
    case 'better-lyrics-legato':
      return 'Legato';
    case 'proxy':
      return 'Custom';
    default:
      return 'Local';
  }
}

function formatDurationDelta(
  trackDurationMs: number,
  candidateDurationSec?: number,
): string | null {
  if (
    trackDurationMs <= 0 ||
    candidateDurationSec === undefined ||
    !Number.isFinite(candidateDurationSec)
  ) {
    return null;
  }
  const deltaSec = Math.round(candidateDurationSec - trackDurationMs / 1000);
  if (deltaSec === 0) {
    return 'Exact duration';
  }
  return `${deltaSec > 0 ? '+' : ''}${deltaSec}s`;
}

function LyricsSearchModalContent({ onClose }: { onClose: () => void }) {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const lyricsDoc = usePlayerStore((state) => state.lyricsDoc);
  const durationMs = usePlayerStore((state) => state.durationMs);
  const searchLyricsCandidates = usePlayerStore((state) => state.searchLyricsCandidates);
  const applyLyrics = usePlayerStore((state) => state.applyLyrics);
  const showToast = useToastStore((state) => state.showToast);

  const initialQuery = (() => {
    if (lyricsDoc && lyricsDoc.title.trim() && lyricsDoc.artist.trim()) {
      return { title: lyricsDoc.title.trim(), artist: lyricsDoc.artist.trim() };
    }
    return activeTrack ? getDisplaySongMeta(activeTrack) : { title: '', artist: '' };
  })();

  const [title, setTitle] = useState(initialQuery.title);
  const [artist, setArtist] = useState(initialQuery.artist);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSearching, setIsSearching] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sameDurationOnly, setSameDurationOnly] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const trackDurationMs = durationMs || activeTrack?.durationMs || 0;

  const visibleCandidates = sameDurationOnly
    ? candidates.filter(
        (candidate) =>
          trackDurationMs <= 0 ||
          (candidate.durationSec !== undefined &&
            Math.abs(candidate.durationSec - trackDurationMs / 1000) <= 5),
      )
    : candidates;

  const selectedCandidate =
    visibleCandidates.find((candidate) => candidate.id === selectedId) ??
    visibleCandidates[0] ??
    null;

  const runSearch = async () => {
    const cleanTitle = title.trim();
    const cleanArtist = artist.trim();
    if (!cleanTitle && !cleanArtist) {
      setErrorMessage('Enter a song title or artist name to search.');
      return;
    }
    if (!isOnline) {
      setErrorMessage('You are offline. Reconnect to search online lyrics.');
      return;
    }

    setIsSearching(true);
    setErrorMessage(null);
    setHasSearched(true);

    const result = await searchLyricsCandidates(
      cleanTitle,
      cleanArtist,
      trackDurationMs > 0 ? trackDurationMs / 1000 : undefined,
    );

    setIsSearching(false);

    if (!result.ok) {
      setCandidates([]);
      setSelectedId(null);
      setErrorMessage(result.error.message);
      return;
    }

    setCandidates(result.value);
    setSelectedId(result.value[0]?.id ?? null);
    setSameDurationOnly(false);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runSearch();
  };

  const handleApply = async () => {
    if (!selectedCandidate) {
      return;
    }
    const autoOffset = computeAutoDurationOffsetMs(trackDurationMs, selectedCandidate.durationSec);
    const docToApply =
      autoOffset !== 0 &&
      selectedCandidate.document.durationSec === undefined &&
      selectedCandidate.durationSec !== undefined
        ? { ...selectedCandidate.document, durationSec: selectedCandidate.durationSec }
        : selectedCandidate.document;
    setIsApplying(true);
    const result = await applyLyrics(docToApply);
    setIsApplying(false);

    if (!result.ok) {
      showToast({
        title: 'Could not save lyrics',
        description: result.error.message,
        variant: 'error',
      });
      return;
    }

    showToast({
      title: 'Lyrics bound to track',
      description: selectedCandidate.isSynced
        ? `${selectedCandidate.document.lines.length} synced lines cached offline.`
        : 'Plain lyrics cached offline.',
      variant: 'success',
    });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Find lyrics"
      description="Search synced lyrics and save them for this song."
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isApplying}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!selectedCandidate || isSearching}
            loading={isApplying}
            onClick={() => void handleApply()}
            leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
          >
            Use these lyrics
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!isOnline && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-lg border border-crimson/40 bg-crimson-tint px-4 py-3 text-sm text-crimson"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              You are offline. Online lyrics search is unavailable until your connection returns.
            </span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] gap-3 items-end"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="lyrics-search-title" className="text-xs font-medium text-muted">
              Song title
            </label>
            <input
              id="lyrics-search-title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Track title"
              className="min-h-12 lg:min-h-10 rounded-lg border border-seam bg-canvas px-3 text-base sm:text-sm text-ink placeholder:text-muted/70"
            />
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setTitle(artist);
              setArtist(title);
            }}
            aria-label="Swap song title and artist"
            title="Swap title and artist"
            className="justify-self-center"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          </Button>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="lyrics-search-artist" className="text-xs font-medium text-muted">
              Artist
            </label>
            <input
              id="lyrics-search-artist"
              type="text"
              value={artist}
              onChange={(event) => setArtist(event.target.value)}
              placeholder="Artist name"
              className="min-h-12 lg:min-h-10 rounded-lg border border-seam bg-canvas px-3 text-base sm:text-sm text-ink placeholder:text-muted/70"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            disabled={!isOnline}
            loading={isSearching}
            leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
          >
            Search
          </Button>
        </form>

        {isSearching && <Skeleton variant="row" count={4} />}

        {!isSearching && errorMessage && (
          <EmptyState
            variant="error"
            icon={<Search className="h-5 w-5" />}
            title="Lyrics search failed"
            description={errorMessage}
            action={
              isOnline ? (
                <Button variant="secondary" onClick={() => void runSearch()}>
                  Retry search
                </Button>
              ) : undefined
            }
          />
        )}

        {!isSearching && !errorMessage && hasSearched && candidates.length === 0 && (
          <EmptyState
            icon={<Search className="h-5 w-5" />}
            title="No matching lyrics found"
            description="Try shortening the title or clearing the artist field, or create timed lyrics with the Sync editor."
          />
        )}

        {!isSearching && candidates.length > 0 && (
          <div className="flex flex-col gap-3">
            {trackDurationMs > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant={sameDurationOnly ? 'primary' : 'secondary'}
                  size="sm"
                  aria-pressed={sameDurationOnly}
                  onClick={() => setSameDurationOnly((prev) => !prev)}
                  leftIcon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Same length
                </Button>
                <span className="text-xs text-muted kf-tabular">
                  Track length: {formatTimeMs(trackDurationMs)} · Showing {visibleCandidates.length}/
                  {candidates.length}
                </span>
              </div>
            )}

            {visibleCandidates.length === 0 ? (
              <EmptyState
                icon={<Clock className="h-5 w-5" />}
                title="No exact duration matches"
                description="Turn off the ±5s filter to view all results with automatic timing delay."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setSameDurationOnly(false)}
                  >
                    Show all results
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-4 min-h-64">
                <div
                  role="listbox"
                  aria-label="Lyrics candidates"
                  className="flex flex-col gap-2 max-h-80 overflow-y-auto pr-1 kf-scroll-contain"
                >
                  {visibleCandidates.map((candidate) => {
                    const isSelected = selectedCandidate?.id === candidate.id;
                    const durationDelta = formatDurationDelta(
                      trackDurationMs,
                      candidate.durationSec,
                    );
                    const autoOffsetMs = computeAutoDurationOffsetMs(
                      trackDurationMs,
                      candidate.durationSec,
                    );
                    const hasWordSync = candidate.document.lines.some(
                      (line) => Array.isArray(line.words) && line.words.length > 0,
                    );
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => setSelectedId(candidate.id)}
                        className={[
                          'w-full text-left rounded-lg border p-3 flex flex-col gap-1.5 kf-control kf-pressable',
                          isSelected
                            ? 'bg-canvas border-accent ring-1 ring-accent/40'
                            : 'bg-chrome/60 border-seam kf-hover-deck',
                        ].join(' ')}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-medium text-ink truncate">
                            {candidate.title || 'Untitled'}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <Badge variant="neutral">
                              {formatLyricsSourceLabel(candidate.source)}
                            </Badge>
                            {autoOffsetMs !== 0 && (
                              <Badge variant="sky" mono>
                                {autoOffsetMs < 0
                                  ? `Auto-delay ${(Math.abs(autoOffsetMs) / 1000).toFixed(1)}s`
                                  : `Auto-advance ${(autoOffsetMs / 1000).toFixed(1)}s`}
                              </Badge>
                            )}
                            <Badge variant={candidate.isSynced ? 'emerald' : 'sky'}>
                              {hasWordSync ? 'Word-sync' : candidate.isSynced ? 'Synced' : 'Plain'}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                          <span className="truncate">
                            {candidate.artist || 'Unknown artist'}
                            {candidate.album ? ` · ${candidate.album}` : ''}
                          </span>
                          <span className="kf-tabular shrink-0">
                            {candidate.isSynced ? `${candidate.document.lines.length}L · ` : ''}
                            {candidate.durationSec !== undefined
                              ? formatTimeMs(candidate.durationSec * 1000)
                              : '--:--'}
                            {durationDelta ? ` · ${durationDelta}` : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-lg border border-seam bg-canvas p-3.5 flex flex-col min-h-64 max-h-80">
                  <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-seam shrink-0">
                    <span className="text-xs font-medium text-muted">Preview</span>
                    {selectedCandidate && (
                      <Badge variant="neutral" mono>
                        {selectedCandidate.isSynced
                          ? `${selectedCandidate.document.lines.length} lines`
                          : 'Unsynced text'}
                      </Badge>
                    )}
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto kf-scroll-contain select-text text-xs sm:text-sm leading-relaxed">
                    {selectedCandidate?.isSynced ? (
                      <div className="flex flex-col gap-1.5">
                        {selectedCandidate.document.lines.map((line, index) => (
                          <div key={`${line.timeMs}-${index}`} className="flex gap-2.5">
                            <span className="kf-tabular text-xs text-muted shrink-0 pt-0.5">
                              {formatTimeMs(line.timeMs)}
                            </span>
                            <span className="text-ink">{line.text || '...'}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <pre className="whitespace-pre-wrap font-sans text-ink">
                        {selectedCandidate?.document.plainText || 'No lyric text available.'}
                      </pre>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function LyricsSearchModal({ open, onClose }: LyricsSearchModalProps) {
  const activeTrackId = usePlayerStore((state) => state.activeTrack?.id ?? 'no-track');
  if (!open) {
    return null;
  }
  return <LyricsSearchModalContent key={activeTrackId} onClose={onClose} />;
}
