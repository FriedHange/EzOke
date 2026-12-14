import { createAppError, err, ok, type Result } from '@/types/result';
import type { NonYouTubeAudioCandidate, NonYouTubeAudioProvider } from './NonYouTubeAudioProvider';

const REQUEST_TIMEOUT_MS = 8000;

export interface SelfHostedCatalogEntry {
  id: string;
  songCode?: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  audioUrl: string;
  lrcUrl?: string;
  rawLrc?: string;
  thumbnailUrl?: string;
}

export interface SelfHostedCatalogProviderOptions {
  catalogUrl?: string | (() => string | undefined);
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export class SelfHostedCatalogProvider implements NonYouTubeAudioProvider {
  readonly name = 'Self-Hosted Catalog';

  private readonly catalogUrlSource?: string | (() => string | undefined);
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: SelfHostedCatalogProviderOptions) {
    this.catalogUrlSource = options?.catalogUrl;
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  private resolveCatalogUrl(): string {
    if (typeof this.catalogUrlSource === 'function') {
      return (this.catalogUrlSource() ?? '').trim();
    }
    if (typeof this.catalogUrlSource === 'string') {
      return this.catalogUrlSource.trim();
    }
    const envUrl =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_SELF_HOSTED_CATALOG_URL
        ? String(import.meta.env.VITE_SELF_HOSTED_CATALOG_URL)
        : '';
    return envUrl.trim();
  }

  isConfigured(): boolean {
    return this.resolveCatalogUrl().length > 0;
  }

  async search(query: string, limit = 15): Promise<Result<NonYouTubeAudioCandidate[]>> {
    const catalogUrl = this.resolveCatalogUrl();
    if (!catalogUrl) {
      return ok([]);
    }

    if (isOffline()) {
      return err(
        createAppError('NETWORK_OFFLINE', 'Offline mode: cannot load self-hosted catalog.'),
      );
    }

    const controller = new AbortController();
    const timerId = setTimeout(() => {
      controller.abort(new DOMException('Catalog request timed out', 'TimeoutError'));
    }, this.timeoutMs);

    try {
      const response = await this.fetchFn(catalogUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (!response.ok) {
        return err(
          createAppError('API_ERROR', `Self-hosted catalog failed with status ${response.status}.`),
        );
      }

      const payload = (await response.json()) as
        SelfHostedCatalogEntry[] | { tracks?: SelfHostedCatalogEntry[] };
      const entries = Array.isArray(payload) ? payload : (payload.tracks ?? []);

      const tokens = query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((token) => token.length > 0);

      const matches = entries
        .filter((entry) => {
          if (!entry.audioUrl) {
            return false;
          }
          if (tokens.length === 0) {
            return true;
          }
          const haystack =
            `${entry.songCode ?? ''} ${entry.title} ${entry.artist} ${entry.album ?? ''}`.toLowerCase();
          return tokens.every((token) => haystack.includes(token));
        })
        .slice(0, limit)
        .map<NonYouTubeAudioCandidate>((entry) => ({
          id: `remote:${entry.id}`,
          title: entry.title,
          artist: entry.artist,
          ...(entry.album ? { album: entry.album } : {}),
          durationMs: entry.durationMs ?? 0,
          audioUrl: entry.audioUrl,
          providerName: this.name,
          ...(entry.lrcUrl ? { lrcUrl: entry.lrcUrl } : {}),
          ...(entry.rawLrc ? { rawLrc: entry.rawLrc } : {}),
          ...(entry.thumbnailUrl ? { thumbnailUrl: entry.thumbnailUrl } : {}),
        }));

      return ok(matches);
    } catch (error) {
      const timedOut =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      if (timedOut) {
        return err(
          createAppError('NETWORK_TIMEOUT', 'Self-hosted catalog request timed out.', error),
        );
      }
      return err(
        createAppError(
          'API_ERROR',
          error instanceof Error ? error.message : 'Failed to load self-hosted catalog.',
          error,
        ),
      );
    } finally {
      clearTimeout(timerId);
    }
  }
}

export const selfHostedCatalogProvider = new SelfHostedCatalogProvider();
