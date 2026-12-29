import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  ControlButton,
  Controls,
  EdgeLabelRenderer,
  Handle,
  Position,
  ReactFlow,
  useInternalNode,
  useNodesState,
  useReactFlow,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { GRID_GAP, GRID_LINE } from './grid';
import '@xyflow/react/dist/style.css';
import clsx from 'clsx';
import { Maximize } from 'lucide-react';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import type { Diagram, DiagramEdge, DiagramNode, Point, StyleId } from '@unfoldstack/shared';
import {
  arrowHead,
  body,
  DASH,
  elbow,
  groupColor,
  groupShapes,
  HEADER,
  ICON,
  layerOf,
  linkColor,
  linkWidth,
  nodeShapes,
  pointAlong,
  roundedPath,
  sheet,
  STYLES,
  type Layer,
} from '@unfoldstack/visual-engine/draw';
import type { Change } from './diagram';
import { Drawn, Shapes } from './drawn';

export type Selection =
  | {
      kind: 'node' | 'link';
      id: string;
      /** Just added, so its name is what to edit first. */
      fresh?: boolean;
    }
  | undefined;
export const LAYER_NAMES: Record<Layer, string> = {
  ui: 'Interface',
  api: 'API',
  logic: 'Logic',
  data: 'Data',
  external: 'External',
  people: 'People',
};
/** Room the details panel takes on the right, where nothing selected should end up. */
export const PANEL = 330;

/** Everything drawn on the sheet takes its colours from the chosen style, not from the editor. */
export function sheetColors(id: StyleId): CSSProperties {
  const s = STYLES[id];
  return {
    '--paper': s.paper,
    '--panel': s.panel,
    '--ink': s.ink,
    '--muted-ink': s.muted,
    '--line': s.line,
    '--group': s.dark ? s.rule : s.paper,
    '--group-line': s.rule,
    '--signal': s.signal,
  } as CSSProperties;
}

type Naming = { kind: 'node' | 'link' | 'group' | 'title'; id: string } | undefined;
const Edit = createContext<{ naming: Naming; name: (n: Naming) => void; rename: (text: string) => void }>({
  naming: undefined,
  name: () => undefined,
  rename: () => undefined,
});

function NameField({ value, className, style }: { value: string; className?: string; style?: CSSProperties }) {
  const { rename, name } = useContext(Edit);
  const done = useRef(false);
  const finish = (text?: string) => {
    if (done.current) return;
    done.current = true;
    if (text !== undefined) rename(text.trim());
    name(undefined);
  };
  return (
    <input
      autoFocus
      aria-label="Name"
      maxLength={200}
      defaultValue={value}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(e.currentTarget.value);
        if (e.key === 'Escape') finish();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={clsx(
        'nodrag nopan pointer-events-auto absolute z-10 rounded-[4px] border-2 border-(--focus) bg-panel px-1.5 text-center font-semibold text-ink outline-none',
        className,
      )}
      style={style}
    />
  );
}

type BoxNode = Node<{ n: DiagramNode; style: StyleId; form: Diagram['form']; dim: boolean; editable: boolean }, 'box'>;
type LinkEdge = Edge<
  { e: DiagramEdge; d: Diagram; from: DiagramNode; to: DiagramNode; dim: boolean; lit: boolean; moving: boolean },
  'link'
>;
const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];

const Box = memo(({ data: { n, style, form, dim, editable }, selected }: NodeProps<BoxNode>) => {
  const { naming } = useContext(Edit);
  const shapes = useMemo(() => nodeShapes(n, style, form), [n, style, form]);
  const top = n.fields ? HEADER / 2 - 17 : form === 'icon' ? ICON[STYLES[style].icon].h + 4 : 6;
  return (
    <div
      className={clsx('relative rounded-[10px] transition-opacity', dim && 'opacity-20')}
      style={{
        width: n.width,
        height: n.height,
        boxShadow: selected ? '0 0 0 3px var(--focus)' : undefined,
      }}
    >
      {SIDES.map((p) => (
        <Handle
          key={p}
          id={p}
          type="source"
          position={p}
          isConnectable={editable}
          className={clsx(editable && 'joins')}
        />
      ))}
      <svg width={n.width} height={n.height} className="block overflow-visible">
        <Shapes of={shapes} />
      </svg>
      {naming?.kind === 'node' && naming.id === n.id && (
        <NameField
          value={n.title}
          className="left-1/2 h-7 -translate-x-1/2 text-[14px]"
          style={{ top, width: Math.max(150, n.width) }}
        />
      )}
    </div>
  );
});

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const Link = memo(({ id, source, target, data }: EdgeProps<LinkEdge>) => {
  const { naming, name } = useContext(Edit);
  const a = useInternalNode(source);
  const b = useInternalNode(target);
  if (!data || !a || !b) return null;
  const { e, d, from, to, dim, lit, moving } = data;
  const pa = a.internals.positionAbsolute;
  const pb = b.internals.positionAbsolute;
  // While a component is being dragged its laid-out route no longer applies.
  const moved = Math.abs(pa.x - from.x) + Math.abs(pa.y - from.y) + Math.abs(pb.x - to.x) + Math.abs(pb.y - to.y) > 1;
  const look = STYLES[d.style];
  const points = moved ? elbow(body({ ...from, ...pa }, d.form, look), body({ ...to, ...pb }, d.form, look)) : e.points;
  const at = !moved && e.labelAt ? e.labelAt : pointAlong(points, 0.5);
  const path = roundedPath(points);
  const color = lit ? 'var(--signal)' : linkColor(e, from, d.style);
  const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
  const editing = naming?.kind === 'link' && naming.id === id;
  return (
    <>
      <g opacity={dim ? 0.12 : 1}>
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={lit ? 3 : linkWidth}
          strokeDasharray={e.custom ? undefined : DASH[e.status]?.join(' ')}
        />
        <polygon
          points={arrowHead(points, lit ? 11 : 9)
            .map((p) => `${p.x},${p.y}`)
            .join(' ')}
          fill={color}
        />
        <path d={path} fill="none" stroke="transparent" strokeWidth={18} className="react-flow__edge-interaction" />
        {(moving || lit) && !dim && !calm() && (
          <circle r={lit ? 5 : 4} fill={color} stroke={look.paper} strokeWidth={1.5} className="pointer-events-none">
            <animateMotion dur={`${Math.max(1, length / 150)}s`} repeatCount="indefinite" path={path} />
          </circle>
        )}
      </g>
      {(e.label || editing) && !dim && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute"
            style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}
          >
            {editing ? (
              <NameField value={e.label ?? ''} className="-left-[80px] -top-3 h-6 w-[160px] text-[12px]" />
            ) : (
              <span
                className="pointer-events-auto block cursor-pointer whitespace-nowrap rounded-[4px] bg-paper px-1.5 text-[11.5px] leading-[18px]"
                style={{ color: lit ? 'var(--signal)' : 'var(--muted-ink)' }}
                onDoubleClick={() => name({ kind: 'link', id })}
              >
                {e.label!.length > 34 ? `${e.label!.slice(0, 33)}…` : e.label}
              </span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
const nodeTypes = { box: Box };
const edgeTypes = { link: Link };

interface Props {
  diagram: Diagram;
  /** Identifies the drawing. The view is fitted again only when this changes. */
  name: string;
  selected: Selection;
  hiddenLayers: Set<Layer>;
  moving: boolean;
  onSelect: (s: Selection) => void;
  /** Leave out for a drawing that can only be looked at. */
  change?: Change;
  /** Receives a function that gives the middle of what is on screen. */
  middle?: RefObject<(() => Point) | undefined>;
}

export function Canvas({ diagram: d, name: drawing, selected, hiddenLayers, moving, onSelect, change, middle }: Props) {
  const flow = useReactFlow();
  const editable = !!change;
  const node = selected?.kind === 'node' ? selected.id : undefined;
  const link = selected?.kind === 'link' ? selected.id : undefined;
  const [hover, setHover] = useState<string>();
  const [naming, setNaming] = useState<Naming>();
  const visible = useMemo(
    () => new Map(d.nodes.filter((n) => !hiddenLayers.has(layerOf(n))).map((n) => [n.id, n])),
    [d, hiddenLayers],
  );
  const near = useMemo(() => {
    if (!node || !visible.has(node)) return undefined;
    const s = new Set([node]);
    for (const e of d.edges) {
      if (e.from === node) s.add(e.to);
      if (e.to === node) s.add(e.from);
    }
    return s;
  }, [d, node, visible]);

  const [nodes, setNodes, onNodesChange] = useNodesState<BoxNode>([]);
  useEffect(() => {
    setNodes(
      [...visible.values()].map((n) => ({
        id: n.id,
        type: 'box',
        position: { x: n.x, y: n.y },
        data: { n, style: d.style, form: d.form, dim: !!near && !near.has(n.id), editable },
        selected: n.id === node,
        width: n.width,
        height: n.height,
        ariaLabel: `${n.title}, ${n.custom ? 'added by you' : `${n.type}, ${n.status === 'detected' ? 'found in code' : n.status}`}`,
      })),
    );
  }, [visible, near, node, d.style, d.form, editable, setNodes]);
  const edges = useMemo<LinkEdge[]>(
    () =>
      d.edges
        .filter((e) => visible.has(e.from) && visible.has(e.to))
        .map((e) => {
          const lit = e.id === link || e.id === hover || [e.from, e.to].some((x) => x === node || x === hover);
          return {
            id: e.id,
            type: 'link',
            source: e.from,
            target: e.to,
            data: {
              e,
              d,
              from: visible.get(e.from)!,
              to: visible.get(e.to)!,
              dim: !!near && !lit,
              lit,
              moving,
            },
          };
        }),
    [d, visible, near, node, link, hover, moving],
  );

  const frame = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setSize({ width: e!.contentRect.width, height: e!.contentRect.height }));
    o.observe(frame.current!);
    return () => o.disconnect();
  }, []);
  const page = useMemo(() => sheet(d), [d]);
  const latest = useRef(page);
  latest.current = page;
  const fit = useCallback(() => {
    const b = latest.current;
    if (!width || !height) return;
    const pad = 16;
    const zoom = Math.min((width - pad * 2) / b.width, (height - pad * 2) / b.height, 1.25);
    void flow.setViewport({
      zoom,
      x: (width - b.width * zoom) / 2 - b.x * zoom,
      y: (height - b.height * zoom) / 2 - b.y * zoom,
    });
  }, [flow, width, height]);
  // Fit new drawings and resized windows, but leave the view alone once someone has moved it.
  const key = `${drawing}|${d.style}|${d.form}`;
  const touched = useRef('');
  useEffect(() => {
    if (touched.current !== key) fit();
  }, [key, fit]);

  useEffect(() => {
    if (!middle) return;
    middle.current = () => {
      const { x, y, zoom } = flow.getViewport();
      return { x: (width / 2 - x) / zoom, y: (height / 2 - y) / zoom };
    };
  }, [middle, flow, width, height]);
  // Bring what was selected into view, but only if it is not already: a drawing that jumps on every click is tiring.
  useEffect(() => {
    const n = node && visible.get(node);
    if (!n || !width) return;
    const { x, y, zoom } = flow.getViewport();
    const right = width > PANEL * 2 ? width - PANEL : width;
    const box = { l: n.x * zoom + x, t: n.y * zoom + y, r: (n.x + n.width) * zoom + x, b: (n.y + n.height) * zoom + y };
    const dx = box.r > right - 12 ? right - 24 - box.r : box.l < 12 ? 24 - box.l : 0;
    const dy = box.b > height - 12 ? height - 24 - box.b : box.t < 12 ? 24 - box.t : 0;
    if (!dx && !dy) return;
    touched.current = key;
    void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: calm() ? 0 : 220 });
    // Only a new selection should move the view, not every redraw of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node]);

  const rename = (text: string) => {
    if (!change || !naming) return;
    const { kind, id } = naming;
    const original = {
      title: d.title,
      group: d.groups.find((g) => g.id === id)?.title,
      node: d.nodes.find((n) => n.id === id)?.title,
      link: d.edges.find((e) => e.id === id)?.label ?? '',
    }[kind];
    if (text === original) return;
    if (kind === 'title') change((e) => ({ ...e, title: text || undefined }));
    else if (kind === 'group') change((e) => ({ ...e, groups: { ...e.groups, [id]: { title: text } } }));
    else if (kind === 'link') change((e) => ({ ...e, edges: { ...e.edges, [id]: { ...e.edges[id], label: text } } }));
    else change((e) => ({ ...e, nodes: { ...e.nodes, [id]: { ...e.nodes[id], title: text || undefined } } }));
  };
  const look = STYLES[d.style];

  return (
    <Edit.Provider value={{ naming, name: (n) => change && setNaming(n), rename }}>
      <div
        ref={frame}
        className="h-full bg-paper"
        style={
          look.grid
            ? {
                backgroundImage: `linear-gradient(${look.grid} 1px, transparent 1px), linear-gradient(90deg, ${look.grid} 1px, transparent 1px)`,
                backgroundSize: '32px 32px',
              }
            : undefined
        }
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onNodeClick={(_, n) => onSelect({ kind: 'node', id: n.id })}
          onNodeDoubleClick={(_, n) => change && setNaming({ kind: 'node', id: n.id })}
          onEdgeClick={(_, e) => onSelect({ kind: 'link', id: e.id })}
          onEdgeDoubleClick={(_, e) => change && setNaming({ kind: 'link', id: e.id })}
          onNodeMouseEnter={(_, n) => setHover(n.id)}
          onNodeMouseLeave={() => setHover(undefined)}
          onEdgeMouseEnter={(_, e) => setHover(e.id)}
          onEdgeMouseLeave={() => setHover(undefined)}
          onPaneClick={() => onSelect(undefined)}
          onNodeDragStop={(_, n, dragged) => {
            const start = visible.get(n.id);
            if (!change || (start && Math.abs(start.x - n.position.x) + Math.abs(start.y - n.position.y) < 2)) return;
            const at = Object.fromEntries((dragged.length ? dragged : [n]).map((x) => [x.id, x.position]));
            change((e) =>
              d.form === 'icon'
                ? { ...e, iconPositions: { ...e.iconPositions, ...at } }
                : { ...e, positions: { ...e.positions, ...at } },
            );
          }}
          onConnect={({ source, target }) => {
            if (source === target || d.edges.some((e) => e.from === source && e.to === target)) return;
            const id = `custom:${crypto.randomUUID()}`;
            change?.((e) => ({ ...e, links: [...e.links, { id, from: source, to: target }] }));
            onSelect({ kind: 'link', id });
          }}
          onKeyDown={(e) => {
            if ((e.target as HTMLElement).tagName === 'INPUT') return;
            const focused = (e.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset.id;
            if (e.key === 'Enter' && focused) onSelect({ kind: 'node', id: focused });
            if (e.key === 'Escape') onSelect(undefined);
            const id = focused ?? node;
            if (e.key === 'F2' && change && (id || link)) {
              e.preventDefault();
              setNaming(id ? { kind: 'node', id } : { kind: 'link', id: link! });
            }
          }}
          onMoveStart={(e) => {
            if (e) touched.current = key;
          }}
          nodesDraggable={editable}
          nodesConnectable={editable}
          connectionMode={ConnectionMode.Loose}
          connectionLineStyle={{ stroke: 'var(--signal)', strokeWidth: 2.5 }}
          zoomOnDoubleClick={false}
          deleteKeyCode={null}
          minZoom={0.05}
          maxZoom={3}
          onlyRenderVisibleElements={d.nodes.length > 80}
          attributionPosition="bottom-right"
        >
          <ViewportPortal>
            <svg className="pointer-events-none absolute -z-10 overflow-visible" width={1} height={1}>
              {d.groups
                .filter((g) => [...visible.values()].some((n) => n.group === g.id))
                .map((g) => (
                  <g key={g.id} transform={`translate(${g.x} ${g.y})`}>
                    <Shapes of={groupShapes(g, groupColor(g, d), d.style).back} />
                  </g>
                ))}
            </svg>
            <svg className="pointer-events-none absolute overflow-visible" width={1} height={1}>
              {d.groups
                .filter((g) => [...visible.values()].some((n) => n.group === g.id))
                .map((g) => (
                  <g
                    key={g.id}
                    transform={`translate(${g.x} ${g.y})`}
                    className={clsx(editable && 'nopan pointer-events-auto cursor-text')}
                    onDoubleClick={() => change && setNaming({ kind: 'group', id: g.id })}
                  >
                    <Shapes of={groupShapes(g, groupColor(g, d), d.style).title} />
                  </g>
                ))}
              <g
                className={clsx(editable && 'nopan pointer-events-auto cursor-text')}
                onDoubleClick={() => change && setNaming({ kind: 'title', id: '' })}
              >
                <Drawn s={page.head[0]!} />
              </g>
              <Shapes of={[...page.head.slice(1), ...page.foot]} />
            </svg>
            {naming?.kind === 'title' && (
              <NameField
                value={d.title}
                className="h-11 w-[460px] text-[26px]"
                style={{ left: page.x + page.width / 2 - 230, top: page.y }}
              />
            )}
            {naming?.kind === 'group' &&
              d.groups
                .filter((g) => g.id === naming.id)
                .map((g) => (
                  <NameField
                    key={g.id}
                    value={g.title}
                    className="h-7 w-[180px] text-[13px]"
                    style={{ left: g.x + 8, top: g.y + 6 }}
                  />
                ))}
          </ViewportPortal>
          <Controls showInteractive={false} showFitView={false} position="bottom-left">
            <ControlButton onClick={fit} title="Fit to window" aria-label="Fit to window">
              <Maximize />
            </ControlButton>
          </Controls>
          {look.dark && !look.grid && <Background variant={BackgroundVariant.Lines} gap={GRID_GAP} color={GRID_LINE} />}
        </ReactFlow>
      </div>
    </Edit.Provider>
  );
}
