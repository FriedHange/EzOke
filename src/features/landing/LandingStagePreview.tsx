import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Pause, Play, QrCode, SkipForward, Sparkles } from 'lucide-react';
import { LANDING_DEMO_SONGS } from './landingDemoSongs';

type StageTheme = 'nostalgia' | 'gold' | 'neon';

const SYNC_STEPS = [0, 0.15, 0.3, -0.15, -0.3] as const;

const THEME_OPTIONS: ReadonlyArray<{ id: StageTheme; label: string }> = [
  { id: 'nostalgia', label: 'Nostalgia' },
  { id: 'gold', label: 'Gold' },
  { id: 'neon', label: 'Neon' },
];

export interface LandingStagePreviewProps {
  songIndex: number;
  onSelectSong: (nextIndex: number) => void;
  onJoinRoom: () => void;
}

export function LandingStagePreview({
  songIndex,
  onSelectSong,
  onJoinRoom,
}: LandingStagePreviewProps) {
  const [linePairIndex, setLinePairIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [inView, setInView] = useState(true);
  const [syncOffset, setSyncOffset] = useState<number>(0);
  const [theme, setTheme] = useState<StageTheme>('nostalgia');
  const [showScoreToast, setShowScoreToast] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const fill1Ref = useRef<HTMLSpanElement | null>(null);
  const fill2Ref = useRef<HTMLSpanElement | null>(null);
  const sweepRef = useRef(0);
  const scoreTimerRef = useRef<number | null>(null);

  const song = LANDING_DEMO_SONGS[songIndex] ?? LANDING_DEMO_SONGS[0]!;
  const currentPair = song.lines[linePairIndex] ?? song.lines[0]!;

  const applyClipProgress = useCallback((pct: number) => {
    const p1 = Math.min(100, Math.max(0, pct));
    const p2 = Math.min(100, Math.max(0, pct - 100));
    if (fill1Ref.current) {
      fill1Ref.current.style.clipPath = `inset(0 ${(100 - p1).toFixed(1)}% 0 0)`;
    }
    if (fill2Ref.current) {
      fill2Ref.current.style.clipPath = `inset(0 ${(100 - p2).toFixed(1)}% 0 0)`;
    }
  }, []);

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === node) {
            setInView(entry.isIntersecting);
          }
        }
      },
      { threshold: 0.05 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      sweepRef.current = 100;
      applyClipProgress(100);
      return;
    }

    applyClipProgress(sweepRef.current);
    if (!isPlaying || !inView) {
      return;
    }

    let rafId = 0;
    let lastTs = 0;

    const tick = (now: number) => {
      if (document.hidden) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
        return;
      }
      if (lastTs === 0) {
        lastTs = now;
      }
      const dt = Math.min(80, now - lastTs);
      lastTs = now;

      sweepRef.current += dt * 0.032;
      if (sweepRef.current > 200) {
        sweepRef.current = 0;
        applyClipProgress(0);
        setLinePairIndex((prev) => (prev + 1) % (LANDING_DEMO_SONGS[songIndex] ?? LANDING_DEMO_SONGS[0]!).lines.length);
      } else {
        applyClipProgress(sweepRef.current);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [applyClipProgress, inView, isPlaying, songIndex]);

  const isFirstSongMountRef = useRef(true);

  useEffect(() => {
    if (isFirstSongMountRef.current) {
      isFirstSongMountRef.current = false;
      return;
    }
    sweepRef.current = 0;
    applyClipProgress(0);
    setLinePairIndex(0);
    setIsPlaying(true);
  }, [applyClipProgress, songIndex]);

  useEffect(() => {
    return () => {
      if (scoreTimerRef.current !== null) {
        window.clearTimeout(scoreTimerRef.current);
      }
    };
  }, []);

  const handleNextSong = () => {
    onSelectSong((songIndex + 1) % LANDING_DEMO_SONGS.length);
    setShowScoreToast(true);
    if (scoreTimerRef.current !== null) {
      window.clearTimeout(scoreTimerRef.current);
    }
    scoreTimerRef.current = window.setTimeout(() => {
      setShowScoreToast(false);
    }, 2100);
  };

  const handleNudgeSync = () => {
    setSyncOffset((prev) => {
      const idx = SYNC_STEPS.indexOf(prev as (typeof SYNC_STEPS)[number]);
      return SYNC_STEPS[(idx + 1) % SYNC_STEPS.length]!;
    });
  };

  const syncLabel = `Sync: ${syncOffset >= 0 ? '+' : ''}${syncOffset.toFixed(2)}s`;

  return (
    <div id="stage-demo" ref={stageRef} className="min-w-0 kf-lp-enter-stage">
      <div className="kf-lp-stage-frame">
        {/* Top OSD */}
        <div className="px-3.5 sm:px-4 py-3 bg-canvas/95 border-b border-seam flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="kf-lp-led-pill">{song.code}</span>
            <div className="kf-lp-osd-meta">
              <div className="kf-lp-osd-status kf-tabular">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald shrink-0" aria-hidden="true" />
                <span className="hidden min-[440px]:inline">NOW PLAYING &bull; </span>
                RESERVED 03
              </div>
              <div className="text-xs sm:text-sm font-bold text-ink truncate">{song.title}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onJoinRoom}
            className="min-h-11 px-3 py-1.5 rounded-full bg-amber-tint border border-accent/40 font-mono text-[11px] font-bold text-accent-hover inline-flex items-center gap-1.5 shrink-0 kf-control kf-pressable"
            title="Join or preview room QR invite"
          >
            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
            2PRFB6DS
          </button>
        </div>

        {/* Interactive Stage Canvas */}
        <div
          className={`kf-lp-stage-viewport ${!isPlaying || !inView ? 'kf-lp-stage-paused' : ''}`}
          data-stage-theme={theme}
        >
          {/* <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
            <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-canvas/70 border border-seam text-ink max-w-full truncate">
              <span className="inline-flex items-end gap-0.5 h-3 shrink-0" aria-hidden="true">
                <span className="kf-lp-eq-bar" />
                <span className="kf-lp-eq-bar" />
                <span className="kf-lp-eq-bar" />
              </span>
              Better Lyrics TTML &bull; Word-sync
            </span>
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-canvas/70 border border-seam text-emerald kf-tabular shrink-0">
              {syncLabel}
            </span>
          </div> */}

          <div className="flex items-center justify-center min-h-8">
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-canvas/85 border border-accent-hover/50 text-accent-hover text-xs font-bold transition-all duration-200 ${
                showScoreToast ? 'opacity-100 scale-100' : 'opacity-0 scale-95 pointer-events-none'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Score: 98 &middot; Concert Legend!
            </div>
          </div>

          <div className="kf-lp-lyrics-box">
            <div>
              <span className="kf-lp-lyric-wrap kf-lp-lyric-wrap--lead">
                <span className="kf-lp-lyric-base">{currentPair[0]}</span>
                <span
                  ref={fill1Ref}
                  className="kf-lp-lyric-fill kf-lp-lyric-fill--1"
                  aria-hidden="true"
                >
                  {currentPair[0]}
                </span>
              </span>
            </div>
            <div>
              <span className="kf-lp-lyric-wrap kf-lp-lyric-wrap--next">
                <span className="kf-lp-lyric-base">{currentPair[1]}</span>
                <span
                  ref={fill2Ref}
                  className="kf-lp-lyric-fill kf-lp-lyric-fill--2"
                  aria-hidden="true"
                >
                  {currentPair[1]}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Stage Control Dock */}
        <div className="p-3 sm:px-4 bg-canvas border-t border-seam flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              className="min-h-11 px-3.5 rounded-xl bg-accent text-accent-ink text-xs font-bold inline-flex items-center gap-1.5 kf-control kf-pressable kf-hover-accent"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              )}
              <span>{isPlaying ? 'Playing' : 'Paused'}</span>
            </button>
            <button
              type="button"
              onClick={handleNextSong}
              className="min-h-11 px-3 rounded-xl bg-deck border border-seam text-ink text-xs font-bold inline-flex items-center gap-1.5 kf-control kf-pressable kf-hover-deck"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              Next
            </button>
            <button
              type="button"
              onClick={handleNudgeSync}
              title="Test lyric sync offset"
              className="min-h-11 px-3 rounded-xl bg-deck border border-seam text-ink text-xs font-mono font-bold inline-flex items-center gap-1.5 kf-control kf-pressable kf-hover-deck"
            >
              <Clock className="h-3.5 w-3.5 text-sky" aria-hidden="true" />
              {syncOffset === 0 ? 'Sync' : syncLabel}
            </button>
          </div>

          <div className="grid grid-cols-3 sm:flex items-center gap-1.5" role="group" aria-label="Stage theme preset">
            {THEME_OPTIONS.map((item) => {
              const active = theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  aria-pressed={active}
                  className={
                    active
                      ? 'min-h-11 px-3 rounded-lg text-xs font-bold bg-amber-tint border border-accent-hover/65 text-accent-hover kf-control kf-pressable'
                      : 'min-h-11 px-3 rounded-lg text-xs font-semibold bg-deck border border-seam text-muted kf-control kf-pressable kf-hover-deck'
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
