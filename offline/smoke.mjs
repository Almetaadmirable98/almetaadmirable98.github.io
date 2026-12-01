import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (process.argv.length !== 4) throw Error('Usage: node offline/smoke.mjs LAUNCHER SITE_DIRECTORY');
const site = resolve(process.argv[3]);
const server = spawn(resolve(process.argv[2]), ['--no-browser', '--site', site], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let browser;
try {
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) });
  const base = new URL(String(line).trim());
  assert.equal(base.hostname, '127.0.0.1');
  assert.ok(base.port);
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.BROWSER_BIN || undefined,
    args: [
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1240, height: 900 },
    acceptDownloads: true,
  });
  const blocked = [],
    errors = [],
    seen = [];
  await context.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (
      !['data:', 'blob:'].includes(url.protocol) &&
      (url.origin !== base.origin || req.method() !== 'GET')
    ) {
      blocked.push(req.method() + ' ' + url.origin);
      return route.abort();
    }
    seen.push(url.pathname);
    return route.continue();
  });
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  const page = await context.newPage();
  async function go(path) {
    await page.goto(new URL(path, base).href);
  }
  async function waitText(id, text) {
    await page.waitForFunction(
      ([id, t]) => document.getElementById(id)?.textContent.includes(t),
      [id, text],
      { timeout: 60000 }
    );
  }
  await go('/');
  const links = await page.locator('.project a.shot').evaluateAll((nodes) => nodes.map((a) => a.href));
  assert.equal(links.length, 7);
  assert.ok(links.every((url) => new URL(url).origin === base.origin));
  await go('/en/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await go('/BasinSketch/contrast/');
  await waitText('moved', '25');
  await go('/BasinSketch/');
  await waitText('deepest', '73.51');
  await go('/ToneWeft/');
  await waitText('status', '处理完成');
  assert.match(await page.locator('#dbChange').innerText(), /30\.00/);
  await page.locator('[data-audio="after"]').click();
  await page.waitForFunction(() => document.querySelector('audio').duration === 8);
  await go('/FrameQuarry/transitions/');
  await waitText('hit', '4');
  assert.equal(await page.locator('#soft button').count(), 2);
  await go('/BranchGlass/recovery/');
  await page.locator('#accident').click();
  assert.ok((await page.locator('#graph li').count()) > 0);
  await go('/QueueWeave/');
  await waitText('status', '125 张工单');
  await go('/TraceTrellis/');
  await waitText('status', '两份记录已读取');
  await go('/FolioDelta/workbench/');
  await page
    .locator('#before')
    .setInputFiles(join(site, 'FolioDelta/examples/figures/figure-before.docx'));
  await page
    .locator('#after')
    .setInputFiles(join(site, 'FolioDelta/examples/figures/figure-after.docx'));
  await page.locator('#go').click();
  await page.locator('#result').waitFor({ state: 'visible', timeout: 90000 });
  const download = page.waitForEvent('download');
  await page.locator('#downloadJSON').click();
  const json = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  assert.equal(json.summary.modified, 2);
  await page.locator('#before').setInputFiles(join(site, 'FolioDelta/examples/before.docx'));
  await page.locator('#after').setInputFiles(join(site, 'FolioDelta/examples/after.docx'));
  const previous = await page.locator('#downloadWord').getAttribute('href');
  await page.locator('#go').click();
  await page.waitForFunction(
    (old) => {
      const a = document.querySelector('#downloadWord');
      return a?.href?.startsWith('blob:') && a.getAttribute('href') !== old;
    },
    previous,
    { timeout: 90000 }
  );
  const review = page.waitForEvent('download');
  await page.locator('#downloadWord').click();
  const reviewBytes = await readFile(await (await review).path());
  assert.deepEqual(reviewBytes, await readFile(join(site, 'FolioDelta/examples/review.docx')));
  assert.ok(seen.some((p) => p.endsWith('pyodide-0.29.5.tgz')));
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: seven applications, both languages, audio playback and two real DOCX figures with loopback GETs only.'
  );
} finally {
  await browser?.close();
  server.kill();
}
