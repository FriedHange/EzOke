import { expect, test } from '@playwright/test';
import { createPlayableTrackFixture } from './helpers/mediaFixture';

const MOCK_YT_IFRAME_API_SCRIPT = `
window.YT = {
  PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  Player: function MockPlayer(elementOrId, options) {
    this._time = 0;
    this._duration = 222;
    this._state = 2;
    if (options && options.events && typeof options.events.onReady === 'function') {
      setTimeout(() => options.events.onReady({ target: this }), 10);
    }
    this.loadVideoById = () => { this._time = 0; };
    this.playVideo = () => {
      this._state = 1;
      if (options && options.events && typeof options.events.onStateChange === 'function') {
        options.events.onStateChange({ data: 1, target: this });
      }
    };
    this.pauseVideo = () => {
      this._state = 2;
      if (options && options.events && typeof options.events.onStateChange === 'function') {
        options.events.onStateChange({ data: 2, target: this });
      }
    };
    this.seekTo = (sec) => { this._time = sec; };
    this.setVolume = () => {};
    this.setPlaybackRate = () => {};
    this.getCurrentTime = () => (this._state === 1 ? Math.max(this._time, 0.15) : this._time);
    this.getDuration = () => this._duration;
    this.destroy = () => {};
  }
};
if (typeof window.onYouTubeIframeAPIReady === 'function') {
  window.onYouTubeIframeAPIReady();
}
`;

test.use({ serviceWorkers: 'block' });

test.describe('YouTube fallback search and mixed queue transitions', () => {
  test('searches 4-tier non-YouTube-first, mixes local + YouTube queue, reorders, and degrades offline', async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    let archiveRequested = false;

    await page.route(/^https:\/\/lrclib\.net\//, (route) => {
      const reqUrl = new URL(route.request().url());
      const trackName = (reqUrl.searchParams.get('track_name') ?? '').toLowerCase();
      const artistName = (reqUrl.searchParams.get('artist_name') ?? '').toLowerCase();
      const q = (reqUrl.searchParams.get('q') ?? '').toLowerCase();

      if (
        trackName.includes('open arms') ||
        (artistName.includes('journey') && trackName.includes('open arms')) ||
        q.includes('open arms')
      ) {
        const record = {
          id: 901,
          trackName: 'Open Arms',
          artistName: 'Journey',
          duration: 222,
          syncedLyrics: '[00:00.05] Open arms line one\n[00:04.00] Open arms line two',
        };
        if (reqUrl.pathname.endsWith('/search')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([record]),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(record),
        });
      }

      if (reqUrl.pathname.endsWith('/search')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    await page.route(/^https:\/\/archive\.org\//, (route) => {
      archiveRequested = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ response: { docs: [] } }),
      });
    });

    await page.route(/^https:\/\/www\.youtube\.com\/iframe_api/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: MOCK_YT_IFRAME_API_SCRIPT,
      }),
    );

    await page.route(/^https:\/\/www\.youtube\.com\/oembed/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          title: 'Direct Pasted Track (Karaoke Version)',
          author_name: 'Direct Channel',
          thumbnail_url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
        }),
      }),
    );

    await page.route(/^https:\/\/www\.googleapis\.com\/youtube\/v3\/search/, (route) => {
      const q = (new URL(route.request().url()).searchParams.get('q') ?? '').toLowerCase();
      if (q.includes('karaoke') && !q.includes('instrumental')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: { videoId: 'yt-e2e-2' },
                snippet: {
                  title: 'Mystery Band - Unlisted Jam [Karaoke]',
                  channelTitle: 'Random Channel',
                  thumbnails: { high: { url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } },
                },
              },
            ],
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: { videoId: 'yt-e2e-1' },
              snippet: {
                title: 'Open Arms (Originally Performed by Journey) [Karaoke Version]',
                channelTitle: 'Sing King',
                thumbnails: { high: { url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } },
              },
            },
          ],
        }),
      });
    });

    await page.route(/^https:\/\/www\.googleapis\.com\/youtube\/v3\/videos/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            { id: 'yt-e2e-1', contentDetails: { duration: 'PT3M42S' } },
            { id: 'yt-e2e-2', contentDetails: { duration: 'PT4M10S' } },
          ],
        }),
      }),
    );

    await page.goto('/host');

    // Open Songbook drawer, import local track, and reserve it
    const fixture = createPlayableTrackFixture('Local Singer', 'Warmup Track');
    await page.getByRole('button', { name: 'Open Songbook' }).click();
    const songbookDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
    await songbookDialog.getByRole('button', { name: 'Import songs' }).click();

    const fileChooserPromise = page.waitForEvent('filechooser');
    await songbookDialog.getByRole('button', { name: 'Select files' }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles([
      {
        name: fixture.audioName,
        mimeType: 'audio/wav',
        buffer: fixture.audioBuffer,
      },
      {
        name: fixture.lrcName,
        mimeType: 'text/plain',
        buffer: Buffer.from(fixture.lrcContent, 'utf-8'),
      },
    ]);

    await songbookDialog.getByRole('button', { name: 'Reserve Warmup Track', exact: true }).click();

    // Switch to Online Search tab inside Songbook drawer (always open, no IA noise)
    await songbookDialog.getByRole('tab', { name: /online search/i }).click();
    await expect(
      songbookDialog.getByText('Online Karaoke Search (YouTube + Auto-Matched App Lyrics)'),
    ).toBeVisible();
    await expect(
      songbookDialog.getByText('Paste YouTube Link or Video ID (Works without API Key)'),
    ).toBeVisible();

    await songbookDialog.getByLabel('Search karaoke tracks').fill('Open Arms');
    await songbookDialog.getByLabel('Singer name (optional)').fill('Taylor');
    await songbookDialog.getByRole('button', { name: 'Search', exact: true }).click();

    expect(archiveRequested).toBe(false);
    await expect(songbookDialog.getByText('Self-Hosted -1 Catalog')).toHaveCount(0);

    await expect(songbookDialog.getByRole('heading', { name: 'Open Arms' }).first()).toBeVisible();
    await expect(songbookDialog.getByText('Journey').first()).toBeVisible();
    await expect(songbookDialog.getByText('App Lyrics Ready').first()).toBeVisible();
    await expect(songbookDialog.getByText('Unlisted Jam').first()).toBeVisible();
    await expect(songbookDialog.getByText('Opens Video').first()).toBeVisible();
    await expect(songbookDialog.getByText('03:42').first()).toBeVisible();

    await songbookDialog.getByRole('button', { name: 'Add Open Arms to queue' }).first().click();

    // Direct YouTube URL quick-add without relying on search API results
    const directForm = songbookDialog.getByRole('form', {
      name: 'Direct YouTube link quick-add',
    });
    await directForm.getByLabel('YouTube link or video ID').fill('https://youtu.be/dQw4w9WgXcQ');
    await directForm.getByRole('button', { name: 'Add to Queue' }).click();

    // Close Songbook and open Reserved Queue modal via HostDock
    await songbookDialog.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('button', { name: /^Queue/i }).click();

    const queueDialog = page.getByRole('dialog', { name: 'Reserved Queue' });
    const queueList = queueDialog.getByRole('list', { name: 'Queued tracks' });
    const queueItems = queueList.getByRole('listitem');

    await expect(queueItems).toHaveCount(3);
    await expect(queueItems.nth(0)).toContainText('Warmup Track');
    await expect(queueItems.nth(0)).toContainText('-1');
    await expect(queueItems.nth(1)).toContainText('Open Arms');
    await expect(queueItems.nth(1)).toContainText('YT PiP');
    await expect(queueItems.nth(1)).toContainText('Taylor');
    await expect(queueItems.nth(2)).toContainText('Direct Pasted Track');

    // Remove the direct pasted item so reorder checks stay crisp
    await queueDialog
      .getByRole('button', { name: 'Remove Direct Pasted Track from queue' })
      .click();
    await expect(queueItems).toHaveCount(2);

    // Reorder YouTube item ahead of local track
    await queueDialog.getByRole('button', { name: 'Move Open Arms up' }).click();
    await expect(queueItems.nth(0)).toContainText('Open Arms');
    await expect(queueItems.nth(1)).toContainText('Warmup Track');

    // Remove local track
    await queueDialog.getByRole('button', { name: 'Remove Warmup Track from queue' }).click();
    await expect(queueItems).toHaveCount(1);
    await queueDialog.getByRole('button', { name: 'Close dialog' }).click();

    // Verify Lyrics-First PiP mode for synced YouTube track and auto-Fullscreen when no lyrics match
    await page.getByRole('button', { name: 'Songbook', exact: true }).click();
    const playDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
    await playDialog.getByRole('tab', { name: /online search/i }).click();
    await playDialog.getByLabel('Search karaoke tracks').fill('Open Arms');
    await playDialog.getByRole('button', { name: 'Search', exact: true }).click();
    await playDialog.getByRole('button', { name: 'Play Open Arms now' }).click();
    const introPip = page.getByRole('region', { name: 'Song title intro' });
    await expect(introPip).toBeVisible();
    await introPip.getByRole('button', { name: 'Start Now' }).click();

    await expect(page.locator('#yt-player-host')).toHaveClass(/kf-yt-host-pip/);
    const pipBox = await page.locator('#yt-player-host').boundingBox();
    expect(pipBox?.width ?? 0).toBeGreaterThanOrEqual(200);
    expect(pipBox?.height ?? 0).toBeGreaterThanOrEqual(200);
    await expect(page.getByRole('button', { name: 'Open arms line one' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch to Video mode' })).toBeVisible();

    // Now play YouTube track with NO LRCLIB match and confirm auto-switch to Full Video
    await page.getByRole('button', { name: 'Songbook', exact: true }).click();
    const fallbackDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
    await fallbackDialog.getByRole('tab', { name: /online search/i }).click();
    await fallbackDialog.getByLabel('Search karaoke tracks').fill('Unlisted Jam');
    await fallbackDialog.getByRole('button', { name: 'Search', exact: true }).click();
    await fallbackDialog.getByRole('button', { name: 'Play Unlisted Jam now' }).click();
    const introVid = page.getByRole('region', { name: 'Song title intro' });
    await expect(introVid).toBeVisible();
    await introVid.getByRole('button', { name: 'Start Now' }).click();

    await expect(page.locator('#yt-player-host')).toHaveClass(/kf-yt-host-fullscreen/);
    await expect(page.getByText('No synced lyrics found — showing YouTube video')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch to Stage Lyrics mode' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open arms line one' })).toHaveCount(0);

    // Go offline, re-open Songbook Online Search, and verify offline notice + jump to Offline Songbook
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Songbook', exact: true }).click();
    const offlineDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
    await offlineDialog.getByRole('tab', { name: /online search/i }).click();
    await expect(offlineDialog.getByRole('heading', { name: 'You are offline' })).toBeVisible();
    await offlineDialog.getByRole('button', { name: 'Open local library' }).click();
    await expect(offlineDialog.getByRole('tab', { name: /offline songbook/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    expect(pageErrors).toEqual([]);
  });
});
