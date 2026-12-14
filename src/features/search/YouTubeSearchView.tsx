import { Badge } from '@/components';
import type { UnifiedSearchService } from '@/core/search/UnifiedSearchService';
import type { YouTubeSearchService } from '@/core/youtube';
import type { Track } from '@/types/track';
import { UnifiedSearchPanel } from './UnifiedSearchPanel';

export interface YouTubeSearchViewProps {
  onPlayTrack?: (track: Track) => void;
  onJumpToLibrary?: () => void;
  searchService?: YouTubeSearchService;
  unifiedService?: UnifiedSearchService;
}

export function YouTubeSearchView({
  onPlayTrack,
  onJumpToLibrary,
  searchService,
  unifiedService,
}: YouTubeSearchViewProps) {
  return (
    <section
      aria-label="Online karaoke search"
      className="w-full max-w-6xl mx-auto flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-ink">Online karaoke search</h1>
          <p className="text-sm text-muted">
            Matches YouTube tracks with synced app lyrics for your custom stage first, and opens the
            video when no synced lyrics are found.
          </p>
        </div>
        <Badge variant="emerald">Lyrics-First</Badge>
      </div>

      <UnifiedSearchPanel
        onPlayTrack={onPlayTrack}
        onJumpToLibrary={onJumpToLibrary}
        searchService={searchService}
        unifiedService={unifiedService}
      />
    </section>
  );
}
