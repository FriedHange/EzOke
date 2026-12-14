# 06 — Testing Strategy & QA Checklist

## 1. Automated Testing Pyramid

### Unit Tests (Vitest — `tests/unit/`)
Required before closing Phases 1, 2, 3, and 4:
- **`lrcParser.test.ts`**:
  - Parses `[mm:ss.xx]` and `[mm:ss.xxx]` accurately.
  - Expands multi-timestamp chorus lines and sorts chronologically.
  - Applies `[offset:±ms]` header tag properly.
  - Parses Enhanced LRC `<mm:ss.xx>` word timestamps.
  - Handles empty lines, malformed tags, and plain-text-only input without throwing.
  - Round-trips `parseLrc(serializeLrc(doc))` without losing timestamps.
- **`syncEngine.test.ts`**:
  - Binary search returns `-1` before first line, exact index during line, and last index after final line.
  - Positive/negative `syncOffsetMs` shifts lookup deterministically.
- **`queueStore.test.ts`**:
  - Mixed `local` + `youtube` queue enqueue, play-next, reorder, remove, and auto-advance.
- **`LrclibProvider.test.ts`**:
  - Mocked `fetch`: exact match hit, 404 fallback to fuzzy search, duration tie-breaking, and offline/network error handling.

### Component & Integration Tests (React Testing Library)
- `LyricsDisplay`: highlights active line and shows "No synced lyrics" fallback cleanly.
- `SyncOffsetControl`: increments/decrements offset and persists value.
- `FileImporter`: pairs `song.mp3` + `song.lrc` automatically.

### End-to-End Tests (Playwright — `tests/e2e/`)
- Import sample local audio + `.lrc`, start playback, verify active lyric updates, reload in Playwright offline mode (`context.setOffline(true)`), verify track still loads and plays.
- Mock YouTube search response, enqueue a local track + YouTube track, verify queue ordering and offline graceful degradation banner.

## 2. Manual & Android Device QA Checklist (Phase 6 & 7)

| Area | Check | Expected Behavior |
| :--- | :--- | :--- |
| **Offline Boot** | Enable Airplane Mode, open installed PWA / Android APK | App shell, library, and cached lyrics load with zero errors. |
| **YouTube Offline** | Tap YouTube tab in Airplane Mode | Clear "Offline Mode" notice shown; local library remains 100% playable. |
| **Embed-Blocked YT** | Queue a video that returns YT error `101`/`150` | Toast explains video cannot be embedded; auto-skips or offers skip button. |
| **Screen Wake-Lock** | Play a 4-minute track without touching screen | Screen remains awake during playback; releases lock on pause/stop. |
| **Audio DSP Guard** | Switch from Local MP3 to YouTube video | Vocal reducer & mic DSP cleanly disconnect/disable without AudioContext errors. |
| **Bluetooth Latency** | Connect Bluetooth speaker on Android | User can adjust `syncOffsetMs` live to align lyrics with BT audio delay. |
| **Memory Hygiene** | Play 15 consecutive local tracks | Blob object URLs are revoked on unload; memory stays flat. |
| **Android Back Button** | Press hardware back in Stage Mode / Modals | Closes modal or exits fullscreen stage instead of killing the app unexpectedly. |
