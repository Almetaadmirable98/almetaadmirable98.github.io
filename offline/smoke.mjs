import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.BROWSER_ENGINE || 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(engine)) throw Error('Unsupported browser engine.');
if (process.argv.length !== 4) throw Error('Usage: node offline/smoke.mjs LAUNCHER SITE_DIRECTORY');
const site = resolve(process.argv[3]);
const server = spawn(resolve(process.argv[2]), ['--no-browser', '--site', site], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const denyProxy = createServer((req, res) => {
  res.writeHead(403);
  res.end();
});
denyProxy.on('connect', (req, socket) =>
  socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
);
let browser;
let activePath = '/';
try {
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) });
  const base = new URL(String(line).trim());
  assert.equal(base.hostname, '127.0.0.1');
  assert.ok(base.port);
  denyProxy.listen(0, '127.0.0.1');
  await once(denyProxy, 'listening');
  browser = await playwright[engine].launch({
    headless: true,
    executablePath: process.env.BROWSER_BIN || undefined,
    proxy: { server: 'http://127.0.0.1:' + denyProxy.address().port, bypass: '127.0.0.1,localhost' },
    args:
      engine === 'chromium'
        ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']
        : [],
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
    activePath = path;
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
  const inventory = JSON.parse(await readFile(join(site, '..', 'SOURCES.json'), 'utf8'));
  const projectCount = inventory.repositories.filter((r) => r.repository !== 'TTKK-TK.github.io').length;
  assert.equal(links.length, projectCount);
  assert.ok(links.every((url) => new URL(url).origin === base.origin));
  await go('/en/');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  if (projectCount >= 8) {
    await go('/about.html');
    assert.equal(await page.locator('main li a').count(), projectCount);
    await go('/checks/');
    assert.ok((await page.title()).length > 0);
    await go('/SlotMosaic/');
    await waitText('moveCount', '3 场');
    await page.locator('#tradeRun').click();
    await page.waitForFunction(() => document.querySelectorAll('#tradePoints button').length === 3);
    await go('/SlotMosaic/resilience/');
    await waitText('notice', '已完成');
    await waitText('tested', '59 / 59');
  }
  await go('/BasinSketch/contrast/');
  await waitText('moved', '25');
  await go('/BasinSketch/');
  await waitText('deepest', '73.51');
  if (projectCount >= 8) {
    await page.locator('#file').setInputFiles(join(site, 'BasinSketch/examples/terrace-utm.tif'));
    await waitText('status', 'terrace-utm.tif');
    await waitText('valid', '764');
    await go('/BasinSketch/storage/');
    await waitText('count', '5');
    await waitText('total', '6,992,531');
  }
  await go('/ToneWeft/');
  await waitText('status', '处理完成');
  assert.match(await page.locator('#dbChange').innerText(), /30\.00/);
  await page.locator('[data-audio="after"]').click();
  await page.waitForFunction(() => {
    const a = document.querySelector('audio');
    return (
      a.duration === 8 &&
      a.readyState >= 1 &&
      (a.currentSrc.startsWith('blob:') || a.currentSrc.endsWith('/assets/demo-filtered.wav'))
    );
  });
  await go('/FrameQuarry/transitions/');
  await waitText('hit', '4');
  assert.equal(await page.locator('#soft button').count(), 2);
  if (projectCount >= 8) {
    await go('/FrameQuarry/cues/');
    await page.waitForFunction(() => !document.querySelector('#preview').disabled);
    await page.locator('#preview').click();
    await waitText('matchCount', '3 / 3');
  }
  await go('/BranchGlass/recovery/');
  await page.locator('#accident').click();
  assert.ok((await page.locator('#graph li').count()) > 0);
  await go('/QueueWeave/');
  await waitText('status', '125 张工单');
  if (projectCount >= 8) {
    await go('/QueueWeave/shifts/');
    await page.waitForFunction(() => document.querySelectorAll('#tickets tr').length === 13);
  }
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
    'PASS ' +
      engine +
      ': portfolio applications, both languages, audio playback and two real DOCX figures with loopback GETs only.'
  );
} catch (e) {
  throw new Error('Offline ' + engine + ' check failed at ' + activePath + ': ' + e.message, {
    cause: e,
  });
} finally {
  await browser?.close();
  denyProxy.closeAllConnections();
  denyProxy.close();
  server.kill();
}
