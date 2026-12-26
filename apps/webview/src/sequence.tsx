import gsap from 'gsap';
import { Pause, Play, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Diagram, DiagramNode, Theme } from '@archvision/shared';
import { arrowHead, buildScene, MARGIN, roundedPath, type Shape } from '@archvision/visual-engine/draw';
import { Button } from './ui';
import { useApp } from './store';

const Drawn = ({ s }: { s: Shape }) => {
  const dash = 'dash' in s && s.dash ? s.dash.join(' ') : undefined;
  if (s.kind === 'rect')
    return (
      <rect
        x={s.x}
        y={s.y}
        width={s.w}
        height={s.h}
        rx={s.r}
        fill={s.fill ?? 'none'}
        stroke={s.stroke}
        strokeWidth={s.width}
        strokeDasharray={dash}
      />
    );
  if (s.kind === 'circle') return <circle cx={s.x} cy={s.y} r={s.r} fill={s.fill} />;
  if (s.kind === 'text')
    return (
      <text
        x={s.x}
        y={s.y}
        fontSize={s.size}
        fill={s.color}
        fontWeight={s.bold ? 600 : 400}
        textAnchor={s.align === 'center' ? 'middle' : s.align === 'right' ? 'end' : 'start'}
      >
        {s.text}
      </text>
    );
  return (
    <>
      <path d={roundedPath(s.points)} fill="none" stroke={s.stroke} strokeWidth={s.width} strokeDasharray={dash} />
      {s.arrow && (
        <polygon
          points={arrowHead(s.points)
            .map((p) => `${p.x},${p.y}`)
            .join(' ')}
          fill={s.stroke}
        />
      )}
    </>
  );
};

/** Draws the same scene the exporters use, with GSAP moving a marker along each real call. */
export function Sequence({
  diagram: d,
  theme,
  onSelect,
}: {
  diagram: Diagram;
  theme: Theme;
  onSelect: (n: DiagramNode) => void;
}) {
  const { act } = useApp();
  const [step, setStep] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(1);
  const tween = useRef<gsap.core.Tween>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const total = d.edges.length;
  const scene = useMemo(() => buildScene(d, theme, step), [d, theme, step]);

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
        const y = (d.edges[Math.floor(clock.t)]!.points[0]!.y + MARGIN) * zoom;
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
              x={MARGIN + n.x}
              y={MARGIN + n.y}
              width={n.width}
              height={n.height}
              fill="transparent"
              role="button"
              tabIndex={0}
              aria-label={`Inspect ${n.title}`}
              className="cursor-pointer"
              onClick={() => onSelect(n)}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(n)}
            />
          ))}
          {d.edges.map((e) => {
            const at = e.evidence;
            const x = Math.min(e.points[0]!.x, e.points[1]!.x);
            return at ? (
              <rect
                key={e.id}
                x={MARGIN + x}
                y={MARGIN + e.points[0]!.y - 22}
                width={Math.abs(e.points[1]!.x - e.points[0]!.x)}
                height={30}
                fill="transparent"
                className="cursor-pointer"
                onClick={() => void act('source.open', { file: at.file, line: at.line })}
              >
                <title>{`${e.label}: open ${at.file}:${at.line}`}</title>
              </rect>
            ) : null;
          })}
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
            : `${total} steps. Click a step to open the line that makes the call.`}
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
