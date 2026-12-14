import { create } from 'zustand';
import type { StageBackgroundMeta, StageBackgroundRecord } from '@/core/storage/db';
import { storageRepository } from '@/core/storage/StorageRepository';
import { extractYouTubeVideoId } from '@/core/youtube/youtubeUrl';
import { createAppError, err, ok, type Result } from '@/types/result';
import type {
  IntroCardStyle,
  LyricFontPreset,
  LyricLayoutMode,
  LyricOutlineStyle,
  LyricSweepColor,
  LyricTransitionStyle,
  LyricUpcomingColor,
  StageBackgroundPresetId,
  StageThemeConfig,
} from '@/types/theme';

const STAGE_THEME_STORAGE_KEY = 'karaokeflow:stage-theme:v1';
const DB_STAGE_THEME_KEY = 'stageThemeConfig';

export const SCENIC_BACKGROUND_PRESETS: ReadonlyArray<
  Exclude<StageBackgroundPresetId, 'custom-media' | 'youtube-bg' | 'remote-url'>
> = [
  'tropical-beach',
  'manila-neon',
  'classic-90s-blue',
  'retro-vhs',
  'minimal-dark',
  'boracay-waves',
  'ktv-spotlight',
  'starlight-concert',
  'sakura-dusk',
  'aurora-drift',
  'nostalgia-meadow',
  'retro-mtv-stage',
];

export interface CuratedThemePreset {
  id: string;
  label: string;
  description: string;
  config: Pick<
    StageThemeConfig,
    | 'backgroundPreset'
    | 'sweepColor'
    | 'outlineStyle'
    | 'upcomingColor'
    | 'lyricFont'
    | 'strokeWidthPx'
    | 'lyricLayout'
    | 'lyricTransition'
    | 'introCardStyle'
    | 'dimPercent'
    | 'blurPx'
  >;
}

export const CURATED_THEME_PRESETS: ReadonlyArray<CuratedThemePreset> = [
  {
    id: 'nostalgia',
    label: 'Nostalgia',
    description: 'Classic sunny meadow, orange white-halo sweep, and retro Popularized By card',
    config: {
      backgroundPreset: 'nostalgia-meadow',
      sweepColor: 'orange',
      outlineStyle: 'nostalgia-halo',
      upcomingColor: 'chalk',
      lyricFont: 'classic-bold',
      strokeWidthPx: 4,
      lyricLayout: 'bottom-third',
      lyricTransition: 'instant',
      introCardStyle: 'nostalgia',
      dimPercent: 15,
      blurPx: 0,
    },
  },
  {
    id: 'classic-90s',
    label: '90s Platinum',
    description: 'Classic blue disc backdrop with gold halo lyrics and retro intro banner',
    config: {
      backgroundPreset: 'classic-90s-blue',
      sweepColor: 'gold',
      outlineStyle: 'nostalgia-halo',
      upcomingColor: 'cream',
      lyricFont: 'classic-bold',
      strokeWidthPx: 4,
      lyricLayout: 'bottom-third',
      lyricTransition: 'fade',
      introCardStyle: 'nostalgia',
      dimPercent: 25,
      blurPx: 2,
    },
  },
  {
    id: 'manila-ktv',
    label: 'Manila KTV',
    description: 'Neon skyline lounge with cyan sweep and center-stage lyrics',
    config: {
      backgroundPreset: 'manila-neon',
      sweepColor: 'cyan',
      outlineStyle: 'dark-outline',
      upcomingColor: 'ice',
      lyricFont: 'modern-sans',
      strokeWidthPx: 3,
      lyricLayout: 'center-stage',
      lyricTransition: 'slide-up',
      introCardStyle: 'modern',
      dimPercent: 35,
      blurPx: 4,
    },
  },
  {
    id: 'island-fiesta',
    label: 'Island Fiesta',
    description: 'Boracay waves backdrop with sunny gold sweep and rounded lyrics',
    config: {
      backgroundPreset: 'boracay-waves',
      sweepColor: 'gold',
      outlineStyle: 'dark-outline',
      upcomingColor: 'chalk',
      lyricFont: 'neon-rounded',
      strokeWidthPx: 3,
      lyricLayout: 'bottom-third',
      lyricTransition: 'pop-scale',
      introCardStyle: 'modern',
      dimPercent: 30,
      blurPx: 2,
    },
  },
  {
    id: 'retro-variety',
    label: 'Retro Variety',
    description: 'TV variety stage lights with bold orange halo lyrics',
    config: {
      backgroundPreset: 'retro-mtv-stage',
      sweepColor: 'orange',
      outlineStyle: 'nostalgia-halo',
      upcomingColor: 'chalk',
      lyricFont: 'high-contrast',
      strokeWidthPx: 4,
      lyricLayout: 'bottom-third',
      lyricTransition: 'karaoke-flip',
      introCardStyle: 'nostalgia',
      dimPercent: 25,
      blurPx: 2,
    },
  },
  {
    id: 'sakura-ballad',
    label: 'Sakura Ballad',
    description: 'Dusk blossom backdrop with soft magenta sweep',
    config: {
      backgroundPreset: 'sakura-dusk',
      sweepColor: 'magenta',
      outlineStyle: 'dark-outline',
      upcomingColor: 'cream',
      lyricFont: 'modern-sans',
      strokeWidthPx: 2,
      lyricLayout: 'center-stage',
      lyricTransition: 'blur-focus',
      introCardStyle: 'modern',
      dimPercent: 30,
      blurPx: 4,
    },
  },
  {
    id: 'concert-arena',
    label: 'Concert Arena',
    description: 'KTV spotlight stage with high-contrast lime sweep',
    config: {
      backgroundPreset: 'ktv-spotlight',
      sweepColor: 'lime',
      outlineStyle: 'dark-outline',
      upcomingColor: 'silver',
      lyricFont: 'high-contrast',
      strokeWidthPx: 3,
      lyricLayout: 'center-stage',
      lyricTransition: 'pop-scale',
      introCardStyle: 'modern',
      dimPercent: 35,
      blurPx: 4,
    },
  },
  {
    id: 'midnight-studio',
    label: 'Midnight Studio',
    description: 'Minimal obsidian stage with crisp gold sweep',
    config: {
      backgroundPreset: 'minimal-dark',
      sweepColor: 'gold',
      outlineStyle: 'dark-outline',
      upcomingColor: 'chalk',
      lyricFont: 'modern-sans',
      strokeWidthPx: 2,
      lyricLayout: 'center-stage',
      lyricTransition: 'fade',
      introCardStyle: 'modern',
      dimPercent: 20,
      blurPx: 0,
    },
  },
];

export const DEFAULT_STAGE_THEME: StageThemeConfig = {
  backgroundPreset: 'tropical-beach',
  dimPercent: 35,
  blurPx: 4,
  lyricFont: 'classic-bold',
  lyricFontScale: 1.0,
  sweepColor: 'gold',
  upcomingColor: 'chalk',
  strokeWidthPx: 3,
  outlineStyle: 'dark-outline',
  lyricLayout: 'bottom-third',
  lyricTransition: 'slide-up',
  introDelaySec: 3,
  introCardStyle: 'modern',
  showScoreOverlay: true,
};

const REMOTE_VIDEO_EXT_REGEX = /\.(mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeStrokeWidth(value: unknown): number {
  if (value === 0 || value === 2 || value === 3 || value === 4) {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value <= 1) return 0;
    if (value <= 2.5) return 2;
    if (value <= 3.5) return 3;
    return 4;
  }
  return DEFAULT_STAGE_THEME.strokeWidthPx;
}

function isValidBackgroundPreset(value: unknown): value is StageBackgroundPresetId {
  return (
    value === 'tropical-beach' ||
    value === 'manila-neon' ||
    value === 'classic-90s-blue' ||
    value === 'retro-vhs' ||
    value === 'minimal-dark' ||
    value === 'boracay-waves' ||
    value === 'ktv-spotlight' ||
    value === 'starlight-concert' ||
    value === 'sakura-dusk' ||
    value === 'aurora-drift' ||
    value === 'nostalgia-meadow' ||
    value === 'retro-mtv-stage' ||
    value === 'custom-media' ||
    value === 'youtube-bg' ||
    value === 'remote-url'
  );
}

function isValidLyricFont(value: unknown): value is LyricFontPreset {
  return (
    value === 'classic-bold' ||
    value === 'modern-sans' ||
    value === 'neon-rounded' ||
    value === 'high-contrast'
  );
}

function isValidSweepColor(value: unknown): value is LyricSweepColor {
  return (
    value === 'gold' ||
    value === 'orange' ||
    value === 'cyan' ||
    value === 'magenta' ||
    value === 'lime'
  );
}

function isValidUpcomingColor(value: unknown): value is LyricUpcomingColor {
  return value === 'chalk' || value === 'silver' || value === 'ice' || value === 'cream';
}

function isValidLyricLayout(value: unknown): value is LyricLayoutMode {
  return (
    value === 'bottom-third' ||
    value === 'center-stage' ||
    value === 'top-stage' ||
    value === 'dual-split' ||
    value === 'teleprompter'
  );
}

function isValidOutlineStyle(value: unknown): value is LyricOutlineStyle {
  return value === 'dark-outline' || value === 'nostalgia-halo';
}

function isValidIntroCardStyle(value: unknown): value is IntroCardStyle {
  return value === 'modern' || value === 'nostalgia';
}

function isValidLyricTransition(value: unknown): value is LyricTransitionStyle {
  return (
    value === 'slide-up' ||
    value === 'fade' ||
    value === 'pop-scale' ||
    value === 'blur-focus' ||
    value === 'karaoke-flip' ||
    value === 'instant'
  );
}

function inferRemoteBackgroundKind(url: string, explicit?: 'image' | 'video'): 'image' | 'video' {
  if (explicit === 'image' || explicit === 'video') {
    return explicit;
  }
  return REMOTE_VIDEO_EXT_REGEX.test(url.trim()) ? 'video' : 'image';
}

function normalizeThemeConfig(raw?: Partial<StageThemeConfig> | null): StageThemeConfig {
  if (!raw) {
    return { ...DEFAULT_STAGE_THEME };
  }

  return {
    ...(typeof raw.activePresetId === 'string' && raw.activePresetId.trim()
      ? { activePresetId: raw.activePresetId.trim() }
      : {}),
    backgroundPreset: isValidBackgroundPreset(raw.backgroundPreset)
      ? raw.backgroundPreset
      : DEFAULT_STAGE_THEME.backgroundPreset,
    ...(typeof raw.customBackgroundId === 'string' && raw.customBackgroundId.trim()
      ? { customBackgroundId: raw.customBackgroundId }
      : {}),
    ...(typeof raw.youtubeBackgroundVideoId === 'string' && raw.youtubeBackgroundVideoId.trim()
      ? { youtubeBackgroundVideoId: raw.youtubeBackgroundVideoId.trim() }
      : {}),
    ...(typeof raw.remoteBackgroundUrl === 'string' && raw.remoteBackgroundUrl.trim()
      ? {
          remoteBackgroundUrl: raw.remoteBackgroundUrl.trim(),
          remoteBackgroundKind: inferRemoteBackgroundKind(
            raw.remoteBackgroundUrl,
            raw.remoteBackgroundKind,
          ),
        }
      : {}),
    dimPercent:
      typeof raw.dimPercent === 'number' && Number.isFinite(raw.dimPercent)
        ? Math.round(clamp(raw.dimPercent, 0, 80))
        : DEFAULT_STAGE_THEME.dimPercent,
    blurPx:
      typeof raw.blurPx === 'number' && Number.isFinite(raw.blurPx)
        ? Math.round(clamp(raw.blurPx, 0, 16))
        : DEFAULT_STAGE_THEME.blurPx,
    lyricFont: isValidLyricFont(raw.lyricFont) ? raw.lyricFont : DEFAULT_STAGE_THEME.lyricFont,
    lyricFontScale:
      typeof raw.lyricFontScale === 'number' && Number.isFinite(raw.lyricFontScale)
        ? Math.round(clamp(raw.lyricFontScale, 0.75, 1.5) * 100) / 100
        : DEFAULT_STAGE_THEME.lyricFontScale,
    sweepColor: isValidSweepColor(raw.sweepColor) ? raw.sweepColor : DEFAULT_STAGE_THEME.sweepColor,
    upcomingColor: isValidUpcomingColor(raw.upcomingColor)
      ? raw.upcomingColor
      : DEFAULT_STAGE_THEME.upcomingColor,
    strokeWidthPx: normalizeStrokeWidth(raw.strokeWidthPx),
    outlineStyle: isValidOutlineStyle(raw.outlineStyle)
      ? raw.outlineStyle
      : DEFAULT_STAGE_THEME.outlineStyle,
    lyricLayout: isValidLyricLayout(raw.lyricLayout)
      ? raw.lyricLayout
      : DEFAULT_STAGE_THEME.lyricLayout,
    lyricTransition: isValidLyricTransition(raw.lyricTransition)
      ? raw.lyricTransition
      : DEFAULT_STAGE_THEME.lyricTransition,
    introDelaySec:
      typeof raw.introDelaySec === 'number' && Number.isFinite(raw.introDelaySec)
        ? Math.round(clamp(raw.introDelaySec, 0, 10))
        : DEFAULT_STAGE_THEME.introDelaySec,
    introCardStyle: isValidIntroCardStyle(raw.introCardStyle)
      ? raw.introCardStyle
      : DEFAULT_STAGE_THEME.introCardStyle,
    showScoreOverlay:
      typeof raw.showScoreOverlay === 'boolean'
        ? raw.showScoreOverlay
        : DEFAULT_STAGE_THEME.showScoreOverlay,
  };
}

function loadLocalThemeSnapshot(): StageThemeConfig {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_STAGE_THEME };
  }
  try {
    const raw = window.localStorage.getItem(STAGE_THEME_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_STAGE_THEME };
    }
    return normalizeThemeConfig(JSON.parse(raw) as Partial<StageThemeConfig>);
  } catch {
    return { ...DEFAULT_STAGE_THEME };
  }
}

function persistThemeConfig(config: StageThemeConfig): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STAGE_THEME_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore restricted storage errors.
    }
  }
  void storageRepository.setSetting(DB_STAGE_THEME_KEY, config).catch(() => {});
}

function createBackgroundObjectUrl(blob: Blob): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  return URL.createObjectURL(blob);
}

function revokeBackgroundObjectUrl(url: string | null): void {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

function detectBackgroundKind(file: File): 'video' | 'image' | null {
  if (file.type.startsWith('video/')) {
    return 'video';
  }
  if (file.type.startsWith('image/')) {
    return 'image';
  }
  const lower = file.name.toLowerCase();
  if (/\.(mp4|webm|mov|m4v|ogv)$/.test(lower)) {
    return 'video';
  }
  if (/\.(png|jpe?g|webp|gif|avif)$/.test(lower)) {
    return 'image';
  }
  return null;
}

export interface ResolvedCustomBackground {
  url: string;
  kind: 'video' | 'image';
}

export interface ThemeStoreState extends StageThemeConfig {
  isHydrated: boolean;
  customBackgrounds: StageBackgroundMeta[];
  savedBackgrounds: StageBackgroundMeta[];
  customBackgroundUrl: string | null;
  customBackgroundKind: 'video' | 'image' | null;

  hydrate: () => Promise<void>;
  refreshSavedBackgrounds: () => Promise<StageBackgroundMeta[]>;
  resolveCustomBackgroundUrl: (id?: string) => Promise<ResolvedCustomBackground | null>;
  updateTheme: (patch: Partial<StageThemeConfig>) => void;
  applyThemePreset: (presetId: string) => StageThemeConfig | null;
  setOutlineStyle: (style: LyricOutlineStyle) => void;
  setIntroCardStyle: (style: IntroCardStyle) => void;
  setYouTubeBackground: (urlOrId: string) => Result<string>;
  clearYouTubeBackground: () => void;
  setRemoteBackground: (url: string, kind?: 'image' | 'video') => Result<string>;
  setIntroDelaySec: (sec: number) => void;
  setLyricTransition: (style: LyricTransitionStyle) => void;
  saveCustomBackground: (file: File) => Promise<StageBackgroundMeta>;
  selectCustomBackground: (id: string) => Promise<void>;
  deleteCustomBackground: (id: string) => Promise<void>;
  cycleBackgroundPreset: () => StageBackgroundPresetId;
  cycleThemePreset: () => StageThemeConfig;
  resetTheme: () => void;
}

const initialTheme = loadLocalThemeSnapshot();

function snapshotThemeConfig(state: ThemeStoreState): StageThemeConfig {
  return {
    ...(state.activePresetId ? { activePresetId: state.activePresetId } : {}),
    backgroundPreset: state.backgroundPreset,
    ...(state.customBackgroundId ? { customBackgroundId: state.customBackgroundId } : {}),
    ...(state.youtubeBackgroundVideoId
      ? { youtubeBackgroundVideoId: state.youtubeBackgroundVideoId }
      : {}),
    ...(state.remoteBackgroundUrl
      ? {
          remoteBackgroundUrl: state.remoteBackgroundUrl,
          remoteBackgroundKind: state.remoteBackgroundKind,
        }
      : {}),
    dimPercent: state.dimPercent,
    blurPx: state.blurPx,
    lyricFont: state.lyricFont,
    lyricFontScale: state.lyricFontScale,
    sweepColor: state.sweepColor,
    upcomingColor: state.upcomingColor,
    strokeWidthPx: state.strokeWidthPx,
    outlineStyle: state.outlineStyle,
    lyricLayout: state.lyricLayout,
    lyricTransition: state.lyricTransition,
    introDelaySec: state.introDelaySec,
    introCardStyle: state.introCardStyle,
    showScoreOverlay: state.showScoreOverlay,
  };
}

let resolvedCacheId: string | null = null;

/**
 * Resolve and cache an Object URL for a stored custom stage background ID,
 * revoking any stale Object URL when switching backgrounds.
 */
export async function resolveCustomBackgroundUrl(
  id?: string,
): Promise<ResolvedCustomBackground | null> {
  const targetId = id ?? useThemeStore.getState().customBackgroundId;
  if (!targetId) {
    return null;
  }

  const current = useThemeStore.getState();
  if (resolvedCacheId === targetId && current.customBackgroundUrl && current.customBackgroundKind) {
    return {
      url: current.customBackgroundUrl,
      kind: current.customBackgroundKind,
    };
  }

  const record = await storageRepository.getStageBackground(targetId);
  if (!record) {
    return null;
  }

  const url = createBackgroundObjectUrl(record.blob);
  if (!url) {
    return null;
  }

  revokeBackgroundObjectUrl(useThemeStore.getState().customBackgroundUrl);
  resolvedCacheId = targetId;
  useThemeStore.setState({
    customBackgroundUrl: url,
    customBackgroundKind: record.kind,
  });

  return { url, kind: record.kind };
}

export const useThemeStore = create<ThemeStoreState>((set, get) => ({
  ...initialTheme,
  isHydrated: false,
  customBackgrounds: [],
  savedBackgrounds: [],
  customBackgroundUrl: null,
  customBackgroundKind: null,

  resolveCustomBackgroundUrl: (id) => resolveCustomBackgroundUrl(id),

  refreshSavedBackgrounds: async () => {
    const list = await storageRepository.listStageBackgrounds();
    set({ customBackgrounds: list, savedBackgrounds: list });
    return list;
  },

  hydrate: async () => {
    try {
      const [storedConfig, customBackgrounds] = await Promise.all([
        storageRepository.getSetting<Partial<StageThemeConfig>>(DB_STAGE_THEME_KEY),
        storageRepository.listStageBackgrounds(),
      ]);

      const normalized = storedConfig
        ? normalizeThemeConfig(storedConfig)
        : loadLocalThemeSnapshot();
      let customBackgroundUrl: string | null = null;
      let customBackgroundKind: 'video' | 'image' | null = null;

      if (normalized.customBackgroundId) {
        const record = await storageRepository.getStageBackground(normalized.customBackgroundId);
        if (record) {
          customBackgroundUrl = createBackgroundObjectUrl(record.blob);
          customBackgroundKind = record.kind;
        } else if (normalized.backgroundPreset === 'custom-media') {
          normalized.backgroundPreset = DEFAULT_STAGE_THEME.backgroundPreset;
          delete normalized.customBackgroundId;
        }
      }

      revokeBackgroundObjectUrl(get().customBackgroundUrl);
      resolvedCacheId = customBackgroundUrl ? (normalized.customBackgroundId ?? null) : null;
      set({
        ...normalized,
        isHydrated: true,
        customBackgrounds,
        savedBackgrounds: customBackgrounds,
        customBackgroundUrl,
        customBackgroundKind,
      });
    } catch {
      set({ isHydrated: true });
    }
  },

  updateTheme: (patch) => {
    const current = snapshotThemeConfig(get());
    const merged = normalizeThemeConfig({
      ...current,
      ...patch,
      ...(patch.activePresetId === undefined && Object.keys(patch).length > 0
        ? { activePresetId: undefined }
        : {}),
    });
    persistThemeConfig(merged);
    set({
      ...merged,
      activePresetId: merged.activePresetId,
    });
  },

  applyThemePreset: (presetId) => {
    const preset = CURATED_THEME_PRESETS.find((item) => item.id === presetId);
    if (!preset) {
      return null;
    }
    const merged = normalizeThemeConfig({
      ...snapshotThemeConfig(get()),
      ...preset.config,
      activePresetId: preset.id,
    });
    persistThemeConfig(merged);
    set(merged);
    return merged;
  },

  setOutlineStyle: (style) => {
    if (!isValidOutlineStyle(style)) {
      return;
    }
    get().updateTheme({ outlineStyle: style });
  },

  setIntroCardStyle: (style) => {
    if (!isValidIntroCardStyle(style)) {
      return;
    }
    get().updateTheme({ introCardStyle: style });
  },

  setYouTubeBackground: (urlOrId) => {
    const videoId = extractYouTubeVideoId(urlOrId);
    if (!videoId) {
      return err(
        createAppError('VALIDATION_ERROR', 'Enter a valid YouTube video URL or 11-character ID.'),
      );
    }
    get().updateTheme({
      backgroundPreset: 'youtube-bg',
      youtubeBackgroundVideoId: videoId,
    });
    return ok(videoId);
  },

  clearYouTubeBackground: () => {
    const current = get();
    const nextConfig = normalizeThemeConfig({
      ...snapshotThemeConfig(current),
      backgroundPreset:
        current.backgroundPreset === 'youtube-bg'
          ? DEFAULT_STAGE_THEME.backgroundPreset
          : current.backgroundPreset,
      youtubeBackgroundVideoId: undefined,
    });
    persistThemeConfig(nextConfig);
    set({
      ...nextConfig,
      youtubeBackgroundVideoId: undefined,
    });
  },

  setRemoteBackground: (url, kind) => {
    const trimmed = url.trim();
    if (!trimmed) {
      return err(createAppError('VALIDATION_ERROR', 'Enter an image or video URL.'));
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return err(createAppError('VALIDATION_ERROR', 'Enter a valid http:// or https:// URL.'));
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return err(createAppError('VALIDATION_ERROR', 'URL must start with http:// or https://.'));
    }

    const ytVideoId = extractYouTubeVideoId(trimmed);
    if (ytVideoId) {
      return get().setYouTubeBackground(ytVideoId);
    }

    const resolvedKind = inferRemoteBackgroundKind(trimmed, kind);
    get().updateTheme({
      backgroundPreset: 'remote-url',
      remoteBackgroundUrl: parsed.toString(),
      remoteBackgroundKind: resolvedKind,
    });
    return ok(parsed.toString());
  },

  setIntroDelaySec: (sec) => {
    const clamped = Number.isFinite(sec)
      ? Math.round(clamp(sec, 0, 10))
      : DEFAULT_STAGE_THEME.introDelaySec;
    get().updateTheme({ introDelaySec: clamped });
  },

  setLyricTransition: (style) => {
    if (!isValidLyricTransition(style)) {
      return;
    }
    get().updateTheme({ lyricTransition: style });
  },

  saveCustomBackground: async (file) => {
    const kind = detectBackgroundKind(file);
    if (!kind) {
      throw new Error('Unsupported background file. Choose an MP4/WebM video or image file.');
    }

    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const mimeType = file.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg');
    const storableBlob =
      typeof file.slice === 'function' ? file.slice(0, file.size, mimeType) : file;

    const record: StageBackgroundRecord = {
      id,
      name: file.name,
      kind,
      blob: storableBlob,
      mimeType,
      sizeBytes: file.size,
      createdAt: Date.now(),
    };

    let customBackgrounds: StageBackgroundMeta[];
    try {
      await storageRepository.saveStageBackground(record);
      customBackgrounds = await storageRepository.listStageBackgrounds();
    } catch {
      customBackgrounds = [
        {
          id,
          name: record.name,
          kind: record.kind,
          mimeType: record.mimeType,
          sizeBytes: record.sizeBytes,
          createdAt: record.createdAt,
        },
        ...get().customBackgrounds,
      ];
    }

    revokeBackgroundObjectUrl(get().customBackgroundUrl);
    const nextUrl = createBackgroundObjectUrl(storableBlob);
    resolvedCacheId = nextUrl ? id : null;
    const nextConfig = normalizeThemeConfig({
      ...snapshotThemeConfig(get()),
      activePresetId: undefined,
      backgroundPreset: 'custom-media',
      customBackgroundId: id,
    });

    persistThemeConfig(nextConfig);
    set({
      ...nextConfig,
      activePresetId: undefined,
      customBackgrounds,
      savedBackgrounds: customBackgrounds,
      customBackgroundUrl: nextUrl,
      customBackgroundKind: kind,
    });

    const meta = customBackgrounds.find((item) => item.id === id);
    return (
      meta ?? {
        id,
        name: record.name,
        kind: record.kind,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        createdAt: record.createdAt,
      }
    );
  },

  selectCustomBackground: async (id) => {
    const record = await storageRepository.getStageBackground(id);
    if (!record) {
      return;
    }
    revokeBackgroundObjectUrl(get().customBackgroundUrl);
    const nextUrl = createBackgroundObjectUrl(record.blob);
    resolvedCacheId = nextUrl ? id : null;
    const nextConfig = normalizeThemeConfig({
      ...snapshotThemeConfig(get()),
      activePresetId: undefined,
      backgroundPreset: 'custom-media',
      customBackgroundId: id,
    });
    persistThemeConfig(nextConfig);
    set({
      ...nextConfig,
      activePresetId: undefined,
      customBackgroundUrl: nextUrl,
      customBackgroundKind: record.kind,
    });
  },

  deleteCustomBackground: async (id) => {
    await storageRepository.deleteStageBackground(id);
    const customBackgrounds = await storageRepository.listStageBackgrounds();
    const state = get();

    if (state.customBackgroundId === id) {
      revokeBackgroundObjectUrl(state.customBackgroundUrl);
      resolvedCacheId = null;
      const nextConfig = normalizeThemeConfig({
        ...snapshotThemeConfig(state),
        backgroundPreset:
          state.backgroundPreset === 'custom-media'
            ? DEFAULT_STAGE_THEME.backgroundPreset
            : state.backgroundPreset,
        customBackgroundId: undefined,
      });
      persistThemeConfig(nextConfig);
      set({
        ...nextConfig,
        customBackgrounds,
        savedBackgrounds: customBackgrounds,
        customBackgroundUrl: null,
        customBackgroundKind: null,
      });
      return;
    }

    set({ customBackgrounds, savedBackgrounds: customBackgrounds });
  },

  cycleBackgroundPreset: () => {
    const state = get();
    const choices: StageBackgroundPresetId[] = [...SCENIC_BACKGROUND_PRESETS];
    const currentIdx = choices.indexOf(state.backgroundPreset);
    const nextPreset = choices[(currentIdx + 1) % choices.length] ?? SCENIC_BACKGROUND_PRESETS[0];
    get().updateTheme({ backgroundPreset: nextPreset });
    return nextPreset;
  },

  cycleThemePreset: () => {
    const state = get();
    const currentIdx = CURATED_THEME_PRESETS.findIndex((p) => p.id === state.activePresetId);
    const nextPreset =
      CURATED_THEME_PRESETS[(currentIdx + 1) % CURATED_THEME_PRESETS.length] ??
      CURATED_THEME_PRESETS[0];
    return (
      get().applyThemePreset(nextPreset.id) ?? normalizeThemeConfig(snapshotThemeConfig(get()))
    );
  },

  resetTheme: () => {
    revokeBackgroundObjectUrl(get().customBackgroundUrl);
    resolvedCacheId = null;
    const resetConfig = { ...DEFAULT_STAGE_THEME };
    persistThemeConfig(resetConfig);
    set({
      ...resetConfig,
      activePresetId: undefined,
      youtubeBackgroundVideoId: undefined,
      remoteBackgroundUrl: undefined,
      remoteBackgroundKind: undefined,
      customBackgroundId: undefined,
      customBackgroundUrl: null,
      customBackgroundKind: null,
    });
  },
}));
