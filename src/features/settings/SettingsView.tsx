import { useEffect, useRef, useState } from 'react';
import {
  Database,
  Eraser,
  Globe,
  Keyboard,
  Moon,
  RefreshCw,
  RotateCcw,
  Shield,
  Sun,
  Trash2,
  Tv,
  Type,
} from 'lucide-react';
import { Badge, Button, ConfirmDialog, Slider, useToastStore } from '@/components';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { StartupRolePreference } from '@/types/settings';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 || unitIndex === 0 ? Math.round(value) : value.toFixed(1)} ${units[unitIndex]}`;
}

const STARTUP_MODE_OPTIONS: Array<{ value: StartupRolePreference; label: string }> = [
  { value: 'ask', label: 'Ask on launch' },
  { value: 'host', label: 'Host TV Stage' },
  { value: 'join', label: 'Join a TV Host' },
];

const KEYBOARD_SHORTCUTS = [
  { keys: 'Space', action: 'Play or pause active track' },
  { keys: 'Left / Right', action: 'Seek backward or forward 5 seconds' },
  { keys: 'F2', action: 'Open or close Solo Songbook' },
  { keys: 'F3', action: 'Open or close Virtual Remote' },
  { keys: 'F4', action: 'Open or close Reserved Queue' },
  { keys: 'F', action: 'Toggle fullscreen Stage Mode' },
  { keys: '[ / ]', action: 'Adjust lyric sync offset by -100ms / +100ms' },
  { keys: 'M', action: 'Mute or unmute master audio' },
] as const;

export function SettingsView() {
  const theme = useSettingsStore((state) => state.theme);
  const lyricFontScale = useSettingsStore((state) => state.lyricFontScale);
  const preferKaraokeSearchSuffix = useSettingsStore((state) => state.preferKaraokeSearchSuffix);
  const startupRolePreference = useSettingsStore((state) => state.startupRolePreference);
  const selfHostedCatalogUrl = useSettingsStore((state) => state.selfHostedCatalogUrl);
  const lanRelayUrl = useSettingsStore((state) => state.lanRelayUrl);
  const securityConfig = useSettingsStore((state) => state.securityConfig);
  const storageStats = useSettingsStore((state) => state.storageStats);

  const setTheme = useSettingsStore((state) => state.setTheme);
  const setLyricFontScale = useSettingsStore((state) => state.setLyricFontScale);
  const setPreferKaraokeSearchSuffix = useSettingsStore(
    (state) => state.setPreferKaraokeSearchSuffix,
  );
  const setStartupRolePreference = useSettingsStore((state) => state.setStartupRolePreference);
  const setSelfHostedCatalogUrl = useSettingsStore((state) => state.setSelfHostedCatalogUrl);
  const setLanRelayUrl = useSettingsStore((state) => state.setLanRelayUrl);
  const updateSecurityConfig = useSettingsStore((state) => state.updateSecurityConfig);
  const getStorageStats = useSettingsStore((state) => state.getStorageStats);
  const clearCachedLyrics = useSettingsStore((state) => state.clearCachedLyrics);
  const clearAllData = useSettingsStore((state) => state.clearAllData);
  const restoreStarterSongbook = useLibraryStore((state) => state.restoreStarterSongbook);
  const showToast = useToastStore((state) => state.showToast);

  const [isLoadingStats, setIsLoadingStats] = useState(() => storageStats === null);
  const [confirmClearLyrics, setConfirmClearLyrics] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isRestoringStarter, setIsRestoringStarter] = useState(false);
  const [catalogUrlDraft, setCatalogUrlDraft] = useState(() => selfHostedCatalogUrl ?? '');
  const [relayUrlDraft, setRelayUrlDraft] = useState(() => lanRelayUrl ?? '');

  const previewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getStorageStats().finally(() => {
      if (!cancelled) {
        setIsLoadingStats(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [getStorageStats]);

  useEffect(() => {
    if (!previewRef.current) {
      return;
    }
    previewRef.current.style.setProperty('--kf-lyric-scale', String(lyricFontScale));
  }, [lyricFontScale]);

  const handleRefreshStats = async () => {
    setIsLoadingStats(true);
    await getStorageStats();
    setIsLoadingStats(false);
  };

  const handleClearCachedLyrics = async () => {
    setIsClearing(true);
    const removedCount = await clearCachedLyrics();
    setIsClearing(false);
    setConfirmClearLyrics(false);
    showToast({
      title: 'Cached online lyrics cleared',
      description: `Removed ${removedCount} cached online lyric ${removedCount === 1 ? 'entry' : 'entries'}. Local paired .lrc files were kept.`,
      variant: 'success',
    });
  };

  const handleClearAllData = async () => {
    setIsClearing(true);
    await clearAllData();
    setIsClearing(false);
    setConfirmClearAll(false);
    showToast({
      title: 'All local data cleared',
      description: 'Imported tracks, blobs, cached lyrics, queue, and settings were reset.',
      variant: 'info',
    });
  };

  const handleSaveNetworkEndpoints = () => {
    setSelfHostedCatalogUrl(catalogUrlDraft);
    setLanRelayUrl(relayUrlDraft);
    showToast({
      title: 'Catalog & LAN endpoints saved',
      variant: 'success',
      durationMs: 2500,
    });
  };

  const handleRestoreStarter = async () => {
    setIsRestoringStarter(true);
    try {
      const added = await restoreStarterSongbook();
      await getStorageStats();
      showToast({
        title:
          added > 0
            ? `Restored ${added} starter ${added === 1 ? 'song' : 'songs'}`
            : 'All 10 starter songs already present',
        variant: added > 0 ? 'success' : 'info',
        durationMs: 2500,
      });
    } finally {
      setIsRestoringStarter(false);
    }
  };

  const fontScalePercent = Math.round(lyricFontScale * 100);

  return (
    <section aria-label="Console settings" className="max-w-5xl mx-auto flex flex-col gap-5 pb-6">
      <div>
        <h1 className="text-xl font-semibold text-ink">Settings</h1>
        <p className="text-sm text-muted">
          Adjust stage legibility, search defaults, party security, endpoints, and local storage.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Left Column: Theme + Party Security */}
        <div className="flex flex-col gap-5">
          <div className="rounded-xl border border-seam bg-deck p-5 flex flex-col gap-5">
            <div className="flex items-center gap-2">
              <Type className="h-4 w-4 text-accent" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink">Theme &amp; Stage Typography</h2>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-ink">Color theme</span>
              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  variant={theme === 'dark' ? 'primary' : 'secondary'}
                  onClick={() => setTheme('dark')}
                  aria-pressed={theme === 'dark'}
                  leftIcon={<Moon className="h-4 w-4" aria-hidden="true" />}
                >
                  Dark obsidian
                </Button>
                <Button
                  variant={theme === 'light' ? 'primary' : 'secondary'}
                  onClick={() => setTheme('light')}
                  aria-pressed={theme === 'light'}
                  leftIcon={<Sun className="h-4 w-4" aria-hidden="true" />}
                >
                  Light paper
                </Button>
              </div>
            </div>

            <div className="border-t border-seam pt-4 flex flex-col gap-3">
              <Slider
                label="Stage lyric font scale"
                value={fontScalePercent}
                min={75}
                max={175}
                step={5}
                onChange={(pct) => setLyricFontScale(pct / 100)}
                valueText={`${fontScalePercent}%`}
              />
              <div
                ref={previewRef}
                className="rounded-lg border border-seam bg-canvas p-4 text-center"
              >
                <p className="kf-stage-lyric-active text-ink break-words leading-tight">
                  Ready to sing
                </p>
                <p className="mt-1.5 kf-stage-lyric-next text-muted break-words">
                  Next lyric preview
                </p>
              </div>
            </div>

            <div className="border-t border-seam pt-4 flex flex-col gap-2">
              <span className="text-sm font-medium text-ink">Startup Mode</span>
              <p className="text-xs text-muted">
                Choose whether opening the root URL asks to Host or Join a TV stage.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {STARTUP_MODE_OPTIONS.map((option) => (
                  <Button
                    key={option.value}
                    variant={startupRolePreference === option.value ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setStartupRolePreference(option.value)}
                    aria-pressed={startupRolePreference === option.value}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-seam bg-deck p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-accent" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink">Party Session Security Defaults</h2>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label
                  htmlFor="setting-host-approval"
                  className="text-sm font-medium text-ink block"
                >
                  Require Host approval for new guests
                </label>
                <p className="text-xs text-muted">
                  Hold incoming phone joins in a lobby until approved.
                </p>
              </div>
              <button
                id="setting-host-approval"
                type="button"
                role="switch"
                aria-checked={securityConfig.requireHostApproval}
                onClick={() =>
                  updateSecurityConfig({
                    requireHostApproval: !securityConfig.requireHostApproval,
                  })
                }
                className={[
                  'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 kf-control kf-pressable',
                  securityConfig.requireHostApproval
                    ? 'bg-accent border-accent justify-end'
                    : 'bg-canvas border-seam justify-start',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'h-5 w-5 rounded-full transition-transform duration-150',
                    securityConfig.requireHostApproval ? 'bg-accent-ink' : 'bg-muted',
                  ].join(' ')}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label
                  htmlFor="setting-guest-remote"
                  className="text-sm font-medium text-ink block"
                >
                  Allow guests to use playback remote
                </label>
                <p className="text-xs text-muted">
                  When off, only Host and Co-Hosts can pause, skip, or change themes.
                </p>
              </div>
              <button
                id="setting-guest-remote"
                type="button"
                role="switch"
                aria-checked={securityConfig.allowGuestRemoteControls}
                onClick={() =>
                  updateSecurityConfig({
                    allowGuestRemoteControls: !securityConfig.allowGuestRemoteControls,
                  })
                }
                className={[
                  'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 kf-control kf-pressable',
                  securityConfig.allowGuestRemoteControls
                    ? 'bg-accent border-accent justify-end'
                    : 'bg-canvas border-seam justify-start',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'h-5 w-5 rounded-full transition-transform duration-150',
                    securityConfig.allowGuestRemoteControls ? 'bg-accent-ink' : 'bg-muted',
                  ].join(' ')}
                />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <Slider
                label="Default max songs per guest"
                value={securityConfig.maxSongsPerGuest}
                min={1}
                max={10}
                step={1}
                valueText={String(securityConfig.maxSongsPerGuest)}
                onChange={(val) => updateSecurityConfig({ maxSongsPerGuest: val })}
              />
              <Slider
                label="Reserve cooldown"
                value={securityConfig.reserveCooldownSec}
                min={0}
                max={30}
                step={1}
                valueText={`${securityConfig.reserveCooldownSec}s`}
                onChange={(val) => updateSecurityConfig({ reserveCooldownSec: val })}
              />
            </div>
          </div>
        </div>

        {/* Right Column: Search, Endpoints, Storage */}
        <div className="flex flex-col gap-5">
          <div className="rounded-xl border border-seam bg-deck p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <Tv className="h-4 w-4 text-sky" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink">YouTube Search Defaults</h2>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label
                  htmlFor="setting-karaoke-suffix"
                  className="text-sm font-medium text-ink block"
                >
                  Append &ldquo;karaoke&rdquo; suffix by default
                </label>
                <p className="text-xs text-muted">
                  Prioritize instrumental karaoke videos in Tier 3/4 YouTube fallbacks.
                </p>
              </div>
              <button
                id="setting-karaoke-suffix"
                type="button"
                role="switch"
                aria-checked={preferKaraokeSearchSuffix}
                onClick={() => setPreferKaraokeSearchSuffix(!preferKaraokeSearchSuffix)}
                className={[
                  'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 kf-control kf-pressable',
                  preferKaraokeSearchSuffix
                    ? 'bg-accent border-accent justify-end'
                    : 'bg-canvas border-seam justify-start',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'h-5 w-5 rounded-full transition-transform duration-150',
                    preferKaraokeSearchSuffix ? 'bg-accent-ink' : 'bg-muted',
                  ].join(' ')}
                />
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-seam bg-deck p-5 flex flex-col gap-3.5">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-emerald" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink">
                Self-Hosted Catalog &amp; Offline LAN Relay
              </h2>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="setting-self-hosted-url" className="text-xs font-medium text-muted">
                Self-Hosted -1 Catalog URL (JSON index)
              </label>
              <input
                id="setting-self-hosted-url"
                type="url"
                value={catalogUrlDraft}
                onChange={(event) => setCatalogUrlDraft(event.target.value)}
                placeholder="https://nas.local/karaoke/catalog.json"
                className="min-h-11 lg:min-h-10 rounded-lg border border-seam bg-canvas px-3 text-base sm:text-sm text-ink placeholder:text-muted/70"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="setting-lan-relay-url" className="text-xs font-medium text-muted">
                Offline LAN WebSocket Relay URL
              </label>
              <input
                id="setting-lan-relay-url"
                type="url"
                value={relayUrlDraft}
                onChange={(event) => setRelayUrlDraft(event.target.value)}
                placeholder="ws://192.168.1.50:8787"
                className="min-h-11 lg:min-h-10 rounded-lg border border-seam bg-canvas px-3 text-base sm:text-sm text-ink placeholder:text-muted/70"
              />
            </div>

            <div className="flex justify-end">
              <Button variant="secondary" size="sm" onClick={handleSaveNetworkEndpoints}>
                Save endpoints
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-seam bg-deck p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-emerald" aria-hidden="true" />
                <h2 className="text-base font-semibold text-ink">Offline Storage &amp; Cache</h2>
              </div>
              <Button
                variant="ghost"
                size="sm"
                loading={isLoadingStats}
                onClick={() => void handleRefreshStats()}
                aria-label="Refresh storage statistics"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Refresh
              </Button>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border border-seam bg-canvas p-3">
                <dt className="text-xs text-muted">Local tracks</dt>
                <dd className="mt-1 text-base font-semibold text-ink kf-tabular">
                  {storageStats ? storageStats.trackCount : '--'}
                </dd>
              </div>
              <div className="rounded-lg border border-seam bg-canvas p-3">
                <dt className="text-xs text-muted">Media storage</dt>
                <dd className="mt-1 text-base font-semibold text-ink kf-tabular">
                  {storageStats ? formatBytes(storageStats.mediaBytesEstimate) : '--'}
                </dd>
              </div>
              <div className="rounded-lg border border-seam bg-canvas p-3">
                <dt className="text-xs text-muted">Saved lyrics</dt>
                <dd className="mt-1 text-base font-semibold text-ink kf-tabular">
                  {storageStats ? storageStats.lyricsCount : '--'}
                </dd>
              </div>
              <div className="rounded-lg border border-seam bg-canvas p-3">
                <dt className="text-xs text-muted">Cached online lyrics</dt>
                <dd className="mt-1 text-base font-semibold text-ink kf-tabular">
                  {storageStats ? storageStats.cachedLyricsCount : '--'}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                variant="secondary"
                loading={isRestoringStarter}
                onClick={() => void handleRestoreStarter()}
                leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
              >
                Restore Starter Songbook
              </Button>
              <Button
                variant="secondary"
                onClick={() => setConfirmClearLyrics(true)}
                leftIcon={<Eraser className="h-4 w-4" aria-hidden="true" />}
              >
                Clear cached lyrics
              </Button>
              <Button
                variant="danger"
                onClick={() => setConfirmClearAll(true)}
                leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              >
                Clear all local data
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Keyboard Shortcuts Reference */}
      <div className="rounded-xl border border-seam bg-deck p-5 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 className="text-base font-semibold text-ink">Keyboard Shortcuts</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-seam text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Shortcut</th>
                <th className="py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {KEYBOARD_SHORTCUTS.map((item) => (
                <tr key={item.keys} className="border-b border-seam/60 last:border-b-0">
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    <Badge variant="neutral" mono>
                      {item.keys}
                    </Badge>
                  </td>
                  <td className="py-2.5 text-ink">{item.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearLyrics}
        title="Clear cached online lyrics?"
        description="This removes lyrics downloaded from LRCLIB or proxy providers. Imported local .lrc files and manual sync edits remain untouched."
        confirmLabel="Clear cached lyrics"
        variant="primary"
        loading={isClearing}
        onCancel={() => setConfirmClearLyrics(false)}
        onConfirm={() => void handleClearCachedLyrics()}
      />

      <ConfirmDialog
        open={confirmClearAll}
        title="Delete all local library data?"
        description="This permanently deletes all imported audio/video blobs, tracks, saved lyrics, queue items, and preferences from this browser."
        confirmLabel="Delete everything"
        variant="danger"
        loading={isClearing}
        onCancel={() => setConfirmClearAll(false)}
        onConfirm={() => void handleClearAllData()}
      />
    </section>
  );
}
