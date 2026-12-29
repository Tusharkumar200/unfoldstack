import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import ELK from 'elkjs/lib/elk.bundled.js';
import type { Arrangement, Board, BoardShape } from '@unfoldstack/shared';
import { boundsOf, labelSize, linesOf, parentsOf } from './board';
import { hits } from './script';

const elk = new ELK();
const FREE = new Set<BoardShape['kind']>(['text', 'note', 'pen']);
const n1 = (n: number) => Math.round(n * 10) / 10;

/** Lays out everything except loose text, notes and pen strokes, which stay where they are. */
export async function arrangeBoard(b: Board, stated?: Record<string, string>): Promise<Arrangement> {
  const linked = new Set(b.links.flatMap((l) => [l.from, l.to]).filter((e) => typeof e === 'string'));
  const items = b.shapes.filter((s) => !FREE.has(s.kind) || linked.has(s.id));
  const out: Arrangement = { shapes: {}, links: {} };
  if (!items.length) return out;
  const known = new Map(items.map((s) => [s.id, s]));
  const parents = stated ?? parentsOf(items);
  const parentOf = (id: string) => (known.get(parents[id] ?? '')?.kind === 'group' ? parents[id] : undefined);
  const within = (a: string, g: string) => {
    for (let p = parentOf(a), i = 0; p && i < 50; p = parentOf(p), i++) if (p === g) return true;
    return false;
  };
  const node = (s: BoardShape): ElkNode => {
    const children = items.filter((c) => parentOf(c.id) === s.id);
    if (!children.length) return { id: s.id, width: s.w, height: s.h };
    const title = linesOf(s).reduce((n, l) => n + l.size * 1.3, 0);
    return {
      id: s.id,
      layoutOptions: { 'elk.padding': `[top=26,left=26,bottom=${Math.ceil(title + 30)},right=26]` },
      children: children.map(node),
    };
  };
  const links = b.links.filter(
    (l) =>
      typeof l.from === 'string' &&
      typeof l.to === 'string' &&
      l.from !== l.to &&
      known.has(l.from) &&
      known.has(l.to) &&
      !within(l.from, l.to) &&
      !within(l.to, l.from),
  );
  const run = (direction: 'RIGHT' | 'DOWN') =>
    elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': direction,
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.layered.spacing.nodeNodeBetweenLayers': '48',
        'elk.spacing.nodeNode': '48',
        'elk.spacing.edgeNode': '24',
        'elk.spacing.edgeEdge': '18',
        'elk.layered.spacing.edgeNodeBetweenLayers': '20',
        'elk.spacing.componentComponent': '60',
        'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
        'elk.layered.considerModelOrder.strategy': 'PREFER_NODES',
        'elk.json.edgeCoords': 'ROOT',
      },
      children: items.filter((s) => !parentOf(s.id)).map(node),
      edges: links.map((l) => {
        const size = labelSize(l);
        return {
          id: l.id,
          sources: [l.from as string],
          targets: [l.to as string],
          ...(size ? { labels: [{ text: 'label', ...size, layoutOptions: { 'elk.edgeLabels.inline': 'true' } }] } : {}),
        };
      }),
    });
  const [across, down] = await Promise.all([run('RIGHT'), run('DOWN')]);
  const zoom = (r: ElkNode) => Math.min(1100 / r.width!, 680 / r.height!);
  const best = zoom(down) >= zoom(across) ? down : across;

  // The drawing keeps its top left corner, so it does not jump away from the reader.
  const settled = items.filter((s) => s.moved !== undefined || s.x || s.y);
  const origin = boundsOf({ shapes: settled, links: [] }) ?? { x: 0, y: 0 };
  const place = (list: ElkNode[], dx: number, dy: number) => {
    for (const c of list) {
      const [x, y] = [dx + c.x!, dy + c.y!];
      out.shapes[c.id] = { x: n1(x), y: n1(y), w: n1(c.width!), h: n1(c.height!) };
      place(c.children ?? [], x, y);
    }
  };
  place(best.children ?? [], origin.x, origin.y);
  const move = (p: { x: number; y: number }) => ({ x: n1(p.x + origin.x), y: n1(p.y + origin.y) });
  for (const e of (best.edges ?? []) as ElkExtendedEdge[]) {
    const s = e.sections?.[0];
    if (!s) continue;
    const l = e.labels?.[0];
    out.links[e.id] = {
      route: [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map(move),
      ...(l?.x !== undefined && l.y !== undefined
        ? { labelAt: move({ x: l.x + l.width! / 2, y: l.y + l.height! / 2 }) }
        : {}),
    };
  }
  // Loose text that would be covered moves below, all together.
  const boxes = Object.values(out.shapes);
  const loose = b.shapes.filter((s) => !known.has(s.id));
  const covered = loose.filter((s) => boxes.some((r) => hits(s, r, 0)));
  if (covered.length) {
    const top = Math.min(...covered.map((s) => s.y));
    const bottom = Math.max(...boxes.map((r) => r.y + r.h)) + 40;
    for (const s of covered) out.shapes[s.id] = { x: s.x, y: n1(s.y - top + bottom), w: s.w, h: s.h };
  }
  return out;
}
