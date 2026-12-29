import { memo } from 'react';
import type { DiagramNode, StyleId, SymbolId } from '@unfoldstack/shared';
import {
  arrowHead,
  body,
  glyph,
  ICON,
  linkWidth,
  nodeShapes,
  roundedPath,
  STYLES,
  symbolShapes,
  textOn,
  type Shape,
} from '@unfoldstack/visual-engine/draw';

export const Drawn = ({ s }: { s: Shape }) => {
  const dash = 'dash' in s && s.dash ? s.dash.join(' ') : undefined;
  switch (s.kind) {
    case 'rect':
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
    case 'path':
      return (
        <path
          d={s.d}
          fill={s.fill ?? 'none'}
          stroke={s.stroke}
          strokeWidth={s.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'marker':
      return <circle cx={s.x} cy={s.y} r={s.r} fill={s.fill} />;
    case 'text':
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
    case 'line':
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
  }
};
export const Shapes = memo(({ of }: { of: Shape[] }) => of.map((s, i) => <Drawn key={i} s={s} />));

/** A diagram symbol on a coloured tile, for menus and lists. */
export const SymbolTile = memo(({ symbol, color, size = 24 }: { symbol: SymbolId; color: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden>
    <rect width={24} height={24} rx={5} fill={color} />
    <Shapes of={symbolShapes({ symbol }, 4, 4, 16, glyph(textOn(color), color))} />
  </svg>
));

const SAMPLE = (['users', 'server', 'database'] as const).map((symbol, i) => ({
  id: symbol,
  symbol,
  type: (['actor', 'service', 'database'] as const)[i]!,
  title: ['Users', 'Server', 'Data'][i]!,
  status: 'detected' as const,
}));
/** A small drawing made with the real renderer, so the preview is what you get. */
export const StyleThumb = memo(({ id }: { id: StyleId }) => {
  const s = STYLES[id];
  const icon = s.form === 'icon';
  const size = icon ? { width: 112, height: ICON[s.icon].h + 28 } : { width: 132, height: 56 };
  const gap = icon ? 34 : 30;
  const nodes = SAMPLE.map((n, i): DiagramNode => ({
    ...n,
    ...size,
    x: i * (size.width + gap),
    y: (110 - size.height) / 2,
  }));
  return (
    <svg viewBox={`-18 -14 ${3 * size.width + 2 * gap + 36} 138`} className="block w-full" aria-hidden>
      <rect x={-200} y={-100} width={1000} height={500} fill={s.paper} />
      {nodes.slice(1).map((n, i) => {
        const [a, b] = [body(nodes[i]!, s.form, s), body(n, s.form, s)];
        const y = n.y + (icon ? ICON[s.icon].h : size.height) / 2;
        return (
          <Drawn
            key={n.id}
            s={{
              kind: 'line',
              points: [
                { x: a.x + a.width, y },
                { x: b.x, y },
              ],
              stroke: s.line,
              width: linkWidth,
              arrow: true,
            }}
          />
        );
      })}
      {nodes.map((n) => (
        <g key={n.id} transform={`translate(${n.x} ${n.y})`}>
          <Shapes of={nodeShapes(n, id, s.form)} />
        </g>
      ))}
    </svg>
  );
});
