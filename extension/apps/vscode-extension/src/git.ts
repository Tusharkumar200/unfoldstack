import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDiff, type FileChange } from '@unfoldstack/architecture-engine/impact';

/** Repository config can name programs to run; these switches turn that off. */
const SAFE = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.quotepath=false',
  '-c',
  'diff.external=',
  '--no-optional-locks',
];
const run = (cwd: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile(
      'git',
      [...SAFE, ...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 30_000 },
      (e, stdout, stderr) => {
        if (!e) return resolve(stdout);
        if ((e as NodeJS.ErrnoException).code === 'ENOENT')
          return reject(new Error('Git is not installed, or not on the PATH.'));
        reject(new Error(stderr.trim().split('\n')[0] || e.message));
      },
    );
  });

export const isRepository = (root: string) =>
  run(root, ['rev-parse', '--is-inside-work-tree']).then(
    (s) => s.trim() === 'true',
    () => false,
  );
export const headCommit = (root: string) =>
  run(root, ['rev-parse', '--short', 'HEAD']).then(
    (s) => s.trim() || undefined,
    () => undefined,
  );

async function diffArgs(root: string, base: string): Promise<string[]> {
  if (!/^[\w][\w./~^@{}-]*$/.test(base)) throw new Error('Enter a branch, tag, or commit.');
  if (!(await isRepository(root)))
    throw new Error('This folder is not a Git repository, so there is nothing to compare against.');
  await run(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]).catch(() => {
    throw new Error(
      base === 'HEAD'
        ? 'This repository has no commits yet. Commit once, then compare.'
        : `"${base}" is not a branch, tag, or commit here.`,
    );
  });
  return [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--relative',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '-M',
    base,
  ];
}

export async function changesSince(root: string, base: string): Promise<FileChange[]> {
  const args = await diffArgs(root, base);
  const [diff, untracked] = await Promise.all([
    run(root, [...args, '--unified=0', '--', '.']),
    run(root, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const changes = parseDiff(diff);
  for (const file of untracked.split('\0').filter(Boolean)) {
    const lines = /\.(?:[cm]?[jt]sx?|prisma|sql|json|md)$/.test(file)
      ? (await readFile(path.join(root, file), 'utf8').catch(() => '')).split('\n').length
      : 0;
    changes.push({ file, change: 'added', added: lines, removed: 0, ranges: lines ? [[1, lines]] : [] });
  }
  return changes;
}
export async function readableDiff(root: string, base: string): Promise<string> {
  return run(root, [...(await diffArgs(root, base)), '--unified=3', '--', '.']);
}
