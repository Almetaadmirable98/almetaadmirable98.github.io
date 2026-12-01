import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { render, build } from '../tools/build.mjs';
import { projects, categories } from '../data/projects.mjs';

test('committed Chinese and English pages exactly match their source data', async () =>
  await build(true));
test('each project has a real screenshot, its own source and method, and both localized pages', async () => {
  assert.equal(new Set(projects.map((p) => p.repo)).size, projects.length);
  const zh = render('zh'),
    en = render('en');
  for (const p of projects) {
    assert.ok(categories[p.category]);
    const bytes = await readFile(new URL('../assets/' + p.image + '.jpg', import.meta.url));
    assert.equal(bytes.readUInt16BE(0), 0xffd8);
    assert.ok(bytes.length >= 6000);
    for (const [locale, html] of [
      ['zh', zh],
      ['en', en],
    ]) {
      assert.ok(html.includes(p[locale].title));
      assert.ok(html.includes(p[locale].alt));
      assert.ok(html.includes('https://ttkk-tk.github.io/' + p.repo + '/' + p.path + '"'));
      assert.ok(html.includes('https://github.com/TTKK-TK/' + p.repo + '/blob/main/' + p.evidence));
    }
  }
});
test('all demos and verification links are present before JavaScript runs', () => {
  for (const lang of ['zh', 'en']) {
    const html = render(lang);
    assert.equal((html.match(/<article class="project"/g) || []).length, projects.length);
    assert.equal((html.match(/<th scope="row"/g) || []).length, projects.length);
    assert.match(html, /<noscript>/);
    assert.doesNotMatch(html, /<script[^>]*src="https?:/);
    const categoryTotals = Object.keys(categories).map(
      (k) => projects.filter((p) => p.category === k).length
    );
    assert.equal(
      categoryTotals.reduce((sum, n) => sum + n, 0),
      projects.length
    );
  }
});
