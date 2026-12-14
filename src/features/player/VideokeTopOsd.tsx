import { Lock, QrCode, Tv, User, WifiOff } from 'lucide-react';
import { Badge } from '@/components';
import { navigateTo } from '@/core/platform/appRoute';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { hasDisplayableSongCode, type MediaSourceType } from '@/types/track';
import { getDisplaySongMeta } from './displayMeta';

export interface VideokeTopOsdProps {
  roomId?: string | null;
  isRoomLocked?: boolean;
  guestCount?: number;
  pendingCount?: number;
  isOnline?: boolean;
  onOpenRoom: () => void;
  onOpenQueue: () => void;
}

function formatLedCode(songCode?: string): string {
  if (!songCode || songCode.trim().length === 0) {
    return '- - - - -';
  }
  return songCode.trim().split('').join(' ');
}

function sourceBadgeMeta(sourceType: MediaSourceType): {
  label: string;
  variant: 'emerald' | 'accent' | 'sky';
} {
  switch (sourceType) {
    case 'local-midi-kar':
      return { label: '.kar MIDI', variant: 'emerald' };
    case 'remote-audio':
      return { label: 'Remote -1', variant: 'emerald' };
    case 'local-video':
      return { label: 'Local Video', variant: 'accent' };
    case 'youtube-pip':
      return { label: 'YT PiP', variant: 'sky' };
    case 'youtube-video':
      return { label: 'YT Video', variant: 'sky' };
    default:
      return { label: '-1 Audio', variant: 'emerald' };
  }
}

export function VideokeTopOsd({
  roomId = null,
  isRoomLocked = false,
  guestCount = 0,
  pendingCount = 0,
  isOnline = true,
  onOpenRoom,
  onOpenQueue,
}: VideokeTopOsdProps) {
  const activeTrack = usePlayerStore((state) => state.activeTrack);
  const queueItems = useQueueStore((state) => state.items);
  const currentQueueId = useQueueStore((state) => state.currentQueueId);

  const currentIdx = currentQueueId
    ? queueItems.findIndex((item) => item.queueId === currentQueueId)
    : -1;
  const currentQueueItem = currentIdx >= 0 ? queueItems[currentIdx] : null;
  const upcomingItems = currentIdx >= 0 ? queueItems.slice(currentIdx + 1) : queueItems;
  const nextItem = upcomingItems[0] ?? null;
  const mobileExtraCount = Math.max(0, upcomingItems.length - 1);
  const reservedStrip = upcomingItems.slice(0, 8);
  const desktopOverflowCount = Math.max(0, upcomingItems.length - reservedStrip.length);

  const sourceMeta = activeTrack ? sourceBadgeMeta(activeTrack.sourceType) : null;
  const songMeta = activeTrack ? getDisplaySongMeta(activeTrack) : null;

  return (
    <header
      aria-label="Videoke on-screen display"
      className="fixed inset-x-0 top-0 z-20 kf-videoke-osd kf-safe-top px-3 md:px-6 md:py-3 pointer-events-none"
    >
      {/* Mobile (< 768px): Single-row 52px Top Bar */}
      <div className="flex md:hidden h-13 items-center justify-between gap-2 pointer-events-auto">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <img
            src="/logos/ezoke-monogram.png"
            alt=""
            aria-hidden="true"
            width={36}
            height={20}
            className="h-5 w-auto shrink-0 object-contain"
          />
          <span
            aria-hidden="true"
            className={[
              'h-2 w-2 rounded-full shrink-0',
              activeTrack ? 'bg-emerald' : 'bg-accent',
            ].join(' ')}
          />
          <span className="text-sm font-semibold text-ink truncate">
            {songMeta ? songMeta.title : 'Standby'}
          </span>
          {nextItem && (
            <button
              type="button"
              onClick={onOpenQueue}
              aria-label={`Open reserved queue (${upcomingItems.length} upcoming)`}
              className="inline-flex items-center gap-1 shrink-0 min-h-11 px-1 kf-control kf-pressable"
            >
              <Badge variant="neutral" mono className="shrink-0 max-w-28 truncate">
                Next:{' '}
                {hasDisplayableSongCode(nextItem.track.songCode)
                  ? nextItem.track.songCode
                  : nextItem.track.title}
              </Badge>
              {mobileExtraCount > 0 && (
                <Badge variant="accent" mono className="shrink-0">
                  +{mobileExtraCount}
                </Badge>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => navigateTo('/join')}
            aria-label="Join a TV Host"
            className="inline-flex items-center gap-1.5 rounded-full border border-seam bg-chrome/85 px-3 min-h-11 text-xs font-medium text-ink kf-control kf-pressable"
          >
            <Tv className="h-3.5 w-3.5 text-sky shrink-0" aria-hidden="true" />
            <span>Join TV</span>
          </button>

          <button
            type="button"
            onClick={onOpenRoom}
            aria-label={roomId ? `Manage room ${roomId}` : 'Start party room QR'}
            className={[
              'inline-flex items-center gap-1.5 rounded-full border px-3 min-h-11 text-xs font-medium kf-control kf-pressable',
              isRoomLocked
                ? 'border-crimson/50 bg-crimson-tint text-crimson'
                : roomId
                  ? 'border-accent/50 bg-chrome/85 text-ink'
                  : 'border-seam bg-chrome/80 text-ink',
            ].join(' ')}
          >
            {isRoomLocked ? (
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <QrCode className="h-3.5 w-3.5 text-accent shrink-0" aria-hidden="true" />
            )}
            <span className="kf-tabular font-semibold">{roomId ? `QR · ${roomId}` : 'QR'}</span>
            {pendingCount > 0 && (
              <Badge variant="accent" mono>
                +{pendingCount}
              </Badge>
            )}
          </button>
        </div>
      </div>

      {/* Desktop / TV (>= 768px): Full Videoke OSD */}
      <div className="hidden md:flex mx-auto max-w-[min(96vw,112rem)] flex-wrap items-start justify-between gap-3">
        {/* Top-Left: LED 5-Digit Song Code + Now Playing */}
        <div className="flex items-center gap-3 min-w-0 max-w-[38%] lg:max-w-[42%] pointer-events-auto">
          {(!activeTrack || hasDisplayableSongCode(activeTrack.songCode)) && (
            <div
              aria-label={`Song code ${activeTrack?.songCode ?? 'none'}`}
              className="kf-led-code rounded-lg px-3 py-1.5 text-base font-bold shrink-0"
            >
              {formatLedCode(activeTrack?.songCode)}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-accent">
                {activeTrack ? 'Now playing' : 'Videoke standby'}
              </span>
              {sourceMeta && <Badge variant={sourceMeta.variant}>{sourceMeta.label}</Badge>}
              {currentQueueItem?.addedBy && (
                <Badge variant="neutral" icon={<User className="h-3 w-3" aria-hidden="true" />}>
                  {currentQueueItem.addedBy}
                </Badge>
              )}
              {!isOnline && (
                <Badge variant="emerald" icon={<WifiOff className="h-3 w-3" aria-hidden="true" />}>
                  Offline
                </Badge>
              )}
            </div>
            <p className="text-base font-semibold text-ink truncate">
              {songMeta ? songMeta.title : 'Enter a 5-digit code or open Songbook'}
            </p>
            {songMeta?.artist && <p className="text-xs text-muted truncate">{songMeta.artist}</p>}
          </div>
        </div>

        {/* Top-Right: Expanded Reserved Strip + Room QR Pill */}
        <div className="flex flex-wrap items-center justify-end gap-2 ml-auto pointer-events-auto max-w-[60%] lg:max-w-[56%]">
          {reservedStrip.length > 0 && (
            <button
              type="button"
              onClick={onOpenQueue}
              aria-label={`Reserved queue (${upcomingItems.length} upcoming)`}
              className="flex flex-col items-end text-right rounded-lg border border-seam/70 bg-chrome/75 px-3 py-1.5 kf-control kf-hover-deck max-w-xl xl:max-w-2xl 2xl:max-w-4xl min-w-0"
            >
              <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-full">
                <span className="text-xs text-accent font-medium shrink-0">
                  Reserved ({upcomingItems.length}):
                </span>
                {reservedStrip.map((item, idx) => {
                  const primaryLabel = hasDisplayableSongCode(item.track.songCode)
                    ? item.track.songCode
                    : item.track.title;
                  return (
                    <Badge
                      key={item.queueId}
                      variant={idx === 0 ? 'accent' : 'neutral'}
                      mono
                      className="max-w-36 truncate"
                    >
                      #{idx + 1} {primaryLabel}
                      {item.addedBy ? ` · ${item.addedBy}` : ''}
                    </Badge>
                  );
                })}
                {desktopOverflowCount > 0 && (
                  <Badge variant="accent" mono className="shrink-0">
                    +{desktopOverflowCount} more
                  </Badge>
                )}
              </div>
              {nextItem && (
                <span className="text-xs text-muted truncate max-w-full mt-0.5">
                  Next: {nextItem.track.title}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenRoom}
            aria-label={roomId ? `Manage room ${roomId}` : 'Start party room QR'}
            className={[
              'inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium min-h-10 kf-control kf-pressable',
              isRoomLocked
                ? 'border-crimson/50 bg-crimson-tint text-crimson'
                : roomId
                  ? 'border-accent/50 bg-chrome/85 text-ink kf-hover-deck'
                  : 'border-seam bg-chrome/80 text-muted kf-hover-deck',
            ].join(' ')}
          >
            {isRoomLocked ? (
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <QrCode className="h-3.5 w-3.5 text-accent shrink-0" aria-hidden="true" />
            )}
            <span className="kf-tabular font-semibold">
              {roomId ? (isRoomLocked ? `${roomId} Locked` : roomId) : 'Room QR'}
            </span>
            {roomId && guestCount > 0 && (
              <Badge variant="neutral" mono>
                {guestCount}
              </Badge>
            )}
            {pendingCount > 0 && (
              <Badge variant="accent" mono>
                +{pendingCount}
              </Badge>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
