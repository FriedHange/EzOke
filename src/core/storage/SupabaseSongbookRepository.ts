import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getTrackYouTubeUrl, type MediaSourceType, type Track } from '@/types/track';

interface SongbookRow {
  id: string;
  song_code: string;
  title: string;
  artist: string;
  youtube_video_id: string | null;
  youtube_url: string | null;
  duration_ms: number;
  source_type: string;
  thumbnail_url: string | null;
  sync_offset_ms: number;
  is_favorite: boolean;
  verified_at: number | null;
  created_at: number;
  updated_at: number;
}

const VALID_SOURCE_TYPES = new Set<MediaSourceType>([
  'local-audio',
  'local-video',
  'local-midi-kar',
  'remote-audio',
  'youtube-pip',
  'youtube-video',
]);

function normalizeSourceType(raw: string): MediaSourceType {
  return VALID_SOURCE_TYPES.has(raw as MediaSourceType)
    ? (raw as MediaSourceType)
    : 'youtube-pip';
}

function rowToTrack(row: SongbookRow): Track {
  return {
    id: row.id,
    songCode: row.song_code,
    sourceType: normalizeSourceType(row.source_type),
    title: row.title,
    artist: row.artist,
    durationMs: Number.isFinite(row.duration_ms) ? row.duration_ms : 0,
    ...(row.thumbnail_url ? { thumbnailUrl: row.thumbnail_url } : {}),
    ...(row.youtube_video_id ? { youtubeVideoId: row.youtube_video_id } : {}),
    ...(row.youtube_url
      ? { youtubeUrl: row.youtube_url }
      : row.youtube_video_id
        ? { youtubeUrl: `https://www.youtube.com/watch?v=${row.youtube_video_id}` }
        : {}),
    syncOffsetMs: Number.isFinite(row.sync_offset_ms) ? row.sync_offset_ms : 0,
    isFavorite: Boolean(row.is_favorite),
    ...(row.verified_at !== null && Number.isFinite(row.verified_at)
      ? { verifiedAt: row.verified_at }
      : {}),
    catalogOrigin: 'user',
    createdAt: Number.isFinite(row.created_at) ? row.created_at : Date.now(),
  };
}

function trackToRow(track: Track): SongbookRow {
  const youtubeUrl = getTrackYouTubeUrl(track) ?? null;
  return {
    id: track.id,
    song_code: track.songCode,
    title: track.title,
    artist: track.artist,
    youtube_video_id: track.youtubeVideoId ?? null,
    youtube_url: youtubeUrl,
    duration_ms: Math.max(0, Math.round(track.durationMs || 0)),
    source_type: track.sourceType,
    thumbnail_url: track.thumbnailUrl ?? null,
    sync_offset_ms: Math.round(track.syncOffsetMs || 0),
    is_favorite: Boolean(track.isFavorite),
    verified_at: track.verifiedAt ?? null,
    created_at: Math.round(track.createdAt || Date.now()),
    updated_at: Date.now(),
  };
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) {
    return false;
  }
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    Boolean(error.message?.includes('songbook_songs'))
  );
}

export class SupabaseSongbookRepository {
  private client: SupabaseClient | null = null;
  private tableUnavailable = false;

  private getClient(): SupabaseClient | null {
    if (this.tableUnavailable || import.meta.env.MODE === 'test') {
      return null;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return null;
    }

    const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
    const key = (
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
      import.meta.env.VITE_SUPABASE_ANON_KEY ??
      ''
    ).trim();

    if (!url || !key) {
      return null;
    }

    if (!this.client) {
      this.client = createClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    }

    return this.client;
  }

  isConfigured(): boolean {
    return this.getClient() !== null;
  }

  async listSongs(limit = 5000): Promise<Track[]> {
    const client = this.getClient();
    if (!client) {
      return [];
    }

    try {
      const { data, error } = await client
        .from('songbook_songs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        if (isMissingTableError(error)) {
          this.tableUnavailable = true;
        }
        return [];
      }

      return Array.isArray(data) ? (data as SongbookRow[]).map(rowToTrack) : [];
    } catch {
      return [];
    }
  }

  async upsertSong(track: Track): Promise<boolean> {
    const client = this.getClient();
    if (!client) {
      return false;
    }

    try {
      const { error } = await client
        .from('songbook_songs')
        .upsert(trackToRow(track), { onConflict: 'id' });
      if (error) {
        if (isMissingTableError(error)) {
          this.tableUnavailable = true;
        }
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  async deleteSong(id: string): Promise<boolean> {
    const client = this.getClient();
    if (!client) {
      return false;
    }

    try {
      const { error } = await client.from('songbook_songs').delete().eq('id', id);
      if (error) {
        if (isMissingTableError(error)) {
          this.tableUnavailable = true;
        }
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }
}

export const supabaseSongbookRepository = new SupabaseSongbookRepository();
