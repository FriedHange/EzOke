import type { LyricLine } from '@/types/lyrics';

export interface SweepWordSpan {
  text: string;
  startMs: number;
  endMs: number;
  joinNext?: boolean;
}

const SYLLABLE_MS = 480;
const PAUSE_UNIT_MS = 320;
const MIN_WORD_SPAN_MS = 120;
const SYLLABLE_BASE_MS = 340;
const SYLLABLE_PAUSE_UNIT_MS = 280;
const WORD_SUBDIVISION_MIN_MS = 420;

const SHORT_FUNCTION_WORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'in',
  'on',
  'to',
  'and',
  'or',
  'at',
  'by',
  'is',
  'it',
  'ng',
  'sa',
  'na',
  'ay',
  'ko',
  'mo',
  'ka',
  'ni',
  'si',
]);

const ONSET_DIGRAPHS = new Set([
  'ng',
  'ch',
  'sh',
  'th',
  'ph',
  'wh',
  'qu',
  'tr',
  'dr',
  'br',
  'cr',
  'fr',
  'gr',
  'pr',
  'bl',
  'cl',
  'fl',
  'gl',
  'pl',
  'sl',
  'sp',
  'st',
  'sk',
  'sm',
  'sn',
  'sw',
]);

function isBaseVowelChar(ch: string): boolean {
  return /^[aeiou\u00C0-\u024F]$/i.test(ch);
}

function isSyllableVowelAt(chars: string, idx: number): boolean {
  const ch = chars[idx]!;
  if (isBaseVowelChar(ch)) {
    return true;
  }
  if (ch === 'y' || ch === 'Y') {
    if (idx === 0) {
      return false;
    }
    const next = chars[idx + 1];
    return !next || !isBaseVowelChar(next);
  }
  return false;
}

function splitCoreLettersIntoSyllables(core: string): string[] {
  if (core.length <= 3) {
    return [core];
  }

  const lower = core.toLowerCase();
  const vowelRuns: Array<{ start: number; end: number }> = [];
  let i = 0;
  while (i < lower.length) {
    if (isSyllableVowelAt(lower, i)) {
      const start = i;
      i += 1;
      while (i < lower.length && isSyllableVowelAt(lower, i)) {
        i += 1;
      }
      vowelRuns.push({ start, end: i });
    } else {
      i += 1;
    }
  }

  // Drop silent trailing 'e' nucleus after a consonant (e.g. "inside" -> ["in", "side"])
  if (vowelRuns.length > 1) {
    const lastRun = vowelRuns[vowelRuns.length - 1]!;
    if (
      lastRun.start === lower.length - 1 &&
      lastRun.end === lower.length &&
      lower[lastRun.start] === 'e' &&
      lastRun.start > 0 &&
      !isSyllableVowelAt(lower, lastRun.start - 1) &&
      !(lower.endsWith('le') && lower.length > 3 && !isSyllableVowelAt(lower, lower.length - 3))
    ) {
      vowelRuns.pop();
    }
  }

  if (vowelRuns.length <= 1) {
    return [core];
  }

  const cutPoints: number[] = [];
  for (let k = 0; k < vowelRuns.length - 1; k += 1) {
    const curEnd = vowelRuns[k]!.end;
    const nextStart = vowelRuns[k + 1]!.start;
    const interLen = nextStart - curEnd;

    let cutAt: number;
    if (interLen <= 1) {
      cutAt = curEnd;
    } else if (interLen === 2) {
      const pair = lower.slice(curEnd, nextStart);
      if (pair === 'ng') {
        cutAt = curEnd;
      } else if (ONSET_DIGRAPHS.has(pair)) {
        cutAt = curEnd;
      } else {
        cutAt = curEnd + 1;
      }
    } else {
      const lastTwo = lower.slice(nextStart - 2, nextStart);
      if (ONSET_DIGRAPHS.has(lastTwo)) {
        cutAt = nextStart - 2;
      } else {
        cutAt = curEnd + 1;
      }
    }

    if (cutAt > 0 && cutAt < core.length) {
      cutPoints.push(cutAt);
    }
  }

  if (cutPoints.length === 0) {
    return [core];
  }

  const result: string[] = [];
  let prev = 0;
  for (const cut of cutPoints) {
    if (cut > prev) {
      result.push(core.slice(prev, cut));
      prev = cut;
    }
  }
  if (prev < core.length) {
    result.push(core.slice(prev));
  }
  return result.length > 0 ? result : [core];
}

/**
 * Split a single word token into lossless sung syllables.
 * Strict invariant: splitWordIntoSyllables(word).join('') === word.
 */
export function splitWordIntoSyllables(word: string): string[] {
  if (word.length <= 3) {
    return [word];
  }

  const match = /^([^a-zA-Z\u00C0-\u024F']*)([a-zA-Z\u00C0-\u024F']+)([^a-zA-Z\u00C0-\u024F']*)$/.exec(
    word,
  );
  if (!match) {
    // Handle hyphenated words like "sing-along" without dropping characters
    if (word.includes('-')) {
      const segments = word.split('-');
      const pieces: string[] = [];
      segments.forEach((seg, idx) => {
        const pieceWithHyphen = idx < segments.length - 1 ? `${seg}-` : seg;
        if (pieceWithHyphen.length > 0) {
          pieces.push(pieceWithHyphen);
        }
      });
      return pieces.length > 0 ? pieces : [word];
    }
    return [word];
  }

  const [, prefix = '', core = '', suffix = ''] = match;
  const parts = splitCoreLettersIntoSyllables(core);
  if (parts.length === 0) {
    return [word];
  }

  parts[0] = `${prefix}${parts[0]!}`;
  parts[parts.length - 1] = `${parts[parts.length - 1]!}${suffix}`;
  return parts;
}

interface SyllableTimingUnits {
  sungWeight: number;
  pauseWeight: number;
}

function getSyllableTimingUnits(
  syllable: string,
  isLineFinal: boolean,
  beforeClausePause = false,
): SyllableTimingUnits {
  const cleaned = syllable.toLowerCase().replace(/[^a-z\u00C0-\u024F]/g, '');
  let sungWeight = SHORT_FUNCTION_WORDS.has(cleaned) ? 0.68 : 1.0;

  // Scale slightly by phonetic length so multi-consonant syllables don't rush
  const lengthFactor = Math.min(1.35, Math.max(0.75, Math.sqrt(Math.max(1, cleaned.length) / 3)));
  sungWeight *= lengthFactor;

  // Long vowel / diphthong nucleus gets extra sustain weight
  if (/[aeiou]{2,}/i.test(cleaned)) {
    sungWeight *= 1.2;
  }
  if (isLineFinal || beforeClausePause) {
    sungWeight *= 1.2;
  }

  const trimmed = syllable.trim();
  let pauseWeight = 0;
  if (/[.!?]["')\]]*$/.test(trimmed)) {
    pauseWeight = 0.9;
  } else if (/[,;:\u2014-]["')\]]*$/.test(trimmed)) {
    pauseWeight = 0.55;
  }

  return {
    sungWeight: Math.max(0.5, sungWeight),
    pauseWeight,
  };
}

function getSyllableWeight(syllable: string, isLineFinal: boolean): number {
  const { sungWeight, pauseWeight } = getSyllableTimingUnits(syllable, isLineFinal);
  return Math.max(0.5, sungWeight + pauseWeight * 1.4);
}

/**
 * Count approximate syllables in an English or Filipino/OPM word token.
 */
export function countWordSyllables(word: string): number {
  const cleaned = word
    .toLowerCase()
    .replace(/[^a-z\u00C0-\u024F']/gi, '')
    .replace(/'/g, '');
  if (!cleaned) {
    return 1;
  }

  const clusters = cleaned.match(/[aeiouy\u00C0-\u024F]+/gi);
  if (!clusters) {
    return 1;
  }

  let count = clusters.length;
  // Adjust common silent trailing 'e' in English words (e.g. "time", "love")
  if (count > 1 && /[^aeiouy]e$/i.test(cleaned) && !/[lr]e$/i.test(cleaned)) {
    count -= 1;
  }
  return Math.max(1, count);
}

/**
 * Weight punctuation pauses so phrase-ending commas or periods breathe naturally.
 */
export function getPunctuationPauseUnits(word: string): number {
  const trimmed = word.trim();
  if (/[.!?]["')\]]*$/.test(trimmed)) {
    return 1.5;
  }
  if (/[,;:\u2014-]["')\]]*$/.test(trimmed)) {
    return 1;
  }
  return 0;
}

export interface BuildSweepWordsOptions {
  splitSyllables?: boolean;
}

function subdivideWordAcrossSyllables(
  wordText: string,
  startMs: number,
  endMs: number,
  isLineFinal: boolean,
): SweepWordSpan[] {
  const syllables = splitWordIntoSyllables(wordText);
  if (syllables.length <= 1) {
    return [{ text: wordText, startMs, endMs }];
  }

  const totalMs = Math.max(40, endMs - startMs);
  const weights = syllables.map((syl, idx) =>
    getSyllableWeight(syl, isLineFinal && idx === syllables.length - 1),
  );
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || syllables.length;

  let cursorMs = startMs;
  return syllables.map((syl, idx) => {
    const isLast = idx === syllables.length - 1;
    const spanMs = (weights[idx]! / totalWeight) * totalMs;
    const segStart = cursorMs;
    const segEnd = isLast ? endMs : segStart + spanMs;
    cursorMs = segEnd;
    return {
      text: syl,
      startMs: segStart,
      endMs: Math.max(segStart + 1, segEnd),
      ...(!isLast ? { joinNext: true } : {}),
    };
  });
}

/**
 * Build strictly sequential per-word (or per-syllable when splitSyllables is true) timing spans.
 * Uses exact TTML word/syllable endTimeMs when available, ELRC/.kar word timestamps
 * when present, or syllable-weighted tempo pacing for standard line-level LRC.
 */
export function buildSweepWords(
  line: LyricLine,
  nextLineTimeMs?: number,
  options?: BuildSweepWordsOptions,
): SweepWordSpan[] {
  const splitSyllables = options?.splitSyllables === true;

  if (line.words && line.words.length > 0) {
    const words = line.words;
    const lastWord = words[words.length - 1]!;
    const estimatedLastWordMs = Math.max(
      450,
      countWordSyllables(lastWord.text) * 420 + getPunctuationPauseUnits(lastWord.text) * 260,
    );

    let finalEndMs: number;
    if (lastWord.endTimeMs !== undefined && lastWord.endTimeMs > lastWord.timeMs) {
      finalEndMs = lastWord.endTimeMs;
    } else if (line.endTimeMs !== undefined && line.endTimeMs > lastWord.timeMs) {
      finalEndMs = line.endTimeMs;
    } else if (nextLineTimeMs !== undefined && nextLineTimeMs > lastWord.timeMs) {
      finalEndMs = Math.min(nextLineTimeMs, lastWord.timeMs + estimatedLastWordMs);
    } else {
      finalEndMs = lastWord.timeMs + estimatedLastWordMs;
    }

    const rawWordSpans: SweepWordSpan[] = words.map((word, idx) => {
      const startMs = word.timeMs;
      const nextWordStart = idx + 1 < words.length ? words[idx + 1]!.timeMs : finalEndMs;
      const explicitEnd =
        word.endTimeMs !== undefined && word.endTimeMs > startMs ? word.endTimeMs : undefined;
      const endMs =
        explicitEnd !== undefined
          ? Math.max(startMs + 40, explicitEnd)
          : Math.max(startMs + MIN_WORD_SPAN_MS, nextWordStart);
      return {
        text: word.text,
        startMs,
        endMs,
        ...(word.joinNext ? { joinNext: true } : {}),
      };
    });

    if (!splitSyllables) {
      return rawWordSpans;
    }

    const subdivided: SweepWordSpan[] = [];
    let prevJoinNext = false;

    for (let idx = 0; idx < rawWordSpans.length; idx += 1) {
      const span = rawWordSpans[idx]!;
      const isLineFinal = idx === rawWordSpans.length - 1;
      const isUpstreamSyllable = Boolean(span.joinNext) || prevJoinNext;
      prevJoinNext = Boolean(span.joinNext);

      if (isUpstreamSyllable) {
        subdivided.push(span);
        continue;
      }

      const wordsInSpan = span.text.trim().split(/\s+/).filter(Boolean);
      if (wordsInSpan.length > 1) {
        const weights = wordsInSpan.map((w, wIdx) => {
          const syls = countWordSyllables(w);
          const pause = getPunctuationPauseUnits(w);
          const finalBoost = isLineFinal && wIdx === wordsInSpan.length - 1 ? 1.15 : 1;
          return Math.max(150, (syls * SYLLABLE_MS + pause * PAUSE_UNIT_MS) * finalBoost);
        });
        const totalWeight = weights.reduce((sum, w) => sum + w, 0) || wordsInSpan.length;
        const totalMs = Math.max(60, span.endMs - span.startMs);
        let cursor = span.startMs;

        wordsInSpan.forEach((wordText, wIdx) => {
          const isLastWordInSpan = wIdx === wordsInSpan.length - 1;
          const shareMs = (weights[wIdx]! / totalWeight) * totalMs;
          const wordStart = cursor;
          const wordEnd = isLastWordInSpan ? span.endMs : Math.max(wordStart + 40, wordStart + shareMs);
          cursor = wordEnd;

          if (
            wordEnd - wordStart >= WORD_SUBDIVISION_MIN_MS &&
            splitWordIntoSyllables(wordText).length >= 2
          ) {
            subdivided.push(
              ...subdivideWordAcrossSyllables(
                wordText,
                wordStart,
                wordEnd,
                isLineFinal && isLastWordInSpan,
              ),
            );
          } else {
            subdivided.push({
              text: wordText,
              startMs: wordStart,
              endMs: Math.max(wordStart + 1, wordEnd),
            });
          }
        });
        continue;
      }

      const spanDuration = span.endMs - span.startMs;
      if (spanDuration >= WORD_SUBDIVISION_MIN_MS && splitWordIntoSyllables(span.text).length >= 2) {
        subdivided.push(
          ...subdivideWordAcrossSyllables(span.text, span.startMs, span.endMs, isLineFinal),
        );
      } else {
        subdivided.push(span);
      }
    }

    return subdivided;
  }

  const tokens = line.text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return [];
  }

  if (splitSyllables) {
    const syllableEntries: Array<{
      text: string;
      joinNext: boolean;
      sungWeight: number;
      pauseWeight: number;
      naturalMs: number;
    }> = [];
    tokens.forEach((token, wordIdx) => {
      const syllables = splitWordIntoSyllables(token);
      const isLastWord = wordIdx === tokens.length - 1;
      const endsWithClausePunct = /[,.;:!?\u2014-]["')\]]*$/.test(token.trim());
      syllables.forEach((syl, sylIdx) => {
        const isLastSylInWord = sylIdx === syllables.length - 1;
        const isLineFinal = isLastWord && isLastSylInWord;
        const { sungWeight, pauseWeight } = getSyllableTimingUnits(
          syl,
          isLineFinal,
          isLastSylInWord && endsWithClausePunct,
        );
        const naturalMs = Math.max(
          150,
          sungWeight * SYLLABLE_BASE_MS + pauseWeight * SYLLABLE_PAUSE_UNIT_MS,
        );
        syllableEntries.push({
          text: syl,
          joinNext: !isLastSylInWord,
          sungWeight,
          pauseWeight,
          naturalMs,
        });
      });
    });

    const totalNaturalMs = syllableEntries.reduce((sum, entry) => sum + entry.naturalMs, 0);
    const totalSungWeight = syllableEntries.reduce((sum, entry) => sum + entry.sungWeight, 0);
    const totalPauseWeight = syllableEntries.reduce((sum, entry) => sum + entry.pauseWeight, 0);

    let gapToNext: number;
    if (line.endTimeMs !== undefined && line.endTimeMs > line.timeMs) {
      gapToNext = line.endTimeMs - line.timeMs;
    } else if (nextLineTimeMs !== undefined && nextLineTimeMs > line.timeMs) {
      gapToNext = nextLineTimeMs - line.timeMs;
    } else {
      gapToNext = Math.max(1600, totalNaturalMs);
    }

    const isDenseMultiLine = syllableEntries.length >= 16 || totalNaturalMs > gapToNext;
    const fillRatio = isDenseMultiLine ? 0.97 : 0.94;
    const activeSpanMs =
      gapToNext > 1100
        ? Math.min(gapToNext * fillRatio, Math.max(1100, totalNaturalMs))
        : Math.max(250, gapToNext * fillRatio);

    // Compress silent breath pauses first when a 2-line / 3-line lyric is dense
    const pauseCompression =
      totalNaturalMs > activeSpanMs && totalNaturalMs > 0
        ? Math.max(0.25, activeSpanMs / totalNaturalMs) * 0.7
        : 1;
    const effectivePauseWeight = totalPauseWeight * pauseCompression;
    const combinedUnits = Math.max(0.01, totalSungWeight + effectivePauseWeight);
    const msPerUnit = activeSpanMs / combinedUnits;

    let cursorMs = line.timeMs;
    return syllableEntries.map((entry, idx) => {
      const sungMs = entry.sungWeight * msPerUnit;
      const pauseMs = entry.pauseWeight * pauseCompression * msPerUnit;
      const startMs = cursorMs;
      const isLast = idx === syllableEntries.length - 1;
      const rawEndMs = isLast ? Math.max(startMs + 1, line.timeMs + activeSpanMs - pauseMs) : startMs + sungMs;
      const endMs = Math.max(startMs + 1, rawEndMs);
      cursorMs = endMs + pauseMs;
      return {
        text: entry.text,
        startMs,
        endMs,
        ...(entry.joinNext ? { joinNext: true } : {}),
      };
    });
  }

  const weights = tokens.map((token) => {
    const syllables = countWordSyllables(token);
    const pauses = getPunctuationPauseUnits(token);
    return Math.max(200, syllables * SYLLABLE_MS + pauses * PAUSE_UNIT_MS);
  });

  const totalNaturalMs = weights.reduce((sum, w) => sum + w, 0);

  let gapToNext: number;
  if (line.endTimeMs !== undefined && line.endTimeMs > line.timeMs) {
    gapToNext = line.endTimeMs - line.timeMs;
  } else if (nextLineTimeMs !== undefined && nextLineTimeMs > line.timeMs) {
    gapToNext = nextLineTimeMs - line.timeMs;
  } else {
    gapToNext = Math.max(1800, totalNaturalMs);
  }

  const activeSpanMs =
    gapToNext > 1200
      ? Math.min(gapToNext * 0.95, Math.max(1200, totalNaturalMs))
      : Math.max(250, gapToNext * 0.95);

  let cursorMs = line.timeMs;
  return tokens.map((token, idx) => {
    const share = (weights[idx]! / totalNaturalMs) * activeSpanMs;
    const startMs = cursorMs;
    const endMs = idx === tokens.length - 1 ? line.timeMs + activeSpanMs : startMs + share;
    cursorMs = endMs;
    return {
      text: token,
      startMs,
      endMs: Math.max(startMs + 1, endMs),
    };
  });
}

/**
 * Convenience helper for UI renderers: builds syllable-level spans for smooth singing sweep.
 */
export function buildSyllableSweepWords(
  line: LyricLine,
  nextLineTimeMs?: number,
): SweepWordSpan[] {
  return buildSweepWords(line, nextLineTimeMs, { splitSyllables: true });
}

/**
 * Compute per-word/syllable fill percentages (0..100) at effectiveTimeMs.
 * Uses snappy linear-heavy symmetric smoothstep easing so short TTML syllables
 * respond immediately at vocal onset while preserving 0 -> 0%, 0.5 -> 50%, 1 -> 100%.
 */
export function computeWordSweepPcts(
  spans: readonly SweepWordSpan[],
  effectiveTimeMs: number,
): number[] {
  if (spans.length === 0) {
    return [];
  }
  if (!Number.isFinite(effectiveTimeMs)) {
    return spans.map(() => 0);
  }

  return spans.map((span) => {
    if (effectiveTimeMs <= span.startMs) {
      return 0;
    }
    if (effectiveTimeMs >= span.endMs) {
      return 100;
    }
    const raw = (effectiveTimeMs - span.startMs) / Math.max(1, span.endMs - span.startMs);
    const t = Math.min(1, Math.max(0, raw));
    const eased = 0.75 * t + 0.25 * (t * t * (3 - 2 * t));
    return Math.min(100, Math.max(0, eased * 100));
  });
}
