import { createAppError, err, ok, type Result } from '@/types/result';
import type { NonYouTubeAudioCandidate, NonYouTubeAudioProvider } from './NonYouTubeAudioProvider';

const IA_SEARCH_URL = 'https://archive.org/advancedsearch.php';
const IA_METADATA_URL = 'https://archive.org/metadata';
const IA_DOWNLOAD_URL = 'https://archive.org/download';
const REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_LIMIT = 6;

interface IaDoc {
  identifier?: string;
  title?: string | string[];
  creator?: string | string[];
}

interface IaSearchResponse {
  response?: {
    docs?: IaDoc[];
  };
}

interface IaMetadataFile {
  name?: string;
  format?: string;
  length?: string;
}

interface IaMetadataResponse {
  result?: IaMetadataFile[];
  files?: IaMetadataFile[];
}

export interface InternetArchiveProviderOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function createTimeoutController(timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timerId = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timerId),
  };
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

function firstString(value?: string | string[]): string {
  if (Array.isArray(value)) {
    return value[0]?.trim() ?? '';
  }
  return typeof value === 'string' ? value.trim() : '';
}

function parseIaLengthMs(lengthStr?: string): number {
  if (!lengthStr) {
    return 0;
  }
  const trimmed = lengthStr.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.round(Number.parseFloat(trimmed) * 1000);
  }
  const parts = trimmed.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n))) {
    return 0;
  }
  if (parts.length === 2) {
    return Math.round((parts[0] * 60 + parts[1]) * 1000);
  }
  if (parts.length === 3) {
    return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  }
  return 0;
}

function pickBestAudioFile(files: IaMetadataFile[]): {
  audioFile?: IaMetadataFile;
  lrcFile?: IaMetadataFile;
} {
  const audioCandidates = files.filter((file) => {
    const name = file.name?.toLowerCase() ?? '';
    return /\.(mp3|ogg|m4a|flac|wav)$/.test(name) && !name.includes('_64kb');
  });

  const mp3 = audioCandidates.find((file) => file.name?.toLowerCase().endsWith('.mp3'));
  const ogg = audioCandidates.find((file) => file.name?.toLowerCase().endsWith('.ogg'));
  const audioFile = mp3 ?? ogg ?? audioCandidates[0];

  const lrcFile = files.find((file) => {
    const name = file.name?.toLowerCase() ?? '';
    return name.endsWith('.lrc') || name.endsWith('.elrc');
  });

  return { audioFile, lrcFile };
}

function encodeIaPath(fileName: string): string {
  return fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export class InternetArchiveProvider implements NonYouTubeAudioProvider {
  readonly name = 'Internet Archive';

  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: InternetArchiveProviderOptions) {
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  isConfigured(): boolean {
    return true;
  }

  async search(query: string, limit = DEFAULT_LIMIT): Promise<Result<NonYouTubeAudioCandidate[]>> {
    const trimmed = query.trim();
    if (!trimmed) {
      return ok([]);
    }

    if (isOffline()) {
      return err(
        createAppError('NETWORK_OFFLINE', 'Offline mode: cannot search Internet Archive.'),
      );
    }

    const sanitizedTerm = trimmed.replace(/["()]/g, ' ').trim();
    const primaryQuery = `title:(${sanitizedTerm}) AND mediatype:(audio) AND NOT collection:(podcasts OR librivoxaudio)`;
    const fallbackQuery = `(${sanitizedTerm}) AND mediatype:(audio) AND (karaoke OR instrumental OR "minus one" OR backing OR music) AND NOT collection:(podcasts OR librivoxaudio)`;

    const { signal, cleanup } = createTimeoutController(this.timeoutMs);
    try {
      const primaryRes = await this.fetchSearchDocs(primaryQuery, limit, signal);
      if (!primaryRes.ok) {
        return primaryRes;
      }

      let docs = primaryRes.value;
      if (docs.length === 0) {
        const fallbackRes = await this.fetchSearchDocs(fallbackQuery, limit, signal);
        if (!fallbackRes.ok) {
          return fallbackRes;
        }
        docs = fallbackRes.value;
      }

      if (docs.length === 0) {
        return ok([]);
      }

      const resolved = await Promise.all(
        docs.slice(0, limit).map(async (doc): Promise<NonYouTubeAudioCandidate | null> => {
          const identifier = doc.identifier?.trim();
          if (!identifier) {
            return null;
          }

          try {
            const metaResp = await this.fetchFn(
              `${IA_METADATA_URL}/${encodeURIComponent(identifier)}/files`,
              {
                method: 'GET',
                headers: { Accept: 'application/json' },
                signal,
              },
            );
            if (!metaResp.ok) {
              return null;
            }
            const metaJson = (await metaResp.json()) as IaMetadataResponse;
            const files = metaJson.result ?? metaJson.files ?? [];
            const { audioFile, lrcFile } = pickBestAudioFile(files);
            if (!audioFile?.name) {
              return null;
            }

            const title = firstString(doc.title) || identifier;
            const artist = firstString(doc.creator) || 'Internet Archive';

            return {
              id: `ia:${identifier}`,
              title,
              artist,
              durationMs: parseIaLengthMs(audioFile.length),
              audioUrl: `${IA_DOWNLOAD_URL}/${encodeURIComponent(identifier)}/${encodeIaPath(audioFile.name)}`,
              providerName: this.name,
              ...(lrcFile?.name
                ? {
                    lrcUrl: `${IA_DOWNLOAD_URL}/${encodeURIComponent(identifier)}/${encodeIaPath(lrcFile.name)}`,
                  }
                : {}),
            };
          } catch {
            return null;
          }
        }),
      );

      return ok(resolved.filter((item): item is NonYouTubeAudioCandidate => item !== null));
    } catch (error) {
      if (isTimeoutError(error)) {
        return err(createAppError('NETWORK_TIMEOUT', 'Internet Archive search timed out.', error));
      }
      return err(
        createAppError(
          'API_ERROR',
          error instanceof Error ? error.message : 'Internet Archive search failed.',
          error,
        ),
      );
    } finally {
      cleanup();
    }
  }

  private async fetchSearchDocs(
    iaQuery: string,
    limit: number,
    signal: AbortSignal,
  ): Promise<Result<IaDoc[]>> {
    const params = new URLSearchParams({
      q: iaQuery,
      rows: String(Math.min(10, Math.max(1, limit))),
      page: '1',
      output: 'json',
    });
    params.append('fl[]', 'identifier');
    params.append('fl[]', 'title');
    params.append('fl[]', 'creator');

    const response = await this.fetchFn(`${IA_SEARCH_URL}?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });

    if (!response.ok) {
      return err(
        createAppError(
          'API_ERROR',
          `Internet Archive search failed with status ${response.status}.`,
        ),
      );
    }

    const payload = (await response.json()) as IaSearchResponse;
    return ok(payload.response?.docs ?? []);
  }
}

export const internetArchiveProvider = new InternetArchiveProvider();
