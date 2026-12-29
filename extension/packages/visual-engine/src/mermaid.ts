import type { ArchitectureModel, DiagramEdits, ImpactReport, ViewRequest } from '@unfoldstack/shared';
import { applyEdits } from './edits';
import { buildView } from './views';

/** Mermaid text is quoted and entity-escaped, so names from source code cannot alter the diagram. */
const q = (s: string) =>
  s
    .replace(/[#"<>`\\;{}[\]()|]/g, (c) => `#${c.charCodeAt(0)};`)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
const word = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || '_';

export function toMermaid(m: ArchitectureModel, req: ViewRequest, impact?: ImpactReport, edits?: DiagramEdits): string {
  const v = applyEdits(buildView(m, req, impact), edits);
  if (v.empty) return `flowchart TB\n  empty["${q(v.empty)}"]`;
  const ids = new Map(v.nodes.map((n, i) => [n.id, `n${i}`]));
  const id = (x: string) => ids.get(x)!;

  if (v.kind === 'sequence')
    return [
      'sequenceDiagram',
      ...v.nodes.map((n) => `  ${n.type === 'actor' ? 'actor' : 'participant'} ${id(n.id)} as ${q(n.title)}`),
      ...v.edges.map(
        (e) => `  ${id(e.from)}${e.status === 'detected' ? '->>' : '-->>'}${id(e.to)}: ${q(e.label ?? 'calls')}`,
      ),
    ].join('\n');

  if (req.view === 'er') {
    const names = new Map<string, string>();
    for (const n of v.nodes) {
      let w = word(n.title);
      while ([...names.values()].includes(w)) w += '_';
      names.set(n.id, w);
    }
    return [
      'erDiagram',
      ...v.nodes.map((n) =>
        n.fields?.length
          ? `  ${names.get(n.id)} {\n${n.fields.map((f) => `    ${word(f.type)} ${word(f.name)}${f.key ? ` ${f.key}` : ''}`).join('\n')}\n  }`
          : `  ${names.get(n.id)}`,
      ),
      ...v.edges.map((e) => `  ${names.get(e.from)} }o--|| ${names.get(e.to)} : "${q(e.label ?? 'references')}"`),
    ].join('\n');
  }

  const right = ['api-flow', 'data-flow', 'impact'].includes(req.view);
  const shape = (n: (typeof v.nodes)[number]) => {
    const t = `"${q(n.title)}${n.subtitle ? `<br/><small>${q(n.subtitle)}</small>` : ''}"`;
    if (n.type === 'database' || n.type === 'entity') return `[(${t})]`;
    if (n.type === 'actor') return `([${t}])`;
    if (n.type === 'integration') return `[[${t}]]`;
    return `[${t}]`;
  };
  const line = (n: (typeof v.nodes)[number], pad: string) => `${pad}${id(n.id)}${shape(n)}`;
  const guessed = v.nodes.filter((n) => n.status !== 'detected' && !n.custom);
  return [
    `flowchart ${right ? 'LR' : 'TB'}`,
    ...v.groups.flatMap((g, i) => [
      `  subgraph g${i}["${q(g.title)}"]`,
      ...v.nodes.filter((n) => n.group === g.id).map((n) => line(n, '    ')),
      '  end',
    ]),
    ...v.nodes.filter((n) => !n.group || !v.groups.some((g) => g.id === n.group)).map((n) => line(n, '  ')),
    ...v.edges.map(
      (e) =>
        `  ${id(e.from)} ${e.status === 'detected' || e.custom ? '-->' : '-.->'}${e.label ? `|"${q(e.label)}"|` : ''} ${id(e.to)}`,
    ),
    ...(guessed.length
      ? ['  classDef unproven stroke-dasharray: 5 4', `  class ${guessed.map((n) => id(n.id)).join(',')} unproven`]
      : []),
  ].join('\n');
}
