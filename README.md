<p align="center">
  <img src="./public/logos/ezoke-logo-wide.png" alt="EZ Oke — Custom Karaoke" width="520" />
</p>

<h1 align="center">EzOke — Filipino Videoke, Reimagined</h1>

<p align="center">
  <strong>Your TV runs the videoke stage. Every phone is the songbook.</strong><br />
  An offline-first karaoke PWA and Android app for home videoke nights.
</p>

EzOke pairs a customizable, full-screen TV stage with a phone-based songbook and remote. The project is named KaraokeFlow internally (including its Android application ID); the app's user-facing brand is EzOke.

## Why EzOke

| Experience | What it includes |
| :--- | :--- |
| **Big-screen stage** | Custom backgrounds, lyric themes, video loops, YouTube PiP, OSD, queue display, and end-of-song scores |
| **Phone songbook** | Search, browse, reserve, rate, and control songs without playing audio on the guest phone |
| **Offline library** | Local MP3, MP4, M4A, WAV, WebM, MIDI, KAR, and dual-stem tracks stored for offline use |
| **Smart audio fallback** | Local tracks, non-YouTube audio, YouTube instrumental PiP, then burned-in YouTube karaoke |
| **Word-level lyrics** | Better Lyrics TTML, Unison timing, LRCLIB, local LRC/ELRC files, and cached offline lyrics |
| **Room controls** | QR/PIN joining, approval lobby, room lock, kick/ban, co-host roles, cooldowns, and guest limits |

<p align="center">
  <img src="./public/logos/ezoke-icon.png" alt="EzOke app icon" width="96" />
  &nbsp;&nbsp;
  <img src="./public/logos/ezoke-monogram.png" alt="EzOke monogram" width="96" />
</p>

## Operating Modes

- **Host TV Display (`/`, `/host`)**: Full-bleed `100vw x 100dvh` videoke stage with customizable scenic or uploaded backgrounds, styled lyrics, Top Videoke OSD bar (5-digit LED `SONG CODE`, `NOW PLAYING`, `RESERVED` strip, `ROOM` QR pill), an auto-hiding unified bottom dock, and an end-of-song rolling score overlay.
- **Solo / 1-Device Mode**: Use the built-in **Songbook (`F2`)**, **Remote (`F3`)**, and **Queue (`F4`)** drawers directly on the Host screen with no second device required.
- **Client Phone Songbook (`/join`, `/remote/:roomId`)**: Guests scan the Host's QR code or enter the 8-character Room ID + 4-digit PIN to browse the Songbook, search online, manage reservations, and use the `0–9` Virtual Remote—with zero audio playback on guest phones.

## 4-Tier Non-YouTube-First Audio & Lyrics Sourcing

Custom backgrounds, lyric fonts, sweep colors, and outlines work whenever audio and lyrics are decoupled. Both local and online search follow a strict 4-tier waterfall:

1. **Tier 1 — Host Local / Offline Library**: Imported `-1` audio/video (`.mp3`, `.mp4`, `.m4a`, `.wav`, `.webm`), **`.kar` / `.mid` Karaoke MIDI** via Web Audio synth (`Key +/-`, `Tempo +/-`, `Guide Melody`, embedded syllable lyrics), and **dual-stem tracks** (`instrumental.mp3` + `*_vocals.mp3` from optional local `stem-worker/` Demucs separation for a live **Guide Vocal Slider `0%–100%`**). Assigned sequential 5-digit `songCode`s (`10001+`).
2. **Tier 2 — Non-YouTube Online Audio + LRCLIB**: Searches CORS-enabled non-YouTube backing audio providers (`InternetArchiveProvider` and optional `SelfHostedCatalogProvider` via `VITE_SELF_HOSTED_CATALOG_URL`) paired with LRCLIB synced lyrics (`Custom Theme Ready`).
3. **Tier 3 — YouTube Instrumental + LRCLIB (PiP Theme Mode)**: Fallback when Tiers 1–2 miss. Plays `"<query> instrumental"` in a ToS-compliant corner PiP frame (`>= 220x200px`) while your custom stage background and styled lyrics stay on screen.
4. **Tier 4 — YouTube Burned-In Karaoke Video**: Explicit last-resort fallback (`youtube-video`). Renders fullscreen video and automatically hides the custom lyrics overlay so it does not collide with burned-in text.

Synced lyrics resolve separately: IndexedDB cache and paired local `.lrc` files are tried first, followed by word-timed Better Lyrics TTML, video-specific Unison timing, LRCLIB exact and fuzzy matches, then the optional lyrics proxy. Retrieved lyrics are cached for offline playback.

## Online-First Sync & Session Security

- **Online Default (`SupabaseRealtimeSyncAdapter`)**: Broadcast + Presence over WSS (`karaoke:room:<roomId>`) works natively from static Vercel deployments and Capacitor Android APKs with no custom WebSocket server.
- **Offline LAN Fallback (`LanWebSocketSyncAdapter` + `server/relay.ts`)**: For local Wi-Fi routers or phone hotspots with no internet, start `npm run relay` (port `8787`) and switch the Host Room modal to **Offline LAN Mode**.
- **5-Layer Session Security (`SessionSecurityManager`)**:
  1. Cryptographic 8-character Room ID + 128-bit QR `joinSecret` + 4-digit manual `joinPin` (with 5-attempt / 60s brute-force lockout).
  2. One-tap Room Lock (`isRoomLocked`).
  3. Optional Host Approval Lobby (`requireHostApproval`).
  4. Kick & Ban (`bannedClientIds`) + Guest vs. Co-Host roles (`sessionToken` per client).
  5. Per-guest active queue limits (`1–10`, default `3`), reservation cooldown (`reserveCooldownSec`, default `5s`), duplicate track guard, and one-tap PIN/QR rotation.

## Prerequisites & Environment Setup

- **Node.js 20+** and **npm 10+**
- Optional for YouTube fallback search: a **YouTube Data API v3** key
- Optional for online Host–Phone sync: a free **Supabase** project URL + anon key
- Optional for local stem separation: Python 3.10+ and `ffmpeg` (`stem-worker/README.md`)
- Optional for Android APK/AAB builds: **Android Studio** (Android SDK + JDK 17+)

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

| Variable | Purpose |
| :--- | :--- |
| `VITE_SUPABASE_URL` | Supabase project URL for online-first Host–Client Realtime sync |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable public key (`VITE_SUPABASE_ANON_KEY` also supported as legacy fallback) |
| `VITE_PUBLIC_APP_URL` | Public HTTPS app URL (e.g., `https://your-app.vercel.app`) for QR links generated by Android APK hosts |
| `VITE_SELF_HOSTED_CATALOG_URL` | Optional JSON index URL for a LAN/NAS `-1` audio + LRC catalog |
| `VITE_YOUTUBE_API_KEY` | YouTube Data API v3 key for Tier 3/4 fallback search |
| `VITE_LRCLIB_BASE_URL` | LRCLIB API base URL (defaults to `https://lrclib.net/api`) |
| `VITE_BETTER_LYRICS_BASE_URL` | Optional Better Lyrics API base URL for word/syllable-timed lyrics |
| `VITE_BETTER_LYRICS_API_KEY` | Optional API key for the keyed Better Lyrics endpoint |
| `VITE_UNISON_BASE_URL` | Optional Unison API base URL for YouTube video-specific timing |
| `VITE_LYRICS_PROXY_URL` | Optional Cloudflare Worker URL from `proxy/` for fallback lyrics providers |

## Development & Verification

```bash
npm install
npm run dev          # Vite dev server
npm run relay        # Optional offline LAN WebSocket relay on port 8787
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint across src/, tests/, proxy/, server/
npm run test -- --run
npm run build        # Production PWA bundle in dist/
npm run test:e2e     # Playwright Chromium E2E suite (requires `npx playwright install chromium`)
```

## Web Deployment (Vercel / Static Hosts)

`vercel.json` configures SPA rewrites (`/(.*) -> /index.html`) so `/host`, `/join`, and `/remote/:roomId` deep links work out of the box:

1. Connect the repository in **Vercel** (Framework: `Vite`, Build Command: `npm run build`, Output Directory: `dist`).
2. Add your `VITE_*` environment variables in Vercel Project Settings.
3. Deploy over HTTPS (required for Service Workers, Screen Wake Lock, and microphone monitoring).

## Android Capacitor Build & Signed Release

The Capacitor Android project lives under `android/` (App ID: `com.karaokeflow.app`).

```bash
npm run build
npx cap sync android
npx cap open android
```

To create a signed release build:

1. Generate a keystore (keep it outside Git):
   ```bash
   keytool -genkey -v -keystore karaokeflow-release.keystore -alias karaokeflow -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Configure `signingConfigs.release` in `android/app/build.gradle` reading credentials from `android/key.properties` or environment variables.
3. Build from `android/`:
   ```bash
   cd android
   ./gradlew assembleRelease   # android/app/build/outputs/apk/release/app-release.apk
   ./gradlew bundleRelease     # android/app/build/outputs/bundle/release/app-release.aab
   ```

## Repository Layout

- `docs/` — Product requirements, SDLC phases, system architecture, schemas, QA checklist, and `filipino_videoke_ui_spec.md`.
- `src/core/adapters/` — `LocalMediaAdapter` (with dual-stem guide vocal), `MidiKaraokeAdapter`, `RemoteAudioAdapter`, `YouTubeMediaAdapter`, `PlaybackController`.
- `src/core/audio/` — `VocalReducerNode`, `MicMixer`, `AudioPipeline`, `InternetArchiveProvider`, `SelfHostedCatalogProvider`.
- `src/core/lyrics/` — `lrcParser`, `syncEngine`, `LrclibProvider`, `ProxyLyricsProvider`, `LyricsService`.
- `src/core/search/` — `UnifiedSearchService` (4-tier waterfall).
- `src/core/sync/` — `SessionSecurityManager`, `SupabaseRealtimeSyncAdapter`, `LanWebSocketSyncAdapter`.
- `src/core/theme/` — `themeStore` (presets, custom backgrounds, lyric styles).
- `src/core/storage/` — Dexie v2 (`db.ts`), `StorageRepository`, `metadataExtractor`, `nativeFileBridge`.
- `src/core/platform/` — `wakeLock`, `networkStatus`, `androidBackButton`, `appRoute`.
- `src/features/` — Host stage (`player/`, `host/`), Client Songbook (`remote/`), `library/`, `queue/`, `search/`, `lyrics-editor/`, `settings/`.
- `server/` — Offline LAN WebSocket relay (`server/relay.ts`).
- `stem-worker/` — Optional local Demucs stem-separation companion (`stem-worker/README.md`).
- `proxy/` — Optional Cloudflare Worker lyrics proxy (`proxy/README.md`).
- `public/logos/` — EzOke brand assets: wide wordmark, app icon, and monogram.
