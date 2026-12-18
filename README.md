<div align="center">
  <img src="public/logos/ezoke-logo-wide.png" alt="EzOke logo" width="280" />

  <p>
    An offline-first videoke web app (PWA) and Android app (Capacitor) that turns a TV or laptop into the stage and any guest phone into the songbook remote.
  </p>

  <p>
    <a href="https://ezoke-c0abd5bxatbdceb7.eastasia-01.azurewebsites.net"><strong>Open Live App</strong></a>
    ·
    <a href="#quick-start">Quick Start</a>
    ·
    <a href="#how-it-works">How It Works</a>
    ·
    <a href="#deployment">Deployment</a>
    ·
    <a href="#repository-layout">Architecture</a>
  </p>
</div>

---

## Overview

Most home karaoke setups either bury lyrics inside low-resolution videos or force guests to pass one laptop around. EzOke separates the stage display from the songbook so guests browse, search, and reserve tracks from their phones while the host screen plays audio, synced lyrics, and reactive visuals.

It ships with **2,210 pre-indexed YouTube karaoke songs** (codes `10011`–`12220`) ready for instant reservation, plus local `.mp3`, `.mp4`, and `.kar`/`.mid` MIDI support for offline parties.

## Key Capabilities

- **Full-bleed TV Stage (`/`, `/host`)**: Displays lyrics, a 5-digit LED song code, now-playing metadata, an expanded reserved queue strip, an auto-hiding transport dock, and an end-of-song score overlay.
- **Phone Songbook Remote (`/join`, `/remote/:roomId`)**: Guests join by scanning the host QR code (with built-in camera fallback via `BarcodeDetector` + `jsQR`) or entering the 8-character Room ID and 4-digit PIN. Guest phones stay silent and act solely as remotes.
- **Solo Mode (One Device)**: Open **Songbook (`F2`)**, **Keypad**, or **Queue (`F4`)** directly on the host screen when you are singing without a second device.
- **Word and Syllable Lyric Timing**: Pulls synced lyrics from **Better Lyrics (TTML)**, **Unison**, and **LRCLIB** with a live `±60s` sync adjustment (`-2s`, `-500ms`, `-100ms`, `+100ms`, `+500ms`, `+2s`) scoped per song so tweaks never leak into the next track.
- **Song-Adaptive Stage Visuals**: Scenic presets (including the classic Filipino **Nostalgia** style), uploaded videos/images, or remote backdrop URLs shift color and glow dynamically with each song's tempo and audio energy using GPU-composited transforms.
- **Start-to-End Auto-Songbook**: Tracks that finish naturally from start to end are verified and added to the songbook automatically; skipped or stopped tracks stay out.
- **Playback Lifecycle Safety**: Music stops immediately on stop/dequeue, route exit, page reload, `pagehide`, or bfcache restore, and pauses when backgrounded.

## How It Works

### 4-Tier Audio and Lyrics Sourcing

EzOke keeps lyrics styled and customizable whenever audio and lyrics are separate. Local and online searches follow a strict four-tier order:

1. **Tier 1: Host Local & Offline Library**  
   Imports `-1` audio/video (`.mp3`, `.mp4`, `.m4a`, `.wav`, `.webm`), **`.kar` / `.mid` MIDI karaoke** via Web Audio synthesis (live key shift, tempo control, guide melody, embedded syllable lyrics), and optional dual-stem tracks (`instrumental.mp3` + `*_vocals.mp3`) for a live guide vocal slider (`0%–100%`). Assigned sequential 5-digit codes (`10001+`).
2. **Tier 2: Non-YouTube Online Audio + Synced Lyrics**  
   Searches CORS-enabled backing audio from `InternetArchiveProvider` and an optional `SelfHostedCatalogProvider` (`VITE_SELF_HOSTED_CATALOG_URL`), paired with synced lyrics from Better Lyrics, Unison, or LRCLIB.
3. **Tier 3: YouTube Instrumental + App Lyrics (PiP Mode)**  
   Plays the audio in a corner picture-in-picture frame while the app displays custom styled lyrics and reactive backgrounds on stage.
4. **Tier 4: YouTube Video Fallback**  
   When synced lyrics are unavailable, switches to fullscreen YouTube video and hides the custom lyrics layer so text never overlaps.

### Sync Modes and Room Security

- **Online Sync (`SupabaseRealtimeSyncAdapter`)**: Broadcast + Presence over WSS (`karaoke:room:<roomId>`) with automatic retry on timeout so static web deployments and Android APKs work together over any network.
- **Offline LAN Fallback (`LanWebSocketSyncAdapter`)**: Run `npm run relay` (port `8787`) and switch the Host Room modal to **Offline LAN Mode** for Wi-Fi routers or hotspots without internet.
- **5-Layer Session Security (`SessionSecurityManager`)**:
  1. Cryptographic 8-character Room ID, 128-bit QR `joinSecret`, and 4-digit `joinPin` with 5-attempt / 60s lockout.
  2. One-tap Room Lock (`isRoomLocked`).
  3. Optional Host Approval Lobby (`requireHostApproval`).
  4. Kick/Ban (`bannedClientIds`) plus Guest and Co-Host permission roles.
  5. Per-guest active queue limits (`1–10`, default `3`), reservation cooldown (`5s` default), duplicate track guard, and one-tap PIN/QR rotation.

## Quick Start

### Prerequisites

- **Node.js 20+** and **npm 10+**
- Optional: **Supabase** project (for online Host-to-Phone sync)
- Optional: **YouTube Data API v3** key (for live Tier 3/4 online search beyond the 2,210 bundled songs)
- Optional: **Python 3.10+** and `ffmpeg` (for `stem-worker/` local stem separation)
- Optional: **Android Studio** with JDK 17+ (for Capacitor Android APK/AAB builds)

### Install and Run

```bash
git clone https://github.com/FriedHange/EzOke.git
cd EzOke
cp .env.example .env
npm install
npm run dev
```

### Environment Variables

| Variable | Purpose |
| :--- | :--- |
| `VITE_SUPABASE_URL` | Supabase project URL for online Host–Phone Realtime sync |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase public publishable key (`VITE_SUPABASE_ANON_KEY` also supported) |
| `VITE_PUBLIC_APP_URL` | Public HTTPS URL used inside QR join links (recommended for Android APK hosts) |
| `VITE_YOUTUBE_API_KEY` | YouTube Data API v3 key for live online search |
| `VITE_BETTER_LYRICS_BASE_URL` | Better Lyrics TTML API base URL (defaults to `https://lyrics-api.boidu.dev`) |
| `VITE_BETTER_LYRICS_API_KEY` | Optional API key for Better Lyrics |
| `VITE_UNISON_BASE_URL` | Unison community word-synced lyrics endpoint (defaults to `https://unison.boidu.dev`) |
| `VITE_LRCLIB_BASE_URL` | LRCLIB base URL (defaults to `https://lrclib.net/api`) |
| `VITE_LYRICS_PROXY_URL` | Optional Cloudflare Worker URL from `proxy/` |
| `VITE_SELF_HOSTED_CATALOG_URL` | Optional JSON index URL for a LAN/NAS `-1` audio catalog |
| `VITE_APP_NAME` | Display app name (defaults to `EzOke`) |

### Scripts and Verification

```bash
npm run dev                     # Start Vite dev server
npm run relay                   # Start offline LAN WebSocket relay (port 8787)
npm run typecheck               # TypeScript check (tsc --noEmit)
npm run lint                    # ESLint check across the repo
npm run test -- --run           # Vitest unit & component test suite
npm run build                   # Production PWA bundle in dist/
npm run start                   # Serve dist/ with /healthz and SPA routing
npm run test:e2e                # Playwright Chromium E2E tests
npm run catalog:fetch           # Rebuild public/data/songbook-catalog.json from YouTube
npm run catalog:seed-supabase   # Seed the songbook table in Supabase
```

## Deployment

### Azure App Service (Primary)

Pushes to `main` trigger `.github/workflows/main_ezoke.yml`, which builds, tests, packages `dist/` + `server/serve-dist.mjs`, and deploys to Azure App Service:

- **Live URL**: [https://ezoke-c0abd5bxatbdceb7.eastasia-01.azurewebsites.net](https://ezoke-c0abd5bxatbdceb7.eastasia-01.azurewebsites.net)
- **Health Check**: `/healthz`

### Static Hosts (Vercel / Netlify)

`vercel.json` includes SPA fallback rewrites so `/host`, `/join`, and `/remote/:roomId` resolve cleanly. Set your build command to `npm run build`, output directory to `dist`, and configure your `VITE_*` variables over HTTPS (required for Service Workers, Wake Lock, and microphone access).

### Android (Capacitor)

The Android project lives under `android/` (App ID: `com.karaokeflow.app`).

```bash
npm run build
npx cap sync android
npx cap open android
```

To build a signed release from `android/`:

```bash
cd android
./gradlew assembleRelease   # app-release.apk
./gradlew bundleRelease     # app-release.aab
```

## Repository Layout

| Path | Description |
| :--- | :--- |
| `src/app/` | Root shell, routing, keyboard shortcuts, and playback lifecycle hooks |
| `src/core/adapters/` | `LocalMediaAdapter`, `MidiKaraokeAdapter`, `RemoteAudioAdapter`, `YouTubeMediaAdapter`, `PlaybackController` |
| `src/core/audio/` | `AudioPipeline`, `MicMixer`, `stageReactivity`, `InternetArchiveProvider`, `SelfHostedCatalogProvider` |
| `src/core/lyrics/` | `lrcParser`, `ttmlParser`, `syncEngine`, `sweepTiming`, `BetterLyricsProvider`, `LrclibProvider`, `LyricsService` |
| `src/core/search/` | `UnifiedSearchService` (4-tier waterfall) |
| `src/core/storage/` | Dexie database, `StorageRepository`, `bundledCatalog`, `SupabaseSongbookRepository`, `metadataExtractor` |
| `src/core/sync/` | `SessionSecurityManager`, `SupabaseRealtimeSyncAdapter`, `LanWebSocketSyncAdapter`, `qrDecoder` |
| `src/core/theme/` | Theme presets, custom backgrounds, and lyric style store |
| `src/core/platform/` | `playbackLifecycle`, `wakeLock`, `networkStatus`, `androidBackButton`, `appRoute` |
| `src/features/` | Host stage (`player/`, `host/`), Phone remote (`remote/`), `landing/`, `queue/`, `search/`, `lyrics-editor/`, `settings/` |
| `public/data/` | Bundled `songbook-catalog.json` (2,210 verified embeddable YouTube karaoke tracks) |
| `public/logos/` | Brand logo assets (`ezoke-logo-wide.png`, `ezoke-icon.png`, `ezoke-monogram.png`) |
| `server/` | Production static server (`serve-dist.mjs`) and offline LAN relay (`relay.ts`) |
| `scripts/` | Songbook catalog fetcher and Supabase seeder scripts |
| `supabase/` | Database migrations (`001_songbook_songs.sql`) |
| `stem-worker/` | Optional local Demucs stem-separation worker |
| `proxy/` | Optional Cloudflare Worker lyrics proxy |

---

<div align="center">
  <img src="public/logos/ezoke-icon.png" alt="EzOke icon" width="40" />
  <br />
  <sub>Built for living-room videoke nights and offline party setups.</sub>
</div>
