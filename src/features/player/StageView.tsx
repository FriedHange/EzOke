import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  BookOpen,
  Check,
  FolderOpen,
  Palette,
  PenLine,
  Search,
  SkipForward,
  Tv,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { Button, MobileBottomSheet, Skeleton, useToastStore } from '@/components';
import { navigateTo } from '@/core/platform/appRoute';
import { isOnline as checkIsOnline, subscribeNetworkStatus } from '@/core/platform/networkStatus';
import { useThemeStore } from '@/core/theme/themeStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { useSessionStore } from '@/store/sessionStore';
import { isYouTubeSource } from '@/types/track';
import { HostDock } from './HostDock';
import { LyricsDisplay } from './LyricsDisplay';
import { MobileMoreSheet, MobileStageControls, type MobileActiveTab } from './MobileStageControls';
import { SongIntroOverlay } from './SongIntroOverlay';
import { StageBackground } from './StageBackground';
import { SyncOffsetControl } from './SyncOffsetControl';
import { VideokeScoreOverlay } from './VideokeScoreOverlay';
import { VideokeTopOsd } from './VideokeTopOsd';
import { useLyricSync } from './useLyricSync';

const KeypadSheet = lazy(() => import('./KeypadSheet').then((m) => ({ default: m.KeypadSheet })));

const SoloSongbookDrawer = lazy(() =>
  import('@/features/host/SoloSongbookDrawer').then((m) => ({ default: m.SoloSongbookDrawer })),
);
const HostRoomModal = lazy(() =>
  import('@/features/host/HostRoomModal').then((m) => ({ default: m.HostRoomModal })),
);
const ThemeCustomizerModal = lazy(() =>
  import('./ThemeCustomizerModal').then((m) => ({ default: m.ThemeCustomizerModal })),
);
const QueueDrawer = lazy(() =>
  import('@/features/queue/QueueDrawer').then((m) => ({ default: m.QueueDrawer })),
);
const LyricsSearchModal = lazy(() =>
  import('@/features/lyrics-editor/LyricsSearchModal').then((m) => ({
    default: m.LyricsSearchModal,
  })),
);
const SyncEditorModal = lazy(() =>
  import('@/features/lyrics-editor/SyncEditorModal').then((m) => ({ default: m.SyncEditorModal })),
);
const AudioFxPanel = lazy(() =>
  import('./AudioFxPanel').then((m) => ({ default: m.AudioFxPanel })),
);
const SettingsView = lazy(() =>
  import('@/features/settings/SettingsView').then((m) => ({ default: m.SettingsView })),
);

type StageOverlay =
  | 'songbook'
  | 'keypad'
  | 'more'
  | 'theme'
  | 'queue'
  | 'sync'
  | 'lyrics-search'
  | 'sync-editor'
  | 'audiofx'
  | 'room'
  | 'settings'
  | null;

const LRC_FILE_PATTERN = /\.(lrc|txt)$/i;
const MEDIA_FILE_PATTERN = /\.(mp3|wav|m4a|ogg|aac|flac|mp4|webm|mkv|mov|kar|mid|midi)$/i;

function isLrcFile(file: File): boolean {
  return LRC_FILE_PATTERN.test(file.name);
}

function isMediaFile(file: File): boolean {
  return (
    file.type.startsWith('audio/') ||
    file.type.startsWith('video/') ||
    MEDIA_FILE_PATTERN.test(file.name)
  );
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^.]+$/, '').toLowerCase();
}

export function StageView() {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const status = usePlayerStore((state) => state.status);
  const lyricsDoc = usePlayerStore((state) => state.lyricsDoc);
  const youtubeDisplayMode = usePlayerStore((state) => state.youtubeDisplayMode);
  const isEmbedBlocked = usePlayerStore((state) => state.isEmbedBlocked);
  const errorMessage = usePlayerStore((state) => state.errorMessage);
  const loadLocalFiles = usePlayerStore((state) => state.loadLocalFiles);
  const loadLrcFile = usePlayerStore((state) => state.loadLrcFile);
  const seekTo = usePlayerStore((state) => state.seekTo);
  const attachVideoContainer = usePlayerStore((state) => state.attachVideoContainer);
  const attachYouTubeContainer = usePlayerStore((state) => state.attachYouTubeContainer);

  const queueItems = useQueueStore((state) => state.items);
  const currentQueueId = useQueueStore((state) => state.currentQueueId);
  const advanceNext = useQueueStore((state) => state.advanceNext);

  const isHostActive = useSessionStore((state) => state.isHostActive);
  const roomId = useSessionStore((state) => state.roomId);
  const isRoomLocked = useSessionStore((state) => state.isRoomLocked);
  const guests = useSessionStore((state) => state.guests);
  const approvePendingGuest = useSessionStore((state) => state.approvePendingGuest);
  const denyPendingGuest = useSessionStore((state) => state.denyPendingGuest);

  const hydrateTheme = useThemeStore((state) => state.hydrate);
  const hydrateLibrary = useLibraryStore((state) => state.hydrate);
  const showToast = useToastStore((state) => state.showToast);

  const { activeLineIndex, activeWordIndex, instrumentalGap, syncNow } = useLyricSync();

  const stageRootRef = useRef<HTMLElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const youtubeContainerRef = useRef<HTMLDivElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [activeOverlay, setActiveOverlay] = useState<StageOverlay>(null);
  const [lyricsVisible, setLyricsVisible] = useState(true);
  const [isOnline, setIsOnline] = useState<boolean>(checkIsOnline);

  const isFullscreen = isNativeFullscreen || isFallbackFullscreen;
  const isLocalVideoTrack = activeTrack?.sourceType === 'local-video';
  const isYouTubeTrack = activeTrack ? isYouTubeSource(activeTrack.sourceType) : false;
  const mobileActiveTab: MobileActiveTab =
    activeOverlay === 'songbook' ||
    activeOverlay === 'keypad' ||
    activeOverlay === 'queue' ||
    activeOverlay === 'more'
      ? activeOverlay
      : null;

  const approvedGuests = guests.filter((g) => g.status === 'approved');
  const pendingGuests = guests.filter((g) => g.status === 'pending');

  const hasNextInQueue = (() => {
    if (queueItems.length === 0) return false;
    if (!currentQueueId) return true;
    const idx = queueItems.findIndex((item) => item.queueId === currentQueueId);
    return idx >= 0 ? idx + 1 < queueItems.length : true;
  })();

  useEffect(() => {
    void hydrateTheme();
    void hydrateLibrary();
  }, [hydrateTheme, hydrateLibrary]);

  useEffect(() => {
    return () => {
      const state = usePlayerStore.getState();
      if (state.activeTrack !== null || state.status !== 'idle') {
        state.reset();
      }
    };
  }, []);

  useEffect(() => {
    return subscribeNetworkStatus(setIsOnline);
  }, []);

  // Permanently mount YouTube container once and keep it mounted across all tabs/tracks.
  useEffect(() => {
    attachYouTubeContainer(youtubeContainerRef.current);
    return () => {
      attachYouTubeContainer(null);
    };
  }, [attachYouTubeContainer]);

  useEffect(() => {
    attachVideoContainer(isLocalVideoTrack ? videoContainerRef.current : null);
    return () => {
      attachVideoContainer(null);
    };
  }, [attachVideoContainer, isLocalVideoTrack, activeTrack?.id]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsNativeFullscreen(document.fullscreenElement === stageRootRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const root = stageRootRef.current;
    if (!root) {
      return;
    }

    if (document.fullscreenElement === root) {
      try {
        await document.exitFullscreen();
      } catch {
        setIsNativeFullscreen(false);
      }
      setIsFallbackFullscreen(false);
      return;
    }

    if (isFallbackFullscreen) {
      setIsFallbackFullscreen(false);
      return;
    }

    if (typeof root.requestFullscreen === 'function') {
      try {
        await root.requestFullscreen();
        return;
      } catch {
        // Fall back to CSS full-viewport Stage Mode when Fullscreen API is blocked
      }
    }

    setIsFallbackFullscreen(true);
  }, [isFallbackFullscreen]);

  useEffect(() => {
    const onToggleEvent = () => {
      void handleToggleFullscreen();
    };
    const onExitFullscreen = () => {
      if (document.fullscreenElement === stageRootRef.current) {
        void document.exitFullscreen().catch(() => {
          setIsNativeFullscreen(false);
        });
      }
      setIsFallbackFullscreen(false);
    };
    const onOpenAudioFx = () => setActiveOverlay('audiofx');
    const onCloseOverlay = () => setActiveOverlay(null);

    window.addEventListener('kf:toggle-stage-fullscreen', onToggleEvent);
    window.addEventListener('kf:exit-stage-fullscreen', onExitFullscreen);
    window.addEventListener('kf:open-audio-fx', onOpenAudioFx);
    window.addEventListener('kf:close-stage-overlay', onCloseOverlay);
    return () => {
      window.removeEventListener('kf:toggle-stage-fullscreen', onToggleEvent);
      window.removeEventListener('kf:exit-stage-fullscreen', onExitFullscreen);
      window.removeEventListener('kf:open-audio-fx', onOpenAudioFx);
      window.removeEventListener('kf:close-stage-overlay', onCloseOverlay);
    };
  }, [handleToggleFullscreen]);

  // Videoke quick-overlay shortcuts: F2 Songbook, F4 Queue
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (event.key === 'F2') {
        event.preventDefault();
        setActiveOverlay((prev) => (prev === 'songbook' ? null : 'songbook'));

      } else if (event.key === 'F4') {
        event.preventDefault();
        setActiveOverlay((prev) => (prev === 'queue' ? null : 'queue'));
      } else if (event.key === 'Escape' && isFallbackFullscreen && !activeOverlay) {
        setIsFallbackFullscreen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFallbackFullscreen, activeOverlay]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) {
      return;
    }

    const fileArray = Array.from(files);
    const mediaFiles = fileArray.filter(isMediaFile);
    const lrcFiles = fileArray.filter(isLrcFile);

    if (mediaFiles.length > 0) {
      const mediaFile = mediaFiles[0];
      const baseName = stripExtension(mediaFile.name);
      const pairedLrc =
        lrcFiles.find((file) => stripExtension(file.name) === baseName) ?? lrcFiles[0] ?? null;

      const loadedTrack = await loadLocalFiles(mediaFile, pairedLrc, {
        autoplay: false,
      });

      if (loadedTrack) {
        showToast({
          title: `Loaded ${loadedTrack.title}`,
          description: pairedLrc
            ? `Paired lyrics from ${pairedLrc.name}`
            : 'Ready to play on stage',
          variant: 'success',
        });
      } else {
        showToast({
          title: 'Could not load media file',
          description: 'Check that the audio or video format is supported by this browser.',
          variant: 'error',
        });
      }
      return;
    }

    if (lrcFiles.length > 0) {
      if (!activeTrack) {
        showToast({
          title: 'Load an audio or video file first',
          description: 'Select a media track together with the .lrc file or load the song first.',
          variant: 'warning',
        });
        return;
      }
      const doc = await loadLrcFile(lrcFiles[0]);
      if (doc) {
        showToast({
          title: `Loaded lyrics from ${lrcFiles[0].name}`,
          description: doc.isSynced
            ? `${doc.lines.length} synced lines ready`
            : 'Loaded as plain unsynced lyrics',
          variant: 'success',
        });
      }
    }
  };

  const handleMediaInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void handleFilesSelected(event.target.files);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void handleFilesSelected(event.dataTransfer.files);
  };

  const handleLineSelect = (timeMs: number) => {
    seekTo(timeMs);
    syncNow();
  };

  const ytHostClass = (() => {
    if (!isYouTubeTrack || youtubeDisplayMode === 'hidden') {
      return 'kf-yt-host-hidden';
    }
    if (youtubeDisplayMode === 'pip') {
      return 'kf-yt-host-pip';
    }
    return 'kf-yt-host-fullscreen';
  })();

  const hideBackground =
    isLocalVideoTrack || (isYouTubeTrack && youtubeDisplayMode === 'fullscreen');
  const suspendYouTubeBg = isYouTubeTrack && youtubeDisplayMode === 'fullscreen';
  useEffect(() => {
    if (lyricsDoc) {
      setLyricsVisible(true);
    }
  }, [lyricsDoc]);

  const hideCustomLyrics = isYouTubeTrack && youtubeDisplayMode === 'fullscreen';
  const nextPendingGuest = pendingGuests[0] ?? null;

  return (
    <section
      ref={stageRootRef}
      aria-label="Karaoke stage"
      data-theme="dark"
      data-stage-playing={status === 'playing' ? 'true' : undefined}
      data-stage-fullscreen={isFullscreen ? 'true' : undefined}
      data-stage-overlay={activeOverlay ? 'true' : undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={[
        'relative w-full h-full min-h-dvh overflow-hidden bg-canvas text-ink',
        isFallbackFullscreen ? 'fixed inset-0 z-50' : '',
        isDragging ? 'ring-2 ring-accent' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.mp4,.webm,.kar,.mid,.midi,.lrc"
        onChange={handleMediaInputChange}
        className="sr-only"
        aria-label="Select local audio, video, MIDI, or LRC files"
      />

      {/* z-0: Scenic Background + Local Video + Permanently Mounted #yt-player-host */}
      <StageBackground hidden={hideBackground} suspendYouTubeBg={suspendYouTubeBg} />

      {isLocalVideoTrack && (
        <div className="fixed inset-0 z-0 flex items-center justify-center bg-canvas">
          <div ref={videoContainerRef} className="w-full h-full" />
        </div>
      )}

      <div id="yt-player-host" ref={youtubeContainerRef} className={ytHostClass} />

      {/* z-10: Customizable Videoke Lyrics Overlay (Never shows "No lyrics loaded" card) */}
      <LyricsDisplay
        lyricsDoc={lyricsDoc}
        activeLineIndex={activeLineIndex}
        activeWordIndex={activeWordIndex}
        instrumentalGap={instrumentalGap}
        hidden={hideCustomLyrics || !lyricsVisible}
        onLineSelect={handleLineSelect}
      />

      {/* z-10: Idle Videoke Attract Overlay when no track is loaded */}
      {!activeTrack && (
        <div className="fixed inset-0 z-10 flex items-center justify-center px-4 pt-16 pb-24 md:pt-20 md:pb-32 pointer-events-none">
          {/* Mobile (< 768px): Decluttered Standby Card */}
          <div className="md:hidden pointer-events-auto w-full max-w-sm rounded-2xl border border-seam/80 bg-chrome/80 backdrop-blur-md p-6 text-center shadow-2xl flex flex-col items-center gap-4">
            <img
              src="/logos/ezoke-logo-wide.png"
              alt="EzOke"
              width={128}
              height={38}
              className="h-8 w-auto object-contain shrink-0"
            />
            <div>
              <h1 className="text-xl font-bold text-ink">Ready to Sing</h1>
              <p className="mt-1.5 text-sm text-muted">Pick a song or connect to a TV Host</p>
            </div>
            <div className="flex flex-col w-full gap-2.5">
              <Button
                variant="primary"
                fullWidth
                onClick={() => setActiveOverlay('songbook')}
                leftIcon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
              >
                Open Songbook
              </Button>
              <Button
                variant="secondary"
                fullWidth
                onClick={() => navigateTo('/join')}
                leftIcon={<Tv className="h-4 w-4 text-sky" aria-hidden="true" />}
              >
                Join a TV Host
              </Button>
            </div>
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="text-xs font-medium text-muted underline underline-offset-4 min-h-11 px-2 kf-control kf-pressable"
            >
              Import local -1 / .kar files
            </button>
          </div>

          {/* Desktop (>= 768px): Full Videoke Attract Card */}
          <div className="hidden md:flex pointer-events-auto w-full max-w-xl 2xl:max-w-2xl rounded-2xl border border-seam/80 bg-chrome/75 backdrop-blur-md p-8 text-center shadow-2xl flex-col items-center gap-4">
            <img
              src="/logos/ezoke-logo-wide.png"
              alt="EzOke"
              width={168}
              height={50}
              className="h-10 2xl:h-12 w-auto object-contain shrink-0"
            />
            <div className="kf-led-code rounded-lg px-4 py-2 text-lg font-bold">1 0 0 0 1</div>
            <div>
              <h1 className="text-2xl font-bold text-ink">Ready for the next song</h1>
              <p className="mt-1.5 text-sm text-muted max-w-md mx-auto">
                Open the Songbook to pick a track, search online karaoke, or scan the Room QR on
                your phone to reserve songs.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button
                variant="primary"
                onClick={() => setActiveOverlay('songbook')}
                leftIcon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
              >
                Open Songbook
              </Button>
              <Button
                variant="secondary"
                onClick={() => setActiveOverlay('theme')}
                leftIcon={<Palette className="h-4 w-4" aria-hidden="true" />}
              >
                Theme
              </Button>
              <Button
                variant="ghost"
                onClick={() => mediaInputRef.current?.click()}
                leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
              >
                Import file
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* z-20: Translucent Videoke Top OSD Bar */}
      <VideokeTopOsd
        roomId={isHostActive ? roomId : null}
        isRoomLocked={isRoomLocked}
        guestCount={approvedGuests.length}
        pendingCount={pendingGuests.length}
        isOnline={isOnline}
        onOpenRoom={() => setActiveOverlay('room')}
        onOpenQueue={() => setActiveOverlay('queue')}
      />

      {/* Non-intrusive Pending Guest Approval Pill */}
      {nextPendingGuest && (
        <div className="fixed inset-x-4 top-20 z-30 flex justify-end pointer-events-none">
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto rounded-xl border border-accent/50 bg-deck/95 px-3.5 py-2.5 shadow-xl flex flex-wrap items-center gap-3 max-w-md"
          >
            <div className="flex items-center gap-2 min-w-0">
              <UserCheck className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-medium text-ink truncate">
                {nextPendingGuest.nickname} wants to join
                {pendingGuests.length > 1 ? ` +${pendingGuests.length - 1}` : ''}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="primary"
                size="sm"
                onClick={() => approvePendingGuest(nextPendingGuest.clientId)}
                leftIcon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Approve
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => denyPendingGuest(nextPendingGuest.clientId)}
                leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Deny
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Error Recovery Floating Alert */}
      {errorMessage && (
        <div className="fixed inset-x-4 top-24 z-30 flex justify-center pointer-events-none">
          <div
            role="alert"
            className="pointer-events-auto max-w-xl w-full rounded-xl border border-crimson/50 bg-deck/95 px-4 py-3 text-sm text-crimson shadow-xl flex flex-wrap items-center justify-between gap-3"
          >
            <span>{errorMessage}</span>
            {isEmbedBlocked && hasNextInQueue && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void advanceNext()}
                leftIcon={<SkipForward className="h-4 w-4" aria-hidden="true" />}
              >
                Skip to next
              </Button>
            )}
          </div>
        </div>
      )}

      {/* z-30: Desktop Unified Host Dock + Mobile 1-Row Transport & 4-Tab Bar */}
      <HostDock
        isFullscreen={isFullscreen}
        keepVisible={activeOverlay !== null}
        queueCount={queueItems.length}
        isRoomActive={isHostActive}
        isRoomLocked={isRoomLocked}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onOpenSongbook={() => setActiveOverlay('songbook')}
        onOpenTheme={() => setActiveOverlay('theme')}
        onOpenQueue={() => setActiveOverlay('queue')}
        onOpenLyrics={() => setActiveOverlay('lyrics-search')}
        onOpenSync={() => setActiveOverlay('sync')}
        onOpenAudioFx={() => setActiveOverlay('audiofx')}
        onOpenRoom={() => setActiveOverlay('room')}
        onOpenSettings={() => setActiveOverlay('settings')}
      />

      <MobileStageControls
        activeTab={mobileActiveTab}
        isFullscreen={isFullscreen}
        keepVisible={activeOverlay !== null}
        lyricsVisible={lyricsVisible}
        queueCount={queueItems.length}
        onToggleLyrics={() => setLyricsVisible((prev) => !prev)}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onOpenSongbook={() => setActiveOverlay((prev) => (prev === 'songbook' ? null : 'songbook'))}
        onOpenKeypad={() => setActiveOverlay((prev) => (prev === 'keypad' ? null : 'keypad'))}
        onOpenQueue={() => setActiveOverlay((prev) => (prev === 'queue' ? null : 'queue'))}
        onOpenMore={() => setActiveOverlay((prev) => (prev === 'more' ? null : 'more'))}
      />

      {/* z-40: Lazy-Loaded On-Demand Overlays & Bottom Sheets */}
      {activeOverlay === 'songbook' && (
        <Suspense fallback={null}>
          <SoloSongbookDrawer
            open
            onClose={() => setActiveOverlay(null)}
            onPlayTrack={() => setActiveOverlay(null)}
          />
        </Suspense>
      )}

      {activeOverlay === 'keypad' && (
        <Suspense fallback={null}>
          <KeypadSheet
            open
            onClose={() => setActiveOverlay(null)}
            onOpenSongbook={() => setActiveOverlay('songbook')}
          />
        </Suspense>
      )}

      {activeOverlay === 'more' && (
        <MobileMoreSheet
          open
          onClose={() => setActiveOverlay(null)}
          onSelectTheme={() => setActiveOverlay('theme')}
          onSelectAudioFx={() => setActiveOverlay('audiofx')}
          onSelectSync={() => setActiveOverlay('sync')}
          onSelectImport={() => {
            setActiveOverlay(null);
            mediaInputRef.current?.click();
          }}
          onSelectSettings={() => setActiveOverlay('settings')}
        />
      )}

      {activeOverlay === 'theme' && (
        <Suspense fallback={null}>
          <ThemeCustomizerModal open onClose={() => setActiveOverlay(null)} />
        </Suspense>
      )}

      {activeOverlay === 'queue' && (
        <MobileBottomSheet
          open
          onClose={() => setActiveOverlay(null)}
          title="Reserved Queue"
          size="md"
        >
          <Suspense fallback={<Skeleton variant="row" count={4} />}>
            <QueueDrawer
              onTrackSelect={() => setActiveOverlay(null)}
              onJumpToLibrary={() => setActiveOverlay('songbook')}
              onJumpToYouTube={() => setActiveOverlay('songbook')}
            />
          </Suspense>
        </MobileBottomSheet>
      )}

      {activeOverlay === 'sync' && (
        <MobileBottomSheet
          open
          onClose={() => setActiveOverlay(null)}
          title="Lyric Sync & Tools"
          size="md"
        >
          <div className="flex flex-col gap-4">
            <SyncOffsetControl />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setActiveOverlay('lyrics-search')}
                leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
              >
                Find lyrics
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setActiveOverlay('sync-editor')}
                leftIcon={<PenLine className="h-4 w-4" aria-hidden="true" />}
              >
                Tap-to-Sync editor
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => mediaInputRef.current?.click()}
                leftIcon={<FolderOpen className="h-4 w-4" aria-hidden="true" />}
              >
                Load .lrc file
              </Button>
            </div>
          </div>
        </MobileBottomSheet>
      )}

      {activeOverlay === 'lyrics-search' && (
        <Suspense fallback={null}>
          <LyricsSearchModal open onClose={() => setActiveOverlay(null)} />
        </Suspense>
      )}

      {activeOverlay === 'sync-editor' && (
        <Suspense fallback={null}>
          <SyncEditorModal open onClose={() => setActiveOverlay(null)} />
        </Suspense>
      )}

      {activeOverlay === 'audiofx' && (
        <MobileBottomSheet
          open
          onClose={() => setActiveOverlay(null)}
          title="Audio FX & Mic Mixer"
          size="lg"
        >
          <Suspense fallback={<Skeleton variant="card" count={2} />}>
            <AudioFxPanel />
          </Suspense>
        </MobileBottomSheet>
      )}

      {activeOverlay === 'room' && (
        <Suspense fallback={null}>
          <HostRoomModal open onClose={() => setActiveOverlay(null)} />
        </Suspense>
      )}

      {activeOverlay === 'settings' && (
        <MobileBottomSheet
          open
          onClose={() => setActiveOverlay(null)}
          title="Console Settings"
          size="xl"
        >
          <Suspense fallback={<Skeleton variant="card" count={3} />}>
            <SettingsView />
          </Suspense>
        </MobileBottomSheet>
      )}

      <SongIntroOverlay />

      <VideokeScoreOverlay />
    </section>
  );
}
