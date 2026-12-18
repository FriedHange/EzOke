import { describe, expect, it } from 'vitest';
import {
  computeAutoDurationOffsetMs,
  computeEffectiveTimeMs,
  findActiveLineIndex,
  findActiveWordIndex,
  getInstrumentalGapInfo,
} from '@/core/lyrics/syncEngine';
import type { LyricLine } from '@/types/lyrics';

const SAMPLE_LINES: LyricLine[] = [
  {
    timeMs: 10000,
    endTimeMs: 14000,
    text: 'First line here',
    words: [
      { timeMs: 10000, text: 'First' },
      { timeMs: 11200, text: 'line' },
      { timeMs: 12500, text: 'here' },
    ],
  },
  { timeMs: 15000, endTimeMs: 18000, text: 'Second line here' },
  { timeMs: 28000, endTimeMs: 32000, text: 'After instrumental break' },
  { timeMs: 33000, text: 'Final line' },
];

const LONG_GAP_LINES: LyricLine[] = [
  { timeMs: 14000, endTimeMs: 18000, text: 'First line after long intro' },
  { timeMs: 32000, endTimeMs: 36000, text: 'After long instrumental break' },
  { timeMs: 38000, text: 'Final line' },
];

describe('syncEngine', () => {
  it('returns -1 before first line, exact index during line, and last index after final line', () => {
    expect(findActiveLineIndex([], 5000)).toBe(-1);
    expect(findActiveLineIndex(SAMPLE_LINES, Number.NaN)).toBe(-1);
    expect(findActiveLineIndex(SAMPLE_LINES, 0)).toBe(-1);
    expect(findActiveLineIndex(SAMPLE_LINES, 9999)).toBe(-1);

    expect(findActiveLineIndex(SAMPLE_LINES, 10000)).toBe(0);
    expect(findActiveLineIndex(SAMPLE_LINES, 14999)).toBe(0);
    expect(findActiveLineIndex(SAMPLE_LINES, 15000)).toBe(1);
    expect(findActiveLineIndex(SAMPLE_LINES, 28000)).toBe(2);
    expect(findActiveLineIndex(SAMPLE_LINES, 33000)).toBe(3);
    expect(findActiveLineIndex(SAMPLE_LINES, 120000)).toBe(3);
  });

  it('shifts lookup deterministically with positive and negative syncOffsetMs', () => {
    // Track at 9600ms + 500ms offset = 10100ms -> activates line at 10000ms earlier
    const earlierTime = computeEffectiveTimeMs(9600, 500);
    expect(earlierTime).toBe(10100);
    expect(findActiveLineIndex(SAMPLE_LINES, earlierTime)).toBe(0);

    // Track at 10200ms - 500ms offset = 9700ms -> still before first line
    const laterTime = computeEffectiveTimeMs(10200, -500);
    expect(laterTime).toBe(9700);
    expect(findActiveLineIndex(SAMPLE_LINES, laterTime)).toBe(-1);

    // Large 10s+ offsets (+/-15s, +/-30s) remain linear and accurate
    const delayed15s = computeEffectiveTimeMs(25500, -15000);
    expect(delayed15s).toBe(10500);
    expect(findActiveLineIndex(SAMPLE_LINES, delayed15s)).toBe(0);

    const earlyNegative = computeEffectiveTimeMs(4000, -20000);
    expect(earlyNegative).toBe(-16000);
    expect(findActiveLineIndex(SAMPLE_LINES, earlyNegative)).toBe(-1);
    const delayedIntro = getInstrumentalGapInfo(SAMPLE_LINES, earlyNegative);
    expect(delayedIntro.isInstrumental).toBe(true);
    expect(delayedIntro.remainingMs).toBe(26000);
    expect(delayedIntro.progress).toBe(0);

    const advanced20s = computeEffectiveTimeMs(13500, 20000);
    expect(advanced20s).toBe(33500);
    expect(findActiveLineIndex(SAMPLE_LINES, advanced20s)).toBe(3);
  });

  it('resolves Enhanced LRC active word index via binary search', () => {
    const elrcLine = SAMPLE_LINES[0];
    const plainLine = SAMPLE_LINES[1];

    expect(findActiveWordIndex(plainLine, 15500)).toBe(-1);
    expect(findActiveWordIndex(null, 10000)).toBe(-1);
    expect(findActiveWordIndex(elrcLine, 9999)).toBe(-1);
    expect(findActiveWordIndex(elrcLine, 10000)).toBe(0);
    expect(findActiveWordIndex(elrcLine, 11199)).toBe(0);
    expect(findActiveWordIndex(elrcLine, 11200)).toBe(1);
    expect(findActiveWordIndex(elrcLine, 12500)).toBe(2);
    expect(findActiveWordIndex(elrcLine, 13999)).toBe(2);
  });

  it('detects intro and inter-line instrumental breaks strictly > 10000ms and clears outro', () => {
    // Exactly 10s intro (0 -> 10000ms) does not exceed 10s threshold -> not instrumental
    expect(getInstrumentalGapInfo(SAMPLE_LINES, 2500).isInstrumental).toBe(false);

    // Long intro gap: 0 -> 14000ms (> 10s)
    const intro = getInstrumentalGapInfo(LONG_GAP_LINES, 3500);
    expect(intro.isInstrumental).toBe(true);
    expect(intro.isOutro).toBe(false);
    expect(intro.gapStartMs).toBe(0);
    expect(intro.gapEndMs).toBe(14000);
    expect(intro.remainingMs).toBe(10500);
    expect(intro.progress).toBeCloseTo(0.25);
    expect(intro.nextLineIndex).toBe(0);

    // During line 0..1 (short 1s gap between 14000 and 15000) -> not instrumental
    expect(getInstrumentalGapInfo(SAMPLE_LINES, 14500).isInstrumental).toBe(false);

    // Long inter-line gap between 18000 (+ 500ms grace = 18500) and 32000 (13.5s > 10s)
    const midBreak = getInstrumentalGapInfo(LONG_GAP_LINES, 25250);
    expect(midBreak.isInstrumental).toBe(true);
    expect(midBreak.isOutro).toBe(false);
    expect(midBreak.gapStartMs).toBe(18500);
    expect(midBreak.gapEndMs).toBe(32000);
    expect(midBreak.durationMs).toBe(13500);
    expect(midBreak.remainingMs).toBe(6750);
    expect(midBreak.progress).toBeCloseTo(0.5);
    expect(midBreak.nextLineIndex).toBe(1);

    // While singing line 0 (14000..18000 before endTimeMs) -> not instrumental yet
    expect(getInstrumentalGapInfo(LONG_GAP_LINES, 16000).isInstrumental).toBe(false);

    // After final line finishes singing + outro grace -> marks outro pause to clear lyrics
    const outro = getInstrumentalGapInfo(LONG_GAP_LINES, 50000);
    expect(outro.isInstrumental).toBe(true);
    expect(outro.isOutro).toBe(true);
    expect(outro.nextLineIndex).toBe(-1);
  });

  it('treats empty spacer cues as instrumental break markers', () => {
    const withSpacer: LyricLine[] = [
      { timeMs: 5000, text: 'Verse' },
      { timeMs: 9000, text: '' },
      { timeMs: 21000, text: 'Bridge' },
    ];

    const gap = getInstrumentalGapInfo(withSpacer, 15000);
    expect(gap.isInstrumental).toBe(true);
    expect(gap.gapStartMs).toBe(9000);
    expect(gap.gapEndMs).toBe(21000);
    expect(gap.nextLineIndex).toBe(2);
  });

  it('computes automatic duration-mismatch delay/advance offset bounded to +/-10s', () => {
    // Track matches within 1.5s -> 0 offset
    expect(computeAutoDurationOffsetMs(181000, 180)).toBe(0);
    // YouTube karaoke video is 5s longer (e.g. 5s intro slate) -> delay lyrics by -5000ms
    expect(computeAutoDurationOffsetMs(185000, 180)).toBe(-5000);
    // Video is 3s shorter than official track -> advance lyrics by +3000ms
    expect(computeAutoDurationOffsetMs(177000, 180)).toBe(3000);
    // Clamped at +/-10000ms for 15s difference
    expect(computeAutoDurationOffsetMs(195000, 180)).toBe(-10000);
    // Huge >30s mismatch (different remix/medley) -> 0
    expect(computeAutoDurationOffsetMs(240000, 180)).toBe(0);
  });
});
