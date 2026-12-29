import type { ArchEdge, ArchitectureModel, Evidence, Finding, ImpactItem, ImpactReport } from '@unfoldstack/shared';
import type { DocReference } from '@unfoldstack/project-scanner';
import { fileId, findCycles, neighbours, nodeMap } from './graph';

export interface FileChange {
  file: string;
  previous?: string;
  change: 'added' | 'modified' | 'deleted' | 'renamed';
  added: number;
  removed: number;
  /** Changed line ranges in the new file. */
  ranges: [number, number][];
}
export interface FunctionRange {
  name: string;
  line: number;
  endLine: number;
}

/** Parses `git diff --unified=0` output (with a/ b/ prefixes). */
export function parseDiff(diff: string): FileChange[] {
  const out: FileChange[] = [];
  let current: FileChange | undefined;
  let inHunk = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/.exec(line);
      current = { file: m?.[2] ?? '', change: 'modified', added: 0, removed: 0, ranges: [] };
      out.push(current);
      inHunk = false;
    } else if (!current) continue;
    else if (line.startsWith('@@')) {
      inHunk = true;
      const m = /\+(\d+)(?:,(\d+))?/.exec(line);
      const start = Number(m?.[1] ?? 1);
      const count = m?.[2] === undefined ? 1 : Number(m[2]);
      current.ranges.push([start, start + Math.max(count, 1) - 1]);
    } else if (inHunk) {
      if (line.startsWith('+')) current.added++;
      else if (line.startsWith('-')) current.removed++;
    } else if (line.startsWith('new file')) current.change = 'added';
    else if (line.startsWith('deleted file')) current.change = 'deleted';
    else if (line.startsWith('rename from ')) {
      current.change = 'renamed';
      current.previous = line.slice(12);
    } else if (line.startsWith('rename to ')) current.file = line.slice(10);
  }
  return out.filter((c) => c.file);
}

const VERB: Partial<Record<ArchEdge['kind'], string>> = {
  imports: 'imports',
  calls: 'calls into',
  handles: 'is handled by',
  guards: 'is guarded by',
  reads: 'reads',
  writes: 'writes',
  references: 'references',
  requests: 'sends requests to',
  uses: 'depends on',
};

export function analyzeImpact(
  model: ArchitectureModel,
  changes: FileChange[],
  options: { base: string; docs?: DocReference[]; functions?: (file: string) => FunctionRange[]; now?: Date },
): ImpactReport {
  const nodes = nodeMap(model);
  const incoming = neighbours(model, 'in');
  const outgoing = neighbours(model, 'out');
  const hits = new Map<string, ImpactItem>();
  const roots: { id: string; confidence: number; via: string }[] = [];

  const changed = changes.map((c) => {
    const id = fileId(c.file);
    const known = nodes.has(id);
    if (known) {
      roots.push({ id, confidence: 1, via: c.file });
      // Entities defined and endpoints registered in a changed file change with it.
      for (const e of outgoing.get(id) ?? [])
        if (e.label === 'defines' || e.label === 'registers') {
          const n = nodes.get(e.to)!;
          hits.set(e.to, {
            node: e.to,
            name: n.name,
            type: n.type,
            distance: 1,
            confidence: 0.9,
            path: [id, e.to],
            reason: `${e.label === 'defines' ? 'Defined' : 'Registered'} in ${c.file}`,
            evidence: e.evidence.slice(0, 2),
          });
          if (e.label === 'defines') roots.push({ id: e.to, confidence: 0.9, via: c.file });
        }
    }
    const symbols = (options.functions?.(c.file) ?? [])
      .filter((f) => f.name !== '<module>' && c.ranges.some(([a, b]) => a <= f.endLine && b >= f.line))
      .map((f) => (f.name.startsWith('inline@') ? `handler at line ${f.line}` : f.name));
    return {
      file: c.file,
      change: c.change,
      added: c.added,
      removed: c.removed,
      symbols: [...new Set(symbols)],
      ...(known ? { node: id } : {}),
    };
  });

  const changedIds = new Set(changed.map((c) => c.node).filter((x): x is string => !!x));
  for (const root of roots) {
    const queue = [
      { id: root.id, distance: root.id.startsWith('file:') ? 0 : 1, confidence: root.confidence, path: [root.id] },
    ];
    const seen = new Set([root.id]);
    for (const item of queue) {
      if (item.distance >= 8) continue;
      for (const e of incoming.get(item.id) ?? []) {
        if (e.label === 'registers' || e.label === 'defines' || e.label === 'types only' || seen.has(e.from)) continue;
        const n = nodes.get(e.from);
        if (!n || n.type === 'actor' || changedIds.has(e.from)) continue;
        seen.add(e.from);
        // Each hop weakens the claim: a dependency may not use the part that changed.
        const confidence = Math.round(item.confidence * e.confidence * (item.distance === 0 ? 0.9 : 0.8) * 100) / 100;
        const path = [...item.path, e.from];
        const previous = hits.get(e.from);
        if (!previous || confidence > previous.confidence)
          hits.set(e.from, {
            node: e.from,
            name: n.name,
            type: n.type,
            distance: item.distance + 1,
            confidence,
            path,
            reason: `${n.name} ${VERB[e.kind] ?? 'uses'} ${nodes.get(item.id)?.name ?? item.id}`,
            evidence: e.evidence.slice(0, 2),
          });
        queue.push({ id: e.from, distance: item.distance + 1, confidence, path });
      }
    }
  }
  // Data the changed code touches directly.
  for (const id of changedIds)
    for (const e of outgoing.get(id) ?? []) {
      const n = nodes.get(e.to);
      if (n?.type === 'entity' && !hits.has(e.to))
        hits.set(e.to, {
          node: e.to,
          name: n.name,
          type: n.type,
          distance: 1,
          confidence: 0.7,
          path: [id, e.to],
          reason: `Changed code ${e.kind} ${n.name}`,
          evidence: e.evidence.slice(0, 2),
        });
    }

  const all = [...hits.values()]
    .filter((h) => !changedIds.has(h.node))
    .sort((a, b) => a.distance - b.distance || b.confidence - a.confidence);
  const code = all.filter((h) => !['endpoint', 'entity', 'test', 'module', 'application'].includes(h.type));
  const endpoints = all.filter((h) => h.type === 'endpoint');
  const entities = all.filter((h) => h.type === 'entity');
  const affected = new Set([...changedIds, ...endpoints.map((e) => e.node), ...entities.map((e) => e.node)]);
  const workflows = model.workflows
    .filter(
      (w) =>
        endpoints.some((e) => e.node === w.id) || w.steps.some((s) => changedIds.has(s.to) || changedIds.has(s.from)),
    )
    .map((w) => ({ id: w.id, name: w.name }));
  const tests = [
    ...new Set([
      ...all.filter((h) => h.type === 'test').map((h) => h.node.slice(5)),
      ...changes.filter((c) => nodes.get(fileId(c.file))?.type === 'test').map((c) => c.file),
    ]),
  ];
  const files = new Set(changes.flatMap((c) => [c.file, c.previous ?? c.file]));
  const docs: Evidence[] = (options.docs ?? [])
    .filter((d) =>
      d.kind === 'file'
        ? [...files].some((f) => f === d.target || f.endsWith('/' + d.target))
        : [...affected].includes(`api:${d.target}`),
    )
    .map(({ file, line, text }) => ({ file, line, ...(text ? { text } : {}) }));

  // ---- Risks, each tied to something counted above
  const risks: Finding[] = [];
  const risk = (
    id: string,
    severity: Finding['severity'],
    title: string,
    detail: string,
    suggestion: string,
    ids: string[],
    evidence: Evidence[] = [],
  ) => risks.push({ id, rule: 'impact', severity, title, detail, suggestion, nodes: ids, evidence, source: 'static' });
  for (const c of changes)
    if (c.change === 'deleted' || (c.change === 'renamed' && c.previous)) {
      const old = c.previous ?? c.file;
      const base = old.replace(/\.[^.]+$/, '');
      const broken = model.unknowns.filter(
        (u) => u.includes('could not be resolved') && u.includes(base.split('/').pop()!),
      );
      if (broken.length)
        risk(
          `removed-${old}`,
          'high',
          `${old} is gone but still imported`,
          broken.join(' '),
          'Update or remove these imports.',
          [],
        );
    }
  const modelChanges = changed.filter((c) => c.node && nodes.get(c.node)?.type === 'model');
  for (const c of modelChanges)
    risk(
      `schema-${c.file}`,
      'high',
      `Data model changed in ${c.file}`,
      'Stored records keep the old shape until they are migrated.',
      'Check whether existing data needs a migration or a default value.',
      [c.node!],
      [{ file: c.file, line: 1 }],
    );
  const guards = changed.filter((c) => c.node && nodes.get(c.node)?.type === 'middleware');
  for (const c of guards) {
    const n = endpoints.filter((e) => e.path.includes(c.node!)).length;
    if (n)
      risk(
        `guard-${c.file}`,
        'high',
        `Middleware in ${c.file} protects ${n} endpoint${n > 1 ? 's' : ''}`,
        'A mistake here changes access or request handling on every one of them.',
        'Test both an allowed and a rejected request.',
        [c.node!],
        [{ file: c.file, line: 1 }],
      );
  }
  if (all.length >= 20)
    risk(
      'wide',
      'medium',
      `${all.length} parts of the system can reach this change`,
      'The change sits in widely shared code.',
      'Consider splitting the change, or releasing it separately.',
      [...changedIds],
    );
  const cyclic = findCycles(model).filter((c) => c.some((id) => changedIds.has(id)));
  for (const c of cyclic)
    risk(
      `cycle-${c.join()}`,
      'medium',
      'Changed code is part of an import cycle',
      c
        .map((id) => id.slice(5))
        .concat(c[0]!.slice(5))
        .join(' > '),
      'Load order can make these modules see each other half-initialized. Move the shared part into its own file.',
      c,
    );
  const runtime = changed.filter((c) => c.node && nodes.get(c.node)?.type !== 'test');
  if (runtime.length && !tests.length)
    risk(
      'untested',
      'medium',
      'No test imports the changed code',
      'No test file depends on it, directly or indirectly.',
      'Add a test for the changed behaviour before merging.',
      runtime.map((c) => c.node!),
    );

  const validation = [
    ...(tests.length ? [`Run the related tests: ${tests.join(', ')}`] : []),
    ...endpoints.slice(0, 8).map((e) => `Send a request to ${e.name} and check the response and status code.`),
    ...entities.slice(0, 5).map((e) => `Check that ${e.name} records are still read and written correctly.`),
    ...[...new Set(all.filter((h) => h.type === 'page').map((h) => h.name))]
      .slice(0, 5)
      .map((n) => `Open ${n} in the browser and exercise it.`),
    ...(docs.length ? [`Review ${[...new Set(docs.map((d) => d.file))].join(', ')} for outdated descriptions.`] : []),
  ];
  return {
    base: options.base,
    createdAt: (options.now ?? new Date()).toISOString(),
    changed,
    direct: code.filter((h) => h.distance === 1),
    indirect: code.filter((h) => h.distance > 1),
    endpoints,
    entities,
    workflows,
    tests,
    docs,
    risks,
    validation,
  };
}
