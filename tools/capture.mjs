import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// Capture only the author's published applications. During development, a JSON
// map may point selected products at their locally running equivalents.
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const overrides = JSON.parse(process.env.PORTFOLIO_PREVIEW_URLS || '{}');
const dest = fileURLToPath(new URL('../assets/', import.meta.url));
const base = 'https://ttkk-tk.github.io/';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.BROWSER_BIN || undefined,
});
const jobs = [
  {repo:'SlotMosaic',file:'slot',selector:'.sheet',ready:()=>document.getElementById('proof')?.textContent==='已证明最优'},
  {
    repo: 'BasinSketch',
    file: 'basin',
    selector: '#map',
    ready: () => document.querySelector('#status')?.textContent.includes('分析完成'),
  },
  {
    repo: 'BasinSketch',
    file: 'depth',
    selector: '#map',
    ready: () => document.querySelector('#status')?.textContent.includes('分析完成'),
    action: (p) => p.locator('[data-mode="depth"]').click(),
  },
  {
    repo: 'ToneWeft',
    file: 'tone',
    selector: '#plotWrap',
    ready: () => document.querySelector('#status')?.textContent.includes('处理完成'),
  },
  {
    repo: 'FrameQuarry',
    file: 'frame',
    selector: '.screen',
    ready: () => document.querySelector('#player')?.readyState >= 1,
    action: async (p) => {
      await p.locator('#player').evaluate(async (v) => {
        if (Math.abs(v.currentTime - 4) < 0.01) return;
        await new Promise((resolve, reject) => {
          v.addEventListener('seeked', resolve, { once: true });
          v.addEventListener('error', reject, { once: true });
          v.currentTime = 4;
        });
      });
    },
  },
  {
    repo: 'TraceTrellis',
    file: 'trace',
    selector: '.flame-panel',
    ready: () => document.querySelector('#status')?.textContent.includes('两份记录已读取'),
  },
  {
    repo: 'BranchGlass',
    path: 'bisect/index.html',
    file: 'branch',
    selector: '.history',
    ready: () => document.querySelectorAll('#graph circle').length >= 3,
  },
  {
    repo: 'QueueWeave',
    file: 'queue',
    selector: '.timeline',
    ready: () => document.querySelector('#status')?.textContent.includes('125'),
  },
  {
    repo: 'FolioDelta',
    path: 'figures.html',
    file: 'folio',
    selector: 'article.difference',
    ready: () => document.querySelectorAll('article.difference').length >= 2,
  },
];
async function capture(j) {
  const page = await browser.newPage({
    viewport: { width: 1240, height: 900 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  });
  try {
    const site = overrides[j.repo] || new URL(j.repo + '/', base).href;
    await page.goto(new URL(j.path || './', site).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(j.ready, null, { timeout: 45000 });
    if (j.action) await j.action(page);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    await page
      .locator(j.selector)
      .first()
      .screenshot({
        path: join(dest, j.file + '.jpg'),
        type: 'jpeg',
        quality: 87,
        animations: 'disabled',
      });
    console.log(j.repo, j.file + '.jpg');
  } catch (e) {
    throw new Error(j.repo + ' / ' + j.file + ': ' + e.message, { cause: e });
  } finally {
    await page.close();
  }
}
try {
  await mkdir(dest, { recursive: true });
  const selected = process.argv.slice(2);
  const pending = jobs.filter((j) => !selected.length || selected.includes(j.file));
  for (let i = 0; i < pending.length; i += 3) await Promise.all(pending.slice(i, i + 3).map(capture));
} finally {
  await browser.close();
}
