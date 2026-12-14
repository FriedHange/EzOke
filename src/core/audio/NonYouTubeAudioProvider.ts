import type { Result } from '@/types/result';

export type UnifiedSearchTier = 1 | 2 | 3 | 4;

export interface NonYouTubeAudioCandidate {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs: number;
  audioUrl: string;
  providerName: string;
  lrcUrl?: string;
  rawLrc?: string;
  thumbnailUrl?: string;
}

export interface NonYouTubeAudioProvider {
  readonly name: string;
  isConfigured(): boolean;
  search(query: string, limit?: number): Promise<Result<NonYouTubeAudioCandidate[]>>;
}
