import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { redactSecrets, type Evidence } from '@unfoldstack/shared';
import { discover, SOURCE_EXT, type DiscoveredFile } from './discover';
import { emptyFacts, FACTS_VERSION, type FileFacts } from './facts';
import { parseSource } from './parse-source';
import { parsePrisma, parseSql } from './parse-schema';
import { createResolver, readPathConfig, type PathConfig } from './resolve';

export interface PackageManifest {
  file: string;
  dir: string;
  name: string;
  description?: string;
  scripts: Record<string, string>;
  dependencies: Record<string, { version: string; line: number; dev: boolean }>;
}
export interface InfraFact {
  kind: 'container' | 'service' | 'hosting' | 'pipeline';
  name: string;
  detail?: string;
  evidence: Evidence;
  dependsOn: string[];
}
export interface DocReference extends Evidence {
  /** A workspace path or "METHOD /path" that a markdown file mentions. */
  target: string;
  kind: 'file' | 'endpoint';
}
export interface ProjectScan {
  root: string;
  name: string;
  files: FileFacts[];
  manifests: PackageManifest[];
  infra: InfraFact[];
  docs: DocReference[];
  prismaProvider?: string;
  /** Files that exist, including non-source ones. */
  allFiles: Set<string>;
  resolve: (from: string, spec: string) => string | undefined;
  warnings: string[];
  parsed: number;
  reused: number;
}
export interface ScanCache {
  version: number;
  files: Record<string, { mtimeMs: number; size: number; facts: FileFacts }>;
}
export interface ScanOptions {
  root: string;
  excludes: string[];
  cache?: ScanCache;
  onProgress?: (done: number, total: number, label: string) => void;
}

const lineWhere = (text: string, needle: string) => {
  const i = text.indexOf(needle);
  return i < 0 ? 1 : text.slice(0, i).split('\n').length;
};

function readManifest(file: string, text: string): PackageManifest {
  const json = JSON.parse(text) as Record<string, unknown>;
  const dir = path.posix.dirname(file);
  const dependencies: PackageManifest['dependencies'] = {};
  for (const [key, dev] of [
    ['dependencies', false],
    ['devDependencies', true],
  ] as const)
    for (const [name, version] of Object.entries((json[key] ?? {}) as Record<string, string>))
      dependencies[name] ??= { version, line: lineWhere(text, `"${name}"`), dev };
  return {
    file,
    dir,
    name: typeof json.name === 'string' ? json.name : dir === '.' ? '' : path.posix.basename(dir),
    ...(typeof json.description === 'string' ? { description: json.description } : {}),
    scripts: (json.scripts ?? {}) as Record<string, string>,
    dependencies,
  };
}

function readInfra(file: string, text: string): InfraFact[] {
  const base = path.posix.basename(file);
  const at = (needle: string): Evidence => {
    const line = lineWhere(text, needle);
    return { file, line, text: redactSecrets((text.split(/\r?\n/)[line - 1] ?? '').trim()).text.slice(0, 200) };
  };
  if (/compose/.test(base)) {
    const doc = parseYaml(text) as {
      services?: Record<string, { image?: string; build?: unknown; depends_on?: unknown }>;
    } | null;
    return Object.entries(doc?.services ?? {}).map(([name, s]) => ({
      kind: 'service',
      name,
      detail: s?.image ?? (s?.build ? 'Built from source' : undefined),
      evidence: at(`${name}:`),
      dependsOn: Array.isArray(s?.depends_on)
        ? (s.depends_on as string[])
        : Object.keys((s?.depends_on as object) ?? {}),
    }));
  }
  if (base.startsWith('Dockerfile')) {
    const from = [...text.matchAll(/^FROM\s+(\S+)/gim)].pop()?.[1];
    const dir = path.posix.dirname(file);
    return [
      {
        kind: 'container',
        name: dir === '.' ? 'Docker image' : `${dir} image`,
        detail: from,
        evidence: at('FROM'),
        dependsOn: [],
      },
    ];
  }
  const hosts: Record<string, string> = {
    'vercel.json': 'Vercel',
    'netlify.toml': 'Netlify',
    'fly.toml': 'Fly.io',
    'render.yaml': 'Render',
    Procfile: 'Heroku-style process host',
    'serverless.yml': 'Serverless Framework',
  };
  if (hosts[base]) return [{ kind: 'hosting', name: hosts[base], evidence: { file, line: 1 }, dependsOn: [] }];
  if (file.startsWith('.github/workflows/')) {
    const doc = parseYaml(text) as { name?: string; jobs?: Record<string, unknown> } | null;
    return [
      {
        kind: 'pipeline',
        name: doc?.name ?? base,
        detail: `Jobs: ${Object.keys(doc?.jobs ?? {}).join(', ')}`,
        evidence: at('jobs:'),
        dependsOn: [],
      },
    ];
  }
  return [];
}

function readDocs(file: string, text: string): DocReference[] {
  const out: DocReference[] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    const ev = { file, line: i + 1, text: redactSecrets(l.trim()).text.slice(0, 200) };
    for (const m of l.matchAll(
      /(?:`|\]\()((?:\.{0,2}\/)?[\w@.()[\]-]+(?:\/[\w@.()[\]-]+)+\.(?:[cm]?[jt]sx?|prisma|sql))(?:[:#][\w-]+)?(?:`|\))/g,
    ))
      out.push({ ...ev, target: m[1]!.replace(/^\.?\//, ''), kind: 'file' });
    for (const m of l.matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+`?(\/[\w/:{}[\].-]*)/g))
      out.push({ ...ev, target: `${m[1]} ${m[2]}`, kind: 'endpoint' });
  });
  return out;
}

export async function scanProject(o: ScanOptions): Promise<{ scan: ProjectScan; cache: ScanCache }> {
  o.onProgress?.(0, 1, 'Finding files');
  const { files, tooLarge } = await discover(o.root, o.excludes);
  const warnings: string[] = [];
  if (tooLarge.length)
    warnings.push(`Skipped ${tooLarge.length} file(s) over 512 KB: ${tooLarge.slice(0, 5).join(', ')}`);
  const previous = o.cache?.version === FACTS_VERSION ? o.cache.files : {};
  const cache: ScanCache = { version: FACTS_VERSION, files: {} };
  const facts: FileFacts[] = [];
  const manifests: PackageManifest[] = [];
  const infra: InfraFact[] = [];
  const docs: DocReference[] = [];
  const configs: PathConfig[] = [];
  let prismaProvider: string | undefined;
  let reused = 0;

  const cached = (f: DiscoveredFile) => {
    const hit = previous[f.path];
    return hit && hit.mtimeMs === f.mtimeMs && hit.size === f.size ? hit : undefined;
  };
  const handle = async (f: DiscoveredFile, read: Promise<string> | undefined) => {
    const hit = cached(f);
    if (hit) {
      cache.files[f.path] = hit;
      facts.push(hit.facts);
      reused++;
      return;
    }
    const text = await read!;
    const base = path.posix.basename(f.path);
    if (SOURCE_EXT.test(f.path)) {
      if (text.length > 5000 && text.length / text.split('\n').length > 400) {
        warnings.push(`Skipped ${f.path}: looks minified`);
        return;
      }
      const parsed = f.path.endsWith('.d.ts') ? emptyFacts(f.path) : parseSource(f.path, text);
      facts.push(parsed);
      cache.files[f.path] = { mtimeMs: f.mtimeMs, size: f.size, facts: parsed };
    } else if (base.endsWith('.prisma')) {
      const p = parsePrisma(text);
      prismaProvider ??= p.provider;
      facts.push({ ...emptyFacts(f.path), entities: p.entities, lines: text.split('\n').length });
    } else if (base.endsWith('.sql')) {
      const entities = parseSql(text);
      if (entities.length) facts.push({ ...emptyFacts(f.path), entities, lines: text.split('\n').length });
    } else if (base === 'package.json') manifests.push(readManifest(f.path, text));
    else if (/^(?:ts|js)config.*\.json$/.test(base)) {
      const c = readPathConfig(f.path, text);
      if (c) configs.push(c);
    } else if (/\.mdx?$/.test(base)) docs.push(...readDocs(f.path, text));
    else infra.push(...readInfra(f.path, text));
  };

  // Waiting on the disk dominates a first scan, so stay a few files ahead of the parser.
  const AHEAD = 24;
  const reads = new Map<number, Promise<string>>();
  let next = 0;
  for (const [i, f] of files.entries()) {
    for (let k = i; k < Math.min(files.length, i + AHEAD); k++) {
      if (k < next || cached(files[k]!)) continue;
      const text = readFile(path.join(o.root, files[k]!.path), 'utf8');
      text.catch(() => undefined); // Reported when its turn comes.
      reads.set(k, text);
      next = k + 1;
    }
    if (i % 20 === 0) o.onProgress?.(i, files.length, 'Reading source');
    try {
      await handle(f, reads.get(i));
    } catch (e) {
      // One broken file must not sink the scan, but the user should know it is missing.
      warnings.push(`Could not read ${f.path}: ${e instanceof Error ? e.message : String(e)}`);
    }
    reads.delete(i);
  }
  const paths = new Set(files.map((f) => f.path));
  const packages = new Map(manifests.filter((m) => m.dir !== '.' && m.name).map((m) => [m.name, m.dir]));
  const root = manifests.find((m) => m.dir === '.');
  const scan: ProjectScan = {
    root: o.root,
    name: root?.name || path.basename(o.root),
    files: facts,
    manifests,
    infra,
    docs,
    ...(prismaProvider ? { prismaProvider } : {}),
    allFiles: paths,
    resolve: createResolver(new Set(facts.map((f) => f.path)), configs, packages),
    warnings,
    parsed: facts.length - reused,
    reused,
  };
  return { scan, cache };
}
