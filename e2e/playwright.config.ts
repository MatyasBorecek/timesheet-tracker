import { defineConfig, devices } from '@playwright/test';

/**
 * Runs against an already running stack (`docker compose up --build`, default http://localhost:8080).
 * Point it elsewhere with `E2E_BASE_URL`, e.g. the Angular dev server on :4200.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:8080';
const ci = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: ci ? 2 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    // Fixed zone + locale: the day grid works on local wall-clock time and the timer books at "now".
    timezoneId: 'Europe/Prague',
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 1600 } } }],
});
