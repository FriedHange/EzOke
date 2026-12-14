import { beforeEach, describe, expect, it } from 'vitest';
import { storageRepository } from '@/core/storage/StorageRepository';
import {
  CURATED_THEME_PRESETS,
  SCENIC_BACKGROUND_PRESETS,
  useThemeStore,
} from '@/core/theme/themeStore';

describe('themeStore curated presets & 12 scenic backgrounds', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await storageRepository.clearAllData();
    useThemeStore.getState().resetTheme();
  });

  it('defines 8 curated presets with Nostalgia first and applies all Nostalgia tokens cleanly', () => {
    expect(CURATED_THEME_PRESETS).toHaveLength(8);
    expect(CURATED_THEME_PRESETS[0]?.id).toBe('nostalgia');
    expect(CURATED_THEME_PRESETS[0]?.label).toBe('Nostalgia');

    const applied = useThemeStore.getState().applyThemePreset('nostalgia');
    expect(applied).not.toBeNull();

    const state = useThemeStore.getState();
    expect(state.activePresetId).toBe('nostalgia');
    expect(state.backgroundPreset).toBe('nostalgia-meadow');
    expect(state.sweepColor).toBe('orange');
    expect(state.outlineStyle).toBe('nostalgia-halo');
    expect(state.upcomingColor).toBe('chalk');
    expect(state.lyricFont).toBe('classic-bold');
    expect(state.strokeWidthPx).toBe(4);
    expect(state.lyricLayout).toBe('bottom-third');
    expect(state.lyricTransition).toBe('instant');
    expect(state.introCardStyle).toBe('nostalgia');
    expect(state.dimPercent).toBe(15);
    expect(state.blurPx).toBe(0);
  });

  it('updates outlineStyle, introCardStyle, and cycles through all 12 scenic background presets', () => {
    useThemeStore.getState().setOutlineStyle('nostalgia-halo');
    useThemeStore.getState().setIntroCardStyle('nostalgia');
    expect(useThemeStore.getState().outlineStyle).toBe('nostalgia-halo');
    expect(useThemeStore.getState().introCardStyle).toBe('nostalgia');

    expect(SCENIC_BACKGROUND_PRESETS).toHaveLength(12);
    const visited = new Set<string>();
    for (let i = 0; i < SCENIC_BACKGROUND_PRESETS.length; i += 1) {
      visited.add(useThemeStore.getState().cycleBackgroundPreset());
    }
    expect(visited.size).toBe(12);
    expect(visited.has('nostalgia-meadow')).toBe(true);
    expect(visited.has('retro-mtv-stage')).toBe(true);
  });
});
