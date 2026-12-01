import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evidence, recordIssue, serverRequest } from '../tools/checks-action.mjs';

const sha = 'a'.repeat(40);
const iso = new Date().toISOString();
function terminal(kind) {
  const page = kind === 'pages';
  return {
    run: {
      id: 4,
      sha,
      attempt: 1,
      status: 'completed',
      conclusion: 'success',
      path: page ? 'dynamic/pages/pages-build-deployment' : '.github/workflows/test.yml',
    },
    jobsComplete: true,
    jobs: [{ id: 6, name: page ? 'deploy' : 'test', status: 'completed', conclusion: 'success' }],
  };
}
const sample = () => ({
  repo: 'FolioDelta',
  observedAt: iso,
  head: { sha },
  verification: terminal('test'),
  pages: terminal('pages'),
  demo: { code: 200 },
});

test('publication credentials reach only the exact API origin and redirects are disabled', async () => {
  const calls = [];
  const request = serverRequest('test-placeholder', async (url, opts) => {
    calls.push([url, opts.headers.get('Authorization'), opts.redirect, opts.headers.get('Cookie')]);
    return new Response(null, { status: 200 });
  });
  await request('https://api.github.com/repos/TTKK-TK/FolioDelta/commits/main');
  await request('https://ttkk-tk.github.io/FolioDelta/', {
    method: 'HEAD',
    headers: { Authorization: 'untrusted', Cookie: 'ignored' },
  });
  assert.equal(calls[0][1], 'Bearer test-placeholder');
  assert.deepEqual(calls[1].slice(1), [null, 'error', null]);
  assert.equal(calls[0][2], 'error');
  await assert.rejects(() => request('https://api.github.com.example.invalid/'));
  await assert.rejects(() => request('https://api.github.com:8080/'));
  await assert.rejects(() => request('http://api.github.com/'));
  await assert.rejects(() => request('https://ttkk-tk.github.io/', { method: 'POST' }));
});

test('only a public product GET retries an installation-scope failure without authentication', async () => {
  const auth = [];
  const request = serverRequest('test-placeholder', async (_, options) => {
    auth.push(options.headers.get('Authorization'));
    return auth.length === 1
      ? Response.json({ message: 'Resource not accessible by integration' }, { status: 403 })
      : Response.json({});
  });
  await request('https://api.github.com/repos/TTKK-TK/FolioDelta/actions/runs');
  await request('https://api.github.com/repos/TTKK-TK/FolioDelta/commits/main');
  assert.deepEqual(auth, ['Bearer test-placeholder', null, null]);
});

test('publication waits for exact terminal job and Pages evidence without turning observed failures green', () => {
  assert.equal(recordIssue(sample()), null);
  const pending = sample();
  pending.pages.run.status = 'in_progress';
  assert.match(recordIssue(pending), /still in_progress/);
  const stale = sample();
  stale.verification.run.sha = 'b'.repeat(40);
  assert.match(recordIssue(stale), /exact-head/);
  const missing = sample();
  missing.verification.jobsComplete = false;
  assert.match(recordIssue(missing), /job data/);
  const failed = sample();
  failed.verification.run.conclusion = 'failure';
  failed.verification.jobs[0].conclusion = 'failure';
  assert.equal(recordIssue(failed), null);
});

test('timestamps and ordering alone never create a snapshot commit', () => {
  const a = {
    version: 1,
    projects: { A: { observedAt: iso, jobs: [{ id: 2 }, { id: 1 }] }, B: { observedAt: iso } },
  };
  const b = {
    projects: {
      B: { observedAt: '2020-01-01' },
      A: { jobs: [{ id: 1 }, { id: 2 }], observedAt: '2020-01-01' },
    },
    version: 1,
  };
  assert.equal(evidence(a), evidence(b));
  b.projects.A.jobs[0].conclusion = 'failure';
  assert.notEqual(evidence(a), evidence(b));
});
