# 04 — Repository File Structure

Keep the codebase modular and predictable so both human developers and coding agents can locate any responsibility immediately.

```text
karaoke-app/
├── AGENTS.md                           # Coding agent rules, boundaries, and verification loop
├── README.md                           # Developer quick start and project overview
├── TASKS.md                            # Checkable phase-by-phase backlog (T0.1 - T7.4)
├── .env.example                        # Environment variable template
├── .eslintrc.cjs / eslint.config.js    # Linting rules
├── package.json                        # Scripts and dependencies
├── tsconfig.json                       # Strict TypeScript configuration
├── vite.config.ts                      # Vite + Tailwind + vite-plugin-pwa setup
├── capacitor.config.ts                 # Capacitor Android app ID, plugins, and webDir
├── index.html                          # Entry HTML with PWA meta tags
├── public/
│   ├── icons/                          # PWA icons (192x192, 512x512, maskable)
│   └── impulse-responses/              # Small WAV impulse response for mic reverb
├── docs/
│   ├── 01_PRD.md
│   ├── 02_SDLC_AND_PHASES.md
│   ├── 03_ARCHITECTURE.md
│   ├── 04_FILE_STRUCTURE.md
│   ├── 05_DATA_SCHEMA_AND_APIS.md
│   └── 06_TESTING_AND_QA.md
├── src/
│   ├── main.tsx                        # React bootstrap & service worker registration
│   ├── index.css                       # Tailwind directives & stage typography styles
│   ├── app/
│   │   ├── App.tsx                     # Root layout (Nav, Stage, Queue drawer, Offline banner)
│   │   └── ErrorBoundary.tsx           # Global React error boundary
│   ├── types/
│   │   ├── track.ts                    # Track, MediaSourceType, LocalTrackMetadata
│   │   ├── lyrics.ts                   # LyricLine, LyricWord, LyricsDocument
│   │   ├── queue.ts                    # QueueItem, PlaybackStatus
│   │   └── settings.ts                 # AppSettings, AudioFxSettings
│   ├── core/
│   │   ├── adapters/
│   │   │   ├── MediaSourceAdapter.ts   # Unified playback adapter interface
│   │   │   ├── LocalMediaAdapter.ts    # HTML5 <audio>/<video> adapter
│   │   │   ├── YouTubeMediaAdapter.ts  # YouTube IFrame Player API adapter
│   │   │   └── youtubeLoader.ts        # Idempotent YT IFrame script loader
│   │   ├── audio/
│   │   │   ├── AudioPipeline.ts        # Web Audio graph manager (local media only)
│   │   │   ├── VocalReducerNode.ts     # L-R center-channel vocal attenuation
│   │   │   └── MicMixer.ts             # Microphone input, gain, and reverb
│   │   ├── lyrics/
│   │   │   ├── lrcParser.ts            # Pure LRC & Enhanced LRC parser + serializer
│   │   │   ├── syncEngine.ts           # Binary search active line/word resolver
│   │   │   ├── LyricsProvider.ts       # Provider interface
│   │   │   ├── LrclibProvider.ts       # LRCLIB REST API client
│   │   │   ├── ProxyLyricsProvider.ts  # Optional external lyrics proxy client
│   │   │   └── LyricsService.ts        # Cache-first lyrics orchestrator
│   │   ├── youtube/
│   │   │   └── YouTubeSearchService.ts # YouTube Data API v3 search client
│   │   ├── storage/
│   │   │   ├── db.ts                   # Dexie.js IndexedDB database definition
│   │   │   ├── StorageRepository.ts    # Storage interface & web implementation
│   │   │   └── nativeFileBridge.ts     # Capacitor Filesystem adapter for Android
│   │   └── platform/
│   │       ├── wakeLock.ts             # Web Wake Lock + Capacitor KeepAwake wrapper
│   │       └── networkStatus.ts        # Online/Offline reactive helper
│   ├── store/
│   │   ├── playerStore.ts              # Active track, play/pause, volume, offset, DSP state
│   │   ├── queueStore.ts               # Mixed-source queue, history, auto-advance
│   │   ├── libraryStore.ts             # Offline tracks list, import progress, search filter
│   │   └── settingsStore.ts            # Persisted UI & audio preferences
│   ├── features/
│   │   ├── player/
│   │   │   ├── StageView.tsx           # Full-screen karaoke stage & video/audio surface
│   │   │   ├── LyricsDisplay.tsx       # Smooth auto-scrolling synced lyrics renderer
│   │   │   ├── PlayerControls.tsx      # Play/pause, seekbar, speed, volume, fullscreen
│   │   │   ├── SyncOffsetControl.tsx   # Live -10s to +10s offset nudger
│   │   │   ├── AudioFxPanel.tsx        # Vocal reducer & mic mixer drawer
│   │   │   └── useLyricSync.ts         # rAF-driven active line/word hook
│   │   ├── lyrics-editor/
│   │   │   ├── SyncEditorModal.tsx     # Tap-to-sync LRC creator & raw LRC editor
│   │   │   └── LyricsSearchModal.tsx   # Manual LRCLIB search & candidate picker
│   │   ├── queue/
│   │   │   ├── QueueDrawer.tsx         # Reorderable mixed queue panel
│   │   │   └── UpNextBanner.tsx        # 10-second pre-transition overlay
│   │   ├── library/
│   │   │   ├── LibraryView.tsx         # Offline songs browser & metadata filter
│   │   │   └── FileImporter.tsx        # Drag-and-drop & folder/file picker
│   │   ├── search/
│   │   │   └── YouTubeSearchView.tsx   # Online YouTube karaoke search & queue actions
│   │   └── settings/
│   │       └── SettingsView.tsx        # Font size, theme, cache stats, clear cache
│   └── components/                     # Shared atomic UI components (Button, Modal, Toast)
├── proxy/                              # Optional Cloudflare Worker / Express proxy for CORS lyrics
│   ├── README.md
│   └── src/index.ts
├── tests/
│   ├── unit/
│   │   ├── lrcParser.test.ts
│   │   ├── syncEngine.test.ts
│   │   └── queueStore.test.ts
│   └── e2e/
│       ├── offline-playback.spec.ts
│       └── youtube-queue.spec.ts
└── android/                            # Generated by `npx cap add android` in Phase 6
```
