import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  snapshotDir: './tests/snapshots',
  // Baselines are stored per browser and per OS: canvas text rasterization
  // differs across platforms, so a snapshot generated on macOS cannot be
  // compared against a Linux CI run. Regenerate baselines on the OS where
  // they will be compared: pnpm test:e2e:update
  snapshotPathTemplate: '{snapshotDir}/{testFileBaseName}/{projectName}/{platform}/{arg}{ext}',
  expect: {
    toHaveScreenshot: {
      // CSS-pixel screenshots keep dimensions identical across projects
      // regardless of deviceScaleFactor.
      scale: 'css',
    },
  },
  use: {
    // Dedicated port: other projects' dev servers may occupy 5173, and
    // reusing one would serve the wrong app to these tests.
    baseURL: 'http://localhost:5174',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: 'pnpm exec vite demo --port 5174 --strictPort',
    url: 'http://localhost:5174',
    reuseExistingServer: !process.env.CI,
  },
});
