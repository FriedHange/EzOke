#!/usr/bin/env node
/**
 * Fetches embeddable YouTube karaoke/backing tracks via YouTube Data API v3
 * (`channels.list` + `playlistItems.list` + `videos.list`) and writes a compact
 * static catalog to `public/data/songbook-catalog.json`.
 *
 * Usage: npm run catalog:fetch
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, 'public', 'data', 'songbook-catalog.json');

const TARGET_MIN_SONGS = 2200;
const TARGET_MAX_SONGS = 3200;
const MAX_ITEMS_PER_CHANNEL = 650;
const FIRST_SONG_CODE = 10011;

const ARTIST_FIRST_HANDLES = new Set([
  '@SingKingKaraoke',
  '@ZoomKaraokeOfficial',
  '@CCKaraoke',
  '@PianoNest',
]);

const TITLE_FIRST_HANDLES = new Set([
  '@CoversPH',
  '@AtomicKaraoke',
  '@Karafun',
  '@KaraFunChannel',
]);

const CHANNEL_HANDLES = [
  '@SingKingKaraoke',
  '@CoversPH',
  '@AtomicKaraoke',
  '@ZoomKaraokeOfficial',
  '@Karafun',
  '@CCKaraoke',
];

const NOISE_KEYWORDS = [
  'karaoke',
  'videoke',
  'instrumental',
  'minus one',
  'minus 1',
  'no vocals',
  'without backing vocals',
  'no backing vocals',
  'guide melody',
  'backing track',
  'playback',
  'official music video',
  'music video',
  'official video',
  'official audio',
  'lyric video',
  'with lyrics on screen',
  'lyrics on screen',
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
  'semitones',
  'semitone',
  'key',
  'sing king',
  'karafun',
  'atomic karaoke',
  'coversph',
  'covers ph',
  'zoom karaoke',
  'cc karaoke',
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
  'uvr',
  'sam',
];

const NOISE_PHRASES_STANDALONE = [
  'official music video',
  'official video',
  'official audio',
  'music video',
  'lyric video',
  'with lyrics on screen',
  'lyrics on screen',
  'with lyrics',
  'karaoke version',
  'instrumental version',
  'instrumental visualizer',
  'mini karaoke',
  'piano karaoke',
  'acoustic karaoke',
  'guitar karaoke',
  'atomic karaoke',
  'sing king karaoke',
  'sing king',
  'karafun',
  'coversph',
  'covers ph',
  'zoom karaoke official',
  'zoom karaoke',
  'cc karaoke',
  'platinum karaoke',
  'platinum',
  'without backing vocals',
  'no backing vocals',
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
  'hd karaoke',
  'hq',
  'hd',
  '4k',
  'mv',
];

const EXCLUDED_TITLE_REGEX =
  /\b(nonstop|non-stop|megamix|compilation|mashup|playlist|tutorial|medley|top\s*\d+|full\s+album|1\s*hour|\d+\s*hours?|hour\s+mix|mini\s+karaoke|college\s+fight\s+song|shout\s*out|today\s+we\s+are|song\s+highlight|visualizer)\b|#shorts\b/i;

function loadEnvFile(envPath) {
  const out = {};
  if (!fs.existsSync(envPath)) {
    return out;
  }
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) {
      continue;
    }
    const idx = trimmed.indexOf('=');
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function decodeHtmlEntities(input) {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripEmojiAndHashtags(input) {
  return input
    .replace(/#[A-Za-z0-9_]+/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePunctuation(input) {
  return input
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, ' - ')
    .replace(/[\uFF5C\u2502\u2022]/g, ' | ')
    .replace(/\/\//g, ' | ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsNoiseKeyword(text) {
  const lower = text.toLowerCase();
  if (/(?:^|\s)-1(?:\s|$)/.test(lower)) {
    return true;
  }
  return NOISE_KEYWORDS.some((kw) => {
    const escaped = escapeRegex(kw);
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(lower);
  });
}

function cleanNoiseFromSegment(segment) {
  let current = segment.trim();
  for (const phrase of NOISE_PHRASES_STANDALONE) {
    const escaped = escapeRegex(phrase);
    current = current.replace(
      new RegExp(`(?:^|\\s|[|/•-])${escaped}(?=\\s|$|[|/•)\\]-])`, 'gi'),
      ' ',
    );
  }
  current = current.replace(/(?:^|\s)[+-][1-6](?=\s|$)/g, ' ');
  current = current.replace(/\s*\/\s*(?:instrumental|karaoke)\s*\)?/gi, ' ');
  current = current.replace(/^[\s\-|:/•()[\]]+|[\s\-|:/•]+$/g, '');
  if ((current.match(/\(/g)?.length ?? 0) === 0) {
    current = current.replace(/\)+/g, '');
  }
  current = current.replace(/\s+/g, ' ').trim();
  return current;
}

function cleanAttributionArtist(rawArtist) {
  let cleaned = cleanNoiseFromSegment(rawArtist);
  cleaned = cleaned.replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '').trim();
  return cleaned;
}

function stripChannelName(input, channelName) {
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

function stripBracketedNoise(input, channelName) {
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

function toDisplayCaseIfAllCaps(text) {
  const letters = text.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 4 && text === text.toUpperCase()) {
    return text.replace(/\b([A-Z])([A-Z']*)\b/g, (_, first, rest) => {
      return `${first}${rest.toLowerCase()}`;
    });
  }
  return text;
}

function extractSongParts(rawTitle, channelName, handle) {
  const decoded = stripEmojiAndHashtags(decodeHtmlEntities(rawTitle));
  let working = normalizePunctuation(decoded);
  let explicitArtist = '';

  const attributionRegex =
    /(?:\([^()]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^)]+)\)|\[[^[\]]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^\]]+)\]|\{[^{}]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^}]+)\}|【[^【】]*?\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^】]+)】|\b(?:originally\s+performed\s+by|made\s+famous\s+by|in\s+the\s+style\s+of|performed\s+by)\s+([^)\]】|/]+))/i;

  const match = attributionRegex.exec(working);
  const rawMatchedArtist = match?.[1] ?? match?.[2] ?? match?.[3] ?? match?.[4] ?? match?.[5];
  if (match && rawMatchedArtist) {
    const candidate = cleanAttributionArtist(rawMatchedArtist);
    if (candidate) {
      explicitArtist = candidate;
    }
    working = working.replace(match[0], ' ');
  }

  working = stripChannelName(working, channelName);
  working = stripBracketedNoise(working, channelName);
  working = working.replace(/\(\s*\)|\[\s*\]|\{\s*\}|【\s*】/g, ' ');
  working = normalizePunctuation(working);

  const rawSegments = working
    .split(/\s+(?:-|–|—|\||:|\/\/)\s+/)
    .map((seg) => cleanNoiseFromSegment(seg))
    .filter((seg) => seg.length > 0);

  if (!explicitArtist) {
    for (let i = 0; i < rawSegments.length; i += 1) {
      const seg = rawSegments[i];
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
      '';
    return {
      title: toDisplayCaseIfAllCaps(joinedTitle),
      artist: toDisplayCaseIfAllCaps(explicitArtist),
    };
  }

  if (cleanSegments.length >= 2) {
    const seg0 = cleanSegments[0];
    const seg1 = cleanSegments[1];

    const seg0AllCaps = /[A-Z]{3}/.test(seg0) && seg0 === seg0.toUpperCase() && /[a-z]/.test(seg1);
    const seg1AllCaps = /[A-Z]{3}/.test(seg1) && seg1 === seg1.toUpperCase() && /[a-z]/.test(seg0);

    let title = seg1;
    let artist = seg0;

    if (seg0AllCaps) {
      // CoversPH / Atomic style: "SONG TITLE - Original Artist"
      title = seg0;
      artist = seg1;
    } else if (seg1AllCaps) {
      // "Artist - SONG TITLE"
      title = seg1;
      artist = seg0;
    } else if (TITLE_FIRST_HANDLES.has(handle) && !ARTIST_FIRST_HANDLES.has(handle)) {
      title = seg0;
      artist = seg1;
    } else {
      title = seg1;
      artist = seg0;
    }

    return {
      title: toDisplayCaseIfAllCaps(title),
      artist: toDisplayCaseIfAllCaps(artist),
    };
  }

  return { title: '', artist: '' };
}

function parseIsoDurationSec(iso) {
  if (!iso) return 0;
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso);
  if (!m) return 0;
  const h = Number(m[1] ?? 0);
  const min = Number(m[2] ?? 0);
  const s = Number(m[3] ?? 0);
  return h * 3600 + min * 60 + s;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const data = await res.json();
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

async function resolveChannelUploads(handle, apiKey) {
  const url = new URL('https://www.googleapis.com/youtube/v3/channels');
  url.searchParams.set('part', 'contentDetails,snippet');
  url.searchParams.set('forHandle', handle);
  url.searchParams.set('key', apiKey);
  const data = await fetchJson(url.toString());
  const item = data?.items?.[0];
  if (!item) return null;
  return {
    channelId: item.id,
    channelTitle: item.snippet?.title || handle,
    uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads || null,
  };
}

async function fetchPlaylistItems(playlistId, apiKey, maxItems) {
  const collected = [];
  let pageToken = '';

  while (collected.length < maxItems) {
    const url = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
    url.searchParams.set('part', 'snippet');
    url.searchParams.set('playlistId', playlistId);
    url.searchParams.set('maxResults', '50');
    url.searchParams.set('key', apiKey);
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const data = await fetchJson(url.toString());
    const items = Array.isArray(data?.items) ? data.items : [];
    for (const item of items) {
      const videoId = item?.snippet?.resourceId?.videoId;
      const title = item?.snippet?.title;
      const channelTitle =
        item?.snippet?.videoOwnerChannelTitle || item?.snippet?.channelTitle || '';
      if (typeof videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(videoId) && title) {
        collected.push({ videoId, rawTitle: title, channelTitle });
      }
      if (collected.length >= maxItems) break;
    }

    pageToken = data?.nextPageToken || '';
    if (!pageToken) break;
  }

  return collected;
}

async function fetchVideoDetailsMap(videoIds, apiKey) {
  const details = new Map();
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'contentDetails,status');
    url.searchParams.set('id', batch.join(','));
    url.searchParams.set('key', apiKey);

    const data = await fetchJson(url.toString());
    for (const item of data?.items ?? []) {
      const id = item?.id;
      if (!id) continue;
      const privacy = item?.status?.privacyStatus;
      const embeddable = item?.status?.embeddable !== false;
      const durationSec = parseIsoDurationSec(item?.contentDetails?.duration);
      details.set(id, { privacy, embeddable, durationSec });
    }
  }
  return details;
}

async function main() {
  const envFromFile = loadEnvFile(path.join(ROOT_DIR, '.env'));
  const apiKey = (process.env.VITE_YOUTUBE_API_KEY || envFromFile.VITE_YOUTUBE_API_KEY || '').trim();
  if (!apiKey) {
    console.error('Missing VITE_YOUTUBE_API_KEY in environment or .env');
    process.exit(1);
  }

  const candidateById = new Map();
  const seenPlaylistIds = new Set();

  for (const handle of CHANNEL_HANDLES) {
    if (candidateById.size >= TARGET_MAX_SONGS + 900) break;
    try {
      const ch = await resolveChannelUploads(handle, apiKey);
      if (!ch?.uploadsPlaylistId || seenPlaylistIds.has(ch.uploadsPlaylistId)) {
        continue;
      }
      seenPlaylistIds.add(ch.uploadsPlaylistId);
      const items = await fetchPlaylistItems(ch.uploadsPlaylistId, apiKey, MAX_ITEMS_PER_CHANNEL);
      let added = 0;
      for (const item of items) {
        if (!candidateById.has(item.videoId)) {
          candidateById.set(item.videoId, {
            ...item,
            channelTitle: item.channelTitle || ch.channelTitle,
            handle,
          });
          added += 1;
        }
      }
      console.log(`Channel ${handle} (${ch.channelTitle}): +${added} candidates (total ${candidateById.size})`);
    } catch (err) {
      console.warn(`Skipping ${handle}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const candidateIds = Array.from(candidateById.keys());
  console.log(`Fetching video durations & embeddability for ${candidateIds.length} candidates...`);
  const detailsMap = await fetchVideoDetailsMap(candidateIds, apiKey);

  const seenTitleArtist = new Set();
  const rows = [];
  let nextCode = FIRST_SONG_CODE;

  for (const videoId of candidateIds) {
    if (rows.length >= TARGET_MAX_SONGS) break;
    const item = candidateById.get(videoId);
    const detail = detailsMap.get(videoId);
    if (!item || !detail) continue;
    if (detail.privacy !== 'public' || !detail.embeddable) continue;
    if (detail.durationSec < 90 || detail.durationSec > 600) continue;
    if (EXCLUDED_TITLE_REGEX.test(item.rawTitle)) continue;

    let { title, artist } = extractSongParts(item.rawTitle, item.channelTitle, item.handle);
    title = title.replace(/^["']+|["']+$/g, '').trim();
    artist = artist.replace(/^["']+|["']+$/g, '').trim();

    if (title.length < 2 || artist.length < 2) continue;
    if (title.length > 75 || artist.length > 55) continue;
    if (containsNoiseKeyword(artist) && artist.split(/\s+/).length <= 2) continue;
    if (artist.toLowerCase() === item.channelTitle.toLowerCase()) continue;

    const dedupeKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
    if (seenTitleArtist.has(dedupeKey)) continue;
    seenTitleArtist.add(dedupeKey);

    const songCode = String(nextCode).padStart(5, '0');
    nextCode += 1;
    rows.push([songCode, videoId, title, artist, detail.durationSec]);
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const payload = {
    version: `${new Date().toISOString().slice(0, 10)}-v1`,
    generatedAt: new Date().toISOString(),
    count: rows.length,
    fields: ['songCode', 'youtubeVideoId', 'title', 'artist', 'durationSec'],
    rows,
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload), 'utf8');
  const bytes = fs.statSync(OUTPUT_PATH).size;
  console.log(`Wrote ${rows.length} verified YouTube karaoke songs to ${OUTPUT_PATH} (${(bytes / 1024).toFixed(1)} KB).`);

  if (rows.length < TARGET_MIN_SONGS - 700) {
    console.error(`Expected at least 1500 songs, got ${rows.length}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
