import { useEffect, useState } from 'react';
import { Award, Sparkles } from 'lucide-react';
import { Badge, Button } from '@/components';
import { useThemeStore } from '@/core/theme/themeStore';
import { usePlayerStore } from '@/store/playerStore';

function getVideokePraise(score: number): string {
  if (score >= 97) {
    return 'Grand Champion performance';
  }
  if (score >= 93) {
    return 'Crowd favorite — certified birit star';
  }
  if (score >= 89) {
    return 'Solid vocals — ready for an encore';
  }
  return 'Good run — queue up the next song';
}

function playCelebrationFanfare(): void {
  if (typeof window === 'undefined') {
    return;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return;
  }

  try {
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const start = ctx.currentTime + 0.02;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start + idx * 0.09);

      gain.gain.setValueAtTime(0.001, start + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.12, start + idx * 0.09 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + idx * 0.09 + 0.36);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + idx * 0.09);
      osc.stop(start + idx * 0.09 + 0.38);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Ignore autoplay-blocked audio context errors
  }
}

export function VideokeScoreOverlay() {
  const lastCompletedScore = usePlayerStore((state) => state.lastCompletedScore);
  const clearCompletedScore = usePlayerStore((state) => state.clearCompletedScore);
  const showScoreOverlay = useThemeStore((state) => state.showScoreOverlay);

  const [displayScore, setDisplayScore] = useState(0);

  useEffect(() => {
    if (!lastCompletedScore || !showScoreOverlay) {
      return;
    }

    playCelebrationFanfare();

    const target = lastCompletedScore.score;
    const startedAt = performance.now();
    const rollDurationMs = 950;
    let rafId = 0;

    const step = (now: number) => {
      const elapsed = now - startedAt;
      const progress = Math.min(1, elapsed / rollDurationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayScore(Math.max(50, Math.round(50 + (target - 50) * eased)));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    const autoCloseTimer = window.setTimeout(() => {
      clearCompletedScore();
    }, 4500);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(autoCloseTimer);
    };
  }, [lastCompletedScore, showScoreOverlay, clearCompletedScore]);

  if (!lastCompletedScore || !showScoreOverlay) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Videoke score result"
      onClick={clearCompletedScore}
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-backdrop"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-accent/50 bg-deck p-6 sm:p-8 text-center shadow-2xl flex flex-col items-center gap-4"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-tint border border-accent/40 text-accent">
          <Award className="h-7 w-7" aria-hidden="true" />
        </div>

        <div className="flex flex-col items-center gap-1">
          <Badge variant="accent" icon={<Sparkles className="h-3.5 w-3.5" />}>
            {lastCompletedScore.singer ? `Singer: ${lastCompletedScore.singer}` : 'Song complete'}
          </Badge>
          <p className="mt-2 text-6xl sm:text-7xl font-extrabold text-accent kf-tabular tracking-tight">
            {displayScore}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-ink">
            {getVideokePraise(lastCompletedScore.score)}
          </h2>
          <p className="text-sm text-muted truncate max-w-xs">{lastCompletedScore.trackTitle}</p>
        </div>

        <Button variant="primary" onClick={clearCompletedScore} fullWidth>
          Continue
        </Button>
      </div>
    </div>
  );
}
