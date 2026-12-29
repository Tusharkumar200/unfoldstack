import type { ArchitectureModel, ArchNode, DriftReport, Finding } from '@unfoldstack/shared';
import type { DocReference } from '@unfoldstack/project-scanner';
import { findCycles, nodeMap } from './graph';

const LABEL: Partial<Record<ArchNode['type'], string>> = {
  endpoint: 'Endpoint',
  entity: 'Data model',
  integration: 'Integration',
  database: 'Database',
  infrastructure: 'Infrastructure',
  module: 'Module',
  application: 'Application',
};
const TRACKED = new Set(Object.keys(LABEL));

/** Compares the saved baseline with the current code. Pure: it never edits documentation. */
export function detectDrift(
  baseline: ArchitectureModel,
  current: ArchitectureModel,
  docs: DocReference[] = [],
  now = new Date(),
): DriftReport {
  const findings: Finding[] = [];
  const add = (
    rule: string,
    key: string,
    severity: Finding['severity'],
    f: Pick<Finding, 'title' | 'detail' | 'nodes' | 'evidence' | 'suggestion'>,
  ) => findings.push({ ...f, id: `${rule}:${key}`, rule, severity, source: 'static' });
  const before = nodeMap(baseline);
  const after = nodeMap(current);
  const accept = 'If this is intended, save the current architecture as the new baseline.';

  // ---- Components
  const removed = baseline.nodes.filter((n) => !after.has(n.id));
  const added = current.nodes.filter((n) => !before.has(n.id));
  const renamedTo = new Set<string>();
  for (const n of removed) {
    const files = n.id.startsWith('file:');
    if (files && n.type === 'test') continue;
    const twin = files
      ? added.find(
          (a) =>
            a.id.startsWith('file:') &&
            !renamedTo.has(a.id) &&
            (a.name === n.name ||
              (!!n.exports?.length && n.exports.join() !== 'default' && n.exports.join() === a.exports?.join())),
        )
      : undefined;
    if (twin) {
      renamedTo.add(twin.id);
      add('renamed', n.id, 'low', {
        title: `${n.id.slice(5)} moved to ${twin.id.slice(5)}`,
        detail: 'The file kept its name or its exports.',
        nodes: [twin.id],
        evidence: twin.evidence.slice(0, 1),
        suggestion: 'Update documents that mention the old path.',
      });
    } else if (TRACKED.has(n.type) || ['controller', 'service', 'middleware', 'page'].includes(n.type))
      add('removed', n.id, n.type === 'endpoint' || n.type === 'entity' ? 'high' : 'medium', {
        title: `${LABEL[n.type] ?? 'File'} ${files ? n.id.slice(5) : n.name} no longer exists`,
        detail: n.evidence[0]
          ? `The baseline recorded it at ${n.evidence[0].file}:${n.evidence[0].line}.`
          : 'It is in the baseline only.',
        nodes: [],
        evidence: [],
        suggestion: `Restore it if the removal was accidental. ${accept}`,
      });
  }
  for (const n of added)
    if (TRACKED.has(n.type))
      add('added', n.id, n.type === 'integration' || n.type === 'database' ? 'medium' : 'low', {
        title: `${LABEL[n.type]} ${n.name} is not in the baseline`,
        detail: 'It was added after the baseline was saved.',
        nodes: [n.id],
        evidence: n.evidence.slice(0, 2),
        suggestion: accept,
      });

  // ---- Data models
  for (const n of current.nodes) {
    const old = before.get(n.id);
    if (n.type !== 'entity' || !old) continue;
    const was = new Map((old.fields ?? []).map((f) => [f.name, f]));
    const is = new Map((n.fields ?? []).map((f) => [f.name, f]));
    const notes = [
      ...[...was.keys()].filter((k) => !is.has(k)).map((k) => `removed ${k}`),
      ...[...is.keys()].filter((k) => !was.has(k)).map((k) => `added ${k}`),
      ...[...is.values()].flatMap((f) => {
        const o = was.get(f.name);
        if (!o) return [];
        return [
          ...(o.type !== f.type ? [`${f.name} changed from ${o.type} to ${f.type}`] : []),
          ...(o.required !== f.required ? [`${f.name} is ${f.required ? 'now' : 'no longer'} required`] : []),
          ...(o.references !== f.references ? [`${f.name} now references ${f.references ?? 'nothing'}`] : []),
        ];
      }),
    ];
    if (notes.length)
      add('entity-changed', n.id, notes.some((x) => /removed|changed|now required/.test(x)) ? 'high' : 'medium', {
        title: `${n.name} has a different shape than the baseline`,
        detail: notes.join('; '),
        nodes: [n.id],
        evidence: n.evidence.slice(0, 1),
        suggestion: `Check stored data, then regenerate the entity diagram. ${accept}`,
      });
  }

  // ---- Endpoint protection and handlers
  for (const n of current.nodes) {
    const old = before.get(n.id);
    if (n.type !== 'endpoint' || !old) continue;
    const lost = (old.guards ?? []).filter((g) => !(n.guards ?? []).includes(g));
    if (lost.length)
      add('guard-removed', n.id, 'high', {
        title: `${n.name} no longer runs ${lost.join(', ')}`,
        detail: 'The baseline has this middleware on the endpoint.',
        nodes: [n.id],
        evidence: n.evidence.slice(0, 1),
        suggestion: `Put the middleware back unless access rules changed on purpose. ${accept}`,
      });
  }

  // ---- Dependencies, compared at the level a design document would describe
  const kindPair = (m: ArchitectureModel, map: Map<string, ArchNode>) => {
    const out = new Map<string, ArchitectureModel['edges']>();
    for (const e of m.edges) {
      if (e.label === 'types only' || e.label === 'defines' || e.label === 'registers') continue;
      const a = map.get(e.from);
      const b = map.get(e.to);
      if (!a || !b || a.type === 'test' || a.type === 'actor') continue;
      const target =
        b.type === 'entity' || b.type === 'integration' || b.type === 'database'
          ? b.type
          : b.id.startsWith('file:')
            ? b.type
            : undefined;
      if (!target || !a.id.startsWith('file:') || a.type === target) continue;
      const k = `${a.type}>${target}`;
      out.set(k, [...(out.get(k) ?? []), e]);
    }
    return out;
  };
  const oldPairs = kindPair(baseline, before);
  for (const [k, es] of kindPair(current, after)) {
    if (oldPairs.has(k)) continue;
    const [a, b] = k.split('>');
    const data = b === 'entity' || b === 'model';
    add('new-dependency', k, data && a !== 'service' ? 'high' : 'medium', {
      title: `New kind of dependency: ${a} to ${b === 'entity' ? 'database entity' : b}`,
      detail: `No ${a} did this when the baseline was saved. Now: ${es
        .slice(0, 4)
        .map((e) => `${after.get(e.from)!.name} ${e.kind} ${after.get(e.to)!.name}`)
        .join('; ')}${es.length > 4 ? `; and ${es.length - 4} more` : ''}.`,
      nodes: [...new Set(es.flatMap((e) => [e.from, e.to]))].slice(0, 20),
      evidence: es.flatMap((e) => e.evidence.slice(0, 1)).slice(0, 6),
      suggestion: data && a !== 'service' ? `Move the data access into a service. ${accept}` : accept,
    });
  }
  const moduleEdges = (m: ArchitectureModel, map: Map<string, ArchNode>) => {
    const out = new Map<string, ArchitectureModel['edges']>();
    for (const e of m.edges) {
      const a = map.get(e.from);
      const b = map.get(e.to);
      if (
        e.kind !== 'imports' ||
        e.label === 'types only' ||
        a?.type === 'test' ||
        !a?.parent ||
        !b?.parent ||
        a.parent === b.parent
      )
        continue;
      const k = `${a.parent}>${b.parent}`;
      out.set(k, [...(out.get(k) ?? []), e]);
    }
    return out;
  };
  const oldModules = moduleEdges(baseline, before);
  for (const [k, es] of moduleEdges(current, after)) {
    const [a, b] = k.split('>') as [string, string];
    if (oldModules.has(k) || !before.has(a) || !before.has(b)) continue;
    add('new-module-dependency', k, 'medium', {
      title: `${after.get(a)!.name} now imports from ${after.get(b)!.name}`,
      detail: 'The baseline has no dependency between these modules.',
      nodes: [a, b],
      evidence: es.flatMap((e) => e.evidence.slice(0, 1)).slice(0, 5),
      suggestion: accept,
    });
  }
  const oldCycles = new Set(findCycles(baseline).map((c) => c.join()));
  for (const c of findCycles(current))
    if (!oldCycles.has(c.join()))
      add('new-cycle', c.join(), 'medium', {
        title: 'New import cycle',
        detail: [...c, c[0]!].map((x) => x.slice(5)).join(' > '),
        nodes: c,
        evidence: c.flatMap(
          (id) =>
            current.edges
              .find((e) => e.kind === 'imports' && e.from === id && c.includes(e.to))
              ?.evidence.slice(0, 1) ?? [],
        ),
        suggestion: 'Move the shared part into its own file.',
      });

  findings.push(...staleDocs(current, docs));
  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((x, y) => order[x.severity] - order[y.severity]);
  return {
    baselineCreatedAt: baseline.createdAt,
    ...(baseline.commit ? { baselineCommit: baseline.commit } : {}),
    createdAt: now.toISOString(),
    findings,
  };
}

/** Markdown that points at files or endpoints which no longer exist. */
export function staleDocs(current: ArchitectureModel, docs: DocReference[]): Finding[] {
  const files = current.nodes.filter((n) => n.id.startsWith('file:')).map((n) => n.id.slice(5));
  const shape = (s: string) =>
    s
      .replace(/\{(\w+)\}|\[(\w+)\]/g, ':x')
      .replace(/:\w+/g, ':x')
      .replace(/[/.]+$/, '');
  const endpoints = new Set(current.nodes.filter((n) => n.type === 'endpoint').map((n) => shape(n.name)));
  const anyPaths = new Set([...endpoints].filter((e) => e.startsWith('ANY ')).map((e) => e.slice(4)));
  const out: Finding[] = [];
  for (const d of docs) {
    const target = shape(d.target);
    const ok =
      d.kind === 'file'
        ? files.some((f) => f === d.target || f.endsWith('/' + d.target))
        : endpoints.size === 0 || endpoints.has(target) || anyPaths.has(target.split(' ')[1] ?? '');
    if (ok) continue;
    out.push({
      id: `stale-doc:${d.file}:${d.line}:${d.target}`,
      rule: 'stale-doc',
      severity: 'low',
      source: 'static',
      title: `${d.file} mentions ${d.target}, which is not in the code`,
      detail: d.text ?? '',
      nodes: [],
      evidence: [{ file: d.file, line: d.line, ...(d.text ? { text: d.text } : {}) }],
      suggestion: `Update line ${d.line} of ${d.file}.`,
    });
  }
  return out;
}
