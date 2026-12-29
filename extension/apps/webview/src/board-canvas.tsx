import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import type { Board, BoardEnd, BoardKind, BoardLink, BoardShape, Point, SymbolId } from '@unfoldstack/shared';
import {
  boundsOf,
  covers,
  fitted,
  labelPoint,
  labelSize,
  linkDrawing,
  linkPoints,
  PAPERS,
  parentsOf,
  reshape,
  shapeDrawing,
  START_COLOR,
  START_SIZE,
  TEXT_SIZE,
  textOn,
  type Rect,
} from '@unfoldstack/visual-engine/draw';
import { gridStyle } from './grid';
import { newId, type BoardStore } from './board-store';
import { Shapes } from './drawn';

export type Tool = 'select' | 'hand' | 'arrow' | BoardKind;
export interface CanvasHandle {
  fit: (onlyIfHidden?: boolean) => void;
  zoom: (by: number) => void;
  edit: (id: string) => void;
  focus: () => void;
}
interface View {
  x: number;
  y: number;
  k: number;
}
const DOTS = [
  [0.5, 0, 0, -1],
  [1, 0.5, 1, 0],
  [0.5, 1, 0, 1],
  [0, 0.5, -1, 0],
] as const;
type Gesture = { at: Point; screen: Point; far: boolean } & (
  | { kind: 'pan'; view: View }
  | { kind: 'move'; ids: Set<string>; points: Set<string>; base: Board; narrow?: string }
  | { kind: 'resize'; shape: BoardShape; left: boolean; top: boolean; base: Board }
  | { kind: 'marquee'; keep: string[] }
  | { kind: 'create'; shape: BoardKind }
  | { kind: 'pen'; points: Point[] }
  | { kind: 'link'; from: BoardEnd; dot?: (typeof DOTS)[number] }
  | { kind: 'end'; link: BoardLink; side: 'from' | 'to'; base: Board }
);

const ShapeView = memo(({ s, paper, blank }: { s: BoardShape; paper: Board['paper']; blank: boolean }) => (
  <Shapes of={shapeDrawing(s, paper, blank ? 0 : Infinity)} />
));
const rectOf = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});
const inside = (r: Rect, p: Point, pad = 0) =>
  p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
const round = (n: number) => Math.round(n * 10) / 10;
function distance(p: Point, a: Point, b: Point) {
  const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l)) : 0;
  return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
}
/** Drops points that add nothing, so a long stroke stays small. */
function thin(points: Point[]): Point[] {
  const out = [points[0]!];
  for (const p of points.slice(1)) if (Math.hypot(p.x - out.at(-1)!.x, p.y - out.at(-1)!.y) > 2) out.push(p);
  return out.slice(0, 3000);
}

export function BoardCanvas({
  ref,
  store,
  tool,
  setTool,
  symbol,
  selected,
  select,
}: {
  ref: Ref<CanvasHandle>;
  store: BoardStore & { board: Board };
  tool: Tool;
  setTool: (t: Tool) => void;
  symbol: SymbolId;
  selected: string[];
  select: (ids: string[]) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [live, setLive] = useState<Board>();
  const [gesture, setGesture] = useState<Gesture>();
  const [pointer, setPointer] = useState<Point>({ x: 0, y: 0 });
  const [guides, setGuides] = useState<{ x?: number | undefined; y?: number | undefined }>({});
  const [editing, setEditing] = useState<{ id: string; tag: string }>();
  const [space, setSpace] = useState(false);
  const board = live ?? store.board;
  const p = PAPERS[board.paper];
  const latest = useRef(view);
  latest.current = view;

  const fit = useCallback(
    (onlyIfHidden = false) => {
      const el = box.current;
      const r = boundsOf(store.now());
      if (!el) return;
      const [W, H] = [el.clientWidth, el.clientHeight];
      if (!r) return setView({ x: W / 2, y: H / 2, k: 1 });
      const v = latest.current;
      const [a, b] = [
        { x: r.x * v.k + v.x, y: r.y * v.k + v.y },
        { x: (r.x + r.w) * v.k + v.x, y: (r.y + r.h) * v.k + v.y },
      ];
      if (onlyIfHidden && a.x > 8 && a.y > 60 && b.x < W - 8 && b.y < H - 8) return;
      const k = Math.max(0.05, Math.min(1.25, (W - 80) / r.w, (H - 140) / r.h));
      setView({ k, x: W / 2 - (r.x + r.w / 2) * k, y: (H + 30) / 2 - (r.y + r.h / 2) * k });
    },
    [store],
  );
  const zoomAt = useCallback((c: Point, by: number) => {
    setView((v) => {
      const k = Math.max(0.05, Math.min(4, v.k * by));
      return { k, x: c.x - ((c.x - v.x) / v.k) * k, y: c.y - ((c.y - v.y) / v.k) * k };
    });
  }, []);
  const edit = useCallback((id: string, tag = `text:${newId()}`) => setEditing({ id, tag }), []);
  useImperativeHandle(ref, () => ({
    fit,
    zoom: (by) => zoomAt({ x: box.current!.clientWidth / 2, y: box.current!.clientHeight / 2 }, by),
    edit,
    focus: () => box.current?.focus({ preventScroll: true }),
  }));
  const drawing = store.board.id;
  const fitNow = useRef(fit);
  fitNow.current = fit;
  useEffect(() => {
    fitNow.current();
    setEditing(undefined);
    box.current?.focus({ preventScroll: true });
  }, [drawing]);
  useEffect(() => {
    const el = box.current!;
    // Not a React handler, because those cannot stop the page from zooming.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const unit = e.deltaMode ? 24 : 1;
      if (e.ctrlKey || e.metaKey)
        zoomAt(
          { x: e.clientX - r.x, y: e.clientY - r.y },
          Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * 0.006),
        );
      else {
        const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
        setView((v) => ({ ...v, x: v.x - dx * unit, y: v.y - dy * unit }));
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomAt]);

  const world = (e: { clientX: number; clientY: number }): Point => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.x - view.x) / view.k, y: (e.clientY - r.y - view.y) / view.k };
  };
  const hitLink = (at: Point) =>
    [...board.links].reverse().find((l) => {
      const pts = linkPoints(l, board);
      if (pts.length < 2) return false;
      const size = labelSize(l);
      const c = labelPoint(l, pts);
      if (size && inside({ x: c.x - size.width / 2, y: c.y - size.height / 2, w: size.width, h: size.height }, at))
        return true;
      return pts.slice(1).some((b, i) => distance(at, pts[i]!, b) < 7 / view.k);
    });
  const hitShape = (at: Point) =>
    [...board.shapes].reverse().find((s) => {
      if (s.kind === 'group') return false;
      if (s.kind !== 'pen') return inside(s, at, s.kind === 'text' ? 4 : 0) && covers(s, at);
      const pts = (s.points ?? []).map((q) => ({ x: s.x + q.x, y: s.y + q.y }));
      return pts.some((q, i) => distance(at, pts[i - 1] ?? q, q) < 7 / view.k);
    });
  /** The group whose inside this is, smallest first. */
  const hitGroup = (at: Point, edgeOnly: boolean) =>
    board.shapes
      .filter((s) => s.kind === 'group' && inside(s, at, 5 / view.k))
      .sort((a, b) => a.w * a.h - b.w * b.h)
      .find((s) => {
        const edge = 8 / view.k;
        const title = { x: s.x, y: s.y + s.h - 34, w: Math.min(s.w, 190), h: 34 };
        return (
          !edgeOnly ||
          !inside({ x: s.x + edge, y: s.y + edge, w: s.w - edge * 2, h: s.h - edge * 2 }, at) ||
          (s.text !== '' && inside(title, at))
        );
      });
  const attach = (at: Point, not?: BoardEnd): BoardShape | undefined => {
    const s = hitShape(at) ?? hitGroup(at, true);
    return s && s.kind !== 'pen' && s.id !== not ? s : undefined;
  };

  const make = (kind: BoardKind, r: Rect): BoardShape => ({
    id: newId(),
    kind,
    ...r,
    text: '',
    size: 'm',
    fill: kind === 'group' ? 'none' : 'solid',
    moved: true,
    ...(START_COLOR[kind] ? { color: START_COLOR[kind] } : {}),
    ...(kind === 'icon' ? { symbol } : {}),
  });
  /** Adds a shape and opens it for typing, as one step to undo. */
  const add = (s: BoardShape, link?: BoardLink) => {
    const b = store.now();
    const tag = `new:${s.id}`;
    // Groups go behind what they hold.
    const shapes = s.kind === 'group' ? [s, ...b.shapes] : [...b.shapes, s];
    store.commit({ ...b, shapes, links: link ? [...b.links, link] : b.links }, tag);
    select([s.id]);
    setTool('select');
    if (s.kind !== 'pen') edit(s.id, tag);
  };

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button > 1) return;
    box.current!.focus({ preventScroll: true }); // Finishes any text being typed.
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = world(e);
    setPointer(at);
    const start = { at, screen: { x: e.clientX, y: e.clientY }, far: false };
    const mark = (e.target as Element).closest<SVGElement>('[data-grip]')?.dataset['grip'];
    const b = store.now();
    if (e.button === 1 || space || tool === 'hand') return setGesture({ ...start, kind: 'pan', view });
    if (tool === 'select' && mark) {
      const [what, n] = mark.split(':') as [string, string];
      const s = b.shapes.find((x) => x.id === selected[0]);
      const l = b.links.find((x) => x.id === selected[0]);
      if (what === 'dot' && s) return setGesture({ ...start, kind: 'link', from: s.id, dot: DOTS[Number(n)]! });
      if (what === 'corner' && s)
        return setGesture({ ...start, kind: 'resize', shape: s, left: n[1] === '0', top: n[0] === '0', base: b });
      if (what === 'end' && l) return setGesture({ ...start, kind: 'end', link: l, side: n as 'from' | 'to', base: b });
    }
    if (tool === 'pen') return setGesture({ ...start, kind: 'pen', points: [at] });
    if (tool === 'arrow') return setGesture({ ...start, kind: 'link', from: attach(at)?.id ?? at });
    if (tool === 'text') return add(make('text', { ...START_SIZE.text, x: at.x, y: at.y - 10 }));
    if (tool !== 'select') return setGesture({ ...start, kind: 'create', shape: tool });

    const hit = hitShape(at) ?? hitLink(at) ?? hitGroup(at, true);
    if (!hit) return setGesture({ ...start, kind: 'marquee', keep: e.shiftKey ? selected : [] });
    const already = selected.includes(hit.id);
    const next = e.shiftKey
      ? already
        ? selected.filter((x) => x !== hit.id)
        : [...selected, hit.id]
      : already
        ? selected
        : [hit.id];
    select(next);
    if (!next.includes(hit.id)) return;
    const parents = parentsOf(b.shapes);
    const ids = new Set(next.filter((id) => b.shapes.some((s) => s.id === id)));
    for (const s of b.shapes)
      for (let g = parents[s.id], i = 0; g && i < 50; g = parents[g], i++) if (ids.has(g)) ids.add(s.id);
    setGesture({
      ...start,
      kind: 'move',
      ids,
      points: new Set(next),
      base: b,
      // A plain click on one of several leaves only that one selected.
      ...(already && !e.shiftKey && selected.length > 1 ? { narrow: hit.id } : {}),
    });
  };

  const snap = (r: Rect, others: BoardShape[], dx: number, dy: number) => {
    const near = 6 / view.k;
    const best = (from: number, size: number, lines: number[], d: number) => {
      let found: { by: number; line: number } | undefined;
      for (const mine of [from, from + size / 2, from + size])
        for (const line of lines) {
          const by = line - (mine + d);
          if (Math.abs(by) <= near && Math.abs(by) < Math.abs(found?.by ?? Infinity)) found = { by, line };
        }
      return found;
    };
    const x = best(
      r.x,
      r.w,
      others.flatMap((s) => [s.x, s.x + s.w / 2, s.x + s.w]),
      dx,
    );
    const y = best(
      r.y,
      r.h,
      others.flatMap((s) => [s.y, s.y + s.h / 2, s.y + s.h]),
      dy,
    );
    return { dx: dx + (x?.by ?? 0), dy: dy + (y?.by ?? 0), x: x?.line, y: y?.line };
  };

  const moveTo = (e: React.PointerEvent) => {
    const at = world(e);
    setPointer(at);
    const g = gesture;
    if (!g) return;
    const far = g.far || Math.hypot(e.clientX - g.screen.x, e.clientY - g.screen.y) > 4;
    if (far !== g.far) setGesture({ ...g, far });
    if (!far) return;
    const [dx, dy] = [at.x - g.at.x, at.y - g.at.y];
    if (g.kind === 'pan')
      setView({ ...g.view, x: g.view.x + e.clientX - g.screen.x, y: g.view.y + e.clientY - g.screen.y });
    else if (g.kind === 'marquee') {
      const r = rectOf(g.at, at);
      const caught = [
        ...board.shapes.filter((s) => inside(r, s) && inside(r, { x: s.x + s.w, y: s.y + s.h })),
        ...board.links.filter((l) => {
          const pts = linkPoints(l, board);
          return pts.length > 1 && pts.every((q) => inside(r, q));
        }),
      ].map((x) => x.id);
      select([...new Set([...g.keep, ...caught])]);
    } else if (g.kind === 'pen') setGesture({ ...g, far, points: [...g.points, at] });
    else if (g.kind === 'move') {
      const moving = g.base.shapes.filter((s) => g.ids.has(s.id));
      const r = boundsOf({ shapes: moving, links: [] });
      const to =
        r && !e.altKey
          ? snap(
              r,
              g.base.shapes.filter((s) => !g.ids.has(s.id) && s.kind !== 'pen'),
              dx,
              dy,
            )
          : { dx, dy, x: undefined, y: undefined };
      setGuides({ x: to.x, y: to.y });
      const next = reshape(
        g.base,
        new Map(moving.map((s) => [s.id, { ...s, x: round(s.x + to.dx), y: round(s.y + to.dy), moved: true }])),
      );
      const shift = (end: BoardEnd) => (typeof end === 'string' ? end : { x: end.x + to.dx, y: end.y + to.dy });
      setLive({
        ...next,
        links: next.links.map((l) => (g.points.has(l.id) ? { ...l, from: shift(l.from), to: shift(l.to) } : l)),
      });
    } else if (g.kind === 'resize') {
      const { shape: s } = g;
      const w = Math.max(24, s.w + (g.left ? -dx : dx));
      const h = Math.max(20, s.h + (g.top ? -dy : dy));
      let next: BoardShape = { ...s, w, h, moved: true };
      if (s.points) next.points = s.points.map((q) => ({ x: (q.x / s.w) * w, y: (q.y / s.h) * h }));
      else next = fitted(next);
      next = { ...next, x: g.left ? s.x + s.w - next.w : s.x, y: g.top ? s.y + s.h - next.h : s.y };
      setLive(reshape(g.base, new Map([[s.id, next]])));
    } else if (g.kind === 'end') {
      const other = g.link[g.side === 'from' ? 'to' : 'from'];
      const { route: _route, labelAt: _labelAt, ...rest } = g.link;
      const end = { ...rest, [g.side]: attach(at, other)?.id ?? at };
      setLive({ ...g.base, links: g.base.links.map((l) => (l.id === g.link.id ? end : l)) });
    }
  };

  const up = (e: React.PointerEvent) => {
    const g = gesture;
    if (!g) return;
    const at = world(e);
    setGesture(undefined);
    setGuides({});
    setLive(undefined);
    if (live) store.commit(live);
    if (g.kind === 'move' && !g.far && g.narrow) select([g.narrow]);
    if (g.kind === 'marquee' && !g.far && !g.keep.length) {
      const inner = hitGroup(at, false);
      select(inner ? [inner.id] : []);
    }
    if (g.kind === 'create') {
      const size = START_SIZE[g.shape];
      const r = rectOf(g.at, at);
      const big = r.w > 24 && r.h > 20;
      add(make(g.shape, big ? r : { ...size, x: at.x - size.w / 2, y: at.y - size.h / 2 }));
    }
    if (g.kind === 'pen') {
      const pts = thin(g.points);
      const r = {
        x: Math.min(...pts.map((q) => q.x)),
        y: Math.min(...pts.map((q) => q.y)),
      };
      const s: BoardShape = {
        ...make('pen', {
          ...r,
          w: Math.max(1, ...pts.map((q) => q.x - r.x)),
          h: Math.max(1, ...pts.map((q) => q.y - r.y)),
        }),
        points: pts.map((q) => ({ x: round(q.x - r.x), y: round(q.y - r.y) })),
      };
      // The pen stays in hand, because writing takes many strokes.
      const b = store.now();
      store.commit({ ...b, shapes: [...b.shapes, s] });
    }
    if (g.kind === 'link') {
      const target = g.far ? attach(at, g.from) : undefined;
      const link: BoardLink = {
        id: newId(),
        from: g.from,
        to: target?.id ?? at,
        text: '',
        dashed: true,
        straight: false,
        heads: 'end',
      };
      const source = store.now().shapes.find((s) => s.id === g.from);
      if (g.dot && source && !target) {
        // Pulled into empty space: the next shape of the same kind, already connected.
        const kind = source.kind === 'text' || source.kind === 'group' ? 'box' : source.kind;
        const like = source.kind === kind ? { w: source.w, h: START_SIZE[kind].h } : START_SIZE[kind];
        const [, , ux, uy] = g.dot;
        const c = g.far
          ? at
          : {
              x: source.x + source.w / 2 + ux * (source.w / 2 + like.w / 2 + 110),
              y: source.y + source.h / 2 + uy * (source.h / 2 + like.h / 2 + 90),
            };
        const s = {
          ...make(kind, { ...like, x: c.x - like.w / 2, y: c.y - like.h / 2 }),
          ...(source.kind === kind ? { fill: source.fill, ...(source.color ? { color: source.color } : {}) } : {}),
          ...(kind === 'icon' && source.symbol ? { symbol: source.symbol } : {}),
        };
        add(s, { ...link, to: s.id });
      } else if (g.far) {
        const b = store.now();
        store.commit({ ...b, links: [...b.links, link] });
        select([link.id]);
        setTool('select');
      }
    }
  };
  const cancel = () => {
    setGesture(undefined);
    setLive(undefined);
    setGuides({});
  };

  const twice = (e: React.MouseEvent) => {
    if (tool !== 'select') return;
    const at = world(e);
    const hit = hitShape(at) ?? hitLink(at) ?? hitGroup(at, true);
    if (hit && 'kind' in hit && hit.kind === 'pen') return;
    if (hit) {
      select([hit.id]);
      edit(hit.id);
    } else add(make('text', { ...START_SIZE.text, x: at.x, y: at.y - 10 }));
  };

  const finish = (id: string, tag: string, text: string) => {
    setEditing((x) => (x?.id === id ? undefined : x));
    const b = store.now();
    const s = b.shapes.find((x) => x.id === id);
    const trimmed = text.replace(/\s+$/, '');
    if (s) {
      if (s.kind === 'text' && !trimmed.trim()) {
        store.commit(without1(b, id), tag);
        return select([]);
      }
      if (s.text === trimmed) return;
      const next = fitted({ ...s, text: trimmed });
      // Grows evenly around the middle, so arrows keep pointing at it.
      const y = s.kind === 'text' || s.kind === 'icon' ? s.y : s.y - (next.h - s.h) / 2;
      store.commit(reshape(b, new Map([[id, { ...next, y }]])), tag);
    } else if (b.links.some((l) => l.id === id && l.text !== trimmed))
      store.commit({ ...b, links: b.links.map((l) => (l.id === id ? { ...l, text: trimmed } : l)) }, tag);
  };

  const one = selected.length === 1 ? selected[0] : undefined;
  const single = board.shapes.find((s) => s.id === one);
  const chosenLink = board.links.find((l) => l.id === one);
  const target =
    gesture?.far && (gesture.kind === 'link' || gesture.kind === 'end')
      ? attach(pointer, gesture.kind === 'link' ? gesture.from : gesture.link[gesture.side === 'from' ? 'to' : 'from'])
      : tool === 'arrow' && !gesture
        ? attach(pointer)
        : undefined;
  const drawn = useMemo(() => board.links.map((l) => ({ l, ...linkDrawing(l, board) })), [board]);
  const px = 1 / view.k;
  const cursor =
    gesture?.kind === 'pan'
      ? 'grabbing'
      : space || tool === 'hand'
        ? 'grab'
        : tool === 'text'
          ? 'text'
          : tool !== 'select'
            ? 'crosshair'
            : gesture?.kind === 'move'
              ? 'move'
              : 'default';
  const shapeOf = (s: BoardShape) => (
    <g
      key={s.id}
      data-shape={s.kind}
      role="button"
      tabIndex={0}
      aria-label={s.text.split('\n')[0] || `Unnamed ${s.kind}`}
      aria-pressed={selected.includes(s.id)}
      style={{ outline: 'none' }}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && select([s.id])}
    >
      <ShapeView s={s} paper={board.paper} blank={editing?.id === s.id} />
    </g>
  );
  const preview = (() => {
    if (!gesture?.far) return null;
    if (gesture.kind === 'link') {
      const link: BoardLink = {
        id: 'preview',
        from: gesture.from,
        to: target?.id ?? pointer,
        text: '',
        dashed: true,
        straight: false,
        heads: 'end',
      };
      return <Shapes of={linkDrawing(link, { ...board, links: [...board.links, link] }).line} />;
    }
    if (gesture.kind === 'pen')
      return (
        <polyline
          points={gesture.points.map((q) => `${q.x},${q.y}`).join(' ')}
          fill="none"
          stroke={p.ink}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    if (gesture.kind === 'create' || gesture.kind === 'marquee') {
      const r = rectOf(gesture.at, pointer);
      return (
        <rect
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          fill={gesture.kind === 'marquee' ? 'var(--focus)' : 'none'}
          fillOpacity={0.12}
          stroke="var(--focus)"
          strokeWidth={px * 1.5}
        />
      );
    }
    return null;
  })();

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="absolute inset-0 overflow-hidden"
      style={{ backgroundColor: p.paper, outline: 'none', ...(board.paper === 'dark' && gridStyle(view)) }}
      onKeyDown={(e) => {
        if (e.key === ' ' && e.target === box.current) {
          e.preventDefault();
          setSpace(true);
        }
        if (e.key === 'Escape' && gesture) cancel();
      }}
      onKeyUp={(e) => e.key === ' ' && setSpace(false)}
      onBlur={() => setSpace(false)}
    >
      <svg
        role="application"
        aria-label="Drawing"
        className="size-full touch-none select-none"
        style={{ cursor }}
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={down}
        onPointerMove={moveTo}
        onPointerUp={up}
        onPointerCancel={cancel}
        onDoubleClick={twice}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {board.shapes.filter((s) => s.kind === 'group').map(shapeOf)}
          {drawn.map(({ l, line }) => (
            <g key={l.id} data-link={l.id}>
              <Shapes of={line} />
            </g>
          ))}
          {board.shapes.filter((s) => s.kind !== 'group').map(shapeOf)}
          {drawn.map(({ l, label }) => (l.id === editing?.id ? null : <Shapes key={l.id} of={label} />))}

          <g pointerEvents="none">
            {selected.map((id) => {
              if (id === editing?.id) return null;
              const s = board.shapes.find((x) => x.id === id);
              const l = s ? undefined : board.links.find((x) => x.id === id);
              return s ? (
                <rect
                  key={id}
                  x={s.x - 5 * px}
                  y={s.y - 5 * px}
                  width={s.w + 10 * px}
                  height={s.h + 10 * px}
                  rx={5 * px}
                  fill="none"
                  stroke="var(--focus)"
                  strokeWidth={1.5 * px}
                />
              ) : l ? (
                <polyline
                  key={id}
                  points={linkPoints(l, board)
                    .map((q) => `${q.x},${q.y}`)
                    .join(' ')}
                  fill="none"
                  stroke="var(--focus)"
                  strokeOpacity={0.45}
                  strokeWidth={6 * px}
                />
              ) : null;
            })}
            {target && (
              <rect
                x={target.x - 6 * px}
                y={target.y - 6 * px}
                width={target.w + 12 * px}
                height={target.h + 12 * px}
                rx={8 * px}
                fill="none"
                stroke="var(--focus)"
                strokeWidth={3 * px}
              />
            )}
            {preview}
            {guides.x !== undefined && (
              <line x1={guides.x} x2={guides.x} y1={-1e5} y2={1e5} stroke="var(--signal)" strokeWidth={px} />
            )}
            {guides.y !== undefined && (
              <line y1={guides.y} y2={guides.y} x1={-1e5} x2={1e5} stroke="var(--signal)" strokeWidth={px} />
            )}
          </g>

          {tool === 'select' && !gesture && !editing && single && (
            <>
              {!['text', 'icon'].includes(single.kind) &&
                ['00', '01', '10', '11'].map((c) => (
                  <rect
                    key={c}
                    data-grip={`corner:${c}`}
                    x={single.x + (c[1] === '1' ? single.w + 5 * px : -5 * px) - 5 * px}
                    y={single.y + (c[0] === '1' ? single.h + 5 * px : -5 * px) - 5 * px}
                    width={10 * px}
                    height={10 * px}
                    rx={2 * px}
                    fill={p.paper}
                    stroke="var(--focus)"
                    strokeWidth={1.5 * px}
                    style={{ cursor: c === '00' || c === '11' ? 'nwse-resize' : 'nesw-resize' }}
                  />
                ))}
              {single.kind !== 'pen' &&
                DOTS.map(([fx, fy, ux, uy], i) => {
                  const c = { x: single.x + single.w * fx + ux * 24 * px, y: single.y + single.h * fy + uy * 24 * px };
                  return (
                    <g key={i} data-grip={`dot:${i}`} style={{ cursor: 'copy' }}>
                      <title>Click to add a connected shape, or drag to connect</title>
                      <circle cx={c.x} cy={c.y} r={12 * px} fill="transparent" />
                      <circle cx={c.x} cy={c.y} r={8 * px} fill="var(--focus)" />
                      <path
                        d={`M${c.x - 4 * px} ${c.y}h${8 * px}M${c.x} ${c.y - 4 * px}v${8 * px}`}
                        stroke="#fff"
                        strokeWidth={1.6 * px}
                      />
                    </g>
                  );
                })}
            </>
          )}
          {tool === 'select' &&
            !gesture &&
            !editing &&
            chosenLink &&
            (['from', 'to'] as const).map((side) => {
              const c = linkPoints(chosenLink, board).at(side === 'from' ? 0 : -1);
              return (
                c && (
                  <circle
                    key={side}
                    data-grip={`end:${side}`}
                    cx={c.x}
                    cy={c.y}
                    r={6 * px}
                    fill={p.paper}
                    stroke="var(--focus)"
                    strokeWidth={2 * px}
                    style={{ cursor: 'move' }}
                  />
                )
              );
            })}
        </g>
      </svg>
      {editing && (
        <TextBox
          key={editing.id}
          board={board}
          id={editing.id}
          view={view}
          onDone={(text) => finish(editing.id, editing.tag, text)}
          onLeave={() => box.current?.focus({ preventScroll: true })}
        />
      )}
    </div>
  );
}
const without1 = (b: Board, id: string): Board => ({
  ...b,
  shapes: b.shapes.filter((s) => s.id !== id),
  links: b.links.filter((l) => l.from !== id && l.to !== id),
});

/** Typing happens right on the drawing, in the colours and size it will have. */
function TextBox({
  board,
  id,
  view,
  onDone,
  onLeave,
}: {
  board: Board;
  id: string;
  view: View;
  onDone: (text: string) => void;
  onLeave: () => void;
}) {
  const s = board.shapes.find((x) => x.id === id);
  const l = board.links.find((x) => x.id === id);
  const [text, setText] = useState((s ?? l)?.text ?? '');
  const field = useRef<HTMLTextAreaElement>(null);
  const typed = useRef(text);
  typed.current = text;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  if (!s && !l) return null;
  const p = PAPERS[board.paper];
  const c = l && labelPoint(l, linkPoints(l, board));
  const r = s ?? { x: c!.x - 80, y: c!.y - 12, w: 160, h: 24 };
  const loose = s?.kind === 'text';
  const left = loose || s?.kind === 'group' || s?.kind === 'note';
  const size = s ? TEXT_SIZE[s.size] : 12.5;
  const color =
    s && !loose && s.kind !== 'group' && s.kind !== 'icon' && s.fill === 'solid' && s.color
      ? textOn(s.color)
      : (loose && s.color) || p.ink;
  const inset = s?.kind === 'decision' || s?.kind === 'circle' ? r.w * 0.17 : loose || !s ? 0 : 8;
  return (
    <div
      className="pointer-events-none absolute flex"
      style={{
        left: view.x + r.x * view.k,
        top: view.y + (s?.kind === 'icon' ? r.y + 60 : r.y) * view.k,
        width: loose ? 'max-content' : r.w * view.k,
        minHeight: (s?.kind === 'icon' ? 24 : r.h) * view.k,
        padding: `0 ${inset * view.k}px`,
        paddingTop: s?.kind === 'person' ? r.h * 0.33 * view.k : 0,
        alignItems: s?.kind === 'group' ? 'flex-end' : s?.kind === 'note' || loose ? 'flex-start' : 'center',
      }}
    >
      <textarea
        ref={field}
        aria-label={s ? 'Text' : 'Arrow label'}
        value={text}
        rows={1}
        maxLength={l ? 1000 : 4000}
        spellCheck={false}
        placeholder={loose ? 'Type here' : l ? 'Label' : 'Name'}
        className="pointer-events-auto block resize-none overflow-hidden rounded-[3px] bg-transparent p-0 outline-2 outline-offset-4 outline-(--focus) placeholder:text-current placeholder:opacity-55"
        style={
          {
            fieldSizing: 'content',
            color,
            background: l ? p.paper : undefined,
            fontSize: size * view.k,
            lineHeight: 1.3,
            fontWeight: loose || l || s?.kind === 'note' ? 400 : 600,
            textAlign: left ? 'left' : 'center',
            whiteSpace: loose ? 'pre' : 'pre-wrap',
            ...(loose ? { minWidth: 70 * view.k } : { width: '100%' }),
          } as React.CSSProperties
        }
        onChange={(e) => setText(e.target.value)}
        onBlur={() => done.current(typed.current)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
            e.preventDefault();
            onLeave();
          }
        }}
      />
    </div>
  );
}
