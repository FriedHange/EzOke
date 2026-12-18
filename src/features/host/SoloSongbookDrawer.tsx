import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  CornerDownRight,
  ExternalLink,
  Film,
  Globe,
  Heart,
  Library,
  ListPlus,
  Music,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Button, EmptyState, MobileBottomSheet, useToastStore } from '@/components';
import { buildYouTubeTrackFromUrl } from '@/core/youtube/youtubeUrl';
import { FileImporter } from '@/features/library/FileImporter';
import { formatOffsetMs, formatTimeMs } from '@/features/player/timeFormat';
import { UnifiedSearchPanel } from '@/features/search/UnifiedSearchPanel';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { getTrackYouTubeUrl, isYouTubeSource, type Track } from '@/types/track';

export type SongbookTab = 'offline' | 'online';
type SongbookCategory = 'all' | 'youtube' | 'local' | 'favorites' | 'verified';

const PAGE_SIZE = 60;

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

const CATEGORY_TABS: ReadonlyArray<{ id: SongbookCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'local', label: 'Local' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'verified', label: 'Verified' },
];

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
  const addYouTubeSong = useLibraryStore((state) => state.addYouTubeSong);
  const updateSongDetails = useLibraryStore((state) => state.updateSongDetails);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const deleteTrack = useLibraryStore((state) => state.deleteTrack);
  const enqueue = useQueueStore((state) => state.enqueue);
  const playNext = useQueueStore((state) => state.playNext);
  const playNow = useQueueStore((state) => state.playNow);
  const showToast = useToastStore((state) => state.showToast);

  const isSongPlaying = usePlayerStore(
    (state) => state.activeTrack !== null && state.status !== 'idle' && state.status !== 'ended',
  );
  const [activeTab, setActiveTab] = useState<SongbookTab>(initialTab);
  const [onlineInitialQuery, setOnlineInitialQuery] = useState('');
  const [onlineAutoSearch, setOnlineAutoSearch] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<SongbookCategory>('all');
  const [prevQuery, setPrevQuery] = useState('');
  const [prevCategoryFilter, setPrevCategoryFilter] = useState<SongbookCategory>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showImporter, setShowImporter] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [isRestoringStarter, setIsRestoringStarter] = useState(false);

  // Add YouTube song form state
  const [addYoutubeInput, setAddYoutubeInput] = useState('');
  const [addTitleInput, setAddTitleInput] = useState('');
  const [addArtistInput, setAddArtistInput] = useState('');
  const [addCodeInput, setAddCodeInput] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [isFetchingAddMeta, setIsFetchingAddMeta] = useState(false);
  const [isSavingAdd, setIsSavingAdd] = useState(false);

  // Inline edit state
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editYoutubeUrl, setEditYoutubeUrl] = useState('');
  const [editSongCode, setEditSongCode] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Two-step delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setActiveTab(initialTab);
    }
  }

  if (query !== prevQuery || categoryFilter !== prevCategoryFilter) {
    setPrevQuery(query);
    setPrevCategoryFilter(categoryFilter);
    setVisibleCount(PAGE_SIZE);
  }

  useEffect(() => {
    if (open && !isHydrated) {
      void hydrate();
    }
  }, [open, isHydrated, hydrate]);

  const filteredTracks = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return tracks.filter((track) => {
      if (categoryFilter === 'youtube' && !isYouTubeSource(track.sourceType)) {
        return false;
      }
      if (categoryFilter === 'local' && isYouTubeSource(track.sourceType)) {
        return false;
      }
      if (categoryFilter === 'favorites' && !track.isFavorite) {
        return false;
      }
      if (categoryFilter === 'verified' && track.verifiedAt === undefined) {
        return false;
      }
      if (!trimmed) {
        return true;
      }
      const ytUrl = getTrackYouTubeUrl(track) ?? '';
      const haystack =
        `${track.songCode} ${track.title} ${track.artist} ${track.album ?? ''} ${track.youtubeVideoId ?? ''} ${ytUrl}`.toLowerCase();
      return haystack.includes(trimmed);
    });
  }, [tracks, query, categoryFilter]);

  const visibleTracks = useMemo(
    () => filteredTracks.slice(0, visibleCount),
    [filteredTracks, visibleCount],
  );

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

  const handleFetchAddMetadata = async () => {
    setAddError(null);
    setIsFetchingAddMeta(true);
    try {
      const result = await buildYouTubeTrackFromUrl(addYoutubeInput);
      if (!result.ok) {
        setAddError(result.error.message);
        return;
      }
      setAddTitleInput(result.value.title);
      setAddArtistInput(result.value.artist);
    } finally {
      setIsFetchingAddMeta(false);
    }
  };

  const handleAddSongSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAddError(null);
    setIsSavingAdd(true);
    try {
      const result = await addYouTubeSong({
        youtubeInput: addYoutubeInput,
        title: addTitleInput,
        artist: addArtistInput,
        ...(addCodeInput.trim() ? { songCode: addCodeInput.trim() } : {}),
      });
      if (!result.ok) {
        setAddError(result.error.message);
        return;
      }
      showToast({
        title: `Saved #${result.value.songCode} to songbook`,
        description: `${result.value.title} — ${result.value.artist}`,
        variant: 'success',
        durationMs: 2600,
      });
      setAddYoutubeInput('');
      setAddTitleInput('');
      setAddArtistInput('');
      setAddCodeInput('');
      setShowAddForm(false);
    } finally {
      setIsSavingAdd(false);
    }
  };

  const beginEdit = (track: Track) => {
    setConfirmDeleteId(null);
    setEditingTrackId(track.id);
    setEditTitle(track.title);
    setEditArtist(track.artist);
    setEditYoutubeUrl(getTrackYouTubeUrl(track) ?? '');
    setEditSongCode(track.songCode);
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingTrackId(null);
    setEditError(null);
  };

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>, track: Track) => {
    event.preventDefault();
    setEditError(null);
    setIsSavingEdit(true);
    try {
      const result = await updateSongDetails(track.id, {
        title: editTitle,
        artist: editArtist,
        ...(isYouTubeSource(track.sourceType) && editYoutubeUrl.trim()
          ? { youtubeInput: editYoutubeUrl.trim() }
          : {}),
        ...(editSongCode.trim() ? { songCode: editSongCode.trim() } : {}),
      });
      if (!result.ok) {
        setEditError(result.error.message);
        return;
      }
      setEditingTrackId(null);
      showToast({
        title: `Updated #${result.value.songCode}`,
        description: `${result.value.title} — ${result.value.artist}`,
        variant: 'success',
        durationMs: 2200,
      });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleCopyYoutubeLink = async (track: Track) => {
    const url = getTrackYouTubeUrl(track);
    if (!url || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast({
        title: 'YouTube link copied',
        description: url,
        variant: 'info',
        durationMs: 2000,
      });
    } catch {
      // Clipboard blocked in non-HTTPS test contexts
    }
  };

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title="Songbook & Search"
      description="Browse the videoke songbook by 5-digit code, add YouTube links directly, or edit song details."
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
            <span>Songbook</span>
            <Badge variant={activeTab === 'offline' ? 'neutral' : 'emerald'} mono>
              {tracks.length}
            </Badge>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'online'}
            onClick={() => {
              const trimmed = query.trim();
              const noResults = filteredTracks.length === 0 && trimmed.length > 0;
              setOnlineInitialQuery(noResults ? trimmed : '');
              setOnlineAutoSearch(noResults);
              setActiveTab('online');
            }}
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
          <div className="flex flex-col gap-3.5">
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
                  placeholder="Search by 5-digit code, title, artist, or YouTube ID"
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
                variant={showAddForm ? 'primary' : 'secondary'}
                size="md"
                onClick={() => setShowAddForm((prev) => !prev)}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                className="min-h-12 lg:min-h-10 shrink-0"
              >
                {showAddForm ? 'Close form' : 'Add YT Song'}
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

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter songbook">
                {CATEGORY_TABS.map((tab) => {
                  const selected = categoryFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setCategoryFilter(tab.id)}
                      className={[
                        'min-h-11 lg:min-h-9 px-3 rounded-lg border text-xs font-medium kf-control kf-pressable',
                        selected
                          ? 'bg-accent/20 text-accent-hover border-accent/60'
                          : 'bg-chrome text-muted border-seam kf-hover-deck',
                      ].join(' ')}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted kf-tabular">
                Showing {visibleTracks.length} of {filteredTracks.length} songs
              </p>
            </div>

            {showAddForm && (
              <form
                onSubmit={handleAddSongSubmit}
                aria-label="Add YouTube song to songbook"
                className="rounded-xl border border-seam bg-chrome/80 p-3.5 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-ink">Add YouTube Song to Database</p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={isFetchingAddMeta}
                    onClick={() => void handleFetchAddMetadata()}
                    leftIcon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                    disabled={!addYoutubeInput.trim()}
                    className="min-h-11 lg:min-h-9"
                  >
                    Auto-fill from YouTube
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="text-xs text-muted">YouTube Link or Video ID</span>
                    <input
                      type="text"
                      required
                      value={addYoutubeInput}
                      onChange={(event) => setAddYoutubeInput(event.target.value)}
                      placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
                      className="min-h-11 lg:min-h-10 rounded-lg border border-seam bg-deck px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted">Song Title</span>
                    <input
                      type="text"
                      required
                      value={addTitleInput}
                      onChange={(event) => setAddTitleInput(event.target.value)}
                      placeholder="e.g. Tadhana"
                      className="min-h-11 lg:min-h-10 rounded-lg border border-seam bg-deck px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted">Singer / Author</span>
                    <input
                      type="text"
                      required
                      value={addArtistInput}
                      onChange={(event) => setAddArtistInput(event.target.value)}
                      placeholder="e.g. Up Dharma Down"
                      className="min-h-11 lg:min-h-10 rounded-lg border border-seam bg-deck px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted">Song Code</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={addCodeInput}
                      onChange={(event) => setAddCodeInput(event.target.value)}
                      placeholder="Auto 5-digit code"
                      className="min-h-11 lg:min-h-10 rounded-lg border border-seam bg-deck px-3 py-2 text-sm font-mono text-ink placeholder:text-muted focus:border-accent"
                    />
                  </label>
                </div>

                {addError && (
                  <p role="alert" className="text-xs text-rose-400">
                    {addError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowAddForm(false)}
                    className="min-h-11 lg:min-h-9"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={isSavingAdd}
                    className="min-h-11 lg:min-h-9"
                  >
                    Save to Songbook
                  </Button>
                </div>
              </form>
            )}

            {showImporter && <FileImporter />}

            {tracks.length === 0 ? (
              <EmptyState
                icon={<Library className="h-6 w-6" />}
                title="No songs in songbook yet"
                description="Add a YouTube karaoke link above, import local -1 / .kar files, or restore starter classics."
                action={
                  !showAddForm ? (
                    <Button
                      variant="primary"
                      leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => setShowAddForm(true)}
                    >
                      Add YouTube Song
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
                description="Try another filter or search YouTube online."
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const trimmed = query.trim();
                      setOnlineInitialQuery(trimmed);
                      setOnlineAutoSearch(trimmed.length > 0);
                      setActiveTab('online');
                    }}
                  >
                    Search online
                  </Button>
                }
              />
            ) : (
              <div className="flex flex-col gap-3">
                <ul
                  aria-label="Offline songbook list"
                  className="grid grid-cols-1 xl:grid-cols-2 gap-3"
                >
                  {visibleTracks.map((track) => {
                    const youtubeUrl = getTrackYouTubeUrl(track);
                    const isEditing = editingTrackId === track.id;
                    const isConfirmingDelete = confirmDeleteId === track.id;

                    return (
                      <li
                        key={track.id}
                        className={[
                          'rounded-xl border border-seam bg-chrome/70 p-3.5 flex flex-col gap-2.5 min-w-0',
                          isEditing ? 'xl:col-span-2' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="kf-led-code px-2 py-1 text-xs shrink-0 mt-0.5">
                            {track.songCode}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm sm:text-base font-semibold text-ink leading-snug line-clamp-2 break-words">
                              {track.title}
                            </p>
                            <p className="mt-0.5 text-xs text-muted truncate">
                              {track.artist}
                              {track.durationMs > 0 ? ` • ${formatTimeMs(track.durationMs)}` : ''}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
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
                          </div>
                        </div>

                        <div className="pt-2.5 border-t border-seam/60 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isSongPlaying ? (
                              <>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => handleReserve(track)}
                                  leftIcon={<ListPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                                  aria-label={`Reserve ${track.title}`}
                                  className="min-h-11 lg:min-h-9"
                                >
                                  Reserve
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => void handlePlay(track)}
                                  leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                                  aria-label={`Play ${track.title} now`}
                                  className="min-h-11 lg:min-h-9"
                                >
                                  Play Now
                                </Button>
                              </>
                            ) : (
                              <>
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
                                  onClick={() => handleReserve(track)}
                                  leftIcon={<ListPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                                  aria-label={`Reserve ${track.title}`}
                                  className="min-h-11 lg:min-h-9"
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
                              aria-label={`First reserve ${track.title}`}
                              className="min-h-11 lg:min-h-9"
                            >
                              1st
                            </Button>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void toggleFavorite(track.id)}
                              aria-pressed={track.isFavorite}
                              aria-label={
                                track.isFavorite
                                  ? `Unfavorite ${track.title}`
                                  : `Favorite ${track.title}`
                              }
                              className={[
                                'inline-flex items-center justify-center h-11 w-11 lg:h-9 lg:w-9 rounded-lg border kf-control kf-pressable',
                                track.isFavorite
                                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-400'
                                  : 'border-seam bg-deck text-muted kf-hover-deck',
                              ].join(' ')}
                            >
                              <Heart
                                className={
                                  track.isFavorite ? 'h-4 w-4 fill-current' : 'h-4 w-4'
                                }
                                aria-hidden="true"
                              />
                            </button>
                            {youtubeUrl && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyYoutubeLink(track)}
                                  aria-label={`Copy YouTube link for ${track.title}`}
                                  className="inline-flex items-center justify-center h-11 w-11 lg:h-9 lg:w-9 rounded-lg border border-seam bg-deck text-muted kf-control kf-pressable kf-hover-deck"
                                >
                                  <Copy className="h-4 w-4" aria-hidden="true" />
                                </button>
                                <a
                                  href={youtubeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Open YouTube link for ${track.title}`}
                                  className="inline-flex items-center justify-center h-11 w-11 lg:h-9 lg:w-9 rounded-lg border border-seam bg-deck text-muted kf-control kf-pressable kf-hover-deck"
                                >
                                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                </a>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => (isEditing ? cancelEdit() : beginEdit(track))}
                              aria-expanded={isEditing}
                              aria-label={`Edit ${track.title}`}
                              className="inline-flex items-center justify-center h-11 w-11 lg:h-9 lg:w-9 rounded-lg border border-seam bg-deck text-muted kf-control kf-pressable kf-hover-deck"
                            >
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                            </button>
                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    void deleteTrack(track.id);
                                  }}
                                  aria-label={`Confirm delete ${track.title}`}
                                  className="min-h-11 lg:min-h-9 border-rose-500/60 text-rose-400"
                                >
                                  Confirm
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="min-h-11 lg:min-h-9"
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTrackId(null);
                                  setConfirmDeleteId(track.id);
                                }}
                                aria-label={`Delete ${track.title}`}
                                className="inline-flex items-center justify-center h-11 w-11 lg:h-9 lg:w-9 rounded-lg border border-seam bg-deck text-muted kf-control kf-pressable kf-hover-deck"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <form
                            onSubmit={(event) => void handleSaveEdit(event, track)}
                            aria-label={`Edit form for ${track.title}`}
                            className="border-t border-seam pt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                          >
                            <label className="flex flex-col gap-1">
                              <span className="text-xs text-muted">Song Title</span>
                              <input
                                type="text"
                                required
                                value={editTitle}
                                onChange={(event) => setEditTitle(event.target.value)}
                                className="min-h-11 lg:min-h-9 rounded-lg border border-seam bg-deck px-3 py-1.5 text-sm text-ink focus:border-accent"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="text-xs text-muted">Singer / Author</span>
                              <input
                                type="text"
                                required
                                value={editArtist}
                                onChange={(event) => setEditArtist(event.target.value)}
                                className="min-h-11 lg:min-h-9 rounded-lg border border-seam bg-deck px-3 py-1.5 text-sm text-ink focus:border-accent"
                              />
                            </label>
                            {isYouTubeSource(track.sourceType) && (
                              <label className="flex flex-col gap-1">
                                <span className="text-xs text-muted">YouTube Link or Video ID</span>
                                <input
                                  type="text"
                                  value={editYoutubeUrl}
                                  onChange={(event) => setEditYoutubeUrl(event.target.value)}
                                  className="min-h-11 lg:min-h-9 rounded-lg border border-seam bg-deck px-3 py-1.5 text-sm text-ink focus:border-accent"
                                />
                              </label>
                            )}
                            <label className="flex flex-col gap-1">
                              <span className="text-xs text-muted">Song Code</span>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={editSongCode}
                                onChange={(event) => setEditSongCode(event.target.value)}
                                className="min-h-11 lg:min-h-9 rounded-lg border border-seam bg-deck px-3 py-1.5 text-sm font-mono text-ink focus:border-accent"
                              />
                            </label>
                            {editError && (
                              <p role="alert" className="text-xs text-rose-400 sm:col-span-2">
                                {editError}
                              </p>
                            )}
                            <div className="sm:col-span-2 flex items-center justify-end gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={cancelEdit}
                                className="min-h-11 lg:min-h-9"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="submit"
                                variant="primary"
                                size="sm"
                                loading={isSavingEdit}
                                className="min-h-11 lg:min-h-9"
                              >
                                Save Changes
                              </Button>
                            </div>
                          </form>
                        )}
                      </li>
                    );
                  })}
                </ul>

                {filteredTracks.length > visibleTracks.length && (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="min-h-12 lg:min-h-10 w-full"
                  >
                    Load more songs · {filteredTracks.length - visibleTracks.length} more
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : (
          <UnifiedSearchPanel
            compact
            hideTier1
            initialQuery={onlineInitialQuery}
            autoSearch={onlineAutoSearch}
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
