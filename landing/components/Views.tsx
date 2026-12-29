'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { type KeyboardEvent, useRef, useState } from 'react';
import { GRAPHS } from '@/data/graph';
import { VIEWS } from '@/data/site';
import { Edges, Nodes } from './Graph';
import { glide } from './scroll';

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** The board's shape is fixed so the page doesn't jump; each diagram gets as much of it as it can use. */
const RATIO = 2.05;
const MIN_WIDTH = 1040;
/** Share of a step spent turning to the next diagram. The rest is for reading. */
const TURN = 0.45;

export function Views() {
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const trigger = useRef<ScrollTrigger | null>(null);
  const [at, setAt] = useState(0);

  useGSAP(
    () => {
      gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
        const boards = gsap.utils.toArray<SVGSVGElement>('.view-board');
        const hinge = root.current!.querySelector<HTMLElement>('.view-hinge')!;
        const tl = gsap.timeline({
          defaults: { ease: 'none' },
          scrollTrigger: {
            trigger: root.current,
            start: () => `top ${getComputedStyle(document.documentElement).scrollPaddingTop}`,
            end: 'bottom bottom',
            scrub: 0.3,
            invalidateOnRefresh: true,
            onUpdate: (s) => setAt(Math.min(VIEWS.length - 1, Math.floor(s.progress * VIEWS.length + TURN / 2))),
          },
        });
        trigger.current = tl.scrollTrigger!;
        gsap.set(boards, { autoAlpha: (i: number) => (i ? 0 : 1) });
        boards.forEach((board, i) => {
          // Each diagram folds down over the last, like turning a sheet on a pad.
          if (i) {
            tl.set(board, { autoAlpha: 1 }, i - TURN)
              .fromTo(board, { rotateX: -92 }, { rotateX: 0, ease: 'power1.out', duration: TURN }, i - TURN)
              .to(boards[i - 1]!, { opacity: 0.25, duration: TURN * 0.8 }, i - TURN)
              .set(boards[i - 1]!, { autoAlpha: 0 }, i);
          }
          // On narrow screens the board is wider than the page, so scrolling also carries it from its first component to its last.
          const pan = (end: 0 | 1) => () => {
            const [room, width] = [hinge.clientWidth, board.clientWidth];
            if (width <= room + 1) return 0;
            const drawing = width * Number(board.dataset.fill) + 32;
            const left = (width - drawing) / 2;
            return drawing <= room ? (room - width) / 2 : -left - end * (drawing - room);
          };
          tl.fromTo(board, { x: pan(0) }, { x: pan(1), duration: 1 - TURN, immediateRender: true }, i);
        });
        tl.to({}, { duration: 0.01 }, VIEWS.length - 0.01);
      });
    },
    { scope: root },
  );

  useGSAP(
    () => {
      const list = root.current!.querySelector<HTMLElement>('.tabs')!;
      const tab = tabs.current[at]!;
      list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
    },
    { dependencies: [at], scope: root },
  );

  const open = (i: number) => {
    const t = trigger.current;
    if (t) glide(t.start + ((t.end - t.start) * (i + 0.04)) / VIEWS.length);
    else setAt(i);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? VIEWS.length - 1 : step ? (at + step + VIEWS.length) % VIEWS.length : undefined;
    if (next === undefined) return;
    e.preventDefault();
    open(next);
    tabs.current[next]?.focus({ preventScroll: true });
  };

  return (
    <div className="views" id="diagrams" ref={root}>
      <div className="views-pin">
        <h2>One project, drawn the way you need it</h2>
        <div className="tabs" role="tablist" aria-label="Diagrams" onKeyDown={onKey}>
          {VIEWS.map((v, i) => (
            <button key={v.id} ref={(el) => { tabs.current[i] = el; }} role="tab" id={`tab-${v.id}`} aria-selected={i === at} aria-controls="view" tabIndex={i === at ? 0 : -1} onClick={() => open(i)}>
              {v.name}
            </button>
          ))}
        </div>
        <div className="view" role="tabpanel" id="view" aria-labelledby={`tab-${VIEWS[at]!.id}`}>
          <div className="view-hinge">
            {VIEWS.map((v, i) => {
              const g = GRAPHS[v.id]!;
              const w = Math.max(MIN_WIDTH, g.width + 72, (g.height + 72) * RATIO);
              const h = w / RATIO;
              return (
                <svg key={v.id} className="view-board" data-fill={(g.width / w).toFixed(3)} data-on={i === at} aria-hidden={i !== at} viewBox={`${(g.width - w) / 2} ${(g.height - h) / 2} ${w} ${h}`} role="img" aria-label={`${v.name} of the sample shop project`}>
                  <Edges graph={g} sequence={v.id === 'sequence'} />
                  <Nodes graph={g} />
                </svg>
              );
            })}
          </div>
          <p>{VIEWS[at]!.about}</p>
        </div>
      </div>
    </div>
  );
}
