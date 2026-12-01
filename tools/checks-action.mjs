import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { projects } from '../data/projects.mjs';
import { assessment, createReader, pagesWorkflow, validId, validSha, workflows } from '../checks/model.mjs';

const repository = 'TTKK-TK/TTKK-TK.github.io';
const outputs = ['checks/snapshot.json', 'checks/index.html', 'checks/en/index.html'];
const productNames = projects.map((project) => project.repo);

export function serverRequest(token, send = fetch) {
  const anonymous = new Set();
  return async (input, options = {}) => {
    const url = new URL(input);
    if (
      url.username ||
      url.password ||
      !['https://api.github.com', 'https://ttkk-tk.github.io'].includes(url.origin)
    ) {
      throw Error('Unexpected destination for the verification reader');
    }
    const api = url.origin === 'https://api.github.com';
    const headers = new Headers(options.headers);
    headers.delete('Authorization');
    headers.delete('Cookie');
    const product = /^\/repos\/TTKK-TK\/([^/]+)\//.exec(url.pathname)?.[1];
    const method = options.method || 'GET';
    if (!api && method !== 'HEAD') throw Error('Demo probes must be HEAD requests');
    const settings = {
      ...options,
      method,
      headers,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    };
    if (api && token && !anonymous.has(product)) headers.set('Authorization', 'Bearer ' + token);
    const response = await send(url.href, settings);
    // Some installations can read public commit metadata across repositories but
    // cannot read their Actions jobs. Those public reads can run unauthenticated.
    if (
      api &&
      method === 'GET' &&
      productNames.includes(product) &&
      response.status === 403 &&
      headers.has('Authorization')
    ) {
      const info = await response
        .clone()
        .json()
        .catch(() => ({}));
      if (/resource not accessible by integration/i.test(info.message ?? '')) {
        anonymous.add(product);
        const clean = new Headers(headers);
        clean.delete('Authorization');
        return send(url.href, { ...settings, headers: clean });
      }
    }
    return response;
  };
}

export function recordIssue(record, now = Date.now()) {
  if (
    !validSha(record.head?.sha) ||
    record.error ||
    !Number.isFinite(Date.parse(record.observedAt)) ||
    Math.abs(now - Date.parse(record.observedAt)) > 10 * 60 * 1000
  )
    return 'missing head, fresh timestamp or API data';
  if (!Number.isInteger(record.demo?.code) || record.demo.code < 100 || record.demo.code > 599)
    return 'missing demo HTTP response';
  for (const kind of ['verification', 'pages']) {
    const lane = record[kind],
      run = lane?.run;
    const path = kind === 'pages' ? pagesWorkflow : '.github/workflows/' + workflows[record.repo];
    if (
      lane?.error ||
      lane?.jobsError ||
      !run ||
      run.sha !== record.head.sha ||
      run.path !== path ||
      !validId(run.id) ||
      !validId(run.attempt)
    )
      return kind + ': missing exact-head workflow evidence';
    if (run.status !== 'completed' || !run.conclusion) return kind + ': run is still ' + run.status;
    if (
      !lane.jobsComplete ||
      !Array.isArray(lane.jobs) ||
      lane.jobs.some(
        (job) =>
          !validId(job.id) || typeof job.name !== 'string' || job.status !== 'completed' || !job.conclusion,
      )
    )
      return kind + ': missing final job data';
    if (
      run.conclusion === 'success' &&
      (!lane.jobs.length || (kind === 'pages' && !lane.jobs.some((j) => j.name === 'deploy')))
    ) {
      return kind + ': successful workflow has no matching job evidence';
    }
  }
  return null;
}

export function evidence(snapshot) {
  // A fresh observation alone does not warrant an otherwise identical commit.
  function canonical(value, key) {
    if (Array.isArray(value)) {
      const entries = [...value];
      if (key === 'jobs' || key === 'history') entries.sort((a, b) => a.id - b.id);
      if (key === 'labels') entries.sort();
      return entries.map((item) => canonical(item));
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .filter((k) => !['observedAt', 'historyObservedAt'].includes(k))
          .map((k) => [k, canonical(value[k], k)]),
      );
    }
    return value;
  }
  return JSON.stringify(canonical(snapshot));
}

async function main() {
  const { GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REPOSITORY, GITHUB_SHA, CHECKS_GITHUB_TOKEN } = process.env;
  if (
    GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    GITHUB_REF !== 'refs/heads/main' ||
    GITHUB_REPOSITORY !== repository ||
    !validSha(GITHUB_SHA) ||
    !CHECKS_GITHUB_TOKEN
  )
    throw Error('Expected an explicit dispatch on the portfolio main branch.');
  const request = serverRequest(CHECKS_GITHUB_TOKEN);
  // Repo scripts and git inspections below do not inherit the publication token.
  delete process.env.CHECKS_GITHUB_TOKEN;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  if (git('rev-parse', 'HEAD').trim() !== GITHUB_SHA)
    throw Error('Checkout differs from the dispatched commit');
  const before = JSON.parse(await readFile(outputs[0], 'utf8'));
  const next = { version: 1, projects: {} };
  const reader = createReader({ request });
  let pending = [...productNames];
  for (let attempt = 0; attempt < 4 && pending.length; attempt++) {
    if (attempt) await sleep(30000);
    const retry = [];
    for (const name of pending) {
      const rec = await reader.capture(name);
      const issue = recordIssue(rec);
      console.log(
        name,
        rec.head?.sha ?? 'unobserved',
        issue ||
          [
            assessment(rec.head, rec.verification, 'verification'),
            assessment(rec.head, rec.pages, 'pages'),
            'HTTP ' + rec.demo.code,
          ].join(', '),
      );
      if (rec.error || rec.verification?.jobsError || rec.pages?.jobsError)
        throw Error('Public evidence unavailable for ' + name);
      next.projects[name] = rec;
      if (issue) retry.push(name);
    }
    pending = retry;
  }
  if (pending.length) throw Error('No snapshot committed. Incomplete records: ' + pending.join(', '));
  for (const name of productNames) {
    const head = await request('https://api.github.com/repos/TTKK-TK/' + name + '/commits/main', {
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!head.ok || (await head.json()).sha !== next.projects[name].head.sha)
      throw Error(name + ' main changed during collection');
  }
  if (evidence(before) === evidence(next)) {
    console.log('No substantive evidence changed; no commit created.');
    return;
  }
  await writeFile(outputs[0], JSON.stringify(next, null, 2) + '\n');
  for (const args of [
    ['tools/checks-build.mjs'],
    ['tools/checks-build.mjs', '--check'],
    ['--test', 'tests/checks.test.mjs'],
  ]) {
    execFileSync(process.execPath, args, { stdio: 'inherit' });
  }
  const changed = git('diff', '--name-only', '-z', 'HEAD').split('\0').filter(Boolean);
  if (!changed.length) return;
  if (
    changed.some((path) => !outputs.includes(path)) ||
    git('ls-files', '--others', '--exclude-standard').trim()
  ) {
    throw Error('Generated output extends beyond the three permitted files');
  }
  const additions = await Promise.all(
    changed.map(async (path) => ({
      path,
      contents: (await readFile(path)).toString('base64'),
    })),
  );
  // GitHub checks the expected parent while atomically creating and appending
  // the commit. An intervening push fails this operation instead of being overwritten.
  const response = await request('https://api.github.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      query:
        'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',
      variables: {
        input: {
          branch: { repositoryNameWithOwner: repository, branchName: 'main' },
          expectedHeadOid: GITHUB_SHA,
          message: { headline: 'Refresh verified public commit, job and Pages records for the portfolio' },
          fileChanges: { additions },
        },
      },
    }),
  });
  const data = await response.json();
  const sha = data.data?.createCommitOnBranch?.commit?.oid;
  if (!response.ok || data.errors?.length || !validSha(sha))
    throw Error('GitHub did not append the snapshot: ' + (data.errors?.[0]?.message ?? response.status));
  console.log('Parent ' + GITHUB_SHA + '; new snapshot commit ' + sha);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
