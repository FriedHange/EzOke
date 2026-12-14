import { expect, test } from '@playwright/test';

const MOBILE_VIEWPORTS = [
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
] as const;

test.describe('Mobile Videoke UI (M1-M6), Role Notice & Starter Songbook', () => {
  test('shows landing page on / and routes to /join or /host', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');

    await expect(
      page.getByRole('heading', {
        name: /your tv runs the videoke stage\. every phone is the songbook\./i,
      }),
    ).toBeVisible();

    await page.getByRole('button', { name: /^launch$/i }).click();
    const roleDialog = page.getByRole('dialog', { name: 'Choose how to start' });
    await expect(roleDialog).toBeVisible();
    await expect(roleDialog.getByRole('button', { name: /host tv stage/i })).toBeVisible();
    await expect(roleDialog.getByRole('button', { name: /join a tv host/i })).toBeVisible();

    await roleDialog.getByRole('button', { name: /join a tv host/i }).click();
    await expect(page).toHaveURL(/\/join$/);
    await expect(page.getByRole('heading', { name: 'Join party room' })).toBeVisible();

    await page.getByRole('button', { name: 'Open Host TV Stage' }).click();
    await expect(page).toHaveURL(/\/host$/);
    await expect(page.getByRole('heading', { name: 'Ready to Sing' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  for (const vp of MOBILE_VIEWPORTS) {
    test(`renders mobile M1-M6 layout and plays starter 10001 Bahay Kubo cleanly at ${vp.name}`, async ({
      page,
    }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/host');

      // M1: Single-row 52px Top Bar without wide LED code box on mobile
      const topOsd = page.locator('header[aria-label="Videoke on-screen display"]');
      await expect(topOsd.getByText('Standby', { exact: true })).toBeVisible();
      await expect(topOsd.getByRole('button', { name: 'Join a TV Host' })).toBeVisible();
      await expect(topOsd.getByRole('button', { name: 'Start party room QR' })).toBeVisible();
      await expect(topOsd.getByText('- - - - -')).toBeHidden();

      // M2: Decluttered Standby card (no duplicate Remote Keypad or Theme buttons)
      await expect(page.getByRole('heading', { name: 'Ready to Sing' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open Songbook' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Remote Keypad' })).toBeHidden();

      // M3: Fixed 4-tab bottom bar (Songbook, Keypad, Queue, More)
      const mobileNav = page.getByRole('navigation', { name: 'Mobile stage navigation' });
      await expect(mobileNav.getByRole('button', { name: 'Songbook' })).toBeVisible();
      await expect(mobileNav.getByRole('button', { name: 'Keypad' })).toBeVisible();
      await expect(mobileNav.getByRole('button', { name: 'Queue' })).toBeVisible();
      await expect(mobileNav.getByRole('button', { name: 'More' })).toBeVisible();

      // M5: KeypadSheet lookup 1-0-0-0-1 -> Bahay Kubo -> RESERVE -> Queue count 1
      await mobileNav.getByRole('button', { name: 'Keypad' }).click();
      const keypadDialog = page.getByRole('dialog', { name: 'Song Code Keypad' });
      for (const digit of ['1', '0', '0', '0', '1']) {
        await keypadDialog.getByRole('button', { name: digit, exact: true }).click();
      }
      await expect(keypadDialog.getByText('Bahay Kubo')).toBeVisible();
      await keypadDialog.getByRole('button', { name: 'RESERVE', exact: true }).click();
      await keypadDialog.getByRole('button', { name: 'Close dialog' }).click();
      await expect(mobileNav.getByRole('button', { name: /queue/i })).toContainText('1');

      // M4: More 2x3 Action Grid
      await mobileNav.getByRole('button', { name: 'More' }).click();
      const moreDialog = page.getByRole('dialog', { name: 'Stage Tools' });
      await expect(moreDialog.getByRole('button', { name: 'Theme & BG' })).toBeVisible();
      await expect(moreDialog.getByRole('button', { name: 'Audio FX' })).toBeVisible();
      await expect(moreDialog.getByRole('button', { name: /lyric sync/i })).toBeVisible();
      await expect(moreDialog.getByRole('button', { name: 'Import Files' })).toBeVisible();
      await expect(moreDialog.getByRole('button', { name: /score:/i })).toBeVisible();
      await expect(moreDialog.getByRole('button', { name: 'Settings' })).toBeVisible();
      await moreDialog.getByRole('button', { name: 'Close dialog' }).click();

      // Auto-seeded starter song 10001 (Bahay Kubo) plays directly from Songbook
      await mobileNav.getByRole('button', { name: 'Songbook' }).click();
      const songbookDialog = page.getByRole('dialog', { name: 'Songbook & Search' });
      const songList = songbookDialog.getByRole('list', { name: 'Offline songbook list' });
      await expect(songList.getByText('Bahay Kubo')).toBeVisible();
      await expect(songList.getByText('10001')).toBeVisible();
      await expect(songList.getByText('.kar MIDI').first()).toBeVisible();

      await songList.getByRole('button', { name: 'Play Bahay Kubo', exact: true }).click();

      // Song Title Intro Card appears with 5-digit code and Start Now button
      const introCard = page.getByRole('region', { name: 'Song title intro' });
      await expect(introCard).toBeVisible();
      await expect(introCard.getByText('Bahay Kubo')).toBeVisible();
      await introCard.getByRole('button', { name: 'Start Now' }).click();
      await expect(introCard).toBeHidden();

      // M3: Compact 1-row transport pill visible after track loads
      await expect(
        page.getByRole('button', { name: /pause playback|start playback/i }),
      ).toBeVisible();
      await expect(topOsd.getByText('Bahay Kubo').first()).toBeVisible();

      // Zero horizontal overflow
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
      expect(pageErrors).toEqual([]);
    });
  }
});
