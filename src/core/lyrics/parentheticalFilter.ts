import type { LyricLine, LyricWord, LyricsDocument } from '@/types/lyrics';

function normalizeCleanedText(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

/**
 * Strip all text encased in parentheses `(...)` or fullwidth `（...）`,
 * including nested parentheses, so background vocals/ad-libs do not disrupt singing flow.
 */
export function stripParentheticalsFromText(input: string): string {
  if (!input || (!input.includes('(') && !input.includes('（'))) {
    return input.trim();
  }

  let out = '';
  let depth = 0;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (ch === '(' || ch === '（') {
      depth += 1;
      continue;
    }
    if (ch === ')' || ch === '）') {
      if (depth > 0) {
        depth -= 1;
      }
      continue;
    }
    if (depth === 0) {
      out += ch;
    }
  }

  return normalizeCleanedText(out);
}

/**
 * Strip parenthetical segments across word/syllable tokens while tracking nesting depth
 * across token boundaries (e.g., `["(Ooh", "yeah)"]` -> `[]`).
 */
export function stripParentheticalsFromWords(words: readonly LyricWord[]): LyricWord[] {
  const result: LyricWord[] = [];
  let depth = 0;

  for (const word of words) {
    const raw = word.text;
    let out = '';

    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i]!;
      if (ch === '(' || ch === '（') {
        depth += 1;
        continue;
      }
      if (ch === ')' || ch === '）') {
        if (depth > 0) {
          depth -= 1;
        }
        continue;
      }
      if (depth === 0) {
        out += ch;
      }
    }

    const cleaned = normalizeCleanedText(out);
    if (cleaned.length > 0) {
      result.push({
        ...word,
        text: cleaned,
      });
    } else if (result.length > 0 && !word.joinNext) {
      // If a trailing joined syllable was removed and it had a space after it, break joinNext on the previous token
      const prev = result[result.length - 1]!;
      if (prev.joinNext) {
        const nextPrev = { ...prev };
        delete nextPrev.joinNext;
        result[result.length - 1] = nextPrev;
      }
    }
  }

  if (result.length > 0 && result[result.length - 1]!.joinNext) {
    const last = { ...result[result.length - 1]! };
    delete last.joinNext;
    result[result.length - 1] = last;
  }

  return result;
}

function reconstructTextFromWords(words: readonly LyricWord[]): string {
  let out = '';
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i]!;
    out += w.text;
    if (i < words.length - 1 && !w.joinNext) {
      out += ' ';
    }
  }
  return normalizeCleanedText(out);
}

/**
 * Clean a single lyric line by removing parenthetical segments from both line text and words.
 * Returns null if the line becomes empty after stripping.
 */
export function stripParentheticalsFromLine(line: LyricLine): LyricLine | null {
  if (line.words && line.words.length > 0) {
    const cleanedWords = stripParentheticalsFromWords(line.words);
    if (cleanedWords.length === 0) {
      return null;
    }
    const cleanedText = reconstructTextFromWords(cleanedWords);
    if (!cleanedText) {
      return null;
    }
    return {
      ...line,
      text: cleanedText,
      words: cleanedWords,
    };
  }

  const cleanedText = stripParentheticalsFromText(line.text);
  if (!cleanedText) {
    return null;
  }
  return {
    ...line,
    text: cleanedText,
  };
}

/**
 * Strip parenthetical segments from an entire LyricsDocument (both synced lines and plainText).
 */
export function stripParentheticalsFromDocument(doc: LyricsDocument): LyricsDocument {
  const cleanedLines: LyricLine[] = [];
  for (const line of doc.lines) {
    const cleaned = stripParentheticalsFromLine(line);
    if (cleaned) {
      cleanedLines.push(cleaned);
    }
  }

  const cleanedPlainText =
    doc.plainText !== undefined
      ? doc.plainText
          .split('\n')
          .map((line) => stripParentheticalsFromText(line))
          .filter((line) => line.length > 0)
          .join('\n')
      : undefined;

  return {
    ...doc,
    lines: cleanedLines,
    ...(cleanedPlainText !== undefined ? { plainText: cleanedPlainText } : {}),
  };
}
