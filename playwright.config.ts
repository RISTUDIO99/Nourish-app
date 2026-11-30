import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.MOBILE_TEST_PORT ?? 22067);
const baseURL = process.env.MOBILE_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    browserName: 'chromium',
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'ios',
      use: {
        ...devices['iPhone 13'],
      },
    },
    {
      name: 'android',
      use: {
        ...devices['Pixel 5'],
      },
    },
  ],
  webServer: {
    command: `PORT=${port} pnpm --filter @workspace/nourish-mobile run dev`,
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});