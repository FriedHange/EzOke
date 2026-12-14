export type ThemeMode = 'dark' | 'light';
export type StartupRolePreference = 'ask' | 'host' | 'join';

export interface AudioFxSettings {
  musicGain: number; // 0.0 - 1.5
  micEnabled: boolean;
  micGain: number; // 0.0 - 2.0
  reverbEnabled: boolean;
  reverbMix: number; // 0.0 - 1.0
}

export interface SessionSecurityConfig {
  requireHostApproval: boolean;
  maxSongsPerGuest: number;
  reserveCooldownSec: number;
  allowGuestRemoteControls: boolean;
}

export interface AppSettings {
  theme: ThemeMode;
  lyricFontScale: number; // Default 1.0
  preferKaraokeSearchSuffix: boolean;
  startupRolePreference?: StartupRolePreference;
  audioFx: AudioFxSettings;
  selfHostedCatalogUrl?: string;
  lanRelayUrl?: string;
  securityConfig: SessionSecurityConfig;
}
