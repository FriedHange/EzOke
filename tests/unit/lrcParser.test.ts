import { describe, expect, it } from 'vitest';
import { parseLrc, serializeLrc } from '@/core/lyrics/lrcParser';

describe('lrcParser', () => {
  it('parses metadata tags and standard [mm:ss.xx] and [mm:ss.xxx] timestamps', () => {
    const lrc = [
      '[ti:Midnight Stage]',
      '[ar:The Neon Band]',
      '[al:After Hours]',
      '[00:05.25] First line in centiseconds',
      '[01:02.345] Second line in milliseconds',
      '[02:00] Third line without fraction',
    ].join('\n');

    const doc = parseLrc(lrc, { id: 'track-1', trackId: 'track-1' });

    expect(doc.id).toBe('track-1');
    expect(doc.trackId).toBe('track-1');
    expect(doc.title).toBe('Midnight Stage');
    expect(doc.artist).toBe('The Neon Band');
    expect(doc.album).toBe('After Hours');
    expect(doc.isSynced).toBe(true);
    expect(doc.lines).toEqual([
      { timeMs: 5250, text: 'First line in centiseconds' },
      { timeMs: 62345, text: 'Second line in milliseconds' },
      { timeMs: 120000, text: 'Third line without fraction' },
    ]);
  });

  it('expands multi-timestamp chorus lines and sorts chronologically', () => {
    const lrc = [
      '[00:30.00] Verse two',
      '[00:12.00][01:05.50] Sing the chorus together',
      '[00:04.50] Opening line',
    ].join('\n');

    const doc = parseLrc(lrc);

    expect(doc.isSynced).toBe(true);
    expect(doc.lines.map((line) => [line.timeMs, line.text])).toEqual([
      [4500, 'Opening line'],
      [12000, 'Sing the chorus together'],
      [30000, 'Verse two'],
      [65500, 'Sing the chorus together'],
    ]);
  });

  it('applies positive and negative [offset:±ms] header tags accurately', () => {
    const positiveOffset = parseLrc('[offset:+500]\n[00:10.00] Early line\n[00:00.20] Clamped');
    expect(positiveOffset.lines[0].timeMs).toBe(0);
    expect(positiveOffset.lines[1].timeMs).toBe(9500);

    const negativeOffset = parseLrc('[offset:-750]\n[00:10.00] Delayed line');
    expect(negativeOffset.lines[0].timeMs).toBe(10750);
  });

  it('parses Enhanced LRC <mm:ss.xx> word timestamps and shifts repeated chorus words', () => {
    const elrc = [
      '[00:12.00][01:02.00] <00:12.00>Hello <00:12.45>world <00:13.10>tonight<00:14.00>',
    ].join('\n');

    const doc = parseLrc(elrc);

    expect(doc.isSynced).toBe(true);
    expect(doc.lines).toHaveLength(2);

    expect(doc.lines[0]).toEqual({
      timeMs: 12000,
      endTimeMs: 14000,
      text: 'Hello world tonight',
      words: [
        { timeMs: 12000, text: 'Hello' },
        { timeMs: 12450, text: 'world' },
        { timeMs: 13100, text: 'tonight' },
      ],
    });

    expect(doc.lines[1]).toEqual({
      timeMs: 62000,
      endTimeMs: 64000,
      text: 'Hello world tonight',
      words: [
        { timeMs: 62000, text: 'Hello' },
        { timeMs: 62450, text: 'world' },
        { timeMs: 63100, text: 'tonight' },
      ],
    });
  });

  it('handles empty lines, malformed tags, BOM, and plain-text-only input gracefully', () => {
    const plain = parseLrc('\uFEFF\n\nJust plain lyrics\n[99:99.00] Bad seconds\n[unclosed\n');
    expect(plain.isSynced).toBe(false);
    expect(plain.lines).toEqual([]);
    expect(plain.plainText).toContain('Just plain lyrics');

    const empty = parseLrc('   \r\n  ');
    expect(empty.isSynced).toBe(false);
    expect(empty.lines).toEqual([]);
    expect(empty.plainText).toBe('');

    const mixed = parseLrc(
      '[re:KaraokeTool]\n[offset:not-a-number]\n[00:05.00] Valid line\n[ab:cd.ef] Bad',
    );
    expect(mixed.isSynced).toBe(true);
    expect(mixed.lines).toEqual([{ timeMs: 5000, text: 'Valid line' }]);
  });

  it('round-trips parseLrc(serializeLrc(doc)) without losing timestamps or metadata', () => {
    const original = parseLrc(
      [
        '[ti:Round Trip Song]',
        '[ar:Studio Artist]',
        '[al:Sessions]',
        '[00:08.10] Standard centiseconds',
        '[00:15.234] Exact milliseconds preserved',
        '[00:22.00] <00:22.00>Word <00:22.35>by <00:22.70>word<00:24.00>',
      ].join('\n'),
      { id: 'doc-rt', trackId: 'track-rt' },
    );

    const serialized = serializeLrc(original);
    const reparsed = parseLrc(serialized, { id: 'doc-rt', trackId: 'track-rt' });

    expect(reparsed.title).toBe(original.title);
    expect(reparsed.artist).toBe(original.artist);
    expect(reparsed.album).toBe(original.album);
    expect(reparsed.isSynced).toBe(true);
    expect(reparsed.lines).toEqual(original.lines);
  });

  it('serializes unsynced plain-text LyricsDocument cleanly', () => {
    const unsynced = parseLrc('Line one\nLine two', {
      title: 'Acoustic',
      artist: 'Solo',
    });
    const serialized = serializeLrc(unsynced);
    expect(serialized).toContain('[ti:Acoustic]');
    expect(serialized).toContain('[ar:Solo]');
    expect(serialized).toContain('Line one\nLine two');
  });
});
