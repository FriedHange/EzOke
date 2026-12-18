import { create } from 'zustand';
import { useToastStore } from '@/components/toastStore';
import { playbackController } from '@/core/adapters/PlaybackController';
import { storageRepository, type StorageStats } from '@/core/storage/StorageRepository';
import { useLibraryStore } from '@/store/libraryStore';
import { usePlayerStore } from '@/store/playerStore';
import { useQueueStore } from '@/store/queueStore';
import { isOnlineLyricsSource } from '@/types/lyrics';
import type {
  AppSettings,
  AudioFxSettings,
  SessionSecurityConfig,
  StartupRolePreference,
  ThemeMode,
} from '@/types/settings';

const SETTINGS_STORAGE_KEY = 'karaokeflow:settings:v1';
const DB_SETTINGS_KEY = 'appSettings';
const MIN_LYRIC_FONT_SCALE = 0.75;
const MAX_LYRIC_FONT_SCALE = 1.75;

const THEME_COLOR_HEX: Record<ThemeMode, string> = {
  dark: '#161920',
  light: '#EFEFE9',
};

const DEFAULT_AUDIO_FX: AudioFxSettings = {
  musicGain: 1.0,
  micEnabled: false,
  micGain: 1.0,
  reverbEnabled: false,
  reverbMix: 0.2,
};

export const DEFAULT_SECURITY_CONFIG: SessionSecurityConfig = {
  requireHostApproval: false,
  maxSongsPerGuest: 3,
  reserveCooldownSec: 5,
  allowGuestRemoteControls: false,
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  lyricFontScale: 1.0,
  preferKaraokeSearchSuffix: true,
  startupRolePreference: 'ask',
  audioFx: DEFAULT_AUDIO_FX,
  securityConfig: DEFAULT_SECURITY_CONFIG,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampFontScale(scale: number): number {
  if (!Number.isFinite(scale)) {
    return DEFAULT_SETTINGS.lyricFontScale;
  }
  return Math.round(clamp(scale, MIN_LYRIC_FONT_SCALE, MAX_LYRIC_FONT_SCALE) * 100) / 100;
}

function normalizeSecurityConfig(
  raw?: Partial<SessionSecurityConfig> | null,
): SessionSecurityConfig {
  return {
    requireHostApproval:
      typeof raw?.requireHostApproval === 'boolean'
        ? raw.requireHostApproval
        : DEFAULT_SECURITY_CONFIG.requireHostApproval,
    maxSongsPerGuest:
      typeof raw?.maxSongsPerGuest === 'number' && Number.isFinite(raw.maxSongsPerGuest)
        ? Math.round(clamp(raw.maxSongsPerGuest, 1, 10))
        : DEFAULT_SECURITY_CONFIG.maxSongsPerGuest,
    reserveCooldownSec:
      typeof raw?.reserveCooldownSec === 'number' && Number.isFinite(raw.reserveCooldownSec)
        ? Math.round(clamp(raw.reserveCooldownSec, 0, 60))
        : DEFAULT_SECURITY_CONFIG.reserveCooldownSec,
    allowGuestRemoteControls:
      typeof raw?.allowGuestRemoteControls === 'boolean'
        ? raw.allowGuestRemoteControls
        : DEFAULT_SECURITY_CONFIG.allowGuestRemoteControls,
  };
}

function normalizeStartupRolePreference(raw: unknown): StartupRolePreference {
  if (raw === 'host' || raw === 'join') {
    return raw;
  }
  return 'ask';
}

function normalizeSettings(raw?: Partial<AppSettings> | null): AppSettings {
  if (!raw) {
    return {
      ...DEFAULT_SETTINGS,
      audioFx: { ...DEFAULT_AUDIO_FX },
      securityConfig: { ...DEFAULT_SECURITY_CONFIG },
    };
  }
  const theme: ThemeMode = raw.theme === 'light' ? 'light' : 'dark';
  const lyricFontScale =
    typeof raw.lyricFontScale === 'number'
      ? clampFontScale(raw.lyricFontScale)
      : DEFAULT_SETTINGS.lyricFontScale;
  const preferKaraokeSearchSuffix =
    typeof raw.preferKaraokeSearchSuffix === 'boolean'
      ? raw.preferKaraokeSearchSuffix
      : DEFAULT_SETTINGS.preferKaraokeSearchSuffix;
  const startupRolePreference = normalizeStartupRolePreference(raw.startupRolePreference);

  return {
    theme,
    lyricFontScale,
    preferKaraokeSearchSuffix,
    startupRolePreference,
    audioFx: {
      ...DEFAULT_AUDIO_FX,
      ...(raw.audioFx ?? {}),
      micEnabled: false,
    },
    ...(typeof raw.selfHostedCatalogUrl === 'string' && raw.selfHostedCatalogUrl.trim()
      ? { selfHostedCatalogUrl: raw.selfHostedCatalogUrl.trim() }
      : {}),
    ...(typeof raw.lanRelayUrl === 'string' && raw.lanRelayUrl.trim()
      ? { lanRelayUrl: raw.lanRelayUrl.trim() }
      : {}),
    securityConfig: normalizeSecurityConfig(raw.securityConfig),
  };
}

export function syncThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') {
    return;
  }

  document.documentElement.setAttribute('data-theme', theme);
  const color = THEME_COLOR_HEX[theme];

  let activeMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"][data-kf-theme]',
  );
  if (!activeMeta) {
    activeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  }
  if (!activeMeta) {
    activeMeta = document.createElement('meta');
    activeMeta.name = 'theme-color';
    activeMeta.setAttribute('data-kf-theme', 'true');
    const firstThemeMeta = document.querySelector('meta[name="theme-color"]');
    if (firstThemeMeta && firstThemeMeta.parentNode) {
      firstThemeMeta.parentNode.insertBefore(activeMeta, firstThemeMeta);
    } else {
      document.head.appendChild(activeMeta);
    }
  }

  activeMeta.content = color;
}

function loadPersistedSettings(): AppSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_SETTINGS;
  }

  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_SETTINGS;
    }
    return normalizeSettings(JSON.parse(raw) as Partial<AppSettings>);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function persistSettingsToLocalStorage(settings: AppSettings): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

function persistSettings(settings: AppSettings): void {
  persistSettingsToLocalStorage(settings);
  void storageRepository.setSetting(DB_SETTINGS_KEY, settings).catch(() => {
    // Ignore IndexedDB persistence errors in restricted environments
  });
}

export interface SettingsStoreState extends AppSettings {
  startupRolePreference: StartupRolePreference;
  isHydrated: boolean;
  audioFxError: string | null;
  storageStats: StorageStats | null;
  hydrate: () => Promise<void>;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => ThemeMode;
  setLyricFontScale: (scale: number) => void;
  setPreferKaraokeSearchSuffix: (prefer: boolean) => void;
  setStartupRolePreference: (pref: StartupRolePreference) => void;
  setSelfHostedCatalogUrl: (url?: string) => void;
  setLanRelayUrl: (url?: string) => void;
  updateSecurityConfig: (patch: Partial<SessionSecurityConfig>) => void;
  updateAudioFx: (partial: Partial<AudioFxSettings>) => Promise<void>;
  clearAudioFxError: () => void;
  getStorageStats: () => Promise<StorageStats>;
  clearCachedLyrics: () => Promise<number>;
  clearAllData: () => Promise<void>;
  resetSettings: () => void;
}

const initialSettings = loadPersistedSettings();
syncThemeToDocument(initialSettings.theme);

function snapshotSettings(state: SettingsStoreState): AppSettings {
  return {
    theme: state.theme,
    lyricFontScale: state.lyricFontScale,
    preferKaraokeSearchSuffix: state.preferKaraokeSearchSuffix,
    startupRolePreference: state.startupRolePreference,
    audioFx: state.audioFx,
    ...(state.selfHostedCatalogUrl ? { selfHostedCatalogUrl: state.selfHostedCatalogUrl } : {}),
    ...(state.lanRelayUrl ? { lanRelayUrl: state.lanRelayUrl } : {}),
    securityConfig: state.securityConfig,
  };
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  ...initialSettings,
  startupRolePreference: initialSettings.startupRolePreference ?? 'ask',
  isHydrated: false,
  audioFxError: null,
  storageStats: null,

  hydrate: async () => {
    try {
      const stored = await storageRepository.getSetting<Partial<AppSettings>>(DB_SETTINGS_KEY);
      if (stored) {
        const normalized = normalizeSettings(stored);
        syncThemeToDocument(normalized.theme);
        persistSettingsToLocalStorage(normalized);
        set({
          ...normalized,
          startupRolePreference: normalized.startupRolePreference ?? 'ask',
          isHydrated: true,
        });
        void playbackController.applyAudioFx(normalized.audioFx).catch(() => {});
        return;
      }
      set({ isHydrated: true });
      void playbackController.applyAudioFx(get().audioFx).catch(() => {});
    } catch {
      set({ isHydrated: true });
    }
  },

  setTheme: (theme) => {
    syncThemeToDocument(theme);
    set((state) => {
      const next: AppSettings = { ...snapshotSettings(state), theme };
      persistSettings(next);
      return { theme };
    });
  },

  toggleTheme: () => {
    const nextTheme: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(nextTheme);
    return nextTheme;
  },

  setLyricFontScale: (scale) => {
    const clamped = clampFontScale(scale);
    set((state) => {
      const next: AppSettings = { ...snapshotSettings(state), lyricFontScale: clamped };
      persistSettings(next);
      return { lyricFontScale: clamped };
    });
  },

  setPreferKaraokeSearchSuffix: (prefer) => {
    set((state) => {
      const next: AppSettings = {
        ...snapshotSettings(state),
        preferKaraokeSearchSuffix: prefer,
      };
      persistSettings(next);
      return { preferKaraokeSearchSuffix: prefer };
    });
  },

  setStartupRolePreference: (pref) => {
    const normalized = normalizeStartupRolePreference(pref);
    set((state) => {
      const next: AppSettings = {
        ...snapshotSettings(state),
        startupRolePreference: normalized,
      };
      persistSettings(next);
      return { startupRolePreference: normalized };
    });
  },

  setSelfHostedCatalogUrl: (url) => {
    const clean = url?.trim() || undefined;
    set((state) => {
      const base = snapshotSettings(state);
      const next: AppSettings = clean
        ? { ...base, selfHostedCatalogUrl: clean }
        : {
            theme: base.theme,
            lyricFontScale: base.lyricFontScale,
            preferKaraokeSearchSuffix: base.preferKaraokeSearchSuffix,
            audioFx: base.audioFx,
            ...(base.lanRelayUrl ? { lanRelayUrl: base.lanRelayUrl } : {}),
            securityConfig: base.securityConfig,
          };
      persistSettings(next);
      return { selfHostedCatalogUrl: clean };
    });
  },

  setLanRelayUrl: (url) => {
    const clean = url?.trim() || undefined;
    set((state) => {
      const base = snapshotSettings(state);
      const next: AppSettings = clean
        ? { ...base, lanRelayUrl: clean }
        : {
            theme: base.theme,
            lyricFontScale: base.lyricFontScale,
            preferKaraokeSearchSuffix: base.preferKaraokeSearchSuffix,
            audioFx: base.audioFx,
            ...(base.selfHostedCatalogUrl
              ? { selfHostedCatalogUrl: base.selfHostedCatalogUrl }
              : {}),
            securityConfig: base.securityConfig,
          };
      persistSettings(next);
      return { lanRelayUrl: clean };
    });
  },

  updateSecurityConfig: (patch) => {
    set((state) => {
      const securityConfig = normalizeSecurityConfig({ ...state.securityConfig, ...patch });
      const next: AppSettings = { ...snapshotSettings(state), securityConfig };
      persistSettings(next);
      return { securityConfig };
    });
  },

  updateAudioFx: async (partial) => {
    const currentState = get();
    const nextAudioFx: AudioFxSettings = {
      ...currentState.audioFx,
      ...partial,
    };
    const nextSettings: AppSettings = {
      ...snapshotSettings(currentState),
      audioFx: nextAudioFx,
    };

    set({ audioFx: nextAudioFx, audioFxError: null });
    persistSettings(nextSettings);

    try {
      await playbackController.applyAudioFx(nextAudioFx);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to apply audio effects settings.';
      const revertedAudioFx: AudioFxSettings = {
        ...nextAudioFx,
        micEnabled: partial.micEnabled ? false : nextAudioFx.micEnabled,
      };
      const revertedSettings: AppSettings = {
        ...snapshotSettings(get()),
        audioFx: revertedAudioFx,
      };

      set({ audioFx: revertedAudioFx, audioFxError: message });
      persistSettings(revertedSettings);

      useToastStore.getState().showToast({
        title: partial.micEnabled ? 'Microphone monitoring unavailable' : 'Audio FX error',
        description: message,
        variant: 'error',
        durationMs: 5000,
      });
    }
  },

  clearAudioFxError: () => {
    set({ audioFxError: null });
  },

  getStorageStats: async () => {
    const stats = await storageRepository.getStorageStats();
    set({ storageStats: stats });
    return stats;
  },

  clearCachedLyrics: async () => {
    const deletedCount = await storageRepository.clearCachedLyrics();
    const playerState = usePlayerStore.getState();
    const activeDoc = playerState.lyricsDoc;

    if (activeDoc && isOnlineLyricsSource(activeDoc.source)) {
      playerState.setLyricsDoc(null);
    }

    await useLibraryStore.getState().hydrate();
    const stats = await storageRepository.getStorageStats();
    set({ storageStats: stats });
    return deletedCount;
  },

  clearAllData: async () => {
    useQueueStore.getState().clear();
    usePlayerStore.getState().reset();
    await storageRepository.clearAllData();
    await storageRepository.setSetting('starterCatalogSeeded', true);
    await useLibraryStore.getState().hydrate({ seedStarterIfEmpty: false });
    get().resetSettings();
    const stats = await storageRepository.getStorageStats();
    set({ storageStats: stats });
  },

  resetSettings: () => {
    const freshAudioFx = { ...DEFAULT_AUDIO_FX };
    const freshSecurity = { ...DEFAULT_SECURITY_CONFIG };
    const freshSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      startupRolePreference: 'ask',
      audioFx: freshAudioFx,
      securityConfig: freshSecurity,
    };
    syncThemeToDocument(freshSettings.theme);
    persistSettings(freshSettings);
    set({
      ...freshSettings,
      startupRolePreference: 'ask',
      selfHostedCatalogUrl: undefined,
      lanRelayUrl: undefined,
      audioFxError: null,
    });
    void playbackController.applyAudioFx(freshAudioFx).catch(() => {});
  },
}));
