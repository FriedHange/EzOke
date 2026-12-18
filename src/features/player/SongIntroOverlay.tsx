import { Play, User } from 'lucide-react';
import { Badge, Button } from '@/components';
import { useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';
import { hasDisplayableSongCode, isYouTubeSource, type MediaSourceType } from '@/types/track';
import { cleanDisplayArtist, getDisplaySongMeta } from './displayMeta';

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
      return { label: 'YouTube', variant: 'sky' };
    case 'youtube-video':
      return { label: 'YT Video', variant: 'sky' };
    default:
      return { label: '-1 Audio', variant: 'emerald' };
  }
}

function RetroSpeakerIcon() {
  return (
    <svg
      viewBox="0 0 64 80"
      aria-hidden="true"
      className="kf-nostalgia-speaker h-16 w-13 sm:h-20 sm:w-16 shrink-0"
    >
      <rect className="kf-speaker-shell" x="4" y="4" width="56" height="72" rx="8" />
      <circle className="kf-speaker-cone" cx="32" cy="22" r="8" />
      <circle className="kf-speaker-dust" cx="32" cy="22" r="3" />
      <circle className="kf-speaker-cone" cx="32" cy="52" r="17" />
      <circle className="kf-speaker-ring" cx="32" cy="52" r="11" />
      <circle className="kf-speaker-dust" cx="32" cy="52" r="5" />
    </svg>
  );
}

export function SongIntroOverlay() {
  const introCountdown = usePlayerStore((state) => state.introCountdown);
  const youtubeDisplayMode = usePlayerStore((state) => state.youtubeDisplayMode);
  const skipIntroDelay = usePlayerStore((state) => state.skipIntroDelay);
  const introCardStyle = useThemeStore((state) => state.introCardStyle);

  if (!introCountdown) {
    return null;
  }

  const { track, singer, remainingSec } = introCountdown;
  const sourceMeta = sourceBadgeMeta(track.sourceType);
  const { title, artist } = getDisplaySongMeta(track);
  const singerName = cleanDisplayArtist(singer);
  const isYouTubePipActive = isYouTubeSource(track.sourceType) && youtubeDisplayMode === 'pip';

  const startControls = (
    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
      <p aria-live="polite" className="text-sm font-semibold text-accent kf-tabular">
        Starting in {remainingSec}s
      </p>
      <Button
        variant="primary"
        size="lg"
        onClick={() => void skipIntroDelay()}
        leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
        className="min-h-12 px-6"
      >
        Start Now
      </Button>
    </div>
  );

  if (introCardStyle === 'nostalgia') {
    return (
      <div
        role="region"
        aria-label="Song title intro"
        data-intro-style="nostalgia"
        className="fixed inset-0 z-35 flex flex-col items-center pointer-events-none"
      >
        <div
          className={[
            'w-full max-w-5xl 2xl:max-w-6xl px-4 md:pt-32 text-center',
            isYouTubePipActive ? 'pt-48' : 'pt-24',
          ].join(' ')}
        >
          <h2 className="kf-nostalgia-title break-words">{title}</h2>
        </div>

        <div className="flex-1" />

        <div className="pointer-events-auto w-full mb-36 bg-canvas/70 border-y border-ink/25 backdrop-blur-sm">
          <div className="mx-auto max-w-5xl 2xl:max-w-6xl px-4 py-3 flex flex-col items-stretch sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-4 min-w-0 flex-1">
              <RetroSpeakerIcon />
              {artist ? (
                <div className="min-w-0 flex flex-col">
                  <span className="kf-nostalgia-label whitespace-nowrap">Popularized By :</span>
                  <span className="kf-nostalgia-artist break-words">{artist}</span>
                </div>
              ) : (
                <span className="kf-nostalgia-label">Get ready to sing</span>
              )}
            </div>
            {startControls}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Song title intro"
      data-intro-style="modern"
      className="fixed inset-0 z-35 flex items-center justify-center px-4 pt-16 pb-24 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-lg 2xl:max-w-xl rounded-2xl border border-accent/50 bg-chrome/90 backdrop-blur-md p-6 sm:p-8 text-center shadow-2xl flex flex-col items-center gap-4">
        <div className="flex flex-wrap items-center justify-center gap-2">
          {hasDisplayableSongCode(track.songCode) && (
            <div className="kf-led-code rounded-lg px-3.5 py-1.5 text-base sm:text-lg font-bold">
              {track.songCode.split('').join(' ')}
            </div>
          )}
          <Badge variant={sourceMeta.variant}>{sourceMeta.label}</Badge>
          {singerName && (
            <Badge variant="neutral" icon={<User className="h-3 w-3" aria-hidden="true" />}>
              Reserved by {singerName}
            </Badge>
          )}
        </div>

        <div className="min-w-0 max-w-full">
          <h2 className="text-2xl sm:text-3xl font-bold text-ink break-words leading-tight">
            {title}
          </h2>
          {artist && <p className="mt-1.5 text-sm sm:text-base text-muted truncate">{artist}</p>}
        </div>

        <div className="flex flex-col items-center gap-3 w-full pt-1">{startControls}</div>
      </div>
    </div>
  );
}
