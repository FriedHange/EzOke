# Design System: KaraokeFlow (Filipino Videoke Edition)

## 1. Visual Theme & Atmosphere

KaraokeFlow pairs a full-bleed Filipino videoke TV stage (inspired by Platinum Karaoke, TJ Media, and Grand Videoke consoles) with a thumb-friendly mobile digital songbook and remote.

The Host TV Display drops permanent sidebars and duplicate transport bars so custom scenic backgrounds, large stroked lyrics, and a classic videoke on-screen display (OSD) own the viewport. The Client Phone Songbook (`/join` and `/remote/:roomId`) provides a compact dark or daylight-readable mobile remote with zero local audio playback so party guests reserve songs and control playback without audio echo.

## 2. Operating Modes & Spatial Architecture

### Host TV Display (`/host`, Default)

- **Full-Bleed Stage (`100vw x 100dvh`, `overflow: hidden`)**: Organized into five explicit Z-layers:
  - **`z-0` Custom Background / Media Surface**: Renders the selected scenic preset, custom uploaded image/video loop, local MP4, or permanently mounted `#yt-player-host` (CSS-hidden via `.kf-yt-host-hidden` for local/Tier 2 tracks, docked corner PiP `>= 260x200px` via `.kf-yt-host-pip` for Tier 3 Instrumental + LRCLIB, or full-screen via `.kf-yt-host-fullscreen` for Tier 4 YouTube Karaoke).
  - **`z-10` Videoke Lyrics Overlay**: Displays active swept lyrics, upcoming line preview, and 4-dot intro/interlude countdown across Tiers 1, 2, and 3. Auto-hides on Tier 4 burned-in YouTube karaoke videos and never blocks the screen with a `"No lyrics loaded"` card.
  - **`z-20` Top Videoke OSD Bar**: Desktop (`>= 768px`) pins a 5-digit LED `SONG CODE` (`[ 1 0 0 4 2 ]`) and `NOW PLAYING` title on the left, paired with a `RESERVED` queue strip, `NEXT` preview, and compact `ROOM` / `LOCKED` QR pill on the right. Mobile (`< 768px`) simplifies to a single-row `52px` header (`Standby` / `Now Playing` + `Join TV` + `QR` pill).
  - **`z-30` Host Controls**: Desktop (`>= 768px`) shows the single auto-hiding `HostDock`. Mobile (`< 768px`) shows a compact 1-row floating playback transport pill (only when a track is loaded, auto-hiding during fullscreen or landscape playback) above a fixed `64px` 4-tab bottom bar (`Songbook`, `Keypad`, `Queue`, `More`, auto-hidden during landscape playback).
  - **`z-40` On-Demand Overlays**: Centered/wide modals on desktop (`>= 768px`) and slide-up `MobileBottomSheet` drawers (`max-h-[82dvh] rounded-t-2xl`) on mobile (`< 768px`), plus the End-of-Song Score Overlay (`85–100` rolling score).

### Client Phone Songbook (`/join`, `/remote/:roomId`)

- **Persistent Mini Header (`On TV Now`)**: Shows connection status, `Guest` or `Co-Host` role badge, currently playing title, singer name, and reserved queue count.
- **Four Bottom Navigation Tabs (`>= 48px` touch targets, `env(safe-area-inset-bottom)`)**:
  1. **Songbook**: Offline & `.kar` catalog searchable by 5-digit `songCode`, title, or artist with `RESERVE` (and `1ST` for Host/Co-Host).
  2. **Online Search (Non-YouTube First)**: Queries Tier 2 non-YouTube audio + LRCLIB first (badged `Custom Theme Ready`), with a collapsible bottom fallback section for Tier 3 YouTube Instrumental + LRCLIB (PiP Theme) and Tier 4 YouTube Karaoke Video.
  3. **Queue (`Reserved`)**: Live `#01`, `#02`, `#03` queue list with 5-digit song code, source tier badge, singer nickname, and own-reservation cancel button.
  4. **Remote**: Numeric `0–9` videoke keypad + `RESERVE` for guests, plus transport, `KEY +/-`, `VOCAL`, `SYNC +/-`, `THEME / BG`, and `SCORE` buttons unlocked for Co-Hosts or when Host enables guest remote control.

## 3. UI Chrome Color Palette & Roles

All UI chrome, drawers, modals, and mobile songbook surfaces bind through semantic `@theme` tokens resolved via `[data-theme="dark"]` and `[data-theme="light"]` CSS variables.

### Dark Theme (Default)

- **Stage Obsidian (`#0F1115`)**: Primary workspace and canvas background.
- **Console Slate (`#161920`)**: Structural chrome for top OSD panels, bottom dock, mobile tab bar, and modal headers.
- **Elevated Deck (`#1E222B`)**: Raised panels, form inputs, active songbook rows, and queue cards.
- **Hairline Seam (`#2A303D`)**: Single-pixel dividers and input borders.
- **Studio Chalk (`#F3F4F6`)**: Primary ink for titles, headings, and controls.
- **Muted Cue (`#9BA3B4`)**: Secondary ink for artist metadata, durations, and helper text.
- **Stage Amber (`#F59E0B`) / Bright Cue (`#FBBF24`)**: Primary accent for play controls, active tabs, and primary buttons paired with **Obsidian Ink (`#111318`)** text.
- **Signal Emerald (`#10B981`)**: Status indicator for Tier 1/2 custom-theme-ready tracks, local `.kar`/DSP readiness, and active connections.
- **Crimson Alert (`#EF4444`)**: Destructive actions, locked-room/ban alerts, and playback errors.
- **Broadcast Sky (`#38BDF8`)**: Source indicator for YouTube fallback tiers and online network states.

### Light Theme (Daylight Songbook & Rehearsal)

- **Acoustic Paper (`#F7F7F5`)**: Primary canvas background.
- **Linen Deck (`#EFEFE9`)**: Chrome surface for headers, bottom tabs, and dock bars.
- **Crisp Surface (`#FFFFFF`)**: Elevated containers, inputs, and cards.
- **Graphite Hairline (`#D6D7D2`)**: Structural dividers and borders.
- **Carbon Ink (`#14161A`)**: Primary ink.
- **Warm Slate (`#525866`)**: Secondary ink.
- **Deep Amber (`#B45309`)**: Primary accent paired with **Pure White (`#FFFFFF`)** button ink.
- **Forest Emerald (`#047857`)**, **Signal Crimson (`#DC2626`)**, **Cerulean Sky (`#0369A1`)**: High-contrast semantic states.

## 4. Stage Background & Lyric Theme Engine

### Twelve Scenic Background Presets + External Video/Image Sources

1. **Tropical Beach Sunset (`tropical-beach`)**: Warm horizon amber-to-twilight-indigo sky gradient with subtle drifting ocean-horizon shimmer.
2. **Manila Neon Night (`manila-neon`)**: Deep midnight violet-obsidian backdrop with slow diagonal cyan and magenta stage-light sweeps.
3. **Classic 90s Videoke Blue (`classic-90s-blue`)**: Rich cobalt-to-navy studio wash reminiscent of classic VCD/DVD videoke discs.
4. **Retro VHS Glow (`retro-vhs`)**: Warm smoked plum and amber phosphor glow with ultra-subtle horizontal scanline texture.
5. **Minimal Dark Stage (`minimal-dark`)**: Low-glare Stage Obsidian (`#0F1115`) canvas with faint radial spotlight falloff.
6. **Boracay Waves (`boracay-waves`)**: Turquoise-to-deep-sea coastal wash with warm tropical sun highlight.
7. **KTV Spotlight (`ktv-spotlight`)**: Velvet midnight club backdrop with amber and rose spotlight sweeps.
8. **Starlight Concert (`starlight-concert`)**: Deep indigo night sky dotted with crisp radial starlight flares.
9. **Sakura Dusk (`sakura-dusk`)**: Twilight plum-rose gradient with warm sunset blush.
10. **Aurora Drift (`aurora-drift`)**: Arctic emerald, cyan, and violet atmospheric glow ribbons.
11. **Nostalgia Meadow (`nostalgia-meadow`)**: Sunny blue sky, soft clouds, and vibrant green rolling hills evoking classic Philippine videoke discs.
12. **Retro Variety Stage (`retro-mtv-stage`)**: Classic red, cobalt, and gold TV studio spotlight wash.

- **YouTube Video Loop (`youtube-bg`)**: Muted looping official YouTube embed behind lyrics (suspended automatically during active YouTube Tier 3/4 playback).
- **Remote Image / Video URL (`remote-url`)**: Direct HTTPS image or looping `.mp4`/`.webm` background URL with graceful fallback on load errors.
- **Custom Media (`custom-media`)**: User-imported local `.mp4`/`.webm` video loop or image stored offline in IndexedDB.
- **Dim & Blur Controls**: Dim scrim from `0%` to `80%` and backdrop blur from `0px` to `16px` keep lyrics legible over bright custom footage.

### Four Lyric Typography & Sweep Palettes

- **Typography Presets**:
  - **Classic Videoke Bold (`classic-bold`)**: Heavyweight Plus Jakarta Sans (`800`), uppercase-capable crisp tracking (`-0.02em`).
  - **Modern Sans (`modern-sans`)**: Clean Plus Jakarta Sans (`700`) with balanced spacing.
  - **Neon Rounded (`neon-rounded`)**: Softly glowing letterforms with subtle halo matching the active sweep hue.
  - **High-Contrast TV (`high-contrast`)**: Maximum weight (`800`) and wider tracking (`0em`) tuned for bright living rooms and distant TVs.
- **Active Sweep Colors**:
  - **Gold (`gold`, `#FACC15`)** — classic platinum sweep
  - **Videoke Orange (`orange`, `#FF8C00`)** — classic Pinoy videoke Nostalgia sweep
  - **Cyan (`cyan`, `#38BDF8`)**
  - **Magenta (`magenta`, `#F472B6`)**
  - **Lime (`lime`, `#4ADE80`)**
- **Upcoming Line Colors**: `chalk` (`#F3F4F6`), `silver` (`#CBD5E1`), `ice` (`#BAE6FD`), `cream` (`#FEF3C7`).
- **Outline Styles (`dark-outline` / `nostalgia-halo`) & Per-Word Sweep**: Supports classic dark outline (`2px`–`4px`) or Pinoy Videoke Nostalgia Halo (pure white `#FFFFFF` unsung text with thick solid black stroke, sweeping word-by-word via `.kf-word-token` / `--kf-word-pct` into `#FF8C00` orange with pure-white outer halo outline so wrapped 2-line lyrics never highlight simultaneously).
- **Stage Layouts, Transitions & Countdown**:
  - **Lyric Transitions**: `slide-up`, `fade`, `pop-scale`, `blur-focus`, `karaoke-flip`, and `instant` keyed per active line (disabled under `prefers-reduced-motion`).
  - **Song Start Title Intro Delay (`introDelaySec`)**: Configurable `0s`–`5s` broadcast Videoke Title Intro Card (`SongIntroOverlay`) before playback begins, with immediate `Start Now` skip.
  - **Classic 2-Line Bottom-Third (`bottom-third`)**: Pins active and next lyric lines cleanly across the lower third so scenic backgrounds or PiP video stay unobstructed.
  - **3-Line Center Stage (`center-stage`)**: Centers past, active, and upcoming lines for lyric-first singing.
  - **4-Dot Intro/Interlude Countdown**: Displays four evenly spaced amber/sweep-colored dots (`● ● ● ●`) counting down the final 4 seconds before the next vocal entry.

## 5. Typography & Readability Scale

- **Primary UI & Stage Face (`@fontsource/plus-jakarta-sans`)**: Weights 400, 500, 600, 700, and 800.
- **LED Song Codes, Timers & Offsets (`@fontsource/jetbrains-mono`)**: Weights 400, 500, 600, and 700 with `font-variant-numeric: tabular-nums`. Used for 5-digit LED `SONG CODE` boxes (`.kf-led-code`), queue index numbers (`#01`), clocks (`03:42`), and millisecond offsets (`+100ms`).
- **Stage Active Lyric Size**: Fluid `clamp(1.25rem, 5.5vw, 2rem)` (`20px–32px`) on mobile (`320px–767px`) sitting cleanly above the compact transport pill and 64px bottom bar; fluid `clamp(2rem, 4vw, 3.5rem)` (`32px–56px`, reaching `48px+` on 1200px+ TVs) on desktop (`>= 768px`), scaled by `lyricFontScale` (`0.75x–1.5x`).
- **Mobile Input Floor**: Minimum `16px` (`1rem`) font size on all mobile form fields so iOS Safari never auto-zooms.

## 6. Mobile-Native Baseline & Non-Negotiable Bans

### Mobile-Native Rules

- **Capability-Gated Hover**: All `:hover` rules sit inside `@media (hover: hover) and (pointer: fine)` to eliminate sticky hover states on touchscreens.
- **Press Feedback & Touch Discipline**: `-webkit-tap-highlight-color: transparent`, `touch-action: manipulation` on buttons/tabs, `:active` scale feedback (`0.98`), and `user-select: none` applied strictly to interactive controls while keeping lyrics, song codes, and errors selectable.
- **Viewport, Safe Areas & Scroll**: `100dvh` root shell with `viewport-fit=cover` and `interactive-widget=resizes-content`, `env(safe-area-inset-top/bottom)` padding on OSD bars and mobile tab bars, `overscroll-behavior: none` on `html, body`, and `overscroll-behavior: contain` inside scrollable drawers.
- **Reduced Motion**: `@media (prefers-reduced-motion: reduce)` disables scenic background loops, OSD fades, and transitions.

### Strict Code & Content Bans

- **No Emojis in UI**: Use consistent stroke icons from `lucide-react` exclusively.
- **No Raw Hex or Inline `style=""` in TSX**: Use semantic CSS token classes, `data-*` attributes, or imperative DOM CSS variable updates (`element.style.setProperty(...)`) inside `useEffect`/`rAF`.
- **No AI-Slop Copy or Templates**: Zero ALL-CAPS eyebrows above headings, zero gradient text, zero nested cards inside cards, zero generic 3-card feature grids, and zero paired parallel slogan fragments.
