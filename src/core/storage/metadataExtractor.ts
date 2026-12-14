import { parseMidiKaraoke } from '@/core/adapters/MidiKaraokeAdapter';
import type { LocalTrackMetadata, MediaSourceType } from '@/types/track';

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.m4v', '.ogv', '.avi']);
const MIDI_EXTENSIONS = new Set(['.kar', '.mid', '.midi']);
const MAX_ID3_TAG_BYTES = 2 * 1024 * 1024;
const MAX_ARTWORK_BYTES = 512 * 1024;
const DEFAULT_DURATION_TIMEOUT_MS = 2500;

export interface ExtractedTrackMetadata extends LocalTrackMetadata {
  sourceType: Extract<MediaSourceType, 'local-audio' | 'local-video' | 'local-midi-kar'>;
  thumbnailUrl?: string;
}

export interface Id3v2Metadata {
  title?: string;
  artist?: string;
  album?: string;
  thumbnailUrl?: string;
}

function getExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';
}

export function stripFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
}

export function detectLocalSourceType(
  file: Pick<File, 'name' | 'type'>,
): Extract<MediaSourceType, 'local-audio' | 'local-video' | 'local-midi-kar'> {
  const ext = getExtension(file.name);
  if (MIDI_EXTENSIONS.has(ext) || file.type === 'audio/midi' || file.type === 'audio/x-midi') {
    return 'local-midi-kar';
  }
  if (file.type.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) {
    return 'local-video';
  }
  return 'local-audio';
}

/**
 * Derive initial title and artist metadata from a local filename (e.g. "Artist - Song.mp3").
 */
export function extractMetadataFromFilename(file: Pick<File, 'name' | 'type'>): LocalTrackMetadata {
  const baseName = stripFileExtension(file.name).trim();
  const separatorMatch = /^(.+?)\s+[-–—]\s+(.+)$/.exec(baseName);

  const artist = separatorMatch ? separatorMatch[1].trim() : 'Local File';
  const title = separatorMatch ? separatorMatch[2].trim() : baseName || 'Untitled Track';

  return {
    title,
    artist,
    durationMs: 0,
    ...(file.type ? { mimeType: file.type } : {}),
  };
}

function readSynchsafeUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readUint24BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 16) + (bytes[offset + 1] << 8) + bytes[offset + 2];
}

function removeUnsynchronization(bytes: Uint8Array): Uint8Array {
  const output: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    output.push(bytes[i]);
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i += 1;
    }
  }
  return new Uint8Array(output);
}

function decodeTextBytes(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) {
    return '';
  }

  let text: string;
  try {
    if (encoding === 0) {
      text = new TextDecoder('iso-8859-1').decode(bytes);
    } else if (encoding === 1) {
      if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
      } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
      } else {
        text = new TextDecoder('utf-16le').decode(bytes);
      }
    } else if (encoding === 2) {
      text = new TextDecoder('utf-16be').decode(bytes);
    } else {
      text = new TextDecoder('utf-8').decode(bytes);
    }
  } catch {
    let fallback = '';
    for (let i = 0; i < bytes.length; i += 1) {
      if (bytes[i] !== 0) {
        fallback += String.fromCharCode(bytes[i]);
      }
    }
    text = fallback;
  }

  return text.replace(/\0+$/g, '').trim();
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function parseApicFrame(payload: Uint8Array): string | undefined {
  if (payload.length < 4 || typeof btoa !== 'function') {
    return undefined;
  }

  const encoding = payload[0];
  let cursor = 1;

  let mimeEnd = cursor;
  while (mimeEnd < payload.length && payload[mimeEnd] !== 0) {
    mimeEnd += 1;
  }
  if (mimeEnd >= payload.length) {
    return undefined;
  }

  let mimeType = decodeTextBytes(payload.subarray(cursor, mimeEnd), 0).toLowerCase();
  if (mimeType === 'jpg' || mimeType === 'jpeg') {
    mimeType = 'image/jpeg';
  } else if (mimeType === 'png') {
    mimeType = 'image/png';
  } else if (mimeType === '' || mimeType === '-->') {
    return undefined;
  }

  if (!mimeType.startsWith('image/')) {
    return undefined;
  }

  // Skip NUL + picture type byte
  cursor = mimeEnd + 2;
  if (cursor >= payload.length) {
    return undefined;
  }

  // Skip null-terminated description (2-byte terminator for UTF-16 encodings 1 & 2)
  if (encoding === 1 || encoding === 2) {
    while (cursor + 1 < payload.length && (payload[cursor] !== 0 || payload[cursor + 1] !== 0)) {
      cursor += 2;
    }
    cursor += 2;
  } else {
    while (cursor < payload.length && payload[cursor] !== 0) {
      cursor += 1;
    }
    cursor += 1;
  }

  if (cursor >= payload.length) {
    return undefined;
  }

  const imageBytes = payload.subarray(cursor);
  if (imageBytes.length === 0 || imageBytes.length > MAX_ARTWORK_BYTES) {
    return undefined;
  }

  return `data:${mimeType};base64,${bytesToBase64(imageBytes)}`;
}

/**
 * Parse ID3v2.2 / v2.3 / v2.4 tags (TIT2, TPE1, TALB, APIC) from a binary buffer.
 */
export function parseId3v2Tags(buffer: ArrayBuffer): Id3v2Metadata {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 10) {
    return {};
  }

  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
    return {};
  }

  const version = bytes[3];
  if (version < 2 || version > 4) {
    return {};
  }

  const flags = bytes[5];
  const tagSize = readSynchsafeUint32(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let tagBody: Uint8Array = bytes.subarray(10, tagEnd);
  if (version !== 4 && (flags & 0x80) !== 0) {
    tagBody = removeUnsynchronization(tagBody);
  }

  let offset = 0;

  // Skip extended header when present in v2.3 / v2.4
  if ((flags & 0x40) !== 0 && tagBody.length >= 4) {
    if (version === 3) {
      const extSize = readUint32BE(tagBody, 0);
      offset = Math.min(tagBody.length, 4 + extSize);
    } else if (version === 4) {
      const extSize = readSynchsafeUint32(tagBody, 0);
      offset = Math.min(tagBody.length, extSize);
    }
  }

  const result: Id3v2Metadata = {};
  const headerLen = version === 2 ? 6 : 10;

  while (offset + headerLen <= tagBody.length) {
    if (tagBody[offset] === 0) {
      break;
    }

    let frameId: string;
    let frameSize: number;
    let frameUnsync = false;

    if (version === 2) {
      frameId = String.fromCharCode(tagBody[offset], tagBody[offset + 1], tagBody[offset + 2]);
      frameSize = readUint24BE(tagBody, offset + 3);
    } else {
      frameId = String.fromCharCode(
        tagBody[offset],
        tagBody[offset + 1],
        tagBody[offset + 2],
        tagBody[offset + 3],
      );
      frameSize =
        version === 4
          ? readSynchsafeUint32(tagBody, offset + 4)
          : readUint32BE(tagBody, offset + 4);
      frameUnsync = version === 4 && (tagBody[offset + 9] & 0x02) !== 0;
    }

    offset += headerLen;

    if (frameSize <= 0 || offset + frameSize > tagBody.length) {
      break;
    }

    let payload: Uint8Array = tagBody.subarray(offset, offset + frameSize);
    offset += frameSize;

    if (frameUnsync) {
      payload = removeUnsynchronization(payload);
    }

    if (frameId === 'TIT2' || frameId === 'TT2') {
      const title = decodeTextBytes(payload.subarray(1), payload[0]);
      if (title.length > 0) {
        result.title = title;
      }
    } else if (frameId === 'TPE1' || frameId === 'TP1') {
      const artist = decodeTextBytes(payload.subarray(1), payload[0]);
      if (artist.length > 0) {
        result.artist = artist;
      }
    } else if (frameId === 'TALB' || frameId === 'TAL') {
      const album = decodeTextBytes(payload.subarray(1), payload[0]);
      if (album.length > 0) {
        result.album = album;
      }
    } else if (frameId === 'APIC' && !result.thumbnailUrl) {
      const art = parseApicFrame(payload);
      if (art) {
        result.thumbnailUrl = art;
      }
    }
  }

  return result;
}

async function readId3v2FromFile(file: File): Promise<Id3v2Metadata> {
  if (typeof file.slice !== 'function' || file.size < 10) {
    return {};
  }

  try {
    const headerBuffer = await file.slice(0, 10).arrayBuffer();
    const headerBytes = new Uint8Array(headerBuffer);
    if (headerBytes[0] !== 0x49 || headerBytes[1] !== 0x44 || headerBytes[2] !== 0x33) {
      return {};
    }

    const tagSize = readSynchsafeUint32(headerBytes, 6);
    const totalToRead = Math.min(file.size, 10 + tagSize, MAX_ID3_TAG_BYTES);
    const tagBuffer = await file.slice(0, totalToRead).arrayBuffer();
    return parseId3v2Tags(tagBuffer);
  } catch {
    return {};
  }
}

/**
 * Probe media duration in ms using a temporary HTMLAudioElement / HTMLVideoElement.
 * Falls back safely to 0 on timeout or unsupported headless environments.
 */
export function probeMediaDurationMs(
  file: Blob,
  sourceType: Extract<MediaSourceType, 'local-audio' | 'local-video'>,
  timeoutMs = DEFAULT_DURATION_TIMEOUT_MS,
): Promise<number> {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return Promise.resolve(0);
  }

  return new Promise((resolve) => {
    const element =
      sourceType === 'local-video'
        ? document.createElement('video')
        : document.createElement('audio');
    element.preload = 'metadata';

    let objectUrl = '';
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const finish = (durationMs: number) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      element.removeEventListener('loadedmetadata', handleLoadedMetadata);
      element.removeEventListener('error', handleError);
      element.removeAttribute('src');
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      resolve(durationMs);
    };

    const handleLoadedMetadata = () => {
      const durationSec = element.duration;
      const ms =
        Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : 0;
      finish(ms);
    };

    const handleError = () => {
      finish(0);
    };

    timerId = setTimeout(() => finish(0), timeoutMs);
    element.addEventListener('loadedmetadata', handleLoadedMetadata);
    element.addEventListener('error', handleError);

    try {
      objectUrl = URL.createObjectURL(file);
      element.src = objectUrl;
    } catch {
      finish(0);
    }
  });
}

/**
 * Extract filename, ID3v2 tags, artwork, and duration metadata from a local audio/video file.
 */
export async function extractTrackMetadata(
  file: File,
  options?: { durationTimeoutMs?: number },
): Promise<ExtractedTrackMetadata> {
  const sourceType = detectLocalSourceType(file);
  const filenameMeta = extractMetadataFromFilename(file);

  if (sourceType === 'local-midi-kar') {
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseMidiKaraoke(new Uint8Array(buffer), {
        title: filenameMeta.title,
        artist: filenameMeta.artist === 'Local File' ? undefined : filenameMeta.artist,
      });
      return {
        sourceType: 'local-midi-kar',
        title: parsed.title || filenameMeta.title,
        artist: parsed.artist || filenameMeta.artist,
        durationMs: parsed.durationMs,
        mimeType: file.type || 'audio/midi',
      };
    } catch {
      return {
        sourceType: 'local-midi-kar',
        title: filenameMeta.title,
        artist: filenameMeta.artist,
        durationMs: 0,
        mimeType: file.type || 'audio/midi',
      };
    }
  }

  const [id3Meta, durationMs] = await Promise.all([
    sourceType === 'local-audio' ? readId3v2FromFile(file) : Promise.resolve<Id3v2Metadata>({}),
    probeMediaDurationMs(file, sourceType, options?.durationTimeoutMs),
  ]);

  const title = id3Meta.title || filenameMeta.title;
  const artist = id3Meta.artist || filenameMeta.artist;
  const album = id3Meta.album || filenameMeta.album;

  return {
    sourceType,
    title,
    artist,
    ...(album ? { album } : {}),
    durationMs,
    ...(file.type ? { mimeType: file.type } : {}),
    ...(id3Meta.thumbnailUrl ? { thumbnailUrl: id3Meta.thumbnailUrl } : {}),
  };
}
