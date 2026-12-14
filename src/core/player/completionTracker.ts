/**
 * Human-in-the-loop (HITL) playback completion verifier.
 * Confirms a song played naturally from near its beginning through to natural completion
 * (without being stopped, skipped midway, scrubbed past >20% of the track, or seeked to the end).
 */
export class PlaybackCompletionTracker {
  private readonly nowFn: () => number;

  private trackId: string | null = null;
  private durationMs = 0;
  private hasStartedOnce = false;
  private startedNearStart = false;
  private isPlaying = false;
  private playAnchorWallMs: number | null = null;
  private playAnchorRate = 1;
  private accumulatedPlayedMs = 0;
  private skippedForwardMs = 0;
  private seekedToEnd = false;

  constructor(options?: { nowFn?: () => number }) {
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  private flushElapsed(nowWallMs?: number): void {
    if (!this.isPlaying || this.playAnchorWallMs === null) {
      return;
    }
    const now = nowWallMs ?? this.nowFn();
    const elapsedWallMs = Math.max(0, now - this.playAnchorWallMs);
    this.accumulatedPlayedMs += elapsedWallMs * this.playAnchorRate;
    this.playAnchorWallMs = now;
  }

  onLoad(trackId: string, durationMs = 0): void {
    this.trackId = trackId;
    this.durationMs = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
    this.hasStartedOnce = false;
    this.startedNearStart = false;
    this.isPlaying = false;
    this.playAnchorWallMs = null;
    this.playAnchorRate = 1;
    this.accumulatedPlayedMs = 0;
    this.skippedForwardMs = 0;
    this.seekedToEnd = false;
  }

  updateDuration(durationMs: number): void {
    if (Number.isFinite(durationMs) && durationMs > 0) {
      this.durationMs = durationMs;
    }
  }

  onPlay(currentTimeMs: number, playbackRate = 1, nowWallMs?: number): void {
    if (!this.trackId) {
      return;
    }
    const safePosMs = Number.isFinite(currentTimeMs) && currentTimeMs >= 0 ? currentTimeMs : 0;
    const safeRate =
      Number.isFinite(playbackRate) && playbackRate > 0
        ? Math.min(2, Math.max(0.5, playbackRate))
        : 1;
    const now = nowWallMs ?? this.nowFn();

    if (!this.hasStartedOnce) {
      this.hasStartedOnce = true;
      const startWindowMs = Math.max(15_000, this.durationMs * 0.12);
      this.startedNearStart = safePosMs <= startWindowMs;
    }

    if (this.isPlaying) {
      this.flushElapsed(now);
    }
    this.isPlaying = true;
    this.playAnchorWallMs = now;
    this.playAnchorRate = safeRate;
  }

  onPause(nowWallMs?: number): void {
    this.flushElapsed(nowWallMs);
    this.isPlaying = false;
    this.playAnchorWallMs = null;
  }

  onRateChange(nextRate: number, nowWallMs?: number): void {
    if (this.isPlaying) {
      this.flushElapsed(nowWallMs);
    }
    this.playAnchorRate =
      Number.isFinite(nextRate) && nextRate > 0 ? Math.min(2, Math.max(0.5, nextRate)) : 1;
  }

  onSeek(fromMs: number, toMs: number, nowWallMs?: number): void {
    if (!this.trackId) {
      return;
    }
    if (this.isPlaying) {
      this.flushElapsed(nowWallMs);
    }
    const safeFrom = Number.isFinite(fromMs) && fromMs >= 0 ? fromMs : 0;
    const safeTo = Number.isFinite(toMs) && toMs >= 0 ? toMs : 0;

    if (safeTo <= 5_000 && safeFrom > 15_000) {
      this.startedNearStart = true;
    } else if (safeTo - safeFrom > 5_000) {
      this.skippedForwardMs += safeTo - safeFrom;
    }

    if (this.durationMs > 0 && safeTo >= this.durationMs - 250) {
      this.seekedToEnd = true;
    }
  }

  onRestart(): void {
    this.hasStartedOnce = false;
    this.startedNearStart = false;
    this.isPlaying = false;
    this.playAnchorWallMs = null;
    this.accumulatedPlayedMs = 0;
    this.skippedForwardMs = 0;
    this.seekedToEnd = false;
  }

  onReset(): void {
    this.trackId = null;
    this.durationMs = 0;
    this.onRestart();
  }

  evaluateCompletion(params?: {
    triggeredBySeek?: boolean;
    durationMs?: number;
    nowWallMs?: number;
  }): boolean {
    this.flushElapsed(params?.nowWallMs);
    this.isPlaying = false;
    this.playAnchorWallMs = null;

    if (
      !this.trackId ||
      params?.triggeredBySeek === true ||
      this.seekedToEnd ||
      !this.startedNearStart
    ) {
      return false;
    }

    const effectiveDuration = Math.max(this.durationMs, params?.durationMs ?? 0);
    if (effectiveDuration > 0) {
      return (
        this.accumulatedPlayedMs >= effectiveDuration * 0.8 &&
        this.skippedForwardMs <= effectiveDuration * 0.2
      );
    }

    return this.accumulatedPlayedMs >= 10_000 && this.skippedForwardMs <= 5_000;
  }
}
