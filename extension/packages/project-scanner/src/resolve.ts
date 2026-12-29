import path from 'node:path';
import ts from 'typescript';

const EXT = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'];
const posix = path.posix;

export interface PathConfig {
  dir: string;
  paths: Record<string, string[]>;
  /** Relative to the workspace root. */
  base: string;
}

export function readPathConfig(file: string, text: string): PathConfig | undefined {
  const { config } = ts.parseConfigFileTextToJson(file, text) as {
    config?: { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } };
  };
  const o = config?.compilerOptions;
  if (!o || (!o.paths && !o.baseUrl)) return undefined;
  const dir = posix.dirname(file);
  return {
    dir,
    base: posix.join(dir, o.baseUrl ?? '.'),
    paths: { ...(o.paths ?? {}), ...(o.baseUrl ? { '*': ['*'] } : {}) },
  };
}

/** Resolves import specifiers to workspace files. Returns undefined for external packages. */
export function createResolver(files: Set<string>, configs: PathConfig[], packages: Map<string, string>) {
  const sorted = [...configs].sort((a, b) => b.dir.length - a.dir.length);
  const probe = (p: string): string | undefined => {
    const n = posix.normalize(p).replace(/\/$/, '');
    if (files.has(n)) return n;
    for (const e of EXT) if (files.has(n + e)) return n + e;
    // ESM TypeScript imports "./x.js" for x.ts
    const js = /\.([cm]?)jsx?$/.exec(n);
    if (js)
      for (const e of ['.ts', '.tsx', '.mts', '.cts'])
        if (files.has(n.slice(0, js.index) + e)) return n.slice(0, js.index) + e;
    for (const e of EXT) if (files.has(posix.join(n, `index${e}`))) return posix.join(n, `index${e}`);
    return undefined;
  };
  return (from: string, spec: string): string | undefined => {
    if (spec.startsWith('.')) return probe(posix.join(posix.dirname(from), spec));
    for (const c of sorted) {
      if (c.dir !== '.' && !from.startsWith(c.dir + '/')) continue;
      for (const [pattern, targets] of Object.entries(c.paths)) {
        const [head = '', tail] = pattern.split('*');
        if (tail === undefined ? spec !== pattern : !(spec.startsWith(head) && spec.endsWith(tail))) continue;
        const middle = tail === undefined ? '' : spec.slice(head.length, spec.length - tail.length);
        for (const t of targets) {
          const hit = probe(posix.join(c.base, t.replace('*', middle)));
          if (hit) return hit;
        }
      }
    }
    for (const [name, dir] of packages) {
      if (spec === name)
        return probe(posix.join(dir, 'src/index')) ?? probe(posix.join(dir, 'index')) ?? probe(posix.join(dir, 'src'));
      if (spec.startsWith(name + '/')) {
        const rest = spec.slice(name.length + 1);
        return probe(posix.join(dir, rest)) ?? probe(posix.join(dir, 'src', rest));
      }
    }
    return undefined;
  };
}
