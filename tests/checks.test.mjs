import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  assessment,
  createReader,
  pagesWorkflow,
  previousRuns,
  retryTime,
  selectRun,
} from '../checks/model.mjs';
import { cardHTML } from '../checks/view.mjs';
import { projects } from '../data/projects.mjs';

const head = { sha: 'a'.repeat(40) };
const older = 'b'.repeat(40);
const stamp = '2026-01-02T10:30:00Z';
const commit = { sha: head.sha, commit: { committer: { date: stamp } } };
const sample = (id, sha = head.sha, path = '.github/workflows/test.yml') => ({
  id,
  name: path === pagesWorkflow ? 'Pages' : 'Verify',
  head_sha: sha,
  head_branch: 'main',
  path,
  event: path === pagesWorkflow ? 'dynamic' : 'push',
  status: 'completed',
  conclusion: 'success',
  run_attempt: 1,
  updated_at: stamp,
});
const result = (kind = 'test') => ({
  run: {
    id: 4,
    sha: head.sha,
    name: 'run',
    attempt: 1,
    status: 'completed',
    conclusion: 'success',
    updatedAt: stamp,
  },
  jobs: [{ id: 9, name: kind, status: 'completed', conclusion: 'success' }],
  jobsComplete: true,
});
const rawJob = (id, run_id, name) => ({
  id,
  run_id,
  head_sha: head.sha,
  run_attempt: 1,
  name,
  status: 'completed',
  conclusion: 'success',
});
const json = (body, init) => Response.json(body, init);

test('only the configured workflow and main branch count; matching commit precedes stale results', () => {
  const rows = [
    sample(4),
    sample(8, older),
    sample(9, head.sha, pagesWorkflow),
    { ...sample(12), event: 'pull_request' },
    { ...sample(15), head_branch: 'experiment' },
    sample(21, head.sha, '.github/workflows/release.yml'),
  ];
  assert.equal(selectRun('FolioDelta', 'verification', rows, head.sha).id, 4);
  assert.equal(selectRun('FolioDelta', 'pages', rows, head.sha).id, 9);
  assert.equal(selectRun('FolioDelta', 'verification', rows, 'c'.repeat(40)).id, 8);
  assert.deepEqual(
    previousRuns('FolioDelta', [...rows, sample(7, older)], head.sha).map((x) => x.id),
    [8],
  );
});

test('green requires the same commit, final success and complete observed successful jobs', () => {
  const r = result();
  assert.equal(assessment(head, r, 'verification'), 'passed');
  assert.equal(assessment(head, { ...r, run: { ...r.run, sha: older } }, 'verification'), 'other_commit');
  assert.equal(assessment(head, { ...r, jobs: [] }, 'verification'), 'jobs_unknown');
  assert.equal(assessment(head, { ...r, jobsComplete: false }, 'verification'), 'jobs_unknown');
  assert.equal(
    assessment(head, { ...r, jobs: [{ ...r.jobs[0], conclusion: 'skipped' }] }, 'verification'),
    'partial',
  );
  assert.equal(
    assessment(head, { ...r, run: { ...r.run, conclusion: 'cancelled' } }, 'verification'),
    'cancelled',
  );
  assert.equal(
    assessment(head, { ...r, run: { ...r.run, conclusion: 'timed_out' } }, 'verification'),
    'failed',
  );
  assert.equal(
    assessment(head, { ...r, run: { ...r.run, status: 'queued', conclusion: null } }, 'verification'),
    'running',
  );
  assert.equal(
    assessment(head, { ...r, run: { ...r.run, status: undefined } }, 'verification'),
    'incomplete',
  );
  assert.equal(assessment(head, r, 'pages'), 'deploy_unknown');
  assert.equal(assessment(head, result('deploy'), 'pages'), 'passed');
  assert.equal(assessment(null, r, 'verification'), 'unobserved');
});

test('rerun job lists must belong to the selected run, SHA and attempt and cannot be truncated', async () => {
  const calls = [];
  const request = async (url, init) => {
    calls.push(url);
    assert.equal(init.credentials, 'omit');
    if (url.endsWith('/commits/main')) return json(commit);
    if (url.includes('/actions/runs?'))
      return json({ workflow_runs: [sample(11), sample(12, head.sha, pagesWorkflow)] });
    if (url.includes('/11/attempts/1/jobs'))
      return json({
        total_count: 3,
        jobs: [
          rawJob(20, 11, 'Native'),
          { ...rawJob(21, 11, 'Other'), head_sha: older },
          { ...rawJob(22, 11, 'Wrong attempt'), run_attempt: 2 },
        ],
      });
    if (url.includes('/12/attempts/1/jobs'))
      return json({ total_count: 1, jobs: [rawJob(30, 12, 'deploy')] });
    assert.equal(url, 'https://ttkk-tk.github.io/FolioDelta/');
    assert.equal(init.method, 'HEAD');
    return new Response(null, { status: 503 });
  };
  const record = await createReader({ request, clock: () => Date.parse(stamp) }).capture('FolioDelta');
  assert.equal(calls.length, 5);
  assert.equal(assessment(record.head, record.verification, 'verification'), 'jobs_unknown');
  assert.deepEqual(
    record.verification.jobs.map((j) => j.name),
    ['Native'],
  );
  assert.equal(assessment(record.head, record.pages, 'pages'), 'passed');
  assert.equal(record.demo.code, 503);
});

test('primary and secondary rate limits block subsequent API calls and existing successes are not inferred', async () => {
  for (const response of [
    () =>
      json(
        { message: 'API rate limit exceeded' },
        { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1000' } },
      ),
    () => json({ message: 'Secondary rate limit' }, { status: 403 }),
    () => json({}, { status: 429, headers: { 'Retry-After': '90' } }),
  ]) {
    let calls = 0;
    const reader = createReader({
      clock: () => 100000,
      request: async () => {
        calls++;
        return response();
      },
    });
    assert.equal((await reader.capture('FrameQuarry')).error.kind, 'limited');
    const next = await reader.capture('ToneWeft');
    assert.equal(next.head, null);
    assert.equal(next.error.kind, 'limited');
    assert.equal(calls, 1);
    assert.ok(reader.blockedUntil() >= 160000);
  }
  assert.equal(retryTime(new Headers({ 'Retry-After': '90' }), 100000), 190000);
});

test('missing, stale and untrusted job labels render with links but no fabricated success', () => {
  const record = {
    repo: 'FolioDelta',
    head,
    observedAt: stamp,
    verification: result(),
    pages: { run: null },
    demo: null,
  };
  record.verification.run.sha = older;
  record.verification.jobs[0].name = '<img src=x onerror=alert(1)>';
  const html = cardHTML(record, { title: 'A&B', evidence: 'docs/FIGURES.md', path: 'workbench/' }, 'zh');
  assert.match(html, /来自其他提交/);
  assert.match(html, /未找到对应运行/);
  assert.ok(!html.includes('data-state="passed"'));
  assert.ok(!html.includes('<img src=x'));
  assert.match(html, /&lt;img/);
  assert.ok(html.includes('commit/' + head.sha));
});

test('checked-in snapshot records and generated no-JavaScript pages use the portfolio catalog', async () => {
  const data = JSON.parse(await readFile(new URL('../checks/snapshot.json', import.meta.url), 'utf8'));
  assert.deepEqual(new Set(Object.keys(data.projects)), new Set(projects.map((p) => p.repo)));
  for (const file of ['index.html', 'en/index.html']) {
    const html = await readFile(new URL('../checks/' + file, import.meta.url), 'utf8');
    for (const project of projects) {
      const item = data.projects[project.repo];
      assert.ok(Number.isFinite(Date.parse(item.observedAt)));
      assert.ok(html.includes('data-project="' + project.repo + '"'));
      if (item.head) assert.ok(html.includes(item.head.sha));
    }
  }
});
