import { useEffect, useMemo, useState } from 'react';
import {
  CornerDownRight,
  FileText,
  Film,
  Heart,
  Library,
  ListPlus,
  Music,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button, ConfirmDialog, EmptyState, Skeleton, useToastStore } from '@/components';
import { storageRepository } from '@/core/storage/StorageRepository';
import { formatTimeMs } from '@/features/player/timeFormat';
import { useLibraryStore, type LibraryFilter } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import type { Track } from '@/types/track';
import { FileImporter } from './FileImporter';

export interface LibraryViewProps {
  onPlayTrack?: (track: Track) => void;
  onPlayNextTrack?: (track: Track) => void;
  onEnqueueTrack?: (track: Track) => void;
}

type LyricsKind = 'synced' | 'plain' | 'none';

const FILTER_OPTIONS: ReadonlyArray<{ id: LibraryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'audio', label: 'Audio' },
  { id: 'video', label: 'Video' },
];

function getIsDesktopViewport(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  return window.innerWidth >= 1024;
}

function useIsDesktopViewport(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(getIsDesktopViewport);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const sync = () => {
      setIsDesktop(window.innerWidth >= 1024);
    };

    sync();

    const mediaQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)') : null;
    if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', sync);
    }
    window.addEventListener('resize', sync);

    return () => {
      window.removeEventListener('resize', sync);
      if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', sync);
      }
    };
  }, []);

  return isDesktop;
}

function formatTrackDuration(durationMs: number): string {
  return durationMs > 0 ? formatTimeMs(durationMs) : '--:--';
}

function LyricsBadge({ kind }: { kind: LyricsKind }) {
  if (kind === 'synced') {
    return (
      <Badge variant="emerald" icon={<FileText className="h-3 w-3" aria-hidden="true" />}>
        Synced
      </Badge>
    );
  }
  if (kind === 'plain') {
    return (
      <Badge variant="sky" icon={<FileText className="h-3 w-3" aria-hidden="true" />}>
        Plain
      </Badge>
    );
  }
  return <Badge variant="neutral">None</Badge>;
}

function SourceTypeBadge({ track }: { track: Track }) {
  const { sourceType, guideVocalBlobKey } = track;
  if (sourceType === 'local-video') {
    return (
      <Badge variant="neutral" icon={<Film className="h-3 w-3" aria-hidden="true" />}>
        Video
      </Badge>
    );
  }
  if (sourceType === 'local-midi-kar') {
    return (
      <Badge variant="sky" icon={<Music className="h-3 w-3" aria-hidden="true" />}>
        .kar MIDI
      </Badge>
    );
  }
  return (
    <Badge variant="neutral" icon={<Music className="h-3 w-3" aria-hidden="true" />}>
      {guideVocalBlobKey ? 'Dual -1' : 'Audio'}
    </Badge>
  );
}

function TrackThumbnail({ track }: { track: Track }) {
  const isVideo = track.sourceType === 'local-video';

  if (track.thumbnailUrl) {
    return (
      <img
        src={track.thumbnailUrl}
        alt=""
        className="h-10 w-10 rounded-lg object-cover border border-seam shrink-0 bg-chrome"
      />
    );
  }

  return (
    <div
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-seam bg-chrome text-muted"
      aria-hidden="true"
    >
      {isVideo ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
    </div>
  );
}

export function LibraryView({ onPlayTrack, onPlayNextTrack, onEnqueueTrack }: LibraryViewProps) {
  const tracks = useLibraryStore((state) => state.tracks);
  const isHydrated = useLibraryStore((state) => state.isHydrated);
  const searchQuery = useLibraryStore((state) => state.searchQuery);
  const filter = useLibraryStore((state) => state.filter);
  const hydrate = useLibraryStore((state) => state.hydrate);
  const restoreStarterSongbook = useLibraryStore((state) => state.restoreStarterSongbook);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const deleteTrack = useLibraryStore((state) => state.deleteTrack);
  const setSearchQuery = useLibraryStore((state) => state.setSearchQuery);
  const setFilter = useLibraryStore((state) => state.setFilter);

  const activeTrackId = usePlayerStore((state) => state.activeTrack?.id ?? null);
  const isSongPlaying = usePlayerStore(
    (state) => state.activeTrack !== null && state.status !== 'idle' && state.status !== 'ended',
  );
  const enqueue = useQueueStore((state) => state.enqueue);
  const playNext = useQueueStore((state) => state.playNext);
  const playNow = useQueueStore((state) => state.playNow);
  const showToast = useToastStore((state) => state.showToast);

  const isDesktop = useIsDesktopViewport();
  const [trackToDelete, setTrackToDelete] = useState<Track | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRestoringStarter, setIsRestoringStarter] = useState(false);
  const [lyricsSyncByKey, setLyricsSyncByKey] = useState<Record<string, 'synced' | 'plain'>>({});

  useEffect(() => {
    if (!isHydrated) {
      void hydrate();
    }
  }, [isHydrated, hydrate]);

  useEffect(() => {
    const unresolved = tracks.filter((track) => {
      if (!track.lyricsId) {
        return false;
      }
      const key = `${track.id}:${track.lyricsId}`;
      return lyricsSyncByKey[key] === undefined;
    });

    if (unresolved.length === 0) {
      return;
    }

    let cancelled = false;

    void Promise.all(
      unresolved.map(async (track) => {
        try {
          const doc = await storageRepository.getLyricsByTrackId(track.id);
          if (!doc) {
            return null;
          }
          return {
            key: `${track.id}:${track.lyricsId ?? ''}`,
            kind: (doc.isSynced ? 'synced' : 'plain') as 'synced' | 'plain',
          };
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (cancelled) {
        return;
      }
      const updates: Record<string, 'synced' | 'plain'> = {};
      for (const entry of entries) {
        if (entry) {
          updates[entry.key] = entry.kind;
        }
      }
      if (Object.keys(updates).length > 0) {
        setLyricsSyncByKey((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [tracks, lyricsSyncByKey]);

  const filterCounts = useMemo(() => {
    let favorites = 0;
    let audio = 0;
    let video = 0;

    for (const track of tracks) {
      if (track.isFavorite) {
        favorites += 1;
      }
      if (track.sourceType === 'local-video') {
        video += 1;
      } else if (track.sourceType === 'local-audio' || track.sourceType === 'local-midi-kar') {
        audio += 1;
      }
    }

    return {
      all: tracks.length,
      favorites,
      audio,
      video,
    };
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return tracks.filter((track) => {
      if (filter === 'favorites' && !track.isFavorite) {
        return false;
      }
      if (
        filter === 'audio' &&
        track.sourceType !== 'local-audio' &&
        track.sourceType !== 'local-midi-kar'
      ) {
        return false;
      }
      if (filter === 'video' && track.sourceType !== 'local-video') {
        return false;
      }

      if (!query) {
        return true;
      }

      const codeMatch = track.songCode.toLowerCase().includes(query);
      const titleMatch = track.title.toLowerCase().includes(query);
      const artistMatch = track.artist.toLowerCase().includes(query);
      const albumMatch = (track.album ?? '').toLowerCase().includes(query);
      return codeMatch || titleMatch || artistMatch || albumMatch;
    });
  }, [tracks, filter, searchQuery]);

  const resolveLyricsKind = (track: Track): LyricsKind => {
    if (!track.lyricsId) {
      return 'none';
    }
    const resolved = lyricsSyncByKey[`${track.id}:${track.lyricsId}`];
    return resolved ?? 'synced';
  };

  const handlePlayNow = async (track: Track) => {
    await playNow(track);
    onPlayTrack?.(track);
  };

  const handlePlayNext = (track: Track) => {
    if (onPlayNextTrack) {
      onPlayNextTrack(track);
    } else {
      playNext(track);
    }
    showToast({
      title: `Playing "${track.title}" next`,
      variant: 'info',
      durationMs: 2500,
    });
  };

  const handleEnqueue = (track: Track) => {
    if (onEnqueueTrack) {
      onEnqueueTrack(track);
    } else {
      enqueue(track);
    }
    showToast({
      title: `Added "${track.title}" to queue`,
      variant: 'info',
      durationMs: 2500,
    });
  };

  const handleConfirmDelete = async () => {
    if (!trackToDelete) {
      return;
    }
    const target = trackToDelete;
    setIsDeleting(true);
    try {
      await deleteTrack(target.id);
      showToast({
        title: `Deleted ${target.title}`,
        description: 'Removed audio/video media and paired lyrics from offline storage.',
        variant: 'info',
      });
      setTrackToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreStarter = async () => {
    setIsRestoringStarter(true);
    try {
      const added = await restoreStarterSongbook();
      showToast({
        title:
          added > 0
            ? `Restored ${added} starter ${added === 1 ? 'song' : 'songs'}`
            : 'Starter songs already present',
        variant: added > 0 ? 'success' : 'info',
      });
    } finally {
      setIsRestoringStarter(false);
    }
  };

  const hasActiveFilters = filter !== 'all' || searchQuery.trim().length > 0;

  return (
    <section aria-label="Offline library" className="w-full max-w-6xl mx-auto flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-ink">Local library</h1>
          <p className="text-sm text-muted">
            Imported songs and paired LRC lyrics stay stored locally for offline playback.
          </p>
        </div>
        <Badge variant="emerald" mono>
          {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
        </Badge>
      </div>

      <FileImporter />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 min-w-0 lg:max-w-md">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search by code, title, artist, or album"
            aria-label="Search local library"
            className="w-full min-h-12 lg:min-h-10 rounded-lg border border-seam bg-deck pl-10 pr-10 py-2 text-base lg:text-sm text-ink placeholder:text-muted focus:border-accent"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-muted kf-control kf-pressable kf-hover-surface"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div role="group" aria-label="Filter library tracks" className="flex flex-wrap gap-2">
          {FILTER_OPTIONS.map((option) => {
            const isActive = filter === option.id;
            const count = filterCounts[option.id];
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setFilter(option.id)}
                className={[
                  'inline-flex items-center gap-2 min-h-12 lg:min-h-10 px-3.5 rounded-lg border text-sm font-medium kf-control kf-pressable',
                  isActive
                    ? 'bg-accent text-accent-ink border-transparent'
                    : 'bg-deck text-muted border-seam kf-hover-deck',
                ].join(' ')}
              >
                <span>{option.label}</span>
                <span
                  className={[
                    'kf-tabular text-xs',
                    isActive ? 'text-accent-ink/80' : 'text-muted',
                  ].join(' ')}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {!isHydrated ? (
        <Skeleton variant="row" count={4} />
      ) : tracks.length === 0 ? (
        <EmptyState
          icon={<Library className="h-6 w-6" />}
          title="Your offline library is empty"
          description="Import local audio, video, or .kar/.mid files above, or restore the built-in starter songs."
          action={
            <Button
              variant="secondary"
              loading={isRestoringStarter}
              onClick={() => void handleRestoreStarter()}
            >
              Restore Starter Songs
            </Button>
          }
        />
      ) : filteredTracks.length === 0 ? (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="No matching tracks"
          description="Try a different search term or switch back to all tracks."
          action={
            hasActiveFilters ? (
              <Button
                variant="secondary"
                className="min-h-12 lg:min-h-10"
                onClick={() => {
                  setSearchQuery('');
                  setFilter('all');
                }}
              >
                Reset filters
              </Button>
            ) : undefined
          }
        />
      ) : isDesktop ? (
        <div className="w-full overflow-x-auto rounded-xl border border-seam bg-deck">
          <table className="w-full border-collapse text-left">
            <thead className="bg-chrome border-b border-seam text-xs font-medium text-muted">
              <tr>
                <th scope="col" className="py-3 px-3">
                  Track
                </th>
                <th scope="col" className="py-3 px-2.5">
                  Type
                </th>
                <th scope="col" className="py-3 px-2.5">
                  Duration
                </th>
                <th scope="col" className="py-3 px-2.5">
                  Lyrics
                </th>
                <th scope="col" className="py-3 px-2 text-center">
                  Fav
                </th>
                <th scope="col" className="py-3 px-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-seam text-sm">
              {filteredTracks.map((track) => {
                const isActive = activeTrackId === track.id;
                const lyricsKind = resolveLyricsKind(track);

                return (
                  <tr key={track.id} className={isActive ? 'bg-amber-tint/20' : 'kf-hover-deck'}>
                    <td className="py-3 px-3 max-w-[220px]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TrackThumbnail track={track} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="kf-tabular text-xs text-accent font-semibold shrink-0">
                              {track.songCode}
                            </span>
                            <p className="font-medium text-ink truncate">{track.title}</p>
                            {isActive && <Badge variant="accent">Playing</Badge>}
                          </div>
                          <p className="text-xs text-muted truncate">
                            {track.artist}
                            {track.album ? ` — ${track.album}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-2.5 whitespace-nowrap">
                      <SourceTypeBadge track={track} />
                    </td>
                    <td className="py-3 px-2.5 whitespace-nowrap kf-tabular text-muted">
                      {formatTrackDuration(track.durationMs)}
                    </td>
                    <td className="py-3 px-2.5 whitespace-nowrap">
                      <LyricsBadge kind={lyricsKind} />
                    </td>
                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        aria-pressed={track.isFavorite}
                        aria-label={
                          track.isFavorite
                            ? `Remove ${track.title} from favorites`
                            : `Add ${track.title} to favorites`
                        }
                        onClick={() => void toggleFavorite(track.id)}
                        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-transparent kf-control kf-pressable kf-hover-surface"
                      >
                        <Heart
                          className={
                            track.isFavorite
                              ? 'h-4 w-4 text-accent fill-current'
                              : 'h-4 w-4 text-muted'
                          }
                          aria-hidden="true"
                        />
                      </button>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {isSongPlaying ? (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleEnqueue(track)}
                              leftIcon={<ListPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                              aria-label={`Reserve ${track.title}`}
                              title="Reserve"
                              className="px-2.5 text-xs"
                            >
                              Reserve
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void handlePlayNow(track)}
                              leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                              aria-label={`Play ${track.title} now`}
                              className="px-2.5 text-xs"
                            >
                              Play Now
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => void handlePlayNow(track)}
                              leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                              aria-label={`Play ${track.title}`}
                              className="px-2.5 text-xs"
                            >
                              Play
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleEnqueue(track)}
                              leftIcon={<ListPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                              aria-label={`Reserve ${track.title}`}
                              title="Reserve"
                              className="px-2.5 text-xs"
                            >
                              Reserve
                            </Button>
                          </>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handlePlayNext(track)}
                          leftIcon={<CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
                          aria-label={`Play ${track.title} next`}
                          title="Play next"
                          className="px-2.5 text-xs"
                        >
                          Next
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setTrackToDelete(track)}
                          aria-label={`Delete ${track.title}`}
                          title="Delete track"
                          className="text-crimson min-h-9 min-w-9 lg:min-h-9 lg:min-w-9 p-1.5"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {filteredTracks.map((track) => {
            const isActive = activeTrackId === track.id;
            const lyricsKind = resolveLyricsKind(track);

            return (
              <li
                key={track.id}
                className={[
                  'rounded-xl border p-3.5 flex flex-col gap-3 min-w-0',
                  isActive ? 'border-accent/60 bg-amber-tint/20' : 'border-seam bg-deck',
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-2.5 min-w-0">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <TrackThumbnail track={track} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="kf-tabular text-xs text-accent font-semibold shrink-0">
                          {track.songCode}
                        </span>
                        <p className="font-medium text-sm text-ink truncate">{track.title}</p>
                        {isActive && <Badge variant="accent">Playing</Badge>}
                      </div>
                      <p className="text-xs text-muted truncate">
                        {track.artist}
                        {track.album ? ` — ${track.album}` : ''}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-pressed={track.isFavorite}
                    aria-label={
                      track.isFavorite
                        ? `Remove ${track.title} from favorites`
                        : `Add ${track.title} to favorites`
                    }
                    onClick={() => void toggleFavorite(track.id)}
                    className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-lg border border-seam bg-chrome kf-control kf-pressable"
                  >
                    <Heart
                      className={
                        track.isFavorite ? 'h-5 w-5 text-accent fill-current' : 'h-5 w-5 text-muted'
                      }
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <SourceTypeBadge track={track} />
                  <LyricsBadge kind={lyricsKind} />
                  <span className="kf-tabular text-xs text-muted ml-auto">
                    {formatTrackDuration(track.durationMs)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isSongPlaying ? (
                    <>
                      <Button
                        variant="primary"
                        size="md"
                        className="min-h-12 flex-1"
                        onClick={() => handleEnqueue(track)}
                        leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
                        aria-label={`Reserve ${track.title}`}
                      >
                        Reserve
                      </Button>
                      <Button
                        variant="secondary"
                        size="md"
                        className="min-h-12"
                        onClick={() => void handlePlayNow(track)}
                        leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                        aria-label={`Play ${track.title} now`}
                      >
                        Play Now
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="primary"
                        size="md"
                        className="min-h-12 flex-1"
                        onClick={() => void handlePlayNow(track)}
                        leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                        aria-label={`Play ${track.title}`}
                      >
                        Play Now
                      </Button>
                      <Button
                        variant="secondary"
                        size="md"
                        className="min-h-12"
                        onClick={() => handleEnqueue(track)}
                        leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
                        aria-label={`Reserve ${track.title}`}
                      >
                        Reserve
                      </Button>
                    </>
                  )}
                  <Button
                    variant="secondary"
                    size="md"
                    className="min-h-12"
                    onClick={() => handlePlayNext(track)}
                    leftIcon={<CornerDownRight className="h-4 w-4" aria-hidden="true" />}
                    aria-label={`Play ${track.title} next`}
                  >
                    Next
                  </Button>
                  <Button
                    variant="danger"
                    size="icon"
                    className="min-h-12 min-w-12 shrink-0"
                    onClick={() => setTrackToDelete(track)}
                    aria-label={`Delete ${track.title}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={trackToDelete !== null}
        title="Delete track"
        description={
          trackToDelete
            ? `Delete "${trackToDelete.title}" by ${trackToDelete.artist}? This removes the stored media file and paired lyrics from this device.`
            : ''
        }
        confirmLabel="Delete track"
        variant="danger"
        loading={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!isDeleting) {
            setTrackToDelete(null);
          }
        }}
      />
    </section>
  );
}
