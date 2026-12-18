import type { LyricsDocument, LyricsSource } from '@/types/lyrics';
import type { Result } from '@/types/result';

export interface LyricsQuery {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
}

export interface LyricsCandidate {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  isSynced: boolean;
  instrumental?: boolean;
  source: LyricsSource;
  document: LyricsDocument;
}

export interface LyricsStructuredQuery {
  title?: string;
  artist?: string;
  videoId?: string;
}

export interface LyricsProvider {
  readonly name: string;
  readonly source: LyricsSource;
  getExact(query: LyricsQuery): Promise<Result<LyricsDocument | null>>;
  search(
    query: string,
    durationSec?: number,
    structured?: LyricsStructuredQuery,
  ): Promise<Result<LyricsCandidate[]>>;
}
