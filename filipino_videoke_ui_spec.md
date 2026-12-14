# 07 — Traditional Filipino Videoke UI/UX, Host–Client Songbook & Theme-First `-1` Sourcing Specification

This specification redesigns the current studio-dashboard UI into an authentic **Filipino Videoke system** (inspired by Platinum Karaoke, TJ Media, and Grand Videoke) built around four pillars:

1. **Theme-First Custom Stage**: Full-bleed customizable backgrounds, themes, and styled lyrics—making **non-YouTube `-1` audio + synced lyrics** the default and **YouTube the very last fallback**.
2. **Host Display + Client Phone Songbook**: One device acts as the TV/karaoke display while guests use their phones as the Digital Songbook and Remote—while remaining **100% usable on a single device**.
3. **Online-First Sync (Vercel + Android APK) with Offline Fallback**: Real-time sync works online out of the box across Vercel web deployments and Capacitor Android APKs, falling back to local LAN/offline mode only when there is no internet.
4. **Locked-Down Party Session Security**: High-entropy room tokens, QR-only/PIN access, room locking, per-guest queue limits, and role-based remote permissions prevent random strangers from guessing rooms or spamming songs.

## 1. Issues Identified in the Current UI

1. **SaaS Dashboard Layout Instead of TV Stage**: Permanent left navigation and right queue sidebars shrink the video stage to less than 40% of the screen.
2. **Duplicate Transport Controls**: Play/pause, seekbar, and volume controls appear both inside the main stage card and again in the bottom bar.
3. **Intrusive "No Lyrics Loaded" Card**: Covers half the stage even on YouTube karaoke videos that already have burned-in lyrics.
4. **YouTube Mount Bug (`YouTube player container is not mounted.`)**: Conditional rendering or tab switching unmounts the YouTube host `<div>` before `YouTubeMediaAdapter.load()` initializes `window.YT.Player`.
5. **YouTube-First Bottleneck**: Relying on YouTube karaoke videos prevents customizing lyrics typography, colors, themes, and stage backgrounds.

## 2. Theme-First `-1` Audio & Lyrics Sourcing Architecture

To ensure custom themes, backgrounds, and lyrics work on as many songs as possible, **online and local search MUST follow a strict 4-tier priority waterfall where YouTube is the very last option**:

| Priority | Source Tier | Media & Lyrics Pipeline | Custom Themes & Lyrics? |
| :--- | :--- | :--- | :--- |
| **Tier 1 (Default)** | **Host Local / Offline Library** | Imported `-1` MP3/FLAC/WAV/MP4, **`.kar` / `.mid` Karaoke MIDI** (SoundFont `.sf2` synth), and **dual-stem tracks** (`instrumental.mp3` + `vocals.mp3` from optional local Demucs worker) paired with local `.lrc` or embedded `.kar` lyrics. | **Yes (100%)** |
| **Tier 2 (First Online)** | **Non-YouTube Online Audio + LRCLIB** | Searches pluggable non-YouTube audio providers (**Internet Archive `archive.org` API**, **Jamendo / open backing-track API**, or a **self-hosted LAN/NAS `-1` index**) and pairs results with **LRCLIB** synced `.lrc` lyrics. | **Yes (100%)** |
| **Tier 3 (Fallback A)** | **YouTube Instrumental + LRCLIB (PiP Theme Mode)** | Only offered when Tiers 1–2 miss. Searches YouTube for `"<song> instrumental"` / `"minus one"` + **LRCLIB** synced lyrics. Docks the YouTube IFrame in a ToS-compliant corner **PiP box (`>= 200x200px`)** while your **custom background theme and styled lyrics** own the main stage. | **Yes (Stage + Lyrics, with corner YT PiP)** |
| **Tier 4 (Last Resort)** | **YouTube Burned-In Karaoke Video** | Explicit `"Search YouTube Karaoke"` fallback only when no `-1` audio or synced lyrics exist anywhere. Auto-hides the custom lyrics overlay so it doesn't clash with burned-in video text. | **No (Video-only fallback)** |

### 2.1 Minus-One (`-1`) Engines & Adapters
All audio sources implement `MediaSourceAdapter`:
- **`LocalMediaAdapter`**: Plays local `-1` audio/video + optional synced second `<audio>` track (`vocals.mp3`) for a live **Guide Vocal Slider (`0%–100%`)** on Demucs-separated songs.
- **`MidiKaraokeAdapter` (`.kar` / `.mid` + `.sf2` SoundFont)**: Uses a Web Audio SoundFont synth (`spessasynth_lib` or FluidSynth WASM) to play authentic videoke MIDI files (~50 KB each), unlocking real-time **`Key +/-` (semitones)**, **`Tempo +/-`**, **`Guide Melody` toggle**, and **syllable-level synced lyrics** extracted directly from the `.kar` track.
- **`RemoteAudioAdapter` (Tier 2 Non-YouTube Streams)**: Streams direct CORS-enabled audio URLs from `NonYouTubeAudioProvider` implementations (`InternetArchiveProvider`, `SelfHostedCatalogProvider`, etc.) through HTML5 `<audio>` + Web Audio DSP so full custom themes and lyrics apply.
- **`YouTubeMediaAdapter` (Tiers 3 & 4 Only)**: Strictly fallback. Supports `displayMode: 'pip-themed' | 'fullscreen-video'`.
- **Optional Local Companion Stem-Separator (`stem-worker/`)**: A lightweight local Python FastAPI worker (`htdemucs` / `audio-separator`) that lets the Host drop *any* normal MP3/FLAC, splits it locally into `instrumental.mp3` (`-1`) + `vocals.mp3`, auto-fetches synced lyrics from LRCLIB, and imports the ready-to-sing bundle into the Host's offline Songbook.

## 3. Customizable Theme, Background & Lyrics Engine

Because Tiers 1–3 decouple audio from visuals, the Host renders a fully customizable **Stage Theme Engine** (`src/core/theme/themeStore.ts`):

- **Background Presets & Custom Uploads**:
  - Built-in Filipino videoke scenic loops & animated shaders (`Tropical Beach Sunset`, `Manila Neon Night`, `Classic 90s Videoke Blue`, `Retro VHS Glow`, `Minimal Dark Stage`).
  - Support importing custom local background videos (`.mp4`/`.webm`) or photo slideshows stored in IndexedDB/Capacitor Filesystem.
  - Background dim/blur slider (`0%–80%`) to guarantee lyric legibility over bright footage.
- **Customizable Lyrics Styling**:
  - **Typography**: Selectable font presets (`Classic Videoke Bold`, `Modern Sans`, `Neon Rounded`, `High-Contrast TV`) + font size scale (`0.75x` to `1.5x`).
  - **Color Palettes**: Customizable **Active Sweep Color** (e.g., Gold `#FACC15`, Cyan `#38BDF8`, Magenta `#F472B6`, Lime `#4ADE80`), **Upcoming Line Color**, and **Outline/Stroke Width (`2px–4px`)**.
  - **Layout & Animation**: Choose `Classic 2-Line Bottom-Third` or `3-Line Center Stage`, with left-to-right color sweep (ELRC / `.kar` syllable sync or line-duration sweep) and a 4-dot (`● ● ● ●`) intro/interlude countdown.
- **Live Theme Switching**: Both the Host dock and authorized Client Phone Remotes can cycle themes and backgrounds mid-song without interrupting playback.

## 4. Operating Modes (Multi-Device Party + Single-Device Solo)

| Mode | Route / Trigger | Device Role | Audio & Video Playback |
| :--- | :--- | :--- | :--- |
| **Host Display (TV / Stage)** | `/host` (Default on desktop/TV) | Full-bleed customizable Filipino Videoke TV screen, audio/video/MIDI playback, custom lyrics, score screen, and secure Room QR code. | **Yes** (Master player) |
| **Client Songbook (Phone)** | `/join` or `/remote/:roomId` (Scan Host QR or enter Room Code + PIN) | Mobile-first Digital Songbook, non-YouTube-first search, live Reserved Queue, and Virtual Videoke Remote. | **No** (Controller only; zero echo) |
| **Solo / 1-Device Mode** | `/host` with built-in overlays | Same full-bleed Host screen, with on-demand **Songbook (`F2`)**, **Remote (`F3`)**, and **Queue (`F4`)** drawers—no second device required. | **Yes** (Standalone) |

## 5. Host Display UI (Full-Bleed Filipino Videoke TV)

### 5.1 Full-Screen Stage Layers (Z-Index Stack)

| Z-Layer | Component | Behavior |
| :--- | :--- | :--- |
| `z-0` | **Custom Background / Media Surface** | Full-bleed `100vw x 100vh` layer rendering the selected **Custom Theme Background** (for Tiers 1–3 audio/MIDI/PiP) or full-screen video (local MP4 / Tier 4 YouTube). Persistently mounts `#yt-player-host` (CSS-hidden when unused, docked as a sleek `240x135px`+ corner PiP in Tier 3, or full-screen in Tier 4). |
| `z-10` | **Customizable Videoke Lyrics Overlay** | Renders the user's styled lyrics (stroke, sweep color, font, 4-dot countdown). Active for Tiers 1, 2, and 3; auto-hidden for Tier 4 burned-in YouTube karaoke videos. Never renders a `"No lyrics loaded"` stage card. |
| `z-20` | **Top Videoke OSD Bar** | Translucent TV overlay: Top-Left `SONG CODE` LED box (`[ 1 0 0 4 2 ]`) + `NOW PLAYING`; Top-Right `RESERVED:` strip (`10004 (Carlo) • 10019 (Mika)`) + `NEXT:` marquee + compact `ROOM` / `LOCKED` QR pill. |
| `z-30` | **Auto-Hiding Host Dock** | Single unified bottom control bar (fades out after 3s idle): Play/Pause, Restart, Next, Seekbar, Volume, `Songbook`, `Theme`, `Remote`, `Lyrics`, `Sync`, `Audio FX`, `Room & Security`, `Fullscreen`. Removes all duplicate controls. |
| `z-40` | **On-Demand Overlays** | Host Room QR & Guest Security Manager modal (Approve/Kick/Lock/Rotate PIN), Solo-mode Songbook/Queue drawer, Theme Customizer drawer, Audio FX/Sync popovers, and End-of-Song Score Overlay (`85–100` rolling score + fanfare). |

## 6. Client Phone UI (Digital Songbook & Remote)

Scanning the Host's QR code (or visiting `/join` on Vercel / opening the Android APK) opens a thumb-friendly mobile Songbook with zero audio playback:

- **Persistent Mini Header ("On TV Now")**: Room status, role badge (`Guest` or `Co-Host`), currently playing song, singer name, and queue count.
- **Four Bottom Navigation Tabs**:
  1. **Songbook (Offline & `.kar` Catalog)**: Instant search by 5-digit `songCode`, title, or artist across the Host's local `-1` & `.kar` library with **`RESERVE`** (and **`1ST`** for Host/Co-Host).
  2. **Online Search (Non-YouTube First)**: Unified search bar that queries **Tier 2 Non-YouTube Audio + LRCLIB** first (badged `Custom Theme Ready`). A collapsible **"More Results / Fallback to YouTube"** section at the bottom offers **Tier 3 YouTube Instrumental + LRCLIB (PiP Theme)** first, and **Tier 4 YouTube Karaoke Video** as the very last option.
  3. **Queue (`Reserved`)**: Live-synced queue (`#01`, `#02`, `#03`) showing song code, source badge, and singer nickname. Guests can cancel only their own reservations; Co-Host/Host can reorder or clear.
  4. **Remote**: Classic Filipino videoke remote with `0–9` numpad + `RESERVE` for guests; transport (`PLAY/PAUSE`, `NEXT`, `RESTART`), `KEY +/-`, `VOCAL`, `SYNC +/-`, `THEME / BG`, and `SCORE` controls enabled for Co-Hosts or when Host enables guest remote access.

## 7. Online-First Sync Architecture (Vercel + Android APK) & Session Security

Because the web app deploys on **Vercel** (which does not run persistent WebSocket servers) and connects seamlessly with the **Capacitor Android APK**, real-time sync uses an **Online-First Cloud Realtime transport** behind `SessionSyncAdapter` (`src/core/sync/SessionSyncAdapter.ts`), with offline transports activating only when no internet is available.

```mermaid
flowchart LR
    Phone["Guest Phone (Vercel PWA / Android APK)"] <-->|WSS Realtime (Online Default)| Cloud["Supabase Realtime (Broadcast + Presence)"]
    Cloud <--> Host["Host Display (Vercel PWA / Android APK)"]
    Phone -.->|Offline Fallback Only| Lan["Local LAN Relay (server/relay.ts)"]
    Lan -.-> Host
```

### 7.1 Transport Selection Priority
1. **Online Default (`SupabaseRealtimeSyncAdapter`)**:
   - Uses **Supabase Realtime** Broadcast + Presence over WSS (works natively from static Vercel deployments and Capacitor Android APKs with zero custom server hosting).
   - Configured via `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
   - Channel name is derived from the session's high-entropy Room ID (`karaoke:room:<roomId>`).
2. **Offline Fallback (`LanWebSocketSyncAdapter` — Only When Offline)**:
   - Activates automatically when `navigator.onLine === false` or when the Host explicitly toggles **"Offline LAN Mode"** (e.g., local Wi-Fi router / phone hotspot with no internet).
   - Connects to the optional local Node.js `ws` relay (`server/relay.ts`).
3. **Solo 1-Device Mode**:
   - When no room is started or no guests join, the Host operates locally with zero network dependency.

### 7.2 Multi-Layer Session Security (Anti-Hijack & Anti-Spam)

Because rooms are reachable online, **short 4-digit room numbers alone are strictly forbidden**. Every session enforces 5 security layers validated authoritatively by the Host:

1. **High-Entropy Room ID + Separate Secret Token / Join PIN**:
   - Each session generates a **cryptographically random 8-character Room ID** (e.g., `K7M9P2X4`, using `crypto.getRandomValues`) **plus** a **128-bit `joinSecret`** and a **4-digit `joinPin`**.
   - **QR Code Join (Zero-Friction for Guests)**: Encodes `https://<app-domain>/join?room=<roomId>&t=<joinSecret>` so people physically in the room scan once and join immediately.
   - **Manual Entry**: Requires **both** the 8-character Room ID **and** the 4-digit `joinPin` (with client-side + Host-side brute-force lockout: max 5 failed attempts per `clientId` -> 60-second cooldown).
2. **Host Lobby Approval, Room Lock & Kick/Ban**:
   - **Room Lock (`isRoomLocked`)**: One tap on the Host dock locks the room once everyone at the party has joined; any new join attempt is rejected immediately with `"Room is locked by Host"`.
   - **Optional Approval Lobby (`requireHostApproval`)**: When enabled, joining guests wait on a `"Waiting for Host approval..."` screen until the Host taps `[Approve]` or `[Deny]` on a non-intrusive toast.
   - **Kick & Ban**: Host can remove any guest from the Guest List modal; kicked `clientId`s are added to `bannedClientIds` for the session.
3. **Role-Based Permissions (`guest` vs. `cohost`)**:
   - Every approved client receives a Host-issued **ephemeral `sessionToken`** tied to their `clientId` and `role`.
   - **`guest` (default)**: Can browse Songbook, search, send `RESERVE_SONG` (normal queue only), and cancel *only their own* `addedByClientId` items. **Cannot** pause/skip playback, clear the queue, use `FIRST RESERVE`, or change themes unless the Host explicitly grants Co-Host or toggles `allowGuestRemoteControls`.
   - **`cohost`**: Promoted by the Host from the Guest List modal (or verified via a separate **Host Control PIN**); unlocks full Remote & Theme controls.
4. **Anti-Spam Queue Guardrails (Enforced by Host)**:
   - **Max Active Reservations per Guest**: Default `3` songs per `clientId` in the active queue (configurable `1–10` in Host Settings).
   - **Reservation Cooldown**: Default `5 seconds` between `RESERVE_SONG` requests per guest.
   - **Duplicate Guard**: Prevents queuing the same track ID twice in the active queue.
   - **Strict Host Validation**: The Host drops any incoming Broadcast event missing a valid `(clientId, sessionToken)` pair, from a banned client, or violating role/rate limits—never trusting client-side UI locks alone.
5. **Ephemeral Session & QR Rotation**:
   - Clicking **"Rotate Room / Reset PIN"** immediately generates a fresh `joinSecret` and `joinPin`, invalidating any previously shared QR screenshots or links without dropping already-approved guests (or kicking all guests on **"New Party Session"**).

### 7.3 Authenticated Message Protocol (`src/types/sync.ts`)

| Direction | Event Type | Security & Payload Summary |
| :--- | :--- | :--- |
| `CLIENT -> HOST` | `JOIN_REQUEST` | `{ roomId, clientId, nickname, joinSecret?, joinPin? }` |
| `HOST -> CLIENT` | `JOIN_RESULT` | `{ clientId, status: 'approved' \| 'pending' \| 'rejected', sessionToken?, role?, reason? }` |
| `CLIENT -> HOST` | `RESERVE_SONG` | `{ clientId, sessionToken, track: TrackSummary, priority: 'normal' \| 'first' }` |
| `CLIENT -> HOST` | `CANCEL_RESERVATION` | `{ clientId, sessionToken, queueId }` |
| `CLIENT -> HOST` | `REMOTE_COMMAND` | `{ clientId, sessionToken, command, value? }` (Host verifies `cohost` or `allowGuestRemoteControls`) |
| `HOST -> CLIENT` | `STATE_SNAPSHOT` | `{ roomId, isRoomLocked, hostOnline, nowPlaying, playbackStatus, volume, syncOffsetMs, theme, queue, guests }` (never broadcasts `joinSecret` or other guests' `sessionToken`s) |
| `HOST -> CLIENT` | `CATALOG_SYNC` | `{ tracks: Array<{ id, songCode, title, artist, durationMs, sourceType }> }` |
| `HOST -> CLIENT` | `TOAST_EVENT` | `{ targetClientId?, message, kind: 'reserve' \| 'info' \| 'error' }` |

## 8. Required Bug Fixes & Schema Updates

### 8.1 Fix: `"YouTube player container is not mounted."`
- Keep `<div id="yt-player-host" ref={ytContainerRef} />` **permanently mounted** inside `StageView` (switch between hidden, corner PiP, and fullscreen via CSS classes—never unmount it).
- Resolve a deferred `containerReadyPromise` in `YouTubeMediaAdapter.attachContainer(el)` so `load()` safely awaits mount.
- Reuse the existing `YT.Player` via `player.loadVideoById(videoId)` across YouTube tracks.

### 8.2 Schema & Environment Updates (`src/types/`, `db.ts`, `.env.example`)
- Expand `MediaSourceType`: `'local-audio' | 'local-video' | 'local-midi-kar' | 'remote-audio' | 'youtube-pip' | 'youtube-video'`.
- Add `songCode: string` (5-digit zero-padded, `10001+`), optional `guideVocalBlobKey?: string`, and `remoteAudioUrl?: string` to `Track` (Dexie v2 migration with backfill).
- Add `addedBy?: string`, `addedByClientId?: string` to `QueueItem`, plus `StageThemeConfig` and `SessionSecurityConfig` (`requireHostApproval`, `maxSongsPerGuest`, `reserveCooldownSec`, `allowGuestRemoteControls`) to `settingsStore`.
- Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optional `VITE_PUBLIC_APP_URL` (so Capacitor Android APKs generate valid Vercel HTTPS QR join links!) to `.env.example`.

## 9. Agent Execution Checklist (`TASKS_VIDEOKE_UI.md`)

- [ ] **V1 — Fix YouTube Mount Lifecycle & PiP Modes**: Keep `#yt-player-host` persistently mounted inside `StageView` with CSS classes for `hidden`, `pip-corner` (`>= 240x135px`), and `fullscreen`; await container readiness in `YouTubeMediaAdapter` and reuse `loadVideoById()`.
- [ ] **V2 — Schema & 5-Digit `songCode` Migration**: Update `Track`, `QueueItem`, `StageThemeConfig`, and `SessionSecurityConfig`; add Dexie v2 migration and `.env.example` Supabase/public-URL keys.
- [ ] **V3 — Theme & Background Engine**: Build `themeStore.ts`, `StageBackground.tsx` (scenic presets + custom local video/image background upload + dim/blur control), and `ThemeCustomizerModal.tsx`.
- [ ] **V4 — Full-Bleed Host Stage, Top OSD & Styled Lyrics**: Remove permanent sidebars, duplicate playbars, and the `"No lyrics loaded"` card; build `VideokeTopOsd.tsx` and refactor `LyricsDisplay.tsx` to read live theme settings (font, sweep color, stroke, 4-dot countdown, auto-hide on Tier 4 YouTube).
- [ ] **V5 — Non-YouTube-First 4-Tier Search & `RemoteAudioAdapter`**: Implement `NonYouTubeAudioProvider` (`InternetArchiveProvider` + pluggable self-hosted catalog URL), `RemoteAudioAdapter`, and `UnifiedSearchService` enforcing Tier 1 -> Tier 2 -> Tier 3 (YouTube Instrumental + LRCLIB PiP) -> Tier 4 (YouTube Karaoke).
- [ ] **V6 — Karaoke MIDI (`.kar`) + SoundFont & Dual-Stem Guide Vocal**: Add `MidiKaraokeAdapter` (`.kar`/`.mid` playback, `Key +/-`, `Tempo +/-`, embedded syllable lyrics) and dual-stem guide-vocal slider support in `LocalMediaAdapter` + optional `stem-worker/` README/spec.
- [ ] **V7 — Auto-Hiding Host Dock, Solo Drawers & Score Overlay**: Build unified auto-hiding bottom dock, Solo-mode Songbook/Queue/Remote drawers (1-device usability), and `VideokeScoreOverlay.tsx`.
- [ ] **V8 — Online-First `SessionSyncAdapter` & Security Engine**: Implement `SupabaseRealtimeSyncAdapter` (primary online transport for Vercel + Android APK), `LanWebSocketSyncAdapter` + `server/relay.ts` (offline fallback only), and `SessionSecurityManager` (8-char Room ID + 128-bit QR token + 4-digit PIN, room lock, approval lobby, kick/ban, role permissions, per-guest queue cap & cooldown).
- [ ] **V9 — Client Phone Songbook & Remote View (`/join`)**: Build mobile-first 4-tab Client UI (QR auto-join + Room ID/PIN form, Offline Songbook, Non-YouTube-First Online Search with YouTube fallback at bottom, Live Queue, Role-Aware Virtual Remote).
- [ ] **V10 — Verification & Tests**: Add unit tests for `SessionSecurityManager` (invalid token rejection, locked room, banned client, per-guest rate/cap enforcement, role guards), 4-tier search ordering, `songCode` lookup, and `.kar` lyric extraction; run `npm run typecheck && npm run lint && npm run test -- --run && npm run build`.

## 10. Copy-Paste Prompt for Your Coding Agent

```text
Read docs/07_FILIPINO_VIDEOKE_UI_SPEC.md and AGENTS.md.
Refactor the app into the Theme-First Filipino Videoke Host + Client Songbook architecture by completing tasks V1 through V10 in order.
Key priorities:
1. Fix "YouTube player container is not mounted." first (V1) and support hidden / corner-PiP / fullscreen CSS modes.
2. Make non-YouTube sources first-class (Local -1 / .kar MIDI / Non-YouTube online audio + LRCLIB) so custom themes, backgrounds, and styled lyrics work by default; put YouTube as the very last fallback (Tier 3 Instrumental PiP + LRCLIB, Tier 4 Burned-in Karaoke).
3. Implement Online-First sync via Supabase Realtime (works on Vercel + Android APK) with Local LAN WebSocket fallback strictly for offline mode, and enforce full Host-side Session Security (8-char Room ID + QR joinSecret + 4-digit PIN, Room Lock, Host Approval Lobby, Kick/Ban, Guest vs Co-Host roles, and per-guest queue caps/cooldowns).
4. Build the full-bleed Host TV stage (no permanent sidebars, duplicate playbars, or "No lyrics loaded" card) and mobile-first Client Phone Songbook (/join) while keeping 1-device Solo mode fully usable.
Run `npm run typecheck`, `npm run lint`, `npm run test -- --run`, and `npm run build` before reporting back.
```