// Only these repositories and their normal main-branch verification workflows are in scope.
export const workflows = Object.freeze({
  ToneWeft: 'verify.yml',
  BasinSketch: 'ci.yml',
  FrameQuarry: 'test.yml',
  QueueWeave: 'test.yml',
  FolioDelta: 'test.yml',
  BranchGlass: 'test.yml',
  TraceTrellis: 'test.yml',
  SlotMosaic: 'ci.yml',
});
export const owner = 'TTKK-TK';
export const pagesWorkflow = 'dynamic/pages/pages-build-deployment';
const shaPattern = /^[0-9a-f]{40}$/;
const knownFailures = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);
export const validSha = (value) => typeof value === 'string' && shaPattern.test(value);
export const validId = (value) => Number.isSafeInteger(value) && value > 0;
export const repoURL = (repo) => 'https://github.com/' + owner + '/' + repo;
export const demoURL = (repo) => 'https://ttkk-tk.github.io/' + repo + '/';

function iso(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : null;
}

function matchingRuns(repo, kind, runs) {
  const expected = kind === 'pages' ? pagesWorkflow : '.github/workflows/' + workflows[repo];
  const matching = runs.filter(
    (run) =>
      run.path === expected &&
      run.head_branch === 'main' &&
      validId(run.id) &&
      validSha(run.head_sha) &&
      (kind === 'pages' ? run.event === 'dynamic' : ['push', 'workflow_dispatch'].includes(run.event)),
  );
  matching.sort((a, b) => b.id - a.id);
  return matching;
}

export function selectRun(repo, kind, runs, headSha) {
  const matching = matchingRuns(repo, kind, runs);
  return matching.find((run) => run.head_sha === headSha) ?? matching[0] ?? null;
}

function shortRun(raw) {
  return {
    id: raw.id,
    name: String(raw.name ?? ''),
    path: raw.path,
    sha: raw.head_sha,
    attempt: raw.run_attempt,
    status: raw.status,
    conclusion: raw.conclusion,
    updatedAt: iso(raw.updated_at),
  };
}

export function previousRuns(repo, runs, headSha) {
  const seen = new Set([headSha]);
  const earlier = [];
  for (const run of matchingRuns(repo, 'verification', runs)) {
    if (!seen.has(run.head_sha)) {
      seen.add(run.head_sha);
      earlier.push(shortRun(run));
    }
    if (earlier.length === 2) break;
  }
  return earlier;
}

export function assessment(head, channel, kind) {
  if (!validSha(head?.sha)) return 'unobserved';
  if (channel?.error) return 'unavailable';
  const run = channel?.run;
  if (!run) return 'missing';
  if (run.sha !== head.sha) return 'other_commit';
  if (['queued', 'requested', 'pending', 'waiting', 'in_progress'].includes(run.status)) return 'running';
  if (run.status !== 'completed') return 'incomplete';
  if (knownFailures.has(run.conclusion)) return 'failed';
  if (run.conclusion === 'cancelled') return 'cancelled';
  if (run.conclusion !== 'success') return 'incomplete';
  if (!channel.jobsComplete || !channel.jobs?.length) return 'jobs_unknown';
  if (channel.jobs.some((job) => job.status !== 'completed')) return 'incomplete';
  if (channel.jobs.some((job) => knownFailures.has(job.conclusion))) return 'failed';
  if (channel.jobs.some((job) => job.conclusion !== 'success')) return 'partial';
  if (kind === 'pages' && !channel.jobs.some((job) => job.name === 'deploy' && job.conclusion === 'success'))
    return 'deploy_unknown';
  return 'passed';
}

export function retryTime(headers, now = Date.now()) {
  const retry = headers.get('retry-after');
  const reset = headers.get('x-ratelimit-reset');
  const retryAt = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry ?? '');
  return Math.max(
    now + 60000,
    Number.isFinite(retryAt) ? retryAt : 0,
    reset && /^\d+$/.test(reset) ? Number(reset) * 1000 : 0,
  );
}

function publicError(error) {
  return { kind: error.kind || 'network', code: error.status || null, retryAt: error.retryAt || null };
}

// Inject fetch and clock for exact-commit, unavailable-job and backoff tests.
export function createReader({ request = globalThis.fetch, clock = () => Date.now() } = {}) {
  let blockedUntil = 0;
  async function api(path) {
    const now = clock();
    if (now < blockedUntil)
      throw Object.assign(Error('Rate limit'), { kind: 'limited', retryAt: blockedUntil });
    const response = await request('https://api.github.com' + path, {
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    if (!response.ok) {
      const body = response.status === 403 ? await response.json().catch(() => ({})) : {};
      const limited =
        response.status === 429 ||
        (response.status === 403 &&
          (response.headers.get('x-ratelimit-remaining') === '0' ||
            response.headers.has('retry-after') ||
            /rate limit/i.test(String(body.message ?? ''))));
      if (limited) blockedUntil = retryTime(response.headers, now);
      throw Object.assign(Error('Public GitHub request failed'), {
        status: response.status,
        kind: limited ? 'limited' : response.status === 404 ? 'not_found' : 'http',
        retryAt: limited ? blockedUntil : null,
      });
    }
    return response.json();
  }

  async function channel(repo, raw, head) {
    if (!raw) return { run: null, jobs: [], jobsComplete: false };
    const run = shortRun(raw);
    const result = { run, jobs: [], jobsComplete: false };
    if (run.sha !== head.sha || !validId(run.attempt)) return result;
    try {
      const rawJobs = await api(
        `/repos/${owner}/${repo}/actions/runs/${run.id}/attempts/${run.attempt}/jobs?per_page=100`,
      );
      const jobs = Array.isArray(rawJobs.jobs) ? rawJobs.jobs : [];
      result.jobs = jobs
        .filter(
          (job) =>
            validId(job.id) &&
            job.run_id === run.id &&
            (job.run_attempt == null || job.run_attempt === run.attempt) &&
            job.head_sha === head.sha &&
            typeof job.name === 'string',
        )
        .map((job) => ({
          id: job.id,
          name: job.name,
          status: job.status,
          conclusion: job.conclusion,
          completedAt: iso(job.completed_at),
          labels: Array.isArray(job.labels) ? job.labels.filter((v) => typeof v === 'string') : [],
        }));
      result.jobsComplete =
        Number.isInteger(rawJobs.total_count) &&
        rawJobs.total_count === result.jobs.length &&
        new Set(result.jobs.map((j) => j.id)).size === result.jobs.length;
    } catch (error) {
      result.jobsError = publicError(error);
    }
    return result;
  }

  async function capture(repo) {
    if (!Object.hasOwn(workflows, repo)) throw Error('Unknown portfolio repository');
    const now = () => new Date(clock()).toISOString();
    const record = { repo, observedAt: now(), head: null, verification: null, pages: null, demo: null };
    let history;
    try {
      const base = '/repos/' + owner + '/' + repo;
      const commit = await api(base + '/commits/main');
      if (!validSha(commit.sha)) throw Error('Invalid commit response');
      record.head = { sha: commit.sha, committedAt: iso(commit.commit?.committer?.date), observedAt: now() };
      history = await api(base + '/actions/runs?branch=main&per_page=40');
      if (!Array.isArray(history.workflow_runs)) throw Error('Invalid workflow response');
    } catch (error) {
      record.error = publicError(error);
    }
    if (Array.isArray(history?.workflow_runs)) {
      record.history = previousRuns(repo, history.workflow_runs, record.head.sha);
      record.historyObservedAt = now();
      // A rate-limit response from the first job request can stop the second promptly.
      for (const kind of ['verification', 'pages']) {
        record[kind] = await channel(
          repo,
          selectRun(repo, kind, history.workflow_runs, record.head.sha),
          record.head,
        );
      }
    } else if (record.error) {
      record.verification = record.pages = { error: record.error };
    }
    if (record.head) {
      try {
        const url = demoURL(repo);
        const resp = await request(url, {
          method: 'HEAD',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          cache: 'no-store',
        });
        record.demo = { code: resp.status, observedAt: now() };
      } catch (error) {
        record.demo = { code: null, error: publicError(error), observedAt: now() };
      }
    }
    record.observedAt = now();
    return record;
  }
  return { capture, blockedUntil: () => blockedUntil };
}
