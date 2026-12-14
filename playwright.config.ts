import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: {
    command:
      "node -e \"const { execSync } = require('node:child_process'); execSync('npm run build', { stdio: 'inherit', env: { ...process.env, VITE_YOUTUBE_API_KEY: process.env.VITE_YOUTUBE_API_KEY || 'e2e-test-key' } });\" && npm run preview -- --port 4173 --strictPort",
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
