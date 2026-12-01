import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { projects } from '../data/projects.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
let base = process.env.PORTFOLIO_TEST_URL,
  server,
  browser;
try {
  if (!base) {
    server = spawn(process.execPath, ['tools/serve.mjs'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) });
    base = String(line).match(/http:\/\/[^\s]+/)[0];
  }
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.BROWSER_BIN || undefined,
  });
  const errors = [],
    outgoing = [];
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    deviceScaleFactor: 1,
  });
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  context.on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(base).origin) outgoing.push(r.url());
  });
  const page = await context.newPage();
  await page.goto(base);
  const cards = page.locator('.project:visible');
  assert.equal(await cards.count(), projects.length);
  await page.locator('#divider').fill('79');
  assert.equal(await page.locator('.stage').evaluate((e) => e.style.getPropertyValue('--split')), '79%');
  await page.locator('[data-filter="media"]').click();
  assert.equal(await cards.count(), projects.filter(p=>p.category==='media').length);
  await page.locator('#query').fill('FFT');
  assert.equal(await cards.count(), 1);
  await page.locator('#query').fill('not-a-project');
  assert.ok(await page.locator('#empty').isVisible());
  await page.locator('#reset').click();
  assert.equal(await cards.count(), projects.length);
  await page.locator('[data-filter="media"]').click();
  await page.locator('#verification a[href="#project-BasinSketch"]').click();
  assert.ok(await page.locator('#project-BasinSketch').isVisible());
  await page.locator('a[hreflang="en"]').click();
  await page.waitForURL('**/en/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await page.locator('#query').fill('WAV');
  assert.equal(await cards.count(), 1);
  await page.locator('a[hreflang="zh-CN"]').click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('[data-filter="model"]').click();
    assert.equal(await cards.count(), projects.filter(p=>p.category==='model').length);
    await page.locator('[data-filter="all"]').click();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(outgoing, []);
  await context.close();
  const plain = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 320, height: 799 },
  });
  const noJS = await plain.newPage();
  await noJS.goto(base);
  assert.equal(await noJS.locator('.project:visible').count(), projects.length);
  assert.equal(await noJS.locator('.filters').isVisible(), false);
  assert.ok(await noJS.locator('#verification table').isVisible());
  await plain.close();
  console.log(
    'Both languages, all project links, filters, keyboard slider, 320/390 px layouts and script-free navigation passed.'
  );
} finally {
  await browser?.close();
  server?.kill();
}
