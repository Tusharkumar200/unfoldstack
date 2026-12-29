import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';
import ignore from 'ignore';

export const DEFAULT_EXCLUDES = [
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
  'out/',
  'coverage/',
  '.next/',
  '.turbo/',
  '.unfoldstack/',
  'vendor/',
  '*.min.js',
  '.env*',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
];

export const MAX_FILE_BYTES = 512 * 1024;
export const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const PATTERNS = [
  '**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
  '**/*.{prisma,sql,md,mdx}',
  '**/{package,vercel}.json',
  '**/{tsconfig,jsconfig}*.json',
  '**/{Dockerfile,Dockerfile.*,Procfile,netlify.toml,fly.toml,serverless.yml,render.yaml}',
  '**/{docker-compose,compose}*.{yml,yaml}',
  '.github/workflows/*.{yml,yaml}',
];

export interface DiscoveredFile {
  path: string;
  size: number;
  mtimeMs: number;
}
export interface Discovery {
  files: DiscoveredFile[];
  tooLarge: string[];
}

/** Matcher for user exclusions (gitignore syntax) plus the project's root .gitignore. */
export async function createExclusions(root: string, excludes: string[]) {
  const matcher = ignore().add(excludes);
  try {
    matcher.add(await readFile(path.join(root, '.gitignore'), 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  // Re-apply the safety list last so a "!.env" in .gitignore cannot re-include secrets.
  matcher.add(excludes);
  return matcher;
}

export async function discover(root: string, excludes: string[]): Promise<Discovery> {
  const matcher = await createExclusions(root, excludes);
  const found = await fg(PATTERNS, {
    cwd: root,
    dot: true,
    stats: true,
    onlyFiles: true,
    followSymbolicLinks: false,
    suppressErrors: true,
    ignore: ['**/node_modules/**', '**/.git/**'],
  });
  const files: DiscoveredFile[] = [];
  const tooLarge: string[] = [];
  for (const f of found) {
    if (matcher.ignores(f.path)) continue;
    const s = f.stats ?? (await stat(path.join(root, f.path)));
    if (s.size > MAX_FILE_BYTES) tooLarge.push(f.path);
    else files.push({ path: f.path, size: s.size, mtimeMs: s.mtimeMs });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files, tooLarge };
}
