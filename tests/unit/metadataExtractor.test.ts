import { describe, expect, it, vi } from 'vitest';
import {
  detectLocalSourceType,
  extractMetadataFromFilename,
  extractTrackMetadata,
  parseId3v2Tags,
  probeMediaDurationMs,
} from '@/core/storage/metadataExtractor';

function toSynchsafe(value: number): number[] {
  return [(value >> 21) & 0x7f, (value >> 14) & 0x7f, (value >> 7) & 0x7f, value & 0x7f];
}

function toUint32BE(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function buildId3v23Frame(id: string, payload: number[]): number[] {
  const idBytes = Array.from(id).map((ch) => ch.charCodeAt(0));
  return [...idBytes, ...toUint32BE(payload.length), 0x00, 0x00, ...payload];
}

function buildId3v23Buffer(frames: number[][]): ArrayBuffer {
  const body = frames.flat();
  const header = [0x49, 0x44, 0x33, 0x03, 0x00, 0x00, ...toSynchsafe(body.length)];
  return new Uint8Array([...header, ...body]).buffer;
}

describe('metadataExtractor', () => {
  it('parses filename patterns and detects audio vs video sourceType', () => {
    const audioFile = { name: 'Daft Punk - Instant Crush.mp3', type: 'audio/mpeg' };
    expect(detectLocalSourceType(audioFile)).toBe('local-audio');
    expect(extractMetadataFromFilename(audioFile)).toEqual({
      title: 'Instant Crush',
      artist: 'Daft Punk',
      durationMs: 0,
      mimeType: 'audio/mpeg',
    });

    const videoFile = { name: 'Live Encore.mp4', type: '' };
    expect(detectLocalSourceType(videoFile)).toBe('local-video');
    expect(extractMetadataFromFilename(videoFile)).toEqual({
      title: 'Live Encore',
      artist: 'Local File',
      durationMs: 0,
    });
  });

  it('parses ID3v2.3 TIT2, TPE1, TALB, and APIC artwork frames', () => {
    const encoder = new TextEncoder();
    const titlePayload = [0x03, ...encoder.encode('Starlight Stage')];
    const artistPayload = [0x03, ...encoder.encode('Neon Duo')];
    const albumPayload = [0x03, ...encoder.encode('Late Night')];
    const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const apicPayload = [
      0x00,
      ...encoder.encode('image/png'),
      0x00,
      0x03, // Cover (front)
      ...encoder.encode('cover'),
      0x00,
      ...pngBytes,
    ];

    const buffer = buildId3v23Buffer([
      buildId3v23Frame('TIT2', titlePayload),
      buildId3v23Frame('TPE1', artistPayload),
      buildId3v23Frame('TALB', albumPayload),
      buildId3v23Frame('APIC', apicPayload),
    ]);

    const parsed = parseId3v2Tags(buffer);
    expect(parsed.title).toBe('Starlight Stage');
    expect(parsed.artist).toBe('Neon Duo');
    expect(parsed.album).toBe('Late Night');
    expect(parsed.thumbnailUrl?.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('omits oversized APIC artwork cleanly and handles non-ID3 buffers', () => {
    const encoder = new TextEncoder();
    const hugeImage = new Array<number>(520 * 1024).fill(0xab);
    const apicPayload = [0x00, ...encoder.encode('image/jpeg'), 0x00, 0x03, 0x00, ...hugeImage];
    const buffer = buildId3v23Buffer([
      buildId3v23Frame('TIT2', [0x03, ...encoder.encode('Big Cover Track')]),
      buildId3v23Frame('APIC', apicPayload),
    ]);

    const parsed = parseId3v2Tags(buffer);
    expect(parsed.title).toBe('Big Cover Track');
    expect(parsed.thumbnailUrl).toBeUndefined();

    expect(parseId3v2Tags(new Uint8Array([1, 2, 3, 4]).buffer)).toEqual({});
  });

  it('probes duration from loadedmetadata and falls back to 0 on timeout', async () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const fakeAudio = document.createElement('audio');
    Object.defineProperty(fakeAudio, 'duration', { value: 185.42, configurable: true });
    const origCreateElement = document.createElement.bind(document);
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation((tagName) => {
      if (tagName === 'audio') {
        queueMicrotask(() => fakeAudio.dispatchEvent(new Event('loadedmetadata')));
        return fakeAudio;
      }
      return origCreateElement(tagName);
    });

    const blob = new Blob(['audio'], { type: 'audio/mpeg' });
    const durationMs = await probeMediaDurationMs(blob, 'local-audio', 500);
    expect(durationMs).toBe(185420);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-url');

    createElementSpy.mockRestore();
    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();

    const timeoutDuration = await probeMediaDurationMs(blob, 'local-audio', 20);
    expect(timeoutDuration).toBe(0);
  });

  it('extractTrackMetadata merges ID3v2 tags over filename fallback', async () => {
    const encoder = new TextEncoder();
    const id3Buffer = buildId3v23Buffer([
      buildId3v23Frame('TIT2', [0x03, ...encoder.encode('Tag Title')]),
      buildId3v23Frame('TPE1', [0x03, ...encoder.encode('Tag Artist')]),
    ]);
    const file = new File([id3Buffer], 'Filename Artist - Filename Title.mp3', {
      type: 'audio/mpeg',
    });

    const meta = await extractTrackMetadata(file, { durationTimeoutMs: 20 });
    expect(meta.sourceType).toBe('local-audio');
    expect(meta.title).toBe('Tag Title');
    expect(meta.artist).toBe('Tag Artist');
    expect(meta.durationMs).toBe(0);
  });
});
