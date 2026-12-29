import type { DiagramEdits, DiagramNode } from '@unfoldstack/shared';
import { symbolFor } from './symbols';
import type { ViewGraph } from './views';

export interface EditedView extends Omit<ViewGraph, 'nodes'> {
  nodes: Omit<DiagramNode, 'x' | 'y' | 'width' | 'height'>[];
}

/** Puts the user's changes on top of what the analysis found. Changes to things that no longer exist are ignored. */
export function applyEdits(v: ViewGraph, e?: DiagramEdits): EditedView {
  if (!e) return { ...v, nodes: v.nodes.map((n) => ({ ...n, symbol: symbolFor(n) })) };
  const hidden = new Set(e.hidden);
  const nodes: EditedView['nodes'] = v.nodes.map((n) => {
    const x = e.nodes[n.id];
    // The symbol follows what the code says, so renaming a component does not change what it is.
    const symbol = x?.symbol ?? symbolFor(n);
    return {
      ...n,
      symbol,
      ...(x?.title ? { title: x.title } : {}),
      ...(x?.subtitle !== undefined ? { subtitle: x.subtitle || undefined } : {}),
      ...(x?.color ? { color: x.color } : {}),
    };
  });
  if (v.kind === 'graph')
    for (const a of e.added) {
      const x = e.nodes[a.id];
      nodes.push({
        id: a.id,
        type: a.symbol === 'users' ? 'actor' : 'service',
        title: x?.title || a.title,
        symbol: x?.symbol ?? a.symbol,
        status: 'recommended',
        custom: true,
        ...(x?.subtitle ? { subtitle: x.subtitle } : {}),
        ...(x?.color ? { color: x.color } : {}),
      });
    }
  const shown = nodes.filter((n) => !hidden.has(n.id));
  const ids = new Set(shown.map((n) => n.id));
  const found = v.edges
    .filter((x) => !e.edges[x.id]?.hidden)
    .map((x) => {
      const label = e.edges[x.id]?.label;
      return label === undefined ? x : { ...x, label: label || undefined };
    });
  const links: ViewGraph['edges'] =
    v.kind === 'graph'
      ? e.links.map((l) => {
          const label = e.edges[l.id]?.label;
          return { ...l, status: 'recommended', custom: true, ...(label ? { label } : {}) };
        })
      : [];
  const { empty, ...rest } = v;
  return {
    ...rest,
    title: e.title || v.title,
    nodes: shown,
    edges: [...found, ...links].filter((x) => ids.has(x.from) && ids.has(x.to)),
    groups: v.groups.map((g) => ({ ...g, title: e.groups[g.id]?.title || g.title })),
    ...(empty && !shown.length ? { empty } : {}),
  };
}
