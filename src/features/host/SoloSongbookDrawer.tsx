import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CornerDownRight,
  Film,
  Globe,
  Library,
  ListPlus,
  Music,
  Play,
  Plus,
  Search,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Button, EmptyState, MobileBottomSheet, useToastStore } from '@/components';
import { FileImporter } from '@/features/library/FileImporter';
import { formatOffsetMs, formatTimeMs } from '@/features/player/timeFormat';
import { UnifiedSearchPanel } from '@/features/search/UnifiedSearchPanel';
import { useLibraryStore } from '@/store/libraryStore';
import { useQueueStore } from '@/store/queueStore';
import { isYouTubeSource, type Track } from '@/types/track';

export type SongbookTab = 'offline' | 'online';

export interface SoloSongbookDrawerProps {
  open: boolean;
  onClose: () => void;
  initialTab?: SongbookTab;
  onPlayTrack?: (track: Track) => void;
}

function LocalTierBadge({ track }: { track: Track }) {
  if (isYouTubeSource(track.sourceType)) {
    return (
      <Badge variant="sky" icon={<Tv className="h-3 w-3" aria-hidden="true" />}>
        YouTube
      </Badge>
    );
  }
  if (track.sourceType === 'remote-audio') {
    return (
      <Badge variant="emerald" icon={<Globe className="h-3 w-3" aria-hidden="true" />}>
        Online -1
      </Badge>
    );
  }
  if (track.sourceType === 'local-video') {
    return (
      <Badge variant="neutral" icon={<Film className="h-3 w-3" aria-hidden="true" />}>
        Video
      </Badge>
    );
  }
  if (track.sourceType === 'local-midi-kar') {
    return (
      <Badge variant="sky" icon={<Music className="h-3 w-3" aria-hidden="true" />}>
        .kar MIDI
      </Badge>
    );
  }
  return (
    <Badge variant="emerald" icon={<Music className="h-3 w-3" aria-hidden="true" />}>
      {track.guideVocalBlobKey ? 'Dual -1' : '-1'}
    </Badge>
  );
}

export function SoloSongbookDrawer({
  open,
  onClose,
  initialTab = 'offline',
  onPlayTrack,
}: SoloSongbookDrawerProps) {
  const tracks = useLibraryStore((state) => state.tracks);
  const isHydrated = useLibraryStore((state) => state.isHydrated);
  const hydrate = useLibraryStore((state) => state.hydrate);
  const restoreStarterSongbook = useLibraryStore((state) => state.restoreStarterSongbook);
  const enqueue = useQueueStore((state) => state.enqueue);
  const playNext = useQueueStore((state) => state.playNext);
  const playNow = useQueueStore((state) => state.playNow);
  const showToast = useToastStore((state) => state.showToast);

  const [activeTab, setActiveTab] = useState<SongbookTab>(initialTab);
  const [prevOpen, setPrevOpen] = useState(open);
  const [query, setQuery] = useState('');
  const [showImporter, setShowImporter] = useState(false);
  const [isRestoringStarter, setIsRestoringStarter] = useState(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setActiveTab(initialTab);
    }
  }

  useEffect(() => {
    if (open && !isHydrated) {
      void hydrate();
    }
  }, [open, isHydrated, hydrate]);

  const filteredTracks = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return tracks;
    }
    return tracks.filter((track) => {
      const haystack =
        `${track.songCode} ${track.title} ${track.artist} ${track.album ?? ''}`.toLowerCase();
      return haystack.includes(trimmed);
    });
  }, [tracks, query]);

  const handlePlay = async (track: Track) => {
    await playNow(track);
    onPlayTrack?.(track);
    onClose();
  };

  const handlePlayNext = (track: Track) => {
    playNext(track);
    showToast({
      title: `Reserved #${track.songCode} next`,
      description: track.title,
      variant: 'info',
      durationMs: 2200,
    });
  };

  const handleReserve = (track: Track) => {
    enqueue(track);
    showToast({
      title: `Reserved #${track.songCode}`,
      description: track.title,
      variant: 'success',
      durationMs: 2200,
    });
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
        durationMs: 2500,
      });
    } finally {
      setIsRestoringStarter(false);
    }
  };

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title="Songbook & Search"
      description="Search offline tracks by 5-digit song code or search YouTube with auto-matched app lyrics."
      size="xl"
    >
      <div className="flex flex-col gap-4">
        <div role="tablist" aria-label="Songbook tabs" className="flex flex-wrap gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'offline'}
            onClick={() => setActiveTab('offline')}
            className={[
              'inline-flex items-center gap-2 min-h-12 lg:min-h-10 px-4 rounded-lg border text-sm font-medium kf-control kf-pressable',
              activeTab === 'offline'
                ? 'bg-accent text-accent-ink border-transparent'
                : 'bg-chrome text-muted border-seam kf-hover-deck',
            ].join(' ')}
          >
            <Library className="h-4 w-4" aria-hidden="true" />
            <span>Offline Songbook</span>
            <Badge variant={activeTab === 'offline' ? 'neutral' : 'emerald'} mono>
              {tracks.length}
            </Badge>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'online'}
            onClick={() => setActiveTab('online')}
            className={[
              'inline-flex items-center gap-2 min-h-12 lg:min-h-10 px-4 rounded-lg border text-sm font-medium kf-control kf-pressable',
              activeTab === 'online'
                ? 'bg-accent text-accent-ink border-transparent'
                : 'bg-chrome text-muted border-seam kf-hover-deck',
            ].join(' ')}
          >
            <Globe className="h-4 w-4" aria-hidden="true" />
            <span>Online Search</span>
          </button>
        </div>

        {activeTab === 'offline' ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by 5-digit code, title, or artist"
                  aria-label="Search offline songbook"
                  className="w-full min-h-12 lg:min-h-10 rounded-lg border border-seam bg-chrome pl-10 pr-10 py-2 text-base lg:text-sm text-ink placeholder:text-muted focus:border-accent"
                />
                {query.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear songbook search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-muted kf-control kf-pressable kf-hover-surface"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <Button
                variant="secondary"
                size="md"
                onClick={() => setActiveTab('online')}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                className="min-h-12 lg:min-h-10 shrink-0"
              >
                Add Online
              </Button>
              <Button
                variant={showImporter ? 'primary' : 'secondary'}
                size="md"
                onClick={() => setShowImporter((prev) => !prev)}
                leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
                className="min-h-12 lg:min-h-10 shrink-0"
              >
                {showImporter ? 'Hide importer' : 'Import files'}
              </Button>
            </div>

            {showImporter && <FileImporter />}

            {tracks.length === 0 ? (
              <EmptyState
                icon={<Library className="h-6 w-6" />}
                title="No offline songs yet"
                description="Import local -1 audio, video, .kar/.mid MIDI files, or dual-stem bundles, or restore the built-in starter classics."
                action={
                  !showImporter ? (
                    <Button
                      variant="primary"
                      leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => setShowImporter(true)}
                    >
                      Import local tracks
                    </Button>
                  ) : undefined
                }
                secondaryAction={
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
                title="No matching songbook entries"
                description="Check the 5-digit code or try searching online karaoke."
                action={
                  <Button variant="secondary" onClick={() => setActiveTab('online')}>
                    Search online
                  </Button>
                }
              />
            ) : (
              <ul aria-label="Offline songbook list" className="flex flex-col gap-2.5">
                {filteredTracks.map((track) => (
                  <li
                    key={track.id}
                    className="rounded-xl border border-seam bg-chrome/70 p-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="kf-led-code px-2 py-1 text-xs shrink-0">
                        {track.songCode}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <p className="text-sm font-medium text-ink truncate">{track.title}</p>
                          <LocalTierBadge track={track} />
                          {track.verifiedAt !== undefined && (
                            <Badge
                              variant="emerald"
                              icon={<CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                            >
                              Verified
                            </Badge>
                          )}
                          {track.syncOffsetMs !== 0 && (
                            <Badge variant="accent" mono>
                              Sync {formatOffsetMs(track.syncOffsetMs)}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted truncate">
                          {track.artist}
                          {track.durationMs > 0 ? ` • ${formatTimeMs(track.durationMs)}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handlePlay(track)}
                        leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                        aria-label={`Play ${track.title}`}
                        className="min-h-11 lg:min-h-9"
                      >
                        Play
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handlePlayNext(track)}
                        leftIcon={<CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
                        aria-label={`First reserve ${track.title}`}
                        className="min-h-11 lg:min-h-9"
                      >
                        1st
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleReserve(track)}
                        leftIcon={<ListPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                        aria-label={`Reserve ${track.title}`}
                        className="min-h-11 lg:min-h-9"
                      >
                        Reserve
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <UnifiedSearchPanel
            compact
            hideTier1
            onPlayTrack={(track) => {
              onPlayTrack?.(track);
              onClose();
            }}
            onJumpToLibrary={() => setActiveTab('offline')}
          />
        )}
      </div>
    </MobileBottomSheet>
  );
}
