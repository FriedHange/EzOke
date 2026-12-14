import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Clock,
  Globe,
  ImagePlus,
  Layers,
  Palette,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Trophy,
  Tv,
  Upload,
} from 'lucide-react';
import { Badge, Button, MobileBottomSheet, Slider, useToastStore } from '@/components';
import { CURATED_THEME_PRESETS, useThemeStore } from '@/core/theme/themeStore';
import type {
  IntroCardStyle,
  LyricFontPreset,
  LyricLayoutMode,
  LyricOutlineStyle,
  LyricSweepColor,
  LyricTransitionStyle,
  LyricUpcomingColor,
  StageBackgroundPresetId,
} from '@/types/theme';

export interface ThemeCustomizerModalProps {
  open: boolean;
  onClose: () => void;
}

type BackgroundSourceTab = 'presets' | 'youtube' | 'uploads' | 'url';
type ScenicPresetId = Exclude<
  StageBackgroundPresetId,
  'custom-media' | 'youtube-bg' | 'remote-url'
>;

const BACKGROUND_PRESETS: Array<{
  id: ScenicPresetId;
  label: string;
}> = [
  { id: 'nostalgia-meadow', label: 'Nostalgia Meadow' },
  { id: 'retro-mtv-stage', label: 'Retro Variety Stage' },
  { id: 'tropical-beach', label: 'Tropical Beach' },
  { id: 'manila-neon', label: 'Manila Neon' },
  { id: 'classic-90s-blue', label: 'Classic 90s Blue' },
  { id: 'retro-vhs', label: 'Retro VHS' },
  { id: 'minimal-dark', label: 'Minimal Dark' },
  { id: 'boracay-waves', label: 'Boracay Waves' },
  { id: 'ktv-spotlight', label: 'KTV Spotlight' },
  { id: 'starlight-concert', label: 'Starlight Concert' },
  { id: 'sakura-dusk', label: 'Sakura Dusk' },
  { id: 'aurora-drift', label: 'Aurora Drift' },
];

const LYRIC_FONTS: Array<{ id: LyricFontPreset; label: string }> = [
  { id: 'classic-bold', label: 'Classic Bold' },
  { id: 'modern-sans', label: 'Modern Sans' },
  { id: 'neon-rounded', label: 'Neon Rounded' },
  { id: 'high-contrast', label: 'High-Contrast TV' },
];

const SWEEP_COLORS: Array<{ id: LyricSweepColor; label: string }> = [
  { id: 'gold', label: 'Gold' },
  { id: 'orange', label: 'Videoke Orange' },
  { id: 'cyan', label: 'Cyan' },
  { id: 'magenta', label: 'Magenta' },
  { id: 'lime', label: 'Lime' },
];

const OUTLINE_STYLES: Array<{ id: LyricOutlineStyle; label: string }> = [
  { id: 'dark-outline', label: 'Classic Dark' },
  { id: 'nostalgia-halo', label: 'Nostalgia White Halo' },
];

const INTRO_CARD_STYLES: Array<{ id: IntroCardStyle; label: string }> = [
  { id: 'modern', label: 'Modern' },
  { id: 'nostalgia', label: 'Nostalgia ("Popularized By")' },
];

const UPCOMING_COLORS: Array<{ id: LyricUpcomingColor; label: string }> = [
  { id: 'chalk', label: 'Chalk' },
  { id: 'silver', label: 'Silver' },
  { id: 'ice', label: 'Ice' },
  { id: 'cream', label: 'Cream' },
];

const STROKE_OPTIONS = [0, 2, 3, 4] as const;

const LAYOUT_MODES: Array<{ id: LyricLayoutMode; label: string }> = [
  { id: 'bottom-third', label: '2-Line Bottom' },
  { id: 'center-stage', label: '3-Line Center' },
  { id: 'top-stage', label: 'Top Theater' },
  { id: 'dual-split', label: 'Duet Split L/R' },
  { id: 'teleprompter', label: '5-Line Prompter' },
];

const LYRIC_TRANSITIONS: Array<{ id: LyricTransitionStyle; label: string }> = [
  { id: 'slide-up', label: 'Slide Up' },
  { id: 'fade', label: 'Fade' },
  { id: 'pop-scale', label: 'Pop Scale' },
  { id: 'blur-focus', label: 'Blur Focus' },
  { id: 'karaoke-flip', label: 'Flip In' },
  { id: 'instant', label: 'Instant' },
];

const INTRO_DELAY_OPTIONS: Array<{ sec: number; label: string }> = [
  { sec: 0, label: 'Off (0s)' },
  { sec: 2, label: '2s' },
  { sec: 3, label: '3s' },
  { sec: 4, label: '4s' },
  { sec: 5, label: '5s' },
];

function initialTabForPreset(preset: StageBackgroundPresetId): BackgroundSourceTab {
  if (preset === 'youtube-bg') return 'youtube';
  if (preset === 'custom-media') return 'uploads';
  if (preset === 'remote-url') return 'url';
  return 'presets';
}

export function ThemeCustomizerModal({ open, onClose }: ThemeCustomizerModalProps) {
  const activePresetId = useThemeStore((state) => state.activePresetId);
  const backgroundPreset = useThemeStore((state) => state.backgroundPreset);
  const customBackgroundId = useThemeStore((state) => state.customBackgroundId);
  const customBackgroundUrl = useThemeStore((state) => state.customBackgroundUrl);
  const customBackgroundKind = useThemeStore((state) => state.customBackgroundKind);
  const customBackgrounds = useThemeStore((state) => state.customBackgrounds);
  const savedBackgrounds = useThemeStore((state) => state.savedBackgrounds);
  const youtubeBackgroundVideoId = useThemeStore((state) => state.youtubeBackgroundVideoId);
  const remoteBackgroundUrl = useThemeStore((state) => state.remoteBackgroundUrl);
  const remoteBackgroundKind = useThemeStore((state) => state.remoteBackgroundKind);
  const dimPercent = useThemeStore((state) => state.dimPercent);
  const blurPx = useThemeStore((state) => state.blurPx);
  const lyricFont = useThemeStore((state) => state.lyricFont);
  const lyricFontScale = useThemeStore((state) => state.lyricFontScale);
  const sweepColor = useThemeStore((state) => state.sweepColor);
  const outlineStyle = useThemeStore((state) => state.outlineStyle);
  const introCardStyle = useThemeStore((state) => state.introCardStyle);
  const upcomingColor = useThemeStore((state) => state.upcomingColor);
  const strokeWidthPx = useThemeStore((state) => state.strokeWidthPx);
  const lyricLayout = useThemeStore((state) => state.lyricLayout);
  const lyricTransition = useThemeStore((state) => state.lyricTransition);
  const introDelaySec = useThemeStore((state) => state.introDelaySec);
  const showScoreOverlay = useThemeStore((state) => state.showScoreOverlay);

  const updateTheme = useThemeStore((state) => state.updateTheme);
  const applyThemePreset = useThemeStore((state) => state.applyThemePreset);
  const setOutlineStyle = useThemeStore((state) => state.setOutlineStyle);
  const setIntroCardStyle = useThemeStore((state) => state.setIntroCardStyle);
  const setYouTubeBackground = useThemeStore((state) => state.setYouTubeBackground);
  const clearYouTubeBackground = useThemeStore((state) => state.clearYouTubeBackground);
  const setRemoteBackground = useThemeStore((state) => state.setRemoteBackground);
  const setIntroDelaySec = useThemeStore((state) => state.setIntroDelaySec);
  const setLyricTransition = useThemeStore((state) => state.setLyricTransition);
  const refreshSavedBackgrounds = useThemeStore((state) => state.refreshSavedBackgrounds);
  const saveCustomBackground = useThemeStore((state) => state.saveCustomBackground);
  const selectCustomBackground = useThemeStore((state) => state.selectCustomBackground);
  const deleteCustomBackground = useThemeStore((state) => state.deleteCustomBackground);
  const resetTheme = useThemeStore((state) => state.resetTheme);
  const showToast = useToastStore((state) => state.showToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  const [previewTick, setPreviewTick] = useState(0);
  const [bgTab, setBgTab] = useState<BackgroundSourceTab>(() =>
    initialTabForPreset(backgroundPreset),
  );
  const [youtubeInput, setYoutubeInput] = useState(() => youtubeBackgroundVideoId ?? '');
  const [remoteUrlInput, setRemoteUrlInput] = useState(() => remoteBackgroundUrl ?? '');
  const [remoteKindInput, setRemoteKindInput] = useState<'auto' | 'image' | 'video'>(
    () => remoteBackgroundKind ?? 'auto',
  );

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setBgTab(initialTabForPreset(backgroundPreset));
      setYoutubeInput(youtubeBackgroundVideoId ?? '');
      setRemoteUrlInput(remoteBackgroundUrl ?? '');
      setRemoteKindInput(remoteBackgroundKind ?? 'auto');
    }
  }

  useEffect(() => {
    if (open) {
      void refreshSavedBackgrounds();
    }
  }, [open, refreshSavedBackgrounds]);

  const uploadedList = savedBackgrounds.length > 0 ? savedBackgrounds : customBackgrounds;

  const handleUploadChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setIsUploading(true);
    try {
      const meta = await saveCustomBackground(file);
      showToast({
        title: `Loaded ${meta.name}`,
        description: 'Custom stage background saved offline.',
        variant: 'success',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unsupported background file.';
      showToast({
        title: 'Could not save background',
        description: message,
        variant: 'error',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleApplyYouTubeBg = () => {
    const res = setYouTubeBackground(youtubeInput);
    if (!res.ok) {
      showToast({
        title: 'Invalid YouTube link or ID',
        description: res.error.message,
        variant: 'error',
      });
      return;
    }
    showToast({
      title: 'YouTube backdrop applied',
      description: `Looping video ${res.value} behind stage lyrics.`,
      variant: 'success',
      durationMs: 2500,
    });
  };

  const handleApplyRemoteBg = () => {
    const kindArg = remoteKindInput === 'auto' ? undefined : remoteKindInput;
    const res = setRemoteBackground(remoteUrlInput, kindArg);
    if (!res.ok) {
      showToast({
        title: 'Invalid background URL',
        description: res.error.message,
        variant: 'error',
      });
      return;
    }
    showToast({
      title: 'Background URL applied',
      description: `Using ${remoteKindInput === 'auto' ? 'auto-detected media' : remoteKindInput} URL on stage.`,
      variant: 'success',
      durationMs: 2500,
    });
  };

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title="Stage theme & lyrics"
      description="Pick a one-click theme preset or customize backdrops, sweep outline, and intro style."
      size="xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
          <Button
            variant="ghost"
            onClick={() => {
              resetTheme();
              showToast({ title: 'Stage theme reset to defaults', variant: 'info' });
            }}
            leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
          >
            Reset defaults
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*,.mp4,.webm,.mov,.m4v,.png,.jpg,.jpeg,.webp,.gif,.avif"
        onChange={(event) => void handleUploadChange(event)}
        className="sr-only"
        aria-label="Upload custom stage background image or video"
      />

      <div className="flex flex-col gap-5">
        {/* Live Interactive Theme & Transition Preview */}
        <div className="rounded-xl border border-seam bg-chrome/60 p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-ink">Stage Live Preview</span>
              <Badge variant="neutral">{lyricLayout}</Badge>
              <Badge variant="accent">{lyricTransition}</Badge>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPreviewTick((t) => t + 1)}
              leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Replay transition
            </Button>
          </div>

          <div
            data-bg-blur={String(Math.min(16, Math.max(0, Math.round(blurPx / 2) * 2)))}
            data-bg-dim={String(Math.min(80, Math.max(0, Math.round(dimPercent / 5) * 5)))}
            className="relative h-32 sm:h-36 w-full overflow-hidden rounded-lg border border-seam bg-canvas"
          >
            <div
              {...(backgroundPreset !== 'custom-media' &&
              backgroundPreset !== 'youtube-bg' &&
              backgroundPreset !== 'remote-url'
                ? { 'data-bg-preset': backgroundPreset }
                : {})}
              className="kf-stage-bg-layer"
            >
              {backgroundPreset === 'custom-media' && customBackgroundUrl && (
                customBackgroundKind === 'video' ? (
                  <video
                    src={customBackgroundUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img src={customBackgroundUrl} alt="" className="h-full w-full object-cover" />
                )
              )}
              {backgroundPreset === 'remote-url' &&
                remoteBackgroundUrl &&
                remoteBackgroundKind !== 'video' && (
                  <img
                    src={remoteBackgroundUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                )}
            </div>
            <div className="kf-stage-dim-scrim" />
            <div
              data-lyric-font={lyricFont}
              data-sweep-color={sweepColor}
              data-outline-style={outlineStyle}
              data-upcoming-color={upcomingColor}
              data-stroke-width={String(strokeWidthPx)}
              data-lyric-transition={lyricTransition}
              data-lyric-layout={lyricLayout}
              className={[
                'relative z-10 h-full w-full px-4 py-2.5 flex flex-col gap-1',
                lyricLayout === 'top-stage'
                  ? 'justify-start items-center text-center'
                  : lyricLayout === 'center-stage' || lyricLayout === 'teleprompter'
                    ? 'justify-center items-center text-center'
                    : lyricLayout === 'dual-split'
                      ? 'justify-end items-start text-left'
                      : 'justify-end items-center text-center',
              ].join(' ')}
            >
              <p
                key={`preview-active-${lyricTransition}-${previewTick}`}
                className="kf-lyric-enter kf-stage-lyric-active kf-preview-lyric-active kf-videoke-stroke"
              >
                <span className="kf-word-token">
                  <span className="kf-word-base">Sing</span>
                  <span
                    aria-hidden="true"
                    data-sweep-state="done"
                    className="kf-word-fill kf-preview-word-full"
                  >
                    Sing
                  </span>
                </span>{' '}
                <span className="kf-word-token">
                  <span className="kf-word-base">with</span>
                  <span
                    aria-hidden="true"
                    data-sweep-state="sweeping"
                    className="kf-word-fill kf-preview-word-half"
                  >
                    with
                  </span>
                </span>{' '}
                <span className="kf-word-token">
                  <span className="kf-word-base">heart</span>
                </span>
              </p>
              <p
                key={`preview-next-${lyricTransition}-${previewTick}`}
                className={[
                  'kf-preview-lyric-next kf-lyric-enter-next text-xs sm:text-sm kf-videoke-stroke opacity-85 kf-lyric-sweep-base',
                  lyricLayout === 'dual-split' ? 'self-end text-right' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                Next line enters here
              </p>
            </div>
          </div>
        </div>

        {/* Curated Theme Presets */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-ink">Theme Presets</h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {CURATED_THEME_PRESETS.map((preset) => {
              const isSelected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    applyThemePreset(preset.id);
                    setBgTab('presets');
                  }}
                  aria-pressed={isSelected}
                  className={[
                    'rounded-xl border overflow-hidden text-left kf-control kf-pressable flex flex-col',
                    isSelected
                      ? 'border-accent ring-1 ring-accent/60 bg-amber-tint/30'
                      : 'border-seam bg-chrome/60 kf-hover-deck',
                  ].join(' ')}
                >
                  <div className="relative h-12 w-full overflow-hidden">
                    <div
                      data-bg-preset={preset.config.backgroundPreset}
                      className="kf-stage-bg-layer"
                    />
                  </div>
                  <div className="p-2.5 flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-ink truncate">
                        {preset.label}
                      </span>
                      {preset.id === 'nostalgia' && <Badge variant="accent">Classic</Badge>}
                    </div>
                    <p className="text-xs text-muted line-clamp-2">{preset.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Background Source Tabs */}
        <div className="border-t border-seam pt-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-accent" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-ink">Stage background</h3>
            </div>

            <div role="tablist" aria-label="Background sources" className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'presets', label: 'Presets', icon: Palette },
                  { id: 'youtube', label: 'YouTube', icon: Tv },
                  { id: 'uploads', label: 'Uploads', icon: Upload },
                  { id: 'url', label: 'Any URL', icon: Globe },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = bgTab === tab.id;
                return (
                  <Button
                    key={tab.id}
                    role="tab"
                    aria-selected={active}
                    variant={active ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setBgTab(tab.id)}
                    leftIcon={<Icon className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    {tab.label}
                  </Button>
                );
              })}
            </div>
          </div>

          {bgTab === 'presets' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {BACKGROUND_PRESETS.map((preset) => {
                const isSelected = backgroundPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateTheme({ backgroundPreset: preset.id })}
                    aria-pressed={isSelected}
                    className={[
                      'rounded-lg border overflow-hidden text-left kf-control kf-pressable',
                      isSelected
                        ? 'border-accent ring-1 ring-accent/50'
                        : 'border-seam kf-hover-deck',
                    ].join(' ')}
                  >
                    <div className="relative h-14 w-full overflow-hidden">
                      <div data-bg-preset={preset.id} className="kf-stage-bg-layer" />
                    </div>
                    <div className="px-2.5 py-2 bg-chrome">
                      <p className="text-xs font-medium text-ink truncate">{preset.label}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {bgTab === 'youtube' && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                handleApplyYouTubeBg();
              }}
              className="rounded-xl border border-seam bg-chrome/60 p-3.5 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">YouTube Stage Video Backdrop</span>
                {backgroundPreset === 'youtube-bg' && youtubeBackgroundVideoId && (
                  <Badge variant="accent">Active: {youtubeBackgroundVideoId}</Badge>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={youtubeInput}
                  onChange={(event) => setYoutubeInput(event.target.value)}
                  placeholder="Paste YouTube URL or 11-char video ID"
                  aria-label="YouTube background URL or video ID"
                  className="flex-1 min-h-11 sm:min-h-10 rounded-lg border border-seam bg-canvas px-3 text-base sm:text-sm text-ink placeholder:text-muted/70"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <Button type="submit" variant="primary" size="sm">
                    Apply
                  </Button>
                  {youtubeBackgroundVideoId && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        clearYouTubeBackground();
                        setYoutubeInput('');
                      }}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted">
                Loops muted behind lyrics when online. Pauses automatically when a YouTube video is
                maximized to fullscreen.
              </p>
            </form>
          )}

          {bgTab === 'uploads' && (
            <div className="rounded-xl border border-seam bg-chrome/60 p-3.5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted">
                  Import MP4, WebM, PNG, JPEG, or WebP files stored offline in your browser.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  leftIcon={<ImagePlus className="h-4 w-4" aria-hidden="true" />}
                >
                  Upload photo or video
                </Button>
              </div>

              {uploadedList.length === 0 ? (
                <p className="text-xs text-muted">No uploaded backgrounds saved yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {uploadedList.map((bg) => {
                    const isSelected =
                      backgroundPreset === 'custom-media' && customBackgroundId === bg.id;
                    return (
                      <div
                        key={bg.id}
                        className={[
                          'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs',
                          isSelected
                            ? 'border-accent bg-amber-tint text-ink'
                            : 'border-seam bg-deck text-muted',
                        ].join(' ')}
                      >
                        <button
                          type="button"
                          onClick={() => void selectCustomBackground(bg.id)}
                          className="font-medium text-ink truncate max-w-40 kf-control min-h-8"
                        >
                          {bg.name}
                        </button>
                        <Badge variant="neutral">{bg.kind}</Badge>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete custom background ${bg.name}`}
                          onClick={() => void deleteCustomBackground(bg.id)}
                          className="min-h-8 min-w-8 lg:min-h-7 lg:min-w-7 p-1 text-crimson"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {bgTab === 'url' && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                handleApplyRemoteBg();
              }}
              className="rounded-xl border border-seam bg-chrome/60 p-3.5 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink">Image, Video, or YouTube URL</span>
                {backgroundPreset === 'remote-url' && remoteBackgroundUrl && (
                  <Badge variant="accent">Active ({remoteBackgroundKind ?? 'image'})</Badge>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={remoteUrlInput}
                  onChange={(event) => setRemoteUrlInput(event.target.value)}
                  placeholder="https://example.com/stage-loop.mp4 or .jpg"
                  aria-label="Remote image or video background URL"
                  className="flex-1 min-h-11 sm:min-h-10 rounded-lg border border-seam bg-canvas px-3 text-base sm:text-sm text-ink placeholder:text-muted/70"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant={remoteKindInput === 'auto' ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={remoteKindInput === 'auto'}
                    onClick={() => setRemoteKindInput('auto')}
                  >
                    Auto
                  </Button>
                  <Button
                    type="button"
                    variant={remoteKindInput === 'image' ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={remoteKindInput === 'image'}
                    onClick={() => setRemoteKindInput('image')}
                  >
                    Image
                  </Button>
                  <Button
                    type="button"
                    variant={remoteKindInput === 'video' ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={remoteKindInput === 'video'}
                    onClick={() => setRemoteKindInput('video')}
                  >
                    Video
                  </Button>
                  <Button type="submit" variant="primary" size="sm">
                    Apply
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted">
                Direct HTTPS image, MP4/WebM video, or YouTube URL. Falls back to Tropical Beach if
                unreachable.
              </p>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <Slider
              label="Background dim"
              value={dimPercent}
              min={0}
              max={80}
              step={5}
              valueText={`${dimPercent}%`}
              onChange={(val) => updateTheme({ dimPercent: val })}
            />
            <Slider
              label="Background blur"
              value={blurPx}
              min={0}
              max={16}
              step={2}
              valueText={`${blurPx}px`}
              onChange={(val) => updateTheme({ blurPx: val })}
            />
          </div>
        </div>

        {/* Lyric Typography, Transitions & Timing */}
        <div className="border-t border-seam pt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-ink">Lyric typography</h3>
            <div className="grid grid-cols-2 gap-2">
              {LYRIC_FONTS.map((font) => (
                <Button
                  key={font.id}
                  variant={lyricFont === font.id ? 'primary' : 'secondary'}
                  size="sm"
                  aria-pressed={lyricFont === font.id}
                  onClick={() => updateTheme({ lyricFont: font.id })}
                >
                  {font.label}
                </Button>
              ))}
            </div>

            <Slider
              label="Lyric size scale"
              value={Math.round(lyricFontScale * 100)}
              min={75}
              max={150}
              step={5}
              valueText={`${Math.round(lyricFontScale * 100)}%`}
              onChange={(pct) => updateTheme({ lyricFontScale: pct / 100 })}
            />

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">Stage layout</span>
              <div className="grid grid-cols-2 gap-2">
                {LAYOUT_MODES.map((mode) => (
                  <Button
                    key={mode.id}
                    variant={lyricLayout === mode.id ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={lyricLayout === mode.id}
                    onClick={() => updateTheme({ lyricLayout: mode.id })}
                  >
                    {mode.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span className="text-xs font-medium text-muted">Lyric transition</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {LYRIC_TRANSITIONS.map((item) => (
                  <Button
                    key={item.id}
                    variant={lyricTransition === item.id ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={lyricTransition === item.id}
                    onClick={() => {
                      setLyricTransition(item.id);
                      setPreviewTick((t) => t + 1);
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-ink">Sweep colors, outline &amp; intro</h3>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">Active sweep color</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SWEEP_COLORS.map((color) => (
                  <Button
                    key={color.id}
                    variant={sweepColor === color.id ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={sweepColor === color.id}
                    onClick={() => updateTheme({ sweepColor: color.id })}
                  >
                    {color.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">Outline style</span>
              <div className="grid grid-cols-2 gap-2">
                {OUTLINE_STYLES.map((styleOpt) => (
                  <Button
                    key={styleOpt.id}
                    variant={outlineStyle === styleOpt.id ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={outlineStyle === styleOpt.id}
                    onClick={() => setOutlineStyle(styleOpt.id)}
                  >
                    {styleOpt.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">Upcoming line color</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {UPCOMING_COLORS.map((color) => (
                  <Button
                    key={color.id}
                    variant={upcomingColor === color.id ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={upcomingColor === color.id}
                    onClick={() => updateTheme({ upcomingColor: color.id })}
                  >
                    {color.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">Outline stroke width</span>
              <div className="grid grid-cols-4 gap-2">
                {STROKE_OPTIONS.map((px) => (
                  <Button
                    key={px}
                    variant={strokeWidthPx === px ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={strokeWidthPx === px}
                    onClick={() => updateTheme({ strokeWidthPx: px })}
                    className="kf-tabular"
                  >
                    {px}px
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">Title intro style</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {INTRO_CARD_STYLES.map((cardStyle) => (
                  <Button
                    key={cardStyle.id}
                    variant={introCardStyle === cardStyle.id ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={introCardStyle === cardStyle.id}
                    onClick={() => setIntroCardStyle(cardStyle.id)}
                  >
                    {cardStyle.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span className="text-xs font-medium text-muted">Song start title delay</span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {INTRO_DELAY_OPTIONS.map((opt) => (
                  <Button
                    key={opt.sec}
                    variant={introDelaySec === opt.sec ? 'primary' : 'secondary'}
                    size="sm"
                    aria-pressed={introDelaySec === opt.sec}
                    onClick={() => setIntroDelaySec(opt.sec)}
                    className="kf-tabular"
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 min-w-0">
                <Trophy className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                <span className="text-sm font-medium text-ink">End-of-song score screen</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={showScoreOverlay}
                aria-label="Toggle end-of-song score overlay"
                onClick={() => updateTheme({ showScoreOverlay: !showScoreOverlay })}
                className={[
                  'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 kf-control kf-pressable',
                  showScoreOverlay
                    ? 'bg-accent border-accent justify-end'
                    : 'bg-canvas border-seam justify-start',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'h-5 w-5 rounded-full transition-transform duration-150',
                    showScoreOverlay ? 'bg-accent-ink' : 'bg-muted',
                  ].join(' ')}
                />
              </button>
            </div>
          </div>
        </div>
      </div>
    </MobileBottomSheet>
  );
}
