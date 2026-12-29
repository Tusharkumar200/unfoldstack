import { ReactFlowProvider } from '@xyflow/react';
import clsx from 'clsx';
import { ArrowUpRight, Maximize2, Minimize2, Play, Redo2, Search, Square, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  NO_EDITS,
  VIEW_INFO,
  type Diagram,
  type ExportFormat,
  type NodeDetail,
  type Point,
  type Result,
  type StyleId,
  type SymbolId,
  type ViewId,
  type ViewRequest,
} from '@unfoldstack/shared';
import { layerOf, STYLES, SYMBOLS, type Layer } from '@unfoldstack/visual-engine/draw';
import { Canvas, LAYER_NAMES, sheetColors, type Selection } from './canvas';
import { useDiagram, type Change, type DiagramHandle } from './diagram';
import { SymbolTile } from './drawn';
import { AddPicker, Appearance, LinkPanel, panelClass, removeLink, removeNode, StylePicker } from './editor';
import { Sequence } from './sequence';
import { useApp } from './store';
import { Button, Empty, fieldClass, Problem, Select, Source, Working } from './ui';

/** The symbol and colour that stand for each diagram in menus. */
const VIEW_SYMBOL: Record<ViewId, [SymbolId, Layer]> = {
  'high-level': ['browser', 'ui'],
  modules: ['folder', 'logic'],
  'low-level': ['file', 'logic'],
  'c4-context': ['users', 'people'],
  'c4-container': ['container', 'external'],
  'c4-component': ['component', 'ui'],
  sequence: ['pipeline', 'api'],
  'auth-flow': ['lock', 'api'],
  'api-flow': ['api', 'api'],
  er: ['table', 'data'],
  'data-flow': ['database', 'data'],
  deployment: ['server', 'external'],
  impact: ['chart', 'external'],
};
const GROUPS: { title: string; views: ViewId[] }[] = [
  { title: 'Structure', views: ['high-level', 'modules', 'low-level'] },
  { title: 'C4 model', views: ['c4-context', 'c4-container', 'c4-component'] },
  { title: 'Behaviour', views: ['sequence', 'auth-flow', 'api-flow'] },
  { title: 'Data and hosting', views: ['er', 'data-flow', 'deployment'] },
];

export function useExport() {
  const { act, notify, style } = useApp();
  return useCallback(
    async (requests: ViewRequest[], format: ExportFormat, as: StyleId = style) => {
      const r = await act('export.diagram', { requests, format, style: as });
      if (r?.files.length) notify({ text: `Saved ${r.files.join(', ')}`, file: r.files[0]! });
    },
    [act, notify, style],
  );
}

/** Says nothing at first, because most drawings arrive before anyone could read it. */
function Drawing() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(t);
  }, []);
  return <div className="p-8">{late && <Working label="Drawing" />}</div>;
}

export function DiagramStage({
  view: { d, error, reload },
  name,
  selected,
  onSelect,
  hiddenLayers = new Set(),
  moving = false,
  change,
  middle,
}: {
  view: DiagramHandle;
  name: string;
  selected: Selection;
  onSelect: (s: Selection) => void;
  hiddenLayers?: Set<Layer>;
  moving?: boolean;
  /** Leave out for a drawing that can only be looked at. */
  change?: Change;
  middle?: RefObject<(() => Point) | undefined>;
}) {
  if (error)
    return (
      <div className="p-8">
        <Problem message={error} action={<Button onClick={reload}>Try again</Button>} />
      </div>
    );
  if (!d) return <Drawing />;
  if (d.empty)
    return (
      <div className="p-8">
        <Empty title="Nothing to draw here">{d.empty}</Empty>
      </div>
    );
  return (
    <div className="flex h-full flex-col" style={sheetColors(d.style)}>
      {(d.omitted > 0 || d.omittedEdges > 0) && (
        <p className="border-b border-rule bg-side px-4 py-1.5 text-quiet">
          {d.omitted > 0 && `Showing the ${d.nodes.length} most connected parts; ${d.omitted} more are left out. `}
          {d.omittedEdges > 0 && `Showing the ${d.edges.length} strongest links; ${d.omittedEdges} more are left out. `}
          Open File structure and choose a module to see everything in it.
        </p>
      )}
      <div className="min-h-0 flex-1">
        {d.kind === 'sequence' ? (
          <Sequence diagram={d} onSelect={onSelect} />
        ) : (
          <ReactFlowProvider>
            <Canvas
              diagram={d}
              name={name}
              selected={selected}
              hiddenLayers={hiddenLayers}
              moving={moving}
              onSelect={onSelect}
              {...(change ? { change } : {})}
              {...(middle ? { middle } : {})}
            />
          </ReactFlowProvider>
        )}
      </div>
    </div>
  );
}

/** A diagram inside another screen, for looking only. */
export function DiagramPreview({ request, style }: { request: ViewRequest; style?: StyleId }) {
  const view = useDiagram(request, style ? { style } : {});
  const [selected, setSelected] = useState<Selection>();
  return <DiagramStage view={view} name={JSON.stringify(request)} selected={selected} onSelect={setSelected} />;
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
  fresh = false,
  id,
  model,
  d,
  change,
  onClose,
  onSelect,
}: {
  fresh?: boolean | undefined;
  id: string;
  model: 'project' | 'design';
  d: Diagram | undefined;
  change: Change;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const { act } = useApp();
  const [detail, setDetail] = useState<NodeDetail>();
  const drawn = d?.nodes.find((x) => x.id === id);
  // These exist only in the drawing, so the analysis has nothing to say about them.
  const inModel = id !== 'system' && !id.startsWith('custom:');
  useEffect(() => {
    if (!inModel) return;
    let live = true;
    void act('node.get', { model, id }).then((x) => live && setDetail(x));
    return () => {
      live = false;
    };
  }, [id, inModel, model, act]);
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
    <aside aria-label="Selected component" className={panelClass}>
      <div className="mb-4 flex items-start justify-between gap-2">
        <h2 className="break-all text-[16px] font-semibold">{drawn?.title ?? n?.name ?? ''}</h2>
        <Button small kind="quiet" onClick={onClose} aria-label="Close details">
          <X size={15} />
        </Button>
      </div>
      {drawn && d && <Appearance fresh={fresh} n={drawn} d={d} change={change} onGone={onClose} />}
      {drawn?.custom && <p className="mt-4 text-quiet">Added by you. It was not found in the code.</p>}
      {n && detail && (
        <div className="space-y-5 pt-4">
          <div className="space-y-1.5">
            <p className="text-quiet">
              {n.type[0]!.toUpperCase() + n.type.slice(1)},{' '}
              {n.status === 'detected'
                ? 'found in code'
                : n.status === 'inferred'
                  ? `inferred (${Math.round(n.confidence * 100)}% confidence)`
                  : 'recommended'}
            </p>
            {drawn && drawn.title !== n.name && <p className="break-all">Named {n.name} in the project.</p>}
            {n.description && <p>{n.description}</p>}
            {n.technology && <p className="text-quiet">{n.technology}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              {n.evidence[0] && (
                <Button onClick={() => act('source.open', { file: n.evidence[0]!.file, line: n.evidence[0]!.line })}>
                  <ArrowUpRight size={15} aria-hidden /> Open source
                </Button>
              )}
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
  const [selected, setSelected] = useState<Selection>();
  const [wanted, setWanted] = useState<string>();
  const [hidden, setHidden] = useState<Set<Layer>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [wide, setWide] = useState(false);
  const middle = useRef<() => Point>(undefined);
  const save = useExport();
  const model = view.model ?? 'project';
  const summary = state?.[model];
  const drawing = useDiagram(view, { enabled: !!summary });
  const { d, change, undo, redo } = drawing;
  const asked = useRef(0);
  // Commands may arrive before anything was analyzed.
  useEffect(() => {
    if (runToken > asked.current && state && !state.project && state.workspace && !state.busy)
      void act('project.analyze', {});
    asked.current = runToken;
  }, [runToken, state, act]);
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
    if (!wanted || !d) return;
    setWanted(undefined);
    if (d.nodes.some((n) => n.id === wanted)) return setSelected({ kind: 'node', id: wanted });
    void act('node.get', { model, id: wanted }).then((r) => {
      if (!r) return;
      if (r.node.type === 'endpoint') show({ view: 'api-flow', workflow: wanted });
      else if (r.node.type === 'entity') show({ view: 'er' });
      else if (r.node.id.startsWith('file:') && r.node.parent) show({ view: 'low-level', focus: r.node.parent });
      setSelected({ kind: 'node', id: wanted });
    });
  }, [wanted, d, act, model, show]);
  const remove = useCallback(() => {
    if (!selected) return;
    if (selected.kind === 'link') change((e) => removeLink(e, selected.id));
    else if (d?.kind === 'graph') change((e) => removeNode(e, selected.id));
    setSelected(undefined);
  }, [selected, change, d]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, select, textarea, dialog')) return;
      const command = e.ctrlKey || e.metaKey;
      const act =
        command && e.key.toLowerCase() === 'z'
          ? e.shiftKey
            ? redo
            : undo
          : command && e.key.toLowerCase() === 'y'
            ? redo
            : e.key === 'Delete' && selected
              ? remove
              : undefined;
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [undo, redo, remove, selected]);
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
  const layers = [...new Set(d?.nodes.map(layerOf))];
  const editable = !!d && !d.empty;
  const add = (symbol: SymbolId) => {
    const at = middle.current?.();
    if (!d || !at) return;
    const id = `custom:${crypto.randomUUID()}`;
    const place = { [id]: { x: Math.round(at.x - 60), y: Math.round(at.y - 40) } };
    change((e) => ({
      ...e,
      added: [...e.added, { id, symbol, title: SYMBOLS[symbol].name }],
      ...(d.form === 'icon'
        ? { iconPositions: { ...e.iconPositions, ...place } }
        : { positions: { ...e.positions, ...place } }),
    }));
    setSelected({ kind: 'node', id, fresh: true });
  };
  return (
    <div className={clsx('flex h-full min-w-0', wide && 'fixed inset-0 z-30 bg-frame')}>
      <nav
        aria-label="Diagrams"
        className={clsx(
          'w-[206px] shrink-0 overflow-auto border-r border-rule bg-side py-3 max-[1000px]:hidden',
          wide && 'hidden',
        )}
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
                  'flex w-full items-center gap-2.5 px-4 py-1 text-left',
                  v === view.view ? 'bg-active text-active-text' : 'hover:bg-hover',
                )}
              >
                <SymbolTile symbol={VIEW_SYMBOL[v][0]} color={STYLES.bright.layers[VIEW_SYMBOL[v][1]]} size={20} />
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
          <StylePicker />
          {d?.kind === 'graph' && editable && <AddPicker onAdd={add} />}
          <Button kind="quiet" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!undo} onClick={undo}>
            <Undo2 size={16} />
          </Button>
          <Button kind="quiet" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!redo} onClick={redo}>
            <Redo2 size={16} />
          </Button>
          <span className="flex-1" />
          <SearchBox model={model} onPick={(h) => setWanted(h.id)} />
          <Select
            aria-label="Export this diagram"
            className="w-[96px]"
            value=""
            disabled={exporting || !editable}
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
            {d?.kind === 'sequence' && <option value="gif">Animated GIF</option>}
            <option value="mermaid">Mermaid file</option>
            <option value="copy">Copy Mermaid source</option>
          </Select>
          <Button
            kind="quiet"
            aria-label={wide ? 'Show menus' : 'Hide menus'}
            title={wide ? 'Show menus' : 'Hide menus'}
            onClick={() => setWide(!wide)}
          >
            {wide ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </Button>
        </div>
        <div className="relative min-h-0 flex-1">
          <DiagramStage
            view={drawing}
            name={JSON.stringify(view)}
            selected={selected}
            onSelect={setSelected}
            hiddenLayers={hidden}
            moving={moving}
            change={change}
            middle={middle}
          />
          {selected?.kind === 'node' && (
            <Inspector
              key={selected.id}
              id={selected.id}
              fresh={selected.fresh}
              model={model}
              d={d}
              change={change}
              onClose={() => setSelected(undefined)}
              onSelect={setWanted}
            />
          )}
          {selected?.kind === 'link' && d && (
            <LinkPanel
              key={selected.id}
              id={selected.id}
              d={d}
              change={change}
              onClose={() => setSelected(undefined)}
            />
          )}
        </div>
        {d?.kind === 'graph' && editable && (
          <div className="flex flex-wrap items-center gap-1 border-t border-rule px-3 py-1">
            {d?.kind === 'graph' &&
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
                      className="size-2.5 rounded-full"
                      style={{
                        outline: '1px solid var(--rule)',
                        background: off ? 'transparent' : STYLES[d.style].layers[l],
                        border: `1.5px solid ${STYLES[d.style].layers[l]}`,
                      }}
                    />
                    {LAYER_NAMES[l]}
                  </button>
                );
              })}
            <span className="flex-1" />
            <span className="text-[12.5px] text-quiet max-[1100px]:hidden">Double-click any text to rename it</span>
            {JSON.stringify(d.edits) !== JSON.stringify(NO_EDITS) && (
              <Button small kind="quiet" onClick={() => change(() => NO_EDITS)}>
                Remove all edits
              </Button>
            )}
            <Button small kind="quiet" aria-pressed={moving} onClick={() => setMoving(!moving)}>
              {moving ? <Square size={13} aria-hidden /> : <Play size={13} aria-hidden />}
              {moving ? 'Stop flow' : 'Animate flow'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
