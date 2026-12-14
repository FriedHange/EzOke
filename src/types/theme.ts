export type StageBackgroundPresetId =
  | 'tropical-beach'
  | 'manila-neon'
  | 'classic-90s-blue'
  | 'retro-vhs'
  | 'minimal-dark'
  | 'boracay-waves'
  | 'ktv-spotlight'
  | 'starlight-concert'
  | 'sakura-dusk'
  | 'aurora-drift'
  | 'nostalgia-meadow'
  | 'retro-mtv-stage'
  | 'custom-media'
  | 'youtube-bg'
  | 'remote-url';

export type LyricFontPreset =
  | 'classic-bold'
  | 'modern-sans'
  | 'neon-rounded'
  | 'high-contrast';

export type LyricSweepColor = 'gold' | 'orange' | 'cyan' | 'magenta' | 'lime';

export type LyricUpcomingColor = 'chalk' | 'silver' | 'ice' | 'cream';

export type LyricLayoutMode =
  | 'bottom-third'
  | 'center-stage'
  | 'top-stage'
  | 'dual-split'
  | 'teleprompter';

export type LyricOutlineStyle = 'dark-outline' | 'nostalgia-halo';

export type IntroCardStyle = 'modern' | 'nostalgia';

export type LyricTransitionStyle =
  | 'slide-up'
  | 'fade'
  | 'pop-scale'
  | 'blur-focus'
  | 'karaoke-flip'
  | 'instant';

export interface StageThemeConfig {
  activePresetId?: string;
  backgroundPreset: StageBackgroundPresetId;
  customBackgroundId?: string;
  youtubeBackgroundVideoId?: string;
  remoteBackgroundUrl?: string;
  remoteBackgroundKind?: 'image' | 'video';
  dimPercent: number; // 0 - 80
  blurPx: number; // 0 - 16
  lyricFont: LyricFontPreset;
  lyricFontScale: number; // 0.75 - 1.5
  sweepColor: LyricSweepColor;
  upcomingColor: LyricUpcomingColor;
  strokeWidthPx: number; // 0 | 2 | 3 | 4
  outlineStyle: LyricOutlineStyle;
  lyricLayout: LyricLayoutMode;
  lyricTransition: LyricTransitionStyle;
  introDelaySec: number; // 0 - 10
  introCardStyle: IntroCardStyle;
  showScoreOverlay: boolean;
}
