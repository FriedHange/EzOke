import { describe, expect, it } from 'vitest';
import { parseMidiKaraoke } from '@/core/adapters/MidiKaraokeAdapter';
import {
  STARTER_SONGBOOK_COUNT,
  createStarterSongbookEntries,
} from '@/core/storage/starterSongbook';

describe('starterSongbook', () => {
  it('generates 10 playable .kar MIDI tracks (10001-10010) with multi-channel notes and synced word lyrics', async () => {
    const entries = createStarterSongbookEntries();
    expect(entries).toHaveLength(STARTER_SONGBOOK_COUNT);
    expect(STARTER_SONGBOOK_COUNT).toBe(10);

    const seenCodes = new Set<string>();
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]!;
      const expectedCode = String(10001 + i);
      expect(entry.track.songCode).toBe(expectedCode);
      expect(entry.track.sourceType).toBe('local-midi-kar');
      expect(entry.track.durationMs).toBeGreaterThanOrEqual(15000);
      expect(seenCodes.has(entry.track.songCode)).toBe(false);
      seenCodes.add(entry.track.songCode);

      const bytes = new Uint8Array(await entry.blob.arrayBuffer());
      const parsed = parseMidiKaraoke(bytes, {
        title: entry.track.title,
        artist: entry.track.artist,
        trackId: entry.track.id,
      });

      expect(parsed.durationMs).toBeGreaterThanOrEqual(15000);
      expect(parsed.notes.length).toBeGreaterThan(10);
      const channels = new Set(parsed.notes.map((n) => n.channel));
      expect(channels.has(0)).toBe(true); // Melody
      expect(channels.has(1)).toBe(true); // Chords
      expect(channels.has(2)).toBe(true); // Bass

      expect(parsed.lyrics.isSynced).toBe(true);
      expect(parsed.lyrics.lines.length).toBeGreaterThanOrEqual(2);
      for (const line of parsed.lyrics.lines) {
        expect(line.words?.length ?? 0).toBeGreaterThan(0);
      }
    }
  });
});
