import type { Diagram, DiagramEdge, DiagramGroup, DiagramNode, Point, StyleId } from '@archvision/shared';
import { mix, textOn } from './color';
import { fit, HEADER, ICON, ROW, shownFields, textWidth } from './metrics';
import { ellipse, SYMBOLS, type Role } from './symbols';
import { colorOf, DASH, layerOf, STYLES, type Style } from './theme';

/** Renderer-neutral drawing. The canvas, SVG, PNG, PDF, PPTX, and GIF all draw from this one list. */
export type Shape =
  | {
      kind: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      r?: number;
      fill?: string;
      stroke?: string;
      width?: number;
      dash?: readonly number[];
    }
  | { kind: 'line'; points: Point[]; stroke: string; width: number; dash?: readonly number[]; arrow?: boolean }
  /** `d` holds absolute M, L, C and Z commands only. */
  | { kind: 'path'; d: string; fill?: string; stroke?: string; width?: number }
  /** The travelling dot of an animation. */
  | { kind: 'marker'; x: number; y: number; r: number; fill: string }
  | {
      kind: 'text';
      x: number;
      y: number;
      text: string;
      size: number;
      color: string;
      bold?: boolean;
      align?: 'left' | 'center' | 'right';
      width: number;
    };
export interface Scene {
  width: number;
  height: number;
  background: string;
  grid?: string;
  /** Where the diagram's own zero point falls in the scene. */
  origin: Point;
  shapes: Shape[];
}

export const MARGIN = 40;
export const GRID = 32;
const HEAD = 92;
const FOOT = 46;

export function pointAlong(points: Point[], t: number): Point {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let left = lengths.reduce((a, b) => a + b, 0) * Math.min(1, Math.max(0, t));
  for (const [i, l] of lengths.entries()) {
    if (left <= l || i === lengths.length - 1) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const k = l ? Math.min(1, left / l) : 0;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    left -= l;
  }
  return points[0]!;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const n2 = (n: number) => Math.round(n * 100) / 100;

/** Rounded polyline path, shared by the canvas and SVG export. */
export function roundedPath(points: Point[], r = 6): string {
  if (points.length < 2) return '';
  let d = `M${n2(points[0]!.x)} ${n2(points[0]!.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y);
    const l2 = Math.hypot(c.x - b.x, c.y - b.y);
    const k = Math.min(r, l1 / 2, l2 / 2);
    if (!l1 || !l2) continue;
    const s = { x: b.x - ((b.x - a.x) / l1) * k, y: b.y - ((b.y - a.y) / l1) * k };
    const e = { x: b.x + ((c.x - b.x) / l2) * k, y: b.y + ((c.y - b.y) / l2) * k };
    d += `L${n2(s.x)} ${n2(s.y)}Q${n2(b.x)} ${n2(b.y)} ${n2(e.x)} ${n2(e.y)}`;
  }
  const last = points[points.length - 1]!;
  return d + `L${n2(last.x)} ${n2(last.y)}`;
}
export function arrowHead(points: Point[], size = 8): Point[] {
  const b = points[points.length - 1]!;
  const a = [...points].reverse().find((p) => Math.hypot(p.x - b.x, p.y - b.y) > 0.5) ?? { x: b.x, y: b.y - 1 };
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / l;
  const uy = (b.y - a.y) / l;
  const w = size * 0.45;
  return [
    b,
    { x: b.x - ux * size - uy * w, y: b.y - uy * size + ux * w },
    { x: b.x - ux * size + uy * w, y: b.y - uy * size - ux * w },
  ];
}

/** Scales and moves path data, which holds coordinates only. */
export const movePath = (d: string, x: number, y: number, k = 1) => {
  let i = 0;
  return d.replace(/-?\d+(?:\.\d+)?/g, (n) => String(n2(Number(n) * k + (i++ % 2 ? y : x))));
};
export function move(s: Shape, x: number, y: number): Shape {
  if (s.kind === 'line') return { ...s, points: s.points.map((p) => ({ x: p.x + x, y: p.y + y })) };
  if (s.kind === 'path') return { ...s, d: movePath(s.d, x, y) };
  return { ...s, x: s.x + x, y: s.y + y };
}

type Paint = Record<Role, string>;
export function symbolShapes(
  n: Pick<DiagramNode, 'symbol'>,
  x: number,
  y: number,
  size: number,
  paint: Paint,
  outline?: string,
) {
  const k = size / 64;
  return SYMBOLS[n.symbol].parts.map((p): Shape => {
    const d = movePath(p.d, x, y, k);
    const width = (p.width ?? 0) * k;
    if (!outline)
      return { kind: 'path', d, ...(p.fill ? { fill: paint[p.fill] } : { stroke: paint[p.stroke!], width }) };
    return p.fill
      ? { kind: 'path', d, fill: p.fill === 'k' ? outline : paint[p.fill], stroke: outline, width: 1.6 }
      : { kind: 'path', d, stroke: outline, width: Math.max(1.6, width * 0.6) };
  });
}
const flat = (c: string, s: Style): Paint => ({
  a: c,
  b: mix(c, '#FFFFFF', s.dark ? 0.55 : 0.62),
  d: mix(c, '#000000', 0.24),
  k: mix(c, '#FFFFFF', 0.93),
  g: '#5FE08A',
});
/** Everything in one light tone, for a coloured ground. */
export const glyph = (on: string, ground: string): Paint => ({
  a: on,
  b: mix(on, ground, 0.42),
  d: mix(on, ground, 0.24),
  k: ground,
  g: ground,
});
const outlined = (s: Style): Paint => ({ a: s.panel, b: s.paper, d: s.paper, k: s.panel, g: s.panel });

/** A solid block seen slightly from the right. Databases, queues and servers get their own body. */
function block(n: DiagramNode, c: string): Shape[] {
  const front = mix(c, '#2A3347', 0.82);
  const top = mix(c, '#8B97AE', 0.62);
  const side = mix(front, '#000000', 0.42);
  const dark = '#0B101B';
  const path = (d: string, fill: string): Shape => ({ kind: 'path', d, fill });
  const box = (x: number, y: number, w: number, h: number, deep = 11): Shape[] => [
    path(`M${x} ${y}L${x + deep} ${y - deep * 0.7}L${x + w + deep} ${y - deep * 0.7}L${x + w} ${y}Z`, top),
    path(
      `M${x + w} ${y}L${x + w + deep} ${y - deep * 0.7}L${x + w + deep} ${y + h - deep * 0.7}L${x + w} ${y + h}Z`,
      side,
    ),
    { kind: 'rect', x, y, w, h, fill: front },
  ];
  const { w, h } = ICON.block;
  switch (n.symbol) {
    case 'database':
      return [
        path('M20 13L20 59C20 66 34 70 52 70C70 70 84 66 84 59L84 13Z', front),
        path('M68 21C78 19 84 16 84 13L84 59C84 63 78 67 68 69Z', side),
        { kind: 'path', d: 'M20 29C20 36 34 40 52 40C70 40 84 36 84 29', stroke: dark, width: 1.6 },
        { kind: 'path', d: 'M20 45C20 52 34 56 52 56C70 56 84 52 84 45', stroke: dark, width: 1.6 },
        path(ellipse(52, 13, 32, 10), top),
        path(ellipse(52, 13, 23, 6), c),
      ];
    case 'queue':
    case 'cache': {
      const on = n.symbol === 'cache' ? c : dark;
      return [
        ...box(2, 16, w - 15, 44),
        ...[0, 1, 2, 3].map((i): Shape => ({
          kind: 'rect',
          x: 9 + i * 20,
          y: 25,
          w: 16,
          h: 26,
          r: 3,
          fill: i ? on : c,
        })),
      ];
    }
    case 'server':
    case 'container':
      return [
        ...box(20, 9, 50, h - 11),
        { kind: 'rect', x: 26, y: 21, w: 38, h: 41, r: 2, fill: dark },
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i): Shape => ({
          kind: 'rect',
          x: 29 + (i % 3) * 11.5,
          y: 25 + Math.floor(i / 3) * 12,
          w: 9,
          h: 8,
          r: 1.5,
          fill: i < 3 ? c : mix(c, dark, 0.78),
        })),
        path(ellipse(28, 15, 1.8, 1.8), '#5FE08A'),
      ];
    default:
      return [
        ...box(2, 11, w - 15, h - 13),
        path(ellipse(31, 38, 20, 20), dark),
        ...symbolShapes(n, 18, 25, 26, { a: c, b: mix(c, '#FFFFFF', 0.4), d: mix(c, dark, 0.35), k: dark, g: c }),
        { kind: 'rect', x: 57, y: 30, w: 26, h: 3, r: 1.5, fill: top },
        { kind: 'rect', x: 57, y: 38, w: 20, h: 3, r: 1.5, fill: mix(top, front, 0.4) },
        { kind: 'rect', x: 57, y: 46, w: 12, h: 3, r: 1.5, fill: mix(top, front, 0.4) },
        path(ellipse(82, 18, 2, 2), '#5FE08A'),
      ];
  }
}

const outlineOf = (n: DiagramNode, s: Style) =>
  n.emphasis === 'changed' ? s.signal : n.emphasis === 'indirect' ? s.muted : undefined;

/** One component, drawn from its own top left corner. */
export function nodeShapes(n: DiagramNode, style: StyleId, form: Diagram['form']): Shape[] {
  const s = STYLES[style];
  const c = colorOf(n, s);
  if (n.fields) return tableShapes(n, s, c);
  return form === 'icon' ? iconShapes(n, s, c) : cardShapes(n, s, c);
}

function iconShapes(n: DiagramNode, s: Style, c: string): Shape[] {
  const { w, h } = ICON[s.icon];
  const x = (n.width - w) / 2;
  const out: Shape[] = [];
  if (s.icon === 'flat') out.push(...symbolShapes(n, x, 0, w, flat(c, s)));
  else if (s.icon === 'outline') out.push(...symbolShapes(n, x + 1, 1, w - 2, outlined(s), c));
  else if (s.icon === 'tile') {
    const on = textOn(c);
    out.push({ kind: 'rect', x, y: 0, w, h, r: 7, fill: c }, ...symbolShapes(n, x + 10, 10, w - 20, glyph(on, c)));
  } else out.push(...block(n, c).map((q) => move(q, x, 0)));
  const dash = DASH[n.status];
  const ring = outlineOf(n, s) ?? (dash ? c : undefined);
  if (ring)
    out.unshift({
      kind: 'rect',
      x: x - 5,
      y: -5,
      w: w + 10,
      h: h + 10,
      r: 11,
      stroke: ring,
      width: n.emphasis === 'changed' ? 3 : 1.5,
      ...(dash ? { dash } : {}),
    });
  const base = { kind: 'text', x: n.width / 2, align: 'center', width: n.width } as const;
  out.push({
    ...base,
    y: h + 22,
    text: fit(n.title, 14, n.width),
    size: 14,
    color: s.name ?? s.ink,
    bold: true,
  });
  if (n.subtitle) out.push({ ...base, y: h + 38, text: fit(n.subtitle, 11.5, n.width), size: 11.5, color: s.muted });
  return out;
}

function cardShapes(n: DiagramNode, s: Style, c: string): Shape[] {
  const { width: w, height: h } = n;
  const dash = DASH[n.status];
  const solid = s.card === 'solid';
  const fill = solid ? c : s.card === 'tint' ? mix(c, s.panel, 0.9) : s.panel;
  const ink = solid ? textOn(c) : s.ink;
  const edge = outlineOf(n, s) ?? (solid ? mix(c, '#000000', 0.22) : s.card === 'panel' ? s.rule : c);
  const inner = w - 62;
  const out: Shape[] = [
    {
      kind: 'rect',
      x: 0,
      y: 0,
      w,
      h,
      r: 9,
      fill,
      stroke: edge,
      width: n.emphasis === 'changed' ? 3 : 1.5,
      ...(dash ? { dash } : {}),
    },
  ];
  const y = (h - 36) / 2;
  if (s.card === 'outline') out.push(...symbolShapes(n, 12, y + 1, 34, outlined(s), c));
  else if (solid) out.push(...symbolShapes(n, 13, y + 2, 32, glyph(ink, c)));
  else
    out.push(
      { kind: 'rect', x: 10, y, w: 36, h: 36, r: 7, fill: c },
      ...symbolShapes(n, 16, y + 6, 24, glyph(textOn(c), c)),
    );
  out.push({
    kind: 'text',
    x: 54,
    y: n.subtitle ? h / 2 - 3 : h / 2 + 5,
    text: fit(n.title, 14, inner),
    size: 14,
    color: ink,
    bold: true,
    width: inner,
  });
  if (n.subtitle)
    out.push({
      kind: 'text',
      x: 54,
      y: h / 2 + 14,
      text: fit(n.subtitle, 11.5, inner),
      size: 11.5,
      color: solid ? mix(ink, c, 0.14) : s.muted,
      width: inner,
    });
  return out;
}

function tableShapes(n: DiagramNode, s: Style, c: string): Shape[] {
  const w = n.width;
  const dash = DASH[n.status];
  const on = textOn(c);
  const inner = w - 28;
  const bar = HEADER - 6;
  const k = 9 * 0.4477;
  const out: Shape[] = [
    { kind: 'rect', x: 0, y: 0, w, h: n.height, r: 9, fill: s.panel },
    // Rounded on top only, so it meets the first row squarely.
    {
      kind: 'path',
      d: `M0 ${bar}L0 9C0 ${n2(k)} ${n2(k)} 0 9 0L${n2(w - 9)} 0C${n2(w - k)} 0 ${w} ${n2(k)} ${w} 9L${w} ${bar}Z`,
      fill: c,
    },
    ...symbolShapes(n, 12, 9, 22, glyph(on, c)),
    { kind: 'text', x: 44, y: 26, text: fit(n.title, 14, w - 56), size: 14, color: on, bold: true, width: w - 56 },
  ];
  const rows = shownFields(n);
  rows.forEach((f, i) => {
    const y = HEADER + i * ROW;
    const typeW = textWidth(f.type, 12) + 4;
    const nameW = Math.max(40, inner - typeW - 30);
    if (i % 2) out.push({ kind: 'rect', x: 1, y: y - 1, w: w - 2, h: ROW, fill: mix(c, s.panel, 0.93) });
    if (f.key)
      out.push({
        kind: 'text',
        x: 14,
        y: y + 13,
        text: f.key,
        size: 10,
        color: s.dark ? c : mix(c, '#000000', 0.15),
        bold: true,
        width: 24,
      });
    out.push(
      {
        kind: 'text',
        x: 38,
        y: y + 13,
        text: fit(f.name, 12, nameW),
        size: 12,
        color: s.ink,
        bold: f.required,
        width: nameW,
      },
      {
        kind: 'text',
        x: w - 14,
        y: y + 13,
        text: fit(f.type, 12, inner - 60),
        size: 12,
        color: s.muted,
        align: 'right',
        width: typeW,
      },
    );
  });
  if (n.fields!.length > rows.length)
    out.push({
      kind: 'text',
      x: 38,
      y: HEADER + rows.length * ROW + 13,
      text: `${n.fields!.length - rows.length} more`,
      size: 11.5,
      color: s.muted,
      width: inner,
    });
  out.push({
    kind: 'rect',
    x: 0,
    y: 0,
    w,
    h: n.height,
    r: 9,
    stroke: outlineOf(n, s) ?? c,
    width: n.emphasis === 'changed' ? 3 : 1.5,
    ...(dash ? { dash } : {}),
  });
  return out;
}

/** A zone takes the colour most of its members have. */
export function groupColor(g: DiagramGroup, d: Pick<Diagram, 'nodes' | 'style'>): string {
  const s = STYLES[d.style];
  const tally = new Map<string, number>();
  for (const n of d.nodes)
    if (n.group === g.id) tally.set(s.layers[layerOf(n)], (tally.get(s.layers[layerOf(n)]) ?? 0) + 1);
  return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? s.muted;
}
export function groupShapes(g: DiagramGroup, color: string, style: StyleId): { back: Shape[]; title: Shape[] } {
  const s = STYLES[style];
  const fill = mix(color, s.paper, s.dark ? 0.9 : 0.95);
  const text = fit(g.title, 13, g.width - 32);
  return {
    back: [
      {
        kind: 'rect',
        x: 0,
        y: 0,
        w: g.width,
        h: g.height,
        r: 14,
        fill,
        stroke: s.dark ? mix(color, s.paper, 0.3) : color,
        width: 1.5,
        dash: [7, 5],
      },
    ],
    // Titles sit above the lines, on their own ground, so a crossing link never strikes through them.
    title: [
      { kind: 'rect', x: 10, y: 8, w: textWidth(text, 13) + 14, h: 22, r: 4, fill },
      {
        kind: 'text',
        x: 16,
        y: 24,
        text,
        size: 13,
        color: s.dark ? mix(color, '#FFFFFF', 0.35) : mix(color, '#000000', 0.2),
        bold: true,
        width: g.width - 32,
      },
    ],
  };
}

export function linkColor(e: DiagramEdge, from: DiagramNode | undefined, style: StyleId): string {
  const s = STYLES[style];
  return s.colorLinks && from ? mix(colorOf(from, s), s.paper, 0.12) : s.line;
}
export const linkWidth = 1.8;

/** The heading and the key, in the diagram's own coordinates. */
export function sheet(d: Diagram): {
  head: Shape[];
  foot: Shape[];
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const s = STYLES[d.style];
  const facts = [
    `Revision ${d.revision}`,
    `${d.filesScanned} files read`,
    ...(d.edits.added.length || d.edits.links.length || Object.keys(d.edits.nodes).length || d.edits.hidden.length
      ? ['Edited by hand']
      : []),
  ].join(', ');
  const used = (['detected', 'inferred', 'recommended'] as const).filter((x) =>
    [...d.nodes, ...d.edges].some((q) => !q.custom && q.status === x),
  );
  const names = { detected: 'Found in code', inferred: 'Inferred', recommended: 'Recommended' };
  const keyW = used.map((u) => 44 + textWidth(names[u], 12) + 22);
  const footW = textWidth(facts, 12) + 40 + keyW.reduce((a, b) => a + b, 0);
  const title = fit(d.title, 28, 1100);
  const width = Math.max(d.width, textWidth(title, 28) * 1.05, footW);
  const x = d.x - (width - d.width) / 2;
  const center = d.x + d.width / 2;
  const foot: Shape[] = [];
  const y = d.y + d.height + FOOT - 6;
  let at = center - footW / 2;
  for (const [i, u] of used.entries()) {
    const dash = DASH[u];
    foot.push(
      {
        kind: 'line',
        points: [
          { x: at, y: y - 4 },
          { x: at + 34, y: y - 4 },
        ],
        stroke: s.line,
        width: linkWidth,
        ...(dash ? { dash } : {}),
      },
      { kind: 'text', x: at + 42, y, text: names[u], size: 12, color: s.muted, width: 100 },
    );
    at += keyW[i]!;
  }
  foot.push({ kind: 'text', x: at + 20, y, text: facts, size: 12, color: s.muted, width: textWidth(facts, 12) });
  return {
    head: [
      {
        kind: 'text',
        x: center,
        y: d.y - HEAD + 30,
        text: title,
        size: 28,
        color: s.ink,
        bold: true,
        align: 'center',
        width,
      },
      {
        kind: 'text',
        x: center,
        y: d.y - HEAD + 53,
        text: d.project,
        size: 14,
        color: s.muted,
        align: 'center',
        width,
      },
    ],
    foot,
    x,
    y: d.y - HEAD,
    width,
    height: d.height + HEAD + FOOT,
  };
}

/**
 * @param step For animation frames: links after this index are faint, and a marker travels
 *   along link `floor(step)` by its fractional part.
 */
export function buildScene(d: Diagram, step?: number): Scene {
  const s = STYLES[d.style];
  const frame = sheet(d);
  const shapes: Shape[] = [];
  const labels: Shape[] = [];
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  for (const g of d.groups) {
    const { back, title } = groupShapes(g, groupColor(g, d), d.style);
    shapes.push(...back.map((q) => move(q, g.x, g.y)));
    labels.push(...title.map((q) => move(q, g.x, g.y)));
  }
  if (d.kind === 'sequence')
    for (const n of d.nodes) {
      const x = n.x + n.width / 2;
      shapes.push({
        kind: 'line',
        points: [
          { x, y: n.y + n.height + 4 },
          { x, y: d.height },
        ],
        stroke: mix(colorOf(n, s), s.paper, 0.45),
        width: 1.5,
        dash: [3, 4],
      });
    }
  d.edges.forEach((e, i) => {
    const pts = e.points;
    const pending = step !== undefined && i > step;
    const active = step !== undefined && Math.floor(step) === i;
    const dash = DASH[e.status];
    if (pts.length < 2 || (d.kind === 'sequence' && pending)) return;
    const seq = d.kind === 'sequence';
    const own = seq ? colorOf(byId.get(e.from)!, s) : linkColor(e, byId.get(e.from), d.style);
    shapes.push({
      kind: 'line',
      points: pts,
      stroke: active ? s.signal : own,
      width: active ? 2.8 : linkWidth,
      arrow: true,
      ...(dash && !e.custom ? { dash } : {}),
    });
    if (e.label) {
      const mid = seq ? { x: (pts[0]!.x + pts[1]!.x) / 2, y: pts[0]!.y - 8 } : (e.labelAt ?? pointAlong(pts, 0.5));
      const size = seq ? 12 : 11.5;
      const room = seq ? Math.max(120, Math.abs(pts[1]!.x - pts[0]!.x) - 16) : 170;
      const text = fit(e.label, size, room);
      const w = textWidth(text, size) + 12;
      labels.push({
        kind: 'rect',
        x: mid.x - w / 2,
        y: seq ? mid.y - 12 : mid.y - 9,
        w,
        h: seq ? 16 : 18,
        r: 4,
        fill: s.paper,
      });
      labels.push({
        kind: 'text',
        x: mid.x,
        y: seq ? mid.y : mid.y + 4,
        text,
        size,
        color: active ? s.signal : seq ? s.ink : s.muted,
        align: 'center',
        width: w,
      });
    }
    if (active) {
      const dot = pointAlong(pts, step! - i);
      labels.push({ kind: 'marker', x: dot.x, y: dot.y, r: 6, fill: s.signal });
    }
  });
  shapes.push(...labels);
  for (const n of d.nodes) shapes.push(...nodeShapes(n, d.style, d.form).map((q) => move(q, n.x, n.y)));
  shapes.push(...frame.head, ...frame.foot);
  const origin = { x: MARGIN - frame.x, y: MARGIN - frame.y };
  return {
    width: frame.width + MARGIN * 2,
    height: frame.height + MARGIN * 2,
    background: s.paper,
    ...(s.grid ? { grid: s.grid } : {}),
    origin,
    shapes: shapes.map((q) => move(q, origin.x, origin.y)),
  };
}

export function toSvg(s: Scene, options: { fontCss?: string } = {}): string {
  const dash = (d?: readonly number[]) => (d ? ` stroke-dasharray="${d.join(' ')}"` : '');
  const body = s.shapes.map((x) => {
    switch (x.kind) {
      case 'rect':
        return `<rect x="${n2(x.x)}" y="${n2(x.y)}" width="${n2(x.w)}" height="${n2(x.h)}"${x.r ? ` rx="${x.r}"` : ''} fill="${x.fill ?? 'none'}"${x.stroke ? ` stroke="${x.stroke}" stroke-width="${x.width ?? 1}"${dash(x.dash)}` : ''}/>`;
      case 'line':
        return `<path d="${roundedPath(x.points)}" fill="none" stroke="${x.stroke}" stroke-width="${x.width}"${dash(x.dash)}/>${
          x.arrow
            ? `<polygon points="${arrowHead(x.points)
                .map((p) => `${n2(p.x)},${n2(p.y)}`)
                .join(' ')}" fill="${x.stroke}"/>`
            : ''
        }`;
      case 'path':
        return `<path d="${x.d}" fill="${x.fill ?? 'none'}"${x.stroke ? ` stroke="${x.stroke}" stroke-width="${n2(x.width ?? 1)}" stroke-linecap="round" stroke-linejoin="round"` : ''}/>`;
      case 'marker':
        return `<circle cx="${n2(x.x)}" cy="${n2(x.y)}" r="${x.r}" fill="${x.fill}"/>`;
      case 'text':
        return `<text x="${n2(x.x)}" y="${n2(x.y)}" font-size="${x.size}" fill="${x.color}"${x.bold ? ' font-weight="600"' : ''}${x.align && x.align !== 'left' ? ` text-anchor="${x.align === 'center' ? 'middle' : 'end'}"` : ''}>${esc(x.text)}</text>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(s.width)}" height="${n2(s.height)}" viewBox="0 0 ${n2(s.width)} ${n2(s.height)}" font-family="'IBM Plex Sans', 'Segoe UI', Helvetica, Arial, sans-serif">${options.fontCss ? `<style>${options.fontCss}</style>` : ''}<rect width="100%" height="100%" fill="${s.background}"/>${s.grid ? `<defs><pattern id="grid" width="${GRID}" height="${GRID}" patternUnits="userSpaceOnUse"><path d="M${GRID} 0L0 0L0 ${GRID}" fill="none" stroke="${s.grid}"/></pattern></defs><rect width="100%" height="100%" fill="url(#grid)"/>` : ''}${body.join('')}</svg>`;
}
