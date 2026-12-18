import { isOnlineLyricsSource, type LyricsDocument } from '@/types/lyrics';
import { getTrackYouTubeUrl, type Track } from '@/types/track';
import {
  db,
  type KaraokeFlowDB,
  type StageBackgroundMeta,
  type StageBackgroundRecord,
} from './db';

const FIRST_SONG_CODE = 10001;

export interface StorageStats {
  trackCount: number;
  lyricsCount: number;
  cachedLyricsCount: number;
  mediaBlobCount: number;
  mediaBytesEstimate: number;
}

export interface StorageRepository {
  listTracks(): Promise<Track[]>;
  saveTrack(track: Track): Promise<void>;
  bulkPutTracks(tracks: Track[]): Promise<void>;
  saveTrackWithMedia(
    track: Track,
    blob: Blob,
    mimeType: string,
    lyrics?: LyricsDocument,
  ): Promise<void>;
  getTrack(id: string): Promise<Track | undefined>;
  getTrackBySongCode(songCode: string): Promise<Track | undefined>;
  getNextSongCode(): Promise<string>;
  getMediaBlob(trackId: string): Promise<Blob | null>;
  saveGuideVocalBlob(trackId: string, blob: Blob, mimeType: string): Promise<string>;
  getGuideVocalBlob(trackIdOrKey: string): Promise<Blob | null>;
  updateTrack(id: string, patch: Partial<Track>): Promise<void>;
  deleteTrack(id: string): Promise<void>;
  saveLyrics(doc: LyricsDocument): Promise<void>;
  getLyricsByTrackId(trackId: string): Promise<LyricsDocument | undefined>;
  getLyrics(id: string): Promise<LyricsDocument | undefined>;
  saveStageBackground(record: StageBackgroundRecord): Promise<void>;
  getStageBackground(id: string): Promise<StageBackgroundRecord | undefined>;
  listStageBackgrounds(): Promise<StageBackgroundMeta[]>;
  deleteStageBackground(id: string): Promise<void>;
  getSetting<T>(key: string): Promise<T | undefined>;
  setSetting<T>(key: string, value: T): Promise<void>;
  getStorageStats(): Promise<StorageStats>;
  clearCachedLyrics(): Promise<number>;
  clearAllData(): Promise<void>;
}

function guideVocalKeyForTrack(trackId: string): string {
  return `${trackId}:guide-vocal`;
}

export class DexieStorageRepository implements StorageRepository {
  private readonly database: KaraokeFlowDB;

  constructor(database: KaraokeFlowDB = db) {
    this.database = database;
  }

  async listTracks(): Promise<Track[]> {
    // Never join or read mediaBlobs when listing library tracks.
    return this.database.tracks.orderBy('createdAt').reverse().toArray();
  }

  async getTrackBySongCode(songCode: string): Promise<Track | undefined> {
    const normalized = songCode.trim();
    if (!normalized) {
      return undefined;
    }
    return this.database.tracks.where('songCode').equals(normalized).first();
  }

  async getNextSongCode(): Promise<string> {
    const usedCodes = new Set<number>();
    await this.database.tracks.each((track) => {
      if (typeof track.songCode === 'string' && /^\d{5,}$/.test(track.songCode)) {
        usedCodes.add(Number(track.songCode));
      }
    });

    let candidate = FIRST_SONG_CODE;
    while (usedCodes.has(candidate)) {
      candidate += 1;
    }
    return String(candidate).padStart(5, '0');
  }

  async saveTrack(track: Track): Promise<void> {
    const songCode = track.songCode?.trim() ? track.songCode : await this.getNextSongCode();
    const youtubeUrl = getTrackYouTubeUrl(track);
    await this.database.tracks.put({
      ...track,
      songCode,
      ...(youtubeUrl ? { youtubeUrl } : {}),
    });
  }

  async bulkPutTracks(tracks: Track[]): Promise<void> {
    if (tracks.length === 0) {
      return;
    }
    const normalized = tracks.map((track) => {
      const youtubeUrl = getTrackYouTubeUrl(track);
      return youtubeUrl ? { ...track, youtubeUrl } : track;
    });
    await this.database.transaction('rw', this.database.tracks, async () => {
      await this.database.tracks.bulkPut(normalized);
    });
  }

  async saveTrackWithMedia(
    track: Track,
    blob: Blob,
    mimeType: string,
    lyrics?: LyricsDocument,
  ): Promise<void> {
    const songCode = track.songCode?.trim() ? track.songCode : await this.getNextSongCode();

    await this.database.transaction(
      'rw',
      this.database.tracks,
      this.database.mediaBlobs,
      this.database.lyrics,
      async () => {
        if (lyrics) {
          const lyricsToSave: LyricsDocument = {
            ...lyrics,
            trackId: lyrics.trackId ?? track.id,
          };
          const trackToSave: Track = {
            ...track,
            songCode,
            hasBlobInDb: true,
            lyricsId: lyricsToSave.id,
          };
          await this.database.lyrics.put(lyricsToSave);
          await this.database.tracks.put(trackToSave);
        } else {
          await this.database.tracks.put({
            ...track,
            songCode,
            hasBlobInDb: true,
          });
        }

        await this.database.mediaBlobs.put({
          trackId: track.id,
          blob,
          mimeType,
          sizeBytes: blob.size,
        });
      },
    );
  }

  async getTrack(id: string): Promise<Track | undefined> {
    return this.database.tracks.get(id);
  }

  async getMediaBlob(trackId: string): Promise<Blob | null> {
    const record = await this.database.mediaBlobs.get(trackId);
    return record?.blob ?? null;
  }

  async saveGuideVocalBlob(trackId: string, blob: Blob, mimeType: string): Promise<string> {
    const key = guideVocalKeyForTrack(trackId);
    await this.database.transaction('rw', this.database.mediaBlobs, this.database.tracks, async () => {
      await this.database.mediaBlobs.put({
        trackId: key,
        blob,
        mimeType,
        sizeBytes: blob.size,
      });
      await this.database.tracks.update(trackId, { guideVocalBlobKey: key });
    });
    return key;
  }

  async getGuideVocalBlob(trackIdOrKey: string): Promise<Blob | null> {
    if (!trackIdOrKey) {
      return null;
    }

    const direct = await this.database.mediaBlobs.get(trackIdOrKey);
    if (direct?.blob) {
      return direct.blob;
    }

    if (!trackIdOrKey.endsWith(':guide-vocal')) {
      const track = await this.database.tracks.get(trackIdOrKey);
      const fallbackKey = track?.guideVocalBlobKey ?? guideVocalKeyForTrack(trackIdOrKey);
      const record = await this.database.mediaBlobs.get(fallbackKey);
      return record?.blob ?? null;
    }

    return null;
  }

  async updateTrack(id: string, patch: Partial<Track>): Promise<void> {
    await this.database.tracks.update(id, patch);
  }

  async deleteTrack(id: string): Promise<void> {
    await this.database.transaction(
      'rw',
      this.database.tracks,
      this.database.mediaBlobs,
      this.database.lyrics,
      async () => {
        const existing = await this.database.tracks.get(id);
        await this.database.tracks.delete(id);
        await this.database.mediaBlobs.delete(id);
        await this.database.mediaBlobs.delete(guideVocalKeyForTrack(id));
        if (existing?.guideVocalBlobKey) {
          await this.database.mediaBlobs.delete(existing.guideVocalBlobKey);
        }
        await this.database.lyrics.where('trackId').equals(id).delete();

        if (existing?.lyricsId) {
          const remainingRefCount = await this.database.tracks
            .filter((track) => track.lyricsId === existing.lyricsId)
            .count();
          if (remainingRefCount === 0) {
            await this.database.lyrics.delete(existing.lyricsId);
          }
        }
      },
    );
  }

  async saveLyrics(doc: LyricsDocument): Promise<void> {
    await this.database.transaction('rw', this.database.lyrics, this.database.tracks, async () => {
      if (doc.trackId) {
        const existingForTrack = await this.database.lyrics
          .where('trackId')
          .equals(doc.trackId)
          .toArray();
        const staleIds = existingForTrack
          .filter((entry) => entry.id !== doc.id)
          .map((entry) => entry.id);
        if (staleIds.length > 0) {
          await this.database.lyrics.bulkDelete(staleIds);
        }
      }
      await this.database.lyrics.put(doc);
      if (doc.trackId) {
        await this.database.tracks.update(doc.trackId, { lyricsId: doc.id });
      }
    });
  }

  async getLyricsByTrackId(trackId: string): Promise<LyricsDocument | undefined> {
    const byTrackId = await this.database.lyrics.where('trackId').equals(trackId).first();
    if (byTrackId) {
      return byTrackId;
    }

    const track = await this.database.tracks.get(trackId);
    if (track?.lyricsId) {
      const byLyricsId = await this.database.lyrics.get(track.lyricsId);
      if (byLyricsId) {
        return byLyricsId;
      }
    }

    return this.database.lyrics.get(trackId);
  }

  async getLyrics(id: string): Promise<LyricsDocument | undefined> {
    return this.database.lyrics.get(id);
  }

  async saveStageBackground(record: StageBackgroundRecord): Promise<void> {
    await this.database.stageBackgrounds.put({
      ...record,
      sizeBytes: record.sizeBytes ?? record.blob.size,
    });
  }

  async getStageBackground(id: string): Promise<StageBackgroundRecord | undefined> {
    return this.database.stageBackgrounds.get(id);
  }

  async listStageBackgrounds(): Promise<StageBackgroundMeta[]> {
    const items: StageBackgroundMeta[] = [];
    await this.database.stageBackgrounds
      .orderBy('createdAt')
      .reverse()
      .each((record) => {
        items.push({
          id: record.id,
          name: record.name,
          kind: record.kind,
          mimeType: record.mimeType,
          sizeBytes: record.sizeBytes,
          createdAt: record.createdAt,
        });
      });
    return items;
  }

  async deleteStageBackground(id: string): Promise<void> {
    await this.database.stageBackgrounds.delete(id);
  }

  async getSetting<T>(key: string): Promise<T | undefined> {
    const record = await this.database.settings.get(key);
    return record ? (record.value as T) : undefined;
  }

  async setSetting<T>(key: string, value: T): Promise<void> {
    await this.database.settings.put({ key, value });
  }

  async getStorageStats(): Promise<StorageStats> {
    const [trackCount, lyricsCount, cachedLyricsCount] = await Promise.all([
      this.database.tracks.count(),
      this.database.lyrics.count(),
      this.database.lyrics
        .filter((doc) => isOnlineLyricsSource(doc.source))
        .count(),
    ]);

    let mediaBlobCount = 0;
    let mediaBytesEstimate = 0;
    await this.database.mediaBlobs.each((record) => {
      mediaBlobCount += 1;
      const blobSize =
        typeof record.sizeBytes === 'number'
          ? record.sizeBytes
          : typeof record.blob?.size === 'number'
            ? record.blob.size
            : 0;
      mediaBytesEstimate += blobSize;
    });

    await this.database.stageBackgrounds.each((record) => {
      const bgSize =
        typeof record.sizeBytes === 'number'
          ? record.sizeBytes
          : typeof record.blob?.size === 'number'
            ? record.blob.size
            : 0;
      mediaBytesEstimate += bgSize;
    });

    return {
      trackCount,
      lyricsCount,
      cachedLyricsCount,
      mediaBlobCount,
      mediaBytesEstimate,
    };
  }

  async clearCachedLyrics(): Promise<number> {
    return this.database.transaction('rw', this.database.lyrics, this.database.tracks, async () => {
      const cachedDocs = await this.database.lyrics
        .filter((doc) => isOnlineLyricsSource(doc.source))
        .toArray();

      if (cachedDocs.length === 0) {
        return 0;
      }

      const deletedIds = new Set(cachedDocs.map((doc) => doc.id));
      await this.database.lyrics.bulkDelete([...deletedIds]);

      await this.database.tracks
        .filter((track) => Boolean(track.lyricsId && deletedIds.has(track.lyricsId)))
        .modify({ lyricsId: undefined });

      return cachedDocs.length;
    });
  }

  async clearAllData(): Promise<void> {
    await this.database.transaction(
      'rw',
      this.database.tracks,
      this.database.mediaBlobs,
      this.database.lyrics,
      this.database.settings,
      this.database.stageBackgrounds,
      async () => {
        await Promise.all([
          this.database.tracks.clear(),
          this.database.mediaBlobs.clear(),
          this.database.lyrics.clear(),
          this.database.settings.clear(),
          this.database.stageBackgrounds.clear(),
        ]);
      },
    );
  }
}

export const storageRepository = new DexieStorageRepository();
