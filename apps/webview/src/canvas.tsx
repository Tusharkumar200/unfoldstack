import {
  BaseEdge,
  ControlButton,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Panel,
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
import '@xyflow/react/dist/style.css';
import clsx from 'clsx';
import { Maximize } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Diagram, DiagramEdge, DiagramNode, NodeType } from '@archvision/shared';
import {
  DASH,
  elbow,
  HEADER,
  layerColor,
  pointAlong,
  roundedPath,
  ROW,
  shownFields,
} from '@archvision/visual-engine/draw';

export type Layer = ReturnType<typeof layerColor>;
export const LAYER_NAMES: Record<Layer, string> = {
  ui: 'Interface',
  api: 'API',
  logic: 'Logic',
  data: 'Data',
  external: 'External',
  people: 'People',
};
const colorVar = (t: NodeType) => `var(--${layerColor(t)})`;
const borderStyle = { detected: 'solid', inferred: 'dashed', recommended: 'dotted' } as const;

type BoxNode = Node<{ n: DiagramNode; dim: boolean }, 'box'>;
type LinkEdge = Edge<{ e: DiagramEdge; from: DiagramNode; to: DiagramNode; dim: boolean; lit: boolean }, 'link'>;

const Box = memo(({ data: { n, dim }, selected }: NodeProps<BoxNode>) => {
  const color = colorVar(n.type);
  const actor = n.type === 'actor';
  return (
    <div
      className={clsx(
        'relative box-border bg-panel text-ink transition-opacity',
        dim && 'opacity-25',
        n.fields ? 'overflow-hidden' : 'flex flex-col justify-center px-4',
        actor && 'items-center',
      )}
      style={{
        width: n.width,
        height: n.height,
        borderRadius: actor ? 27 : 4,
        border: `${n.emphasis === 'changed' ? 2.5 : 1.4}px ${borderStyle[n.status]} ${n.emphasis === 'changed' ? 'var(--signal)' : n.emphasis === 'indirect' ? 'var(--line)' : color}`,
        boxShadow: selected ? '0 0 0 3px color-mix(in srgb, var(--focus) 55%, transparent)' : undefined,
      }}
    >
      <Handle type="target" position={Position.Top} />
      <Handle type="source" position={Position.Bottom} />
      {n.fields ? (
        <>
          <div
            className="flex items-center border-b border-group-line px-3.5 text-[14px] font-semibold"
            style={{ color, height: HEADER - 6 }}
          >
            <span className="truncate">{n.title}</span>
          </div>
          <div className="pt-1">
            {shownFields(n).map((f) => (
              <div key={f.name} className="flex items-center gap-2 px-3.5 text-[12px]" style={{ height: ROW }}>
                <span className="w-4 shrink-0 text-[10px] font-semibold" style={{ color }}>
                  {f.key}
                </span>
                <span
                  className={clsx('min-w-0 flex-1 truncate', f.required && 'font-semibold')}
                  title={f.required ? `${f.name} (required)` : f.name}
                >
                  {f.name}
                </span>
                <span className="max-w-[55%] truncate text-muted-ink">{f.type}</span>
              </div>
            ))}
            {n.fields.length > shownFields(n).length && (
              <div className="pl-[38px] text-[11.5px] text-muted-ink">
                {n.fields.length - shownFields(n).length} more
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {!actor && <span className="absolute left-0 top-3 bottom-3 w-[3px]" style={{ background: color }} />}
          <span className="max-w-full truncate text-[14px] font-semibold leading-[18px]" title={n.title}>
            {n.title}
          </span>
          {n.subtitle && (
            <span className="max-w-full truncate text-[11.5px] leading-[16px] text-muted-ink" title={n.subtitle}>
              {n.subtitle}
            </span>
          )}
        </>
      )}
    </div>
  );
});

const Link = memo(({ id, source, target, data, markerEnd }: EdgeProps<LinkEdge>) => {
  const a = useInternalNode(source);
  const b = useInternalNode(target);
  if (!data || !a || !b) return null;
  const { e, from, to, dim, lit } = data;
  const pa = a.internals.positionAbsolute;
  const pb = b.internals.positionAbsolute;
  // While a node is being dragged its laid-out route no longer applies.
  const moved = Math.abs(pa.x - from.x) + Math.abs(pa.y - from.y) + Math.abs(pb.x - to.x) + Math.abs(pb.y - to.y) > 1;
  const points = moved ? elbow({ ...from, ...pa }, { ...to, ...pb }) : e.points;
  const at = !moved && e.labelAt ? e.labelAt : pointAlong(points, 0.5);
  const dash = DASH[e.status]?.join(' ');
  return (
    <>
      <BaseEdge
        id={id}
        path={roundedPath(points)}
        {...(markerEnd ? { markerEnd } : {})}
        style={{
          stroke: lit ? 'var(--signal)' : 'var(--line)',
          strokeWidth: lit ? 2 : 1.4,
          strokeDasharray: dash,
          opacity: dim ? 0.15 : 1,
        }}
      />
      {e.label && !dim && (
        <EdgeLabelRenderer>
          <span
            className="nodrag nopan pointer-events-none absolute whitespace-nowrap rounded-[2px] bg-paper px-1 text-[11px] leading-[16px]"
            style={{
              transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)`,
              color: lit ? 'var(--signal)' : 'var(--muted-ink)',
            }}
          >
            {e.label.length > 34 ? `${e.label.slice(0, 33)}…` : e.label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
const nodeTypes = { box: Box };
const edgeTypes = { link: Link };

/** The sheet's title block: what this is, which revision it shows, how to read its lines. */
export const TitleBlock = ({ d }: { d: Diagram }) => (
  <div className="flex w-[430px] border border-line bg-panel text-[11.5px] text-muted-ink">
    <div className="min-w-0 flex-1">
      <div className="border-b border-line px-3 py-1.5">
        <p className="truncate text-[13px] font-semibold text-ink">{d.project}</p>
        <p className="truncate">{d.title}</p>
      </div>
      <p className="flex gap-6 px-3 py-1">
        <span>Revision {d.revision}</span>
        <span>{d.filesScanned} files read</span>
      </p>
    </div>
    <ul className="border-l border-line px-3 py-1.5 leading-[20px]">
      {(
        [
          ['solid', 'Found in code'],
          ['dashed', 'Inferred'],
          ['dotted', 'Recommended'],
        ] as const
      ).map(([s, t]) => (
        <li key={s} className="flex items-center gap-2.5">
          <span className="w-8 border-t-2 border-line" style={{ borderTopStyle: s }} />
          {t}
        </li>
      ))}
    </ul>
  </div>
);

interface Props {
  diagram: Diagram;
  selected: string | undefined;
  hiddenLayers: Set<Layer>;
  onSelect: (id: string | undefined) => void;
  onOpen: (n: DiagramNode) => void;
  /** Called with the new positions of the nodes that were moved. */
  onMove: (p: Record<string, { x: number; y: number }>) => void;
}

export function Canvas({ diagram: d, selected, hiddenLayers, onSelect, onOpen, onMove }: Props) {
  const flow = useReactFlow();
  const visible = useMemo(
    () => new Map(d.nodes.filter((n) => !hiddenLayers.has(layerColor(n.type))).map((n) => [n.id, n])),
    [d, hiddenLayers],
  );
  const near = useMemo(() => {
    if (!selected || !visible.has(selected)) return undefined;
    const s = new Set([selected]);
    for (const e of d.edges) {
      if (e.from === selected) s.add(e.to);
      if (e.to === selected) s.add(e.from);
    }
    return s;
  }, [d, selected, visible]);
  const [nodes, setNodes, onNodesChange] = useNodesState<BoxNode>([]);
  useEffect(() => {
    setNodes(
      [...visible.values()].map((n) => ({
        id: n.id,
        type: 'box',
        position: { x: n.x, y: n.y },
        data: { n, dim: !!near && !near.has(n.id) },
        selected: n.id === selected,
        width: n.width,
        height: n.height,
        ariaLabel: `${n.title}, ${n.type}, ${n.status === 'detected' ? 'found in code' : n.status}`,
      })),
    );
  }, [visible, near, selected, setNodes]);
  const edges = useMemo<LinkEdge[]>(
    () =>
      d.edges
        .filter((e) => visible.has(e.from) && visible.has(e.to))
        .map((e) => {
          const lit = !!selected && (e.from === selected || e.to === selected);
          return {
            id: e.id,
            type: 'link',
            source: e.from,
            target: e.to,
            data: { e, from: visible.get(e.from)!, to: visible.get(e.to)!, dim: !!near && !lit, lit },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 15,
              height: 15,
              color: lit ? 'var(--signal)' : 'var(--line)',
            },
          };
        }),
    [d, visible, near, selected],
  );
  const frame = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setSize({ width: e!.contentRect.width, height: e!.contentRect.height }));
    o.observe(frame.current!);
    return () => o.disconnect();
  }, []);
  const block = width > 700 ? 84 : 0; // Kept clear for the title block.
  const bounds = useRef(d);
  bounds.current = d;
  const fit = useCallback(() => {
    const b = bounds.current;
    if (!width || !height) return;
    const pad = 28;
    const zoom = Math.min((width - pad * 2) / b.width, (height - pad * 2 - block) / b.height, 1.1);
    void flow.setViewport({
      zoom,
      x: (width - b.width * zoom) / 2 - b.x * zoom,
      y: (height - block - b.height * zoom) / 2 - b.y * zoom,
    });
  }, [flow, width, height, block]);
  // Fit new drawings and resized windows, but leave the view alone once someone has moved it.
  const key = `${d.view}|${d.title}|${d.project}|${d.nodes.length}`;
  const touched = useRef('');
  useEffect(() => {
    if (touched.current !== key) fit();
  }, [key, fit]);

  return (
    <div ref={frame} className="h-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, n) => onSelect(n.id)}
        onNodeDoubleClick={(_, n) => onOpen(n.data.n)}
        onPaneClick={() => onSelect(undefined)}
        onNodeDragStop={(_, n, dragged) => {
          const start = visible.get(n.id);
          if (start && Math.abs(start.x - n.position.x) + Math.abs(start.y - n.position.y) < 2) return;
          onMove(Object.fromEntries((dragged.length ? dragged : [n]).map((x) => [x.id, x.position])));
        }}
        onKeyDown={(e) => {
          const focused = (e.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset.id;
          if (e.key === 'Enter' && focused) onSelect(focused);
          if (e.key === 'Escape') onSelect(undefined);
        }}
        onMoveStart={(e) => {
          if (e) touched.current = key;
        }}
        nodesConnectable={false}
        deleteKeyCode={null}
        minZoom={0.05}
        maxZoom={2.5}
        onlyRenderVisibleElements={d.nodes.length > 80}
        attributionPosition="top-right"
      >
        <ViewportPortal>
          {d.groups
            .filter((g) => [...visible.values()].some((n) => n.group === g.id))
            .map((g) => (
              <div
                key={g.id}
                className="pointer-events-none absolute -z-10 rounded-[3px] border border-group-line bg-group"
                style={{ transform: `translate(${g.x}px, ${g.y}px)`, width: g.width, height: g.height }}
              ></div>
            ))}
          {d.groups
            .filter((g) => [...visible.values()].some((n) => n.group === g.id))
            .map((g) => (
              <span
                key={g.id}
                className="pointer-events-none absolute truncate bg-group px-1 text-[12.5px] font-semibold text-muted-ink"
                style={{ transform: `translate(${g.x + 10}px, ${g.y + 10}px)`, maxWidth: g.width - 20 }}
              >
                {g.title}
              </span>
            ))}
        </ViewportPortal>
        <Controls showInteractive={false} showFitView={false} position="bottom-left">
          <ControlButton onClick={fit} title="Fit to window" aria-label="Fit to window">
            <Maximize />
          </ControlButton>
        </Controls>
        {block > 0 && (
          <Panel position="bottom-right">
            <TitleBlock d={d} />
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
