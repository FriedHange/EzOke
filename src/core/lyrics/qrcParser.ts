import type { LyricLine, LyricWord, LyricsDocument, LyricsSource } from '@/types/lyrics';
import { serializeLrc } from './lrcParser';
import { stripParentheticalsFromDocument } from './parentheticalFilter';

export interface ParseQrcOptions {
  id?: string;
  trackId?: string;
  title?: string;
  artist?: string;
  album?: string;
  durationSec?: number;
  source?: LyricsSource;
}

const QRC_LINE_REGEX = /^\[(\d+),(\d+)\](.*)$/;
const QRC_TOKEN_REGEX = /([^()]*?)\((\d+),(\d+)\)/g;

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractQrcBody(raw: string): string {
  const trimmed = raw.trim();
  const attrMatch = trimmed.match(/LyricContent="([\s\S]*?)"/i);
  if (attrMatch?.[1]) {
    return decodeXmlEntities(attrMatch[1]);
  }
  return trimmed;
}

/**
 * Parse QRC (QQ Music word-synced format: `[lineStartMs,lineDurMs]word(startMs,durMs)...`)
 * into a word-synced LyricsDocument.
 */
export function parseQrc(rawInput: string, options?: ParseQrcOptions): LyricsDocument | null {
  if (!rawInput || rawInput.trim().length === 0) {
    return null;
  }

  const body = extractQrcBody(rawInput);
  const rawLines = body.split(/\r?\n/);
  const lines: LyricLine[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    const match = trimmed.match(QRC_LINE_REGEX);
    if (!match) {
      continue;
    }

    const lineStartMs = Number.parseInt(match[1]!, 10);
    const lineDurMs = Number.parseInt(match[2]!, 10);
    const content = match[3] ?? '';

    if (!Number.isFinite(lineStartMs) || lineStartMs < 0) {
      continue;
    }

    const words: LyricWord[] = [];
    const textParts: string[] = [];
    QRC_TOKEN_REGEX.lastIndex = 0;

    let tokenMatch = QRC_TOKEN_REGEX.exec(content);
    while (tokenMatch !== null) {
      const rawToken = tokenMatch[1] ?? '';
      const wordStartMs = Number.parseInt(tokenMatch[2]!, 10);
      const wordDurMs = Number.parseInt(tokenMatch[3]!, 10);
      const trimmedToken = rawToken.trim();

      if (trimmedToken.length > 0 && Number.isFinite(wordStartMs) && wordStartMs >= 0) {
        const hasTrailingSpace = /\s$/.test(rawToken);
        words.push({
          timeMs: wordStartMs,
          ...(Number.isFinite(wordDurMs) && wordDurMs > 0
            ? { endTimeMs: wordStartMs + wordDurMs }
            : {}),
          text: trimmedToken,
          ...(!hasTrailingSpace ? { joinNext: true } : {}),
        });
        textParts.push(trimmedToken + (hasTrailingSpace ? ' ' : ''));
      }

      tokenMatch = QRC_TOKEN_REGEX.exec(content);
    }

    if (words.length > 0) {
      delete words[words.length - 1]!.joinNext;
    }

    const lineText =
      words.length > 0
        ? textParts.join('').replace(/\s+/g, ' ').trim()
        : content.replace(/\(\d+,\d+\)/g, '').replace(/\s+/g, ' ').trim();

    if (!lineText) {
      continue;
    }

    const lastWordEnd = words.length > 0 ? words[words.length - 1]!.endTimeMs : undefined;
    const lineEndMs =
      Number.isFinite(lineDurMs) && lineDurMs > 0
        ? lineStartMs + lineDurMs
        : lastWordEnd !== undefined && lastWordEnd > lineStartMs
          ? lastWordEnd
          : undefined;

    lines.push({
      timeMs: lineStartMs,
      ...(lineEndMs !== undefined ? { endTimeMs: lineEndMs } : {}),
      text: lineText,
      ...(words.length > 0 ? { words } : {}),
    });
  }

  if (lines.length === 0) {
    return null;
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);

  const title = options?.title?.trim() ?? '';
  const artist = options?.artist?.trim() ?? '';
  const album = options?.album?.trim();

  const doc: LyricsDocument = {
    id:
      options?.id ??
      `${artist.toLowerCase() || 'unknown'}::${title.toLowerCase() || 'untitled'}`,
    ...(options?.trackId ? { trackId: options.trackId } : {}),
    title,
    artist,
    ...(album ? { album } : {}),
    isSynced: true,
    lines,
    plainText: lines.map((line) => line.text).join('\n'),
    ...(typeof options?.durationSec === 'number' &&
    Number.isFinite(options.durationSec) &&
    options.durationSec > 0
      ? { durationSec: Math.round(options.durationSec) }
      : {}),
    source: options?.source ?? 'better-lyrics-portato',
    updatedAt: Date.now(),
  };

  const cleaned = stripParentheticalsFromDocument(doc);
  if (cleaned.lines.length === 0) {
    return null;
  }
  cleaned.rawLrc = serializeLrc(cleaned);
  return cleaned;
}
