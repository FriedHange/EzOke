# TASKS_MOBILE_UI.md — Mobile UI Redesign & Starter Songbook Checklist

Work through tasks `M1`–`M6` in order. Do not check off `[x]` until the Mobile UI Gate passes (`typecheck`, `lint`, `test -- --run`, `build`, `cap sync android`, `test:e2e`, and Visual QA).

## Mobile UI Redesign (`< 768px`)

- [x] **M1 — Mobile Top Bar (`< 768px`)**: Replace the wrapped 2-row OSD on mobile with a single-row `52px` header (`Status/Now Playing` + `Join TV` + `QR` pill), hiding the desktop `- - - - -` LED box below `md:`.
- [x] **M2 — Declutter Mobile Standby Card**: Remove duplicate `Remote Keypad` and `Theme` buttons from the standby card; keep only `Open Songbook`, `Join a TV Host`, and `Import file`.
- [x] **M3 — Mobile Bottom Bar & Compact Transport**: Hide the 4-row wrapped desktop dock below `md:` (`hidden md:block`) and render the mobile **1-row mini-transport pill** (only when a track is loaded) + **4-tab bottom navigation bar** (`Songbook`, `Keypad`, `Queue`, `More`).
- [x] **M4 — Bottom-Sheet Wrapper & `More` Action Grid**: Create a reusable `MobileBottomSheet.tsx` (`max-h-[82dvh] rounded-t-2xl`) used by `Songbook`, `Keypad`, `Queue`, and the `More` 2x3 grid (`Theme`, `Audio FX`, `Sync`, `Import`, `Score`, `Settings`).
- [x] **M5 — Thumb-Friendly `KeypadSheet.tsx`**: Build a dedicated mobile `0–9` videoke numpad sheet with live 5-digit `songCode` preview, `CLEAR`, `1ST RESERVE`, and `RESERVE`.
- [x] **M6 — Landscape Fullscreen & Safe-Area Polish**: Add `pb-[env(safe-area-inset-bottom)]` for Android/iOS gesture bars, auto-hide the 4-tab bar in landscape playback, and verify at `375x812` and `390x844` viewports with `npm run typecheck && npm run lint && npm run test -- --run && npm run build`. *(Verified via Playwright E2E, Chromium Visual QA at 375x812, 844x390, and 1440x900, and `npx cap sync android`; on-device Android APK checks require physical hardware.)*
