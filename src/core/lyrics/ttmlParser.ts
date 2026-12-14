import type { LyricLine, LyricWord, LyricsDocument, LyricsSource } from '@/types/lyrics';
import { serializeLrc } from './lrcParser';
import { stripParentheticalsFromDocument } from './parentheticalFilter';

export interface ParseTtmlOptions {
  id?: string;
  trackId?: string;
  title?: string;
  artist?: string;
  album?: string;
  durationSec?: number;
  source?: LyricsSource;
}

/**
 * Parse a TTML timestamp string into milliseconds.
 * Supports:
 * - "HH:MM:SS.mmm" / "MM:SS.mmm" / "SS.mmm"
 * - "123.45s" / "12345ms"
 */
export function parseTtmlTimestampMs(raw: string | null | undefined): number | null {
  if (!raw) {
    return null;
  }
  const value = raw.trim();
  if (!value) {
    return null;
  }

  if (value.endsWith('ms')) {
    const ms = Number.parseFloat(value.slice(0, -2));
    return Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : null;
  }

  if (value.endsWith('s')) {
    const sec = Number.parseFloat(value.slice(0, -1));
    return Number.isFinite(sec) && sec >= 0 ? Math.round(sec * 1000) : null;
  }

  const parts = value.split(':');
  if (parts.length === 1) {
    const sec = Number.parseFloat(parts[0]!);
    return Number.isFinite(sec) && sec >= 0 ? Math.round(sec * 1000) : null;
  }

  if (parts.length === 2) {
    const minutes = Number.parseInt(parts[0]!, 10);
    const seconds = Number.parseFloat(parts[1]!);
    if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes < 0 || seconds < 0) {
      return null;
    }
    return Math.round((minutes * 60 + seconds) * 1000);
  }

  if (parts.length === 3) {
    const hours = Number.parseInt(parts[0]!, 10);
    const minutes = Number.parseInt(parts[1]!, 10);
    const seconds = Number.parseFloat(parts[2]!);
    if (
      !Number.isFinite(hours) ||
      !Number.isFinite(minutes) ||
      !Number.isFinite(seconds) ||
      hours < 0 ||
      minutes < 0 ||
      seconds < 0
    ) {
      return null;
    }
    return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
  }

  return null;
}

function getAttrLocal(el: Element, localName: string): string | null {
  const direct = el.getAttribute(localName);
  if (direct !== null) {
    return direct;
  }
  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes[i]!;
    const idx = attr.name.indexOf(':');
    const name = idx >= 0 ? attr.name.slice(idx + 1) : attr.name;
    if (name === localName) {
      return attr.value;
    }
  }
  return null;
}

function isBackgroundRole(el: Element): boolean {
  const role = getAttrLocal(el, 'role');
  return role === 'x-bg';
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function buildFallbackId(artist: string, title: string): string {
  const normArtist = artist.trim().toLowerCase() || 'unknown';
  const normTitle = title.trim().toLowerCase() || 'untitled';
  return `${normArtist}::${normTitle}`;
}

function hasSpaceAfterNode(childNodes: Node[], index: number): boolean {
  const nextNode = childNodes[index + 1];
  if (!nextNode) {
    return true;
  }
  if (nextNode.nodeType === 3) {
    return /\s/.test(nextNode.textContent ?? '');
  }
  if (nextNode.nodeType === 1) {
    return /^\s/.test((nextNode as Element).textContent ?? '');
  }
  return false;
}

function hasDirectChildSpan(el: Element): boolean {
  for (let i = 0; i < el.childNodes.length; i += 1) {
    const child = el.childNodes[i]!;
    if (child.nodeType === 1) {
      const childEl = child as Element;
      const tag = childEl.localName?.toLowerCase() || childEl.tagName.toLowerCase();
      if (tag === 'span' && !isBackgroundRole(childEl)) {
        return true;
      }
    }
  }
  return false;
}

function collectTtmlSpans(
  container: Element,
  words: LyricWord[],
  fullTextParts: string[],
): void {
  const childNodes = Array.from(container.childNodes);
  for (let i = 0; i < childNodes.length; i += 1) {
    const node = childNodes[i]!;

    if (node.nodeType === 1) {
      const el = node as Element;
      const tag = el.localName?.toLowerCase() || el.tagName.toLowerCase();
      if (tag !== 'span' || isBackgroundRole(el)) {
        continue;
      }

      if (hasDirectChildSpan(el)) {
        const beforeWordCount = words.length;
        const beforeTextCount = fullTextParts.length;
        collectTtmlSpans(el, words, fullTextParts);
        if (hasSpaceAfterNode(childNodes, i)) {
          if (words.length > beforeWordCount) {
            delete words[words.length - 1]!.joinNext;
          }
          if (fullTextParts.length > beforeTextCount && !fullTextParts[fullTextParts.length - 1]!.endsWith(' ')) {
            fullTextParts[fullTextParts.length - 1] = `${fullTextParts[fullTextParts.length - 1]!} `;
          }
        }
        continue;
      }

      const rawText = el.textContent ?? '';
      const text = rawText.replace(/\s+/g, ' ');
      const trimmedToken = text.trim();
      if (!trimmedToken) {
        continue;
      }

      const spanBegin = parseTtmlTimestampMs(el.getAttribute('begin'));
      const rawEnd = parseTtmlTimestampMs(el.getAttribute('end'));
      const rawDur = rawEnd === null ? parseTtmlTimestampMs(el.getAttribute('dur')) : null;
      const spanEnd =
        rawEnd !== null
          ? rawEnd
          : spanBegin !== null && rawDur !== null && rawDur > 0
            ? spanBegin + rawDur
            : null;
      const hasTrailingSpace = /\s$/.test(rawText) || hasSpaceAfterNode(childNodes, i);

      if (spanBegin !== null) {
        words.push({
          timeMs: spanBegin,
          ...(spanEnd !== null && spanEnd > spanBegin ? { endTimeMs: spanEnd } : {}),
          text: trimmedToken,
          ...(!hasTrailingSpace ? { joinNext: true } : {}),
        });
      }

      fullTextParts.push(trimmedToken + (hasTrailingSpace ? ' ' : ''));
    } else if (node.nodeType === 3 && words.length === 0) {
      const text = normalizeWhitespace(node.textContent ?? '');
      if (text) {
        fullTextParts.push(`${text} `);
      }
    }
  }
}

/**
 * Parse Apple Music / Better Lyrics TTML XML into a normalized LyricsDocument.
 * Preserves exact word/syllable begin & end timestamps and spacing boundaries.
 */
export function parseTtml(ttmlXml: string, options?: ParseTtmlOptions): LyricsDocument | null {
  const trimmed = ttmlXml.trim();
  if (!trimmed || typeof DOMParser === 'undefined') {
    return null;
  }

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(trimmed, 'application/xml');
  if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
    return null;
  }

  const paragraphs = Array.from(xmlDoc.getElementsByTagName('p'));
  if (paragraphs.length === 0) {
    return null;
  }

  const lines: LyricLine[] = [];

  for (const p of paragraphs) {
    if (isBackgroundRole(p)) {
      continue;
    }

    const lineBeginMs = parseTtmlTimestampMs(p.getAttribute('begin'));
    const rawLineEndMs = parseTtmlTimestampMs(p.getAttribute('end'));
    const rawLineDurMs = rawLineEndMs === null ? parseTtmlTimestampMs(p.getAttribute('dur')) : null;
    const lineEndMs =
      rawLineEndMs !== null
        ? rawLineEndMs
        : lineBeginMs !== null && rawLineDurMs !== null && rawLineDurMs > 0
          ? lineBeginMs + rawLineDurMs
          : null;

    const words: LyricWord[] = [];
    const fullTextParts: string[] = [];
    collectTtmlSpans(p, words, fullTextParts);

    if (words.length > 0) {
      // Clear joinNext on the final token of the line
      delete words[words.length - 1]!.joinNext;
    }

    const lineText = normalizeWhitespace(fullTextParts.join('')) || normalizeWhitespace(p.textContent ?? '');
    if (!lineText) {
      continue;
    }

    const effectiveBeginMs =
      lineBeginMs !== null ? lineBeginMs : words.length > 0 ? words[0]!.timeMs : null;
    if (effectiveBeginMs === null) {
      continue;
    }

    const lastWord = words.length > 0 ? words[words.length - 1] : undefined;
    const effectiveEndMs =
      lineEndMs !== null && lineEndMs > effectiveBeginMs
        ? lineEndMs
        : lastWord?.endTimeMs && lastWord.endTimeMs > effectiveBeginMs
          ? lastWord.endTimeMs
          : undefined;

    lines.push({
      timeMs: effectiveBeginMs,
      ...(effectiveEndMs !== undefined ? { endTimeMs: effectiveEndMs } : {}),
      text: lineText,
      ...(words.length > 0 ? { words } : {}),
    });
  }

  if (lines.length === 0) {
    return null;
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);

  const bodyEl = xmlDoc.getElementsByTagName('body')[0] ?? xmlDoc.getElementsByTagName('tt')[0];
  const parsedBodyDurMs = bodyEl ? parseTtmlTimestampMs(bodyEl.getAttribute('dur')) : null;
  const resolvedDurationSec =
    typeof options?.durationSec === 'number' &&
    Number.isFinite(options.durationSec) &&
    options.durationSec > 0
      ? Math.round(options.durationSec)
      : parsedBodyDurMs !== null && parsedBodyDurMs > 0
        ? Math.round(parsedBodyDurMs / 1000)
        : undefined;

  const title = options?.title?.trim() ?? '';
  const artist = options?.artist?.trim() ?? '';
  const doc: LyricsDocument = {
    id: options?.id ?? buildFallbackId(artist, title),
    ...(options?.trackId ? { trackId: options.trackId } : {}),
    title,
    artist,
    ...(options?.album ? { album: options.album } : {}),
    isSynced: true,
    lines,
    plainText: lines.map((line) => line.text).join('\n'),
    ...(resolvedDurationSec !== undefined ? { durationSec: resolvedDurationSec } : {}),
    source: options?.source ?? 'better-lyrics',
    updatedAt: Date.now(),
  };

  const cleanedDoc = stripParentheticalsFromDocument(doc);
  if (cleanedDoc.lines.length === 0) {
    return null;
  }
  cleanedDoc.rawLrc = serializeLrc(cleanedDoc);
  return cleanedDoc;
}
