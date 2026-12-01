import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { projects } from '../data/projects.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
let server, browser;
async function baseURL() {
  if (process.env.CHECKS_TEST_URL) return new URL(process.env.CHECKS_TEST_URL);
  server = spawn(process.execPath, ['tools/serve.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const [out] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) });
  return new URL(String(out).match(/http:\/\/127\.0\.0\.1:\d+/)[0] + '/');
}

try {
  const base = await baseURL();
  browser = await chromium.launch({ executablePath: process.env.BROWSER_BIN || undefined, headless: true });
  const context = await browser.newContext({ viewport: { width: 1220, height: 900 } });
  const requests = [],
    errors = [];
  const A = 'a'.repeat(40),
    B = 'b'.repeat(40);
  const run = (id, pages) => ({
    id,
    name: pages ? 'pages build and deployment' : 'FolioDelta tests',
    path: pages ? 'dynamic/pages/pages-build-deployment' : '.github/workflows/test.yml',
    event: pages ? 'dynamic' : 'push',
    head_branch: 'main',
    head_sha: pages ? A : B,
    run_attempt: 1,
    status: 'completed',
    conclusion: 'success',
  });
  const succeed = (route, data) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(data),
      headers: { 'access-control-allow-origin': '*' },
    });
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (request.method() === 'HEAD' && url.href === 'https://ttkk-tk.github.io/FolioDelta/') {
      requests.push('HTTP probe');
      return route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } });
    }
    if (
      url.origin === base.origin &&
      (url.pathname.startsWith(base.pathname + 'checks/') || url.pathname.endsWith('favicon.ico'))
    ) {
      return route.continue();
    }
    if (url.origin === 'https://api.github.com') {
      requests.push(url.pathname);
      if (url.pathname === '/repos/TTKK-TK/FolioDelta/commits/main') return succeed(route, { sha: A });
      if (url.pathname === '/repos/TTKK-TK/FolioDelta/actions/runs')
        return succeed(route, { workflow_runs: [run(110, false), run(120, true)] });
      if (url.pathname.endsWith('/120/attempts/1/jobs'))
        return succeed(route, {
          total_count: 1,
          jobs: [
            { id: 201, run_id: 120, head_sha: A, name: 'deploy', status: 'completed', conclusion: 'success' },
          ],
        });
      if (url.pathname === '/repos/TTKK-TK/QueueWeave/commits/main')
        return route.fulfill({
          status: 429,
          headers: { 'access-control-allow-origin': '*', 'retry-after': '120' },
        });
    }
    errors.push('Unexpected request: ' + url.origin + url.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(new URL('checks/', base).href);
  await page.locator('#FolioDelta button[data-refresh]').waitFor();
  assert.equal(await page.locator('article[data-project]').count(), projects.length);
  assert.deepEqual(requests, []);
  await page.locator('#FolioDelta .lane').first().locator('summary').click();
  assert.match(
    await page.locator('#FolioDelta .run-detail a').first().getAttribute('href'),
    /github\.com\/TTKK-TK\/FolioDelta\/actions\/runs\//,
  );
  if (process.env.CHECKS_SCREENSHOTS) {
    await mkdir(process.env.CHECKS_SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: join(process.env.CHECKS_SCREENSHOTS, 'checks-desktop.png') });
  }
  await page.locator('#FolioDelta button[data-refresh]').click();
  await page.locator('#FolioDelta [data-state=other_commit]').waitFor();
  assert.equal(await page.locator('#FolioDelta [data-state=passed]').count(), 1);
  assert.equal(await page.locator('#FolioDelta footer').getByText('HTTP 503').count(), 1);
  const firstCalls = requests.length;
  await page.locator('#FolioDelta button[data-refresh]').click();
  assert.equal(requests.length, firstCalls);
  await page.locator('#QueueWeave button[data-refresh]').click();
  await page.locator('#QueueWeave .notice').waitFor();
  assert.match(await page.locator('#QueueWeave .notice').innerText(), /限流/);
  const limitedCalls = requests.length;
  await page.locator('#ToneWeft button[data-refresh]').click();
  assert.equal(requests.length, limitedCalls);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 820 });
    const english = new URL('checks/en/', base).href;
    await page.goto(english);
    await page.locator('article button[data-refresh]').first().waitFor();
    assert.equal(await page.locator('h1').innerText(), 'Project verification records');
    await page.locator('article').first().locator('.lane summary').first().click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  }
  assert.deepEqual(errors, []);
  const noJS = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = await noJS.newPage();
  await staticPage.goto(new URL('checks/', base).href);
  assert.equal(await staticPage.locator('article').count(), projects.length);
  assert.equal(await staticPage.locator('button[data-refresh]:visible').count(), 0);
  await staticPage.locator('#FolioDelta .lane summary').first().click();
  assert.ok((await staticPage.locator('#FolioDelta .jobs a:visible').count()) > 0);
  console.log(
    'PASS static Chinese and English records, no initial API call, exact-commit checks and independent HTTP response',
  );
  console.log(
    'PASS job links without JavaScript, on-demand refresh, rate-limit cooldown and 320/390px layouts',
  );
} finally {
  try {
    await browser?.close();
  } finally {
    server?.kill();
  }
}
