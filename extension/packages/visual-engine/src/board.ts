import type { Arrangement, Board, BoardEnd, BoardLink, BoardShape, Point, TextSize } from '@unfoldstack/shared';
import { mix, textOn } from './color';
import { textWidth } from './metrics';
import { arrowHead, glyph, move, symbolShapes, type Scene, type Shape } from './scene';
import { ellipse } from './symbols';

export interface Paper {
  paper: string;
  ink: string;
  muted: string;
  line: string;
}
export const PAPERS: Record<Board['paper'], Paper> = {
  light: { paper: '#FFFFFF', ink: '#1B2430', muted: '#5A6573', line: '#566171' },
  dark: { paper: '#0E1020', ink: '#F4F4F8', muted: '#A6A8BD', line: '#A6A8BD' },
};
/** The usual C4 colours first: blues for what you build, grey for what others run. */
export const BOARD_COLORS = {
  Blue: '#2F78C4',
  'Light blue': '#8FC4F9',
  'Dark blue': '#1F4E7D',
  Grey: '#6B7380',
  Green: '#1B7F53',
  Yellow: '#F2C744',
  Orange: '#E8833A',
  Red: '#C93A52',
  Purple: '#7A4FD0',
} as const;
export const TEXT_SIZE: Record<TextSize, number> = { s: 12, m: 15, l: 20, xl: 30 };
export const START_SIZE: Record<BoardShape['kind'], { w: number; h: number }> = {
  box: { w: 176, h: 96 },
  person: { w: 144, h: 150 },
  database: { w: 168, h: 116 },
  circle: { w: 130, h: 130 },
  decision: { w: 176, h: 124 },
  icon: { w: 132, h: 98 },
  group: { w: 420, h: 280 },
  text: { w: 20, h: 21 },
  note: { w: 168, h: 130 },
  pen: { w: 1, h: 1 },
};
export const START_COLOR: Partial<Record<BoardShape['kind'], string>> = {
  box: BOARD_COLORS.Blue,
  person: BOARD_COLORS['Light blue'],
  database: BOARD_COLORS.Blue,
  circle: BOARD_COLORS.Green,
  decision: BOARD_COLORS.Orange,
  icon: BOARD_COLORS.Blue,
  note: BOARD_COLORS.Yellow,
};

export type Rect = { x: number; y: number; w: number; h: number };
const LEADING = 1.3;
const GLYPH = 56;

function wrap(text: string, size: number, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) <= max) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    while (word.length > 1 && textWidth(word, size) > max) {
      let n = word.length - 1;
      while (n > 1 && textWidth(word.slice(0, n), size) > max) n--;
      out.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  if (line) out.push(line);
  return out;
}
export interface Line {
  text: string;
  size: number;
  bold: boolean;
  muted: boolean;
}
const heightOf = (lines: Line[]) => lines.reduce((sum, l) => sum + l.size * LEADING, 0);

const headRadius = (s: Rect) => Math.min(s.w * 0.2, s.h * 0.2);
const rim = (s: Rect) => Math.min(14, s.h * 0.14);
/** The part of a shape that text may use. */
function room(s: BoardShape): Rect {
  const pad = 10;
  switch (s.kind) {
    case 'person': {
      const top = headRadius(s) * 1.75;
      return { x: s.x + pad, y: s.y + top, w: s.w - pad * 2, h: s.h - top };
    }
    case 'database':
      return { x: s.x + pad, y: s.y + rim(s) * 2, w: s.w - pad * 2, h: s.h - rim(s) * 3 };
    case 'circle':
      return { x: s.x + s.w * 0.14, y: s.y + s.h * 0.14, w: s.w * 0.72, h: s.h * 0.72 };
    case 'decision':
      return { x: s.x + s.w * 0.2, y: s.y + s.h * 0.2, w: s.w * 0.6, h: s.h * 0.6 };
    case 'icon':
      return { x: s.x, y: s.y + GLYPH + 6, w: s.w, h: s.h - GLYPH - 6 };
    case 'text':
      return s;
    default:
      return { x: s.x + pad, y: s.y + pad, w: s.w - pad * 2, h: s.h - pad * 2 };
  }
}
export function linesOf(s: BoardShape): Line[] {
  const size = TEXT_SIZE[s.size];
  const rows = s.text.split('\n');
  if (s.kind === 'text') return rows.map((text) => ({ text, size, bold: false, muted: false }));
  const { w } = room(s);
  const plain = s.kind === 'note';
  let named = plain;
  return rows.flatMap((row): Line[] => {
    if (!row.trim()) return [{ text: '', size: size * 0.4, bold: false, muted: false }];
    const bold = !named;
    named = true;
    const px = bold || plain ? size : Math.max(11, size * 0.8);
    // Semibold is a little wider than the estimate.
    return wrap(row, px, bold ? w * 0.94 : w).map((text) => ({ text, size: px, bold, muted: !bold && !plain }));
  });
}
/** Grows a shape until its text fits. Plain text takes exactly the room it needs. */
export function fitted(s: BoardShape): BoardShape {
  if (s.kind === 'pen') return s;
  const lines = linesOf(s);
  const need = heightOf(lines);
  if (s.kind === 'text')
    return { ...s, w: Math.max(12, ...lines.map((l) => textWidth(l.text, l.size) * 1.04)), h: need };
  if (s.kind === 'icon') return { ...s, h: Math.max(GLYPH, GLYPH + 6 + need) };
  let next = s;
  for (let i = 0; i < 60 && room(next).h < need - 0.5; i++) next = { ...next, h: next.h + 8 };
  return next;
}

const cylinder = ({ w, h }: Rect, r: number) => {
  const k = 0.5523;
  const [a, b] = [(w / 2) * (1 - k), (w / 2) * (1 + k)];
  return `M0 ${r}C0 ${r * (1 - k)} ${a} 0 ${w / 2} 0C${b} 0 ${w} ${r * (1 - k)} ${w} ${r}L${w} ${h - r}C${w} ${h - r * (1 - k)} ${b} ${h} ${w / 2} ${h}C${a} ${h} 0 ${h - r * (1 - k)} 0 ${h - r}Z`;
};

/** One shape at its place on the board. `written` limits the text to its first characters. */
export function shapeDrawing(s: BoardShape, on: Board['paper'], written = Infinity): Shape[] {
  const p = PAPERS[on];
  const color = s.color ?? p.ink;
  const ground = s.fill === 'solid' ? color : s.fill === 'tint' ? mix(color, p.paper, 0.84) : undefined;
  const paint = {
    ...(ground ? { fill: ground } : {}),
    stroke: s.fill === 'solid' ? mix(color, '#000000', 0.18) : color,
    width: 1.6,
  };
  const { w, h } = s;
  const out: Shape[] = [];
  let ink = s.fill === 'solid' ? textOn(color) : p.ink;
  let align: 'left' | 'center' = 'center';
  switch (s.kind) {
    case 'box':
      out.push({ kind: 'rect', x: 0, y: 0, w, h, r: 8, ...paint });
      break;
    case 'person': {
      const r = headRadius(s);
      const top = r * 1.6;
      out.push(
        { kind: 'rect', x: 0, y: top, w, h: h - top, r: Math.min(26, w / 4), ...paint },
        { kind: 'path', d: ellipse(w / 2, r, r, r), ...paint },
      );
      break;
    }
    case 'database': {
      const r = rim(s);
      out.push(
        { kind: 'path', d: cylinder(s, r), ...paint },
        {
          kind: 'path',
          d: `M0 ${r}C0 ${r * 1.5523} ${w * 0.22385} ${r * 2} ${w / 2} ${r * 2}C${w * 0.77615} ${r * 2} ${w} ${r * 1.5523} ${w} ${r}`,
          stroke: s.fill === 'solid' ? mix(color, ink, 0.45) : color,
          width: 1.4,
        },
      );
      break;
    }
    case 'circle':
      out.push({ kind: 'path', d: ellipse(w / 2, h / 2, w / 2, h / 2), ...paint });
      break;
    case 'decision':
      out.push({ kind: 'path', d: `M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`, ...paint });
      break;
    case 'icon': {
      const x = (w - GLYPH) / 2;
      const symbol = s.symbol ?? 'component';
      out.push(
        { kind: 'rect', x, y: 0, w: GLYPH, h: GLYPH, r: 9, ...paint },
        ...symbolShapes({ symbol }, x + 10, 10, GLYPH - 20, glyph(ground ? ink : color, ground ?? p.paper)),
      );
      ink = p.ink;
      break;
    }
    case 'group':
      out.push({
        kind: 'rect',
        x: 0,
        y: 0,
        w,
        h,
        r: 12,
        stroke: s.color ?? p.line,
        width: 1.4,
        ...(s.fill === 'tint' ? { fill: mix(color, p.paper, 0.92) } : {}),
      });
      ink = s.color ? mix(s.color, p.ink, 0.35) : p.ink;
      align = 'left';
      break;
    case 'note':
      out.push({ kind: 'rect', x: 0, y: 0, w, h, r: 3, ...paint });
      align = 'left';
      break;
    case 'text':
      ink = color;
      align = 'left';
      break;
    case 'pen': {
      const pts = s.points ?? [];
      const d = pts.map((q, i) => `${i ? 'L' : 'M'}${q.x} ${q.y}`).join('');
      if (d)
        out.push({
          kind: 'path',
          d: pts.length < 2 ? `${d}L${pts[0]!.x + 0.1} ${pts[0]!.y}` : d,
          stroke: color,
          width: 2.6,
        });
      break;
    }
  }
  const lines = linesOf(s);
  const area = room({ ...s, x: 0, y: 0 });
  const total = heightOf(lines);
  // C4 puts the name of a boundary in its lower left corner.
  let y =
    s.kind === 'group'
      ? area.y + area.h - total
      : s.kind === 'icon' || s.kind === 'note' || s.kind === 'text'
        ? area.y
        : area.y + (area.h - total) / 2;
  const soft = s.kind === 'icon' || s.kind === 'group' ? p.muted : mix(ink, ground ?? p.paper, 0.1);
  let left = written;
  for (const l of lines) {
    const text = left >= l.text.length ? l.text : l.text.slice(0, Math.max(0, left));
    left -= l.text.length;
    if (text)
      out.push({
        kind: 'text',
        x: align === 'center' ? area.x + area.w / 2 : area.x,
        y: y + l.size,
        text,
        size: l.size,
        color: l.muted ? soft : ink,
        ...(l.bold ? { bold: true } : {}),
        align,
        width: align === 'center' ? area.w : textWidth(l.text, l.size) * 1.1,
      });
    y += l.size * LEADING;
  }
  return out.map((q) => move(q, s.x, s.y));
}

// ---------- Arrows ----------
/** Whether a point is on the visible body of a shape, not only in the box around it. */
export function covers(s: BoardShape, p: Point): boolean {
  const [x, y] = [p.x - s.x, p.y - s.y];
  if (x < 0 || y < 0 || x > s.w || y > s.h) return false;
  const [nx, ny] = [(x / s.w) * 2 - 1, (y / s.h) * 2 - 1];
  switch (s.kind) {
    case 'circle':
      return nx * nx + ny * ny <= 1;
    case 'decision':
      return Math.abs(nx) + Math.abs(ny) <= 1;
    case 'person': {
      const r = headRadius(s);
      return y >= r * 1.6 || Math.hypot(x - s.w / 2, y - r) <= r;
    }
    case 'database': {
      const r = rim(s);
      const dip = r * (1 - Math.sqrt(Math.max(0, 1 - nx * nx)));
      return y >= dip && y <= s.h - dip;
    }
    case 'icon':
      return Math.abs(x - s.w / 2) <= GLYPH / 2 + 4 || y > GLYPH + 4;
    default:
      return true;
  }
}
/** Moves the end of an arrow along its own direction until it touches the shape. */
function land(end: Point, before: Point, s: BoardShape | undefined): Point {
  if (!s) return end;
  const l = Math.hypot(end.x - before.x, end.y - before.y);
  if (!l) return end;
  const [ux, uy] = [(end.x - before.x) / l, (end.y - before.y) / l];
  for (let d = 0.5; d < Math.max(s.w, s.h) / 2; d++) {
    const p = { x: end.x + ux * d, y: end.y + uy * d };
    if (covers(s, p)) return d < 1 ? end : p;
  }
  return end;
}
const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const shapeAt = (b: Pick<Board, 'shapes'>, e: BoardEnd) =>
  typeof e === 'string' ? b.shapes.find((s) => s.id === e) : undefined;
const pair = (l: BoardLink) =>
  typeof l.from === 'string' && typeof l.to === 'string' ? [l.from, l.to].sort().join(' ') : l.id;

/** The side of `a` that faces `b`. */
function sideOf(a: Rect, b: Rect): 'left' | 'right' | 'top' | 'bottom' {
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  const [p, q] = [center(a), center(b)];
  return gapX > gapY ? (p.x <= q.x ? 'right' : 'left') : p.y <= q.y ? 'bottom' : 'top';
}
/** Arrows that share a side of a shape are spread along it, in the order of where they lead. */
function spread(l: BoardLink, self: BoardShape, other: BoardShape, b: Pick<Board, 'shapes' | 'links'>): number {
  const side = sideOf(self, other);
  const upright = side === 'left' || side === 'right';
  const mates: { l: BoardLink; at: number }[] = [];
  for (const x of b.links) {
    if ((x.from !== self.id && x.to !== self.id) || x.from === x.to || (x !== l && (x.route || x.straight))) continue;
    const o = shapeAt(b, x.from === self.id ? x.to : x.from);
    if (o && sideOf(self, o) === side) mates.push({ l: x, at: upright ? center(o).y : center(o).x });
  }
  mates.sort((m, n) => m.at - n.at);
  const gap = Math.min(30, ((upright ? self.h : self.w) - 24) / Math.max(1, mates.length));
  return (mates.findIndex((m) => m.l === l) - (mates.length - 1) / 2) * gap;
}

export function linkPoints(l: BoardLink, b: Pick<Board, 'shapes' | 'links'>): Point[] {
  const [from, to] = [shapeAt(b, l.from), shapeAt(b, l.to)];
  if ((!from && typeof l.from === 'string') || (!to && typeof l.to === 'string')) return [];
  const finish = (pts: Point[]) => [
    land(pts[0]!, pts[1]!, from),
    ...pts.slice(1, -1),
    land(pts.at(-1)!, pts.at(-2)!, to),
  ];
  if (l.route) return finish(l.route);
  const A: Rect = from ?? { ...(l.from as Point), w: 0, h: 0 };
  const B: Rect = to ?? { ...(l.to as Point), w: 0, h: 0 };
  const [a, c] = [center(A), center(B)];
  // Arrows between the same two shapes run side by side.
  const twins = b.links.filter((x) => pair(x) === pair(l));
  const shift = (twins.indexOf(l) - (twins.length - 1) / 2) * 30;
  if (l.straight || !from || !to) {
    const d = Math.hypot(c.x - a.x, c.y - a.y) || 1;
    const sign = String(l.from) < String(l.to) ? 1 : -1;
    const o =
      from && to ? { x: (-(c.y - a.y) / d) * shift * sign, y: ((c.x - a.x) / d) * shift * sign } : { x: 0, y: 0 };
    const [p, q] = [
      { x: a.x + o.x, y: a.y + o.y },
      { x: c.x + o.x, y: c.y + o.y },
    ];
    const edge = (s: BoardShape | undefined, inner: Point, outer: Point) => {
      if (!s || !covers(s, inner)) return inner;
      let [lo, hi] = [0, 1];
      if (covers(s, outer)) return inner;
      for (let i = 0; i < 24; i++) {
        const m = (lo + hi) / 2;
        if (covers(s, { x: inner.x + (outer.x - inner.x) * m, y: inner.y + (outer.y - inner.y) * m })) lo = m;
        else hi = m;
      }
      return { x: inner.x + (outer.x - inner.x) * hi, y: inner.y + (outer.y - inner.y) * hi };
    };
    return [edge(from, p, q), edge(to, q, p)];
  }
  const within = (v: number, lo: number, size: number) =>
    size < 24 ? lo + size / 2 : Math.min(lo + size - 12, Math.max(lo + 12, v));
  const [s1, s2] = [spread(l, from, to, b), spread(l, to, from, b)];
  // Turned on its side, a horizontal arrow is a vertical one, so only one case is worked out.
  const flip = ['left', 'right'].includes(sideOf(A, B));
  const t = (r: Rect): Rect => (flip ? { x: r.y, y: r.x, w: r.h, h: r.w } : r);
  const [P, Q] = [t(A), t(B)];
  const down = P.y + P.h / 2 <= Q.y + Q.h / 2;
  const [y1, y2] = down ? [P.y + P.h, Q.y] : [P.y, Q.y + Q.h];
  const lo = Math.max(P.x, Q.x);
  const hi = Math.min(P.x + P.w, Q.x + Q.w);
  let pts: Point[];
  if (hi - lo >= 28) {
    // They face each other, so one straight line will do.
    const x = within((lo + hi) / 2 + (Math.abs(s1) > Math.abs(s2) ? s1 : s2), lo, hi - lo);
    pts = [
      { x, y: y1 },
      { x, y: y2 },
    ];
  } else {
    const [x1, x2] = [within(P.x + P.w / 2 + s1, P.x, P.w), within(Q.x + Q.w / 2 + s2, Q.x, Q.w)];
    // Bends at different depths too, so neighbours do not share a stretch.
    const mid = (y1 + y2) / 2 + (x1 < x2 === down ? -s1 : s1) / 2;
    pts = [
      { x: x1, y: y1 },
      { x: x1, y: mid },
      { x: x2, y: mid },
      { x: x2, y: y2 },
    ];
  }
  return finish(flip ? pts.map((q) => ({ x: q.y, y: q.x })) : pts);
}
/** The first part of a path, for drawing an arrow gradually. */
export function partOf(points: Point[], t: number): Point[] {
  if (t >= 1 || points.length < 2) return points;
  let left = points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0) * t;
  const out = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l >= left)
      return [...out, { x: a.x + ((b.x - a.x) * left) / (l || 1), y: a.y + ((b.y - a.y) * left) / (l || 1) }];
    left -= l;
    out.push(b);
  }
  return out;
}
/** The middle of the longest stretch, where a label covers least. */
export function labelPoint(l: BoardLink, pts: Point[]): Point {
  if (l.labelAt && l.route) return l.labelAt;
  let best = { d: -1, x: 0, y: 0 };
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > best.d) best = { d, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  return best;
}
const LABEL = 12.5;
const labelLines = (l: BoardLink): Line[] =>
  l.text
    .split('\n')
    .filter((r) => r.trim())
    .flatMap((row, i) =>
      wrap(row, i ? 11.5 : LABEL, 150).map((text) => ({ text, size: i ? 11.5 : LABEL, bold: false, muted: i > 0 })),
    );
export function labelSize(l: BoardLink): { width: number; height: number } | undefined {
  const lines = labelLines(l);
  return lines.length
    ? { width: Math.max(...lines.map((x) => textWidth(x.text, x.size))) + 12, height: heightOf(lines) + 4 }
    : undefined;
}
export function linkDrawing(l: BoardLink, b: Board, drawn = 1): { line: Shape[]; label: Shape[] } {
  const p = PAPERS[b.paper];
  const all = linkPoints(l, b);
  if (all.length < 2) return { line: [], label: [] };
  const pts = partOf(all, drawn);
  const stroke = l.color ?? p.line;
  const head = (points: Point[]): Shape => ({
    kind: 'path',
    d: `M${arrowHead(points, 9)
      .map((q) => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`)
      .join('L')}Z`,
    fill: stroke,
  });
  const line: Shape[] = [{ kind: 'line', points: pts, stroke, width: 1.6, ...(l.dashed ? { dash: [6, 5] } : {}) }];
  if (l.heads !== 'none') line.push(head(pts));
  if (l.heads === 'both') line.push(head([...pts].reverse()));
  const size = labelSize(l);
  if (!size || drawn < 1) return { line, label: [] };
  const c = labelPoint(l, all);
  const label: Shape[] = [
    {
      kind: 'rect',
      x: c.x - size.width / 2,
      y: c.y - size.height / 2,
      w: size.width,
      h: size.height,
      r: 4,
      fill: p.paper,
    },
  ];
  let y = c.y - size.height / 2 + 2;
  for (const x of labelLines(l)) {
    label.push({
      kind: 'text',
      x: c.x,
      y: y + x.size,
      text: x.text,
      size: x.size,
      color: x.muted ? p.muted : p.ink,
      align: 'center',
      width: size.width,
    });
    y += x.size * LEADING;
  }
  return { line, label };
}

// ---------- The whole board ----------
export function boundsOf(b: Pick<Board, 'shapes' | 'links'>): Rect | undefined {
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (r: Rect) => {
    xs.push(r.x, r.x + r.w);
    ys.push(r.y, r.y + r.h);
  };
  b.shapes.forEach(add);
  for (const l of b.links) {
    const pts = linkPoints(l, b);
    if (pts.length < 2) continue;
    pts.forEach((p) => add({ ...p, w: 0, h: 0 }));
    const size = labelSize(l);
    const c = labelPoint(l, pts);
    if (size) add({ x: c.x - size.width / 2, y: c.y - size.height / 2, w: size.width, h: size.height });
  }
  if (!xs.length) return undefined;
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
export function boardScene(b: Board, margin = 40): Scene {
  const r = boundsOf(b) ?? { x: 0, y: 0, w: 400, h: 200 };
  const links = b.links.map((l) => linkDrawing(l, b));
  const draw = (group: boolean) =>
    b.shapes.filter((s) => (s.kind === 'group') === group).flatMap((s) => shapeDrawing(s, b.paper));
  const shapes = [...draw(true), ...links.flatMap((l) => l.line), ...draw(false), ...links.flatMap((l) => l.label)];
  const origin = { x: margin - r.x, y: margin - r.y };
  return {
    width: r.w + margin * 2,
    height: r.h + margin * 2,
    background: PAPERS[b.paper].paper,
    origin,
    shapes: shapes.map((s) => move(s, origin.x, origin.y)),
  };
}
/** The group each shape sits in, judged by where its middle is. */
export function parentsOf(shapes: BoardShape[]): Record<string, string> {
  const groups = shapes.filter((s) => s.kind === 'group').sort((a, b) => a.w * a.h - b.w * b.h);
  const out: Record<string, string> = {};
  for (const s of shapes) {
    const c = center(s);
    const g = groups.find(
      (q) =>
        q !== s &&
        (s.kind !== 'group' || q.w * q.h > s.w * s.h) &&
        c.x > q.x &&
        c.x < q.x + q.w &&
        c.y > q.y &&
        c.y < q.y + q.h,
    );
    if (g) out[s.id] = g.id;
  }
  return out;
}
/** Applies moved or resized shapes, and drops the paths that no longer fit. */
export function reshape(b: Board, changed: Map<string, BoardShape>): Board {
  if (!changed.size) return b;
  const before = new Map(b.shapes.map((s) => [s.id, s]));
  const shift = (e: BoardEnd): Point | undefined | null => {
    const [was, now] = typeof e === 'string' ? [before.get(e), changed.get(e)] : [];
    if (!was || !now) return undefined;
    return was.w === now.w && was.h === now.h ? { x: now.x - was.x, y: now.y - was.y } : null;
  };
  return {
    ...b,
    shapes: b.shapes.map((s) => changed.get(s.id) ?? s),
    links: b.links.map((l) => {
      if (!l.route) return l;
      const [a, c] = [shift(l.from), shift(l.to)];
      if (a === undefined && c === undefined) return l;
      if (a && c && a.x === c.x && a.y === c.y) {
        const by = (p: Point) => ({ x: p.x + a.x, y: p.y + a.y });
        return { ...l, route: l.route.map(by), ...(l.labelAt ? { labelAt: by(l.labelAt) } : {}) };
      }
      const { route: _route, labelAt: _labelAt, ...rest } = l;
      return rest;
    }),
  };
}
export function applyArrangement(b: Board, a: Arrangement): Board {
  return {
    ...b,
    shapes: b.shapes.map((s) => {
      const p = a.shapes[s.id];
      if (!p) return s;
      const { moved: _, ...rest } = s;
      return { ...rest, ...p };
    }),
    links: b.links.map((l) => {
      const { route: _route, labelAt: _labelAt, ...rest } = l;
      return { ...rest, ...a.links[l.id] };
    }),
  };
}
