import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { projects } from '../data/projects.mjs';
import { cardHTML, escapeHTML } from '../checks/view.mjs';
import { workflows } from '../checks/model.mjs';

const dir = fileURLToPath(new URL('../checks/', import.meta.url));
const snapshot = JSON.parse(await readFile(join(dir, 'snapshot.json'), 'utf8'));
if (snapshot.version !== 1) throw Error('Unknown checks snapshot schema');
const catalog = projects;
const labels = {
  zh: {
    lang: 'zh-CN',
    parent: '../',
    file: 'index.html',
    css: './',
    other: 'English',
    otherURL: './en/',
    title: '作品验证记录',
    back: '作品集',
    intro: '从一个公开提交出发，核对它运行过哪些测试、网站有没有部署，以及演示入口当时能否打开。',
    guide: '怎样读这页',
    explanation:
      '“该提交通过”要求运行与所列 main 提交完全一致，全部已返回的任务成功且列表完整。Pages 还需出现成功的部署任务。HTTP 状态只表示演示入口的响应。测试覆盖各仓库列出的样例与条件。',
    refresh: '本页先显示保存的记录。点单个项目的「重新读取」才会访问 GitHub。',
    raw: '下载记录 JSON',
    top: '回到顶部',
    skip: '跳到项目记录',
  },
  en: {
    lang: 'en',
    parent: '../../en/',
    file: 'en/index.html',
    css: '../',
    other: '中文',
    otherURL: '../',
    title: 'Project verification records',
    back: 'Portfolio',
    intro:
      'Start with a public commit and inspect its test jobs, Pages deployment and the HTTP response from its live demo.',
    guide: 'Reading a record',
    explanation:
      'A pass requires the exact main commit, a successful run and a complete list of successful jobs. Pages also needs a successful deploy job. The HTTP check records the demo entry point’s response. Automated tests cover the fixtures and conditions documented by each project.',
    refresh: 'The saved records load first. Refreshing a project contacts GitHub only for that project.',
    raw: 'Download snapshot JSON',
    top: 'Back to top',
    skip: 'Skip to project records',
  },
};

for (const locale of ['zh', 'en']) {
  const t = labels[locale];
  const cards = catalog
    .map((project) => {
      if (!Object.hasOwn(workflows, project.repo)) throw Error('Unknown project: ' + project.repo);
      const data = snapshot.projects[project.repo] || { repo: project.repo };
      if (data.repo !== project.repo) throw Error('Snapshot repository mismatch');
      return cardHTML(
        data,
        { title: project[locale].title, evidence: project.evidence, path: project.path },
        locale,
      );
    })
    .join('\n');
  const jump = catalog
    .map((p) => '<a href="#' + escapeHTML(p.repo) + '">' + escapeHTML(p.repo) + '</a>')
    .join('');
  const html = `<!doctype html>
<html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f6f5ee"><meta name="description" content="${escapeHTML(t.intro)}">
<title>${t.title} · TTKK-TK</title><link rel="stylesheet" href="${t.css}style.css">
<script type="module" src="${t.css}app.mjs"></script></head>
<body><a class="skip" href="#records">${t.skip}</a><header class="mast" id="top"><div class="wrap">
<a class="wordmark" href="${t.parent}">TTKK–TK</a><nav><a href="${t.parent}">${t.back}</a><a href="${t.otherURL}">${t.other}</a></nav></div></header>
<main class="wrap"><section class="intro"><h1>${t.title}</h1><p>${t.intro}</p></section>
<details class="guide"><summary>${t.guide}</summary><p>${t.explanation}</p></details>
<nav class="jump" aria-label="${t.title}">${jump}</nav><p class="refresh-note" id="live" role="status" aria-live="polite">${t.refresh}</p>
<div id="records">${cards}</div></main><footer class="bottom wrap"><a href="${t.css}snapshot.json" download>${t.raw}</a><a href="#top">${t.top} ↑</a></footer></body></html>\n`.replace(/^[ \t]+$/gm, '');
  const path = join(dir, t.file);
  if (process.argv.includes('--check')) {
    if ((await readFile(path, 'utf8')) !== html) throw Error('Stale checks page: ' + t.file);
  } else {
    if (locale === 'en') await mkdir(join(dir, 'en'), { recursive: true });
    await writeFile(path, html);
  }
}
