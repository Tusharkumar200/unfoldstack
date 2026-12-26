import gsap from 'gsap';
import { Pause, Play, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Diagram } from '@archvision/shared';
import { buildScene } from '@archvision/visual-engine/draw';
import type { Selection } from './canvas';
import { Drawn } from './drawn';
import { Button } from './ui';

/** Draws the same scene the exporters use, with GSAP moving a marker along each real call. */
export function Sequence({ diagram: d, onSelect }: { diagram: Diagram; onSelect: (s: Selection) => void }) {
  const [step, setStep] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(1);
  const tween = useRef<gsap.core.Tween>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const total = d.edges.length;
  const scene = useMemo(() => buildScene(d, step), [d, step]);

  const stop = () => {
    tween.current?.kill();
    setPlaying(false);
  };
  useEffect(() => {
    setStep(undefined);
    stop();
    return () => void tween.current?.kill();
  }, [d]);

  const play = () => {
    const from = step !== undefined && step < total - 0.05 ? step : 0;
    const clock = { t: from };
    setPlaying(true);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    tween.current = gsap.to(clock, {
      t: total - 0.001,
      duration: (total - from) * 0.9,
      ease: calm ? `steps(${Math.max(1, Math.ceil(total - from))})` : 'none',
      onUpdate: () => {
        setStep(clock.t);
        // Follow the action when the drawing is taller than the window.
        const y = (d.edges[Math.floor(clock.t)]!.points[0]!.y + scene.origin.y) * zoom;
        const box = scroller.current;
        if (box && (y > box.scrollTop + box.clientHeight - 60 || y < box.scrollTop))
          box.scrollTop = y - box.clientHeight / 2;
      },
      onComplete: () => {
        setPlaying(false);
        setStep(undefined);
      },
    });
  };
  const current = step === undefined ? undefined : d.edges[Math.min(total - 1, Math.floor(step))];

  return (
    <div className="flex h-full flex-col bg-paper text-ink">
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto" tabIndex={0} role="group" aria-label={d.title}>
        <svg
          width={scene.width * zoom}
          height={scene.height * zoom}
          viewBox={`0 0 ${scene.width} ${scene.height}`}
          style={{
            minWidth: zoom === 1 ? 'min(100%, 900px)' : undefined,
            maxWidth: zoom === 1 ? '100%' : undefined,
            height: zoom === 1 ? 'auto' : undefined,
          }}
          className="mx-auto block"
          fontFamily="'IBM Plex Sans', sans-serif"
        >
          {scene.shapes.map((s, i) => (
            <Drawn key={i} s={s} />
          ))}
          {d.nodes.map((n) => (
            <rect
              key={n.id}
              x={scene.origin.x + n.x}
              y={scene.origin.y + n.y}
              width={n.width}
              height={n.height}
              fill="transparent"
              role="button"
              tabIndex={0}
              aria-label={`Inspect ${n.title}`}
              className="cursor-pointer"
              onClick={() => onSelect({ kind: 'node', id: n.id })}
              onKeyDown={(e) => e.key === 'Enter' && onSelect({ kind: 'node', id: n.id })}
            />
          ))}
          {d.edges.map((e) => (
            <rect
              key={e.id}
              x={scene.origin.x + Math.min(e.points[0]!.x, e.points[1]!.x)}
              y={scene.origin.y + e.points[0]!.y - 22}
              width={Math.abs(e.points[1]!.x - e.points[0]!.x)}
              height={30}
              fill="transparent"
              role="button"
              tabIndex={0}
              aria-label={`Step ${e.label ?? ''}`}
              className="cursor-pointer"
              onClick={() => onSelect({ kind: 'link', id: e.id })}
              onKeyDown={(x) => x.key === 'Enter' && onSelect({ kind: 'link', id: e.id })}
            >
              <title>{e.label}</title>
            </rect>
          ))}
        </svg>
      </div>
      <div className="flex items-center gap-3 border-t border-group-line bg-panel px-4 py-2">
        <Button small kind="primary" onClick={playing ? stop : play}>
          {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          {playing ? 'Pause' : 'Play request'}
        </Button>
        <input
          type="range"
          aria-label="Step"
          className="w-40 accent-(--signal)"
          min={0}
          max={total - 0.01}
          step={0.01}
          value={step ?? 0}
          onChange={(e) => {
            stop();
            setStep(Number(e.target.value));
          }}
        />
        <p className="min-w-0 flex-1 truncate text-muted-ink" aria-live={playing ? 'off' : 'polite'}>
          {current
            ? `Step ${Math.min(total, Math.floor(step!) + 1)} of ${total}: ${current.label}${current.evidence ? ` (${current.evidence.file}:${current.evidence.line})` : ''}`
            : `${total} steps. Click one to rename it or open its source.`}
        </p>
        <Button small kind="quiet" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))}>
          <ZoomOut size={15} />
        </Button>
        <Button small kind="quiet" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2.4, z + 0.2))}>
          <ZoomIn size={15} />
        </Button>
      </div>
    </div>
  );
}
