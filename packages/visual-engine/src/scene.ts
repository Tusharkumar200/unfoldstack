import type { Diagram, Point, Theme } from '@archvision/shared';
import { fit, HEADER, ROW, shownFields, textWidth } from './metrics';
import { DASH, layerColor, PALETTES } from './theme';

/** Renderer-neutral drawing. SVG, PNG, PDF, PPTX, and GIF all draw from this one list. */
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
  | { kind: 'circle'; x: number; y: number; r: number; fill: string }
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
  shapes: Shape[];
}

export const MARGIN = 40;
export const TITLE_BLOCK = { width: 460, height: 78 };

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

/**
 * @param step For animation frames: edges after this index are faint, and a marker travels
 *   along edge `floor(step)` by its fractional part.
 */
export function buildScene(d: Diagram, theme: Theme, step?: number): Scene {
  const p = PALETTES[theme];
  const shapes: Shape[] = [];
  const ox = MARGIN - d.x;
  const oy = MARGIN - d.y;
  const width = Math.max(d.width, TITLE_BLOCK.width) + MARGIN * 2;
  const height = Math.max(d.height, 40) + MARGIN * 2 + TITLE_BLOCK.height + 24;

  for (const g of d.groups) {
    shapes.push({
      kind: 'rect',
      x: ox + g.x,
      y: oy + g.y,
      w: g.width,
      h: g.height,
      r: 3,
      fill: p.groupFill,
      stroke: p.groupLine,
      width: 1,
    });
  }
  if (d.kind === 'sequence')
    for (const n of d.nodes) {
      const x = ox + n.x + n.width / 2;
      shapes.push({
        kind: 'line',
        points: [
          { x, y: oy + n.y + n.height },
          { x, y: oy + d.height },
        ],
        stroke: p.groupLine,
        width: 1,
      });
    }

  const labels: Shape[] = [];
  // Titles sit above the lines, on their own ground, so a crossing edge never strikes through them.
  for (const g of d.groups) {
    const text = fit(g.title, 12.5, g.width - 28);
    const w = textWidth(text, 12.5);
    labels.push({ kind: 'rect', x: ox + g.x + 10, y: oy + g.y + 10, w: w + 10, h: 20, fill: p.groupFill });
    labels.push({
      kind: 'text',
      x: ox + g.x + 14,
      y: oy + g.y + 24,
      text,
      size: 12.5,
      color: p.muted,
      bold: true,
      width: g.width - 28,
    });
  }
  d.edges.forEach((e, i) => {
    const pts = e.points.map((q) => ({ x: ox + q.x, y: oy + q.y }));
    const pending = step !== undefined && i > step;
    const active = step !== undefined && Math.floor(step) === i;
    const dash = DASH[e.status];
    if (pts.length < 2) return;
    if (d.kind === 'sequence' && pending) return;
    shapes.push({
      kind: 'line',
      points: pts,
      stroke: active ? p.signal : pending ? p.groupLine : p.line,
      width: active ? 2.25 : 1.4,
      arrow: true,
      ...(dash ? { dash } : {}),
    });
    if (e.label) {
      const seq = d.kind === 'sequence';
      const mid = seq
        ? { x: (pts[0]!.x + pts[1]!.x) / 2, y: pts[0]!.y - 8 }
        : e.labelAt
          ? { x: ox + e.labelAt.x, y: oy + e.labelAt.y }
          : pointAlong(pts, 0.5);
      const size = seq ? 12 : 11;
      const room = seq ? Math.max(120, Math.abs(pts[1]!.x - pts[0]!.x) - 16) : 160;
      const text = fit(e.label, size, room);
      const w = textWidth(text, size) + 10;
      if (!seq) labels.push({ kind: 'rect', x: mid.x - w / 2, y: mid.y - 9, w, h: 17, r: 2, fill: p.paper });
      labels.push({
        kind: 'text',
        x: mid.x,
        y: seq ? mid.y : mid.y + 4,
        text,
        size,
        color: active ? p.signal : seq ? p.ink : p.muted,
        align: 'center',
        width: w,
      });
    }
    if (active) {
      const dot = pointAlong(pts, step! - i);
      labels.push({ kind: 'circle', x: dot.x, y: dot.y, r: 5.5, fill: p.signal });
    }
  });
  shapes.push(...labels);

  for (const n of d.nodes) {
    const x = ox + n.x;
    const y = oy + n.y;
    const color = p.layers[layerColor(n.type)];
    const dash = DASH[n.status];
    const stroke = n.emphasis === 'changed' ? p.signal : n.emphasis === 'indirect' ? p.groupLine : color;
    shapes.push({
      kind: 'rect',
      x,
      y,
      w: n.width,
      h: n.height,
      r: n.type === 'actor' ? 27 : 4,
      fill: p.panel,
      stroke,
      width: n.emphasis === 'changed' ? 2.5 : 1.4,
      ...(dash ? { dash } : {}),
    });
    const inner = n.width - 28;
    if (n.fields) {
      shapes.push({
        kind: 'text',
        x: x + 14,
        y: y + 28,
        text: fit(n.title, 14, inner),
        size: 14,
        color,
        bold: true,
        width: inner,
      });
      shapes.push({
        kind: 'line',
        points: [
          { x, y: y + HEADER - 6 },
          { x: x + n.width, y: y + HEADER - 6 },
        ],
        stroke: p.groupLine,
        width: 1,
      });
      const rows = shownFields(n);
      rows.forEach((f, i) => {
        const ry = y + HEADER + i * ROW + 13;
        const typeW = textWidth(f.type, 12) + 4;
        const nameW = Math.max(40, inner - typeW - 30);
        if (f.key) shapes.push({ kind: 'text', x: x + 14, y: ry, text: f.key, size: 10, color, bold: true, width: 24 });
        shapes.push({
          kind: 'text',
          x: x + 38,
          y: ry,
          text: fit(f.name, 12, nameW),
          size: 12,
          color: p.ink,
          bold: f.required,
          width: nameW,
        });
        shapes.push({
          kind: 'text',
          x: x + n.width - 14,
          y: ry,
          text: fit(f.type, 12, inner - 60),
          size: 12,
          color: p.muted,
          align: 'right',
          width: typeW,
        });
      });
      if (n.fields.length > rows.length)
        shapes.push({
          kind: 'text',
          x: x + 38,
          y: y + HEADER + rows.length * ROW + 13,
          text: `${n.fields.length - rows.length} more`,
          size: 11.5,
          color: p.muted,
          width: inner,
        });
    } else {
      const center = n.type === 'actor';
      const tx = center ? x + n.width / 2 : x + 16;
      const align = center ? ('center' as const) : ('left' as const);
      if (!center) shapes.push({ kind: 'rect', x: x + 0.7, y: y + 12, w: 3, h: n.height - 24, fill: color });
      shapes.push({
        kind: 'text',
        x: tx,
        y: y + (n.subtitle ? 24 : 32),
        text: fit(n.title, 14, inner),
        size: 14,
        color: p.ink,
        bold: true,
        align,
        width: inner,
      });
      if (n.subtitle)
        shapes.push({
          kind: 'text',
          x: tx,
          y: y + 41,
          text: fit(n.subtitle, 11.5, inner),
          size: 11.5,
          color: p.muted,
          align,
          width: inner,
        });
    }
  }
  titleBlock(d, theme, shapes, width - MARGIN - TITLE_BLOCK.width, height - MARGIN + 8 - TITLE_BLOCK.height);
  return { width, height, background: p.paper, shapes };
}

/** The drawing's title block: what this is, which revision it shows, and how to read its lines. */
function titleBlock(d: Diagram, theme: Theme, shapes: Shape[], x: number, y: number) {
  const p = PALETTES[theme];
  const { width: w, height: h } = TITLE_BLOCK;
  const split = 292;
  const t = (dx: number, dy: number, text: string, size: number, max: number, bold = false, color = p.ink): Shape => ({
    kind: 'text',
    x: x + dx,
    y: y + dy,
    text: fit(text, size, max),
    size,
    color,
    bold,
    width: max,
  });
  shapes.push(
    { kind: 'rect', x, y, w, h, fill: p.panel, stroke: p.line, width: 1 },
    {
      kind: 'line',
      points: [
        { x: x + split, y },
        { x: x + split, y: y + h },
      ],
      stroke: p.line,
      width: 1,
    },
    {
      kind: 'line',
      points: [
        { x, y: y + 50 },
        { x: x + split, y: y + 50 },
      ],
      stroke: p.line,
      width: 1,
    },
    t(12, 21, d.project, 13.5, split - 24, true),
    t(12, 40, d.title, 12, split - 24, false, p.muted),
    t(12, 68, `Revision ${d.revision}`, 11, 150, false, p.muted),
    t(170, 68, `${d.filesScanned} files read`, 11, split - 182, false, p.muted),
  );
  (['detected', 'inferred', 'recommended'] as const).forEach((s, i) => {
    const ly = y + 20 + i * 20;
    const dash = DASH[s];
    shapes.push({
      kind: 'line',
      points: [
        { x: x + split + 14, y: ly },
        { x: x + split + 50, y: ly },
      ],
      stroke: p.line,
      width: 1.6,
      ...(dash ? { dash } : {}),
    });
    shapes.push(
      t(
        split + 60,
        24 + i * 20,
        { detected: 'Found in code', inferred: 'Inferred', recommended: 'Recommended' }[s],
        11,
        100,
        false,
        p.muted,
      ),
    );
  });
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
      case 'circle':
        return `<circle cx="${n2(x.x)}" cy="${n2(x.y)}" r="${x.r}" fill="${x.fill}"/>`;
      case 'text':
        return `<text x="${n2(x.x)}" y="${n2(x.y)}" font-size="${x.size}" fill="${x.color}"${x.bold ? ' font-weight="600"' : ''}${x.align && x.align !== 'left' ? ` text-anchor="${x.align === 'center' ? 'middle' : 'end'}"` : ''}>${esc(x.text)}</text>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(s.width)}" height="${n2(s.height)}" viewBox="0 0 ${n2(s.width)} ${n2(s.height)}" font-family="'IBM Plex Sans', 'Segoe UI', Helvetica, Arial, sans-serif">${options.fontCss ? `<style>${options.fontCss}</style>` : ''}<rect width="100%" height="100%" fill="${s.background}"/>${body.join('')}</svg>`;
}
