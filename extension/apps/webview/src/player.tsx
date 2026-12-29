import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Board, BoardLink, BoardShape } from '@unfoldstack/shared';
import { boundsOf, linkDrawing, PAPERS, shapeDrawing } from '@unfoldstack/visual-engine/draw';
import { gridStyle } from './grid';
import { Shapes } from './drawn';
import { Button } from './ui';

type Step = { shape: BoardShape } | { link: BoardLink };
/** Each shape in turn, and every arrow as soon as both of its ends are there. */
export function stepsOf(b: Board): Step[] {
  const out: Step[] = [];
  const seen = new Set<string>();
  const left = new Set(b.links);
  const ready = () => {
    for (const l of left)
      if ([l.from, l.to].every((e) => typeof e !== 'string' || seen.has(e))) {
        left.delete(l);
        out.push({ link: l });
      }
  };
  for (const shape of b.shapes) {
    out.push({ shape });
    seen.add(shape.id);
    if (shape.kind !== 'group') ready();
  }
  ready();
  return out;
}
const lengthOf = (s: Step) => ('shape' in s ? 380 + Math.min(1900, s.shape.text.length * 26) : 750);
const REST = 320;

/** Draws the picture one part at a time and writes its text, for explaining it to someone. */
export function Player({ board, onClose }: { board: Board; onClose: () => void }) {
  const steps = useMemo(() => stepsOf(board), [board]);
  const [at, setAt] = useState({ step: 0, t: 0 });
  const [running, setRunning] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const over = at.step >= steps.length - 1 && at.t >= 1;
  useEffect(() => root.current?.focus(), []);
  useEffect(() => {
    const current = steps[at.step];
    if (!current || (at.t >= 1 && (!running || at.step >= steps.length - 1))) return;
    if (at.t >= 1) {
      const wait = setTimeout(() => setAt({ step: at.step + 1, t: 0 }), REST);
      return () => clearTimeout(wait);
    }
    // Someone who asked for less motion gets whole steps.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAt({ ...at, t: 1 });
      return;
    }
    const started = performance.now() - at.t * lengthOf(current);
    const frame = requestAnimationFrame((now) =>
      setAt({ ...at, t: Math.min(1, Math.max(at.t, (now - started) / lengthOf(current))) }),
    );
    return () => cancelAnimationFrame(frame);
  }, [at, running, steps]);

  const go = (by: number) => {
    setRunning(false);
    const step = Math.max(0, Math.min(steps.length - 1, at.step + by));
    setAt({ step, t: by > 0 && step !== at.step ? 0 : 1 });
  };
  const restart = () => {
    setAt({ step: 0, t: 0 });
    setRunning(true);
  };
  const toggle = () => (over ? restart() : setRunning(!running));
  const r = boundsOf(board)!;
  const p = PAPERS[board.paper];
  const progress = new Map(
    steps.slice(0, at.step + 1).map((s, i) => ['shape' in s ? s.shape.id : s.link.id, i === at.step ? at.t : 1]),
  );
  const shapes = (group: boolean) =>
    board.shapes
      .filter((s) => (s.kind === 'group') === group && progress.has(s.id))
      .map((s) => {
        const t = progress.get(s.id)!;
        return (
          <g key={s.id} opacity={Math.min(1, t * 4)}>
            <Shapes of={shapeDrawing(s, board.paper, t < 1 ? Math.floor(t * 1.1 * s.text.length) : Infinity)} />
          </g>
        );
      });
  const links = board.links
    .filter((l) => progress.has(l.id))
    .map((l) => ({ l, ...linkDrawing(l, board, Math.min(1, progress.get(l.id)! * 1.35)) }));
  return (
    <div
      ref={root}
      role="dialog"
      aria-label="Play drawing"
      tabIndex={-1}
      className="absolute inset-0 z-30 flex flex-col"
      style={{ backgroundColor: p.paper, outline: 'none', ...(board.paper === 'dark' && gridStyle()) }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowRight') go(1);
        else if (e.key === 'ArrowLeft') go(-1);
        else if (e.key === ' ' && e.target === root.current) toggle();
        else return;
        e.preventDefault();
      }}
    >
      <svg
        className="min-h-0 flex-1"
        viewBox={`${r.x - 40} ${r.y - 40} ${r.w + 80} ${r.h + 80}`}
        role="img"
        aria-label={board.name}
      >
        {shapes(true)}
        {links.map(({ l, line }) => (
          <Shapes key={l.id} of={line} />
        ))}
        {shapes(false)}
        {links.map(({ l, label }) => (
          <Shapes key={l.id} of={label} />
        ))}
      </svg>
      <div className="flex items-center justify-center gap-2 border-t border-rule bg-side px-3 py-2 text-text">
        <Button kind="quiet" aria-label="Previous step" title="Previous step (left arrow)" onClick={() => go(-1)}>
          <ChevronLeft size={17} />
        </Button>
        <Button className="w-[100px]" onClick={toggle}>
          {over ? (
            <RotateCcw size={15} aria-hidden />
          ) : running ? (
            <Pause size={15} aria-hidden />
          ) : (
            <Play size={15} aria-hidden />
          )}
          {over ? 'Replay' : running ? 'Pause' : 'Play'}
        </Button>
        <Button kind="quiet" aria-label="Next step" title="Next step (right arrow)" onClick={() => go(1)}>
          <ChevronRight size={17} />
        </Button>
        <span className="w-[92px] text-center text-quiet tabular-nums">
          Step {at.step + 1} of {steps.length}
        </span>
        <Button kind="quiet" onClick={onClose}>
          <X size={15} aria-hidden /> Close
        </Button>
      </div>
    </div>
  );
}
