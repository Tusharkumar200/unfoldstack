import type { DiagramNode, Point } from '@archvision/shared';

export const ROW = 20;
export const HEADER = 46;
const MAX_ROWS = 24;

/** IBM Plex Sans averages 0.54em; long text is cut to fit rather than overflowing. */
export const textWidth = (s: string, size: number) => {
  let w = 0;
  for (const c of s)
    w += /[iljt.,:;'|!()[\]/ ]/.test(c) ? 0.31 : /[mwMW@%]/.test(c) ? 0.88 : /[A-Z0-9_]/.test(c) ? 0.63 : 0.55;
  return w * size;
};
export function fit(s: string, size: number, max: number): string {
  if (textWidth(s, size) <= max) return s;
  let out = s;
  while (out.length > 1 && textWidth(out + 'â€¦', size) > max) out = out.slice(0, -1);
  return out.trimEnd() + 'â€¦';
}

export const shownFields = (n: { fields?: DiagramNode['fields'] }) => (n.fields ?? []).slice(0, MAX_ROWS);

type Box = { x: number; y: number; width: number; height: number };
/** Right-angled connector between two boxes, used once a node has been moved by hand. */
export function elbow(a: Box, b: Box): Point[] {
  const ac = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const bc = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const vertical = b.y >= a.y + a.height || a.y >= b.y + b.height;
  if (vertical) {
    const down = bc.y > ac.y;
    const start = { x: ac.x, y: down ? a.y + a.height : a.y };
    const end = { x: bc.x, y: down ? b.y : b.y + b.height };
    const mid = (start.y + end.y) / 2;
    return [start, { x: start.x, y: mid }, { x: end.x, y: mid }, end];
  }
  const right = bc.x > ac.x;
  const start = { x: right ? a.x + a.width : a.x, y: ac.y };
  const end = { x: right ? b.x : b.x + b.width, y: bc.y };
  const mid = (start.x + end.x) / 2;
  return [start, { x: mid, y: start.y }, { x: mid, y: end.y }, end];
}
