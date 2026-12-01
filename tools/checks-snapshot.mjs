import { readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { projects } from '../data/projects.mjs';
import { assessment, createReader, workflows } from '../checks/model.mjs';

const output = fileURLToPath(new URL('../checks/snapshot.json', import.meta.url));
const names = projects.map((p) => p.repo);
const flags = process.argv.slice(2);
if (flags.some((value) => !names.includes(value)))
  throw Error('Use zero or more exact portfolio repository names.');
let snapshot = { version: 1, projects: {} };
try {
  snapshot = JSON.parse(await readFile(output, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const reader = createReader();
for (const name of flags.length ? flags : names) {
  if (!Object.hasOwn(workflows, name)) throw Error('Configure the verification workflow for ' + name);
  const item = await reader.capture(name);
  snapshot.projects[name] = item;
  console.log(
    name,
    item.head?.sha ?? item.error?.kind ?? 'unobserved',
    assessment(item.head, item.verification, 'verification'),
    assessment(item.head, item.pages, 'pages'),
    item.demo?.code ?? '—',
  );
}
const temp = output + '.' + process.pid + '.tmp';
await writeFile(temp, JSON.stringify(snapshot, null, 2) + '\n');
await rename(temp, output);
