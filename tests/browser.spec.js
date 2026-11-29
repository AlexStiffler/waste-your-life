import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api = 'https://waste-test.supabase.co';
const timer = (page) => page.locator('#personal-timer');
const receipt = { code: 'ok', id: randomUUID(), seconds: 37, issuedAt: '2026-11-29T12:25:48Z' };
const allowed = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const profile = (name) => ({
  id: 'fb28e470-8b7d-4a82-99f4-e88b06790ddd', aud: 'authenticated', role: 'authenticated',
  email: 'private@example.invalid', app_metadata: { provider: 'google' }, user_metadata: name ? { full_name: name } : {},
  created_at: '2026-11-29T12:00:00Z',
});

async function mock(context, options = {}) {
  const calls = [];
  await context.route(api + '/**', async (route) => {
    const request = route.request();
    const parsed = new URL(request.url());
    const path = parsed.pathname.split('/').pop();
    const data = request.postDataJSON();
    calls.push({ path, data });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: allowed });
    if (parsed.pathname === '/auth/v1/health' && options.authOffline) {
      return route.fulfill({ status: 503, headers: allowed, json: { message: 'Unavailable' } });
    }
    if (parsed.pathname === '/auth/v1/authorize') {
      const target = new URL(parsed.searchParams.get('redirect_to'));
      const callbackError = options.cancel ? 'access_denied' : options.callbackError;
      target.searchParams.set(callbackError ? 'error' : 'code', callbackError ?? 'test-code');
      const href = target.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      // WebKit can't fulfill a route with a synthetic 302.
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta http-equiv="refresh" content="0;url=${href}"><title>OAuth test provider</title>`,
      });
    }
    if (parsed.pathname === '/auth/v1/token') {
      if (parsed.searchParams.get('grant_type') === 'refresh_token') {
        return route.fulfill({ status: 400, headers: allowed, json: { msg: 'Refresh token expired' } });
      }
      const user = profile(options.name);
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({ sub: user.id, exp: 1893456000, role: 'authenticated' })).toString('base64url');
      return route.fulfill({
        headers: allowed,
        json: { access_token: `${header}.${payload}.fake-signature`, refresh_token: 'mock-refresh', expires_in: 3600, user },
      });
    }
    if (path === 'logout') return route.fulfill({ status: 204, headers: allowed });
    if (options.status) return route.fulfill({ status: options.status, headers: allowed, json: { message: 'Unavailable' } });
    if (options.delay) await new Promise((resolve) => setTimeout(resolve, options.delay));
    if (path === 'wyl_issue') {
      const first = calls.filter((item) => item.path === 'wyl_issue').length === 1;
      return route.fulfill({ headers: allowed, json: options.issueTooSoonOnce && first ? { code: 'too_soon' } : receipt });
    }
    if (path === 'wyl_ranking') return route.fulfill({ headers: allowed, json: options.rankings ?? [] });
    if (path === 'wyl_rank_publish') {
      options.rankings = [{ name: data.p_name, seconds: receipt.seconds }];
      return route.fulfill({ headers: allowed, json: { code: 'ok' } });
    }
    if (path === 'wyl_rank_remove') {
      options.rankings = [];
      return route.fulfill({ headers: allowed, json: { code: 'ok' } });
    }
    return route.fulfill({
      headers: allowed,
      json: { code: 'ok', sequence: data?.p_sequence ?? 0, total: options.total ?? '0', active: 1, interval: 60 },
    });
  });
  return calls;
}

// Exercise the app against its still-image fallback in software-rendered CI.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, options) {
      return type === 'webgl2' ? null : getContext.call(this, type, options);
    };
  });
});

test('visible time accrues, pauses while hidden and persists through reload', async ({ page, context }) => {
  await mock(context);
  await page.addInitScript(() => {
    const state = { value: 'visible' };
    Object.defineProperty(document, 'visibilityState', { get: () => state.value, configurable: true });
    window.setVisible = (visible) => {
      state.value = visible ? 'visible' : 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await page.goto('./');
  await expect(page.getByText('≈ 1 active session')).toBeVisible();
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
  await mock(context, { total: '110996529' });
  await page.goto('./');
  await expect(page.locator('#days')).toHaveText('1,284');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Waste Your Life home' })).toBeFocused();
  await page.getByRole('button', { name: 'Corporate mode' }).click();
  await page.getByLabel('Annual salary').pressSequentially('720000');
  await page.getByLabel('Currency').selectOption('GBP');
  await expect(page.locator('#money')).toContainText('£');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Achievements' }).click();
  await expect(page.getByText('Beginner Waster')).toBeVisible();
  await expect(page.getByText('A Whole Day of Nothing')).toBeVisible();
  await expect(page.getByText('24:00:00')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Call it a day' }).click();
  await expect(page.getByText('Your timer is paused.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Resume wasting time' }).click();
  await expect(page.getByRole('link', { name: 'Akhil Sharma' })).toHaveAttribute('href', 'https://akhilsharma.co/');
  await page.getByRole('button', { name: 'Privacy' }).click();
  await page.getByRole('button', { name: 'Clear browser lifetime and achievements' }).click();
  await expect(page.getByText('Lifetime time and achievement progress cleared.')).toBeVisible();
});

test('the dark-only UI has an accessible still-image fallback', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await mock(context, { total: '110996529' });
  await page.goto('./');
  await expect(page.locator('#days')).toHaveText('1,284');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(page.getByRole('button', { name: /switch to .* theme/i })).toHaveCount(0);
  const axe = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect((await axe()).violations).toEqual([]);
  await expect(page.getByAltText('A graphite hourglass with lime-green sand')).toBeVisible();
  await expect(page.locator('#scene-motion')).toBeHidden();
});

test('only one loaded tab accrues time and ownership transfers', async ({ page, context }) => {
  await mock(context);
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

test('cached global total remains stale on a quota error and personal timing continues', async ({ page, context }) => {
  await mock(context, { status: 429 });
  await page.addInitScript(() => {
    localStorage.setItem('wyl:global', JSON.stringify({ total: '32', active: 3, savedAt: Date.now() }));
  });
  await page.goto('./');
  await expect(page.getByText('Last confirmed · stale')).toBeVisible();
  await expect(page.locator('#seconds')).toHaveText('32');
  await expect(timer(page)).not.toHaveText('00:00:00');
});

test('slow or offline backend never blocks timing, storage can be unavailable', async ({ page, context }) => {
  await mock(context, { delay: 2000 });
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('Blocked'); } }));
  await page.goto('./');
  await expect(page.getByText('Browser storage is unavailable.', { exact: false })).toBeVisible();
  await expect(timer(page)).not.toHaveText('00:00:00');
  await expect(page.getByText('Last confirmed', { exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByText('Last confirmed · stale')).toBeVisible();
});

test('PKCE redirect preserves the session and issues PNG/PDF with share fallback', async ({ page, context }) => {
  const requests = await mock(context);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    window.printed = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.printed.push(text);
      return original.call(this, text, ...args);
    };
  });
  await page.goto('./');
  await expect(timer(page)).not.toHaveText('00:00:00');
  await page.getByRole('button', { name: 'Claim your certificate' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('button', { name: 'Issue certificate' })).toBeVisible();
  await expect(timer(page)).not.toHaveText('00:00:00');
  await page.getByLabel('Certificate name').fill('Nguyễn 李 مريم <img src=x onerror=alert(1)> ' + 'Long name '.repeat(8));
  await page.getByRole('button', { name: 'Issue certificate' }).click();
  await expect(page.getByAltText('Preview of your personalised Certificate of Wasted Life')).toBeVisible();
  expect(await page.locator('#certificate-preview').evaluate((image) => [image.naturalWidth, image.naturalHeight])).toEqual([1800, 1272]);
  const printed = await page.evaluate(() => window.printed);
  expect(printed).toContain('00:00:37');
  expect(printed).toContain('Date of achievement: November 29, 2026');
  expect(printed).toContain('Certificate ID: ' + receipt.id);
  expect(printed.join(' ')).toContain('Nguyễn 李 مريم <img');
  expect(requests.find((call) => call.path === 'wyl_issue').data.p_session).toBe(
    requests.find((call) => call.path === 'wyl_start').data.p_session,
  );
  expect(requests.find((call) => call.path === 'wyl_issue').data).not.toHaveProperty('seconds');
  await expect(page.getByRole('button', { name: 'Share image' })).toBeHidden();
  const png = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  const pngFile = await png;
  expect(pngFile.suggestedFilename()).toBe('certificate-of-wasted-life.png');
  expect((await readFile(await pngFile.path())).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const pdf = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const pdfFile = await pdf;
  expect(pdfFile.suggestedFilename()).toBe('certificate-of-wasted-life.pdf');
  expect((await readFile(await pdfFile.path())).subarray(0, 5).toString()).toBe('%PDF-');
  await page.getByRole('button', { name: 'Copy site link' }).click();
  await expect(page.getByLabel('Site link')).toHaveValue('https://alexstiffler.github.io/waste-your-life/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('Signed out. Your timer is still running.')).toBeVisible();
});

test('cancelled or failed OAuth is recoverable and an expired account cannot issue', async ({ page, context }) => {
  const options = { cancel: true };
  await mock(context, options);
  await page.goto('./');
  await page.getByRole('button', { name: 'Claim your certificate' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Sign-in was cancelled. You can try again.')).toBeVisible();
  options.cancel = false;
  options.callbackError = 'server_error';
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Sign-in could not be completed. Try signing in again.')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('wyl-auth', JSON.stringify({
    access_token: 'expired', refresh_token: 'expired', expires_at: 1,
    user: { app_metadata: { provider: 'google' } },
  })));
  await page.reload();
  await page.getByRole('button', { name: 'Claim your certificate' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Issue certificate' })).toBeHidden();
});

test('authentication downtime keeps the anonymous session on the page', async ({ page, context }) => {
  const calls = await mock(context, { authOffline: true });
  await page.goto('./');
  await page.getByRole('button', { name: 'Claim your certificate' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Google sign-in is temporarily unavailable. You can try again.')).toBeVisible();
  expect(calls.some((call) => call.path === 'authorize')).toBe(false);
  await expect(timer(page)).not.toHaveText('00:00:00');
});

test('Google callback issues immediately and ranking publication is optional and removable', async ({ page, context }) => {
  const calls = await mock(context, { name: 'Ada García', issueTooSoonOnce: true });
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      canShare: { value: (data) => Boolean(data.files[0]?.type === 'image/png'), configurable: true },
      share: { value: async (data) => { window.sharedFile = { name: data.files[0].name, size: data.files[0].size }; }, configurable: true },
    });
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Claim your certificate' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByAltText(/Ada García/)).toBeVisible();
  await expect(page.getByLabel('Certificate name')).toBeHidden();
  expect(calls.filter((item) => item.path === 'wyl_issue')).toHaveLength(2);
  expect(calls.some((item) => item.path === 'wyl_rank_publish')).toBe(false);
  await page.getByLabel('Leaderboard nickname').fill('Night Shift');
  await page.getByRole('button', { name: 'Publish my time' }).click();
  await expect(page.getByText('Entry saved.', { exact: false })).toBeVisible();
  expect(calls.find((item) => item.path === 'wyl_rank_publish').data).toEqual({ p_certificate: receipt.id, p_name: 'Night Shift' });
  await page.getByRole('button', { name: 'Share image' }).click();
  const file = await page.evaluate(() => window.sharedFile);
  expect(file.name).toBe('certificate-of-wasted-life.png');
  expect(file.size).toBeGreaterThan(10_000);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('list', { name: 'Ranked participants' })).toContainText('Night Shift');
  await page.getByRole('button', { name: 'Join the leaderboard' }).click();
  await page.getByRole('button', { name: 'Remove my public entry' }).click();
  await expect(page.getByText('Your entry has been removed', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('No ranked sessions yet.', { exact: false })).toBeVisible();
});

test('largest supported world total fits a narrow phone', async ({ page, context }) => {
  await mock(context, { total: '9223372036854775807' });
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto('./');
  await expect(page.locator('#days')).toHaveText('106,751,991,167,300');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
