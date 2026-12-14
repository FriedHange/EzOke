import { expect, test } from '@playwright/test';
import { createPlayableTrackFixture } from './helpers/mediaFixture';

test.describe('Offline playback and reload persistence', () => {
  test('imports wav + lrc, plays synced lyrics, and reloads offline from IndexedDB', async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    await page.route(/^https:\/\/lrclib\.net\//, (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }),
    );

    await page.goto('/host');

    // Ensure PWA Service Worker is ready before testing offline reload
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    const fixture = createPlayableTrackFixture('Test Artist', 'Offline Song');

    // Open Solo Songbook drawer from Host Stage/Dock and import generated .wav + .lrc pair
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

    const songbookList = songbookDialog.getByRole('list', { name: 'Offline songbook list' });
    await expect(songbookList.getByText('Offline Song')).toBeVisible();
    await expect(songbookList.getByText('10011')).toBeVisible();

    // Start playback, verify Song Title Intro Card appears, and click Start Now
    await songbookList.getByRole('button', { name: 'Play Offline Song', exact: true }).click();

    const introCard = page.getByRole('region', { name: 'Song title intro' });
    await expect(introCard).toBeVisible();
    await expect(introCard.getByText('Offline Song')).toBeVisible();
    await expect(introCard.getByText('1 0 0 1 1')).toBeVisible();
    await introCard.getByRole('button', { name: 'Start Now' }).click();
    await expect(introCard).toBeHidden();

    await expect(
      page
        .locator('header[aria-label="Videoke on-screen display"]')
        .getByText('Offline Song')
        .last(),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'First stage line' })).toBeVisible();

    // Wait for playback clock to pass 0.1s and activate a synced lyric line
    const activeLyricButton = page.locator('button[aria-current="true"]');
    await expect(activeLyricButton).toBeVisible({ timeout: 5000 });

    // Switch browser offline and reload via Service Worker cache
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });

    await expect(page.getByText('Offline', { exact: true }).first()).toBeVisible();

    // Open Songbook via Host dock while offline and verify track survived IndexedDB reload
    await page.getByRole('button', { name: 'Open Songbook' }).click();
    const offlineDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
    const offlineList = offlineDialog.getByRole('list', { name: 'Offline songbook list' });

    await expect(offlineList.getByText('Offline Song')).toBeVisible();
    await expect(offlineList.getByText('10011')).toBeVisible();

    await offlineList.getByRole('button', { name: 'Play Offline Song', exact: true }).click();
    const offlineIntroCard = page.getByRole('region', { name: 'Song title intro' });
    await expect(offlineIntroCard.getByRole('button', { name: 'Start Now' })).toBeVisible();
    await offlineIntroCard.getByRole('button', { name: 'Start Now' }).click();
    await expect(page.getByRole('button', { name: 'Second stage line' })).toBeVisible();
    await expect(page.locator('button[aria-current="true"]')).toBeVisible({ timeout: 5000 });

    expect(pageErrors).toEqual([]);
  });
});
