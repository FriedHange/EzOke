# 01 — Product Requirements Document (PRD)

## 1. Product Vision

**KaraokeFlow** is a reliable, zero-friction karaoke application that works anywhere—whether singing offline at a family gathering with local MP3/MP4 files or streaming instrumental tracks from YouTube with automatically fetched synced lyrics.

## 2. Target Platforms

- **Primary**: Progressive Web App (PWA) for desktop and mobile browsers (Chrome, Edge, Safari, Android Chrome).
- **Secondary (Shared Codebase)**: Native Android app (`.apk` / `.aab`) packaged via Capacitor with native local file access and screen wake-lock.

## 3. User Personas

1. **Home / Party Host**: Connects a phone or laptop to a TV/speaker, queues songs from both local folders and YouTube, and needs large readable lyrics with zero screen timeouts.
2. **Offline Singer / Traveler**: Uses the app on Android or laptop with no internet connection, relying on locally stored instrumentals and previously cached `.lrc` lyrics.
3. **DIY Karaoke Creator**: Imports local audio files, fetches lyrics from LRCLIB, tweaks the sync offset (`+/- ms`) or taps timestamps to align lyrics, and saves the corrected `.lrc` locally.

## 4. Core Functional Requirements

### FR-1: Offline Mode (Local Library & Playback)
- Import local audio (`.mp3`, `.wav`, `.m4a`, `.ogg`) and video (`.mp4`, `.webm`) files individually or from a folder.
- Auto-match companion `.lrc` files sharing the same filename (e.g., `song.mp3` + `song.lrc`).
- Persist track metadata, cover art (if embedded via ID3/MP4 tags), sync offsets, and lyrics in local IndexedDB / Capacitor storage.
- Full playback controls: Play/Pause, Seek, Restart, Volume, Playback Speed, and Next/Previous.

### FR-2: Online YouTube Mode
- Search YouTube for karaoke/instrumental videos via YouTube Data API v3 (with automatic query helper toggle like appending `"karaoke"` or `"instrumental"`).
- Stream videos via the official YouTube IFrame Player API.
- Support optional synced lyrics overlay on top of or beside the YouTube player (useful when playing an official instrumental/audio track that lacks burned-in lyrics).
- Gracefully disable YouTube search/playback UI when offline while keeping local library fully usable.

### FR-3: Multi-Platform Lyrics Engine
- Parse standard LRC (`[mm:ss.xx] Line text`) and Enhanced LRC (`<mm:ss.xx> word`) plus plain unsynced lyrics.
- Automatically query **LRCLIB** (`/api/get` and `/api/search`) using track title, artist, and duration.
- Support pluggable fallback providers via an optional proxy (e.g., Genius plain lyrics) behind the `LyricsProvider` interface.
- Cache every fetched lyrics document locally so it loads instantly offline on subsequent plays.
- Provide a **Live Sync Offset Control** (`-10s` to `+10s` in `100ms` steps) persisted per track.
- Provide a **Tap-to-Sync LRC Editor** to convert plain lyrics into synced `.lrc` and export `.lrc` files.

### FR-4: Unified Party Queue
- Single queue supporting mixed items (`local` and `youtube` tracks).
- Add to queue, play next, reorder (up/down or drag), remove, and clear queue.
- Display an **"Up Next"** toast/banner 10 seconds before the current song ends.
- Auto-advance cleanly across source types (e.g., Local MP3 -> YouTube -> Local MP4).

### FR-5: Karaoke Stage UI & Audio Controls
- Full-screen **Stage Mode** with high-contrast typography, current-line highlight, next-line preview, and instrumental break indicators.
- Keep screen awake during playback (Web Screen Wake Lock API + Capacitor KeepAwake plugin on Android).
- For **Local Media** only: Web Audio API vocal reduction toggle (L-R center-channel attenuation) and optional microphone passthrough with gain + light reverb.

## 5. Non-Functional Requirements

- **Sync Accuracy**: Lyric highlight drift must stay within `+/- 50ms` of audio playback time.
- **Offline Boot**: App shell must load in under 1.5 seconds in airplane mode once installed as PWA or Android APK.
- **Accessibility & Readability**: Stage lyrics minimum `28px` on mobile, `48px` on desktop/TV; WCAG AA contrast.
- **Privacy**: No user account required; all library data stays local on device.

## 6. Out of Scope (v1)

- Downloading/ripping YouTube streams for offline playback (violates YouTube ToS).
- Cloud user accounts, social feeds, or real-time multiplayer scoring across devices.
- Server-side AI vocal stem separation (Demucs/Spleeter) — can be explored in v2 as an optional local desktop helper.
