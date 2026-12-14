import { describe, expect, it } from 'vitest';
import { MidiKaraokeAdapter, parseMidiKaraoke } from './MidiKaraokeAdapter';

function buildMinimalKarBytes(): Uint8Array {
  // Format 0 SMF, 1 track, 480 PPQ, 120 BPM (500000 us/quarter = 1 beat = 500ms)
  const trackEvents = [
    // delta 0: @TBakit Ngayon (14 bytes = 0x0e)
    0x00, 0xff, 0x01, 0x0e, ...Array.from(Buffer.from('@TBakit Ngayon')),
    // delta 0: @TOPM Classics (14 bytes = 0x0e)
    0x00, 0xff, 0x01, 0x0e, ...Array.from(Buffer.from('@TOPM Classics')),
    // delta 0: Note On ch 0 C4 (60) vel 100
    0x00, 0x90, 0x3c, 0x64,
    // delta 0: Lyric "Ka"
    0x00, 0xff, 0x05, 0x02, ...Array.from(Buffer.from('Ka')),
    // delta 480 (0x83 0x60 = 500ms): Lyric "hit"
    0x83, 0x60, 0xff, 0x05, 0x03, ...Array.from(Buffer.from('hit')),
    // delta 480 (1000ms): Note Off C4 + Lyric "/na"
    0x83, 0x60, 0x80, 0x3c, 0x00,
    0x00, 0xff, 0x05, 0x03, ...Array.from(Buffer.from('/na')),
    // End of track
    0x00, 0xff, 0x2f, 0x00,
  ];

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // header len 6
    0x00, 0x00, // format 0
    0x00, 0x01, // 1 track
    0x01, 0xe0, // 480 PPQ
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (trackEvents.length >>> 24) & 0xff,
    (trackEvents.length >>> 16) & 0xff,
    (trackEvents.length >>> 8) & 0xff,
    trackEvents.length & 0xff,
  ];

  return new Uint8Array([...header, ...trackEvents]);
}

describe('MidiKaraokeAdapter & parseMidiKaraoke', () => {
  it('parses SMF .kar metadata, MIDI notes, and syllable-level synced lyrics', () => {
    const parsed = parseMidiKaraoke(buildMinimalKarBytes(), { trackId: 'kar-1' });
    expect(parsed.title).toBe('Bakit Ngayon');
    expect(parsed.artist).toBe('OPM Classics');
    expect(parsed.notes).toHaveLength(1);
    expect(parsed.notes[0]).toMatchObject({
      startMs: 0,
      durationMs: 1000,
      channel: 0,
      note: 60,
    });
    expect(parsed.lyrics.isSynced).toBe(true);
    expect(parsed.lyrics.lines).toHaveLength(2);
    expect(parsed.lyrics.lines[0]?.text).toBe('Kahit');
    expect(parsed.lyrics.lines[0]?.words).toEqual([
      { timeMs: 0, text: 'Ka' },
      { timeMs: 500, text: 'hit' },
    ]);
    expect(parsed.lyrics.lines[1]).toMatchObject({
      timeMs: 1000,
      text: 'na',
    });
  });

  it('loads .kar blob and supports keyShift, tempoRate, seek, and guideMelody toggles', async () => {
    const adapter = new MidiKaraokeAdapter();
    const bytes = buildMinimalKarBytes();
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/midi' });
    adapter.registerBlob('kar-1', blob);

    await adapter.load({
      id: 'kar-1',
      songCode: '10005',
      sourceType: 'local-midi-kar',
      title: 'Bakit Ngayon',
      artist: 'OPM Classics',
      durationMs: 3000,
      syncOffsetMs: 0,
      isFavorite: false,
      createdAt: 1,
    });

    expect(adapter.getDurationMs()).toBe(3000);
    expect(adapter.getExtractedLyrics()?.lines).toHaveLength(2);
    adapter.setKeyShift(2);
    adapter.setTempoRate(1.2);
    adapter.setGuideMelodyEnabled(false);
    adapter.seekTo(500);
    expect(adapter.getCurrentTimeMs()).toBe(500);
    adapter.destroy();
  });
});
