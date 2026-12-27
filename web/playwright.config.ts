import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 2,
  use: {
    actionTimeout: 10_000,
    baseURL: process.env.BASE_URL ?? 'http://localhost:3000',
    // Uses the Chrome that is already installed; CI installs its own browser.
    channel: process.env.CI ? undefined : 'chrome',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
