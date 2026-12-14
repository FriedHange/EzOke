import { describe, expect, it } from 'vitest';
import {
  buildSyllableSweepWords,
  buildSweepWords,
  computeWordSweepPcts,
  countWordSyllables,
  getPunctuationPauseUnits,
  splitWordIntoSyllables,
} from '@/core/lyrics/sweepTiming';
import type { LyricLine } from '@/types/lyrics';

describe('sweepTiming', () => {
  it('estimates syllables for English and Filipino/OPM words plus punctuation pause weight', () => {
    expect(countWordSyllables('time')).toBe(1);
    expect(countWordSyllables('love')).toBe(1);
    expect(countWordSyllables('forever')).toBe(3);
    expect(countWordSyllables('bahay')).toBe(2);
    expect(countWordSyllables('tadhana')).toBe(3);
    expect(countWordSyllables('pangako')).toBe(3);

    expect(getPunctuationPauseUnits('hello')).toBe(0);
    expect(getPunctuationPauseUnits('hello,')).toBe(1);
    expect(getPunctuationPauseUnits('tonight!')).toBe(1.5);
  });

  it('uses exact ELRC/.kar word timestamps when words[] is populated', () => {
    const elrcLine: LyricLine = {
      timeMs: 10000,
      endTimeMs: 13000,
      text: 'Hello world tonight',
      words: [
        { timeMs: 10000, text: 'Hello' },
        { timeMs: 10800, text: 'world' },
        { timeMs: 11800, text: 'tonight' },
      ],
    };

    const spans = buildSweepWords(elrcLine, 15000);
    expect(spans).toEqual([
      { text: 'Hello', startMs: 10000, endMs: 10800 },
      { text: 'world', startMs: 10800, endMs: 11800 },
      { text: 'tonight', startMs: 11800, endMs: 13000 },
    ]);

    expect(computeWordSweepPcts(spans, 10400)).toEqual([50, 0, 0]);
    expect(computeWordSweepPcts(spans, 11300)).toEqual([100, 50, 0]);
    expect(computeWordSweepPcts(spans, 13000)).toEqual([100, 100, 100]);
  });

  it('caps standard LRC line sweep to natural singing tempo so long gaps do not crawl', () => {
    const shortLineLongGap: LyricLine = {
      timeMs: 10000,
      text: 'I love you',
    };

    // Next line is 12 seconds later; active sweep must finish well before 22000ms
    const spans = buildSweepWords(shortLineLongGap, 22000);
    expect(spans).toHaveLength(3);
    const totalSpanMs = spans[2]!.endMs - spans[0]!.startMs;
    expect(totalSpanMs).toBeGreaterThanOrEqual(1200);
    expect(totalSpanMs).toBeLessThan(3000);
  });

  it('keeps wrapped line-2 words strictly at 0% while line-1 words sweep sequentially', () => {
    const wrappedLine: LyricLine = {
      timeMs: 5000,
      text: 'First line words keep singing before the second line starts',
    };

    const spans = buildSweepWords(wrappedLine, 12000);
    expect(spans).toHaveLength(10);

    // Mid-way through word 0: words 1..9 must all be strictly 0%
    const midWord0 = (spans[0]!.startMs + spans[0]!.endMs) / 2;
    const pctsAtWord0 = computeWordSweepPcts(spans, midWord0);
    expect(pctsAtWord0[0]).toBeCloseTo(50, 1);
    for (let i = 1; i < pctsAtWord0.length; i += 1) {
      expect(pctsAtWord0[i]).toBe(0);
    }

    // Mid-way through word 3: words 0..2 are 100%, word 3 is ~50%, words 4..9 are 0%
    const midWord3 = (spans[3]!.startMs + spans[3]!.endMs) / 2;
    const pctsAtWord3 = computeWordSweepPcts(spans, midWord3);
    expect(pctsAtWord3.slice(0, 3)).toEqual([100, 100, 100]);
    expect(pctsAtWord3[3]).toBeCloseTo(50, 1);
    for (let i = 4; i < pctsAtWord3.length; i += 1) {
      expect(pctsAtWord3[i]).toBe(0);
    }
  });

  it('splits English & Filipino words losslessly into syllables and builds syllable sweep spans', () => {
    const words = ['Pantropiko', 'nasilayan', 'tadhana', 'forever', 'memories', 'inside', 'Hello!'];
    for (const w of words) {
      const syls = splitWordIntoSyllables(w);
      expect(syls.join('')).toBe(w);
      expect(syls.length).toBeGreaterThanOrEqual(2);
    }

    const lineOnly: LyricLine = { timeMs: 1000, text: 'Pantropiko forever' };
    const spans = buildSyllableSweepWords(lineOnly, 4000);
    expect(spans.length).toBeGreaterThanOrEqual(5);
    expect(spans[0]!.joinNext).toBe(true);

    const longWordLine: LyricLine = {
      timeMs: 1000,
      text: 'Pantropiko',
      words: [{ timeMs: 1000, endTimeMs: 2600, text: 'Pantropiko' }],
    };
    const subdivided = buildSyllableSweepWords(longWordLine, 3000);
    expect(subdivided.length).toBeGreaterThanOrEqual(3);
    expect(subdivided.map((s) => s.text).join('')).toBe('Pantropiko');
    expect(subdivided[0]!.startMs).toBe(1000);
    expect(subdivided[subdivided.length - 1]!.endMs).toBe(2600);
  });

  it('paces dense 3-line wrapped lyrics cleanly across breath commas without trailing lag', () => {
    const denseThreeLine: LyricLine = {
      timeMs: 10000,
      text: 'And just when I thought I was over you, now every single memory comes rushing back, right on time',
    };
    const spans = buildSyllableSweepWords(denseThreeLine, 16500);
    expect(spans.length).toBeGreaterThanOrEqual(20);
    expect(spans[0]!.startMs).toBe(10000);
    const lastSpan = spans[spans.length - 1]!;
    expect(lastSpan.endMs).toBeLessThanOrEqual(16500);

    // Every subsequent span must start monotonically at or after the prior span ended
    for (let i = 1; i < spans.length; i += 1) {
      expect(spans[i]!.startMs).toBeGreaterThanOrEqual(spans[i - 1]!.endMs);
    }

    // Comma word should finish sweeping before the silent breath pause to the next clause
    const youCommaIdx = spans.findIndex((s) => s.text.includes('you,'));
    expect(youCommaIdx).toBeGreaterThan(0);
    const gapAfterComma = spans[youCommaIdx + 1]!.startMs - spans[youCommaIdx]!.endMs;
    expect(gapAfterComma).toBeGreaterThan(5);
  });

  it('preserves upstream TTML syllables while subdividing standalone long words and multi-word spans', () => {
    const mixedLine: LyricLine = {
      timeMs: 11000,
      endTimeMs: 16000,
      text: 'nasilayan panahon the dark',
      words: [
        { timeMs: 11073, endTimeMs: 11684, text: 'nasi', joinNext: true },
        { timeMs: 11684, endTimeMs: 12228, text: 'la', joinNext: true },
        { timeMs: 12228, endTimeMs: 12941, text: 'yan' },
        { timeMs: 13200, endTimeMs: 14400, text: 'panahon' },
        { timeMs: 14500, endTimeMs: 16000, text: 'the dark' },
      ],
    };

    const spans = buildSyllableSweepWords(mixedLine, 17000);

    // First 3 upstream syllable tokens remain untouched with exact timestamps
    expect(spans[0]).toEqual({ text: 'nasi', startMs: 11073, endMs: 11684, joinNext: true });
    expect(spans[1]).toEqual({ text: 'la', startMs: 11684, endMs: 12228, joinNext: true });
    expect(spans[2]).toEqual({ text: 'yan', startMs: 12228, endMs: 12941 });

    // Standalone long word "panahon" (1200ms) is subdivided into joined syllables
    const panahonSpans = spans.slice(3, -2);
    expect(panahonSpans.length).toBeGreaterThanOrEqual(2);
    expect(panahonSpans.map((s) => s.text).join('')).toBe('panahon');
    expect(panahonSpans[0]!.joinNext).toBe(true);
    expect(panahonSpans[0]!.startMs).toBe(13200);
    expect(panahonSpans[panahonSpans.length - 1]!.endMs).toBe(14400);

    // Multi-word span "the dark" is split into separate sequential words
    const tail = spans.slice(-2);
    expect(tail.map((s) => s.text)).toEqual(['the', 'dark']);
    expect(tail[0]!.startMs).toBe(14500);
    expect(tail[1]!.endMs).toBe(16000);
  });
});
