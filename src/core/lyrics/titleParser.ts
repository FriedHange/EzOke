export interface SongTitlePair {
  title: string;
  artist: string;
}

export interface ParsedSongTitle {
  title: string;
  artist: string;
  swapped?: SongTitlePair;
  cleanQuery: string;
}

const NOISE_KEYWORDS = [
  'karaoke',
  'videoke',
  'instrumental',
  'minus one',
  'minus 1',
  'no vocals',
  'guide melody',
  'backing track',
  'playback',
  'official music video',
  'music video',
  'official video',
  'official audio',
  'lyric video',
  'with lyrics',
  'lyrics',
  'lyric',
  'piano',
  'acoustic',
  'guitar',
  'official',
  'audio',
  'remaster',
  'version',
  'ver',
  'edit',
  'cover',
  'tribute',
  'lower key',
  'higher key',
  'male key',
  'female key',
  'original key',
  'key',
  'sing king',
  'karafun',
  'atomic karaoke',
  'platinum',
  'slowed',
  'reverb',
  'clean',
  'explicit',
  'radio edit',
  'live',
  'mv',
  'hd',
  '4k',
  'hq',
  'cc',
  'sub',
  'opm',
];

const NOISE_PHRASES_STANDALONE = [
  'official music video',
  'official video',
  'official audio',
  'music video',
  'lyric video',
  'with lyrics',
  'karaoke version',
  'instrumental version',
  'piano karaoke',
  'acoustic karaoke',
  'guitar karaoke',
  'atomic karaoke',
  'sing king karaoke',
  'sing king',
  'karafun',
  'platinum karaoke',
  'platinum',
  'minus one',
  'minus 1',
  'no vocals',
  'guide melody',
  'backing track',
  'lower key',
  'higher key',
  'male key',
  'female key',
  'original key',
  'radio edit',
  'karaoke',
  'videoke',
  'instrumental',
  'playback',
  'lyrics',
  'hq',
  'hd',
  '4k',
  'mv',
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePunctuation(input: string): string {
  return input
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, ' - ')
    .replace(/[\uFF5C\u2502\u2022]/g, ' | ')
    .replace(/\/\//g, ' | ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsNoiseKeyword(text: string): boolean {
  const lower = text.toLowerCase();
  if (/(?:^|\s)-1(?:\s|$)/.test(lower)) {
    return true;
  }
  return NOISE_KEYWORDS.some((kw) => {
    const escaped = escapeRegex(kw);
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(lower);
  });
}

function cleanNoiseFromSegment(segment: string): string {
  let current = segment.trim();

  for (const phrase of NOISE_PHRASES_STANDALONE) {
    const escaped = escapeRegex(phrase);
    current = current.replace(new RegExp(`(?:^|\\s|[|/•-])${escaped}(?=\\s|$|[|/•-])`, 'gi'), ' ');
  }

  // Strip standalone key shifts or -1 tokens like "-2", "+2", "-1"
  current = current.replace(/(?:^|\s)[+-][1-6](?=\s|$)/g, ' ');
  current = current.replace(/^[\s\-|:/•]+|[\s\-|:/•]+$/g, '');
  current = current.replace(/\s+/g, ' ').trim();
  return current;
}

function cleanAttributionArtist(rawArtist: string): string {
  let cleaned = cleanNoiseFromSegment(rawArtist);
  cleaned = cleaned.replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '').trim();
  return cleaned;
}

function stripChannelName(input: string, channelName?: string): string {
  if (!channelName || !channelName.trim()) {
    return input;
  }
  let out = input;
  const rawChannel = channelName.trim();
  const variants = [rawChannel];
  const strippedChannel = cleanNoiseFromSegment(rawChannel);
  if (strippedChannel && strippedChannel.toLowerCase() !== rawChannel.toLowerCase()) {
    variants.push(strippedChannel);
  }

  for (const variant of variants) {
    if (variant.length < 3) {
      continue;
    }
    const regex = new RegExp(
      `(?:^|\\s|[(\\[{|/•-])${escapeRegex(variant)}(?=\\s|$|[)\\]}|/•-])`,
      'gi',
    );
    out = out.replace(regex, ' ');
  }
  return out;
}

function stripBracketedNoise(input: string, channelName?: string): string {
  const cleanChannel = channelName?.trim().toLowerCase() ?? '';
  return input.replace(
    /\(([^)]*)\)|\[([^\]]*)\]|\{([^}]*)\}|【([^】]*)】/g,
    (full, p1, p2, p3, p4) => {
      const inner = String(p1 ?? p2 ?? p3 ?? p4 ?? '').trim();
      if (!inner) {
        return ' ';
      }
      if (cleanChannel && inner.toLowerCase().includes(cleanChannel)) {
        return ' ';
      }
      if (containsNoiseKeyword(inner)) {
        return ' ';
      }
      return full;
    },
  );
}

/**
 * Parse noisy YouTube karaoke/instrumental titles into clean song title/artist candidates,
 * isolating the true song artist rather than the YouTube uploader channel.
 */
export function parseYouTubeSongTitle(rawTitle: string, channelName?: string): ParsedSongTitle {
  const decoded = decodeHtmlEntities(rawTitle);
  let working = normalizePunctuation(decoded);
  let explicitArtist = '';

  // 1. Extract explicit attribution phrases before stripping brackets
  const attributionPatterns = [
    /(?:\([^()]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^)]+)\)|\[[^[\]]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^\]]+)\]|\{[^{}]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^}]+)\}|【[^【】]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^】]+)】|\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^)\]】|/]+))/i,
  ];
  for (const pattern of attributionPatterns) {
    const match = pattern.exec(working);
    const rawMatchedArtist = match?.[1] ?? match?.[2] ?? match?.[3] ?? match?.[4] ?? match?.[5];
    if (match && rawMatchedArtist) {
      const candidate = cleanAttributionArtist(rawMatchedArtist);
      if (candidate) {
        explicitArtist = candidate;
      }
      working = working.replace(match[0], ' ');
      break;
    }
  }

  // 2. Strip uploader channel name & noisy brackets
  working = stripChannelName(working, channelName);
  working = stripBracketedNoise(working, channelName);

  // Re-clean empty brackets left over after partial attribution removal
  working = working.replace(/\(\s*\)|\[\s*\]|\{\s*\}|【\s*】/g, ' ');
  working = normalizePunctuation(working);

  // 3. Split on segment delimiters (" - ", " | ", " : ", " // ")
  const rawSegments = working
    .split(/\s+(?:-|–|—|\||:|\/\/)\s+/)
    .map((seg) => cleanNoiseFromSegment(seg))
    .filter((seg) => seg.length > 0);

  // 4. Handle "<Title> by <Artist>" pattern when explicit attribution wasn't already extracted
  if (!explicitArtist) {
    for (let i = 0; i < rawSegments.length; i += 1) {
      const seg = rawSegments[i]!;
      const byMatch =
        /^(.+?)\s+\bby\b\s+((?!(?:me|you|myself|yourself|the\s+way|the\s+sea)\b).+)$/i.exec(seg);
      if (byMatch?.[1] && byMatch?.[2]) {
        const candidateTitle = cleanNoiseFromSegment(byMatch[1]);
        const candidateArtist = cleanAttributionArtist(byMatch[2]);
        if (candidateTitle && candidateArtist) {
          rawSegments[i] = candidateTitle;
          explicitArtist = candidateArtist;
          break;
        }
      }
    }
  }

  const cleanSegments = rawSegments.filter((seg) => seg.length > 0);

  if (explicitArtist) {
    const joinedTitle =
      cleanSegments
        .filter((seg) => seg.toLowerCase() !== explicitArtist.toLowerCase())
        .join(' - ') ||
      cleanSegments[0] ||
      decoded.trim();
    const cleanQuery = `${joinedTitle} ${explicitArtist}`.trim();
    return {
      title: joinedTitle,
      artist: explicitArtist,
      cleanQuery,
    };
  }

  if (cleanSegments.length >= 2) {
    const seg0 = cleanSegments[0]!;
    const seg1 = cleanSegments[1]!;
    const primary: SongTitlePair = { title: seg0, artist: seg1 };
    const swapped: SongTitlePair = { title: seg1, artist: seg0 };
    return {
      title: primary.title,
      artist: primary.artist,
      swapped,
      cleanQuery: `${primary.title} ${primary.artist}`.trim(),
    };
  }

  const singleRaw =
    cleanSegments[0] || cleanNoiseFromSegment(working) || decoded.trim() || 'Untitled';
  const bracketArtistMatch = /\(([^()]+)\)|\[([^\]]+)\]|\{([^{}]+)\}|【([^【】]+)】/.exec(
    singleRaw,
  );
  if (bracketArtistMatch) {
    const bracketInner = cleanAttributionArtist(
      bracketArtistMatch[1] ??
        bracketArtistMatch[2] ??
        bracketArtistMatch[3] ??
        bracketArtistMatch[4] ??
        '',
    );
    const outsideText = cleanNoiseFromSegment(singleRaw.replace(bracketArtistMatch[0], ' '));
    if (bracketInner && outsideText) {
      return {
        title: outsideText,
        artist: bracketInner,
        swapped: { title: bracketInner, artist: outsideText },
        cleanQuery: `${outsideText} ${bracketInner}`.trim(),
      };
    }
  }

  return {
    title: singleRaw,
    artist: '',
    cleanQuery: singleRaw,
  };
}
