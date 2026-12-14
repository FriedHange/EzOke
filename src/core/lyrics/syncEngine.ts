import type { LyricLine } from '@/types/lyrics';

export const DEFAULT_INSTRUMENTAL_GAP_MS = 8000;
export const MIN_SYNC_OFFSET_MS = -60000;
export const MAX_SYNC_OFFSET_MS = 60000;

export interface InstrumentalGapInfo {
  isInstrumental: boolean;
  gapStartMs: number;
  gapEndMs: number;
  durationMs: number;
  remainingMs: number;
  progress: number;
  nextLineIndex: number;
}

const NO_INSTRUMENTAL_GAP: InstrumentalGapInfo = {
  isInstrumental: false,
  gapStartMs: 0,
  gapEndMs: 0,
  durationMs: 0,
  remainingMs: 0,
  progress: 0,
  nextLineIndex: -1,
};

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * Compute effective lyric lookup timestamp by applying track sync offset.
 * Positive syncOffsetMs makes lyrics appear earlier.
 */
export function computeEffectiveTimeMs(currentTimeMs: number, syncOffsetMs = 0): number {
  if (!Number.isFinite(currentTimeMs)) {
    return 0;
  }
  const offset = Number.isFinite(syncOffsetMs) ? syncOffsetMs : 0;
  return currentTimeMs + offset;
}

/**
 * Binary-search sorted LyricLine[] for the active line index at effectiveTimeMs.
 * Returns -1 before the first line, exact index during a line, and last index after the final line.
 */
export function findActiveLineIndex(lines: readonly LyricLine[], effectiveTimeMs: number): number {
  if (lines.length === 0 || !Number.isFinite(effectiveTimeMs)) {
    return -1;
  }

  if (effectiveTimeMs < lines[0].timeMs) {
    return -1;
  }

  let low = 0;
  let high = lines.length - 1;
  let result = 0;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (lines[mid].timeMs <= effectiveTimeMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result;
}

/**
 * Binary-search a line's Enhanced LRC word timestamps for the active word index.
 * Returns -1 if the line has no words or effectiveTimeMs is before the first word.
 */
export function findActiveWordIndex(
  line: LyricLine | null | undefined,
  effectiveTimeMs: number,
): number {
  const words = line?.words;
  if (!words || words.length === 0 || !Number.isFinite(effectiveTimeMs)) {
    return -1;
  }

  if (effectiveTimeMs < words[0].timeMs) {
    return -1;
  }

  let low = 0;
  let high = words.length - 1;
  let result = 0;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (words[mid].timeMs <= effectiveTimeMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result;
}

/**
 * Determine whether playback is inside an instrumental intro or inter-line break (>= minGapMs).
 */
export function getInstrumentalGapInfo(
  lines: readonly LyricLine[],
  effectiveTimeMs: number,
  minGapMs = DEFAULT_INSTRUMENTAL_GAP_MS,
): InstrumentalGapInfo {
  if (lines.length === 0 || !Number.isFinite(effectiveTimeMs) || minGapMs <= 0) {
    return NO_INSTRUMENTAL_GAP;
  }

  const activeIdx = findActiveLineIndex(lines, effectiveTimeMs);

  // Intro gap before the first lyric line
  if (activeIdx === -1) {
    const firstSungIndex = lines.findIndex((line) => line.text.trim().length > 0);
    const targetIdx = firstSungIndex >= 0 ? firstSungIndex : 0;
    const gapStartMs = 0;
    const gapEndMs = lines[targetIdx].timeMs;
    const durationMs = gapEndMs - gapStartMs;
    const remainingMs = Math.max(0, gapEndMs - effectiveTimeMs);

    if (effectiveTimeMs < 0) {
      if (remainingMs < minGapMs) {
        return NO_INSTRUMENTAL_GAP;
      }
      return {
        isInstrumental: true,
        gapStartMs,
        gapEndMs,
        durationMs: Math.max(durationMs, remainingMs),
        remainingMs,
        progress: 0,
        nextLineIndex: targetIdx,
      };
    }

    if (durationMs < minGapMs) {
      return NO_INSTRUMENTAL_GAP;
    }

    return {
      isInstrumental: true,
      gapStartMs,
      gapEndMs,
      durationMs,
      remainingMs,
      progress: clamp01((effectiveTimeMs - gapStartMs) / durationMs),
      nextLineIndex: targetIdx,
    };
  }

  if (activeIdx >= lines.length - 1) {
    return NO_INSTRUMENTAL_GAP;
  }

  const currentLine = lines[activeIdx];
  let nextIdx = activeIdx + 1;

  // If the current cue is an empty instrumental marker, look ahead to the next sung line
  if (currentLine.text.trim().length === 0) {
    while (nextIdx < lines.length && lines[nextIdx].text.trim().length === 0) {
      nextIdx += 1;
    }
    if (nextIdx >= lines.length) {
      return NO_INSTRUMENTAL_GAP;
    }
  }

  const gapStartMs =
    currentLine.text.trim().length === 0
      ? currentLine.timeMs
      : (currentLine.endTimeMs ?? currentLine.timeMs);
  const gapEndMs = lines[nextIdx].timeMs;
  const durationMs = gapEndMs - gapStartMs;

  if (durationMs < minGapMs || effectiveTimeMs < gapStartMs || effectiveTimeMs >= gapEndMs) {
    return NO_INSTRUMENTAL_GAP;
  }

  return {
    isInstrumental: true,
    gapStartMs,
    gapEndMs,
    durationMs,
    remainingMs: Math.max(0, gapEndMs - effectiveTimeMs),
    progress: clamp01((effectiveTimeMs - gapStartMs) / durationMs),
    nextLineIndex: nextIdx,
  };
}

/**
 * Compute an automatic syncOffsetMs when track duration differs from official lyrics duration
 * (e.g. a YouTube instrumental has a longer intro than the official audio release).
 * Positive offset shifts lyrics earlier; negative offset delays lyrics when video is longer.
 */
export function computeAutoDurationOffsetMs(
  trackDurationMs: number,
  lyricsDurationSec?: number,
): number {
  if (
    !Number.isFinite(trackDurationMs) ||
    trackDurationMs <= 0 ||
    typeof lyricsDurationSec !== 'number' ||
    !Number.isFinite(lyricsDurationSec) ||
    lyricsDurationSec <= 0
  ) {
    return 0;
  }

  const diffMs = Math.round(trackDurationMs - lyricsDurationSec * 1000);
  if (Math.abs(diffMs) < 1500 || Math.abs(diffMs) > 30000) {
    return 0;
  }

  return Math.max(-10000, Math.min(10000, -diffMs));
}
