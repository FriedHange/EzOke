import Dexie, { type EntityTable } from 'dexie';
import type { LyricsDocument } from '@/types/lyrics';
import type { Track } from '@/types/track';

export interface MediaBlobRecord {
  trackId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes?: number;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

export interface StageBackgroundRecord {
  id: string;
  name: string;
  kind: 'video' | 'image';
  blob: Blob;
  mimeType: string;
  sizeBytes?: number;
  createdAt: number;
}

export type StageBackgroundMeta = Omit<StageBackgroundRecord, 'blob'>;

export class KaraokeFlowDB extends Dexie {
  tracks!: EntityTable<Track, 'id'>;
  mediaBlobs!: EntityTable<MediaBlobRecord, 'trackId'>;
  lyrics!: EntityTable<LyricsDocument, 'id'>;
  settings!: EntityTable<SettingRecord, 'key'>;
  stageBackgrounds!: EntityTable<StageBackgroundRecord, 'id'>;

  constructor(name = 'KaraokeFlowDB') {
    super(name);

    this.version(1).stores({
      tracks: 'id, sourceType, title, artist, isFavorite, lastPlayedAt, createdAt',
      mediaBlobs: 'trackId',
      lyrics: 'id, trackId, title, artist, updatedAt',
      settings: 'key',
    });

    this.version(2)
      .stores({
        tracks: 'id, songCode, sourceType, title, artist, isFavorite, lastPlayedAt, createdAt',
        mediaBlobs: 'trackId',
        lyrics: 'id, trackId, title, artist, updatedAt',
        settings: 'key',
        stageBackgrounds: 'id, createdAt',
      })
      .upgrade(async (tx) => {
        const tracksTable = tx.table<Omit<Track, 'sourceType'> & { sourceType: string }>('tracks');
        const allTracks = await tracksTable.toArray();
        allTracks.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));

        const usedCodes = new Set<number>();
        for (const t of allTracks) {
          if (typeof t.songCode === 'string' && /^\d{5}$/.test(t.songCode)) {
            usedCodes.add(Number(t.songCode));
          }
        }

        let nextCode = 10001;
        for (const t of allTracks) {
          const patch: Partial<Track> = {};
          if (t.sourceType === 'youtube') {
            patch.sourceType = 'youtube-video';
          }
          if (!t.songCode || !/^\d{5}$/.test(t.songCode)) {
            while (usedCodes.has(nextCode)) {
              nextCode += 1;
            }
            patch.songCode = String(nextCode).padStart(5, '0');
            usedCodes.add(nextCode);
            nextCode += 1;
          }
          if (Object.keys(patch).length > 0) {
            await tracksTable.update(t.id, patch);
          }
        }
      });
  }
}

export const db = new KaraokeFlowDB();
