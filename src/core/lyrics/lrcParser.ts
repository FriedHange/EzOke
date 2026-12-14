import type { LyricLine, LyricWord, LyricsDocument, LyricsSource } from '@/types/lyrics';
import { stripParentheticalsFromDocument } from './parentheticalFilter';

export interface ParseLrcOptions {
  id?: string;
  trackId?: string;
  title?: string;
  artist?: string;
  album?: string;
  source?: LyricsSource;
}

const LINE_TIMESTAMP_REGEX = /^\[(\d{1,4}):(\d{2})(?:[.:](\d{1,4}))?\]/;
const METADATA_TAG_REGEX = /^\[([a-zA-Z]+)\s*:\s*(.*?)\s*\]$/;
const WORD_TAG_REGEX = /<(\d{1,4}):(\d{2})(?:[.:](\d{1,4}))?>/g;

function parseTimestampToMs(
  minutesStr: string,
  secondsStr: string,
  fractionStr?: string,
): number | null {
  const minutes = Number.parseInt(minutesStr, 10);
  const seconds = Number.parseInt(secondsStr, 10);
  if (
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    minutes < 0 ||
    seconds < 0 ||
    seconds >= 60
  ) {
    return null;
  }

  let fractionMs = 0;
  if (fractionStr && fractionStr.length > 0) {
    if (fractionStr.length === 1) {
      fractionMs = Number.parseInt(fractionStr, 10) * 100;
    } else if (fractionStr.length === 2) {
      fractionMs = Number.parseInt(fractionStr, 10) * 10;
    } else if (fractionStr.length === 3) {
      fractionMs = Number.parseInt(fractionStr, 10);
    } else {
      fractionMs = Math.round(Number.parseFloat(`0.${fractionStr}`) * 1000);
    }
    if (!Number.isFinite(fractionMs)) {
      return null;
    }
  }

  return (minutes * 60 + seconds) * 1000 + fractionMs;
}

function formatTimestamp(timeMs: number): string {
  const safeMs = Math.max(0, Math.round(timeMs));
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const msRemainder = safeMs % 1000;

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  // Preserve exact millisecond precision when not aligned to 10ms centiseconds
  if (msRemainder % 10 === 0) {
    const cs = String(msRemainder / 10).padStart(2, '0');
    return `${mm}:${ss}.${cs}`;
  }

  const mmm = String(msRemainder).padStart(3, '0');
  return `${mm}:${ss}.${mmm}`;
}

function buildFallbackId(artist: string, title: string): string {
  const normArtist = artist.trim().toLowerCase() || 'unknown';
  const normTitle = title.trim().toLowerCase() || 'untitled';
  return `${normArtist}::${normTitle}`;
}

function parseEnhancedWords(
  content: string,
  lineTimeMs: number,
  offsetMs: number,
): { text: string; words?: LyricWord[]; endTimeMs?: number } {
  WORD_TAG_REGEX.lastIndex = 0;
  const firstMatch = WORD_TAG_REGEX.exec(content);
  if (!firstMatch) {
    return { text: content.trim() };
  }

  WORD_TAG_REGEX.lastIndex = 0;
  const words: LyricWord[] = [];
  const plainParts: string[] = [];
  let endTimeMs: number | undefined;

  let lastIndex = 0;
  let pendingTimeMs: number | null = null;
  let match: RegExpExecArray | null;

  while ((match = WORD_TAG_REGEX.exec(content)) !== null) {
    const segment = content.slice(lastIndex, match.index);
    const hasTrailingSpace = /\s$/.test(segment);
    if (pendingTimeMs !== null) {
      const cleaned = segment.trim();
      if (cleaned.length > 0) {
        words.push({
          timeMs: pendingTimeMs,
          text: cleaned,
          ...(!hasTrailingSpace ? { joinNext: true } : {}),
        });
        plainParts.push(cleaned);
      }
    } else if (segment.trim().length > 0) {
      const cleaned = segment.trim();
      words.push({
        timeMs: lineTimeMs,
        text: cleaned,
        ...(!hasTrailingSpace ? { joinNext: true } : {}),
      });
      plainParts.push(cleaned);
    }

    const parsedWordMs = parseTimestampToMs(match[1], match[2], match[3]);
    pendingTimeMs = parsedWordMs !== null ? Math.max(0, parsedWordMs - offsetMs) : null;
    lastIndex = WORD_TAG_REGEX.lastIndex;
  }

  const trailingSegment = content.slice(lastIndex);
  if (pendingTimeMs !== null) {
    const cleaned = trailingSegment.trim();
    if (cleaned.length > 0) {
      words.push({ timeMs: pendingTimeMs, text: cleaned });
      plainParts.push(cleaned);
    } else if (words.length > 0) {
      // Trailing <mm:ss.xx> with no text marks the end timestamp of the line
      endTimeMs = pendingTimeMs;
    }
  } else if (trailingSegment.trim().length > 0) {
    plainParts.push(trailingSegment.trim());
  }

  if (words.length === 0) {
    return { text: content.replace(WORD_TAG_REGEX, '').trim() };
  }

  words.sort((a, b) => a.timeMs - b.timeMs);
  delete words[words.length - 1]!.joinNext;

  const rebuiltText = words
    .map((word, idx) =>
      idx < words.length - 1 ? `${word.text}${word.joinNext ? '' : ' '}` : word.text,
    )
    .join('')
    .trim();

  return {
    text: rebuiltText || plainParts.join(' '),
    words,
    ...(endTimeMs !== undefined ? { endTimeMs } : {}),
  };
}

/**
 * Parse standard LRC, Enhanced LRC (<mm:ss.xx>), or plain text lyrics into a normalized LyricsDocument.
 */
export function parseLrc(input: string, options?: ParseLrcOptions): LyricsDocument {
  const rawInput = typeof input === 'string' ? input : '';
  const normalizedInput = rawInput.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rawLines = normalizedInput.split('\n');

  let parsedTitle = '';
  let parsedArtist = '';
  let parsedAlbum = '';
  let offsetMs = 0;

  interface RawTimedEntry {
    rawTimesMs: number[];
    content: string;
  }

  const timedEntries: RawTimedEntry[] = [];
  const nonTagPlainLines: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      continue;
    }

    let cursor = trimmed;
    const rawTimesMs: number[] = [];

    while (true) {
      const tsMatch = LINE_TIMESTAMP_REGEX.exec(cursor);
      if (!tsMatch) {
        break;
      }
      const ms = parseTimestampToMs(tsMatch[1], tsMatch[2], tsMatch[3]);
      if (ms === null) {
        break;
      }
      rawTimesMs.push(ms);
      cursor = cursor.slice(tsMatch[0].length).trimStart();
    }

    if (rawTimesMs.length > 0) {
      timedEntries.push({ rawTimesMs, content: cursor });
      continue;
    }

    const metaMatch = METADATA_TAG_REGEX.exec(trimmed);
    if (metaMatch) {
      const tag = metaMatch[1].toLowerCase();
      const value = metaMatch[2].trim();
      if (tag === 'ti' && value.length > 0) {
        parsedTitle = value;
      } else if (tag === 'ar' && value.length > 0) {
        parsedArtist = value;
      } else if (tag === 'al' && value.length > 0) {
        parsedAlbum = value;
      } else if (tag === 'offset') {
        const parsedOffset = Number.parseInt(value, 10);
        if (Number.isFinite(parsedOffset)) {
          offsetMs = parsedOffset;
        }
      }
      continue;
    }

    nonTagPlainLines.push(trimmed);
  }

  const title = parsedTitle || options?.title || '';
  const artist = parsedArtist || options?.artist || '';
  const album = parsedAlbum || options?.album || undefined;
  const source: LyricsSource = options?.source ?? 'local-file';
  const id = options?.id ?? options?.trackId ?? buildFallbackId(artist, title);
  const updatedAt = Date.now();

  if (timedEntries.length === 0) {
    const plainText = nonTagPlainLines.join('\n').trim();
    return stripParentheticalsFromDocument({
      id,
      ...(options?.trackId ? { trackId: options.trackId } : {}),
      title,
      artist,
      ...(album ? { album } : {}),
      isSynced: false,
      ...(rawInput.length > 0 ? { rawLrc: rawInput } : {}),
      lines: [],
      plainText,
      source,
      updatedAt,
    });
  }

  const lines: LyricLine[] = [];

  for (const entry of timedEntries) {
    const baseRawMs = entry.rawTimesMs[0];
    const baseAdjustedMs = Math.max(0, baseRawMs - offsetMs);
    const parsedContent = parseEnhancedWords(entry.content, baseAdjustedMs, offsetMs);

    for (const rawTimeMs of entry.rawTimesMs) {
      const adjustedTimeMs = Math.max(0, rawTimeMs - offsetMs);
      const shiftDelta = adjustedTimeMs - baseAdjustedMs;

      const line: LyricLine = {
        timeMs: adjustedTimeMs,
        text: parsedContent.text,
      };

      if (parsedContent.words && parsedContent.words.length > 0) {
        line.words =
          shiftDelta === 0
            ? parsedContent.words.map((word) => ({ ...word }))
            : parsedContent.words.map((word) => ({
                ...word,
                timeMs: Math.max(0, word.timeMs + shiftDelta),
                ...(word.endTimeMs !== undefined
                  ? { endTimeMs: Math.max(0, word.endTimeMs + shiftDelta) }
                  : {}),
              }));
      }

      if (parsedContent.endTimeMs !== undefined) {
        line.endTimeMs = Math.max(adjustedTimeMs, parsedContent.endTimeMs + shiftDelta);
      }

      lines.push(line);
    }
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);

  return stripParentheticalsFromDocument({
    id,
    ...(options?.trackId ? { trackId: options.trackId } : {}),
    title,
    artist,
    ...(album ? { album } : {}),
    isSynced: true,
    rawLrc: rawInput,
    lines,
    source,
    updatedAt,
  });
}

/**
 * Serialize a LyricsDocument back into a valid LRC / Enhanced LRC string.
 */
export function serializeLrc(doc: LyricsDocument): string {
  const output: string[] = [];

  if (doc.title.trim().length > 0) {
    output.push(`[ti:${doc.title.trim()}]`);
  }
  if (doc.artist.trim().length > 0) {
    output.push(`[ar:${doc.artist.trim()}]`);
  }
  if (doc.album && doc.album.trim().length > 0) {
    output.push(`[al:${doc.album.trim()}]`);
  }

  if (!doc.isSynced || doc.lines.length === 0) {
    const plain = doc.plainText?.trim() ?? '';
    if (plain.length > 0) {
      if (output.length > 0) {
        output.push('');
      }
      output.push(plain);
    }
    return output.join('\n');
  }

  const sortedLines = [...doc.lines].sort((a, b) => a.timeMs - b.timeMs);

  for (const line of sortedLines) {
    const lineTag = `[${formatTimestamp(line.timeMs)}]`;
    if (line.words && line.words.length > 0) {
      const wordsStr = line.words
        .map((word, idx) => {
          const suffix = idx < line.words!.length - 1 && !word.joinNext ? ' ' : '';
          return `<${formatTimestamp(word.timeMs)}>${word.text}${suffix}`;
        })
        .join('');
      const endTag = line.endTimeMs !== undefined ? `<${formatTimestamp(line.endTimeMs)}>` : '';
      output.push(`${lineTag} ${wordsStr}${endTag}`);
    } else if (line.text.length > 0) {
      output.push(`${lineTag} ${line.text}`);
    } else {
      output.push(lineTag);
    }
  }

  return output.join('\n');
}
