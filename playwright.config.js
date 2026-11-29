import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const site = 'http://127.0.0.1:4173/waste-your-life/';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 30_000,
  workers: 3,
  use: { baseURL: site, trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run build -- --outDir dist-e2e && npm run preview -- --outDir dist-e2e --port 4173 --strictPort --bypass-lock',
    env: { WYL_CERTIFICATE_FILE: join(mkdtempSync(join(tmpdir(), 'wyl-tests-')), 'certificates.json') },
    url: site,
    reuseExistingServer: false,
    timeout: 40_000,
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'ios', use: { ...devices['iPhone 13'] } },
    ...(process.env.TEST_EDGE || process.env.TEST_EDGE_BINARY ? [{
      name: 'edge',
      use: {
        ...devices['Desktop Edge'],
        ...(process.env.TEST_EDGE_BINARY
          ? { launchOptions: { executablePath: process.env.TEST_EDGE_BINARY } } : { channel: 'msedge' }),
      },
    }] : []),
  ],
});
