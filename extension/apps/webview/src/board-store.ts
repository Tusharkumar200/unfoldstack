import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Board, BoardShape } from '@unfoldstack/shared';
import { useApp } from './store';

export const newId = () => crypto.randomUUID().slice(0, 13);
export const blankBoard = (paper: Board['paper']): Board => ({
  id: newId(),
  name: 'Untitled drawing',
  paper,
  shapes: [],
  links: [],
});

interface Session {
  board: Board;
  past: Board[];
  future: Board[];
  /** Changes with the same tag in a row are one step to undo. */
  tag?: string | undefined;
}
/** Kept while other screens are open, so coming back also brings back undo. */
let session: Session | undefined;

export interface BoardStore {
  board: Board | undefined;
  now: () => Board;
  commit: (next: Board, tag?: string) => void;
  open: (b: Board) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Writes anything still waiting. */
  flush: () => Promise<unknown>;
}

export function useBoard(): BoardStore {
  const { act, theme } = useApp();
  const [board, setBoard] = useState(session?.board);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current || !session) return;
    dirty.current = false;
    await act('board.save', { board: session.board });
  }, [act]);
  const show = useCallback(() => {
    setBoard(session!.board);
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 250);
  }, [flush]);
  useEffect(() => () => void flush(), [flush]);

  const paper = useRef(theme);
  useEffect(() => {
    if (session) return;
    let gone = false;
    void (async () => {
      const last = (await act('board.list'))?.at(-1);
      const saved = last && (await act('board.get', { id: last.id }));
      if (gone || session) return;
      session = { board: saved ?? blankBoard(paper.current), past: [], future: [] };
      setBoard(session.board);
    })();
    return () => void (gone = true);
  }, [act]);

  return useMemo<BoardStore>(
    () => ({
      board,
      now: () => session!.board,
      commit: (next, tag) => {
        const s = session!;
        if (next === s.board) return;
        if (!tag || tag !== s.tag) s.past = [...s.past.slice(-150), s.board];
        s.tag = tag;
        s.board = next;
        s.future = [];
        // A text box that was opened and left empty is not worth an undo step.
        if (tag && JSON.stringify(s.past.at(-1)) === JSON.stringify(next)) {
          s.past = s.past.slice(0, -1);
          s.tag = undefined;
        }
        show();
      },
      open: (b) => {
        void flush();
        session = { board: b, past: [], future: [] };
        setBoard(b);
      },
      undo: () => {
        const s = session!;
        const last = s.past.at(-1);
        if (!last) return;
        s.future = [...s.future, s.board];
        s.past = s.past.slice(0, -1);
        s.board = last;
        s.tag = undefined;
        show();
      },
      redo: () => {
        const s = session!;
        const next = s.future.at(-1);
        if (!next) return;
        s.past = [...s.past, s.board];
        s.future = s.future.slice(0, -1);
        s.board = next;
        s.tag = undefined;
        show();
      },
      canUndo: !!session?.past.length,
      canRedo: !!session?.future.length,
      flush,
    }),
    [board, flush, show],
  );
}

export function without(b: Board, ids: readonly string[]): Board {
  const gone = new Set(ids);
  const lost = (e: Board['links'][number]['from']) => typeof e === 'string' && gone.has(e);
  return {
    ...b,
    shapes: b.shapes.filter((s) => !gone.has(s.id)),
    links: b.links.filter((l) => !gone.has(l.id) && !lost(l.from) && !lost(l.to)),
  };
}
/** Copies of the chosen things. Arrows come along when both their ends do. */
export function copyOf(b: Board, ids: readonly string[]): Pick<Board, 'shapes' | 'links'> {
  const chosen = new Set(ids);
  const held = (e: Board['links'][number]['from']) => typeof e !== 'string' || chosen.has(e);
  return {
    shapes: b.shapes.filter((s) => chosen.has(s.id)),
    links: b.links.filter(
      (l) =>
        held(l.from) && held(l.to) && (chosen.has(l.id) || (typeof l.from === 'string' && typeof l.to === 'string')),
    ),
  };
}
export function paste(b: Board, c: Pick<Board, 'shapes' | 'links'>, by: number): { board: Board; ids: string[] } {
  const names = new Map([...c.shapes, ...c.links].map((x) => [x.id, newId()]));
  const end = (e: Board['links'][number]['from']) =>
    typeof e === 'string' ? names.get(e)! : { x: e.x + by, y: e.y + by };
  const shapes = c.shapes.map((s): BoardShape => ({
    ...s,
    id: names.get(s.id)!,
    x: s.x + by,
    y: s.y + by,
    moved: true,
  }));
  const links = c.links.map(({ route: _route, labelAt: _labelAt, ...l }) => ({
    ...l,
    id: names.get(l.id)!,
    from: end(l.from),
    to: end(l.to),
  }));
  return {
    board: { ...b, shapes: [...b.shapes, ...shapes].slice(0, 1000), links: [...b.links, ...links].slice(0, 2000) },
    ids: [...names.values()],
  };
}
