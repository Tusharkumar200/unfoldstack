import {
  VIEW_INFO,
  type ArchEdge,
  type ArchitectureModel,
  type ArchNode,
  type DiagramEdge,
  type DiagramNode,
  type Evidence,
  type FactStatus,
  type ImpactReport,
  type NodeType,
  type ViewRequest,
  type Workflow,
} from '@unfoldstack/shared';

/** A diagram before layout: what to show, not where. */
export interface ViewGraph {
  kind: 'graph' | 'sequence';
  title: string;
  nodes: Omit<DiagramNode, 'x' | 'y' | 'width' | 'height' | 'symbol'>[];
  edges: (Omit<DiagramEdge, 'points'> & { weight?: number })[];
  groups: { id: string; title: string }[];
  omitted: number;
  omittedEdges?: number;
  empty?: string;
}

export const MAX_NODES = 220;
/** Beyond this a drawing is a solid block of lines. Mermaid also refuses more than 500. */
export const MAX_EDGES = 300;
type VNode = ViewGraph['nodes'][number];

const LAYERS: { id: string; title: string; types: NodeType[] }[] = [
  { id: 'layer:ui', title: 'Interface', types: ['page', 'component'] },
  { id: 'layer:api', title: 'API', types: ['endpoint', 'route', 'controller', 'middleware'] },
  { id: 'layer:logic', title: 'Business logic', types: ['service', 'source', 'utility', 'config'] },
  { id: 'layer:data', title: 'Data', types: ['model', 'entity', 'database'] },
  { id: 'layer:external', title: 'External services', types: ['integration', 'infrastructure'] },
];
const groupFor = (t: NodeType) => LAYERS.find((l) => l.types.includes(t));

const vnode = (n: ArchNode, extra: Partial<VNode> = {}): VNode => ({
  id: n.id,
  type: n.type,
  title: n.name,
  status: n.status,
  ...((n.technology ?? n.description) ? { subtitle: n.technology ?? n.description } : {}),
  ...(n.evidence[0] ? { evidence: n.evidence[0] } : {}),
  ...extra,
});

/** The weakest claim wins when several edges are merged into one line, unless any is detected. */
const strongest = (a: FactStatus, b: FactStatus): FactStatus =>
  a === 'detected' || b === 'detected' ? 'detected' : a === 'inferred' || b === 'inferred' ? 'inferred' : 'recommended';

function collapse(
  edges: ArchEdge[],
  map: (id: string) => string | undefined,
  label?: (es: ArchEdge[]) => string | undefined,
): ViewGraph['edges'] {
  const out = new Map<string, ArchEdge[]>();
  for (const e of edges) {
    const a = map(e.from);
    const b = map(e.to);
    if (!a || !b || a === b) continue;
    const k = `${a}>${b}`;
    const list = out.get(k);
    if (list) list.push(e);
    else out.set(k, [e]);
  }
  return [...out].map(([k, es]) => {
    const text = label?.(es);
    const evidence: Evidence | undefined = es.find((e) => e.evidence[0])?.evidence[0];
    return {
      id: k,
      from: map(es[0]!.from)!,
      to: map(es[0]!.to)!,
      weight: es.length,
      status: es.map((e) => e.status).reduce(strongest),
      ...(text ? { label: text } : {}),
      ...(evidence ? { evidence } : {}),
    };
  });
}

const unique = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
const isReal = (e: ArchEdge) => e.label !== 'types only' && e.label !== 'registers' && e.label !== 'defines';
const verbs = (es: ArchEdge[]) => {
  const k = unique(es.map((e) => (e.kind === 'reads' || e.kind === 'writes' ? e.kind : undefined)));
  return k.length ? k.sort().join(' and ') : undefined;
};
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const cap = (g: ViewGraph) => capEdges(capNodes(g));
function capEdges(g: ViewGraph): ViewGraph {
  if (g.kind === 'sequence' || g.edges.length <= MAX_EDGES) return g;
  const edges = [...g.edges].sort((a, b) => (b.weight ?? 1) - (a.weight ?? 1)).slice(0, MAX_EDGES);
  return { ...g, edges, omittedEdges: g.edges.length - edges.length };
}
function capNodes(g: ViewGraph): ViewGraph {
  if (g.nodes.length <= MAX_NODES) return g;
  const degree = new Map<string, number>();
  for (const e of g.edges) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const keep = new Set(
    [...g.nodes]
      .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
      .slice(0, MAX_NODES)
      .map((n) => n.id),
  );
  return {
    ...g,
    omitted: g.nodes.length - keep.size,
    nodes: g.nodes.filter((n) => keep.has(n.id)),
    edges: g.edges.filter((e) => keep.has(e.from) && keep.has(e.to)),
  };
}

export function pickWorkflow(m: ArchitectureModel, req: Pick<ViewRequest, 'view' | 'workflow'>): Workflow | undefined {
  const pool = req.view === 'auth-flow' ? m.workflows.filter((w) => w.auth) : m.workflows;
  const chosen = req.workflow ? pool.find((w) => w.id === req.workflow) : undefined;
  if (chosen) return chosen;
  const signIn =
    req.view === 'auth-flow' ? pool.find((w) => /log-?in|sign-?in|token|session/i.test(w.name)) : undefined;
  return signIn ?? [...pool].sort((a, b) => b.steps.length - a.steps.length)[0];
}

export function buildView(m: ArchitectureModel, req: ViewRequest, impact?: ImpactReport): ViewGraph {
  const nodes = new Map(m.nodes.map((n) => [n.id, n]));
  /** What a module mostly holds, so its symbol and colour say something. */
  const roleOf = (module: ArchNode): NodeType => {
    const held = new Map<NodeType, number>();
    for (const n of m.nodes)
      if (n.parent === module.id && !['test', 'config', 'source', 'utility', 'module', 'endpoint'].includes(n.type))
        held.set(n.type, (held.get(n.type) ?? 0) + 1);
    return [...held].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'module';
  };
  const g = (partial: Partial<ViewGraph>): ViewGraph => {
    const out = {
      kind: 'graph' as const,
      title: VIEW_INFO[req.view].title,
      nodes: [],
      edges: [],
      groups: [],
      omitted: 0,
      ...partial,
    };
    out.groups = out.groups.filter((x) => out.nodes.some((n) => n.group === x.id));
    return cap(out);
  };
  const appOf = (id: string): string | undefined => {
    let n = nodes.get(id);
    for (let i = 0; n && i < 6; i++) {
      if (n.type === 'application') return n.id;
      n = n.parent ? nodes.get(n.parent) : undefined;
    }
    return undefined;
  };
  const real = m.edges.filter(isReal);
  const design = m.origin === 'design';
  const nothing = (what: string) => (design ? `This design has no ${what}.` : `No ${what} found in this project.`);

  switch (req.view) {
    case 'high-level': {
      // One box per (layer, module) so a module holding mixed roles still reads correctly.
      const boxes = new Map<string, { layer: string; module: ArchNode | undefined; members: ArchNode[] }>();
      const box = new Map<string, string>();
      // Code that sends requests to this system's own API belongs with the interface.
      const clients = new Set(m.edges.filter((e) => e.kind === 'requests').map((e) => e.from));
      for (const n of m.nodes) {
        if (
          n.type === 'test' ||
          n.type === 'module' ||
          n.type === 'application' ||
          n.type === 'entity' ||
          n.type === 'actor'
        )
          continue;
        const layer = clients.has(n.id) ? LAYERS[0] : groupFor(n.type);
        if (!layer) continue;
        const own =
          n.type === 'database' || n.type === 'integration' || n.type === 'infrastructure' || design || !n.parent;
        if (
          n.type === 'infrastructure' &&
          !real.some((e) => (e.to === n.id || e.from === n.id) && e.label !== 'depends on')
        )
          continue;
        const id = own ? n.id : `${layer.id}/${n.parent}`;
        box.set(n.id, id);
        const b = boxes.get(id) ?? { layer: layer.id, module: own ? undefined : nodes.get(n.parent!), members: [] };
        b.members.push(n);
        boxes.set(id, b);
      }
      for (const n of m.nodes)
        if (n.type === 'entity' && n.parent && box.has(n.parent)) box.set(n.id, box.get(n.parent)!);
      const vs = [...boxes].map(([id, b]): VNode => {
        if (!b.module) return vnode(b.members[0]!, { id, group: b.layer });
        const by = new Map<NodeType, number>();
        for (const x of b.members) by.set(x.type, (by.get(x.type) ?? 0) + 1);
        const main = [...by].sort((x, y) => y[1] - x[1])[0]![0];
        return {
          id,
          type: main,
          title: b.module.name,
          status: b.module.status,
          group: b.layer,
          subtitle: [...by]
            .map(([t, c]) =>
              plural(
                c,
                t === 'source'
                  ? 'file'
                  : t === 'utility'
                    ? 'helper'
                    : t === 'middleware'
                      ? 'middleware file'
                      : t === 'config'
                        ? 'config file'
                        : t,
              ),
            )
            .join(', '),
          ...(b.members[0]!.evidence[0] ? { evidence: b.members[0]!.evidence[0] } : {}),
        };
      });
      const actor = m.nodes.find((n) => n.type === 'actor');
      const layerOfBox = (id: string) => boxes.get(id)?.layer;
      const es = collapse(
        real,
        (id) => box.get(id),
        (x) => {
          const requests = x.filter((e) => e.kind === 'requests').length;
          return requests ? plural(requests, 'request') : verbs(x);
        },
        // This view answers how layers talk. Links within one belong to the module view, and make this one unreadably tall.
      ).filter((e) => layerOfBox(e.from) !== layerOfBox(e.to));
      if (actor) {
        vs.unshift(vnode(actor, { subtitle: undefined }));
        const entry = vs.filter((v) => v.group === 'layer:ui');
        const targets = entry.length
          ? entry.filter((v) => v.type === 'page')
          : vs.filter((v) => v.type === 'endpoint' || v.type === 'route');
        for (const t of targets.length ? targets : entry.slice(0, 1))
          es.push({ id: `user>${t.id}`, from: actor.id, to: t.id, status: 'inferred', label: 'uses' });
      }
      return g({
        nodes: vs,
        edges: es,
        groups: LAYERS.map(({ id, title }) => ({ id, title })),
        ...(vs.length ? {} : { empty: nothing('source files') }),
      });
    }

    case 'low-level': {
      const files = m.nodes.filter(
        (n) =>
          (n.id.startsWith('file:') || design) &&
          n.type !== 'test' &&
          n.type !== 'actor' &&
          n.type !== 'application' &&
          n.type !== 'module' &&
          n.type !== 'endpoint',
      );
      const inFocus = new Set(files.filter((n) => !req.focus || n.parent === req.focus).map((n) => n.id));
      if (req.focus)
        for (const e of real) {
          if (inFocus.has(e.from) && nodes.get(e.from)?.parent === req.focus) inFocus.add(e.to);
          if (nodes.get(e.to)?.parent === req.focus) inFocus.add(e.from);
        }
      const vs = files
        .filter((n) => inFocus.has(n.id))
        .map((n) => vnode(n, { subtitle: n.description ?? n.type, ...(n.parent ? { group: n.parent } : {}) }));
      const ids = new Set(vs.map((v) => v.id));
      return g({
        nodes: vs,
        edges: collapse(
          real,
          (id) => (ids.has(id) ? id : undefined),
          (es) => verbs(es),
        ),
        groups: m.nodes.filter((n) => n.type === 'module').map((n) => ({ id: n.id, title: n.name })),
        ...(vs.length ? {} : { empty: nothing('source files') }),
      });
    }

    case 'c4-context': {
      const ext = m.nodes.filter((n) => n.type === 'integration');
      const actors = m.nodes.filter((n) => n.type === 'actor');
      const sys: VNode = {
        id: 'system',
        type: 'application',
        title: m.name,
        subtitle: m.summary?.split(/(?<=\.)\s/)[0] ?? 'This system',
        status: design ? 'recommended' : 'detected',
      };
      return g({
        nodes: [
          ...actors.map((n) => vnode(n)),
          sys,
          ...ext.map((n) => vnode(n, { subtitle: n.description ?? 'External service' })),
        ],
        edges: [
          ...actors.map((a) => ({ id: `${a.id}>system`, from: a.id, to: 'system', label: 'uses', status: a.status })),
          ...collapse(
            m.edges.filter((e) => nodes.get(e.to)?.type === 'integration'),
            (id) => (nodes.get(id)?.type === 'integration' ? id : 'system'),
            () => 'calls',
          ),
        ],
      });
    }

    case 'c4-container': {
      const shown = m.nodes.filter((n) => ['application', 'database', 'integration', 'actor'].includes(n.type));
      const to = (id: string) => {
        const n = nodes.get(id);
        if (!n) return undefined;
        if (shown.includes(n)) return id;
        if (n.type === 'entity') return n.parent;
        return appOf(id);
      };
      const ids = new Set(shown.map((n) => n.id));
      const es = collapse(
        m.edges.filter((e) => e.label !== 'types only'),
        (id) => {
          const t = to(id);
          return t && ids.has(t) ? t : undefined;
        },
        (x) =>
          x.some((e) => e.kind === 'requests')
            ? `${plural(x.filter((e) => e.kind === 'requests').length, 'HTTP request')}`
            : verbs(x),
      );
      const actor = m.nodes.find((n) => n.type === 'actor');
      if (actor && !es.some((e) => e.from === actor.id)) {
        const called = new Set(
          es.filter((e) => ids.has(e.from) && nodes.get(e.from)?.type === 'application').map((e) => e.to),
        );
        for (const a of shown.filter((n) => n.type === 'application' && !called.has(n.id)))
          es.push({ id: `user>${a.id}`, from: actor.id, to: a.id, label: 'uses', status: 'inferred' });
      }
      return g({
        nodes: shown.map((n) => vnode(n, n.type === 'application' ? { group: 'system' } : {})),
        edges: es,
        groups: [{ id: 'system', title: m.name }],
        ...(shown.length ? {} : { empty: nothing('applications') }),
      });
    }

    case 'c4-component': {
      const mods = m.nodes.filter(
        (n) => n.type === 'module' && m.nodes.some((x) => x.parent === n.id && x.type !== 'test'),
      );
      const outside = m.nodes.filter((n) => n.type === 'database' || n.type === 'integration');
      const ids = new Set([...mods, ...outside].map((n) => n.id));
      if (design && !mods.length) return buildView(m, { ...req, view: 'high-level' });
      const to = (id: string): string | undefined =>
        ids.has(id) ? id : nodes.get(id)?.parent && ids.has(nodes.get(id)!.parent!) ? nodes.get(id)!.parent : undefined;
      return g({
        nodes: [
          ...mods.map((n) => {
            const roles = unique(m.nodes.filter((x) => x.parent === n.id && x.type !== 'test').map((x) => x.type));
            return vnode(n, {
              type: roleOf(n),
              subtitle: n.description ?? roles.slice(0, 3).join(', '),
              ...(n.parent ? { group: n.parent } : {}),
            });
          }),
          ...outside.map((n) => vnode(n)),
        ],
        edges: collapse(
          real.filter((e) => nodes.get(e.from)?.type !== 'test'),
          to,
          verbs,
        ),
        groups: m.nodes.filter((n) => n.type === 'application').map((n) => ({ id: n.id, title: n.name })),
        ...(mods.length ? {} : { empty: nothing('modules') }),
      });
    }

    case 'modules': {
      const mods = m.nodes.filter((n) => n.type === 'module');
      const ids = new Set(mods.map((n) => n.id));
      const es = collapse(
        m.edges.filter((e) => e.kind === 'imports'),
        (id) => {
          const p = nodes.get(id)?.parent;
          return p && ids.has(p) ? p : undefined;
        },
        (x) => plural(x.length, 'import'),
      );
      return g({
        nodes: mods.map((n) =>
          vnode(n, {
            type: roleOf(n),
            subtitle: plural(m.nodes.filter((x) => x.parent === n.id && x.id.startsWith('file:')).length, 'file'),
          }),
        ),
        edges: es,
        ...(mods.length ? {} : { empty: nothing('modules') }),
      });
    }

    case 'er': {
      const es = m.nodes.filter((n) => n.type === 'entity');
      return g({
        nodes: es.map((n) => vnode(n, { fields: n.fields ?? [] })),
        edges: m.edges
          .filter((e) => e.kind === 'references')
          .map((e) => ({
            id: e.id,
            from: e.from,
            to: e.to,
            status: e.status,
            ...(e.label ? { label: e.label } : {}),
            ...(e.evidence[0] ? { evidence: e.evidence[0] } : {}),
          })),
        ...(es.length
          ? {}
          : {
              empty: design
                ? 'This design has no entities.'
                : 'No Mongoose, Prisma, Drizzle, TypeORM, Sequelize, or SQL table definitions were found.',
            }),
      });
    }

    case 'api-flow': {
      const keep = new Set<string>();
      for (const w of m.workflows) {
        if (req.workflow && w.id !== req.workflow) continue;
        for (const s of w.steps)
          if (s.to !== 'actor:user' && s.from !== 'actor:user') {
            keep.add(s.from);
            keep.add(s.to);
          }
        keep.add(w.id);
      }
      const vs = m.nodes
        .filter((n) => keep.has(n.id))
        .map((n) =>
          vnode(n, {
            subtitle:
              n.type === 'endpoint'
                ? n.guards?.length
                  ? `Guarded by ${n.guards.join(', ')}`
                  : 'No middleware'
                : n.type,
          }),
        );
      const steps = m.workflows.filter((w) => !req.workflow || w.id === req.workflow).flatMap((w) => w.steps);
      const flow: ArchEdge[] = steps.map((s) => ({
        id: `${s.from}>${s.to}`,
        from: s.from,
        to: s.to,
        kind: s.kind,
        status: s.status,
        evidence: s.evidence,
        confidence: 1,
        label: s.label,
      }));
      return g({
        nodes: vs,
        edges: collapse(
          flow,
          (id) => (keep.has(id) ? id : undefined),
          (es) =>
            verbs(es) ??
            (req.workflow
              ? unique(es.map((e) => e.label))
                  .slice(0, 2)
                  .join(', ')
              : undefined),
        ),
        ...(vs.length ? {} : { empty: nothing('API endpoints') }),
      });
    }

    case 'data-flow': {
      const entities = m.nodes.filter((n) => n.type === 'entity');
      const vs = new Map<string, VNode>();
      const es: ArchEdge[] = [];
      for (const e of real) {
        if (e.kind !== 'reads' && e.kind !== 'writes' && e.kind !== 'requests') continue;
        const a = nodes.get(e.from)!;
        const b = nodes.get(e.to)!;
        if (a.type === 'test') continue;
        vs.set(a.id, vnode(a, { subtitle: a.description ?? a.type }));
        vs.set(b.id, vnode(b));
        // Data moves out of an entity when it is read.
        es.push(e.kind === 'reads' ? { ...e, from: e.to, to: e.from } : e);
      }
      for (const w of m.workflows) {
        const api = nodes.get(w.id);
        if (!api) continue;
        for (const s of w.steps)
          if (s.kind === 'reads' || s.kind === 'writes') {
            vs.set(api.id, vnode(api));
            const base = {
              id: `${w.id}>${s.from}`,
              kind: 'calls' as const,
              status: s.status,
              evidence: s.evidence,
              confidence: 1,
            };
            if (s.from !== api.id)
              es.push(
                s.kind === 'reads' ? { ...base, from: s.from, to: api.id } : { ...base, from: api.id, to: s.from },
              );
          }
      }
      return g({
        nodes: [...vs.values()],
        edges: collapse(es, (id) => (vs.has(id) ? id : undefined), verbs),
        ...(vs.size
          ? {}
          : {
              empty: entities.length
                ? 'Entities were found, but no code that reads or writes them could be traced.'
                : nothing('data entities'),
            }),
      });
    }

    case 'deployment': {
      const infra = m.nodes.filter((n) => n.type === 'infrastructure');
      if (!infra.length)
        return g({
          empty: design
            ? 'This design does not describe deployment.'
            : 'No Dockerfile, Compose file, hosting config, or CI workflow was found. Nothing is drawn, because guessing would be misleading.',
        });
      return g({
        nodes: infra.map((n) =>
          vnode(n, { subtitle: n.description ?? n.technology, group: `tech:${n.technology ?? 'Other'}` }),
        ),
        edges: collapse(
          m.edges.filter(
            (e) => nodes.get(e.from)?.type === 'infrastructure' && nodes.get(e.to)?.type === 'infrastructure',
          ),
          (id) => id,
          (es) => es[0]!.label,
        ),
        groups: unique(infra.map((n) => n.technology ?? 'Other')).map((t) => ({ id: `tech:${t}`, title: t })),
      });
    }

    case 'impact': {
      if (!impact) return g({ empty: 'Run a change impact analysis first.' });
      const items = [...impact.direct, ...impact.indirect, ...impact.endpoints, ...impact.entities];
      const vs: VNode[] = impact.changed
        .filter((c) => c.node && nodes.has(c.node))
        .map((c) => vnode(nodes.get(c.node!)!, { emphasis: 'changed', subtitle: `+${c.added} -${c.removed}` }));
      const es = new Map<string, ViewGraph['edges'][number]>();
      const kinds = new Map(m.edges.map((e) => [`${e.from}>${e.to}`, e]));
      for (const i of items) {
        if (vs.some((v) => v.id === i.node) || !nodes.has(i.node)) continue;
        vs.push(
          vnode(nodes.get(i.node)!, {
            emphasis: i.distance <= 1 ? 'direct' : 'indirect',
            subtitle: `${Math.round(i.confidence * 100)}% confidence`,
          }),
        );
      }
      const ids = new Set(vs.map((v) => v.id));
      for (const i of items) {
        const [a, b] = i.path.slice(-2);
        if (!a || !b || !ids.has(a) || !ids.has(b)) continue;
        const e = kinds.get(`${b}>${a}`) ?? kinds.get(`${a}>${b}`);
        // Arrows show the direction the change travels.
        es.set(`${a}>${b}`, {
          id: `${a}>${b}`,
          from: a,
          to: b,
          status: e?.status ?? 'inferred',
          ...(e?.evidence[0] ? { evidence: e.evidence[0] } : {}),
        });
      }
      return g({
        nodes: vs,
        edges: [...es.values()],
        ...(vs.length
          ? {}
          : {
              empty: impact.changed.length
                ? 'The changed files are not part of the analyzed source.'
                : 'There are no changes to analyze.',
            }),
      });
    }

    case 'auth-flow':
    case 'sequence': {
      const w = pickWorkflow(m, req);
      if (!w)
        return g({
          kind: 'sequence',
          empty:
            req.view === 'auth-flow'
              ? 'No sign-in, sign-up, or session endpoint was found, so there is no authentication flow to draw.'
              : nothing('API endpoints to follow'),
        });
      const order = unique(w.steps.flatMap((s) => [s.from, s.to]));
      const rank = (id: string) => ({ entity: 1, database: 1, integration: 2 })[nodes.get(id)?.type as string] ?? 0;
      order.sort((a, b) => rank(a) - rank(b));
      return g({
        kind: 'sequence',
        title: `${VIEW_INFO[req.view].title}: ${w.name}`,
        nodes: order.map((id) => vnode(nodes.get(id)!, { subtitle: nodes.get(id)!.type })),
        edges: w.steps.map((s, i) => ({
          id: `step-${i}`,
          from: s.from,
          to: s.to,
          label: s.label,
          status: s.status,
          ...(s.evidence[0] ? { evidence: s.evidence[0] } : {}),
        })),
      });
    }
  }
}
