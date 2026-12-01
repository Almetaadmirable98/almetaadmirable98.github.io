// Prepare only the exact public Git commits and runtime named in catalog.json.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { access, link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
const exec = promisify(execFile);
const catalog = JSON.parse(await readFile(new URL('./catalog.json', import.meta.url), 'utf8'));
if (process.argv.length !== 3) throw Error('Usage: node offline/fetch.mjs CACHE_DIRECTORY');
const cache = resolve(process.argv[2]);
await mkdir(cache, { recursive: true });
async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}
async function getSource(entry) {
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(entry.repo) || !/^[a-f0-9]{40}$/.test(entry.commit))
    throw Error('Invalid catalog entry');
  const dir = join(cache, entry.repo),
    url = 'https://github.com/TTKK-TK/' + entry.repo + '.git';
  if (!(await exists(dir))) {
    await mkdir(dir);
    await exec('git', ['init', '--bare', dir]);
  }
  const git = (...args) =>
    exec('git', ['-C', dir, ...args], {
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
  if ((await git('rev-parse', '--is-bare-repository')).stdout.trim() !== 'true')
    throw Error('Expected a dedicated bare cache for ' + entry.repo);
  try {
    await git('cat-file', '-e', entry.commit + '^{commit}');
  } catch {
    await git('fetch', '--no-tags', '--depth=1', url, entry.commit);
  }
  if ((await git('rev-parse', entry.commit + '^{commit}')).stdout.trim() !== entry.commit)
    throw Error('Commit mismatch: ' + entry.repo);
  console.log(entry.repo, entry.commit);
}
const entries = [catalog.home, ...catalog.projects];
for (let i = 0; i < entries.length; i += 3) await Promise.all(entries.slice(i, i + 3).map(getSource));
const r = catalog.runtime,
  dest = join(cache, r.name);
function check(bytes) {
  if (
    bytes.length !== r.bytes ||
    createHash('sha256').update(bytes).digest('hex') !== r.sha256 ||
    'sha512-' + createHash('sha512').update(bytes).digest('base64') !== r.integrity
  )
    throw Error('Pyodide runtime integrity mismatch.');
}
if (await exists(dest)) check(await readFile(dest));
else {
  const response = await fetch(r.url);
  if (!response.ok) throw Error('Runtime HTTP ' + response.status);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > r.bytes) throw Error('Oversized runtime');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  check(bytes);
  const tmp = await mkdtemp(join(cache, '.runtime-'));
  try {
    const file = join(tmp, r.name);
    await writeFile(file, bytes);
    await link(file, dest);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
console.log(r.name, r.sha256);
