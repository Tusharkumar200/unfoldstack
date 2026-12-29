import type { CSSProperties } from 'react';
import { memo } from 'react';
import { type GNode, type Graph, route } from '@/data/graph';

const TILE = 58;
/** The site has two colours, so diagrams are drawn in one. The product colours each layer; its screenshots show that. */
const VIOLET = '#8B7CF6';
/** Symbols are white, with pale shading and with details cut out in the tile's colour. */
const ink = (c: string | undefined, tile: string) => (!c || c === 'none' || c === '#FFFFFF' ? c : c === tile ? VIOLET : '#D3CCFD');

/** A database entity, drawn as the card the extension uses: a header, then one row per field. */
function Entity({ n }: { n: GNode }) {
  return (
    <>
      <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={10} fill="#191C31" />
      <path d={`M${n.x} ${n.y + 40}v-30a10 10 0 0 1 10-10h${n.width - 20}a10 10 0 0 1 10 10v30z`} fill={VIOLET} />
      <text x={n.x + 14} y={n.y + 26} className="g-entity">{n.title}</text>
      {n.fields!.map((f, i) => (
        <g key={f.name}>
          {f.key && <text x={n.x + 14} y={n.y + 59 + i * 20} className="g-key">{f.key}</text>}
          <text x={n.x + 38} y={n.y + 59 + i * 20} className="g-field" fontWeight={f.required ? 650 : 400}>{f.name}</text>
          <text x={n.x + n.width - 14} y={n.y + 59 + i * 20} className="g-type">{f.type}</text>
        </g>
      ))}
      <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={10} fill="none" stroke={VIOLET} strokeWidth={1.5} />
    </>
  );
}

/** Both halves are memoised: a page turn must not re-render every diagram. */
export const Edges = memo(function Edges({ graph, trail, sequence = false }: { graph: Graph; trail?: (id: string, i: number) => number; sequence?: boolean }) {
  return (
    <g>
      {graph.groups.map((g) => (
          <g key={g.id} className="g-zone">
            <rect x={g.x} y={g.y} width={g.width} height={g.height} rx={12} fill={VIOLET} fillOpacity={0.12} stroke={VIOLET} strokeOpacity={0.6} strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={g.x + 16} y={g.y + 25} className="g-zone-name" fill={VIOLET}>{g.title}</text>
          </g>
      ))}
      {sequence &&
        graph.nodes.map((n) => (
          <path key={n.id} d={`M${n.x + n.width / 2} ${n.y + 112}V${graph.height - 4}`} stroke={VIOLET} strokeOpacity={0.6} strokeWidth={1.5} strokeDasharray="3 4" />
        ))}
      {graph.edges.map((e, i) => {
        const end = e.points[e.points.length - 1]!;
        const back = [...e.points].reverse().find((p) => Math.hypot(p.x - end.x, p.y - end.y) > 0.5) ?? end;
        const angle = (Math.atan2(end.y - back.y, end.x - back.x) * 180) / Math.PI;
        const d = route(e.points);
        const found = e.status === 'detected';
        const delay = trail?.(e.id, i);
        return (
          <g key={e.id} className="g-edge" data-id={e.id} style={{ '--i': i } as CSSProperties}>
            <path d={d} className={found ? 'g-line' : 'g-line g-inferred'} {...(found ? { pathLength: 1 } : {})} />
            <path d="M0 0L-9 -4L-9 4Z" className="g-head" transform={`translate(${end.x} ${end.y}) rotate(${angle})`} />
            {delay !== undefined &&
              ['g-glow', 'g-trail'].map((c) => <path key={c} d={d} pathLength={100} className={c} style={{ animationDelay: `${delay}s` }} />)}
            {sequence && <text x={(e.points[0]!.x + end.x) / 2} y={end.y - 10} className="g-label g-step">{e.label}</text>}
            {e.label && e.labelAt && <text x={e.labelAt.x} y={e.labelAt.y + 4} className="g-label">{e.label}</text>}
          </g>
        );
      })}
    </g>
  );
});

export const Nodes = memo(function Nodes({ graph }: { graph: Graph }) {
  return (
    <g>
      {graph.nodes.map((n, i) => {
        const x = n.x + n.width / 2;
        const y = n.y + TILE / 2;
        if (n.fields) return <g key={n.id} className="g-node"><Entity n={n} /></g>;
        return (
          <g key={n.id} className="g-node" data-id={n.id} style={{ '--i': i, transformOrigin: `${x}px ${y}px` } as CSSProperties}>
            {n.status !== 'detected' && <rect x={x - 34} y={y - 34} width={68} height={68} rx={11} fill="none" stroke={VIOLET} strokeWidth={1.5} strokeDasharray="6 4" />}
            <rect x={x - 29} y={y - 29} width={TILE} height={TILE} rx={7} fill={VIOLET} />
            <g transform={`translate(${x - 19} ${y - 19}) scale(0.59375)`}>
              {n.glyph.map((p, j) => (
                <path key={j} d={p.d} fill={ink(p.fill, n.color) ?? 'none'} stroke={ink(p.stroke, n.color)} strokeWidth={p.width} strokeLinecap="round" strokeLinejoin="round" />
              ))}
            </g>
            <text x={x} y={n.y + 80} className="g-name">{n.title}</text>
            {n.subtitle && <text x={x} y={n.y + 96} className="g-note">{n.subtitle}</text>}
          </g>
        );
      })}
    </g>
  );
});
