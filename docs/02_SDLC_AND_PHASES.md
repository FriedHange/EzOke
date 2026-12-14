# 02 — Software Development Life Cycle (SDLC) & Phase Plan

## 1. SDLC Methodology

KaraokeFlow uses an **Iterative, Agent-Driven Phased SDLC**:
- Each phase produces a **vertical, runnable increment** that builds, passes tests, and can be manually verified in the browser or on Android.
- Every phase has strict **Entry Criteria**, **Deliverables**, **Exit Criteria**, and a **Ready-to-Use Agent Prompt**.

## 2. Phase Overview

### Phase 0: Project Bootstrap & Tooling
- **Goal**: Establish a clean, strictly typed Vite + React + TypeScript + Tailwind + PWA + Capacitor workspace with automated linting and testing.
- **Entry Criteria**: Blueprint extracted into repository; Node.js 20+ installed.
- **Deliverables**: `package.json`, `tsconfig.json`, `vite.config.ts`, `capacitor.config.ts`, ESLint/Prettier config, Vitest setup, base folder skeleton under `src/`.
- **Exit Criteria**: `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` all pass with zero errors.

### Phase 1: Core Local Player & Synced LRC Engine
- **Goal**: Build the heart of the karaoke experience—local audio/video playback synchronized to `.lrc` / `.elrc` lyrics.
- **Entry Criteria**: Phase 0 complete.
- **Deliverables**:
  - `MediaSourceAdapter` interface and `LocalMediaAdapter` (`<audio>` / `<video>`).
  - Pure TypeScript LRC/ELRC parser (`src/core/lyrics/lrcParser.ts`) with full unit test coverage.
  - `requestAnimationFrame` lyric sync engine with binary-search active line lookup.
  - Stage Lyrics Viewer UI with active-line highlight, auto-scroll, and live `syncOffsetMs` slider.
- **Exit Criteria**: Loading a sample `.mp3` + `.lrc` plays smoothly, highlights lines within `50ms`, and responds immediately to seek and offset changes.

### Phase 2: Offline Library & Local Persistence
- **Goal**: Persist imported local songs, metadata, artwork, and lyrics across sessions with zero internet.
- **Entry Criteria**: Phase 1 complete.
- **Deliverables**:
  - Dexie.js IndexedDB schema (`tracks`, `lyrics`, `playlists`, `settings`).
  - `StorageRepository` abstraction.
  - Local file/folder importer (File System Access API / `<input type="file" multiple>`), ID3 metadata parser (`music-metadata-browser` or lightweight parser), and automatic `.lrc` filename pairing.
  - Library view with search, filter, and delete/cleanup (properly revoking `URL.createObjectURL`).
- **Exit Criteria**: User imports tracks, reloads the browser while offline, and plays them with lyrics intact.

### Phase 3: External Lyrics Retrieval, Caching & Sync Editor
- **Goal**: Fetch synced lyrics automatically from external platforms and allow users to fix or create synced `.lrc` files.
- **Entry Criteria**: Phase 2 complete.
- **Deliverables**:
  - `LyricsProvider` interface + `LrclibProvider` implementation (`https://lrclib.net/api`).
  - `LyricsService` orchestrator (Cache -> Local `.lrc` -> LRCLIB exact -> LRCLIB search -> Optional Proxy fallback).
  - Automatic caching of fetched lyrics into IndexedDB.
  - Interactive **Tap-to-Sync Editor** modal and `.lrc` file export button.
- **Exit Criteria**: Playing a local track without a `.lrc` fetches synced lyrics from LRCLIB when online, caches them, and loads them offline on the next run.

### Phase 4: YouTube Integration & Unified Mixed Queue
- **Goal**: Add online YouTube karaoke search, IFrame playback, and a unified queue that mixes local and YouTube tracks.
- **Entry Criteria**: Phase 3 complete.
- **Deliverables**:
  - `YouTubeMediaAdapter` wrapping YouTube IFrame Player API (`window.YT.Player`).
  - `YouTubeSearchService` using YouTube Data API v3 (with karaoke query toggle & graceful offline state).
  - `queueStore` (Zustand) supporting mixed `local` + `youtube` tracks, reorder, remove, auto-advance, and "Up Next" banner.
  - Optional synced lyrics overlay synced to `YouTubeMediaAdapter.getCurrentTimeMs()` + per-video `syncOffsetMs`.
- **Exit Criteria**: A queue containing `[Local MP3, YouTube Video, Local MP4]` plays through seamlessly with accurate controls and lyrics overlay.

### Phase 5: Karaoke Audio FX, Microphone Mixer & Stage Polish
- **Goal**: Elevate the singing experience with Web Audio DSP (local tracks), mic monitoring, full-screen Stage Mode, and Screen Wake Lock.
- **Entry Criteria**: Phase 4 complete.
- **Deliverables**:
  - `AudioPipeline` (`src/core/audio/`) with `VocalReducerNode` (stereo phase-inversion center cancellation) and `MicMixer` (`getUserMedia` + Gain + optional Convolver reverb).
  - Clear UI badge indicating DSP is active for local tracks and disabled for YouTube tracks.
  - Full-screen Stage Mode, font-size scaler, keyboard shortcuts (`Space`, `Left/Right`, `F`, `[`/`]` for offset), and Screen Wake Lock hook.
- **Exit Criteria**: Vocal reduction toggles cleanly on stereo local MP3s without audio glitches; screen stays awake during playback.

### Phase 6: PWA Offline Hardening & Android Capacitor Packaging
- **Goal**: Make the app installable offline as a PWA and buildable as a native Android APK.
- **Entry Criteria**: Phase 5 complete.
- **Deliverables**:
  - `vite-plugin-pwa` manifest, icons, and Workbox runtime caching rules.
  - Online/Offline connectivity indicator banner.
  - Capacitor Android project (`npx cap add android`), native filesystem/keep-awake integration, Android back-button handler, and cleartext/CORS verification.
- **Exit Criteria**: Lighthouse PWA offline checks pass; `npx cap sync android` succeeds and debug APK runs on an Android device/emulator.

### Phase 7: QA, E2E Testing & Release Readiness
- **Goal**: Lock in quality across edge cases, write automated E2E tests, and prepare deployment/release docs.
- **Entry Criteria**: Phase 6 complete.
- **Deliverables**:
  - Playwright E2E suite covering import, playback, lyrics search mock, queue transitions, and offline reload.
  - Android device QA sign-off (Bluetooth speaker latency, screen rotation, backgrounding).
  - Production build scripts (web hosting on Vercel/Netlify/Cloudflare Pages + signed Android APK guide).
- **Exit Criteria**: All unit and E2E tests green; zero critical or high-severity bugs open.

## 3. Standard Agent Handoff Prompt Template

Copy and paste this prompt to your coding agent at the start of each phase:

```text
Read AGENTS.md, docs/02_SDLC_AND_PHASES.md, docs/03_ARCHITECTURE.md, and TASKS.md.
Execute Phase [N] tasks from TASKS.md in order.
Follow all architectural boundaries in AGENTS.md.
Write unit tests for all pure logic and run `npm run typecheck`, `npm run lint`, `npm run test -- --run`, and `npm run build`.
Update TASKS.md checkboxes only after verification passes, then summarize what was built and any open decisions.
```
