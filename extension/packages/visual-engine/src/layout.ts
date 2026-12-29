import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import ELK from 'elkjs/lib/elk.bundled.js';
import type {
  ArchitectureModel,
  Diagram,
  DiagramEdge,
  DiagramEdits,
  DiagramNode,
  Point,
  ImpactReport,
  StyleId,
  ViewRequest,
} from '@unfoldstack/shared';
import { NO_EDITS } from '@unfoldstack/shared';
import { applyEdits, type EditedView } from './edits';
import { buildView } from './views';
import { body, elbow, HEADER, ICON, ROW, shownFields, textWidth } from './metrics';
import { STYLES, type Style } from './theme';

type Laid = EditedView['nodes'][number];
function size(n: Laid, form: Diagram['form'], s: Style) {
  if (n.fields) {
    const rows = shownFields(n);
    const width = Math.max(
      200,
      textWidth(n.title, 14) + 72,
      ...rows.map((f) => textWidth(f.name, 12) + textWidth(f.type, 12) + 72),
    );
    const extra = n.fields.length > rows.length ? 1 : 0;
    return { width: Math.min(360, Math.ceil(width)), height: HEADER + (rows.length + extra) * ROW + 10 };
  }
  const w = Math.max(textWidth(n.title, 14) * 1.04, textWidth(n.subtitle ?? '', 11.5));
  if (form === 'card') return { width: Math.round(Math.min(300, Math.max(150, w + 76))), height: 56 };
  const icon = ICON[s.icon];
  return {
    width: Math.round(Math.min(190, Math.max(icon.w + 16, w + 8))),
    height: icon.h + (n.subtitle ? 44 : 28),
  };
}

/** Symbols are large, so a busy drawing falls back to cards in the same colours. */
const ICON_LIMIT = 36;
const elk = new ELK();

export async function layoutView(
  m: ArchitectureModel,
  req: ViewRequest,
  style: StyleId = 'bright',
  edits: DiagramEdits = NO_EDITS,
  impact?: ImpactReport,
): Promise<Diagram> {
  const view = applyEdits(buildView(m, req, impact), edits);
  const s = STYLES[style];
  // Tables look the same in every style, so their arrangement is shared between styles too.
  const form = view.nodes.length > ICON_LIMIT || view.nodes.some((n) => n.fields) ? 'card' : s.form;
  const { [form === 'icon' ? 'iconPositions' : 'positions']: positions } = edits;
  const base = {
    view: req.view,
    style,
    form,
    edits,
    kind: view.kind,
    title: view.title,
    project: m.name,
    revision: m.commit ?? m.createdAt.slice(0, 10),
    filesScanned: m.filesScanned,
    omitted: view.omitted,
    omittedEdges: view.omittedEdges ?? 0,
    ...(view.empty ? { empty: view.empty } : {}),
  };
  const nodes = view.nodes;
  const kept = view.edges.map(({ weight: _, ...e }) => e);
  // Labels are unreadable on crowded drawings, and placing them there takes minutes.
  const crowded = kept.length > 90 && view.kind !== 'sequence';
  const edges = crowded ? kept.map((e) => ({ ...e, label: undefined })) : kept;
  if (!nodes.length) return { ...base, nodes: [], edges: [], groups: [], x: 0, y: 0, width: 0, height: 0 };
  if (view.kind === 'sequence') return { ...base, ...layoutSequence(nodes, edges, (n) => size(n, form, s)) };

  const groups = view.groups.filter((g) => nodes.some((n) => n.group === g.id));
  const groupIds = new Set(groups.map((g) => g.id));
  const child = (n: (typeof nodes)[number]): ElkNode => ({
    id: n.id,
    ...size(n, form, s),
    ...(form === 'icon' && !n.fields
      ? {
          layoutOptions: {
            'elk.alignment': 'CENTER',
            // Keeps links beside the symbol, clear of the label below it.
            'elk.spacing.portsSurrounding': `[top=6,left=6,bottom=${n.subtitle ? 50 : 34},right=6]`,
          },
        }
      : {}),
  });
  // Something added by hand must not push everything else around.
  const loose = new Set(nodes.filter((n) => n.custom && positions[n.id]).map((n) => n.id));
  const automatic = nodes.filter((n) => !loose.has(n.id));
  const icons = form === 'icon';
  const run = (direction: 'RIGHT' | 'DOWN'): Promise<ElkNode> =>
    elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': direction,
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.layered.spacing.nodeNodeBetweenLayers': direction === 'DOWN' ? '44' : icons ? '46' : '56',
        'elk.spacing.nodeNode': icons ? '36' : '28',
        'elk.spacing.edgeNode': '20',
        'elk.layered.spacing.edgeNodeBetweenLayers': '14',
        'elk.spacing.componentComponent': '48',
        'elk.layered.nodePlacement.strategy': crowded ? 'BRANDES_KOEPF' : 'NETWORK_SIMPLEX',
        'elk.json.edgeCoords': 'ROOT',
        'elk.edgeLabels.inline': 'true',
        // Quality search is superlinear, so relax it on large graphs.
        'elk.layered.thoroughness': kept.length > 400 ? '1' : crowded || nodes.length > 120 ? '2' : '7',
      },
      children: [
        ...groups.map((g) => ({
          id: g.id,
          layoutOptions: {
            'elk.padding': `[top=${TOP},left=22,bottom=20,right=22]`,
            'elk.nodeSize.constraints': 'MINIMUM_SIZE',
            'elk.nodeSize.minimum': `(${Math.ceil(Math.min(340, textWidth(g.title, 13) * 1.06 + 40))}, 80)`,
          },
          children: automatic.filter((n) => n.group === g.id).map(child),
        })),
        ...automatic.filter((n) => !n.group || !groupIds.has(n.group)).map(child),
      ],
      edges: edges
        .filter((e) => !e.custom)
        .map((e) => ({
          id: e.id,
          sources: [e.from],
          targets: [e.to],
          ...(e.label ? { labels: [{ text: e.label, width: textWidth(e.label, 11.5) + 12, height: 18 }] } : {}),
        })),
    });
  const sideways = req.view === 'er' || req.view === 'api-flow' || req.view === 'data-flow' || req.view === 'impact';
  let result = await run(sideways ? 'RIGHT' : 'DOWN');
  if (!sideways && (icons || result.height! > result.width!)) {
    // Tall drawings are hard to read on a screen or slide, so keep whichever direction can be shown larger.
    const other = await run('RIGHT');
    const zoom = (r: ElkNode) => Math.min(1000 / r.width!, 650 / r.height!);
    if (zoom(other) > zoom(result)) result = other;
  }

  const placed = new Map<string, DiagramNode>();
  const boxes: Diagram['groups'] = [];
  const place = (list: ElkNode[], dx: number, dy: number) => {
    for (const c of list) {
      const x = dx + (c.x ?? 0);
      const y = dy + (c.y ?? 0);
      const n = nodes.find((v) => v.id === c.id);
      if (n)
        placed.set(n.id, {
          ...n,
          ...(n.group && !groupIds.has(n.group) ? { group: undefined } : {}),
          x,
          y,
          width: c.width!,
          height: c.height!,
        });
      else {
        boxes.push({
          id: c.id,
          title: groups.find((g) => g.id === c.id)!.title,
          x,
          y,
          width: c.width!,
          height: c.height!,
        });
        place(c.children ?? [], x, y);
      }
    }
  };
  place(result.children ?? [], 0, 0);

  for (const n of nodes) if (loose.has(n.id)) placed.set(n.id, { ...n, ...size(n, form, s), ...positions[n.id]! });
  const moved = new Set<string>();
  for (const [id, p] of Object.entries(positions)) {
    const n = placed.get(id);
    if (!n) continue;
    Object.assign(n, p);
    moved.add(id);
  }
  // A group always wraps its members, wherever the user put them.
  for (const b of boxes) {
    const inside = [...placed.values()].filter((n) => n.group === b.id);
    if (!inside.some((n) => moved.has(n.id))) continue;
    b.x = Math.min(...inside.map((n) => n.x)) - 22;
    b.y = Math.min(...inside.map((n) => n.y)) - TOP;
    b.width = Math.max(...inside.map((n) => n.x + n.width)) + 22 - b.x;
    b.height = Math.max(...inside.map((n) => n.y + n.height)) + 20 - b.y;
  }
  const laidEdges = new Map((result.edges as ElkExtendedEdge[] | undefined)?.map((e) => [e.id, e]));
  const routed: DiagramEdge[] = edges.map((e) => {
    const laid = laidEdges.get(e.id);
    const section = laid?.sections?.[0];
    const l = laid?.labels?.[0];
    const auto = section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : undefined;
    const untouched = auto && !moved.has(e.from) && !moved.has(e.to);
    const [a, b] = [placed.get(e.from)!, placed.get(e.to)!];
    const points = untouched ? touch(auto, a, b, form, s) : elbow(body(a, form, s), body(b, form, s));
    return {
      ...e,
      points: points.map(({ x, y }) => ({ x, y })),
      ...(untouched && l?.x !== undefined && l.y !== undefined
        ? { labelAt: { x: l.x + (l.width ?? 0) / 2, y: l.y + (l.height ?? 0) / 2 } }
        : {}),
    };
  });
  const out = [...placed.values()];
  const all = [...out, ...boxes];
  // Dragging can push nodes above or left of zero; exports start from this origin instead.
  const x = Math.min(0, ...all.map((n) => n.x), ...routed.flatMap((e) => e.points.map((p) => p.x)));
  const y = Math.min(0, ...all.map((n) => n.y), ...routed.flatMap((e) => e.points.map((p) => p.y)));
  return {
    ...base,
    nodes: out,
    edges: routed,
    groups: boxes,
    x,
    y,
    width: Math.ceil(
      -x +
        Math.max(
          ...all.map((n) => n.x + n.width),
          ...routed.flatMap((e) => e.points.map((p) => p.x)),
          ...routed.map((e) => (e.labelAt ? e.labelAt.x + textWidth(e.label ?? '', 11.5) / 2 + 8 : 0)),
        ),
    ),
    height: Math.ceil(
      -y + Math.max(...all.map((n) => n.y + n.height), ...routed.flatMap((e) => e.points.map((p) => p.y))),
    ),
  };
}

/** Links that arrive from the side should reach the symbol, not stop at the edge of its wider label. */
function touch(points: Point[], a: DiagramNode, b: DiagramNode, form: Diagram['form'], s: Style): Point[] {
  const out = points.map(({ x, y }) => ({ x, y }));
  // Rounding inside the layout engine leaves some lines a pixel off straight.
  for (let i = 1; i < out.length; i++) {
    const [p, q] = [out[i - 1]!, out[i]!];
    const last = i === out.length - 1;
    const [from, to] = last ? [q, p] : [p, q];
    if (Math.abs(p.x - q.x) < 3) to.x = from.x;
    if (Math.abs(p.y - q.y) < 3) to.y = from.y;
  }
  if (form !== 'icon') return out;
  const pull = (p: Point, next: Point, n: DiagramNode) => {
    if (n.fields || Math.abs(p.y - next.y) > 0.5 || p.y > n.y + ICON[s.icon].h) return;
    const gap = Math.max(0, (n.width - ICON[s.icon].w) / 2 - 8);
    p.x += p.x > n.x + n.width / 2 ? -gap : gap;
  };
  pull(out[0]!, out[1]!, a);
  pull(out.at(-1)!, out.at(-2)!, b);
  return out;
}
/** Space above a zone's members, for its title. */
const TOP = 48;

function layoutSequence(
  nodes: Laid[],
  edges: EditedView['edges'],
  sizeOf: (n: Laid) => { width: number; height: number },
): Pick<Diagram, 'nodes' | 'edges' | 'groups' | 'x' | 'y' | 'width' | 'height'> {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const sizes = nodes.map(sizeOf);
  // Each gap must fit the labels of messages between neighbours.
  const gap = nodes.map((_, i) => (i === 0 ? 0 : (sizes[i - 1]!.width + sizes[i]!.width) / 2 + 28));
  for (const e of edges) {
    const a = Math.min(index.get(e.from)!, index.get(e.to)!);
    const b = Math.max(index.get(e.from)!, index.get(e.to)!);
    if (b - a === 1) gap[b] = Math.max(gap[b]!, textWidth(e.label ?? '', 12) + 48);
  }
  let x = sizes[0]!.width / 2;
  const centers = nodes.map((_, i) => (x += gap[i]!));
  const top = Math.max(...sizes.map((x) => x.height));
  const step = 46;
  const height = top + 40 + edges.length * step + 16;
  return {
    nodes: nodes.map((n, i) => ({ ...n, ...sizes[i]!, x: centers[i]! - sizes[i]!.width / 2, y: 0 })),
    edges: edges.map((e, i) => {
      const y = top + 48 + i * step;
      return {
        ...e,
        points: [
          { x: centers[index.get(e.from)!]!, y },
          { x: centers[index.get(e.to)!]!, y },
        ],
      };
    }),
    groups: [],
    x: 0,
    y: 0,
    width: Math.ceil(centers[centers.length - 1]! + sizes[sizes.length - 1]!.width / 2),
    height,
  };
}
