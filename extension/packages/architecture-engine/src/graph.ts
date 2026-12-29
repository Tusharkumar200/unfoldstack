import type { ArchEdge, ArchitectureModel, ArchNode } from '@unfoldstack/shared';

export const fileId = (p: string) => `file:${p}`;
export const nodeMap = (m: ArchitectureModel) => new Map(m.nodes.map((n) => [n.id, n]));

/** Strongly connected components with more than one member, over runtime imports. */
export function findCycles(m: ArchitectureModel): string[][] {
  const out = new Map<string, string[]>();
  for (const e of m.edges)
    if (e.kind === 'imports' && e.label !== 'types only') out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];
  let counter = 0;
  // Iterative Tarjan: deep import chains would overflow a recursive version.
  for (const root of out.keys()) {
    if (index.has(root)) continue;
    const work: { v: string; i: number }[] = [{ v: root, i: 0 }];
    while (work.length) {
      const frame = work[work.length - 1]!;
      const { v } = frame;
      if (frame.i === 0) {
        index.set(v, counter);
        low.set(v, counter++);
        stack.push(v);
        onStack.add(v);
      }
      const w = out.get(v)?.[frame.i++];
      if (w !== undefined) {
        if (!index.has(w)) work.push({ v: w, i: 0 });
        else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
        continue;
      }
      if (low.get(v) === index.get(v)) {
        const scc: string[] = [];
        let x: string;
        do {
          x = stack.pop()!;
          onStack.delete(x);
          scc.push(x);
        } while (x !== v);
        if (scc.length > 1) result.push(cyclePath(scc, out));
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.v, Math.min(low.get(parent.v)!, low.get(v)!));
    }
  }
  return result;
}

/** A concrete shortest loop inside the component, so the finding reads as a path. */
function cyclePath(scc: string[], out: Map<string, string[]>): string[] {
  const inside = new Set(scc);
  const start = [...scc].sort()[0]!;
  const prev = new Map<string, string>();
  const queue = [start];
  for (const v of queue)
    for (const w of out.get(v) ?? []) {
      if (w === start) {
        const loop = [v];
        while (loop[0] !== start) loop.unshift(prev.get(loop[0]!)!);
        return loop;
      }
      if (inside.has(w) && !prev.has(w)) {
        prev.set(w, v);
        queue.push(w);
      }
    }
  return scc;
}

export function neighbours(m: ArchitectureModel, direction: 'in' | 'out'): Map<string, ArchEdge[]> {
  const map = new Map<string, ArchEdge[]>();
  for (const e of m.edges) {
    const k = direction === 'in' ? e.to : e.from;
    const list = map.get(k);
    if (list) list.push(e);
    else map.set(k, [e]);
  }
  return map;
}

export function globToRegExp(glob: string): RegExp {
  const body = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\/?/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '(?:.*/)?')
    .replace(/\(\?:\.\*\/\)\?$/, '.*');
  return new RegExp(`^${body}$`);
}

export const describe = (n: ArchNode | undefined, id: string) => n?.evidence[0]?.file ?? n?.name ?? id;
