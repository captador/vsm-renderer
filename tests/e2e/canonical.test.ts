/**
 * Canonical Model Snapshot Tests
 *
 * Visual regression tests for the VSM rendering, driven through the demo
 * app's real UI controls. Baselines live in tests/snapshots/, stored per
 * browser and per OS (see snapshotPathTemplate in playwright.config.ts)
 * because canvas text rasterization differs across platforms. Regenerate
 * them on the OS where they will be compared: pnpm test:e2e:update
 */

import { test, expect, type Page } from '@playwright/test';

// Konva stacks one <canvas> per layer inside its content div, which the
// renderer sizes to exactly 900x1100 (see demo/App.tsx) — so the content
// div, not an individual canvas, is the screenshot target.
const diagram = (page: Page) => page.locator('.konvajs-content');

// Two nested rAFs: the first lets any Konva batchDraw scheduled for the
// next frame run, the second confirms the frame completed.
const settle = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );

test.beforeEach(async ({ page }) => {
  // The demo follows the OS color scheme on first load — pin it so the
  // baseline does not depend on the machine running the tests.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await diagram(page).locator('canvas').first().waitFor();
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.konvajs-content canvas');
    return canvas instanceof HTMLCanvasElement && canvas.width > 0;
  });
  await settle(page);
});

test('default view', async ({ page }) => {
  await expect(diagram(page)).toHaveScreenshot('default-view.png');
});

test('channel A hidden', async ({ page }) => {
  await page.getByRole('button', { name: 'Channel A', exact: true }).click();
  await settle(page);
  await expect(diagram(page)).toHaveScreenshot('channel-a-hidden.png');
});

test('channel G (algedonic bypass) visible', async ({ page }) => {
  // Channel G is off by default in the demo.
  await page.getByRole('button', { name: 'Channel G', exact: true }).click();
  await settle(page);
  await expect(diagram(page)).toHaveScreenshot('channel-g-visible.png');
});

test('all channels hidden', async ({ page }) => {
  // Not every channel is on initially (G is off), so the toggle-all button
  // reads "Show All" first; two clicks leave every channel off.
  await page.getByRole('button', { name: 'Show All', exact: true }).click();
  await page.getByRole('button', { name: 'Hide All', exact: true }).click();
  await settle(page);
  await expect(diagram(page)).toHaveScreenshot('all-channels-hidden.png');
});

test('dark theme', async ({ page }) => {
  await page.getByRole('button', { name: 'Dark theme', exact: true }).click();
  await settle(page);
  await expect(diagram(page)).toHaveScreenshot('dark-theme.png');
});

test('instructions hidden', async ({ page }) => {
  await page.getByRole('button', { name: 'Hide instructions', exact: true }).click();
  await settle(page);
  await expect(diagram(page)).toHaveScreenshot('instructions-hidden.png');
});

test('recursive mode (all levels at once)', async ({ page }) => {
  // The renderer injects its own canvas control with the same name
  // (button[data-control="recursion"]) — scope the click to the demo sidebar.
  await page
    .locator('.sidebar')
    .getByRole('button', { name: 'Show all recursion levels', exact: true })
    .click();
  await settle(page);
  await expect(diagram(page)).toHaveScreenshot('recursive-mode.png');
});
