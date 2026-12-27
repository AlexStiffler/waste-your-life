import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const timer = (page) => page.locator('#personal-timer');

async function mockRankings(context, total, status = 200) {
  await context.route('**/api/leaderboard', (route) => route.fulfill({
    status, json: { total, participants: 1, entries: [] },
  }));
}

test('visible time accrues, pauses while hidden and persists through reload', async ({ page, context }) => {
  await page.addInitScript(() => {
    const state = { value: 'visible' };
    Object.defineProperty(document, 'visibilityState', { get: () => state.value, configurable: true });
    window.setVisible = (visible) => {
      state.value = visible ? 'visible' : 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await page.goto('./');
  await expect(timer(page)).not.toHaveText('00:00:00');
  await page.evaluate(() => window.setVisible(false));
  const frozen = await timer(page).textContent();
  await expect(page.locator('#timing-status')).toBeHidden();
  await page.waitForTimeout(1200);
  await expect(timer(page)).toHaveText(frozen);
  await page.evaluate(() => window.setVisible(true));
  await expect(timer(page)).not.toHaveText(frozen);
  const journal = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('wyl:session')));
  const before = await journal();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(async () => (await journal()).id).toBe(before.id);
  await expect.poll(async () => (await journal()).elapsed).toBeGreaterThanOrEqual(before.elapsed);
  await expect(page.locator('#lifetime-value')).not.toHaveText('00:00:00');
});

test('responsive layout, keyboard navigation and local utilities', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('wyl:lifetime', JSON.stringify(300000)));
  await mockRankings(context, '110996529');
  await page.goto('./');
  await expect(page.locator('#days')).toHaveText('1,284');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Waste Your Life home' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Waste your life in this Matrix.' })).toBeVisible();
  await expect(page.locator('.hero #personal-timer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Corporate mode' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Call it a day' })).toHaveCount(0);
  await expect(page.getByText('2 / 10 unlocked')).toBeVisible();
  await expect(page.getByText('Next: Tank at 00:15:00')).toBeVisible();
  await page.locator('.hero').getByRole('button', { name: /Achievements/ }).click();
  await expect(page.getByText('Mouse', { exact: true })).toBeVisible();
  await expect(page.getByText('Neo', { exact: true })).toBeVisible();
  await expect(page.getByText('48:00:00')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('link', { name: /Buy me a pizza/ })).toHaveAttribute('href', 'https://buymeacoffee.com/alexawesome');
  await expect(page.locator('footer').getByRole('button', { name: 'Privacy' })).toHaveCount(0);
});

test('the dark-only UI shows static digital rain when reduced motion is requested', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await mockRankings(context, '110996529');
  await page.goto('./');
  await expect(page.locator('#days')).toHaveText('1,284');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(page.getByRole('button', { name: /switch to .* theme/i })).toHaveCount(0);
  const axe = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect((await axe()).violations).toEqual([]);
  await expect(page.locator('#matrix-rain')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Jump back in' })).toBeVisible();
  await page.getByRole('button', { name: 'Jump back in' }).click();
  await expect(page.getByRole('button', { name: 'Skip the Matrix' })).toBeVisible();
});

test('only one loaded tab accrues time and ownership transfers', async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(document, 'visibilityState', { get: () => 'visible' }));
  await page.goto('./');
  await expect(timer(page)).not.toHaveText('00:00:00');
  const follower = await context.newPage();
  await follower.goto('./');
  await expect(follower.getByText('Waiting for the timer in another tab.')).toBeVisible();
  await expect(timer(follower)).toHaveText('00:00:00');
  await page.close();
  await expect(timer(follower)).not.toHaveText('00:00:00');
});

test('an unavailable leaderboard leaves browser timing active', async ({ page, context }) => {
  await mockRankings(context, '0', 503);
  await page.goto('./');
  await expect(page.getByText('Rankings are temporarily unavailable.')).toBeVisible();
  await expect(timer(page)).not.toHaveText('00:00:00');
});

test('a named certificate is saved, downloadable and ranked after reload', async ({ page }) => {
  const name = `Matrix ${randomUUID()}`;
  await page.addInitScript(() => localStorage.setItem('wyl:lifetime', JSON.stringify(3600000)));
  await page.goto('./');
  await page.getByRole('button', { name: 'Claim your certificate' }).click();
  await page.getByLabel('Certificate name').fill(name);
  await page.getByRole('button', { name: 'Generate my certificate' }).click();
  await expect(page.getByRole('img', { name: /preview of your personalised certificate/i })).toBeVisible();
  for (const [format, signature] of [['PNG', 'PNG'], ['PDF', '%PDF-']]) {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${format}` }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`certificate-of-wasted-life.${format.toLowerCase()}`);
    expect((await readFile(await file.path())).subarray(0, 5).toString()).toContain(signature);
  }
  await page.reload();
  const rows = page.locator('#ranking-results li');
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText('Gemini-bot67:07:14');
  await expect(rows.last()).toContainText('MetaAI-bot34:38:23');
  await expect(rows.filter({ hasText: name })).toHaveCount(0);
});

test('largest supported world total fits a narrow phone', async ({ page, context }) => {
  await mockRankings(context, '9223372036854775807');
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto('./');
  await expect(page.locator('#days')).toHaveText('106,751,991,167,300');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
