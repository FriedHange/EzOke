import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Clock,
  Gamepad2,
  Globe,
  ListMusic,
  ListPlus,
  LogOut,
  Monitor,
  QrCode,
  Search,
  Tv,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Badge, Button, EmptyState, useToastStore } from '@/components';
import { getCurrentAppRoute, navigateTo } from '@/core/platform/appRoute';
import {
  loadClientSessionCookie,
  loadSavedNicknameCookie,
} from '@/core/platform/sessionCookies';
import { parseRoomJoinCredentials, type ParsedRoomCredentials } from '@/core/sync/qrJoinParser';
import {
  bundledTracksToCatalogSummaries,
  loadBundledYouTubeCatalog,
} from '@/core/storage/bundledCatalog';
import type { SyncTransportMode } from '@/core/sync/SessionSyncAdapter';
import { formatTimeMs } from '@/features/player/timeFormat';
import { QueueDrawer } from '@/features/queue/QueueDrawer';
import { UnifiedSearchPanel } from '@/features/search/UnifiedSearchPanel';
import { useSessionStore } from '@/store/sessionStore';
import type { TrackSummary } from '@/types/sync';
import { hasDisplayableSongCode, isYouTubeSource, type Track } from '@/types/track';
import { QrScannerModal } from './QrScannerModal';
import { VirtualRemotePad } from './VirtualRemotePad';

export type ClientTab = 'songbook' | 'search' | 'queue' | 'remote';

export interface ClientRemoteViewProps {
  initialRoomId?: string;
  initialJoinSecret?: string;
}

function toTrackSummary(track: Track | TrackSummary): TrackSummary {
  return {
    id: track.id,
    songCode: track.songCode,
    title: track.title,
    artist: track.artist,
    durationMs: track.durationMs,
    sourceType: track.sourceType,
    ...(track.thumbnailUrl ? { thumbnailUrl: track.thumbnailUrl } : {}),
    ...(track.youtubeVideoId ? { youtubeVideoId: track.youtubeVideoId } : {}),
    ...(track.remoteAudioUrl ? { remoteAudioUrl: track.remoteAudioUrl } : {}),
    ...(track.remoteProvider ? { remoteProvider: track.remoteProvider } : {}),
  };
}

function CatalogSourceBadge({ sourceType }: { sourceType: TrackSummary['sourceType'] }) {
  if (isYouTubeSource(sourceType)) {
    return (
      <Badge variant="sky" icon={<Tv className="h-3 w-3" aria-hidden="true" />}>
        'YouTube'
      </Badge>
    );
  }
  if (sourceType === 'local-midi-kar') {
    return <Badge variant="emerald">MIDI</Badge>;
  }
  if (sourceType === 'local-video') {
    return <Badge variant="neutral">Video</Badge>;
  }
  return <Badge variant="emerald">-1</Badge>;
}

export function ClientRemoteView({ initialRoomId, initialJoinSecret }: ClientRemoteViewProps) {
  const initialRoute = useMemo(() => getCurrentAppRoute(), []);
  const resolvedRoomFromRoute =
    initialRoomId ?? (initialRoute.mode === 'join' ? initialRoute.roomId : undefined) ?? '';
  const resolvedSecretFromRoute =
    initialJoinSecret ?? (initialRoute.mode === 'join' ? initialRoute.joinSecret : undefined) ?? '';

  const transportMode = useSessionStore((state) => state.transportMode);
  const clientId = useSessionStore((state) => state.clientId);
  const clientStatus = useSessionStore((state) => state.clientStatus);
  const clientError = useSessionStore((state) => state.clientError);
  const clientRole = useSessionStore((state) => state.clientRole);
  const clientRoomId = useSessionStore((state) => state.clientRoomId);
  const remoteSnapshot = useSessionStore((state) => state.remoteSnapshot);
  const remoteCatalog = useSessionStore((state) => state.remoteCatalog);

  const joinRoom = useSessionStore((state) => state.joinRoom);
  const leaveRoom = useSessionStore((state) => state.leaveRoom);
  const sendReserveSong = useSessionStore((state) => state.sendReserveSong);
  const sendCancelReservation = useSessionStore((state) => state.sendCancelReservation);
  const sendRemoteCommand = useSessionStore((state) => state.sendRemoteCommand);

  const showToast = useToastStore((state) => state.showToast);

  const savedCookieSession = useMemo(() => loadClientSessionCookie(), []);
  const savedNickname = useMemo(() => loadSavedNicknameCookie(), []);
  const [roomInput, setRoomInput] = useState(
    resolvedRoomFromRoute || savedCookieSession?.roomId || '',
  );
  const [pinInput, setPinInput] = useState(savedCookieSession?.joinPin ?? '');
  const [scannedSecret, setScannedSecret] = useState(
    resolvedSecretFromRoute || savedCookieSession?.joinSecret || '',
  );
  const [nicknameInput, setNicknameInput] = useState(
    savedCookieSession?.nickname || savedNickname || 'Guest',
  );
  const [joinMode, setJoinMode] = useState<SyncTransportMode>(() =>
    savedCookieSession?.mode ??
    (typeof navigator !== 'undefined' && navigator.onLine === false ? 'lan' : transportMode),
  );
  const [lanUrlInput, setLanUrlInput] = useState(savedCookieSession?.lanUrl ?? '');
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ClientTab>('songbook');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [onlineInitialQuery, setOnlineInitialQuery] = useState('');
  const [onlineAutoSearch, setOnlineAutoSearch] = useState(false);
  const [prevCatalogQuery, setPrevCatalogQuery] = useState('');
  const [visibleCatalogCount, setVisibleCatalogCount] = useState(60);
  const [bundledCatalog, setBundledCatalog] = useState<TrackSummary[]>([]);

  if (catalogQuery !== prevCatalogQuery) {
    setPrevCatalogQuery(catalogQuery);
    setVisibleCatalogCount(60);
  }

  const autoJoinedRef = useRef(false);

  // Zero-friction QR join when ?room=<id>&t=<joinSecret> is present, or auto-login from saved cookie
  useEffect(() => {
    if (autoJoinedRef.current || clientStatus !== 'idle') {
      return;
    }
    if (resolvedRoomFromRoute && resolvedSecretFromRoute) {
      autoJoinedRef.current = true;
      void joinRoom({
        roomId: resolvedRoomFromRoute,
        nickname: savedNickname || 'Guest',
        joinSecret: resolvedSecretFromRoute,
        mode: joinMode,
      });
      return;
    }
    if (
      !resolvedRoomFromRoute &&
      savedCookieSession &&
      (savedCookieSession.joinSecret || savedCookieSession.joinPin)
    ) {
      autoJoinedRef.current = true;
      void joinRoom({
        roomId: savedCookieSession.roomId,
        nickname: savedCookieSession.nickname || 'Guest',
        ...(savedCookieSession.joinSecret ? { joinSecret: savedCookieSession.joinSecret } : {}),
        ...(savedCookieSession.joinPin ? { joinPin: savedCookieSession.joinPin } : {}),
        mode: savedCookieSession.mode,
        ...(savedCookieSession.lanUrl ? { lanUrl: savedCookieSession.lanUrl } : {}),
      });
    }
  }, [
    resolvedRoomFromRoute,
    resolvedSecretFromRoute,
    savedCookieSession,
    savedNickname,
    clientStatus,
    joinRoom,
    joinMode,
  ]);

  useEffect(() => {
    if (clientStatus !== 'approved') {
      return;
    }
    let cancelled = false;
    void loadBundledYouTubeCatalog().then((loaded) => {
      if (!cancelled && loaded && loaded.tracks.length > 0) {
        setBundledCatalog(bundledTracksToCatalogSummaries(loaded.tracks));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [clientStatus]);

  const mergedCatalog = useMemo(() => {
    if (bundledCatalog.length === 0) {
      return remoteCatalog;
    }
    const merged: TrackSummary[] = [...remoteCatalog];
    const seenIds = new Set(remoteCatalog.map((item) => item.id));
    const seenCodes = new Set(remoteCatalog.map((item) => item.songCode));
    for (const item of bundledCatalog) {
      if (seenIds.has(item.id) || seenCodes.has(item.songCode)) {
        continue;
      }
      merged.push(item);
    }
    return merged;
  }, [remoteCatalog, bundledCatalog]);

  const filteredCatalog = useMemo(() => {
    const trimmed = catalogQuery.trim().toLowerCase();
    if (!trimmed) {
      return mergedCatalog;
    }
    return mergedCatalog.filter((item) => {
      const haystack =
        `${item.songCode} ${item.title} ${item.artist} ${item.youtubeVideoId ?? ''}`.toLowerCase();
      return haystack.includes(trimmed);
    });
  }, [mergedCatalog, catalogQuery]);

  const visibleCatalog = useMemo(
    () => filteredCatalog.slice(0, visibleCatalogCount),
    [filteredCatalog, visibleCatalogCount],
  );

  const applyScannedCredentials = (creds: ParsedRoomCredentials, autoJoin = true) => {
    setRoomInput(creds.roomId);
    if (creds.joinSecret) {
      setScannedSecret(creds.joinSecret);
    } else {
      setScannedSecret('');
    }
    if (creds.joinPin) {
      setPinInput(creds.joinPin);
    }
    if (creds.mode) {
      setJoinMode(creds.mode);
    }
    if (creds.lanUrl) {
      setLanUrlInput(creds.lanUrl);
    }
    showToast({
      title: `Room ${creds.roomId} scanned`,
      description: creds.joinSecret
        ? 'Credentials extracted from QR — connecting...'
        : 'Room ID extracted from QR.',
      variant: 'success',
      durationMs: 2500,
    });
    if (autoJoin && (creds.joinSecret || creds.joinPin)) {
      const targetMode = creds.mode ?? joinMode;
      void joinRoom({
        roomId: creds.roomId,
        nickname: nicknameInput.trim() || 'Guest',
        ...(creds.joinSecret ? { joinSecret: creds.joinSecret } : {}),
        ...(creds.joinPin ? { joinPin: creds.joinPin } : {}),
        mode: targetMode,
        ...(targetMode === 'lan' && (creds.lanUrl || lanUrlInput.trim())
          ? { lanUrl: creds.lanUrl || lanUrlInput.trim() }
          : {}),
      });
    }
  };

  const handleManualJoin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanRoom = roomInput.trim().toUpperCase();
    if (!cleanRoom) {
      return;
    }
    const activeSecret =
      (resolvedSecretFromRoute && cleanRoom === resolvedRoomFromRoute
        ? resolvedSecretFromRoute
        : scannedSecret) || '';
    void joinRoom({
      roomId: cleanRoom,
      nickname: nicknameInput.trim() || 'Guest',
      ...(activeSecret && !pinInput.trim()
        ? { joinSecret: activeSecret }
        : { joinPin: pinInput.trim() }),
      mode: joinMode,
      ...(joinMode === 'lan' && lanUrlInput.trim() ? { lanUrl: lanUrlInput.trim() } : {}),
    });
  };

  const handleReserve = async (
    track: Track | TrackSummary,
    priority: 'normal' | 'first' = 'normal',
  ) => {
    const summary = toTrackSummary(track);
    const sent = await sendReserveSong(summary, priority);
    if (!sent) {
      showToast({
        title: 'Could not send reservation',
        description: 'Check your room connection and try again.',
        variant: 'error',
      });
    }
  };

  // Join Gate (Idle / Connecting / Pending / Rejected / Error)
  if (clientStatus !== 'approved') {
    const isPending = clientStatus === 'pending';
    const isConnecting = clientStatus === 'connecting';

    return (
      <div className="min-h-dvh w-full bg-canvas text-ink flex flex-col justify-between p-4 sm:p-6 lg:px-8 kf-safe-top kf-safe-bottom overflow-x-hidden">
        <header className="w-full max-w-[min(94vw,80rem)] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logos/ezoke-icon.png"
              alt="EzOke"
              width={40}
              height={40}
              className="sm:hidden h-10 w-10 rounded-xl shrink-0 object-contain"
            />
            <img
              src="/logos/ezoke-logo-wide.png"
              alt="EzOke"
              width={136}
              height={40}
              className="hidden sm:block h-9 lg:h-10 w-auto shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="sm:hidden text-base font-semibold text-ink truncate">EzOke</p>
              <p className="text-xs sm:text-sm text-muted truncate">Mobile Songbook &amp; Remote</p>
            </div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigateTo('/host')}
            leftIcon={<Monitor className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12 lg:min-h-10 shrink-0"
          >
            Host TV
          </Button>
        </header>

        <main className="w-full max-w-[min(94vw,76rem)] mx-auto my-auto py-5 sm:py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-12 items-center">
            <aside className="hidden lg:flex lg:col-span-5 xl:col-span-6 flex-col gap-5 pr-4">
              <div className="inline-flex items-center gap-2 self-start rounded-full border border-accent/35 bg-amber-tint px-3 py-1 text-xs font-semibold text-accent-hover">
                Phone Remote &amp; Songbook
              </div>
              <h2 className="text-3xl xl:text-4xl 2xl:text-5xl font-extrabold tracking-tight text-ink leading-tight text-balance">
                Browse the songbook on your phone. Let the TV run the stage.
              </h2>
              <p className="text-sm xl:text-base text-muted leading-relaxed max-w-[48ch]">
                Connect once to queue tracks from the 2,200+ videoke songbook, search YouTube backing
                tracks, and nudge lyric timing live from any seat in the room.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 max-w-xl">
                <div className="rounded-xl border border-seam bg-chrome/70 p-4">
                  <p className="text-sm font-semibold text-ink">Zero audio echo</p>
                  <p className="mt-1 text-xs text-muted">
                    Phones stay silent while backing tracks and lyrics play smoothly on the Host screen.
                  </p>
                </div>
                <div className="rounded-xl border border-seam bg-chrome/70 p-4">
                  <p className="text-sm font-semibold text-ink">Cloud + Offline LAN</p>
                  <p className="mt-1 text-xs text-muted">
                    Works over internet via Supabase Realtime or offline local Wi-Fi relay.
                  </p>
                </div>
              </div>
            </aside>

            <div className="lg:col-span-7 xl:col-span-6 w-full max-w-md lg:max-w-lg mx-auto lg:ml-auto lg:mr-0">
              {isPending ? (
                <div className="rounded-2xl border border-seam bg-deck p-6 text-center flex flex-col items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-accent/40 bg-amber-tint text-accent">
                    <Clock className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div>
                    <h1 className="text-lg font-semibold text-ink">Waiting for Host approval...</h1>
                    <p className="mt-1.5 text-sm text-muted">
                      The Host can tap Approve on the TV screen to let you into room{' '}
                      <span className="font-mono font-semibold text-ink">
                        {clientRoomId || roomInput}
                      </span>
                      .
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="lg"
                    fullWidth
                    onClick={() => void leaveRoom()}
                    className="min-h-12"
                  >
                    Cancel request
                  </Button>
                </div>
              ) : (
                <form
                  onSubmit={handleManualJoin}
                  className="rounded-2xl border border-seam bg-deck p-5 sm:p-6 flex flex-col gap-4 shadow-xl"
                >
                  <div className="flex flex-col gap-3">
                    <div>
                      <h1 className="text-xl sm:text-2xl font-semibold text-ink">Join party room</h1>
                      <p className="mt-1 text-sm text-muted">
                        Scan the Host TV QR code to auto-fill credentials, or enter the Room ID and PIN manually.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      fullWidth
                      onClick={() => setQrScannerOpen(true)}
                      leftIcon={<QrCode className="h-4 w-4 text-accent" aria-hidden="true" />}
                      className="min-h-12"
                    >
                      Scan Room QR
                    </Button>
                  </div>

                  {clientError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-crimson/40 bg-crimson-tint/40 p-3 flex items-start gap-2.5 text-sm text-ink"
                    >
                      <AlertCircle
                        className="h-4 w-4 text-crimson shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{clientError}</span>
                    </div>
                  )}

                  <div
                    className={
                      !resolvedSecretFromRoute && !scannedSecret
                        ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                        : 'flex flex-col gap-3'
                    }
                  >
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="kf-join-room-id" className="text-xs font-medium text-muted">
                        Room ID
                      </label>
                      <input
                        id="kf-join-room-id"
                        type="text"
                        value={roomInput}
                        onChange={(event) => {
                          const raw = event.target.value;
                          if (raw.includes('http') || raw.includes('room=') || raw.includes('/join')) {
                            const parsed = parseRoomJoinCredentials(raw);
                            if (parsed) {
                              applyScannedCredentials(parsed, false);
                              return;
                            }
                          }
                          setRoomInput(raw.toUpperCase().slice(0, 8));
                        }}
                        placeholder="K7M9P2X4"
                        required
                        className="w-full min-h-12 rounded-xl border border-seam bg-chrome px-3.5 py-2.5 text-base font-mono tracking-wider text-ink placeholder:text-muted focus:border-accent"
                      />
                    </div>

                    {!resolvedSecretFromRoute && !scannedSecret && (
                      <div className="flex flex-col gap-1.5">
                        <label htmlFor="kf-join-pin" className="text-xs font-medium text-muted">
                          4-digit PIN
                        </label>
                        <input
                          id="kf-join-pin"
                          type="text"
                          inputMode="numeric"
                          value={pinInput}
                          onChange={(event) =>
                            setPinInput(event.target.value.replace(/\D/g, '').slice(0, 4))
                          }
                          placeholder="1234"
                          maxLength={4}
                          required
                          className="w-full min-h-12 rounded-xl border border-seam bg-chrome px-3.5 py-2.5 text-base font-mono tracking-widest text-ink placeholder:text-muted focus:border-accent"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="kf-join-nickname" className="text-xs font-medium text-muted">
                      Your nickname
                    </label>
                    <input
                      id="kf-join-nickname"
                      type="text"
                      value={nicknameInput}
                      onChange={(event) => setNicknameInput(event.target.value)}
                      placeholder="Guest"
                      maxLength={24}
                      required
                      className="w-full min-h-12 rounded-xl border border-seam bg-chrome px-3.5 py-2.5 text-base text-ink placeholder:text-muted focus:border-accent"
                    />
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted">Connection mode</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={joinMode === 'online'}
                        onClick={() => setJoinMode('online')}
                        className={[
                          'min-h-12 rounded-xl border px-3 text-sm font-medium flex items-center justify-center gap-2 kf-control kf-pressable',
                          joinMode === 'online'
                            ? 'bg-accent text-accent-ink border-transparent'
                            : 'bg-chrome text-muted border-seam',
                        ].join(' ')}
                      >
                        <Wifi className="h-4 w-4" aria-hidden="true" />
                        <span>Online Cloud</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={joinMode === 'lan'}
                        onClick={() => setJoinMode('lan')}
                        className={[
                          'min-h-12 rounded-xl border px-3 text-sm font-medium flex items-center justify-center gap-2 kf-control kf-pressable',
                          joinMode === 'lan'
                            ? 'bg-accent text-accent-ink border-transparent'
                            : 'bg-chrome text-muted border-seam',
                        ].join(' ')}
                      >
                        <WifiOff className="h-4 w-4" aria-hidden="true" />
                        <span>Offline LAN</span>
                      </button>
                    </div>
                  </div>

                  {joinMode === 'lan' && (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="kf-join-lan-url" className="text-xs font-medium text-muted">
                        Local Wi-Fi Server URL
                      </label>
                      <input
                        id="kf-join-lan-url"
                        type="url"
                        value={lanUrlInput}
                        onChange={(event) => setLanUrlInput(event.target.value)}
                        placeholder="ws://192.168.1.50:8787"
                        className="w-full min-h-12 rounded-xl border border-seam bg-chrome px-3.5 py-2.5 text-base text-ink placeholder:text-muted focus:border-accent"
                      />
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    loading={isConnecting}
                    disabled={isConnecting || !roomInput.trim()}
                    className="min-h-12 mt-1"
                  >
                    {isConnecting ? 'Connecting...' : 'Join party room'}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </main>

        <QrScannerModal
          open={qrScannerOpen}
          onClose={() => setQrScannerOpen(false)}
          onCredentialsDetected={(creds) => applyScannedCredentials(creds, true)}
        />

        <footer className="w-full max-w-[min(94vw,80rem)] mx-auto text-center">
          <button
            type="button"
            onClick={() => navigateTo('/host')}
            className="inline-flex min-h-12 items-center justify-center px-4 text-sm font-medium text-muted kf-control kf-hover-surface rounded-lg"
          >
            Open Host TV Stage
          </button>
        </footer>
      </div>
    );
  }

  // Connected Client Shell (4-Tab Mobile Songbook & Remote)
  const queueItems = remoteSnapshot?.queue ?? [];
  const nowPlaying = remoteSnapshot?.nowPlaying ?? null;
  const currentQueueId =
    queueItems.find((item) => item.track.id === nowPlaying?.id)?.queueId ?? null;
  const activeQueueEntry = queueItems.find((item) => item.queueId === currentQueueId);

  return (
    <div className="h-dvh w-full overflow-hidden bg-canvas text-ink flex flex-col">
      {/* Persistent "On TV Now" Mini Header */}
      <header className="shrink-0 bg-chrome border-b border-seam px-3.5 sm:px-5 py-2.5 kf-safe-top">
        <div className="max-w-[min(96vw,108rem)] mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 lg:gap-4">
          <div className="flex items-center justify-between gap-2 min-w-0 lg:shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/logos/ezoke-monogram.png"
                alt="EzOke"
                width={36}
                height={20}
                className="h-5 w-auto shrink-0 object-contain"
              />
              <Badge variant={transportMode === 'online' ? 'sky' : 'emerald'}>
                {transportMode === 'online' ? 'Online' : 'LAN'}
              </Badge>
              <span className="font-mono text-xs font-semibold text-ink truncate">
                {clientRoomId}
              </span>
              <Badge variant={clientRole === 'cohost' ? 'accent' : 'neutral'}>
                {clientRole === 'cohost' ? 'Co-Host' : 'Guest'}
              </Badge>
            </div>

            <div className="flex lg:hidden items-center gap-1.5 shrink-0">
              <Badge mono>{queueItems.length}</Badge>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void leaveRoom()}
                leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
                aria-label="Leave room"
                className="min-h-11 px-2.5 text-xs"
              >
                Leave
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-seam bg-deck px-3 py-2 flex items-center justify-between gap-2 min-w-0 lg:flex-1 lg:max-w-xl">
            <div className="min-w-0">
              <p className="text-xs font-medium text-accent">On TV Now</p>
              <p className="text-sm font-semibold text-ink truncate">
                {nowPlaying ? `${nowPlaying.title} — ${nowPlaying.artist}` : 'Stage idle'}
              </p>
            </div>
            {activeQueueEntry?.addedBy && (
              <Badge variant="neutral" className="shrink-0">
                {activeQueueEntry.addedBy}
              </Badge>
            )}
          </div>

          <div className="hidden lg:flex items-center gap-2 shrink-0">
            <Badge mono>Queue: {queueItems.length}</Badge>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void leaveRoom()}
              leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
              aria-label="Leave room desktop"
              className="min-h-10 px-3 text-xs"
            >
              Leave
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Main Scrollable Tab Body */}
        <main className="order-1 lg:order-2 flex-1 min-h-0 overflow-y-auto overflow-x-hidden kf-scroll-contain p-3.5 sm:p-5 lg:p-6 xl:p-8">
          {activeTab === 'songbook' && (
            <div className="max-w-[min(96vw,96rem)] mx-auto flex flex-col gap-3.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={catalogQuery}
                onChange={(event) => setCatalogQuery(event.target.value)}
                placeholder="Search 5-digit code, song, or artist"
                aria-label="Search host songbook"
                className="w-full min-h-12 rounded-xl border border-seam bg-deck pl-10 pr-10 py-2.5 text-base text-ink placeholder:text-muted focus:border-accent"
              />
              {catalogQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCatalogQuery('')}
                  aria-label="Clear songbook search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-muted kf-control"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {mergedCatalog.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="h-6 w-6" />}
                title="Host songbook is empty"
                description="Use Online Search to find non-YouTube backing audio or YouTube tracks."
                action={
                  <Button
                    variant="primary"
                    className="min-h-12"
                    onClick={() => setActiveTab('search')}
                  >
                    Open Online Search
                  </Button>
                }
              />
            ) : filteredCatalog.length === 0 ? (
              <EmptyState
                icon={<Search className="h-6 w-6" />}
                title="No songbook matches"
                description="Try another 5-digit code or switch to Online Search."
                action={
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    onClick={() => {
                      const trimmed = catalogQuery.trim();
                      setOnlineInitialQuery(trimmed);
                      setOnlineAutoSearch(trimmed.length > 0);
                      setActiveTab('search');
                    }}
                  >
                    Search online
                  </Button>
                }
              />
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-muted kf-tabular">
                  Showing {visibleCatalog.length} of {filteredCatalog.length} songs
                </p>
                <ul
                  aria-label="Host songbook"
                  className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 min-[1920px]:grid-cols-4 gap-3"
                >
                  {visibleCatalog.map((track) => (
                    <li
                      key={track.id}
                      className="rounded-xl border border-seam bg-deck p-3.5 flex flex-col gap-2.5 min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        {hasDisplayableSongCode(track.songCode) ? (
                          <span className="kf-led-code px-2 py-1 text-xs shrink-0">
                            {track.songCode}
                          </span>
                        ) : (
                          <span />
                        )}
                        <CatalogSourceBadge sourceType={track.sourceType} />
                      </div>

                      <div className="min-w-0">
                        <p className="text-sm sm:text-base font-semibold text-ink leading-snug line-clamp-2 break-words">
                          {track.title}
                        </p>
                        <p className="mt-0.5 text-xs text-muted truncate">{track.artist}</p>
                      </div>

                      <div className="mt-auto pt-2 border-t border-seam/60 flex items-center justify-between gap-2">
                        <span className="kf-tabular text-xs text-muted">
                          {track.durationMs > 0 ? formatTimeMs(track.durationMs) : '--:--'}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {clientRole === 'cohost' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleReserve(track, 'first')}
                              className="min-h-11 lg:min-h-9 px-3"
                              aria-label={`First reserve ${track.title}`}
                            >
                              1st
                            </Button>
                          )}
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => void handleReserve(track, 'normal')}
                            leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
                            className="min-h-11 lg:min-h-9 px-4"
                            aria-label={`Reserve ${track.title}`}
                          >
                            Reserve
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                {filteredCatalog.length > visibleCatalog.length && (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => setVisibleCatalogCount((prev) => prev + 60)}
                    className="min-h-12 w-full"
                  >
                    Load more songs · {filteredCatalog.length - visibleCatalog.length} more
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'search' && (
          <div className="max-w-[min(96vw,90rem)] mx-auto">
            <UnifiedSearchPanel
              compact
              hideTier1
              showSingerInput={false}
              localTracksOverride={[]}
              canFirstReserve={clientRole === 'cohost'}
              initialQuery={onlineInitialQuery}
              autoSearch={onlineAutoSearch}
              onReserveTrack={(track, priority) => void handleReserve(track, priority)}
              onJumpToLibrary={() => setActiveTab('songbook')}
            />
          </div>
        )}

        {activeTab === 'queue' && (
          <div className="max-w-[min(96vw,72rem)] mx-auto h-full">
            <QueueDrawer
              itemsOverride={queueItems}
              currentQueueIdOverride={currentQueueId}
              clientId={clientId}
              canManageAll={clientRole === 'cohost'}
              onCancelItem={(queueId) => void sendCancelReservation(queueId)}
              onJumpToLibrary={() => setActiveTab('songbook')}
              onJumpToYouTube={() => setActiveTab('search')}
            />
          </div>
        )}

        {activeTab === 'remote' && (
          <div className="max-w-md lg:max-w-xl mx-auto">
            <VirtualRemotePad
              role={clientRole}
              allowGuestRemoteControls={remoteSnapshot?.security.allowGuestRemoteControls ?? false}
              catalogLookup={(code) => {
                const normalized = code.trim();
                return mergedCatalog.find((item) => item.songCode?.trim() === normalized);
              }}
              onReserveCode={(track, priority) => handleReserve(track, priority)}
              onCommand={(command, value) => void sendRemoteCommand(command, value)}
              statusSnapshot={
                remoteSnapshot
                  ? {
                      isPlaying: remoteSnapshot.playbackStatus === 'playing',
                      keyShift: remoteSnapshot.keyShift,
                      syncOffsetMs: remoteSnapshot.syncOffsetMs,
                    }
                  : undefined
              }
            />
          </div>
        )}
      </main>

      {/* Responsive Navigation: Bottom bar on mobile, left sidebar on lg+ */}
      <nav
        aria-label="Client songbook navigation"
        className="order-2 lg:order-1 shrink-0 flex lg:flex-col bg-chrome border-t lg:border-t-0 lg:border-r border-seam kf-safe-bottom lg:w-60 xl:w-64 lg:p-3 lg:gap-1.5"
      >
        <button
          type="button"
          onClick={() => setActiveTab('songbook')}
          aria-current={activeTab === 'songbook' ? 'page' : undefined}
          className={[
            'flex-1 lg:flex-none min-h-14 lg:min-h-11 flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 lg:px-3.5 lg:rounded-xl text-xs lg:text-sm font-medium kf-control kf-pressable',
            activeTab === 'songbook'
              ? 'text-accent lg:bg-amber-tint/50 lg:border lg:border-accent/40'
              : 'text-muted lg:hover:bg-deck',
          ].join(' ')}
        >
          <BookOpen className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Songbook</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const trimmed = catalogQuery.trim();
            const noResults =
              activeTab === 'songbook' && filteredCatalog.length === 0 && trimmed.length > 0;
            setOnlineInitialQuery(noResults ? trimmed : '');
            setOnlineAutoSearch(noResults);
            setActiveTab('search');
          }}
          aria-current={activeTab === 'search' ? 'page' : undefined}
          className={[
            'flex-1 lg:flex-none min-h-14 lg:min-h-11 flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 lg:px-3.5 lg:rounded-xl text-xs lg:text-sm font-medium kf-control kf-pressable',
            activeTab === 'search'
              ? 'text-accent lg:bg-amber-tint/50 lg:border lg:border-accent/40'
              : 'text-muted lg:hover:bg-deck',
          ].join(' ')}
        >
          <Globe className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          aria-current={activeTab === 'queue' ? 'page' : undefined}
          className={[
            'flex-1 lg:flex-none min-h-14 lg:min-h-11 flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 lg:px-3.5 lg:rounded-xl text-xs lg:text-sm font-medium kf-control kf-pressable',
            activeTab === 'queue'
              ? 'text-accent lg:bg-amber-tint/50 lg:border lg:border-accent/40'
              : 'text-muted lg:hover:bg-deck',
          ].join(' ')}
        >
          <ListMusic className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Queue · {queueItems.length}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('remote')}
          aria-current={activeTab === 'remote' ? 'page' : undefined}
          className={[
            'flex-1 lg:flex-none min-h-14 lg:min-h-11 flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 lg:px-3.5 lg:rounded-xl text-xs lg:text-sm font-medium kf-control kf-pressable',
            activeTab === 'remote'
              ? 'text-accent lg:bg-amber-tint/50 lg:border lg:border-accent/40'
              : 'text-muted lg:hover:bg-deck',
          ].join(' ')}
        >
          <Gamepad2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Remote</span>
        </button>
      </nav>
      </div>
    </div>
  );
}
