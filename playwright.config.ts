import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const executablePath = process.env.P3_CHROMIUM_BIN || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
export default defineConfig({
  testDir: './e2e', timeout: 120_000, workers: 1, reporter: 'line',
  use: { browserName: 'chromium', headless: true, actionTimeout: 12_000, trace: 'off', screenshot: 'off', video: 'off', launchOptions: { executablePath } },
});
