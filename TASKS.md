# TASKS.md — Agent Execution Backlog

Work through phases strictly in order. Do not mark a task `[x]` until build, typecheck, lint, and relevant tests pass.

## Phase 0: Project Bootstrap & Tooling
- [x] **T0.1**: Initialize Vite + React + TypeScript + Tailwind CSS project (`npm create vite@latest` or equivalent) and configure strict `tsconfig.json`.
- [x] **T0.2**: Install core dependencies (`zustand`, `dexie`, `lucide-react`, `vite-plugin-pwa`) and dev dependencies (`vitest`, `@testing-library/react`, `jsdom`, `eslint`, `prettier`).
- [x] **T0.3**: Create the base directory skeleton matching `docs/04_FILE_STRUCTURE.md` and copy `.env.example`.
- [x] **T0.4**: Add npm scripts (`dev`, `build`, `typecheck`, `lint`, `test`) and verify all four pass cleanly.

## Phase 1: Core Local Player & Synced LRC Engine
- [x] **T1.1**: Define domain TypeScript interfaces in `src/types/` (`track.ts`, `lyrics.ts`, `queue.ts`, `settings.ts`).
- [x] **T1.2**: Implement `src/core/lyrics/lrcParser.ts` (standard LRC, multi-timestamp, offset tag, Enhanced LRC, plain fallback, serializer) + unit tests in `tests/unit/lrcParser.test.ts`.
- [x] **T1.3**: Implement `src/core/lyrics/syncEngine.ts` (binary search line & word resolver) + unit tests in `tests/unit/syncEngine.test.ts`.
- [x] **T1.4**: Create `MediaSourceAdapter` interface and `LocalMediaAdapter` (`src/core/adapters/`) supporting local audio & video files with proper Blob URL cleanup.
- [x] **T1.5**: Build `playerStore.ts`, `useLyricSync.ts` (`requestAnimationFrame` loop), `StageView.tsx`, `LyricsDisplay.tsx`, `PlayerControls.tsx`, and `SyncOffsetControl.tsx`.

## Phase 2: Offline Library & Local Persistence
- [x] **T2.1**: Implement Dexie.js database in `src/core/storage/db.ts` (`tracks`, `mediaBlobs`, `lyrics`, `settings`) and `StorageRepository.ts`.
- [x] **T2.2**: Build `FileImporter.tsx` supporting multi-file & folder selection, audio/video metadata extraction (title, artist, duration), and automatic `.lrc` filename pairing.
- [x] **T2.3**: Build `LibraryView.tsx` and `libraryStore.ts` with search, favorites toggle, track deletion (including blob & lyrics cleanup), and direct play/enqueue actions.
- [x] **T2.4**: Verify full offline persistence across browser reloads.

## Phase 3: External Lyrics Retrieval, Caching & Sync Editor
- [x] **T3.1**: Implement `LyricsProvider` interface and `LrclibProvider.ts` (`/api/get` + `/api/search` with duration matching) + mocked unit tests.
- [x] **T3.2**: Implement `LyricsService.ts` cache-first orchestrator (IndexedDB -> paired `.lrc` -> LRCLIB -> optional `ProxyLyricsProvider`) with automatic offline caching.
- [x] **T3.3**: Build `LyricsSearchModal.tsx` allowing manual lyrics search, candidate preview, and binding to any track.
- [x] **T3.4**: Build `SyncEditorModal.tsx` with Tap-to-Sync timestamping, raw LRC editing, save to IndexedDB, and `.lrc` file download export.

## Phase 4: YouTube Integration & Unified Mixed Queue
- [x] **T4.1**: Implement `youtubeLoader.ts` and `YouTubeMediaAdapter.ts` wrapping the YouTube IFrame Player API, including error handling for non-embeddable videos (`101`/`150`).
- [x] **T4.2**: Implement `YouTubeSearchService.ts` (YouTube Data API v3 search with `videoEmbeddable=true`, duration batch fetch, in-memory TTL cache, and karaoke keyword toggle).
- [x] **T4.3**: Build `queueStore.ts` + unit tests (`tests/unit/queueStore.test.ts`), `QueueDrawer.tsx`, and `UpNextBanner.tsx` supporting mixed local + YouTube tracks and auto-advance.
- [x] **T4.4**: Build `YouTubeSearchView.tsx` with offline detection state and optional synced lyrics overlay synced to `YouTubeMediaAdapter.getCurrentTimeMs()`.

## Phase 5: Karaoke Audio FX, Microphone Mixer & Stage Polish
- [x] **T5.1**: Implement `VocalReducerNode.ts`, `MicMixer.ts`, and `AudioPipeline.ts` in `src/core/audio/` (strictly bound to `LocalMediaAdapter` when `supportsAudioDsp === true`).
- [x] **T5.2**: Build `AudioFxPanel.tsx` with vocal reduction toggle, music/mic gain sliders, optional reverb toggle, and clear headphone feedback warning.
- [x] **T5.3**: Implement `wakeLock.ts` (Web Screen Wake Lock API), full-screen Stage Mode, keyboard shortcuts, and `SettingsView.tsx` (font scale, cache size, clear cache).

## Phase 6: PWA Offline Hardening & Android Capacitor Packaging
- [x] **T6.1**: Configure `vite-plugin-pwa` (manifest, icons, Workbox precaching) and `networkStatus.ts` offline indicator banner.
- [x] **T6.2**: Initialize Capacitor (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/filesystem`, `@capacitor-community/keep-awake`) and configure `capacitor.config.ts`.
- [x] **T6.3**: Implement `nativeFileBridge.ts` and Android hardware back-button handling for modals and fullscreen Stage Mode.
- [x] **T6.4**: Run `npm run build && npx cap sync android` and verify Android project structure builds cleanly.

## Phase 7: QA, E2E Testing & Release Readiness
- [x] **T7.1**: Set up Playwright and implement `tests/e2e/offline-playback.spec.ts` and `tests/e2e/youtube-queue.spec.ts`.
- [ ] **T7.2**: Execute full manual & Android QA checklist from `docs/06_TESTING_AND_QA.md` and fix any regressions. *(Desktop/mobile Playwright E2E, Visual QA at 1440x900 & 390x844, and `npx cap sync android` passed; physical Android hardware checks — Bluetooth speaker latency, hardware back button, and on-device APK run — require a physical device or emulator.)*
- [x] **T7.3**: Document optional `proxy/` Cloudflare Worker deployment for fallback lyrics providers.
- [x] **T7.4**: Finalize `README.md` with web deployment and signed Android APK/AAB release instructions.
