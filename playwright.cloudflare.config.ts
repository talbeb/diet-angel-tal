import { defineConfig, devices } from '@playwright/test';

process.env.E2E_API_BASE = 'http://localhost:8788/api';

export default defineConfig({
  testDir: './e2e/tests',
  fullyParallel: false,
  workers: 1,
  retries: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },

  use: {
    baseURL: 'http://localhost:8788',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'mobile',
      use: {
        ...devices['Pixel 7'],
      },
    },
  ],

  webServer: {
    command: 'cd client && npm run build && cd ../worker && npm run d1:migrations:local && npm run dev:test',
    port: 8788,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
