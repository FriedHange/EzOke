import type { LyricLine, LyricWord, LyricsDocument } from '@/types/lyrics';
import type { MediaSourceType, Track } from '@/types/track';
import type { BlobResolver } from './LocalMediaAdapter';
import type { MediaSourceAdapter } from './MediaSourceAdapter';

export interface MidiNoteEvent {
  startMs: number;
  durationMs: number;
  channel: number;
  note: number;
  velocity: number;
  program: number;
}

export interface ParsedMidiKaraoke {
  title: string;
  artist: string;
  durationMs: number;
  melodyChannel: number;
  notes: MidiNoteEvent[];
  lyrics: LyricsDocument;
}

interface RawTempoEvent {
  tick: number;
  usPerQuarter: number;
}

interface RawLyricEvent {
  tick: number;
  text: string;
}

interface RawNoteSpan {
  startTick: number;
  endTick: number;
  channel: number;
  note: number;
  velocity: number;
  program: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) >>> 0) +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)
  );
}

function readVarLen(bytes: Uint8Array, startOffset: number): { value: number; nextOffset: number } {
  let value = 0;
  let offset = startOffset;
  for (let i = 0; i < 4 && offset < bytes.length; i += 1) {
    const byte = bytes[offset] ?? 0;
    offset += 1;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      break;
    }
  }
  return { value, nextOffset: offset };
}

function decodeMidiText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    let out = '';
    for (let i = 0; i < bytes.length; i += 1) {
      out += String.fromCharCode(bytes[i] ?? 0);
    }
    return out;
  }
}

function buildTicksToMs(
  tempos: RawTempoEvent[],
  division: number,
): (tick: number) => number {
  const isSmpte = (division & 0x8000) !== 0;
  if (isSmpte) {
    const rawFps = 256 - ((division >> 8) & 0xff);
    const fps = rawFps === 29 ? 29.97 : rawFps || 24;
    const ticksPerFrame = (division & 0xff) || 40;
    const msPerTick = 1000 / (fps * ticksPerFrame);
    return (tick: number) => tick * msPerTick;
  }

  const ppq = Math.max(1, division);
  const sorted = [...tempos].sort((a, b) => a.tick - b.tick);
  const segments: Array<{ startTick: number; startMs: number; usPerQuarter: number }> = [];

  let currentTick = 0;
  let currentMs = 0;
  let currentTempo = 500000; // Default 120 BPM

  for (const event of sorted) {
    if (event.tick > currentTick) {
      currentMs += ((event.tick - currentTick) * (currentTempo / 1000)) / ppq;
      currentTick = event.tick;
    }
    currentTempo = event.usPerQuarter;
    segments.push({ startTick: currentTick, startMs: currentMs, usPerQuarter: currentTempo });
  }

  if (segments.length === 0) {
    segments.push({ startTick: 0, startMs: 0, usPerQuarter: 500000 });
  }

  return (tick: number): number => {
    let lo = 0;
    let hi = segments.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (segments[mid]!.startTick <= tick) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const seg = segments[idx]!;
    return seg.startMs + ((tick - seg.startTick) * (seg.usPerQuarter / 1000)) / ppq;
  };
}

function buildLyricsDocument(
  rawEvents: RawLyricEvent[],
  ticksToMs: (tick: number) => number,
  options: { title: string; artist: string; trackId?: string },
): LyricsDocument {
  const sorted = [...rawEvents].sort((a, b) => a.tick - b.tick);
  const lines: LyricLine[] = [];
  let currentWords: LyricWord[] = [];
  let currentText = '';

  const flushLine = () => {
    const trimmed = currentText.replace(/\s+/g, ' ').trim();
    if (trimmed.length > 0 && currentWords.length > 0) {
      lines.push({
        timeMs: currentWords[0]!.timeMs,
        text: trimmed,
        words: currentWords,
      });
    }
    currentWords = [];
    currentText = '';
  };

  for (const event of sorted) {
    const timeMs = Math.round(ticksToMs(event.tick));
    let chunk = event.text.replace(/\r/g, '');
    if (!chunk) {
      continue;
    }

    const startsNewLine =
      chunk.startsWith('/') || chunk.startsWith('\\') || chunk.startsWith('\n');
    if (startsNewLine) {
      flushLine();
      chunk = chunk.replace(/^[/\\\n]+/, '');
    }

    const parts = chunk.split(/[/\\\n]+/);
    for (let i = 0; i < parts.length; i += 1) {
      if (i > 0) {
        flushLine();
      }
      const part = parts[i] ?? '';
      if (!part) {
        continue;
      }
      const cleanToken = part.trim();
      if (cleanToken) {
        currentWords.push({ timeMs, text: part });
      }
      currentText += part;
    }
  }

  flushLine();

  const plainText = lines.map((line) => line.text).join('\n');
  return {
    id: options.trackId ?? `midi::${options.artist}::${options.title}`,
    trackId: options.trackId,
    title: options.title,
    artist: options.artist,
    isSynced: lines.length > 0,
    lines,
    plainText: plainText || undefined,
    source: 'local-file',
    updatedAt: Date.now(),
  };
}

export function parseMidiKaraoke(
  bytes: Uint8Array,
  options?: { title?: string; artist?: string; trackId?: string },
): ParsedMidiKaraoke {
  if (
    bytes.length < 14 ||
    bytes[0] !== 0x4d ||
    bytes[1] !== 0x54 ||
    bytes[2] !== 0x68 ||
    bytes[3] !== 0x64
  ) {
    throw new Error('Invalid MIDI/KAR file: missing MThd header.');
  }

  const headerLength = readUint32BE(bytes, 4);
  const numTracks = readUint16BE(bytes, 10);
  const division = readUint16BE(bytes, 12);

  let offset = 8 + headerLength;
  const tempos: RawTempoEvent[] = [];
  const rawLyrics: RawLyricEvent[] = [];
  const rawNotes: RawNoteSpan[] = [];
  const channelPrograms = new Map<number, number>();
  let hintedMelodyChannel: number | null = null;
  let karTitle = '';
  let karArtist = '';

  for (let trackIndex = 0; trackIndex < numTracks && offset + 8 <= bytes.length; trackIndex += 1) {
    const isMTrk =
      bytes[offset] === 0x4d &&
      bytes[offset + 1] === 0x54 &&
      bytes[offset + 2] === 0x72 &&
      bytes[offset + 3] === 0x6b;

    const chunkLength = readUint32BE(bytes, offset + 4);
    offset += 8;
    const trackEnd = Math.min(bytes.length, offset + chunkLength);

    if (!isMTrk) {
      offset = trackEnd;
      continue;
    }

    let tick = 0;
    let runningStatus = 0;
    let trackName = '';
    const trackChannels = new Set<number>();
    const activeNotes = new Map<string, { startTick: number; velocity: number; program: number }>();

    while (offset < trackEnd) {
      const delta = readVarLen(bytes, offset);
      tick += delta.value;
      offset = delta.nextOffset;
      if (offset >= trackEnd) {
        break;
      }

      let status = bytes[offset] ?? 0;
      if (status < 0x80) {
        status = runningStatus;
      } else {
        offset += 1;
        if (status < 0xf0) {
          runningStatus = status;
        }
      }

      if (status === 0xff) {
        const metaType = bytes[offset] ?? 0;
        offset += 1;
        const lenInfo = readVarLen(bytes, offset);
        offset = lenInfo.nextOffset;
        const dataEnd = Math.min(trackEnd, offset + lenInfo.value);
        const metaData = bytes.subarray(offset, dataEnd);
        offset = dataEnd;

        if (metaType === 0x51 && metaData.length >= 3) {
          const usPerQuarter =
            ((metaData[0] ?? 0) << 16) | ((metaData[1] ?? 0) << 8) | (metaData[2] ?? 0);
          if (usPerQuarter > 0) {
            tempos.push({ tick, usPerQuarter });
          }
        } else if (metaType === 0x03) {
          trackName = decodeMidiText(metaData).trim();
        } else if (metaType === 0x01 || metaType === 0x05) {
          const text = decodeMidiText(metaData);
          if (text.startsWith('@T')) {
            const val = text.slice(2).trim();
            if (!karTitle) {
              karTitle = val;
            } else if (!karArtist) {
              karArtist = val;
            }
          } else if (!text.startsWith('@')) {
            rawLyrics.push({ tick, text });
          }
        } else if (metaType === 0x2f) {
          break;
        }
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        const lenInfo = readVarLen(bytes, offset);
        offset = Math.min(trackEnd, lenInfo.nextOffset + lenInfo.value);
        continue;
      }

      const eventType = status & 0xf0;
      const channel = status & 0x0f;

      if (eventType === 0xc0 || eventType === 0xd0) {
        const param1 = bytes[offset] ?? 0;
        offset += 1;
        if (eventType === 0xc0) {
          channelPrograms.set(channel, param1);
        }
        continue;
      }

      const data1 = bytes[offset] ?? 0;
      const data2 = bytes[offset + 1] ?? 0;
      offset += 2;
      trackChannels.add(channel);

      if (eventType === 0x90 && data2 > 0) {
        const key = `${channel}:${data1}`;
        activeNotes.set(key, {
          startTick: tick,
          velocity: data2,
          program: channelPrograms.get(channel) ?? 0,
        });
      } else if (eventType === 0x80 || (eventType === 0x90 && data2 === 0)) {
        const key = `${channel}:${data1}`;
        const active = activeNotes.get(key);
        if (active) {
          activeNotes.delete(key);
          rawNotes.push({
            startTick: active.startTick,
            endTick: Math.max(active.startTick + 1, tick),
            channel,
            note: data1,
            velocity: active.velocity,
            program: active.program,
          });
        }
      }
    }

    if (/melody|vocal|lead/i.test(trackName)) {
      for (const ch of trackChannels) {
        if (ch !== 9) {
          hintedMelodyChannel = ch;
          break;
        }
      }
    }

    offset = trackEnd;
  }

  const ticksToMs = buildTicksToMs(tempos, division);
  const notes: MidiNoteEvent[] = rawNotes
    .map((span) => {
      const startMs = ticksToMs(span.startTick);
      const endMs = ticksToMs(span.endTick);
      return {
        startMs,
        durationMs: Math.max(40, endMs - startMs),
        channel: span.channel,
        note: span.note,
        velocity: span.velocity,
        program: span.program,
      };
    })
    .sort((a, b) => a.startMs - b.startMs);

  let melodyChannel = hintedMelodyChannel ?? 0;
  if (hintedMelodyChannel === null) {
    const channelPitchSum = new Map<number, { sum: number; count: number }>();
    for (const n of notes) {
      if (n.channel === 9) continue;
      const entry = channelPitchSum.get(n.channel) ?? { sum: 0, count: 0 };
      entry.sum += n.note;
      entry.count += 1;
      channelPitchSum.set(n.channel, entry);
    }
    let bestScore = -1;
    for (const [ch, stats] of channelPitchSum.entries()) {
      const avgPitch = stats.sum / Math.max(1, stats.count);
      if (avgPitch > bestScore) {
        bestScore = avgPitch;
        melodyChannel = ch;
      }
    }
  }

  const title = options?.title?.trim() || karTitle || 'Untitled MIDI Track';
  const artist = options?.artist?.trim() || karArtist || 'Videoke Synth';
  const lyrics = buildLyricsDocument(rawLyrics, ticksToMs, {
    title,
    artist,
    trackId: options?.trackId,
  });

  const lastNoteEnd = notes.reduce((max, n) => Math.max(max, n.startMs + n.durationMs), 0);
  const lastLyricMs = lyrics.lines[lyrics.lines.length - 1]?.timeMs ?? 0;
  const durationMs = Math.max(lastNoteEnd, lastLyricMs > 0 ? lastLyricMs + 2000 : 0);

  return {
    title,
    artist,
    durationMs,
    melodyChannel,
    notes,
    lyrics,
  };
}

function midiNoteToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export class MidiKaraokeAdapter implements MediaSourceAdapter {
  readonly type: MediaSourceType = 'local-midi-kar';
  readonly supportsAudioDsp = false;

  private readonly inMemoryBlobs = new Map<string, Blob>();
  private blobResolver: BlobResolver | null = null;

  private parsed: ParsedMidiKaraoke | null = null;
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private isPlaying = false;
  private songPositionMs = 0;
  private lastWallTimeMs = 0;
  private nextNoteIndex = 0;
  private schedulerId: number | null = null;

  private volume = 1;
  private tempoRate = 1;
  private keyShift = 0;
  private guideMelodyEnabled = true;

  private readonly endedListeners = new Set<() => void>();
  private readonly errorListeners = new Set<(err: Error) => void>();

  constructor(options?: { blobResolver?: BlobResolver }) {
    this.blobResolver = options?.blobResolver ?? null;
  }

  setBlobResolver(resolver: BlobResolver | null): void {
    this.blobResolver = resolver;
  }

  registerBlob(trackId: string, blob: Blob): void {
    this.inMemoryBlobs.set(trackId, blob);
  }

  unregisterBlob(trackId: string): void {
    this.inMemoryBlobs.delete(trackId);
  }

  getParsedKaraoke(): ParsedMidiKaraoke | null {
    return this.parsed;
  }

  getExtractedLyrics(): LyricsDocument | null {
    return this.parsed?.lyrics ?? null;
  }

  async load(track: Track): Promise<void> {
    if (track.sourceType !== 'local-midi-kar') {
      throw new Error(`MidiKaraokeAdapter cannot load sourceType "${track.sourceType}".`);
    }

    this.stopScheduler();
    this.isPlaying = false;
    this.songPositionMs = 0;
    this.nextNoteIndex = 0;

    const blob =
      this.inMemoryBlobs.get(track.id) ??
      (this.blobResolver ? await this.blobResolver(track.id) : null);

    let buffer: ArrayBuffer;
    if (blob) {
      buffer = await blob.arrayBuffer();
    } else if (track.localFileUri) {
      const response = await fetch(track.localFileUri);
      if (!response.ok) {
        throw new Error(`Unable to read MIDI/KAR file (${response.status}).`);
      }
      buffer = await response.arrayBuffer();
    } else {
      throw new Error(`No MIDI/KAR binary available for "${track.title}".`);
    }

    this.parsed = parseMidiKaraoke(new Uint8Array(buffer), {
      title: track.title,
      artist: track.artist,
      trackId: track.id,
    });
  }

  async play(): Promise<void> {
    if (!this.parsed) {
      throw new Error('No MIDI/KAR track loaded.');
    }

    this.ensureAudioContext();
    if (this.masterGain) {
      this.masterGain.gain.value = this.volume;
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }

    if (this.songPositionMs >= this.parsed.durationMs && this.parsed.durationMs > 0) {
      this.seekTo(0);
    }

    this.isPlaying = true;
    this.lastWallTimeMs = performance.now();
    this.startScheduler();
  }

  pause(): void {
    if (!this.isPlaying) {
      return;
    }
    this.advanceClock();
    this.isPlaying = false;
    this.stopScheduler();
    if (
      this.audioCtx &&
      this.audioCtx.state === 'running' &&
      typeof this.audioCtx.suspend === 'function'
    ) {
      void this.audioCtx.suspend().catch(() => {});
    }
  }

  stop(): void {
    this.stopScheduler();
    this.isPlaying = false;
    this.songPositionMs = 0;
    this.nextNoteIndex = 0;
    if (this.masterGain) {
      this.masterGain.gain.value = 0;
    }
    if (
      this.audioCtx &&
      this.audioCtx.state === 'running' &&
      typeof this.audioCtx.suspend === 'function'
    ) {
      void this.audioCtx.suspend().catch(() => {});
    }
  }

  seekTo(ms: number): void {
    const duration = this.getDurationMs();
    const clamped = duration > 0 ? clamp(ms, 0, duration) : Math.max(0, ms);
    this.songPositionMs = clamped;
    this.lastWallTimeMs = performance.now();
    this.nextNoteIndex = this.findNoteIndexAt(clamped);
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.masterGain) {
      this.masterGain.gain.value = this.volume;
    }
  }

  setPlaybackRate(rate: number): void {
    this.setTempoRate(rate);
  }

  setTempoRate(rate: number): void {
    if (this.isPlaying) {
      this.advanceClock();
    }
    this.tempoRate = clamp(rate, 0.5, 1.5);
  }

  setKeyShift(semitones: number): void {
    this.keyShift = Math.round(clamp(semitones, -12, 12));
  }

  setGuideMelodyEnabled(enabled: boolean): void {
    this.guideMelodyEnabled = enabled;
  }

  getCurrentTimeMs(): number {
    if (this.isPlaying) {
      this.advanceClock();
    }
    return this.songPositionMs;
  }

  getDurationMs(): number {
    return this.parsed?.durationMs ?? 0;
  }

  onEnded(cb: () => void): () => void {
    this.endedListeners.add(cb);
    return () => {
      this.endedListeners.delete(cb);
    };
  }

  onError(cb: (err: Error) => void): () => void {
    this.errorListeners.add(cb);
    return () => {
      this.errorListeners.delete(cb);
    };
  }

  destroy(): void {
    this.stopScheduler();
    this.isPlaying = false;
    this.parsed = null;
    this.songPositionMs = 0;
    this.nextNoteIndex = 0;
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      this.masterGain = null;
    }
    if (this.audioCtx && typeof this.audioCtx.close === 'function') {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.endedListeners.clear();
    this.errorListeners.clear();
  }

  private ensureAudioContext(): void {
    if (this.audioCtx) {
      return;
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) {
      return;
    }
    this.audioCtx = new Ctor();
    this.masterGain = this.audioCtx.createGain();
    this.masterGain.gain.value = this.volume;
    this.masterGain.connect(this.audioCtx.destination);
  }

  private advanceClock(): void {
    const now = performance.now();
    const elapsed = Math.max(0, now - this.lastWallTimeMs);
    this.lastWallTimeMs = now;
    this.songPositionMs += elapsed * this.tempoRate;

    const duration = this.getDurationMs();
    if (duration > 0 && this.songPositionMs >= duration) {
      this.songPositionMs = duration;
      this.isPlaying = false;
      this.stopScheduler();
      for (const listener of this.endedListeners) {
        listener();
      }
    }
  }

  private startScheduler(): void {
    if (this.schedulerId !== null || typeof window === 'undefined') {
      return;
    }
    this.schedulerId = window.setInterval(() => {
      this.tickScheduler();
    }, 25);
  }

  private stopScheduler(): void {
    if (this.schedulerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private tickScheduler(): void {
    if (!this.isPlaying || !this.parsed) {
      return;
    }
    this.advanceClock();
    if (!this.isPlaying) {
      return;
    }

    const lookaheadEndMs = this.songPositionMs + 120 * this.tempoRate;
    const notes = this.parsed.notes;
    while (this.nextNoteIndex < notes.length) {
      const note = notes[this.nextNoteIndex]!;
      if (note.startMs > lookaheadEndMs) {
        break;
      }
      this.nextNoteIndex += 1;

      if (!this.guideMelodyEnabled && note.channel === this.parsed.melodyChannel) {
        continue;
      }
      this.scheduleNoteVoice(note);
    }
  }

  private scheduleNoteVoice(note: MidiNoteEvent): void {
    if (!this.audioCtx || !this.masterGain) {
      return;
    }

    const deltaSongMs = Math.max(0, note.startMs - this.songPositionMs);
    const startAt = this.audioCtx.currentTime + deltaSongMs / (1000 * this.tempoRate);
    const durSec = Math.max(0.05, Math.min(4, note.durationMs / (1000 * this.tempoRate)));
    const gainAmount = clamp((note.velocity / 127) * 0.16, 0.01, 0.22);

    if (note.channel === 9) {
      // Synthesize crisp GM percussion tick/kick
      const osc = this.audioCtx.createOscillator();
      const env = this.audioCtx.createGain();
      const isKick = note.note <= 38;
      osc.type = isKick ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(isKick ? 130 : 420, startAt);
      osc.frequency.exponentialRampToValueAtTime(isKick ? 42 : 140, startAt + 0.08);
      env.gain.setValueAtTime(gainAmount * 0.9, startAt);
      env.gain.exponentialRampToValueAtTime(0.001, startAt + 0.09);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(startAt);
      osc.stop(startAt + 0.1);
      return;
    }

    const shiftedMidi = clamp(note.note + this.keyShift, 21, 108);
    const freq = midiNoteToHz(shiftedMidi);
    const osc = this.audioCtx.createOscillator();
    const filter = this.audioCtx.createBiquadFilter();
    const env = this.audioCtx.createGain();

    osc.type = note.channel === this.parsed?.melodyChannel ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(freq, startAt);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(6000, freq * 4), startAt);

    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(gainAmount, startAt + 0.015);
    env.gain.exponentialRampToValueAtTime(gainAmount * 0.55, startAt + Math.min(0.12, durSec));
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec + 0.04);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    osc.start(startAt);
    osc.stop(startAt + durSec + 0.05);
  }

  private findNoteIndexAt(ms: number): number {
    if (!this.parsed) {
      return 0;
    }
    const notes = this.parsed.notes;
    let lo = 0;
    let hi = notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (notes[mid]!.startMs < ms) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }
}
