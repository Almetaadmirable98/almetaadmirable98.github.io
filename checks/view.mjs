import { assessment, demoURL, repoURL, validId, validSha, workflows } from './model.mjs';

const words = {
  zh: {
    test: '项目测试',
    pages: 'Pages 部署',
    jobs: '运行与任务',
    history: '其他提交的测试',
    source: '源码',
    evidence: '复核方法',
    demo: '演示入口',
    refresh: '重新读取',
    observed: '记录时间',
    head: '采集时的 main',
    unknown: '尚无记录',
    at: '运行更新时间',
    code: '工作流定义',
    list: '所有运行',
    missingJobs: '未取得完整任务列表',
    http: '入口响应',
    noHttp: '未取得 HTTP 响应',
    previous: '当时的工作流结论',
    api: 'GitHub 返回',
    limited: 'GitHub 限流，稍后可重试',
    not_found: '未找到公开记录',
    network: '网络读取失败',
    httpError: '接口读取失败',
    states: {
      passed: '该提交通过',
      other_commit: '来自其他提交',
      missing: '未找到对应运行',
      running: '尚在运行',
      failed: '未通过',
      cancelled: '已取消',
      incomplete: '未完整完成',
      partial: '有任务未通过或跳过',
      jobs_unknown: '任务明细未核实',
      deploy_unknown: '部署任务未核实',
      unavailable: '未能读取',
      unobserved: '未核实',
    },
    results: {
      success: '成功',
      failure: '失败',
      skipped: '已跳过',
      cancelled: '已取消',
      timed_out: '超时',
      action_required: '需要处理',
      neutral: '中性结论',
      queued: '排队中',
      in_progress: '运行中',
      waiting: '等待中',
      pending: '待处理',
      requested: '已请求',
      stale: '失效',
      startup_failure: '启动失败',
    },
  },
  en: {
    test: 'Project tests',
    pages: 'Pages deployment',
    jobs: 'Run and jobs',
    history: 'Tests for other commits',
    source: 'Source',
    evidence: 'How to reproduce',
    demo: 'Live demo',
    refresh: 'Refresh record',
    observed: 'Observed',
    head: 'Observed main',
    unknown: 'No record yet',
    at: 'Run updated',
    code: 'Workflow source',
    list: 'All runs',
    missingJobs: 'Full job list unavailable',
    http: 'Demo response',
    noHttp: 'No HTTP response observed',
    previous: 'Recorded workflow result',
    api: 'GitHub reported',
    limited: 'GitHub rate limit reached',
    not_found: 'Public record not found',
    network: 'Network request failed',
    httpError: 'API request failed',
    states: {
      passed: 'Passed for this commit',
      other_commit: 'Different commit',
      missing: 'No matching run found',
      running: 'In progress',
      failed: 'Failed',
      cancelled: 'Cancelled',
      incomplete: 'Incomplete',
      partial: 'Jobs skipped or incomplete',
      jobs_unknown: 'Jobs not verified',
      deploy_unknown: 'Deployment job not verified',
      unavailable: 'Unavailable',
      unobserved: 'Unverified',
    },
    results: {
      success: 'Success',
      failure: 'Failure',
      skipped: 'Skipped',
      cancelled: 'Cancelled',
      timed_out: 'Timed out',
      action_required: 'Action required',
      neutral: 'Neutral',
      queued: 'Queued',
      in_progress: 'In progress',
      waiting: 'Waiting',
      pending: 'Pending',
      requested: 'Requested',
      stale: 'Stale',
      startup_failure: 'Startup failure',
    },
  },
};

export const escapeHTML = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const link = (url, label) => `<a href="${escapeHTML(url)}">${escapeHTML(label)}</a>`;
const time = (value) =>
  value && Number.isFinite(Date.parse(value))
    ? `<time datetime="${escapeHTML(value)}">${new Date(value).toISOString().replace('T', ' ').slice(0, 19)} UTC</time>`
    : '—';
const runURL = (repo, id) => repoURL(repo) + '/actions/runs/' + id;
const attemptURL = (repo, run) =>
  runURL(repo, run.id) + (validId(run.attempt) ? '/attempts/' + run.attempt : '');
const resultText = (item, copy) =>
  copy.results[item.conclusion || item.status] || item.conclusion || item.status || copy.unknown;
export const retryMessage = (err, locale) => {
  if (!err) return '';
  const t = words[locale];
  const label = t[err.kind === 'http' ? 'httpError' : err.kind] ?? t.network;
  return (
    label +
    (err.code ? ' · HTTP ' + err.code : '') +
    (err.retryAt ? ' · ' + new Date(err.retryAt).toISOString().slice(11, 19) + ' UTC' : '')
  );
};

function channelHTML(record, kind, locale) {
  const t = words[locale],
    repo = record.repo,
    lane = record[kind];
  const name = kind === 'verification' ? t.test : t.pages;
  const state = assessment(record.head, lane, kind);
  const run = lane?.run;
  let detail = '';
  if (run && validId(run.id)) {
    const base = runURL(repo, run.id);
    detail = `<p>${link(attemptURL(repo, run), run.name || '#' + run.id)} · ${escapeHTML(resultText(run, t))}</p>
      <p class="mono">${validSha(run.sha) ? link(repoURL(repo) + '/commit/' + run.sha, run.sha) : '—'}</p>
      <p class="minor">${t.at} · ${time(run.updatedAt)}</p>`;
    if (lane.jobs?.length) {
      detail +=
        '<ul class="jobs">' +
        lane.jobs
          .filter((j) => validId(j.id))
          .map(
            (j) =>
              `<li>${link(base + '/job/' + j.id, j.name)} <span>${escapeHTML(resultText(j, t))}</span>
              ${j.labels?.length ? '<small>' + escapeHTML(j.labels.join(' · ')) + '</small>' : ''}</li>`,
          )
          .join('') +
        '</ul>';
    }
    if (!lane.jobsComplete && run.sha === record.head?.sha) detail += `<p class="minor">${t.missingJobs}</p>`;
    if (lane.jobsError) detail += `<p class="minor">${escapeHTML(retryMessage(lane.jobsError, locale))}</p>`;
  }
  const file = kind === 'verification' ? workflows[repo] : 'pages/pages-build-deployment';
  detail += '<p class="minor">' + link(repoURL(repo) + '/actions/workflows/' + file, t.list);
  if (kind === 'verification' && validSha(record.head?.sha)) {
    detail += ' · ' + link(repoURL(repo) + '/blob/' + record.head.sha + '/.github/workflows/' + file, t.code);
  }
  detail += '</p>';
  return `<section class="lane"><h3>${name}</h3><p class="state" data-state="${state}">${t.states[state]}</p>
    <details><summary>${t.jobs}</summary><div class="run-detail">${detail}</div></details></section>`;
}

export function cardHTML(record, meta, locale) {
  const t = words[locale],
    repo = record.repo;
  if (!Object.hasOwn(workflows, repo)) throw Error('Unknown project');
  const base = repoURL(repo);
  const sha = record.head?.sha;
  const site = demoURL(repo);
  const safePath = (p) =>
    typeof p === 'string' && /^(?:[\w.-]+\/)*[\w.-]*$/.test(p) && !p.split('/').includes('..');
  const proof =
    validSha(sha) && safePath(meta.evidence) && meta.evidence
      ? ' · ' + link(base + '/blob/' + sha + '/' + meta.evidence, t.evidence)
      : '';
  const metadata = `data-project="${repo}" data-name="${escapeHTML(meta.title)}" data-proof="${escapeHTML(meta.evidence || '')}" data-path="${escapeHTML(meta.path || '')}"`;
  let history = '';
  if (record.history?.length)
    history = `<details class="history"><summary>${t.history}</summary><ul>${record.history
      .map(
        (r) =>
          `<li>${link(attemptURL(repo, r), r.sha.slice(0, 12))} · ${escapeHTML(resultText(r, t))} · ${time(r.updatedAt)}</li>`,
      )
      .join(
        '',
      )}</ul><p class="minor">${t.observed} · ${time(record.historyObservedAt || record.observedAt)}</p></details>`;
  const headLine = validSha(sha) ? link(base + '/commit/' + sha, sha) : t.unknown;
  const demoPath = safePath(meta.path) ? meta.path : '';
  return `<article id="${repo}" ${metadata}>
    <header><div><h2><a href="#${repo}">${repo}</a></h2><p>${escapeHTML(meta.title)}</p></div>
    <button type="button" data-refresh hidden>${t.refresh}</button></header>
    <div class="record"><p>${t.observed} · ${time(record.observedAt)}</p><p>${t.head} · <span class="mono">${headLine}</span></p></div>
    ${record.error ? '<p class="notice">' + escapeHTML(retryMessage(record.error, locale)) + '</p>' : ''}
    <div class="lanes">${channelHTML(record, 'verification', locale)}${channelHTML(record, 'pages', locale)}</div>
    <footer><p>${link(base, t.source)}${proof} · ${link(site + demoPath, t.demo)}</p>
    <p class="minor">${record.demo?.code ? `${t.http} · ${link(site, 'HTTP ' + record.demo.code)}` : t.noHttp}</p></footer>
    ${history}</article>`;
}
