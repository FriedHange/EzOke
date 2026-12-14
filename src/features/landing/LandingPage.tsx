import { useEffect, useState, type ReactNode } from 'react';
import {
  BookmarkPlus,
  Download,
  Globe,
  ListMusic,
  Menu,
  Mic,
  Monitor,
  MonitorPlay,
  Music4,
  Palette,
  Play,
  QrCode,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Tv,
  WifiOff,
  X,
} from 'lucide-react';
import { Button, MobileBottomSheet } from '@/components';
import { navigateTo } from '@/core/platform/appRoute';
import { RoleChoiceModal } from '@/features/host/RoleChoiceModal';
import { LandingBackgroundFx } from './LandingBackgroundFx';
import { LANDING_DEMO_SONGS } from './landingDemoSongs';
import { LandingStagePreview } from './LandingStagePreview';

type FeatureCategory = 'all' | 'lyrics' | 'sync' | 'library';

interface FeatureItem {
  id: string;
  category: Exclude<FeatureCategory, 'all'>;
  title: string;
  body: string;
  footer: string;
  icon: ReactNode;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const FILTER_TABS: ReadonlyArray<{ id: FeatureCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'lyrics', label: 'Stage & Lyrics' },
  { id: 'sync', label: 'Party Sync' },
  { id: 'library', label: 'Library & Offline' },
];

const FEATURE_CARDS: readonly FeatureItem[] = [
  {
    id: 'split-stage',
    category: 'sync',
    title: 'Host TV + Phone Songbook',
    body: 'Keep the big screen focused on lyrics while guests browse the catalog and queue tracks from their phones with zero audio echo.',
    footer: 'Split Stage & Remote',
    icon: <Monitor className="h-5 w-5 text-accent-hover shrink-0" aria-hidden="true" />,
  },
  {
    id: 'better-lyrics',
    category: 'lyrics',
    title: 'Better Lyrics + Line Fallback',
    body: 'Pulls word-level TTML and Unison timing with LRCLIB fallback, sweeping syllables accurately or lighting full lines when word tokens are missing.',
    footer: 'TTML · Unison · LRC',
    icon: <Music4 className="h-5 w-5 text-rose-400 shrink-0" aria-hidden="true" />,
  },
  {
    id: 'nostalgia-stage',
    category: 'lyrics',
    title: 'Nostalgia & Custom Stage',
    body: 'Switch between Filipino videoke Nostalgia meadow halos, custom video loops, YouTube PiP, and tempo-paced stage motion.',
    footer: '5 Layouts · 12 Presets',
    icon: <Palette className="h-5 w-5 text-sky shrink-0" aria-hidden="true" />,
  },
  {
    id: 'smart-qr',
    category: 'sync',
    title: 'Smart /join QR & Auto-Login',
    body: 'The camera scanner strips full invite URLs to extract Room ID and PIN automatically and remembers guest sessions in a cookie.',
    footer: 'Instant Room Entry',
    icon: <ScanLine className="h-5 w-5 text-emerald shrink-0" aria-hidden="true" />,
  },
  {
    id: 'verified-songbook',
    category: 'library',
    title: 'Verified Auto-Songbook',
    body: 'Songs finished from start to end with your tuned lyric offset auto-save into your permanent 100xx songbook while skipped tracks stay out.',
    footer: 'HITL Verified Tracks',
    icon: <BookmarkPlus className="h-5 w-5 text-accent-hover shrink-0" aria-hidden="true" />,
  },
  {
    id: 'auto-queue',
    category: 'library',
    title: 'Auto-Start Queue Engine',
    body: 'Reserve the next song even after the stage clears and EZoke advances into it automatically with an intro title card.',
    footer: 'Nonstop Queue Flow',
    icon: <ListMusic className="h-5 w-5 text-sky shrink-0" aria-hidden="true" />,
  },
  {
    id: 'room-security',
    category: 'sync',
    title: 'Locked Rooms & Host Lobby',
    body: 'Prevent song hijacks with rotatable 4-digit PINs, approval lobbies, Co-Host permissions, and one-tap kick/ban controls.',
    footer: 'Protected Party Room',
    icon: <ShieldCheck className="h-5 w-5 text-rose-400 shrink-0" aria-hidden="true" />,
  },
  {
    id: 'hybrid-sync',
    category: 'library',
    title: 'Cloud Realtime + Offline LAN',
    body: 'Syncs via Supabase Realtime online and switches cleanly to local WebSocket relay plus local .kar and -1 folders without internet.',
    footer: 'Online & Offline Sync',
    icon: <WifiOff className="h-5 w-5 text-emerald shrink-0" aria-hidden="true" />,
  },
];

const FEATURE_HIGHLIGHT_CHIPS: ReadonlyArray<{
  code: string;
  label: string;
  tone: 'sky' | 'rose';
}> = [
  { code: 'SAVED -1', label: 'Custom Synced Backing Tracks', tone: 'sky' },
  { code: 'AUTO-ADD', label: 'Completed Songs Saved', tone: 'rose' },
];

export function LandingPage() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [selectedSongIndex, setSelectedSongIndex] = useState(0);
  const [activeFilter, setActiveFilter] = useState<FeatureCategory>('all');
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [androidModalOpen, setAndroidModalOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const apkDownloadUrl = import.meta.env.VITE_APK_DOWNLOAD_URL?.trim() || '';

  useEffect(() => {
    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileNavOpen]);

  const visibleCards =
    activeFilter === 'all'
      ? FEATURE_CARDS
      : FEATURE_CARDS.filter((card) => card.category === activeFilter);

  const scrollToSection = (elementId: string) => {
    const el = document.getElementById(elementId);
    if (!el || typeof el.scrollIntoView !== 'function') {
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
  };

  const handleSelectSampleSong = (index: number) => {
    setSelectedSongIndex(index);
    scrollToSection('stage-demo');
  };

  const handleSelectLibraryHighlight = () => {
    setActiveFilter('library');
    scrollToSection('features');
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) {
      return;
    }
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  return (
    <div className="relative min-h-dvh bg-canvas text-ink overflow-x-clip">
      <LandingBackgroundFx />

      <div className="relative z-10 min-h-dvh flex flex-col">
        {/* Sticky Navigation */}
        <header className="sticky top-0 z-40 kf-safe-top bg-canvas/85 backdrop-blur-md border-b border-seam">
          <div className="max-w-[min(92vw,96rem)] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <a href="#top" className="inline-flex items-center gap-2.5 min-h-11 pr-1 kf-control">
              <img
                src="/logos/ezoke-logo-wide.png"
                alt="EzOke"
                width={128}
                height={38}
                className="h-8 sm:h-9 w-auto object-contain shrink-0"
              />
              <span className="hidden sm:inline-block font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-tint text-accent-hover border border-accent/30">
                v2.0
              </span>
            </a>

            <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-muted" aria-label="Primary">
              <a href="#stage-demo" className="py-2 hover:text-accent-hover transition-colors">
                Live Stage
              </a>
              <a href="#features" className="py-2 hover:text-accent-hover transition-colors">
                Features
              </a>
              <a href="#how-it-works" className="py-2 hover:text-accent-hover transition-colors">
                Host + Phone
              </a>
              <a href="#platforms" className="py-2 hover:text-accent-hover transition-colors">
                Web &amp; APK
              </a>
            </nav>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigateTo('/join')}
                className="hidden md:inline-flex min-h-11 px-3.5 rounded-xl bg-deck border border-seam text-sm font-bold text-ink items-center gap-1.5 whitespace-nowrap kf-control kf-pressable kf-hover-deck"
              >
                <QrCode className="h-4 w-4 text-accent-hover" aria-hidden="true" />
                Try /join
              </button>
              <button
                type="button"
                onClick={() => setRoleModalOpen(true)}
                className="min-h-11 px-4 rounded-xl bg-accent text-accent-ink text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap kf-control kf-pressable kf-hover-accent"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Launch
              </button>
              <button
                type="button"
                onClick={() => setMobileNavOpen((prev) => !prev)}
                aria-label="Toggle navigation menu"
                aria-expanded={mobileNavOpen}
                aria-controls="landing-mobile-nav"
                className="md:hidden w-11 h-11 rounded-xl bg-chrome border border-seam text-ink inline-flex items-center justify-center kf-control kf-pressable"
              >
                {mobileNavOpen ? (
                  <X className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Menu className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {mobileNavOpen ? (
            <nav
              id="landing-mobile-nav"
              aria-label="Mobile navigation"
              className="md:hidden border-t border-seam bg-chrome px-4 py-3 flex flex-col gap-2"
            >
              <a
                href="#stage-demo"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-12 px-3.5 rounded-xl bg-deck border border-seam flex items-center text-sm font-semibold text-ink kf-pressable"
              >
                Live Stage Demo
              </a>
              <a
                href="#features"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-12 px-3.5 rounded-xl bg-deck border border-seam flex items-center text-sm font-semibold text-ink kf-pressable"
              >
                Features
              </a>
              <a
                href="#how-it-works"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-12 px-3.5 rounded-xl bg-deck border border-seam flex items-center text-sm font-semibold text-ink kf-pressable"
              >
                Host + Phone Setup
              </a>
              <a
                href="#platforms"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-12 px-3.5 rounded-xl bg-deck border border-seam flex items-center text-sm font-semibold text-ink kf-pressable"
              >
                Web &amp; Android APK
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  navigateTo('/join');
                }}
                className="min-h-12 px-3.5 rounded-xl bg-deck border border-seam flex items-center justify-center gap-2 text-sm font-bold text-ink kf-control kf-pressable"
              >
                <QrCode className="h-4 w-4 text-accent-hover" aria-hidden="true" />
                Open /join Phone Songbook
              </button>
            </nav>
          ) : null}
        </header>

        <main id="top" className="flex-1">
          {/* HERO */}
          <section className="py-9 sm:py-14 lg:py-16 min-h-[min(calc(100svh-4rem),56rem)] flex items-center">
            <div className="max-w-[min(92vw,96rem)] mx-auto px-4 sm:px-6 lg:px-8 w-full">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-9 lg:gap-11 items-center">
                <div className="lg:col-span-6 flex flex-col gap-5">
                  <h1 className="kf-lp-hero-title font-extrabold tracking-tight leading-[1.08] text-ink text-balance kf-lp-enter-lead">
                    Your TV runs the <span className="text-accent-hover">videoke stage.</span> Every
                    phone is the songbook.
                  </h1>

                  <p className="text-base sm:text-lg text-muted leading-relaxed max-w-[54ch] text-pretty kf-lp-enter-sub">
                    Open <strong className="text-ink font-bold">EZoke</strong> on a laptop, smart
                    TV, or Android box. Guests scan one QR code to browse tracks, reserve their
                    turn, and adjust lyric sync on Wi-Fi or offline LAN.
                  </p>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1 kf-lp-enter-cta">
                    <button
                      type="button"
                      onClick={() => navigateTo('/host')}
                      className="min-h-12 px-5 py-3 rounded-2xl bg-accent text-accent-ink text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap kf-control kf-pressable kf-hover-accent"
                    >
                      <Tv className="h-4 w-4" aria-hidden="true" />
                      Start Host Stage
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('/join')}
                      className="min-h-12 px-5 py-3 rounded-2xl bg-deck border border-seam text-ink text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap kf-control kf-pressable kf-hover-deck"
                    >
                      <Smartphone className="h-4 w-4 text-accent-hover" aria-hidden="true" />
                      Join via Phone QR
                    </button>
                  </div>

                  <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-3 pt-4 border-t border-seam max-w-lg kf-lp-enter-proof">
                    <div>
                      <div className="font-mono text-base sm:text-lg font-bold text-accent-hover">
                        Word-sync
                      </div>
                      <div className="text-xs text-muted mt-0.5">TTML, Unison &amp; LRC lyrics</div>
                    </div>
                    <div>
                      <div className="font-mono text-base sm:text-lg font-bold text-ink">
                        1-Scan QR
                      </div>
                      <div className="text-xs text-muted mt-0.5">Extracts Room + PIN</div>
                    </div>
                    <div>
                      <div className="font-mono text-base sm:text-lg font-bold text-sky">
                        LAN + Cloud
                      </div>
                      <div className="text-xs text-muted mt-0.5">Web PWA &amp; Android APK</div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <LandingStagePreview
                    songIndex={selectedSongIndex}
                    onSelectSong={setSelectedSongIndex}
                    onJoinRoom={() => navigateTo('/join')}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* INTERACTIVE SONGBOOK STRIP (Moving Marquee Carousel) */}
          <div className="border-y border-seam bg-chrome/65 px-4 py-3" aria-label="Sample songbook codes">
            <div className="max-w-[min(92vw,96rem)] mx-auto relative overflow-hidden kf-lp-carousel-viewport font-mono text-xs sm:text-sm text-muted">
              <div
                data-testid="landing-songbook-carousel-track"
                className="flex items-center w-max kf-lp-carousel-track"
              >
                {[false, true].map((isClone) => (
                  <div
                    key={isClone ? 'clone' : 'primary'}
                    aria-hidden={isClone ? true : undefined}
                    className={
                      isClone
                        ? 'flex items-center gap-3 shrink-0 pr-3 kf-lp-carousel-clone'
                        : 'flex items-center gap-3 shrink-0 pr-3'
                    }
                  >
                    {LANDING_DEMO_SONGS.map((song, index) => {
                      const active = selectedSongIndex === index;
                      return (
                        <button
                          key={`${isClone ? 'clone' : 'main'}-${song.code}`}
                          type="button"
                          tabIndex={isClone ? -1 : undefined}
                          aria-pressed={active}
                          onClick={() => handleSelectSampleSong(index)}
                          className={
                            active
                              ? 'shrink-0 min-h-11 inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-accent/65 bg-amber-tint/40 text-ink whitespace-nowrap kf-control kf-pressable'
                              : 'shrink-0 min-h-11 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-chrome border border-seam text-muted whitespace-nowrap kf-control kf-pressable kf-hover-deck'
                          }
                        >
                          <span className="font-bold kf-tabular text-accent-hover">{song.code}</span>{' '}
                          <span>{song.chipLabel}</span>
                        </button>
                      );
                    })}

                    {FEATURE_HIGHLIGHT_CHIPS.map((item) => {
                      const codeColor = item.tone === 'sky' ? 'text-sky' : 'text-rose-400';
                      return (
                        <button
                          key={`${isClone ? 'clone' : 'main'}-${item.code}`}
                          type="button"
                          tabIndex={isClone ? -1 : undefined}
                          onClick={handleSelectLibraryHighlight}
                          className="shrink-0 min-h-11 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-chrome border border-seam text-muted whitespace-nowrap kf-control kf-pressable kf-hover-deck"
                        >
                          <span className={`font-bold kf-tabular ${codeColor}`}>{item.code}</span>{' '}
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* FEATURES */}
          <section id="features" className="py-16 sm:py-24">
            <div className="max-w-[min(92vw,96rem)] mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-9">
                <div>
                  <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-ink text-balance max-w-[24ch]">
                    Built for living-room TVs, guest phones, and spotty Wi-Fi.
                  </h2>
                  <p className="text-muted mt-3 text-base max-w-[54ch] text-pretty">
                    Filter by stage playback, party room sync, or offline songbook tools.
                  </p>
                </div>

                <div
                  className="flex items-center gap-2 overflow-x-auto pb-1 kf-lp-filter-bar"
                  role="tablist"
                  aria-label="Feature categories"
                >
                  {FILTER_TABS.map((tab) => {
                    const active = activeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveFilter(tab.id)}
                        className={
                          active
                            ? 'shrink-0 min-h-11 px-4 rounded-xl text-xs font-bold bg-accent text-accent-ink kf-control kf-pressable'
                            : 'shrink-0 min-h-11 px-4 rounded-xl text-xs font-semibold bg-chrome border border-seam text-muted kf-control kf-pressable kf-hover-deck'
                        }
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                {visibleCards.map((card) => (
                  <article
                    key={card.id}
                    className="rounded-2xl bg-chrome border border-seam p-5 flex flex-col justify-between gap-5 transition-transform duration-150 kf-lp-card-hover"
                  >
                    <div>
                      <div className="flex items-center gap-2.5 mb-2.5">
                        {card.icon}
                        <h3 className="text-base font-bold text-ink leading-snug">{card.title}</h3>
                      </div>
                      <p className="text-sm text-muted leading-relaxed text-pretty">{card.body}</p>
                    </div>
                    <div className="pt-3.5 border-t border-seam font-mono text-xs font-semibold text-muted">
                      {card.footer}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* 3-STEP FLOW */}
          <section id="how-it-works" className="py-16 sm:py-24 border-t border-seam bg-chrome/35">
            <div className="max-w-[min(92vw,96rem)] mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-xl mx-auto mb-10">
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-ink text-balance">
                  Ready to sing in three steps.
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
                <div className="rounded-2xl bg-chrome border border-seam p-6">
                  <div className="flex items-center gap-2.5 mb-2.5">
                    <MonitorPlay className="h-5 w-5 text-accent-hover shrink-0" aria-hidden="true" />
                    <h3 className="text-base font-bold text-ink">Open EZoke on the TV</h3>
                  </div>
                  <p className="text-sm text-muted leading-relaxed text-pretty">
                    Start Host Mode on a laptop, smart TV browser, or Android box. Your stage
                    creates a room code and QR right in the top bar.
                  </p>
                </div>

                <div className="rounded-2xl bg-chrome border border-seam p-6">
                  <div className="flex items-center gap-2.5 mb-2.5">
                    <QrCode className="h-5 w-5 text-rose-400 shrink-0" aria-hidden="true" />
                    <h3 className="text-base font-bold text-ink">Scan in /join &amp; Stay Logged In</h3>
                  </div>
                  <p className="text-sm text-muted leading-relaxed text-pretty">
                    Guests scan the screen QR inside EZoke. It strips the invite link, fills the
                    PIN, and saves the room session so phones stay connected.
                  </p>
                </div>

                <div className="rounded-2xl bg-chrome border border-seam p-6">
                  <div className="flex items-center gap-2.5 mb-2.5">
                    <Mic className="h-5 w-5 text-sky shrink-0" aria-hidden="true" />
                    <h3 className="text-base font-bold text-ink">Reserve, Nudge Sync &amp; Sing</h3>
                  </div>
                  <p className="text-sm text-muted leading-relaxed text-pretty">
                    Pick local <code className="px-1 py-0.5 rounded bg-deck border border-seam text-ink">-1</code> songs
                    or online instrumental tracks, dial in any lyric offset once, and keep finished
                    songs in your permanent book.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* PLATFORMS CTA */}
          <section id="platforms" className="py-16 sm:py-24">
            <div className="max-w-[min(92vw,74rem)] mx-auto px-4 sm:px-6 lg:px-8">
              <div className="rounded-3xl bg-chrome border border-accent/35 p-7 sm:p-11 grid grid-cols-1 md:grid-cols-12 gap-7 items-center">
                <div className="md:col-span-7 space-y-3">
                  <span className="inline-flex items-center px-3 py-1 rounded-full bg-amber-tint border border-accent/30 font-mono text-xs font-bold text-accent-hover">
                    WEB PWA &bull; ANDROID APK
                  </span>
                  <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-ink text-balance">
                    Put EZoke on your screen tonight.
                  </h2>
                  <p className="text-sm sm:text-base text-muted leading-relaxed text-pretty">
                    Run it straight in any modern browser over Supabase Realtime, or install the
                    Capacitor Android app for local folder playback and LAN party sync.
                  </p>
                </div>

                <div className="md:col-span-5 flex flex-col gap-3">
                  <Button
                    type="button"
                    size="lg"
                    variant="primary"
                    fullWidth
                    leftIcon={<Globe className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => setRoleModalOpen(true)}
                  >
                    Open EZoke Web App
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    variant="secondary"
                    fullWidth
                    leftIcon={<Smartphone className="h-4 w-4 text-emerald" aria-hidden="true" />}
                    onClick={() => setAndroidModalOpen(true)}
                  >
                    Install on Android
                  </Button>
                </div>
              </div>
            </div>
          </section>
        </main>

        <footer className="border-t border-seam bg-chrome/60 pt-7 pb-8 kf-safe-bottom lg:pb-16">
          <div className="max-w-[min(92vw,96rem)] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs sm:text-sm text-muted">
            <div className="inline-flex items-center gap-2.5 flex-wrap">
              <img
                src="/logos/ezoke-logo-wide.png"
                alt="EzOke"
                width={94}
                height={28}
                className="h-6 w-auto object-contain shrink-0"
              />
              <span>&bull; Modern Filipino Videoke Stage &amp; Songbook</span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <a href="#stage-demo" className="min-h-11 inline-flex items-center hover:text-accent-hover">
                Stage Demo
              </a>
              <a href="#features" className="min-h-11 inline-flex items-center hover:text-accent-hover">
                Features
              </a>
              <a href="#how-it-works" className="min-h-11 inline-flex items-center hover:text-accent-hover">
                How It Works
              </a>
            </div>
          </div>
        </footer>
      </div>

      <RoleChoiceModal open={roleModalOpen} onDismiss={() => setRoleModalOpen(false)} />

      <MobileBottomSheet
        open={androidModalOpen}
        onClose={() => setAndroidModalOpen(false)}
        title="Install EZoke on Android"
        description="Run offline with local -1 and .kar folders on Android phones, tablets, and Android TV boxes."
        size="md"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-chrome border border-seam p-4 space-y-2 text-sm text-muted">
            <p className="text-ink font-semibold">Two ways to install</p>
            <p>
              1. Tap <strong className="text-ink">Add to Home screen</strong> or{' '}
              <strong className="text-ink">Install app</strong> in Chrome on Android for offline PWA
              playback.
            </p>
            <p>
              2. Build or sideload the Capacitor Android project inside{' '}
              <code className="px-1 py-0.5 rounded bg-deck border border-seam text-ink">android/</code> for
              native LAN WebSocket relay and folder picking.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            {installPrompt ? (
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  void handleInstallPwa();
                }}
              >
                Install Web App Now
              </Button>
            ) : null}

            {apkDownloadUrl ? (
              <a
                href={apkDownloadUrl}
                className="min-h-12 px-4 rounded-xl bg-emerald text-accent-ink font-bold text-sm inline-flex items-center justify-center gap-2 kf-control kf-pressable"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download Android APK
              </a>
            ) : null}

            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="w-full min-h-12"
              onClick={() => setAndroidModalOpen(false)}
            >
              Done
            </Button>
          </div>
        </div>
      </MobileBottomSheet>
    </div>
  );
}
