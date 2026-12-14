# 05 — Data Schemas & External API Contracts

## 1. Core Domain Models (`src/types/`)

### `Track`
```ts
export type MediaSourceType = 'local-audio' | 'local-video' | 'youtube';

export interface Track {
  id: string;                     // UUID for local tracks, or "yt:<videoId>" for YouTube
  sourceType: MediaSourceType;
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  thumbnailUrl?: string;
  youtubeVideoId?: string;        // Set when sourceType === 'youtube'
  localFileUri?: string;          // Capacitor native URI on Android
  hasBlobInDb?: boolean;          // True when stored in IndexedDB mediaBlobs (Web)
  syncOffsetMs: number;           // Default 0; positive = lyrics appear earlier
  lyricsId?: string;              // Foreign key to LyricsDocument.id
  isFavorite: boolean;
  createdAt: number;              // Unix epoch ms
  lastPlayedAt?: number;
}
```

### `LyricsDocument`
```ts
export interface LyricWord {
  timeMs: number;
  text: string;
}

export interface LyricLine {
  timeMs: number;                 // Start timestamp in ms
  endTimeMs?: number;             // Optional explicit end timestamp
  text: string;
  words?: LyricWord[];            // Populated for Enhanced LRC (<mm:ss.xx>)
}

export type LyricsSource = 'local-file' | 'lrclib' | 'proxy' | 'manual';

export interface LyricsDocument {
  id: string;                     // Usually matches Track.id or normalized "artist::title"
  trackId?: string;
  title: string;
  artist: string;
  isSynced: boolean;
  rawLrc?: string;                // Original LRC string for editing/export
  lines: LyricLine[];             // Sorted ascending by timeMs
  plainText?: string;             // Fallback when isSynced === false
  source: LyricsSource;
  updatedAt: number;
}
```

### `QueueItem`
```ts
export interface QueueItem {
  queueId: string;                // Unique per queue entry (allows duplicate songs)
  track: Track;
  addedBy?: string;               // Optional singer name in Party Mode
  addedAt: number;
}
```

## 2. IndexedDB Schema (`src/core/storage/db.ts` via Dexie.js)

```ts
// Database Name: KaraokeFlowDB (Version 1)
tracks: 'id, sourceType, title, artist, isFavorite, lastPlayedAt, createdAt'
mediaBlobs: 'trackId'             // { trackId: string, blob: Blob, mimeType: string }
lyrics: 'id, trackId, title, artist, updatedAt'
settings: 'key'                   // Key-value app preferences
```

**Performance Rule**: Never join `mediaBlobs` when querying `tracks` for the library list. Load the `Blob` lazily only inside `LocalMediaAdapter.load(track)`.

## 3. LRC & Enhanced LRC Parser Specification

`src/core/lyrics/lrcParser.ts` MUST support:
- Metadata tags: `[ti:Title]`, `[ar:Artist]`, `[al:Album]`, `[offset:+/-ms]`.
- Standard timestamps: `[mm:ss.xx]` (centiseconds) and `[mm:ss.xxx]` (milliseconds).
- Multi-timestamp lines: `[00:12.00][01:05.50] Chorus line` -> expands into two sorted `LyricLine` entries.
- Enhanced LRC word tags: `[00:12.00] <00:12.00>Hello <00:12.45>world` -> populates `words[]`.
- Graceful fallback: If no valid timestamps exist, return `isSynced: false` with `plainText`.
- Serializer: `serializeLrc(doc: LyricsDocument): string` to export edited/synced lyrics as `.lrc`.

## 4. External API Contracts

### 4.1 LRCLIB API (Primary Lyrics Source — Free, No Auth, CORS-Enabled)
- **Base URL**: `https://lrclib.net/api`
- **Recommended Header**: `Lrclib-Client: KaraokeFlow/1.0 (https://github.com/your-org/karaoke-flow)` (note: browsers restrict setting `User-Agent`, so send `Lrclib-Client` or omit if preflight blocks it).
- **Exact Lookup**:
  - `GET /api/get?artist_name={artist}&track_name={title}&duration={seconds}`
  - Returns `200 OK` JSON: `{ id, trackName, artistName, albumName, duration, instrumental, plainLyrics, syncedLyrics }`.
  - Returns `404` if no exact match -> automatically fall back to `/api/search`.
- **Fuzzy Search**:
  - `GET /api/search?q={artist + " " + title}`
  - Returns `200 OK` JSON array of candidates. Prefer candidates where `syncedLyrics !== null` and `Math.abs(candidate.duration - trackDurationSec) <= 5`.

### 4.2 YouTube Data API v3 (Online Search)
- **Endpoint**: `GET https://www.googleapis.com/youtube/v3/search`
- **Query Params**: `part=snippet&type=video&videoEmbeddable=true&maxResults=15&q={query}&key={VITE_YOUTUBE_API_KEY}`
- **Important**: Always set `videoEmbeddable=true` so search results exclude videos blocked from IFrame playback.
- **Duration Fetch**: Batch video IDs into `GET https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id={commaSeparatedIds}&key={VITE_YOUTUBE_API_KEY}` and parse ISO 8601 duration (`PT3M42S`) into `durationMs`.
- **Quota Awareness**: Cache search responses in memory (10-minute TTL) to conserve the free 10,000 units/day YouTube API quota.

### 4.3 YouTube IFrame Player API (Online Playback)
- Script: `https://www.youtube.com/iframe_api`
- Player Vars: `autoplay: 1, controls: 1, modestbranding: 1, rel: 0, playsinline: 1, enablejsapi: 1`
- Handle `onError` codes (`101`, `150` = owner disabled embedding) by showing a clear toast and offering to skip to the next queue item.
