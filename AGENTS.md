# AGENTS.md — Coding Agent Operating Manual

You are building **KaraokeFlow**, an offline-first Web (PWA) and Android (Capacitor) karaoke application. Follow every rule in this document strictly.

## 1. Prime Directives

1. **Read Before Writing**: Before starting any phase, read the corresponding section in `docs/02_SDLC_AND_PHASES.md`, `docs/03_ARCHITECTURE.md`, and `docs/05_DATA_SCHEMA_AND_APIS.md`.
2. **One Phase at a Time**: Execute tasks sequentially from `TASKS.md`. Do not skip ahead to later phases until the current phase's exit criteria and tests pass.
3. **Update `TASKS.md`**: Mark each task `[x]` only after its acceptance criteria are verified by running build, typecheck, and test commands.
4. **Never Hallucinate APIs**: Use exact endpoints and schemas defined in `docs/05_DATA_SCHEMA_AND_APIS.md`.

## 2. Hard Architectural Boundaries (Non-Negotiable)
- **Adapter Decoupling**: React components under `src/features/` MUST NOT import `dexie`, `fetch` to LRCLIB, or `window.YT` directly. Always go through:
  - `src/core/adapters/` (`MediaSourceAdapter`)
  - `src/core/lyrics/` (`LyricsProvider`)
  - `src/core/storage/` (`StorageRepository`)
- **Offline Resilience**: Any network call (LRCLIB, YouTube Data API) MUST fail gracefully when `navigator.onLine === false` or when requests time out, without crashing playback or the queue.
- **No Unnecessary Heavy Dependencies**: Prefer standard Web APIs (Web Audio API, Screen Wake Lock API, File System Access API) and Capacitor official/community plugins over bloated third-party wrappers.

## 3. Coding & Style Standards

- **Language**: Strict TypeScript (`"strict": true`, no `any` unless explicitly justified in a comment).
- **Formatting & Linting**: ESLint + Prettier. Fix all warnings before concluding a phase.
- **State**: Keep playback clock (`currentTimeMs`) out of React re-render loops when possible; drive the lyric highlighter via `requestAnimationFrame` reading from the active `MediaSourceAdapter.getCurrentTimeMs()` or a transient Zustand subscription.
- **Error Handling**: Wrap external API calls and storage I/O in typed `Result<T, AppError>` helpers or clear `try/catch` blocks that surface user-friendly toasts.
- **File Naming**:
  - React components: `PascalCase.tsx`
  - Hooks: `useCamelCase.ts`
  - Pure utilities/engines/adapters: `camelCase.ts`
  - Tests: `*.test.ts` / `*.test.tsx` co-located or in `tests/`

## 4. Verification Loop (Run After Every Task Group)

Before marking a phase complete, run and confirm zero errors:

```bash
npm run typecheck
npm run lint
npm run test -- --run
npm run build
```

For Phase 6+ (Android), also verify:

```bash
npx cap sync android
```

## 5. Git Commit Convention

Use Conventional Commits:
- `chore(phase-0): scaffold vite react ts capacitor project`
- `feat(lyrics): implement LRC and ELRC parser with unit tests`
- `feat(player): add live sync offset control and wake-lock`
- `fix(queue): preserve local blob URL cleanup on track advance`
