import { expect, test } from '@playwright/test';
import { createPlayableTrackFixture } from './helpers/mediaFixture';

test.describe('Filipino Videoke TV Stage & Mobile Client Route', () => {
  test('renders full-bleed Host TV stage with persistent #yt-player-host, songbook 5-digit lookup, and theme switching', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    await page.goto('/host');

    // #yt-player-host is permanently mounted and no "No lyrics loaded" stage card exists
    await expect(page.locator('#yt-player-host')).toBeAttached();
    await expect(page.getByText('No lyrics loaded')).toHaveCount(0);

    // Single HostDock present (no permanent left/right sidebars or duplicate playbars)
    await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Start playback' })).toHaveCount(1);

    // Import track via Songbook drawer with multi-word LRC for per-word sweep verification
    const fixture = createPlayableTrackFixture('Eraserheads', 'Ang Huling El Bimbo');
    const longMultiWordLrc = [
      '[ti:Ang Huling El Bimbo]',
      '[ar:Eraserheads]',
      '[00:00.05] Kamukha mo si Paraluman nung tayo ay bata pa at magaling sumayaw',
      '[00:12.00] At ang galing mong sumayaw mapa boogie man o chacha',
    ].join('\n');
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
        buffer: Buffer.from(longMultiWordLrc, 'utf-8'),
      },
    ]);

    await songbookDialog.getByLabel('Search offline songbook').fill('10011');
    const list = songbookDialog.getByRole('list', { name: 'Offline songbook list' });
    await expect(list.getByText('Ang Huling El Bimbo')).toBeVisible();

    // Online Search tab exposes always-open Online Karaoke Search and Direct YouTube URL bar
    await songbookDialog.getByRole('tab', { name: /online search/i }).click();
    await expect(
      songbookDialog.getByText('Online Karaoke Search (YouTube + Auto-Matched App Lyrics)'),
    ).toBeVisible();
    await expect(
      songbookDialog.getByText('Paste YouTube Link or Video ID (Works without API Key)'),
    ).toBeVisible();
    await expect(songbookDialog.getByText('Self-Hosted -1 Catalog')).toHaveCount(0);
    await songbookDialog.getByRole('button', { name: 'Close dialog' }).click();

    // Apply Nostalgia curated preset + inspect background source tabs in Theme Customizer
    await page.getByRole('button', { name: 'Theme', exact: true }).first().click();
    const themeDialog = page.getByRole('dialog', { name: 'Stage theme & lyrics' });

    const nostalgiaBtn = themeDialog.getByRole('button', { name: /nostalgia/i }).first();
    await nostalgiaBtn.click();
    await expect(nostalgiaBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-bg-preset="nostalgia-meadow"]').first()).toBeAttached();

    await themeDialog.getByRole('tab', { name: 'YouTube' }).click();
    await expect(themeDialog.getByLabel('YouTube background URL or video ID')).toBeVisible();
    await themeDialog.getByRole('tab', { name: 'Any URL' }).click();
    await expect(themeDialog.getByLabel('Remote image or video background URL')).toBeVisible();
    await themeDialog.getByRole('tab', { name: 'Uploads' }).click();
    await expect(themeDialog.getByRole('button', { name: 'Upload photo or video' })).toBeVisible();
    await themeDialog.getByRole('tab', { name: 'Presets' }).click();

    await themeDialog.getByRole('button', { name: 'Done' }).click();

    // Play imported track and verify Nostalgia Popularized By intro card + per-word sweep
    await page.getByRole('button', { name: 'Songbook', exact: true }).click();
    const playDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
    await playDialog.getByLabel('Search offline songbook').fill('10011');
    await playDialog
      .getByRole('list', { name: 'Offline songbook list' })
      .getByRole('button', { name: 'Play Ang Huling El Bimbo', exact: true })
      .click();

    const introCard = page.getByRole('region', { name: 'Song title intro' });
    await expect(introCard).toBeVisible();
    await expect(introCard.getByText('Popularized By :')).toBeVisible();
    await expect(introCard.getByText('Eraserheads')).toBeVisible();
    await expect(introCard.locator('svg').first()).toBeVisible();
    await introCard.getByRole('button', { name: 'Start Now' }).click();

    const stageLyrics = page.locator(
      '[data-sweep-color="orange"][data-outline-style="nostalgia-halo"]',
    );
    await expect(stageLyrics).toBeVisible();

    const wordFills = stageLyrics.locator('.kf-word-fill');
    await expect(wordFills.first()).toBeVisible();
    const wordCount = await wordFills.count();
    expect(wordCount).toBeGreaterThan(5);

    // Pause immediately at ~0.1-1s or check word 0 > 0% while last word remains at 0%
    await expect
      .poll(async () => {
        const pct = await wordFills
          .first()
          .evaluate((el) =>
            parseFloat(getComputedStyle(el).getPropertyValue('--kf-word-pct') || '0'),
          );
        return pct;
      })
      .toBeGreaterThan(0);

    const lastWordPct = await wordFills
      .last()
      .evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--kf-word-pct') || '0'));
    expect(lastWordPct).toBe(0);

    expect(pageErrors).toEqual([]);
  });

  test('renders mobile /join Client Join Gate at 390x844 with zero horizontal overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/join');

    await expect(page.getByRole('heading', { name: 'Join party room' })).toBeVisible();
    await expect(page.getByLabel(/room id/i)).toBeVisible();
    await expect(page.getByLabel(/4-digit pin/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open Host TV Stage' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('Bracketed YouTube Artist Parsing & LyricsSearchModal Pre-fill', () => {
  test.use({ serviceWorkers: 'block' });

  test('extracts AIR SUPPLY from HERE I AM [ AIR SUPPLY ] uploaded by SYNCTUNADO', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.route(/^https:\/\/lrclib\.net\//, (route) => {
      const reqUrl = new URL(route.request().url());
      if (reqUrl.pathname.endsWith('/search')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    await page.route(/^https:\/\/www\.youtube\.com\/iframe_api/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: `
          window.YT = {
            PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
            Player: function MockPlayer(_el, options) {
              setTimeout(() => options?.events?.onReady?.({ target: this }), 10);
              this.loadVideoById = () => {};
              this.playVideo = () => options?.events?.onStateChange?.({ data: 1, target: this });
              this.pauseVideo = () => {};
              this.seekTo = () => {};
              this.setVolume = () => {};
              this.setPlaybackRate = () => {};
              this.getCurrentTime = () => 0;
              this.getDuration = () => 240;
              this.destroy = () => {};
            }
          };
          window.onYouTubeIframeAPIReady?.();
        `,
      }),
    );

    await page.route(/^https:\/\/www\.googleapis\.com\/youtube\/v3\/search/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: { videoId: 'yt-airsupply-1' },
              snippet: {
                title: 'HERE I AM [ AIR SUPPLY ] INSTRUMENTAL | MINUS ONE',
                channelTitle: 'SYNCTUNADO',
                thumbnails: { high: { url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } },
              },
            },
          ],
        }),
      }),
    );

    await page.route(/^https:\/\/www\.googleapis\.com\/youtube\/v3\/videos/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [{ id: 'yt-airsupply-1', contentDetails: { duration: 'PT4M00S' } }],
        }),
      }),
    );

    await page.goto('/host');
    await page.getByRole('button', { name: 'Open Songbook' }).click();
    const songbookDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
    await songbookDialog.getByRole('tab', { name: /online search/i }).click();
    await songbookDialog.getByLabel('Search karaoke tracks').fill('Here I Am');
    await songbookDialog.getByRole('button', { name: 'Search', exact: true }).click();

    await expect(songbookDialog.getByRole('heading', { name: 'HERE I AM' }).first()).toBeVisible();
    await expect(songbookDialog.getByText('AIR SUPPLY').first()).toBeVisible();
    await expect(songbookDialog.getByText('SYNCTUNADO')).toHaveCount(0);

    await songbookDialog.getByRole('button', { name: 'Play HERE I AM now' }).first().click();
    const introCard = page.getByRole('region', { name: 'Song title intro' });
    await expect(introCard.getByText('HERE I AM')).toBeVisible();
    await expect(introCard.getByText('AIR SUPPLY')).toBeVisible();
    await expect(introCard.getByText('SYNCTUNADO')).toHaveCount(0);
    await introCard.getByRole('button', { name: 'Start Now' }).click();

    await page.getByRole('button', { name: 'Lyrics', exact: true }).click();
    const lyricsDialog = page.getByRole('dialog', { name: 'Find lyrics' });
    await expect(lyricsDialog.getByRole('textbox', { name: 'Song title' })).toHaveValue(
      'HERE I AM',
    );
    await expect(lyricsDialog.getByRole('textbox', { name: 'Artist' })).toHaveValue('AIR SUPPLY');

    expect(pageErrors).toEqual([]);
  });
});
