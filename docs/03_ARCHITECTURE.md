# 03 — System Architecture

## 1. High-Level Architecture Diagram

```mermaid
flowchart TD
    UI["React Stage & Library UI"] --> Store["Zustand Stores (Player, Queue, Library)"]
    Store --> MediaCtrl["PlaybackController"]
    Store --> LyricSvc["LyricsService"]
    Store --> Repo["StorageRepository"]

    MediaCtrl --> LocalAdp["LocalMediaAdapter (HTML5 Audio/Video)"]
    MediaCtrl --> YTAdp["YouTubeMediaAdapter (YT IFrame API)"]

    LocalAdp --> WebAudio["Web Audio DSP (Vocal Reducer & Mic Mixer)"]
    LyricSvc --> LrcParser["LRC / ELRC Parser & Sync Engine"]
    LyricSvc --> Lrclib["LrclibProvider (Direct HTTPS)"]
    LyricSvc --> ProxyProv["Optional Proxy LyricsProvider"]
    LyricSvc --> Repo

    Repo --> Dexie["IndexedDB (Dexie.js)"]
    Repo --> CapFS["Capacitor Filesystem (Android Native)"]
```

## 2. Core Design Patterns

### 2.1 `MediaSourceAdapter` (Strategy Pattern)
Both local files and YouTube videos are controlled through one uniform TypeScript interface (`src/core/adapters/MediaSourceAdapter.ts`):

```ts
export type MediaSourceType = 'local-audio' | 'local-video' | 'youtube';

export interface MediaSourceAdapter {
  readonly type: MediaSourceType;
  readonly supportsAudioDsp: boolean;
  load(track: Track): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seekTo(ms: number): void;
  setVolume(volume: number): void; // 0.0 - 1.0
  setPlaybackRate(rate: number): void; // 0.5 - 1.5
  getCurrentTimeMs(): number;
  getDurationMs(): number;
  onEnded(cb: () => void): () => void;
  onError(cb: (err: Error) => void): () => void;
  destroy(): void;
}
```

- `LocalMediaAdapter`: Wraps `<audio>` or `<video>`, creates/revokes Blob URLs (or uses Capacitor `convertFileSrc` on Android), and sets `supportsAudioDsp = true`.
- `YouTubeMediaAdapter`: Wraps `window.YT.Player`, manages IFrame script loading, polls/reads `player.getCurrentTime() * 1000`, and sets `supportsAudioDsp = false`.

### 2.2 `LyricsProvider` Chain of Responsibility
`LyricsService` resolves lyrics in this exact priority order:
1. **Local Cache (IndexedDB)** — instant, 100% offline.
2. **Paired Local `.lrc` File** — imported alongside the audio file.
3. **LRCLIB Exact Match** (`/api/get?track_name=...&artist_name=...&duration=...`) — free, synced LRC.
4. **LRCLIB Fuzzy Search** (`/api/search?q=...`) — picks best duration match (`+/- 5s` tolerance) or lets user choose.
5. **Optional Proxy Provider** (e.g., Genius plain lyrics) — only if `VITE_LYRICS_PROXY_URL` is configured.

Whenever step 3–5 returns lyrics, `LyricsService` automatically saves them into IndexedDB under the track's ID so future offline playback works immediately.

### 2.3 High-Precision Lyric Sync Loop
- Do **not** store `currentTimeMs` in React component state at 60fps via `setInterval` (causes unnecessary re-renders and jitter).
- Instead, run a `requestAnimationFrame` loop inside `useLyricSync.ts` that reads `effectiveTime = adapter.getCurrentTimeMs() + track.syncOffsetMs`, runs binary search over sorted `LyricLine[]`, and updates React state **only when `activeLineIndex` (or `activeWordIndex` for ELRC) changes**.

### 2.4 Web Audio DSP Pipeline (Local Media Only)

```mermaid
flowchart LR
    Src["MediaElementAudioSource"] --> Split["ChannelSplitter (L, R)"]
    Split --> Dry["Dry Gain"]
    Split --> Inv["Invert R (-1) + Sum L+R"]
    Inv --> Wet["Vocal-Reduced Gain"]
    Dry --> Master["Master Gain"]
    Wet --> Master
    Mic["Mic getUserMedia"] --> MicGain["Mic Gain"]
    MicGain --> Reverb["Optional Convolver Reverb"]
    MicGain --> Master
    Reverb --> Master
    Master --> Out["AudioContext Destination"]
```

- **Vocal Reduction Toggle**: Crossfades `Dry Gain` (1 -> 0) and `Vocal-Reduced Gain` (0 -> 1). Because lead vocals are usually panned dead-center, `L - R` cancels center vocals while retaining stereo instrumentation. (Add a low-pass bypass `< 120Hz` optional enhancement to preserve center-panned bass.)
- **Echo Prevention**: Always warn users to wear headphones or position the mic away from speakers when enabling live mic monitoring.

### 2.5 Offline & Android Native Storage Strategy
- **Web PWA**: Store track metadata and `.lrc` strings in IndexedDB via Dexie. Store imported local audio/video `Blob` objects in a dedicated Dexie `mediaBlobs` table (separate from `tracks` so listing the library stays fast without loading megabytes of blobs into memory).
- **Android (Capacitor)**: Prefer storing native file URIs (`Capacitor.convertFileSrc(uri)`) via `@capacitor/filesystem` instead of duplicating large MP4 files into IndexedDB, preventing WebView storage quota eviction.
