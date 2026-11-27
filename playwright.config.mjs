import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4199';

export default defineConfig({
  testDir: './tests',
  reporter: 'list',
  workers: 1,
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run start',
    url: `${baseURL}/health`,
    env: { FAUCET_PORT: '4199', FAUCET_HOST: '127.0.0.1' },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
