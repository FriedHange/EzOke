# 08 — Mobile UI/UX Redesign Specification (`< 768px`)

This specification fixes the mobile layout issues seen in the current responsive Host view and establishes a clean, thumb-friendly **Mobile-First Videoke UI** for both **Solo/Host Phone Mode** and **Guest Songbook Mode** (Vercel PWA & Android Capacitor APK).

## 1. Issues Identified in Current Mobile Screenshot

1. **4-Row Wrapped Bottom Dock (~35% Screen Height)**: The desktop control dock wraps into 4 stacked rows (`Seekbar`, `Play/Next`, `Songbook/Theme/Remote`, `Queue/Lyrics/Sync`, `Audio FX/Room/Settings/Fullscreen`), crowding the stage.
2. **Duplicate Action Buttons**: `Songbook`, `Remote Keypad`, and `Theme` appear both inside the center standby card and again in the bottom dock right below it.
3. **Cramped Two-Row Top OSD**: The `- - - - -` LED box, truncated `"Enter a 5-digit code or open Songbo..."` text, and the wrapped `2PRFB6DS` QR pill waste vertical space and duplicate the `1 0 0 0 1` badge in the center card.
4. **Missing "Join a TV Host" Entry Point on Mobile**: On a phone, users most often want to either **join a TV/laptop Host** as a Songbook Remote or **sing solo**—currently there is no prominent `"Join Party"` action on the mobile landing state.

## 2. Mobile Design Principles (`max-width: 767px`)

- **Zero Wrapped Toolbars**: Never wrap the desktop dock onto mobile. Use a **single-row top header (`52px`)** and a **single-row bottom navigation bar (`64px` + safe-area inset)**.
- **Bottom Sheets Over Desktop Popovers**: `Songbook`, `Keypad`, `Queue`, `Theme`, `Audio FX`, and `Sync` open as swipeable/dismissible **bottom sheets** (`rounded-t-2xl`, `max-h-[82dvh]`) instead of cramped center modals.
- **No Duplicate CTAs**: Each action lives in one predictable place.
- **Thumb-Zone Ergonomics**: Primary controls (`Play/Pause`, `Songbook`, `Keypad`, `Queue`) sit in the bottom 25% of the screen with minimum `44x44px` tap targets.

## 3. Mobile Screen Architecture

### 3.1 Mobile Solo / Host View (`/host` on `< 768px`)

```text
+---------------------------------------+
| [● Standby]   [Join TV]  [QR: 2PRFB6] |  <- Single-row 52px Top Bar
+---------------------------------------+
|                                       |
|                                       |
|        Stage / Video / Lyrics         |  <- Uncluttered Full Canvas
|       (or Clean Standby Card)         |     (Scenic BG + 2-Line Lyrics)
|                                       |
|                                       |
+---------------------------------------+
|  ▶ 01:12 ──────●────────── 04:15  ⏭  |  <- Compact Mini-Transport (when playing)
+---------------------------------------+
|  [Songbook] [Keypad] [Queue] [More]   |  <- Fixed 4-Tab Bottom Bar (64px)
+---------------------------------------+
```

#### A. Single-Row Top Bar (`52px`)
- **Left**: Compact status pill (`Standby` or scrolling `Now Playing: My Way` + `Next: 10004`).
- **Right**: Two compact pills only:
  - **`Join Host`** (switches phone to Guest Songbook/Remote scanner/PIN entry).
  - **`QR • 2PRFB6DS`** (opens Room QR, Lock, and Guest Security sheet).
- *Removed on mobile*: The wide `- - - - -` numpad input box and truncated instruction text (replaced by the dedicated `Keypad` tab).

#### B. Clean Standby State (When Queue Is Empty)
- Keep it minimal and focused—**no duplicate `Theme` or `Remote` buttons**:
  - Subtle animated scenic background.
  - Headline: **"Ready to Sing"** + short subtitle (`"Pick a song or connect to a TV Host"`).
  - Two clean CTAs:
    1. Primary button: **`Open Songbook`** (opens Songbook bottom sheet).
    2. Secondary button: **`Join a TV Host`** (opens QR scanner / Room ID + PIN entry).
  - Subtle text link below: `Import local -1 / .kar files`.

#### C. Compact Playback Transport (Only Visible When a Track Is Loaded)
- A sleek single-row translucent pill floating right above the bottom bar (auto-hides after 3s idle during fullscreen/landscape playback; tap anywhere to reveal):
  - `Play/Pause` | `Thin Seekbar + Time` | `Next` | `Lyrics` toggle | `Fullscreen` icon.
- *Landscape Orientation (`orientation: landscape`)*: Automatically hides the bottom 4-tab bar and switches to full-bleed TV Stage mode with auto-hiding controls so users can cast or prop their phone horizontally.

#### D. Fixed 4-Tab Bottom Bar (`64px` + `env(safe-area-inset-bottom)`)
1. **`Songbook`**: Opens bottom sheet with `Offline (-1 / .kar)` and `Online (Non-YT First -> YT Fallback)` tabs.
2. **`Keypad`**: Opens a **large thumb-friendly `0–9` Videoke Numpad** bottom sheet with live 5-digit song lookup preview (`10001 — My Way`), `CLEAR`, `1ST RESERVE`, and `RESERVE`.
3. **`Queue`**: Opens the Reserved Queue sheet (`#01`, `#02`, reorder, cancel, clear) with a live count badge (`1`).
4. **`More`**: Opens a clean 2x3 action grid sheet for secondary tools:
   - `Theme & BG` | `Audio FX` | `Lyric Sync (±ms)` | `Import Files` | `Score: ON/OFF` | `Settings`

### 3.2 Mobile Guest Songbook View (`/join` on `< 768px`)
When the user taps **`Join Host`** or scans a TV QR code, the top bar simplifies to `Connected • K7M9P2X4` + `Now Playing` mini-banner, and the 4 bottom tabs map directly to:
1. **`Songbook`** (Host's offline `-1` & `.kar` catalog)
2. **`Search`** (Online non-YouTube first, YouTube last)
3. **`Queue`** (Live reserved list)
4. **`Remote`** (`0–9` numpad + role-gated Host remote & Theme switcher)

## 4. Responsive Breakpoint Rules (`Tailwind`)

| Element | Mobile (`< 768px`) | Desktop / TV (`>= 768px`) |
| :--- | :--- | :--- |
| **Top OSD** | Single-row (`52px`): Status + `Join` + `QR` pill | Full Videoke OSD: `[- - - - -]` code box + `RESERVED` + `NEXT` marquee + `QR` |
| **Bottom Controls** | Compact 1-row transport + 4-tab bottom bar | Auto-hiding unified desktop dock |
| **Drawers / Tools** | Slide-up Bottom Sheets (`max-h-[82dvh]`) | Side drawers or centered modals |
| **Lyrics Font Size** | `clamp(1.25rem, 5.5vw, 2rem)` (2-line, bottom-third above transport) | `clamp(2rem, 4vw, 3.5rem)` |
| **Orientation** | Portrait = Controller + Stage; Landscape = Fullscreen TV Stage | Always TV Stage |

## 5. Agent Execution Checklist (`TASKS_MOBILE_UI.md`)

- [ ] **M1 — Mobile Top Bar (`< 768px`)**: Replace the wrapped 2-row OSD on mobile with a single-row `52px` header (`Status/Now Playing` + `Join Host` + `Room QR` pill), hiding the desktop `- - - - -` LED box below `md:`.
- [ ] **M2 — Declutter Mobile Standby Card**: Remove duplicate `Remote Keypad` and `Theme` buttons from the standby card; keep only `Open Songbook`, `Join a TV Host`, and `Import file`.
- [ ] **M3 — Mobile Bottom Bar & Compact Transport**: Hide the 4-row wrapped desktop dock below `md:` (`hidden md:flex`) and render the mobile **1-row mini-transport pill** (only when a track is loaded) + **4-tab bottom navigation bar** (`Songbook`, `Keypad`, `Queue`, `More`).
- [ ] **M4 — Bottom-Sheet Wrapper & `More` Action Grid**: Create a reusable `MobileBottomSheet.tsx` (`max-h-[82dvh] rounded-t-2xl`) used by `Songbook`, `Keypad`, `Queue`, and the `More` 2x3 grid (`Theme`, `Audio FX`, `Sync`, `Import`, `Score`, `Settings`).
- [ ] **M5 — Thumb-Friendly `KeypadSheet.tsx`**: Build a dedicated mobile `0–9` videoke numpad sheet with live 5-digit `songCode` preview, `CLEAR`, `1ST RESERVE`, and `RESERVE`.
- [ ] **M6 — Landscape Fullscreen & Safe-Area Polish**: Add `pb-[env(safe-area-inset-bottom)]` for Android/iOS gesture bars, auto-hide the 4-tab bar in landscape playback, and verify at `375x812` and `390x844` viewports with `npm run typecheck && npm run lint && npm run test -- --run && npm run build`.

## 6. Copy-Paste Prompt for Your Coding Agent

```text
Read docs/08_MOBILE_UI_REDESIGN_SPEC.md and AGENTS.md.
Redesign the mobile (< 768px) layout for the Host/Solo view by completing tasks M1 through M6 in order:
1. Keep the desktop/TV Host layout (`md:` and up) intact, while replacing the wrapped 4-row mobile dock with a single-row 52px top header, a compact playback transport pill (only shown when a track is loaded), and a fixed 4-tab bottom bar (Songbook, Keypad, Queue, More).
2. Remove duplicate Remote/Theme buttons from the mobile standby card and add a clean "Join a TV Host" CTA.
3. Convert mobile overlays (Songbook, Keypad, Queue, Theme, Audio FX, Sync) into slide-up bottom sheets (`max-h-[82dvh]`).
Verify in mobile viewport (375x812) and run `npm run typecheck`, `npm run lint`, `npm run test -- --run`, and `npm run build` before reporting back.
```
