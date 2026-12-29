import path from 'node:path';
import {
  ArchitectureModel,
  edgeId,
  type ArchEdge,
  type ArchNode,
  type EdgeKind,
  type Evidence,
  type FactStatus,
  type NodeType,
  type Technology,
  type Workflow,
  type WorkflowStep,
} from '@unfoldstack/shared';
import { lookupPackage, type FileFacts, type FunctionFact, type ProjectScan } from '@unfoldstack/project-scanner';
import { fileId } from './graph';
import { Linker } from './linker';

const posix = path.posix;

const TEST = /(?:\.|_|-)(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|tests?|e2e)\//;
/** Middleware that shapes requests without deciding anything about them. */
const PLUMBING =
  /^(?:express\.(?:json|urlencoded|static|raw|text)|cors|helmet|morgan|compression|cookieParser|bodyParser(?:\.\w+)?|logger)$/;
const AUTH = /log-?in|sign-?in|sign-?up|register|\bauth\b|session|\btoken\b/i;

function nextRoute(p: string): { kind: 'page' | 'api'; path: string } | undefined {
  const app = /(?:^|\/)app\/(.*?)(?:^|\/)?(page|route)\.[cm]?[jt]sx?$/.exec(p);
  const pages = /(?:^|\/)pages\/(.+)\.[cm]?[jt]sx?$/.exec(p);
  const clean = (s: string) =>
    '/' +
    s
      .split('/')
      .filter((x) => x && !/^\(.*\)$/.test(x) && !x.startsWith('@') && x !== 'index')
      .map((x) => x.replace(/^\[\[?(?:\.\.\.)?(\w+)\]?\]$/, ':$1'))
      .join('/');
  if (app) return { kind: app[2] === 'page' ? 'page' : 'api', path: clean(app[1]!) };
  if (pages && !/(?:^|\/)_/.test(pages[1]!))
    return { kind: pages[1]!.startsWith('api/') ? 'api' : 'page', path: clean(pages[1]!) };
  return undefined;
}

function roleOf(f: FileFacts, isNext: boolean): NodeType {
  const p = f.path;
  if (TEST.test(p)) return 'test';
  if (/\.config\.[cm]?[jt]s$|(?:^|\/)\.\w+rc\.[cm]?js$/.test(p)) return 'config';
  if (f.entities.length) return 'model';
  const has = (w: string) =>
    new RegExp(`(?:^|/)${w}s?/|\\.${w}s?\\.|${w[0]!.toUpperCase()}${w.slice(1)}\\.[cm]?[jt]sx?$`).test(p);
  if (has('controller') || f.routes.some((r) => r.receiver.startsWith('class:'))) return 'controller';
  if (has('middleware') || has('guard')) return 'middleware';
  if (f.routes.length || f.mounts.length || has('route') || has('router')) return f.hasJsx ? 'component' : 'route';
  if (isNext) {
    const n = nextRoute(p);
    if (n) return n.kind === 'page' ? 'page' : 'route';
  }
  if (f.hasJsx) return /(?:^|\/)(?:pages|screens|views)\//.test(p) ? 'page' : 'component';
  if (has('service') || has('repository') || /(?:^|\/)repositories\//.test(p)) return 'service';
  if (/(?:^|\/)(?:models?|entities|schemas?)\//.test(p)) return 'model';
  if (/(?:^|\/)config\//.test(p) || /(?:^|\/)config\.[cm]?[jt]s$/.test(p)) return 'config';
  if (/(?:^|\/)(?:utils?|helpers?|lib|hooks)\//.test(p)) return 'utility';
  return 'source';
}

const normalize = (p: string) =>
  '/' +
  p
    .replace(/^https?:\/\/[^/]+/, '')
    .replace(/[?#].*$/, '')
    .split('/')
    .filter(Boolean)
    .map((s) => (/^:|^\{|^\[/.test(s) || s.includes(':param') ? ':' : s))
    .join('/');

export interface BuildOptions {
  commit?: string;
  now?: Date;
}

export function buildModel(scan: ProjectScan, options: BuildOptions = {}): ArchitectureModel {
  const link = new Linker(scan);
  const nodes = new Map<string, ArchNode>();
  const edges = new Map<string, ArchEdge>();
  const unknowns = [...scan.warnings];
  const ev = (f: FileFacts, line: number): Evidence => {
    const text = f.snippets[line];
    return { file: f.path, line, ...(text ? { text } : {}) };
  };
  const add = (n: Omit<ArchNode, 'status' | 'confidence'> & { status?: FactStatus; confidence?: number }) => {
    const existing = nodes.get(n.id);
    if (existing) {
      existing.evidence.push(...n.evidence);
      return existing;
    }
    const node: ArchNode = { status: 'detected', confidence: 1, ...n };
    nodes.set(n.id, node);
    return node;
  };
  const connect = (from: string, to: string, kind: EdgeKind, evidence: Evidence[], label?: string, confidence = 1) => {
    if (from === to) return;
    const id = edgeId(from, kind, to);
    const e = edges.get(id);
    if (e) {
      if (e.evidence.length < 5) e.evidence.push(...evidence);
      if (label && e.label && !e.label.split(', ').includes(label) && e.label.length < 60) e.label += `, ${label}`;
      e.confidence = Math.max(e.confidence, confidence);
      return;
    }
    edges.set(id, { id, from, to, kind, ...(label ? { label } : {}), status: 'detected', confidence, evidence });
  };

  // ---- Applications and modules
  const sources = scan.files.filter((f) => f.lines > 0);
  const manifests = [...scan.manifests].sort((a, b) => b.dir.length - a.dir.length);
  const manifestFor = (p: string) => manifests.find((m) => m.dir === '.' || p.startsWith(m.dir + '/'));
  const appId = (dir: string) => `app:${dir}`;
  const appOf = (p: string) => {
    const m = manifestFor(p);
    const dir = m?.dir ?? '.';
    if (!nodes.has(appId(dir))) {
      const deps = m?.dependencies ?? {};
      const kinds = [
        'next',
        'react',
        'vue',
        'svelte',
        '@angular/core',
        'express',
        'fastify',
        'koa',
        'hono',
        '@nestjs/core',
      ]
        .filter((d) => deps[d])
        .map((d) => lookupPackage(d)![1])
        .filter((d, _i, all) => !(d === 'React' && all.includes('Next.js')));
      add({
        id: appId(dir),
        type: 'application',
        name: m?.name || scan.name,
        ...(m?.description ? { description: m.description } : {}),
        ...(kinds.length ? { technology: kinds.join(', ') } : {}),
        evidence: m ? [{ file: m.file, line: 1 }] : [],
      });
    }
    return appId(dir);
  };
  const moduleOf = (p: string) => {
    const app = appOf(p);
    const base = app.slice(4);
    const rel = base === '.' ? p : p.slice(base.length + 1);
    const segs = posix
      .dirname(rel)
      .split('/')
      .filter((s) => s !== '.');
    const depth = /^(?:src|lib|app|packages|server|client|backend|frontend|api)$/.test(segs[0] ?? '') ? 2 : 1;
    const nested = segs[0] !== 'src' && segs[1] === 'src' ? 3 : depth;
    const dir = posix.join(base, ...segs.slice(0, nested));
    const id = `module:${dir}`;
    add({
      id,
      type: 'module',
      name: dir === '.' ? '(root)' : dir,
      parent: app,
      evidence: nodes.has(id) ? [] : [{ file: p, line: 1 }],
    });
    return id;
  };

  const isNext = scan.manifests.some((m) => m.dependencies.next);
  for (const f of sources) {
    const type = roleOf(f, isNext);
    const page = isNext && type === 'page' ? nextRoute(f.path) : undefined;
    add({
      id: fileId(f.path),
      type,
      name: posix.basename(f.path),
      parent: moduleOf(f.path),
      ...(page ? { description: `Page at ${page.path}` } : {}),
      evidence: [{ file: f.path, line: 1 }],
      exports: f.exports,
    });
  }
  for (const f of sources)
    for (const r of f.uiRoutes) {
      const b = link.binding(f, r.component);
      const n = b?.file && nodes.get(fileId(b.file.path));
      if (n && n.type !== 'test') {
        n.type = 'page';
        n.description = `Page at ${r.path}`;
        n.evidence.push(ev(f, r.line));
      }
    }

  // ---- Technologies
  const technologies = new Map<string, Technology>();
  const tech = (t: Technology) => {
    const e = technologies.get(t.name);
    if (!e) technologies.set(t.name, t);
    else if (e.evidence.length < 5) e.evidence.push(...t.evidence);
  };
  for (const m of scan.manifests)
    for (const [pkg, d] of Object.entries(m.dependencies)) {
      const hit = lookupPackage(pkg);
      if (hit)
        tech({
          name: hit[1],
          category: hit[2],
          version: d.version,
          evidence: [{ file: m.file, line: d.line, text: `"${pkg}": "${d.version}"` }],
        });
    }
  const js = sources.find((f) => /\.[cm]?jsx?$/.test(f.path));
  if (js) tech({ name: 'JavaScript', category: 'language', evidence: [{ file: js.path, line: 1 }] });

  // ---- Data stores and entities
  const dbFor = (technology: string): string | undefined => {
    const sqlDb = [...technologies.values()].find(
      (t) => t.category === 'database' && !['Redis', 'MongoDB'].includes(t.name),
    );
    if (technology === 'Mongoose') return 'MongoDB';
    if (technology === 'Prisma') {
      const names: Record<string, string> = {
        postgresql: 'PostgreSQL',
        mysql: 'MySQL',
        sqlite: 'SQLite',
        mongodb: 'MongoDB',
        sqlserver: 'SQL Server',
        cockroachdb: 'CockroachDB',
      };
      return names[scan.prismaProvider ?? ''] ?? sqlDb?.name;
    }
    return sqlDb?.name ?? 'SQL database';
  };
  const database = (name: string, evidence: Evidence[]) =>
    add({ id: `db:${name}`, type: 'database', name, evidence: nodes.has(`db:${name}`) ? [] : evidence }).id;
  for (const t of technologies.values()) if (t.category === 'database') database(t.name, t.evidence.slice(0, 1));
  for (const f of sources)
    for (const e of f.entities) {
      const id = `entity:${e.name}`;
      if (nodes.has(id)) {
        nodes.get(id)!.evidence.push(ev(f, e.line));
        continue;
      }
      const db = dbFor(e.technology);
      add({
        id,
        type: 'entity',
        name: e.name,
        technology: e.technology,
        fields: e.fields,
        evidence: [ev(f, e.line)],
        ...(db ? { parent: database(db, [ev(f, e.line)]) } : {}),
      });
      connect(fileId(f.path), id, 'uses', [ev(f, e.line)], 'defines');
    }
  for (const f of sources)
    for (const e of f.entities)
      for (const field of e.fields)
        if (field.references) {
          const target = link.entityNamed(field.references);
          if (target) connect(`entity:${e.name}`, `entity:${target.name}`, 'references', [ev(f, e.line)], field.name);
          else unknowns.push(`${e.name}.${field.name} references ${field.references}, which was not found.`);
        }

  // ---- Imports, integrations, calls
  const external = (spec: string, evidence: Evidence[]): string | undefined => {
    const hit = lookupPackage(spec);
    if (!hit) return undefined;
    const [, name, category] = hit;
    if (category === 'integration')
      return add({ id: `ext:${name}`, type: 'integration', name, evidence: nodes.has(`ext:${name}`) ? [] : evidence })
        .id;
    if (category === 'infrastructure')
      return add({
        id: `infra:${name}`,
        type: 'infrastructure',
        name,
        evidence: nodes.has(`infra:${name}`) ? [] : evidence,
      }).id;
    if (category === 'database') return database(name, evidence);
    return undefined;
  };
  const env = new Map<string, Evidence[]>();
  /** "file#function" -> where it is called from in other files. */
  const calledFrom = new Map<string, { file: FileFacts; line: number }>();
  for (const f of sources) {
    const from = fileId(f.path);
    for (const i of f.imports) {
      const target = scan.resolve(f.path, i.spec);
      if (target && nodes.has(fileId(target)))
        connect(from, fileId(target), 'imports', [ev(f, i.line)], i.typeOnly ? 'types only' : undefined);
      else if (i.spec.startsWith('.') && !target && !/\.(?:css|scss|less|svg|png|jpe?g|json|gif|woff2?)$/.test(i.spec))
        unknowns.push(`${f.path}:${i.line} imports "${i.spec}", which could not be resolved.`);
      else if (!target && nodes.get(from)?.type !== 'test' && !i.typeOnly) {
        const to = external(i.spec, [ev(f, i.line)]);
        if (to) connect(from, to, nodes.get(to)!.type === 'integration' ? 'integrates' : 'uses', [ev(f, i.line)]);
      }
    }
    for (const fn of f.functions)
      for (const c of fn.calls) {
        const t = link.resolve(f, c.callee, fn.name);
        if (t?.kind === 'fn' && t.file !== f && f.hasJsx && !calledFrom.has(`${t.file.path}#${t.fn.name}`))
          calledFrom.set(`${t.file.path}#${t.fn.name}`, { file: f, line: c.line });
        if (t?.kind === 'fn' && t.file !== f)
          connect(
            from,
            fileId(t.file.path),
            'calls',
            [ev(f, c.line)],
            c.callee.startsWith('<') ? 'renders' : t.fn.name,
          );
        else if (t?.kind === 'entity') connect(from, `entity:${t.entity.name}`, t.op, [ev(f, c.line)], t.method, 0.95);
      }
    for (const s of f.sql) {
      const entity = link.entityNamed(s.table);
      if (entity) connect(from, `entity:${entity.name}`, s.write ? 'writes' : 'reads', [ev(f, s.line)], 'SQL', 0.9);
    }
    for (const e of f.env) env.set(e.name, [...(env.get(e.name) ?? []), ev(f, e.line)].slice(0, 5));
  }

  // ---- Endpoints: join mounted router prefixes with the routes beneath them
  interface Mounted {
    prefix: string;
    guards: { file: FileFacts; ref: string }[];
  }
  const parents = new Map<
    string,
    { file: FileFacts; receiver: string; path: string; line: number; guards: string[] }[]
  >();
  const key = (p: string, receiver: string) => `${p}|${receiver}`;
  const localRouters = (f: FileFacts) => new Set([...f.routes, ...f.mounts].map((r) => r.receiver));
  const bareGuards = new Map<string, { ref: string; line: number }[]>();
  for (const f of sources)
    for (const m of f.mounts) {
      const guards: string[] = [];
      const children: string[] = [];
      for (const a of m.args) {
        if (localRouters(f).has(a) && a !== m.receiver) {
          children.push(key(f.path, a));
          continue;
        }
        const t = link.resolve(f, a);
        const target = t && (t.kind === 'file' || t.kind === 'fn') ? t.file : link.binding(f, a)?.file;
        const hasRoutes = target && target !== f && (target.routes.length > 0 || target.mounts.length > 0);
        if (hasRoutes) for (const r of localRouters(target)) children.push(key(target.path, r));
        else if (!a.startsWith('inline@') && !PLUMBING.test(a)) guards.push(a);
      }
      for (const c of children)
        parents.set(c, [
          ...(parents.get(c) ?? []),
          { file: f, receiver: m.receiver, path: m.path, line: m.line, guards },
        ]);
      if (!children.length && !m.path)
        bareGuards.set(key(f.path, m.receiver), [
          ...(bareGuards.get(key(f.path, m.receiver)) ?? []),
          ...guards.map((ref) => ({ ref, line: m.line })),
        ]);
    }
  const mountedAt = (k: string, seen: Set<string>): Mounted[] => {
    const ps = parents.get(k);
    if (!ps || seen.has(k)) return [{ prefix: '', guards: [] }];
    const next = new Set(seen).add(k);
    return ps.flatMap((p) =>
      mountedAt(key(p.file.path, p.receiver), next).map((m) => ({
        prefix: m.prefix + p.path,
        guards: [
          ...m.guards,
          // app.use(auth) covers every router mounted after it
          ...(bareGuards.get(key(p.file.path, p.receiver)) ?? [])
            .filter((g) => g.line < p.line)
            .map((g) => ({ file: p.file, ref: g.ref })),
          ...p.guards.map((ref) => ({ file: p.file, ref })),
        ],
      })),
    );
  };

  interface Endpoint {
    id: string;
    method: string;
    path: string;
    file: FileFacts;
    line: number;
    guards: { file: FileFacts; ref: string }[];
    handler?: string;
  }
  const endpoints: Endpoint[] = [];
  const addEndpoint = (e: Omit<Endpoint, 'id' | 'path'> & { path: string }) => {
    const p = ('/' + e.path).replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
    const id = `api:${e.method} ${p}`;
    const node = add({
      id,
      type: 'endpoint',
      name: `${e.method} ${p}`,
      parent: moduleOf(e.file.path),
      evidence: [ev(e.file, e.line)],
    });
    node.guards = [...new Set([...(node.guards ?? []), ...e.guards.map((g) => g.ref)])];
    connect(fileId(e.file.path), id, 'uses', [ev(e.file, e.line)], 'registers');
    if (!endpoints.some((x) => x.id === id)) endpoints.push({ ...e, id, path: p });
  };
  for (const f of sources) {
    if (nodes.get(fileId(f.path))?.type === 'test') continue;
    for (const r of f.routes) {
      const k = key(f.path, r.receiver);
      const early = (bareGuards.get(k) ?? []).filter((g) => g.line < r.line).map((g) => ({ file: f, ref: g.ref }));
      for (const m of mountedAt(k, new Set()))
        addEndpoint({
          method: r.method,
          path: m.prefix + '/' + r.path,
          file: f,
          line: r.line,
          guards: [...m.guards, ...early, ...r.handlers.slice(0, -1).map((ref) => ({ file: f, ref }))],
          ...(r.handlers.length ? { handler: r.handlers[r.handlers.length - 1]! } : {}),
        });
    }
    const n = isNext ? nextRoute(f.path) : undefined;
    if (n?.kind === 'api') {
      const verbs = f.exports.filter((x) => /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(x));
      for (const v of verbs)
        addEndpoint({
          method: v,
          path: n.path,
          file: f,
          line: f.functions.find((x) => x.name === v)?.line ?? 1,
          guards: [],
          handler: v,
        });
      if (!verbs.length && f.exports.includes('default')) {
        const fn = f.functions.find((x) => x.name === 'default') ?? f.functions[1];
        addEndpoint({
          method: 'ANY',
          path: n.path,
          file: f,
          line: fn?.line ?? 1,
          guards: [],
          ...(fn ? { handler: fn.name } : {}),
        });
      }
    }
  }

  // ---- Browser and service clients calling endpoints
  const match = (method: string, raw: string): { e: Endpoint; confidence: number } | undefined => {
    const want = normalize(raw);
    if (want === '/') return undefined;
    const verb = (e: Endpoint) => e.method === method || e.method === 'ANY';
    const exact = endpoints.find((e) => verb(e) && normalize(e.path) === want);
    if (exact) return { e: exact, confidence: 0.95 };
    // A concrete segment may fill a parameter, and a client base URL may hide the prefix.
    const w = want.split('/').slice(1);
    const loose = endpoints.filter((e) => {
      const h = normalize(e.path).split('/').slice(1);
      if (!verb(e) || h.length < w.length) return false;
      return w.every((s, i) => s === h[h.length - w.length + i] || h[h.length - w.length + i] === ':');
    });
    loose.sort((a, b) => a.path.length - b.path.length);
    return loose[0] && w.some((s) => s !== ':') ? { e: loose[0], confidence: 0.7 } : undefined;
  };
  const callers = new Map<string, { file: FileFacts; line: number; fn: string; confidence: number }[]>();
  for (const f of sources) {
    if (nodes.get(fileId(f.path))?.type === 'test') continue;
    for (const c of f.clientCalls) {
      const hit = match(c.method, c.path);
      const host = /^https?:\/\/([^/:]+)/.exec(c.path)?.[1];
      if (host && !/^(?:localhost|127\.|0\.0\.0\.0)/.test(host) && !host.includes('param')) {
        const id = `ext:${host}`;
        add({ id, type: 'integration', name: host, evidence: nodes.has(id) ? [] : [ev(f, c.line)] });
        connect(fileId(f.path), id, 'integrates', [ev(f, c.line)], c.method);
      } else if (hit) {
        connect(fileId(f.path), hit.e.id, 'requests', [ev(f, c.line)], undefined, hit.confidence);
        callers.set(hit.e.id, [
          ...(callers.get(hit.e.id) ?? []),
          { file: f, line: c.line, fn: c.fn, confidence: hit.confidence },
        ]);
      } else unknowns.push(`${f.path}:${c.line} calls ${c.method} ${c.path}, but no matching endpoint was found.`);
    }
  }

  const hasClient = endpoints.length > 0 || [...nodes.values()].some((n) => n.type === 'page');
  if (hasClient)
    add({
      id: 'actor:user',
      type: 'actor',
      name: 'User',
      description: 'Whoever sends requests to this system.',
      status: 'inferred',
      confidence: 0.6,
      evidence: [],
    });

  // ---- Workflows: follow each endpoint through guards, handler, services, and data
  const workflows: Workflow[] = [];
  for (const e of endpoints) {
    const steps: WorkflowStep[] = [];
    const push = (
      from: string,
      to: string,
      label: string,
      kind: EdgeKind,
      evidence: Evidence[],
      status: FactStatus = 'detected',
    ) => {
      if (steps.length < 40 && from !== to) steps.push({ from, to, label, kind, status, evidence });
    };
    const caller = callers.get(e.id)?.[0];
    if (caller) {
      const from = fileId(caller.file.path);
      const screen = calledFrom.get(`${caller.file.path}#${caller.fn}`);
      if (screen && !caller.file.hasJsx) {
        push('actor:user', fileId(screen.file.path), 'uses', 'uses', [], 'inferred');
        push(fileId(screen.file.path), from, `${caller.fn}()`, 'calls', [ev(screen.file, screen.line)]);
      } else push('actor:user', from, 'uses', 'uses', [], 'inferred');
      push(fileId(caller.file.path), e.id, nodes.get(e.id)!.name, 'requests', [ev(caller.file, caller.line)]);
    } else push('actor:user', e.id, nodes.get(e.id)!.name, 'requests', [], 'inferred');
    const walk = (file: FileFacts, fn: FunctionFact, depth: number, seen: Set<string>) => {
      const k = `${file.path}#${fn.name}`;
      if (depth > 7 || seen.has(k)) return;
      seen.add(k);
      const from = fileId(file.path);
      const items = [
        ...fn.calls.map((c) => ({ line: c.line, call: c })),
        ...file.sql.filter((s) => s.fn === fn.name).map((s) => ({ line: s.line, sql: s })),
      ].sort((a, b) => a.line - b.line);
      for (const item of items) {
        if ('sql' in item) {
          const ent = link.entityNamed(item.sql.table);
          if (ent)
            push(from, `entity:${ent.name}`, item.sql.write ? 'write' : 'read', item.sql.write ? 'writes' : 'reads', [
              ev(file, item.line),
            ]);
          continue;
        }
        const c = item.call;
        const t = link.resolve(file, c.callee, fn.name);
        if (t?.kind === 'fn') {
          if (t.file !== file)
            push(from, fileId(t.file.path), `${t.fn.name.split('.').pop()}()`, 'calls', [ev(file, c.line)]);
          walk(t.file, t.fn, depth + 1, seen);
        } else if (t?.kind === 'entity')
          push(from, `entity:${t.entity.name}`, `${t.method}()`, t.op, [ev(file, c.line)]);
        else if (t?.kind === 'external') {
          const id = external(t.spec, [ev(file, c.line)]);
          if (id && nodes.get(id)!.type === 'integration')
            push(from, id, `${c.callee.split('.').slice(-1)[0]}()`, 'integrates', [ev(file, c.line)]);
        }
      }
    };
    const seen = new Set<string>();
    for (const g of e.guards) {
      const t = link.resolve(g.file, g.ref);
      if (t?.kind === 'fn' || t?.kind === 'file') {
        const id = fileId(t.file.path);
        connect(e.id, id, 'guards', [ev(e.file, e.line)], g.ref.split('.').pop());
        push(e.id, id, `${g.ref.split('.').pop()}()`, 'guards', [ev(e.file, e.line)]);
        if (t.kind === 'fn') walk(t.file, t.fn, 1, seen);
      }
    }
    const h = e.handler ? link.resolve(e.file, e.handler) : undefined;
    if (h?.kind === 'fn' || h?.kind === 'file') {
      const id = fileId(h.file.path);
      const label =
        h.kind === 'fn'
          ? h.fn.name.startsWith('inline@')
            ? 'inline handler'
            : `${h.fn.name.split('.').pop()}()`
          : e.handler!;
      connect(e.id, id, 'handles', [ev(e.file, e.line)], label);
      push(e.id, id, label, 'handles', [ev(e.file, e.line)]);
      if (h.kind === 'fn') walk(h.file, h.fn, 0, seen);
    } else unknowns.push(`The handler for ${e.method} ${e.path} (${e.file.path}:${e.line}) could not be traced.`);
    workflows.push({ id: e.id, name: `${e.method} ${e.path}`, auth: AUTH.test(e.path), steps });
  }

  // ---- Infrastructure found in configuration files
  for (const i of scan.infra) {
    const t = { container: 'Docker', service: 'Docker Compose', hosting: i.name, pipeline: 'GitHub Actions' }[i.kind];
    tech({ name: t, category: 'infrastructure', evidence: [i.evidence] });
    add({
      id: `infra:${i.name}`,
      type: 'infrastructure',
      name: i.name,
      ...(i.detail ? { description: i.detail } : {}),
      technology: t,
      evidence: [i.evidence],
    });
  }
  for (const i of scan.infra)
    for (const d of i.dependsOn)
      if (nodes.has(`infra:${d}`)) connect(`infra:${i.name}`, `infra:${d}`, 'uses', [i.evidence], 'depends on');

  if (!sources.length)
    unknowns.unshift('No JavaScript, TypeScript, Prisma, or SQL files were found, so there is nothing to map.');
  return ArchitectureModel.parse({
    schemaVersion: 1,
    name: scan.name,
    origin: 'scan',
    createdAt: (options.now ?? new Date()).toISOString(),
    ...(options.commit ? { commit: options.commit } : {}),
    filesScanned: scan.files.length,
    technologies: [...technologies.values()],
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    workflows,
    envNames: [...env].map(([name, evidence]) => ({ name, evidence })).sort((a, b) => a.name.localeCompare(b.name)),
    unknowns: [...new Set(unknowns)],
  });
}

/** Keeps AI descriptions and inferred links across a rescan, for parts that still exist. */
export function carryEnrichment(previous: ArchitectureModel | undefined, next: ArchitectureModel): ArchitectureModel {
  if (!previous || previous.summaryStatus !== 'inferred') return next;
  const old = new Map(previous.nodes.map((n) => [n.id, n]));
  const ids = new Set(next.nodes.map((n) => n.id));
  const known = new Set(next.edges.map((e) => `${e.from}>${e.to}`));
  return ArchitectureModel.parse({
    ...next,
    summary: previous.summary,
    summaryStatus: 'inferred',
    nodes: next.nodes.map((n) =>
      n.description || !old.get(n.id)?.description ? n : { ...n, description: old.get(n.id)!.description },
    ),
    edges: [
      ...next.edges,
      ...previous.edges.filter(
        (e) => e.status === 'inferred' && ids.has(e.from) && ids.has(e.to) && !known.has(`${e.from}>${e.to}`),
      ),
    ],
  });
}
