import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  CornerDownRight,
  Globe,
  KeyRound,
  Library,
  Link2,
  ListPlus,
  Music,
  Play,
  Search,
  Sparkles,
  Tv,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { Badge, Button, EmptyState, Skeleton, useToastStore } from '@/components';
import {
  UnifiedSearchService,
  unifiedSearchService,
  type UnifiedSearchResponse,
  type UnifiedSearchResultItem,
} from '@/core/search/UnifiedSearchService';
import {
  buildYouTubeTrackFromUrl,
  youtubeSearchService,
  type YouTubeSearchService,
} from '@/core/youtube';
import { formatTimeMs } from '@/features/player/timeFormat';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { useSettingsStore } from '@/store/settingsStore';
import { isYouTubeSource, type Track } from '@/types/track';

export interface UnifiedSearchPanelProps {
  onPlayTrack?: (track: Track) => void;
  onJumpToLibrary?: () => void;
  searchService?: YouTubeSearchService;
  unifiedService?: UnifiedSearchService;
  localTracksOverride?: Track[];
  onReserveTrack?: (
    track: Track,
    priority: 'normal' | 'first',
    addedBy?: string,
  ) => void | Promise<void>;
  canFirstReserve?: boolean;
  hideTier1?: boolean;
  showSingerInput?: boolean;
  singerNameOverride?: string;
  compact?: boolean;
  initialQuery?: string;
  autoSearch?: boolean;
}

function TierSourceBadge({ item }: { item: UnifiedSearchResultItem }) {
  const { track, tier } = item;
  if (tier === 1) {
    return (
      <Badge variant="emerald" icon={<Music className="h-3 w-3" aria-hidden="true" />}>
        Songbook {track.songCode}
      </Badge>
    );
  }
  if (tier === 2) {
    return (
      <Badge variant="emerald" icon={<Globe className="h-3 w-3" aria-hidden="true" />}>
        {track.remoteProvider || 'Self-Hosted -1'}
      </Badge>
    );
  }
  if (track.sourceType === 'youtube-pip') {
    return (
      <Badge variant="sky" icon={<Tv className="h-3 w-3" aria-hidden="true" />}>
        YouTube
      </Badge>
    );
  }
  return (
    <Badge variant="sky" icon={<Tv className="h-3 w-3" aria-hidden="true" />}>
      YouTube
    </Badge>
  );
}

interface SearchResultCardProps {
  item: UnifiedSearchResultItem;
  isClientMode: boolean;
  isSongPlaying: boolean;
  canFirstReserve: boolean;
  savedSongCode?: string;
  onSaveToSongbook?: (item: UnifiedSearchResultItem) => void;
  onPlayNow: (item: UnifiedSearchResultItem) => void;
  onPlayNext: (item: UnifiedSearchResultItem) => void;
  onEnqueue: (item: UnifiedSearchResultItem) => void;
  onReserve?: (track: Track, priority: 'normal' | 'first') => void;
}

function SearchResultCard({
  item,
  isClientMode,
  isSongPlaying,
  canFirstReserve,
  savedSongCode,
  onSaveToSongbook,
  onPlayNow,
  onPlayNext,
  onEnqueue,
  onReserve,
}: SearchResultCardProps) {
  const { track, lyricsDoc, customThemeReady } = item;
  const isYt = isYouTubeSource(track.sourceType);

  return (
    <li className="rounded-xl border border-seam bg-deck overflow-hidden flex flex-col min-w-0">
      <div className="relative aspect-video bg-chrome border-b border-seam overflow-hidden">
        {track.thumbnailUrl ? (
          <img
            src={track.thumbnailUrl}
            alt={track.title}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center text-muted"
            aria-hidden="true"
          >
            {isYt ? <Tv className="h-8 w-8" /> : <Music className="h-8 w-8" />}
          </div>
        )}
        {track.durationMs > 0 && (
          <span className="absolute bottom-2 right-2 rounded-md bg-canvas/90 border border-seam px-2 py-0.5 text-xs font-medium text-ink kf-tabular">
            {formatTimeMs(track.durationMs)}
          </span>
        )}
      </div>

      <div className="p-3.5 flex-1 flex flex-col gap-3 min-w-0">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-semibold text-ink leading-snug line-clamp-2 break-words">
            {track.title}
          </h3>
          <p className="mt-0.5 text-xs text-muted truncate">{track.artist}</p>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            <TierSourceBadge item={item} />
            {isYt ? (
              customThemeReady ? (
                <>
                  <Badge
                    variant="emerald"
                    icon={<Sparkles className="h-3 w-3" aria-hidden="true" />}
                  >
                    App Lyrics Ready
                  </Badge>
                  <Badge variant="accent">Custom Stage</Badge>
                </>
              ) : (
                <Badge variant="sky" icon={<Tv className="h-3 w-3" aria-hidden="true" />}>
                  Opens Video
                </Badge>
              )
            ) : customThemeReady ? (
              <Badge variant="accent" icon={<Sparkles className="h-3 w-3" aria-hidden="true" />}>
                Custom Stage
              </Badge>
            ) : (
              <Badge variant="neutral">Video Only</Badge>
            )}
            {lyricsDoc && (
              <Badge variant={lyricsDoc.isSynced ? 'emerald' : 'neutral'}>
                {lyricsDoc.isSynced ? 'Synced' : 'Plain'}
              </Badge>
            )}
            {lyricsDoc?.isSynced &&
              item.durationDeltaSec !== undefined &&
              (Math.abs(item.durationDeltaSec) <= 3 ? (
                <Badge variant="emerald">Same duration</Badge>
              ) : item.recommendedSyncOffsetMs ? (
                <Badge variant="sky" mono>
                  Auto-sync{' '}
                  {item.recommendedSyncOffsetMs < 0
                    ? `-${(Math.abs(item.recommendedSyncOffsetMs) / 1000).toFixed(1)}s`
                    : `+${(item.recommendedSyncOffsetMs / 1000).toFixed(1)}s`}
                </Badge>
              ) : null)}
          </div>
        </div>

        {isClientMode ? (
          <div className="mt-auto flex items-center gap-2 pt-1">
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={() => onReserve?.(track, 'normal')}
              leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
              aria-label={`Reserve ${track.title}`}
              className="min-h-12 lg:min-h-10"
            >
              Reserve
            </Button>
            {canFirstReserve && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => onReserve?.(track, 'first')}
                aria-label={`First reserve ${track.title}`}
                className="min-h-12 lg:min-h-10 shrink-0"
              >
                1st
              </Button>
            )}
          </div>
        ) : (
          <div className="mt-auto flex flex-col gap-2 pt-1">
            {isSongPlaying ? (
              <>
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onClick={() => onEnqueue(item)}
                  leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
                  aria-label={`Reserve ${track.title}`}
                  className="min-h-12 lg:min-h-10"
                >
                  Reserve
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onPlayNow(item)}
                    leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
                    aria-label={`Play ${track.title} now`}
                    className="min-h-12 lg:min-h-9"
                  >
                    Play Now
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onPlayNext(item)}
                    leftIcon={<CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
                    aria-label={`Play ${track.title} next`}
                    className="min-h-12 lg:min-h-9"
                  >
                    Play Next
                  </Button>
                </div>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onClick={() => onPlayNow(item)}
                  leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                  aria-label={`Play ${track.title} now`}
                  className="min-h-12 lg:min-h-10"
                >
                  Play Now
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onPlayNext(item)}
                    leftIcon={<CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
                    aria-label={`Play ${track.title} next`}
                    className="min-h-12 lg:min-h-9"
                  >
                    Play Next
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onEnqueue(item)}
                    leftIcon={<ListPlus className="h-3.5 w-3.5" aria-hidden="true" />}
                    aria-label={`Reserve ${track.title}`}
                    className="min-h-12 lg:min-h-9"
                  >
                    Reserve
                  </Button>
                </div>
              </>
            )}
            {item.tier !== 1 && onSaveToSongbook && (
              <Button
                variant="ghost"
                size="sm"
                fullWidth
                onClick={() => onSaveToSongbook(item)}
                leftIcon={
                  savedSongCode ? (
                    <BookmarkCheck className="h-3.5 w-3.5 text-emerald" aria-hidden="true" />
                  ) : (
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  )
                }
                aria-label={`Save ${track.title} to songbook`}
                className="min-h-10 lg:min-h-8"
              >
                {savedSongCode ? `In Songbook #${savedSongCode}` : 'Save to Songbook'}
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export function UnifiedSearchPanel({
  onPlayTrack,
  onJumpToLibrary,
  searchService,
  unifiedService,
  localTracksOverride,
  onReserveTrack,
  canFirstReserve = false,
  hideTier1 = false,
  showSingerInput = true,
  singerNameOverride,
  compact = false,
  initialQuery = '',
  autoSearch = false,
}: UnifiedSearchPanelProps) {
  const libraryTracks = useLibraryStore((state) => state.tracks);
  const saveOnlineTrackToSongbook = useLibraryStore((state) => state.saveOnlineTrackToSongbook);
  const selfHostedCatalogUrl = useSettingsStore((state) => state.selfHostedCatalogUrl);
  const isSongPlaying = usePlayerStore(
    (state) => state.activeTrack !== null && state.status !== 'idle' && state.status !== 'ended',
  );
  const enqueue = useQueueStore((state) => state.enqueue);
  const playNext = useQueueStore((state) => state.playNext);
  const playNow = useQueueStore((state) => state.playNow);
  const showToast = useToastStore((state) => state.showToast);

  const effectiveUnifiedService = useMemo(() => {
    if (unifiedService) {
      return unifiedService;
    }
    if (searchService) {
      return new UnifiedSearchService({
        youtube: searchService,
        nonYouTubeProviders: [],
      });
    }
    return unifiedSearchService;
  }, [unifiedService, searchService]);

  const effectiveYouTubeService = searchService ?? youtubeSearchService;
  const isYouTubeConfigured = effectiveYouTubeService.isConfigured();

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [query, setQuery] = useState(initialQuery);
  const lastAutoSearchRef = useRef<string | null>(null);
  const [singerName, setSingerName] = useState('');
  const [response, setResponse] = useState<UnifiedSearchResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [ytUrlInput, setYtUrlInput] = useState('');
  const [ytUrlMode, setYtUrlMode] = useState<'youtube-pip' | 'youtube-video'>('youtube-pip');
  const [ytUrlLoading, setYtUrlLoading] = useState(false);
  const [ytUrlError, setYtUrlError] = useState<string | null>(null);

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

  const executeSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      return;
    }

    setIsSearching(true);
    const result = await effectiveUnifiedService.search(trimmed, {
      localTracks: localTracksOverride ?? libraryTracks,
      selfHostedCatalogUrl,
      includeTier3: isOnline,
      includeTier4: isOnline,
    });
    setIsSearching(false);
    setResponse(result);
  };

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (!trimmed) {
      return;
    }
    setQuery(trimmed);
    if (autoSearch && lastAutoSearchRef.current !== trimmed) {
      lastAutoSearchRef.current = trimmed;
      void executeSearch(trimmed);
    }
  }, [initialQuery, autoSearch]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void executeSearch(query);
  };

  const effectiveSinger = (singerNameOverride ?? singerName).trim() || undefined;
  const isClientMode = Boolean(onReserveTrack);

  const handlePlayNow = async (item: UnifiedSearchResultItem) => {
    await playNow(item.track, effectiveSinger);
    if (item.lyricsDoc) {
      usePlayerStore.getState().setLyricsDoc(item.lyricsDoc);
    }
    onPlayTrack?.(item.track);
  };

  const handlePlayNext = (item: UnifiedSearchResultItem) => {
    playNext(item.track, effectiveSinger);
    showToast({
      title: `Playing "${item.track.title}" next`,
      variant: 'info',
      durationMs: 2500,
    });
  };

  const handleEnqueue = (item: UnifiedSearchResultItem) => {
    enqueue(item.track, effectiveSinger);
    showToast({
      title: `Added "${item.track.title}" to queue`,
      variant: 'info',
      durationMs: 2500,
    });
  };

  const findSavedSongCode = (track: Track): string | undefined => {
    const found = libraryTracks.find(
      (t) =>
        t.id === track.id ||
        (Boolean(track.youtubeVideoId) && t.youtubeVideoId === track.youtubeVideoId) ||
        (Boolean(track.remoteAudioUrl) && t.remoteAudioUrl === track.remoteAudioUrl),
    );
    return found?.songCode;
  };

  const handleSaveOnlineToSongbook = async (item: UnifiedSearchResultItem) => {
    const saved = await saveOnlineTrackToSongbook(item.track, {
      lyricsDoc: item.lyricsDoc,
    });
    showToast({
      title: `Saved to Songbook as #${saved.songCode}`,
      description: saved.title,
      variant: 'success',
      durationMs: 2800,
    });
  };

  const handleReserve = (track: Track, priority: 'normal' | 'first') => {
    if (!onReserveTrack) return;
    void onReserveTrack(track, priority, effectiveSinger);
  };

  const handleDirectYouTubeAction = async (
    action:
      | 'play-now'
      | 'play-next'
      | 'enqueue'
      | 'save-songbook'
      | 'reserve-normal'
      | 'reserve-first',
  ) => {
    setYtUrlError(null);
    setYtUrlLoading(true);
    const resolved = await buildYouTubeTrackFromUrl(ytUrlInput, ytUrlMode);
    setYtUrlLoading(false);

    if (!resolved.ok) {
      setYtUrlError(resolved.error.message);
      return;
    }

    const track = resolved.value;
    setYtUrlInput('');

    if (action === 'reserve-normal' || action === 'reserve-first') {
      handleReserve(track, action === 'reserve-first' ? 'first' : 'normal');
      return;
    }

    if (action === 'save-songbook') {
      const saved = await saveOnlineTrackToSongbook(track);
      showToast({
        title: `Saved to Songbook as #${saved.songCode}`,
        description: saved.title,
        variant: 'success',
        durationMs: 2800,
      });
      return;
    }

    if (action === 'play-now') {
      await playNow(track, effectiveSinger);
      onPlayTrack?.(track);
      return;
    }

    if (action === 'play-next') {
      playNext(track, effectiveSinger);
      showToast({
        title: `Playing "${track.title}" next`,
        variant: 'info',
        durationMs: 2500,
      });
      return;
    }

    enqueue(track, effectiveSinger);
    showToast({
      title: `Added "${track.title}" to queue`,
      variant: 'info',
      durationMs: 2500,
    });
  };

  const handleDirectYouTubeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void handleDirectYouTubeAction(
      isClientMode ? 'reserve-normal' : isSongPlaying ? 'enqueue' : 'play-now',
    );
  };

  const gridClass = compact
    ? 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5'
    : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4';

  const tier1Items = hideTier1 ? [] : (response?.tier1 ?? []);
  const tier2Items = response?.tier2 ?? [];
  const tier3Items = response?.tier3 ?? [];
  const tier4Items = response?.tier4 ?? [];
  const youtubeCount = tier3Items.length + tier4Items.length;
  const ytError = response?.tierErrors[3] ?? response?.tierErrors[4];

  return (
    <div className="flex flex-col gap-4 min-w-0">
      {!isOnline && (
        <EmptyState
          variant="error"
          icon={<WifiOff className="h-6 w-6" />}
          title="You are offline"
          description="Online non-YouTube audio and YouTube fallbacks require an internet connection. Your local songbook remains ready offline."
          action={
            onJumpToLibrary ? (
              <Button
                variant="primary"
                className="min-h-12 lg:min-h-10"
                leftIcon={<Library className="h-4 w-4" aria-hidden="true" />}
                onClick={onJumpToLibrary}
              >
                Open local library
              </Button>
            ) : undefined
          }
        />
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-seam bg-chrome/70 p-3.5 sm:p-4 flex flex-col gap-3"
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search song title, artist, or code"
              aria-label="Search karaoke tracks"
              className="w-full min-h-12 lg:min-h-10 rounded-lg border border-seam bg-deck pl-10 pr-10 py-2 text-base lg:text-sm text-ink placeholder:text-muted focus:border-accent"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search query"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-muted kf-control kf-pressable kf-hover-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {showSingerInput && singerNameOverride === undefined && (
            <div className="relative lg:w-52 shrink-0">
              <User
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted"
                aria-hidden="true"
              />
              <input
                type="text"
                value={singerName}
                onChange={(event) => setSingerName(event.target.value)}
                placeholder="Singer name"
                aria-label="Singer name"
                className="w-full min-h-12 lg:min-h-10 rounded-lg border border-seam bg-deck pl-10 pr-3 py-2 text-base lg:text-sm text-ink placeholder:text-muted focus:border-accent"
              />
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            disabled={!query.trim() || isSearching}
            loading={isSearching}
            leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12 lg:min-h-10 shrink-0"
          >
            Search
          </Button>
        </div>
      </form>

      {isSearching ? (
        <div className={gridClass}>
          <Skeleton variant="card" count={2} />
          <Skeleton variant="card" count={2} />
        </div>
      ) : response ? (
        <div className="flex flex-col gap-5">
          {tier1Items.length > 0 && (
            <section aria-label="Local songbook matches" className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">Host Songbook</h2>
                <Badge variant="emerald" mono>
                  {tier1Items.length}
                </Badge>
              </div>
              <ul className={gridClass}>
                {tier1Items.map((item) => (
                  <SearchResultCard
                    key={`t1-${item.track.id}`}
                    item={item}
                    isClientMode={isClientMode}
                        isSongPlaying={isSongPlaying}
                    canFirstReserve={canFirstReserve}
                    onPlayNow={(selected) => void handlePlayNow(selected)}
                    onPlayNext={handlePlayNext}
                    onEnqueue={handleEnqueue}
                    onReserve={handleReserve}
                  />
                ))}
              </ul>
            </section>
          )}

          {Boolean(selfHostedCatalogUrl?.trim()) ||
          tier2Items.length > 0 ||
          response.tierErrors[2] ? (
            <section aria-label="Self-hosted minus-one catalog" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink">Self-Hosted -1 Catalog</h2>
                  <Badge variant="accent">Custom Stage</Badge>
                </div>
                <Badge variant="emerald" mono>
                  {tier2Items.length}
                </Badge>
              </div>

              {tier2Items.length > 0 ? (
                <ul className={gridClass}>
                  {tier2Items.map((item) => (
                    <SearchResultCard
                      key={`t2-${item.track.id}`}
                      item={item}
                      isClientMode={isClientMode}
                        isSongPlaying={isSongPlaying}
                      canFirstReserve={canFirstReserve}
                      savedSongCode={findSavedSongCode(item.track)}
                      onSaveToSongbook={(selected) => void handleSaveOnlineToSongbook(selected)}
                      onPlayNow={(selected) => void handlePlayNow(selected)}
                      onPlayNext={handlePlayNext}
                      onEnqueue={handleEnqueue}
                      onReserve={handleReserve}
                    />
                  ))}
                </ul>
              ) : (
                <div className="rounded-xl border border-seam bg-chrome/50 p-4 text-sm text-muted">
                  {response.tierErrors[2]
                    ? response.tierErrors[2].message
                    : 'No self-hosted catalog tracks matched this query.'}
                </div>
              )}
            </section>
          ) : null}
        </div>
      ) : null}

      <section
        aria-label="Online karaoke search results"
        className="rounded-xl border border-seam bg-chrome/60 p-4 flex flex-col gap-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Tv className="h-4 w-4 text-sky shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Online Karaoke Search
            </h2>
          </div>
          {response && (
            <Badge variant="sky" mono>
              {youtubeCount}
            </Badge>
          )}
        </div>

        <form
          onSubmit={handleDirectYouTubeSubmit}
          aria-label="Direct YouTube link quick-add"
          className="rounded-xl border border-seam bg-deck p-3.5 sm:p-4 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-sky shrink-0" aria-hidden="true" />
              <h3 className="text-xs sm:text-sm font-semibold text-ink">
                Paste YouTube Link or Video ID
              </h3>
            </div>
            <Badge variant="sky">Direct Link</Badge>
          </div>

          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative flex-1 min-w-0">
              <Link2
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted"
                aria-hidden="true"
              />
              <input
                type="text"
                value={ytUrlInput}
                onChange={(event) => {
                  setYtUrlInput(event.target.value);
                  if (ytUrlError) {
                    setYtUrlError(null);
                  }
                }}
                placeholder="https://youtu.be/... or 11-character video ID"
                aria-label="YouTube link or video ID"
                className="w-full min-h-12 lg:min-h-10 rounded-lg border border-seam bg-chrome pl-10 pr-3 py-2 text-base lg:text-sm text-ink placeholder:text-muted focus:border-accent"
              />
            </div>

            <div
              role="group"
              aria-label="YouTube playback mode"
              className="grid grid-cols-2 rounded-lg border border-seam bg-chrome p-1 shrink-0"
            >
              <button
                type="button"
                aria-pressed={ytUrlMode === 'youtube-pip'}
                onClick={() => setYtUrlMode('youtube-pip')}
                className={`min-h-10 lg:min-h-8 px-3 rounded-md text-xs font-medium kf-control kf-pressable ${
                  ytUrlMode === 'youtube-pip'
                    ? 'bg-accent text-accent-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Auto Lyrics &amp; Video
              </button>
              <button
                type="button"
                aria-pressed={ytUrlMode === 'youtube-video'}
                onClick={() => setYtUrlMode('youtube-video')}
                className={`min-h-10 lg:min-h-8 px-3 rounded-md text-xs font-medium kf-control kf-pressable ${
                  ytUrlMode === 'youtube-video'
                    ? 'bg-accent text-accent-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Force Video
              </button>
            </div>
          </div>

          {ytUrlError && (
            <p role="alert" className="text-xs text-crimson">
              {ytUrlError}
            </p>
          )}

          {isClientMode ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="primary"
                loading={ytUrlLoading}
                disabled={!ytUrlInput.trim() || ytUrlLoading}
                leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
                className="min-h-12 lg:min-h-10 flex-1 sm:flex-initial"
              >
                Reserve
              </Button>
              {canFirstReserve && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!ytUrlInput.trim() || ytUrlLoading}
                  leftIcon={<CornerDownRight className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleDirectYouTubeAction('reserve-first')}
                  className="min-h-12 lg:min-h-10 flex-1 sm:flex-initial"
                >
                  1st Reserve
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {isSongPlaying ? (
                <>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={ytUrlLoading}
                    disabled={!ytUrlInput.trim() || ytUrlLoading}
                    leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
                    className="min-h-12 lg:min-h-10 flex-1 sm:flex-initial"
                  >
                    Reserve
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!ytUrlInput.trim() || ytUrlLoading}
                    leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleDirectYouTubeAction('play-now')}
                    className="min-h-12 lg:min-h-10"
                  >
                    Play Now
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={ytUrlLoading}
                    disabled={!ytUrlInput.trim() || ytUrlLoading}
                    leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                    className="min-h-12 lg:min-h-10 flex-1 sm:flex-initial"
                  >
                    Play Now
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!ytUrlInput.trim() || ytUrlLoading}
                    leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleDirectYouTubeAction('enqueue')}
                    className="min-h-12 lg:min-h-10"
                  >
                    Reserve
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="secondary"
                disabled={!ytUrlInput.trim() || ytUrlLoading}
                leftIcon={<CornerDownRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handleDirectYouTubeAction('play-next')}
                className="min-h-12 lg:min-h-10"
              >
                Play Next
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!ytUrlInput.trim() || ytUrlLoading}
                leftIcon={<BookmarkPlus className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handleDirectYouTubeAction('save-songbook')}
                className="min-h-12 lg:min-h-10"
              >
                Save to Songbook
              </Button>
            </div>
          )}
        </form>

        {response ? (
          !isYouTubeConfigured || ytError?.code === 'VALIDATION_ERROR' ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="Online keyword search unavailable"
              description="Keyword search is not set up on this host yet. You can still paste any YouTube link directly above."
            />
          ) : ytError ? (
            <EmptyState
              variant="error"
              icon={<Tv className="h-5 w-5" />}
              title="YouTube search failed"
              description="Could not load online search results right now. Try again in a moment or paste any YouTube link directly above."
            />
          ) : youtubeCount === 0 ? (
            <p className="text-sm text-muted">
              No embeddable YouTube karaoke or instrumental videos matched this query.
            </p>
          ) : (
            <>
              {tier3Items.length > 0 && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-semibold text-ink">
                      Instrumental + Auto-Matched App Lyrics
                    </h3>
                    <Badge variant="sky" mono>
                      {tier3Items.length}
                    </Badge>
                  </div>
                  <ul className={gridClass}>
                    {tier3Items.map((item) => (
                      <SearchResultCard
                        key={`t3-${item.track.id}`}
                        item={item}
                        isClientMode={isClientMode}
                        isSongPlaying={isSongPlaying}
                        canFirstReserve={canFirstReserve}
                        savedSongCode={findSavedSongCode(item.track)}
                        onSaveToSongbook={(selected) => void handleSaveOnlineToSongbook(selected)}
                        onPlayNow={(selected) => void handlePlayNow(selected)}
                        onPlayNext={handlePlayNext}
                        onEnqueue={handleEnqueue}
                        onReserve={handleReserve}
                      />
                    ))}
                  </ul>
                </div>
              )}

              {tier4Items.length > 0 && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-semibold text-ink">
                      Karaoke Video Tracks
                    </h3>
                    <Badge variant="neutral" mono>
                      {tier4Items.length}
                    </Badge>
                  </div>
                  <ul className={gridClass}>
                    {tier4Items.map((item) => (
                      <SearchResultCard
                        key={`t4-${item.track.id}`}
                        item={item}
                        isClientMode={isClientMode}
                        isSongPlaying={isSongPlaying}
                        canFirstReserve={canFirstReserve}
                        savedSongCode={findSavedSongCode(item.track)}
                        onSaveToSongbook={(selected) => void handleSaveOnlineToSongbook(selected)}
                        onPlayNow={(selected) => void handlePlayNow(selected)}
                        onPlayNext={handlePlayNext}
                        onEnqueue={handleEnqueue}
                        onReserve={handleReserve}
                      />
                    ))}
                  </ul>
                </div>
              )}
            </>
          )
        ) : null}
      </section>
    </div>
  );
}
