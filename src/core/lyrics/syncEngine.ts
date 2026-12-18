import type { LyricLine } from '@/types/lyrics';

export const DEFAULT_INSTRUMENTAL_GAP_MS = 10000;
export const MIN_SYNC_OFFSET_MS = -60000;
export const MAX_SYNC_OFFSET_MS = 60000;

const POST_LINE_GRACE_MS = 500;
const OUTRO_HIDE_GRACE_MS = 2500;

export interface InstrumentalGapInfo {
  isInstrumental: boolean;
  isOutro?: boolean;
  gapStartMs: number;
  gapEndMs: number;
  durationMs: number;
  remainingMs: number;
  progress: number;
  nextLineIndex: number;
}

const NO_INSTRUMENTAL_GAP: InstrumentalGapInfo = {
  isInstrumental: false,
  isOutro: false,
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
 * Estimate when vocals finish for a lyric line when explicit endTimeMs is absent
 * (common in standard LRC files). Uses real word timings or endTimeMs whenever available.
 */
function estimateLineVocalEndMs(line: LyricLine, nextLineStartMs?: number): number {
  const trimmed = line.text.trim();
  if (trimmed.length === 0) {
    return line.timeMs;
  }

  let vocalEndMs: number;
  if (Array.isArray(line.words) && line.words.length > 0) {
    const lastWord = line.words[line.words.length - 1]!;
    vocalEndMs =
      typeof lastWord.endTimeMs === 'number' && lastWord.endTimeMs > lastWord.timeMs
        ? lastWord.endTimeMs
        : lastWord.timeMs + 650;
  } else if (typeof line.endTimeMs === 'number' && line.endTimeMs > line.timeMs) {
    vocalEndMs = line.endTimeMs;
  } else {
    const estimatedDurationMs = Math.min(5500, Math.max(2200, trimmed.length * 75));
    vocalEndMs = line.timeMs + estimatedDurationMs;
  }

  if (typeof nextLineStartMs === 'number' && Number.isFinite(nextLineStartMs)) {
    return Math.min(vocalEndMs, nextLineStartMs);
  }
  return vocalEndMs;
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
 * Determine whether playback is inside a long instrumental intro, inter-line break (> minGapMs),
 * or post-song outro after the final line has finished.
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
      if (remainingMs <= minGapMs) {
        return NO_INSTRUMENTAL_GAP;
      }
      return {
        isInstrumental: true,
        isOutro: false,
        gapStartMs,
        gapEndMs,
        durationMs: Math.max(durationMs, remainingMs),
        remainingMs,
        progress: 0,
        nextLineIndex: targetIdx,
      };
    }

    if (durationMs <= minGapMs) {
      return NO_INSTRUMENTAL_GAP;
    }

    return {
      isInstrumental: true,
      isOutro: false,
      gapStartMs,
      gapEndMs,
      durationMs,
      remainingMs,
      progress: clamp01((effectiveTimeMs - gapStartMs) / durationMs),
      nextLineIndex: targetIdx,
    };
  }

  // After the final lyric line has finished singing, clear the stage like a real videoke outro
  if (activeIdx >= lines.length - 1) {
    const lastLine = lines[lines.length - 1]!;
    const lastVocalEndMs = estimateLineVocalEndMs(lastLine);
    const outroStartMs =
      lastLine.text.trim().length === 0 ? lastLine.timeMs : lastVocalEndMs + OUTRO_HIDE_GRACE_MS;
    if (effectiveTimeMs >= outroStartMs) {
      return {
        isInstrumental: true,
        isOutro: true,
        gapStartMs: outroStartMs,
        gapEndMs: outroStartMs,
        durationMs: Math.max(0, effectiveTimeMs - outroStartMs),
        remainingMs: 0,
        progress: 1,
        nextLineIndex: -1,
      };
    }
    return NO_INSTRUMENTAL_GAP;
  }

  const currentLine = lines[activeIdx]!;
  let nextIdx = activeIdx + 1;

  // Skip any empty instrumental markers to find the next sung lyric line
  while (nextIdx < lines.length && lines[nextIdx]!.text.trim().length === 0) {
    nextIdx += 1;
  }
  if (nextIdx >= lines.length) {
    const vocalEndMs = estimateLineVocalEndMs(currentLine);
    const outroStartMs =
      currentLine.text.trim().length === 0
        ? currentLine.timeMs
        : vocalEndMs + OUTRO_HIDE_GRACE_MS;
    if (effectiveTimeMs >= outroStartMs) {
      return {
        isInstrumental: true,
        isOutro: true,
        gapStartMs: outroStartMs,
        gapEndMs: outroStartMs,
        durationMs: Math.max(0, effectiveTimeMs - outroStartMs),
        remainingMs: 0,
        progress: 1,
        nextLineIndex: -1,
      };
    }
    return NO_INSTRUMENTAL_GAP;
  }

  const gapEndMs = lines[nextIdx]!.timeMs;
  const vocalEndMs = estimateLineVocalEndMs(currentLine, gapEndMs);
  const gapStartMs =
    currentLine.text.trim().length === 0
      ? currentLine.timeMs
      : Math.min(gapEndMs, vocalEndMs + POST_LINE_GRACE_MS);
  const durationMs = gapEndMs - gapStartMs;

  if (durationMs <= minGapMs || effectiveTimeMs < gapStartMs || effectiveTimeMs >= gapEndMs) {
    return NO_INSTRUMENTAL_GAP;
  }

  return {
    isInstrumental: true,
    isOutro: false,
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
