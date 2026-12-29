import raw from './diagrams.json';

export type Pt = { x: number; y: number };
export type GNode = {
  id: string; title: string; subtitle?: string; status: string; group?: string;
  x: number; y: number; width: number; height: number; color: string;
  glyph: { d: string; fill?: string; stroke?: string; width?: number }[];
  fields?: { name: string; type: string; required: boolean; key?: string }[];
};
export type GEdge = { id: string; from: string; to: string; label?: string; status: string; points: Pt[]; labelAt?: Pt };
export type Graph = {
  nodes: GNode[]; edges: GEdge[];
  groups: { id: string; title: string; x: number; y: number; width: number; height: number }[];
  width: number; height: number;
};

/** Drawn by the extension's own engine from extension/test-fixtures/mern-application. */
export const GRAPHS = raw as unknown as Record<string, Graph>;

/** An orthogonal route with softened corners, as an SVG path. */
export const route = (p: Pt[], r = 6) => {
  let d = `M${p[0]!.x} ${p[0]!.y}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1]!, p[i]!, p[i + 1]!];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y);
    const l2 = Math.hypot(c.x - b.x, c.y - b.y);
    if (!l1 || !l2) continue;
    const k = Math.min(r, l1 / 2, l2 / 2);
    d += `L${b.x - ((b.x - a.x) / l1) * k} ${b.y - ((b.y - a.y) / l1) * k}Q${b.x} ${b.y} ${b.x + ((c.x - b.x) / l2) * k} ${b.y + ((c.y - b.y) / l2) * k}`;
  }
  const e = p[p.length - 1]!;
  return `${d}L${e.x} ${e.y}`;
};
