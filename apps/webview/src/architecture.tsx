import { ReactFlowProvider } from '@xyflow/react';
import clsx from 'clsx';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  VIEW_INFO,
  type Diagram,
  type ExportFormat,
  type NodeDetail,
  type Result,
  type ViewId,
  type ViewRequest,
} from '@archvision/shared';
import { layerColor } from '@archvision/visual-engine/draw';
import { call } from './host';
import { Canvas, LAYER_NAMES, type Layer } from './canvas';
import { Sequence } from './sequence';
import { useApp } from './store';
import { Button, Empty, fieldClass, Problem, Select, Source, Working } from './ui';

const GROUPS: { title: string; views: ViewId[] }[] = [
  { title: 'Structure', views: ['high-level', 'modules', 'low-level'] },
  { title: 'C4 model', views: ['c4-context', 'c4-container', 'c4-component'] },
  { title: 'Behaviour', views: ['sequence', 'auth-flow', 'api-flow'] },
  { title: 'Data and hosting', views: ['er', 'data-flow', 'deployment'] },
];

export function useExport() {
  const { act, notify, theme } = useApp();
  return useCallback(
    async (requests: ViewRequest[], format: ExportFormat, as = theme) => {
      const r = await act('export.diagram', { requests, format, theme: as });
      if (r?.files.length) notify({ text: `Saved ${r.files.join(', ')}`, file: r.files[0]! });
    },
    [act, notify, theme],
  );
}

export function DiagramStage({
  request,
  selected,
  onSelect,
  hiddenLayers = new Set(),
  resetToken = 0,
  onDiagram,
}: {
  request: ViewRequest;
  selected: string | undefined;
  onSelect: (id: string | undefined) => void;
  hiddenLayers?: Set<Layer>;
  resetToken?: number;
  onDiagram?: (d: Diagram | undefined) => void;
}) {
  const { act, theme, state, results } = useApp();
  const [d, setD] = useState<Diagram>();
  const [error, setError] = useState<string>();
  const key = JSON.stringify(request);
  const stamp = request.view === 'impact' ? results.impact?.createdAt : state?.[request.model ?? 'project']?.createdAt;
  const described = state?.[request.model ?? 'project']?.summary;
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current; // A slow reply must not replace the drawing that was asked for after it.
    try {
      const next = await call('view.get', JSON.parse(key) as ViewRequest);
      if (turn !== latest.current) return;
      setD(next);
      setError(undefined);
    } catch (e) {
      if (turn === latest.current) setError((e as Error).message);
    }
  }, [key]);
  useEffect(() => setD(undefined), [key]);
  useEffect(() => void load(), [load, stamp, described, resetToken]);
  useEffect(() => onDiagram?.(d), [d, onDiagram]);
  if (error)
    return (
      <div className="p-8">
        <Problem message={error} action={<Button onClick={() => void load()}>Try again</Button>} />
      </div>
    );
  if (!d)
    return (
      <div className="p-8">
        <Working label="Drawing" />
      </div>
    );
  if (d.empty)
    return (
      <div className="p-8">
        <Empty title="Nothing to draw here">{d.empty}</Empty>
      </div>
    );
  const open = (n: Diagram['nodes'][number]) =>
    n.evidence && void act('source.open', { file: n.evidence.file, line: n.evidence.line });
  return (
    <div className="flex h-full flex-col">
      {(d.omitted > 0 || d.omittedEdges > 0) && (
        <p className="border-b border-rule bg-side px-4 py-1.5 text-quiet">
          {d.omitted > 0 && `Showing the ${d.nodes.length} most connected parts; ${d.omitted} more are left out. `}
          {d.omittedEdges > 0 && `Showing the ${d.edges.length} strongest links; ${d.omittedEdges} more are left out. `}
          Open File structure and choose a module to see everything in it.
        </p>
      )}
      <div className="min-h-0 flex-1">
        {d.kind === 'sequence' ? (
          <Sequence diagram={d} theme={theme} onSelect={(n) => onSelect(n.id)} />
        ) : (
          <ReactFlowProvider>
            <Canvas
              diagram={d}
              selected={selected}
              hiddenLayers={hiddenLayers}
              onSelect={onSelect}
              onOpen={open}
              onMove={(positions) =>
                void act('view.saveLayout', { request, layout: { positions, hidden: [] } }).then(load)
              }
            />
          </ReactFlowProvider>
        )}
      </div>
    </div>
  );
}

const KIND: Record<string, string> = {
  imports: 'imports',
  calls: 'calls',
  handles: 'handled by',
  guards: 'guarded by',
  reads: 'reads',
  writes: 'writes',
  references: 'references',
  requests: 'requests',
  integrates: 'uses',
  hosts: 'hosts',
  uses: 'uses',
};

function Inspector({
  id,
  model,
  onClose,
  onSelect,
  onHide,
}: {
  id: string;
  model: 'project' | 'design';
  onClose: () => void;
  onSelect: (id: string) => void;
  onHide?: () => void;
}) {
  const { act } = useApp();
  const [detail, setDetail] = useState<NodeDetail>();
  useEffect(() => {
    let live = true;
    setDetail(undefined);
    void act('node.get', { model, id }).then((d) => live && setDetail(d));
    return () => {
      live = false;
    };
  }, [id, model, act]);
  const n = detail?.node;
  const list = (title: string, items: NodeDetail['incoming'], end: 'from' | 'to') =>
    items.length > 0 && (
      <section>
        <h3 className="mb-1.5 font-semibold">
          {title} ({items.length})
        </h3>
        <ul className="space-y-1.5">
          {items.map(({ edge, name }) => (
            <li key={edge.id}>
              <button type="button" className="text-left hover:underline" onClick={() => onSelect(edge[end])}>
                <span className="text-quiet">
                  {edge.label && ['defines', 'registers', 'renders'].includes(edge.label)
                    ? edge.label
                    : KIND[edge.kind]}{' '}
                </span>
                <span className="break-all">{name}</span>
                {edge.status !== 'detected' && (
                  <span className="text-quiet">
                    {' '}
                    ({edge.status}, {Math.round(edge.confidence * 100)}%)
                  </span>
                )}
              </button>
              {edge.evidence[0] && (
                <div className="pl-3 text-[12.5px]">
                  <Source at={edge.evidence[0]} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <aside
      aria-label="Selected component"
      className="w-[310px] shrink-0 overflow-auto border-l border-rule bg-side p-4 max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:right-0 max-[900px]:z-20"
    >
      <div className="mb-4 flex items-start justify-between gap-2">
        <h2 className="break-all text-[16px] font-semibold">{n?.name ?? 'Loading'}</h2>
        <Button small kind="quiet" onClick={onClose} aria-label="Close details">
          <X size={15} />
        </Button>
      </div>
      {n && detail && (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <p className="text-quiet">
              {n.type[0]!.toUpperCase() + n.type.slice(1)},{' '}
              {n.status === 'detected'
                ? 'found in code'
                : n.status === 'inferred'
                  ? `inferred (${Math.round(n.confidence * 100)}% confidence)`
                  : 'recommended'}
            </p>
            {n.description && <p>{n.description}</p>}
            {n.technology && <p className="text-quiet">{n.technology}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              {n.evidence[0] && (
                <Button onClick={() => act('source.open', { file: n.evidence[0]!.file, line: n.evidence[0]!.line })}>
                  <ArrowUpRight size={15} aria-hidden /> Open source
                </Button>
              )}
              {onHide && <Button onClick={onHide}>Hide from diagram</Button>}
            </div>
            {n.evidence.slice(0, 4).map((e, i) => (
              <Source key={i} at={e} showText />
            ))}
          </div>
          {n.guards && (
            <p>
              <span className="font-semibold">Middleware: </span>
              {n.guards.join(', ') || 'none found'}
            </p>
          )}
          {n.exports && n.exports.length > 0 && (
            <p className="break-words">
              <span className="font-semibold">Exports: </span>
              {n.exports.slice(0, 20).join(', ')}
            </p>
          )}
          {list('Depends on', detail.outgoing, 'to')}
          {list('Used by', detail.incoming, 'from')}
          {!detail.outgoing.length && !detail.incoming.length && (
            <p className="text-quiet">No relationships were found for this component.</p>
          )}
        </div>
      )}
    </aside>
  );
}

function SearchBox({
  model,
  onPick,
}: {
  model: 'project' | 'design';
  onPick: (r: Result<'node.search'>[number]) => void;
}) {
  const { act } = useApp();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Result<'node.search'>>([]);
  useEffect(() => {
    if (!q.trim()) return setHits([]);
    let live = true;
    const t = setTimeout(() => void act('node.search', { model, query: q }).then((r) => live && setHits(r ?? [])), 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, model, act]);
  const pick = (h: (typeof hits)[number]) => {
    setQ('');
    onPick(h);
  };
  return (
    <div className="relative w-[220px]">
      <Search size={14} className="absolute left-2.5 top-2.5 text-quiet" aria-hidden />
      <input
        className={clsx(fieldClass, 'h-8 pl-8')}
        placeholder="Find a component"
        aria-label="Find a component"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void act('node.search', { model, query: q }).then((r) => r?.[0] && pick(r[0]));
          if (e.key === 'Escape') setQ('');
        }}
      />
      {q.trim() && (
        <ul className="absolute right-0 top-9 z-30 max-h-80 w-[320px] overflow-auto rounded-[3px] border border-rule bg-frame py-1 shadow-lg">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-hover" onClick={() => pick(h)}>
                <span className="block truncate">{h.name}</span>
                <span className="block truncate text-[12px] text-quiet">
                  {h.type}
                  {h.file ? ` in ${h.file}` : ''}
                </span>
              </button>
            </li>
          ))}
          {!hits.length && <li className="px-3 py-1.5 text-quiet">No component matches.</li>}
        </ul>
      )}
    </div>
  );
}

export function Architecture() {
  const { state, view, go, act, notify, runToken } = useApp();
  const [selected, setSelected] = useState<string>();
  const [wanted, setWanted] = useState<string>();
  const [hidden, setHidden] = useState<Set<Layer>>(new Set());
  const [reset, setReset] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [shown, setShown] = useState<{ d?: Diagram }>({});
  const save = useExport();
  const model = view.model ?? 'project';
  const summary = state?.[model];
  const asked = useRef(0);
  // Commands may arrive before anything was analyzed.
  useEffect(() => {
    if (runToken > asked.current && state && !state.project && state.workspace && !state.busy)
      void act('project.analyze', {});
    asked.current = runToken;
  }, [runToken, state, act]);
  const onDiagram = useCallback((d: Diagram | undefined) => setShown(d ? { d } : {}), []);
  const show = useCallback(
    (v: Partial<ViewRequest>) => {
      setSelected(undefined);
      setWanted(undefined);
      go('architecture', { view: view.view, model, ...v });
    },
    [go, model, view.view],
  );
  // Whether a search result is in this drawing is only known once the drawing has arrived.
  useEffect(() => {
    if (!wanted || !shown.d) return;
    setWanted(undefined);
    if (shown.d.nodes.some((n) => n.id === wanted)) return setSelected(wanted);
    void act('node.get', { model, id: wanted }).then((r) => {
      if (!r) return;
      if (r.node.type === 'endpoint') show({ view: 'api-flow', workflow: wanted });
      else if (r.node.type === 'entity') show({ view: 'er' });
      else if (r.node.id.startsWith('file:') && r.node.parent) show({ view: 'low-level', focus: r.node.parent });
      setSelected(wanted);
    });
  }, [wanted, shown, act, model, show]);
  if (!summary)
    return (
      <div className="p-8">
        {state?.busy ? (
          <Working label={state.busy.label} />
        ) : (
          <Empty
            title="No architecture yet"
            action={
              <Button kind="primary" disabled={!state?.workspace} onClick={() => act('project.analyze', {})}>
                Analyze project
              </Button>
            }
          >
            Diagrams are drawn from your source code, so the project has to be analyzed first.
          </Empty>
        )}
      </div>
    );
  const flows = view.view === 'auth-flow' ? summary.workflows.filter((w) => w.auth) : summary.workflows;
  const layers = [...new Set(shown.d?.nodes.map((n) => layerColor(n.type)))];
  return (
    <div className="flex h-full min-w-0">
      <nav
        aria-label="Diagrams"
        className="w-[196px] shrink-0 overflow-auto border-r border-rule bg-side py-3 max-[1000px]:hidden"
      >
        {state?.design && state.project && (
          <div className="mb-3 px-3">
            <Select
              aria-label="Which architecture"
              className="w-full"
              value={model}
              onChange={(e) => show({ model: e.target.value as 'project' | 'design' })}
            >
              <option value="project">This project</option>
              <option value="design">Design: {state.design.name}</option>
            </Select>
          </div>
        )}
        {GROUPS.map((g) => (
          <div key={g.title} className="mb-4">
            <h2 className="px-4 pb-1 text-[12.5px] text-quiet">{g.title}</h2>
            {g.views.map((v) => (
              <button
                key={v}
                type="button"
                title={VIEW_INFO[v].hint}
                aria-current={v === view.view ? 'page' : undefined}
                onClick={() => show({ view: v })}
                className={clsx(
                  'block w-full px-4 py-1 text-left',
                  v === view.view ? 'bg-active text-active-text' : 'hover:bg-hover',
                )}
              >
                {VIEW_INFO[v].title}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-rule px-3 py-2">
          <Select
            aria-label="Diagram"
            className="hidden max-[1000px]:block"
            value={view.view}
            onChange={(e) => show({ view: e.target.value as ViewId })}
          >
            {GROUPS.flatMap((g) => g.views).map((v) => (
              <option key={v} value={v}>
                {VIEW_INFO[v].title}
              </option>
            ))}
          </Select>
          {['sequence', 'auth-flow', 'api-flow'].includes(view.view) && flows.length > 0 && (
            <Select
              aria-label="Request"
              className="max-w-[280px]"
              value={view.workflow ?? ''}
              onChange={(e) => show(e.target.value ? { workflow: e.target.value } : {})}
            >
              <option value="">
                {view.view === 'api-flow'
                  ? 'All endpoints'
                  : view.view === 'auth-flow'
                    ? 'Sign-in request'
                    : 'Longest request'}
              </option>
              {flows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          )}
          {view.view === 'low-level' && summary.modules.length > 0 && (
            <Select
              aria-label="Module"
              className="max-w-[260px]"
              value={view.focus ?? ''}
              onChange={(e) => show(e.target.value ? { focus: e.target.value } : {})}
            >
              <option value="">All modules</option>
              {summary.modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          )}
          {shown.d?.kind === 'graph' &&
            layers.length > 1 &&
            layers.map((l) => {
              const off = hidden.has(l);
              return (
                <button
                  key={l}
                  type="button"
                  aria-pressed={!off}
                  title={`${off ? 'Show' : 'Hide'} ${LAYER_NAMES[l]}`}
                  className={clsx(
                    'flex h-7 items-center gap-1.5 rounded-[3px] px-1.5 hover:bg-hover',
                    off && 'text-quiet line-through',
                  )}
                  onClick={() =>
                    setHidden((s) => {
                      const x = new Set(s);
                      if (off) x.delete(l);
                      else x.add(l);
                      return x;
                    })
                  }
                >
                  <span
                    className="size-2.5"
                    style={{ background: off ? 'transparent' : `var(--${l})`, border: `1.5px solid var(--${l})` }}
                  />
                  {LAYER_NAMES[l]}
                </button>
              );
            })}
          <span className="flex-1" />
          {shown.d?.kind === 'graph' && !shown.d.empty && (
            <Button
              kind="quiet"
              onClick={() =>
                void act('view.saveLayout', { request: view, layout: { positions: {}, hidden: [] } }).then(() =>
                  setReset((n) => n + 1),
                )
              }
            >
              Reset layout
            </Button>
          )}
          <SearchBox model={model} onPick={(h) => setWanted(h.id)} />
          <Select
            aria-label="Export this diagram"
            className="w-[96px]"
            value=""
            disabled={exporting || !shown.d || !!shown.d.empty}
            onChange={(e) => {
              const f = e.target.value;
              setExporting(true);
              const job =
                f === 'copy'
                  ? act('view.mermaid', view).then(async (r) => {
                      if (!r) return;
                      await navigator.clipboard.writeText(r.text);
                      notify({ text: 'Copied the Mermaid source.' });
                    })
                  : save([view], f as ExportFormat);
              void job.catch((x: Error) => notify({ text: x.message, error: true })).finally(() => setExporting(false));
            }}
          >
            <option value="">{exporting ? 'Exporting' : 'Export'}</option>
            <option value="png">PNG image</option>
            <option value="svg">SVG image</option>
            <option value="pdf">PDF</option>
            <option value="pptx">PowerPoint slide</option>
            {shown.d?.kind === 'sequence' && <option value="gif">Animated GIF</option>}
            <option value="mermaid">Mermaid file</option>
            <option value="copy">Copy Mermaid source</option>
          </Select>
        </div>
        <div className="min-h-0 flex-1 bg-paper">
          <DiagramStage
            request={view}
            selected={selected}
            onSelect={setSelected}
            hiddenLayers={hidden}
            resetToken={reset}
            onDiagram={onDiagram}
          />
        </div>
      </div>
      {selected && selected !== 'system' && (
        <Inspector
          key={selected}
          id={selected}
          model={model}
          onClose={() => setSelected(undefined)}
          onSelect={setSelected}
          {...(shown.d?.kind === 'graph' && shown.d.nodes.some((n) => n.id === selected)
            ? {
                onHide: () =>
                  void act('view.saveLayout', { request: view, layout: { positions: {}, hidden: [selected] } }).then(
                    () => {
                      setSelected(undefined);
                      setReset((n) => n + 1);
                    },
                  ),
              }
            : {})}
        />
      )}
    </div>
  );
}
