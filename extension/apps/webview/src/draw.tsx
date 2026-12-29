import clsx from 'clsx';
import {
  ArrowRight,
  BringToFront,
  Circle,
  Copy,
  Cylinder,
  Diamond,
  FolderOpen,
  Hand,
  LayoutDashboard,
  Maximize,
  Minus,
  Moon,
  MousePointer2,
  Pencil,
  Play,
  Plus,
  Redo2,
  SendToBack,
  Shapes as ShapesIcon,
  Sparkles,
  Square,
  SquareDashed,
  StickyNote,
  Sun,
  Trash2,
  Type,
  Undo2,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  SymbolId,
  type Board,
  type BoardFormat,
  type BoardLink,
  type BoardShape,
  type Sketch,
} from '@unfoldstack/shared';
import {
  applyArrangement,
  BOARD_COLORS,
  fitted,
  mergeSketch,
  PAPERS,
  parseScript,
  reshape,
  restructure,
  settle,
  sketchDiagram,
  SYMBOLS,
  writeScript,
} from '@unfoldstack/visual-engine/draw';
import { BoardCanvas, type CanvasHandle, type Tool } from './board-canvas';
import { blankBoard, copyOf, newId, paste, useBoard, without, type BoardStore } from './board-store';
import { SymbolTile } from './drawn';
import { Popover } from './editor';
import { Player } from './player';
import { useApp } from './store';
import { Button, fieldClass, Select, Working } from './ui';

const TOOLS: [Tool, string, string, LucideIcon][][] = [
  [
    ['select', 'Select', 'V', MousePointer2],
    ['hand', 'Move the page', 'H', Hand],
  ],
  [
    ['box', 'Box', 'R', Square],
    ['person', 'Person', 'P', UserRound],
    ['database', 'Database', 'D', Cylinder],
    ['circle', 'Circle', 'O', Circle],
    ['decision', 'Decision', 'Q', Diamond],
    ['group', 'Group', 'G', SquareDashed],
  ],
  [
    ['arrow', 'Arrow', 'A', ArrowRight],
    ['text', 'Text', 'T', Type],
    ['note', 'Note', 'N', StickyNote],
    ['pen', 'Pen', 'X', Pencil],
  ],
];
const KEYS = new Map(TOOLS.flat().map(([tool, , key]) => [key.toLowerCase(), tool]));

const EXAMPLE = `Support staff (person): Monitors the production line
Alert system (external): Sends SMS notifications of problems
Status dashboard:
  Web application [HTML5, JavaScript]: Status dashboard
  Visualisation dashboard [Graphics library]
  API service [Java, Python]
Data collection system (external): Collects data from sensors
Database [Influx]

Web application -> Alert system: Makes API calls to [REST]
Alert system -> Support staff: Sends notifications to [SMS]
Web application -> API service: Makes requests to [JSON]
API service -> Visualisation dashboard: Sends data to [JSON]
Visualisation dashboard -> Web application: Sends data to [HTML]
API service -> Database: Reads from [REST]
Data collection system -> Database: Writes to [REST]`;

let copied: Pick<Board, 'shapes' | 'links'> | undefined;

export function Draw() {
  const store = useBoard();
  if (!store.board)
    return (
      <div className="p-8">
        <Working label="Opening your drawing" />
      </div>
    );
  return <Studio store={store as BoardStore & { board: Board }} />;
}

function Studio({ store }: { store: BoardStore & { board: Board } }) {
  const { act, askAi, go, notify, results, setResults, state } = useApp();
  const { board } = store;
  const canvas = useRef<CanvasHandle>(null);
  const [tool, setToolNow] = useState<Tool>('select');
  const [symbol, setSymbol] = useState<SymbolId>('server');
  const [selected, select] = useState<string[]>([]);
  const [writing, setWriting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const empty = !board.shapes.length && !board.links.length;
  // Undo can take away what was selected.
  const chosen = selected.filter((id) => board.shapes.some((s) => s.id === id) || board.links.some((l) => l.id === id));
  const setTool = useCallback((t: Tool) => {
    setToolNow(t);
    canvas.current?.focus();
  }, []);

  const turn = useRef(0);
  const apply = useCallback(
    async (sketch: Sketch, tag?: string) => {
      const mine = ++turn.current;
      for (;;) {
        const base = store.now();
        const m = mergeSketch(base, sketch, newId);
        const byHand = base.shapes.some((s) => s.moved && !['text', 'note', 'pen'].includes(s.kind));
        if (!m.layout) store.commit(m.board, tag);
        else if (byHand) store.commit(settle(m), tag);
        else {
          const a = await act('board.arrange', { board: m.board, parents: m.parents });
          if (!a || mine !== turn.current) return;
          if (store.now().id !== base.id) return;
          if (store.now() !== base) continue; // Something was drawn meanwhile. Start again from there.
          store.commit(applyArrangement(m.board, a), tag);
        }
        requestAnimationFrame(() => canvas.current?.fit(true));
        return;
      }
    },
    [act, store],
  );
  const arrange = async () => {
    const base = store.now();
    const a = await act('board.arrange', { board: base });
    if (!a || store.now() !== base) return;
    store.commit(applyArrangement(base, a));
    requestAnimationFrame(() => canvas.current?.fit());
  };
  const { sketch } = results;
  useEffect(() => {
    if (!sketch) return;
    setResults({ sketch: undefined });
    void apply(sketch);
    setWriting(true);
  }, [sketch, apply, setResults]);

  const { structure } = results;
  useEffect(() => {
    if (!structure) return;
    setResults({ structure: undefined });
    void (async () => {
      const base = store.now();
      const changed = () =>
        notify({ text: 'The drawing changed while waiting. Press Fix with AI again.', error: true });
      if (base.id !== structure.boardId) return changed();
      const m = restructure(base, structure.changes, newId);
      const a = await act('board.arrange', { board: m.board, parents: m.parents });
      if (!a) return;
      if (store.now() !== base) return changed();
      store.commit(applyArrangement(m.board, a));
      requestAnimationFrame(() => canvas.current?.fit(true));
    })();
  }, [structure, act, notify, setResults, store]);
  const fix = () => {
    const ai = state?.ai;
    if (!ai || (ai.needsKey && !ai.hasKey)) return go('provider');
    void askAi({ task: 'structure', board: store.now() });
  };

  const fromProject = async () => {
    const d = await act('view.get', { request: { view: 'c4-container', model: 'project' }, style: 'bright' });
    if (!d) return;
    if (!d.nodes.length) return notify({ text: d.empty ?? 'There is nothing to start from.', error: true });
    store.commit({ ...store.now(), name: state?.project?.name.slice(0, 100) || store.now().name });
    await apply(sketchDiagram(d));
  };
  const remove = () => {
    if (!chosen.length) return;
    store.commit(without(store.now(), chosen));
    select([]);
  };
  const duplicate = () => {
    const r = paste(store.now(), copyOf(store.now(), chosen), 24);
    store.commit(r.board);
    select(r.ids);
  };

  const keys = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (playing || el.closest('input, textarea, select, dialog')) return;
    const key = e.key.toLowerCase();
    const nudge = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z') (e.shiftKey ? store.redo : store.undo)();
      else if (key === 'y') store.redo();
      else if (key === 'a') select([...board.shapes, ...board.links].map((x) => x.id));
      else if (key === 'd' && chosen.length) duplicate();
      else if ((key === 'c' || key === 'x') && chosen.length) {
        copied = copyOf(store.now(), chosen);
        if (key === 'x') remove();
      } else if (key === 'v' && copied) {
        const r = paste(store.now(), copied, 24);
        copied = copyOf(r.board, r.ids);
        store.commit(r.board);
        select(r.ids);
      } else return;
    } else if (e.altKey) return;
    else if (key === 'delete' || key === 'backspace') remove();
    else if (key === 'escape') {
      select([]);
      setTool('select');
    } else if ((key === 'enter' || key === 'f2') && chosen.length === 1 && !el.closest('button')) {
      if (board.shapes.find((s) => s.id === chosen[0])?.kind !== 'pen') canvas.current?.edit(chosen[0]!);
    } else if (nudge && chosen.length) {
      const by = e.shiftKey ? 20 : 4;
      const b = store.now();
      store.commit(
        reshape(
          b,
          new Map(
            b.shapes
              .filter((s) => chosen.includes(s.id))
              .map((s) => [s.id, { ...s, x: s.x + nudge[0]! * by, y: s.y + nudge[1]! * by, moved: true }]),
          ),
        ),
        `nudge:${chosen.join()}`,
      );
    } else if (KEYS.has(key)) setTool(KEYS.get(key)!);
    else return;
    e.preventDefault();
  };

  return (
    <div className="flex h-full flex-col" onKeyDown={keys}>
      <header className="flex flex-wrap items-center gap-2 border-b border-rule px-3 py-2">
        <Drawings store={store} onOpen={() => select([])} />
        <NameField key={board.id} store={store} />
        <span className="flex-1" />
        <Button
          aria-pressed={writing}
          className={clsx(writing && 'bg-active text-active-text')}
          onClick={() => setWriting(!writing)}
        >
          <Type size={15} aria-hidden /> Write as text
        </Button>
        <Button disabled={empty} onClick={() => void arrange()} title="Line everything up automatically">
          <LayoutDashboard size={15} aria-hidden /> Tidy up
        </Button>
        <Button disabled={empty} onClick={fix} title="AI fixes the wording, shape types and grouping, then arranges it">
          <Sparkles size={15} aria-hidden /> Fix with AI
        </Button>
        <Button disabled={empty} onClick={() => setPlaying(true)} title="Draw it step by step, to explain it">
          <Play size={15} aria-hidden /> Play
        </Button>
        <Select
          aria-label="Export this drawing"
          value=""
          disabled={empty}
          onChange={async (e) => {
            const r = await act('board.export', { board: store.now(), format: e.target.value as BoardFormat });
            if (r?.files[0]) notify({ text: `Saved ${r.files[0]}`, file: r.files[0] });
          }}
        >
          <option value="" disabled>
            Export
          </option>
          <option value="png">PNG image</option>
          <option value="svg">SVG image</option>
          <option value="pdf">PDF</option>
          <option value="pptx">PowerPoint</option>
        </Select>
      </header>
      <div className="relative flex min-h-0 flex-1">
        {writing && <Writer store={store} apply={apply} onClose={() => setWriting(false)} />}
        <div className="relative min-w-0 flex-1">
          <BoardCanvas
            ref={canvas}
            store={store}
            tool={tool}
            setTool={setTool}
            symbol={symbol}
            selected={chosen}
            select={select}
          />
          <div
            role="toolbar"
            aria-label="Drawing tools"
            className="absolute inset-x-2 top-3 z-20 mx-auto flex w-fit flex-wrap items-center gap-0.5 rounded-[8px] border border-rule bg-frame p-1 shadow-lg"
          >
            {TOOLS.map((set, i) => (
              <div key={i} className={clsx('flex gap-0.5', i && 'border-l border-rule pl-1')}>
                {set.map(([id, label, key, Icon]) => (
                  <ToolButton key={id} label={label} hint={key} on={tool === id} onClick={() => setTool(id)}>
                    <Icon size={17} />
                  </ToolButton>
                ))}
              </div>
            ))}
            <IconPicker
              on={tool === 'icon'}
              onPick={(s) => {
                setSymbol(s);
                setTool('icon');
              }}
            />
          </div>
          {empty && tool === 'select' && (
            <Start
              paper={board.paper}
              onWrite={() => setWriting(true)}
              onExample={() => {
                store.commit({ ...store.now(), name: 'Status dashboard' });
                void apply(parseScript(EXAMPLE));
              }}
              {...(state?.project ? { onProject: () => void fromProject() } : {})}
            />
          )}
          {chosen.length > 0 && tool === 'select' && (
            <Looks store={store} chosen={chosen} onDuplicate={duplicate} onDelete={remove} />
          )}
          <div className="absolute bottom-3 left-3 z-20 flex gap-0.5 rounded-[8px] border border-rule bg-frame p-1 shadow-lg">
            <ToolButton label="Undo" hint="Ctrl+Z" disabled={!store.canUndo} onClick={store.undo}>
              <Undo2 size={16} />
            </ToolButton>
            <ToolButton label="Redo" hint="Ctrl+Y" disabled={!store.canRedo} onClick={store.redo}>
              <Redo2 size={16} />
            </ToolButton>
            <ToolButton label="Zoom out" onClick={() => canvas.current?.zoom(0.8)}>
              <Minus size={16} />
            </ToolButton>
            <ToolButton label="Zoom in" onClick={() => canvas.current?.zoom(1.25)}>
              <Plus size={16} />
            </ToolButton>
            <ToolButton label="Fit to window" onClick={() => canvas.current?.fit()}>
              <Maximize size={15} />
            </ToolButton>
            <ToolButton
              label={board.paper === 'dark' ? 'Use light paper' : 'Use dark paper'}
              onClick={() => store.commit({ ...store.now(), paper: board.paper === 'dark' ? 'light' : 'dark' })}
            >
              {board.paper === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </ToolButton>
          </div>
        </div>
        {playing && !empty && (
          <Player
            board={board}
            onClose={() => {
              setPlaying(false);
              canvas.current?.focus();
            }}
          />
        )}
      </div>
    </div>
  );
}

function ToolButton({
  label,
  hint,
  on,
  children,
  ...p
}: {
  label: string;
  hint?: string;
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint ? `${label} (${hint})` : label}
      aria-pressed={on}
      {...p}
      className={clsx(
        'grid size-8 place-items-center rounded-[5px] text-text',
        on ? 'bg-action text-action-text' : 'enabled:hover:bg-hover',
      )}
    >
      {children}
    </button>
  );
}

function IconPicker({ on, onPick }: { on: boolean; onPick: (s: SymbolId) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [open]);
  return (
    <div ref={box} className="border-l border-rule pl-1" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <ToolButton label="Icons" on={on || open} onClick={() => setOpen(!open)}>
        <ShapesIcon size={17} />
      </ToolButton>
      {open && (
        <div
          role="dialog"
          aria-label="Icons"
          className="absolute right-0 top-12 grid max-h-[56vh] w-[330px] max-w-[80vw] grid-cols-4 gap-1 overflow-auto rounded-[8px] border border-rule bg-frame p-2 shadow-xl"
        >
          {SymbolId.options.map((s) => (
            <button
              key={s}
              type="button"
              className="flex flex-col items-center gap-1 rounded-[4px] px-1 py-2 text-center text-[12px] leading-tight hover:bg-hover"
              onClick={() => {
                setOpen(false);
                onPick(s);
              }}
            >
              <SymbolTile symbol={s} size={30} color={BOARD_COLORS.Blue} />
              {SYMBOLS[s].name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NameField({ store }: { store: BoardStore & { board: Board } }) {
  const [name, setName] = useState(store.board.name);
  useEffect(() => setName(store.board.name), [store.board.name]);
  return (
    <input
      aria-label="Drawing name"
      value={name}
      maxLength={100}
      className="h-8 w-[220px] min-w-0 rounded-[3px] border border-transparent bg-transparent px-2 font-semibold hover:border-field-line focus:border-field-line focus:bg-field"
      onChange={(e) => setName(e.target.value)}
      onBlur={() => {
        const next = name.trim() || 'Untitled drawing';
        setName(next);
        if (next !== store.now().name) store.commit({ ...store.now(), name: next });
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

function Drawings({ store, onOpen }: { store: BoardStore & { board: Board }; onOpen: () => void }) {
  return (
    <Popover label="Drawings" icon={<FolderOpen size={15} aria-hidden />} title="Your drawings" width={300}>
      {(close) => (
        <DrawingList
          store={store}
          onDone={() => {
            onOpen();
            close();
          }}
        />
      )}
    </Popover>
  );
}
function DrawingList({ store, onDone }: { store: BoardStore & { board: Board }; onDone: () => void }) {
  const { act, theme } = useApp();
  const [list, setList] = useState<{ id: string; name: string }[]>();
  const { flush } = store;
  const load = useCallback(async () => {
    await flush();
    setList((await act('board.list')) ?? []);
  }, [act, flush]);
  useEffect(() => void load(), [load]);
  return (
    <>
      <Button
        className="w-full"
        onClick={() => {
          store.open(blankBoard(theme));
          onDone();
        }}
      >
        <Plus size={15} aria-hidden /> New drawing
      </Button>
      {list?.length === 0 && (
        <p className="mt-3 text-quiet">Nothing saved yet. Drawings save themselves as you work.</p>
      )}
      <ul className="mt-2">
        {list?.map((d) => (
          <li key={d.id} className="flex items-center gap-1">
            <button
              type="button"
              aria-current={d.id === store.board.id || undefined}
              className={clsx(
                'min-w-0 flex-1 truncate rounded-[3px] px-2 py-1.5 text-left hover:bg-hover',
                d.id === store.board.id && 'font-semibold',
              )}
              onClick={async () => {
                const b = d.id === store.board.id ? undefined : await act('board.get', { id: d.id });
                if (b) store.open(b);
                onDone();
              }}
            >
              {d.name}
            </button>
            <Button
              small
              kind="quiet"
              aria-label={`Delete ${d.name}`}
              onClick={async () => {
                if (!(await act('board.delete', { id: d.id }))?.deleted) return;
                if (d.id === store.board.id) store.open(blankBoard(theme));
                await load();
              }}
            >
              <Trash2 size={14} />
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Start({
  paper,
  onWrite,
  onExample,
  onProject,
}: {
  paper: Board['paper'];
  onWrite: () => void;
  onExample: () => void;
  onProject?: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center px-4 pt-16">
      <div className="pointer-events-auto max-w-[430px] text-center">
        <h1 className="text-[20px] font-semibold" style={{ color: PAPERS[paper].ink }}>
          Draw your system
        </h1>
        <p className="mt-1.5" style={{ color: PAPERS[paper].muted }}>
          Pick a shape above and click the page, or double-click anywhere to type. You can also start from one of these.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button kind="primary" onClick={onWrite}>
            Write it as text
          </Button>
          <Button onClick={onExample}>Open an example</Button>
          {onProject && <Button onClick={onProject}>Start from my project</Button>}
        </div>
      </div>
    </div>
  );
}

/** The drawing as text. Both sides follow each other. */
function Writer({
  store,
  apply,
  onClose,
}: {
  store: BoardStore & { board: Board };
  apply: (s: Sketch, tag?: string) => Promise<void>;
  onClose: () => void;
}) {
  const { askAi, state, go } = useApp();
  /** Only while typing. Otherwise the drawing itself is shown. */
  const [draft, setDraft] = useState<string>();
  const [idea, setIdea] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const waiting = useRef<string>(undefined);
  const tag = useRef('');
  const run = () => {
    clearTimeout(timer.current);
    if (waiting.current === undefined) return;
    const text = waiting.current;
    waiting.current = undefined;
    return apply(parseScript(text), tag.current);
  };
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => () => void latest.current(), []);
  const ai = state?.ai;
  const ready = !!ai && (!ai.needsKey || ai.hasKey);
  return (
    <aside
      aria-label="Write as text"
      className="z-20 flex w-[330px] shrink-0 flex-col gap-3 overflow-auto border-r border-rule bg-side p-3 max-[760px]:absolute max-[760px]:inset-y-0 max-[760px]:left-0 max-[760px]:max-w-full max-[760px]:shadow-xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold">Write as text</h2>
          <p className="text-quiet">One thing per line. The drawing follows as you type.</p>
        </div>
        <Button small kind="quiet" aria-label="Close text" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>
      <textarea
        aria-label="Diagram text"
        spellCheck={false}
        className={clsx(fieldClass, 'min-h-[180px] flex-1 resize-none whitespace-pre leading-[1.6]')}
        placeholder={
          'Customer -> Web app: Places an order\nWeb app -> API: Sends the order [JSON]\nAPI -> Database: Saves it'
        }
        value={draft ?? writeScript(store.board)}
        onFocus={() => {
          tag.current = `script:${newId()}`;
          setDraft(writeScript(store.now()));
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          waiting.current = e.target.value;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void latest.current(), 350);
        }}
        onBlur={() => void Promise.resolve(run()).then(() => setDraft(undefined))}
        onKeyDown={(e) => {
          // Two spaces, because the text uses indents. Shift+Tab still leaves the field.
          if (e.key !== 'Tab' || e.shiftKey) return;
          e.preventDefault();
          document.execCommand('insertText', false, '  ');
        }}
      />
      <details>
        <summary className="font-semibold">How to write it</summary>
        <dl className="mt-1.5 space-y-1.5 text-quiet [&_dt]:text-text">
          <dt>Web app [React]: Shows the shop</dt>
          <dd>Name, technology, and what it does. Only the name is needed.</dd>
          <dt>Web app -&gt; API: Asks for data [JSON]</dt>
          <dd>An arrow with a label. Use &lt;-&gt; for both ways.</dd>
          <dt>Shop:</dt>
          <dd>A group. Indent the lines below it to put them inside.</dd>
          <dt>Bank (external)</dt>
          <dd>
            Sets the kind: person, database, external, component, circle, decision, or an icon such as queue or mail.
          </dd>
        </dl>
      </details>
      <div className="border-t border-rule pt-3">
        <label className="block">
          <span className="mb-1 flex items-center gap-1.5 font-semibold">
            <Sparkles size={14} aria-hidden /> Describe it to AI
          </span>
          <textarea
            className={clsx(fieldClass, 'min-h-[64px] resize-y')}
            placeholder="An online shop with a web app, an API, Stripe payments and order emails"
            maxLength={20000}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
          />
        </label>
        {ready ? (
          <Button className="mt-2" disabled={!idea.trim()} onClick={() => void askAi({ task: 'sketch', idea })}>
            Draw with AI
          </Button>
        ) : (
          <Button className="mt-2" onClick={() => go('provider')}>
            Set up AI first
          </Button>
        )}
        <p className="mt-1.5 text-[12.5px] text-quiet">
          Optional. You see the exact text before it is sent, and the result replaces what is in the box above.
        </p>
      </div>
    </aside>
  );
}

const Choice = ({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    aria-pressed={on}
    onClick={onClick}
    className={clsx(
      'grid h-7 min-w-8 flex-1 place-items-center rounded-[4px] border',
      on ? 'border-(--focus) bg-active text-active-text' : 'border-rule hover:bg-hover',
    )}
  >
    {children}
  </button>
);
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <fieldset className="min-w-0">
    <legend className="mb-1 text-[12.5px] text-quiet">{label}</legend>
    <div className="flex gap-1">{children}</div>
  </fieldset>
);

/** Appears only while something is selected, and shows only what applies to it. */
function Looks({
  store,
  chosen,
  onDuplicate,
  onDelete,
}: {
  store: BoardStore & { board: Board };
  chosen: string[];
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { board } = store;
  const has = new Set(chosen);
  const shapes = board.shapes.filter((s) => has.has(s.id));
  const links = board.links.filter((l) => has.has(l.id));
  const filled = shapes.filter((s) => !['text', 'pen', 'group'].includes(s.kind));
  const written = shapes.filter((s) => s.kind !== 'pen');
  const setShapes = (which: BoardShape[], x: Partial<BoardShape>) => {
    const b = store.now();
    store.commit(reshape(b, new Map(which.map((s) => [s.id, fitted({ ...s, ...x })]))));
  };
  const setLinks = (x: Partial<BoardLink>, dropRoute = false) => {
    const b = store.now();
    store.commit({
      ...b,
      links: b.links.map((l) => {
        if (!has.has(l.id)) return l;
        const { route, labelAt, ...rest } = l;
        return {
          ...rest,
          ...(dropRoute ? {} : { ...(route ? { route } : {}), ...(labelAt ? { labelAt } : {}) }),
          ...x,
        };
      }),
    });
  };
  const color = (c: string | undefined) => {
    const b = store.now();
    const paint = <T extends { id: string; color?: string | undefined }>(x: T): T => {
      if (!has.has(x.id)) return x;
      const { color: _, ...rest } = x;
      return { ...rest, ...(c ? { color: c } : {}) } as T;
    };
    store.commit({ ...b, shapes: b.shapes.map(paint), links: b.links.map(paint) });
  };
  const order = (front: boolean) => {
    const b = store.now();
    const mine = b.shapes.filter((s) => has.has(s.id));
    const rest = b.shapes.filter((s) => !has.has(s.id));
    store.commit({ ...b, shapes: front ? [...rest, ...mine] : [...mine, ...rest] });
  };
  const colors = new Set([...shapes, ...links].map((x) => x.color));
  const now = colors.size === 1 ? [...colors][0] : null;
  const all = <T,>(list: T[], is: (x: T) => boolean) => list.length > 0 && list.every(is);
  return (
    <aside
      aria-label="Appearance"
      className="absolute right-3 top-16 z-20 w-[196px] space-y-3 rounded-[8px] border border-rule bg-frame p-3 shadow-lg"
    >
      <fieldset>
        <legend className="mb-1 text-[12.5px] text-quiet">Colour</legend>
        <div className="grid grid-cols-5 gap-1.5">
          {!filled.length && (
            <button
              type="button"
              aria-label="Automatic colour"
              title="Automatic colour"
              aria-pressed={now === undefined}
              onClick={() => color(undefined)}
              className={clsx(
                'h-7 rounded-[4px] border border-rule',
                now === undefined && 'outline-2 outline-offset-1 outline-(--focus)',
              )}
              style={{ background: PAPERS[board.paper].ink }}
            />
          )}
          {Object.entries(BOARD_COLORS).map(([name, c]) => (
            <button
              key={c}
              type="button"
              aria-label={name}
              title={name}
              aria-pressed={now === c}
              onClick={() => color(c)}
              className={clsx(
                'h-7 rounded-[4px] border border-black/20',
                now === c && 'outline-2 outline-offset-1 outline-(--focus)',
              )}
              style={{ background: c }}
            />
          ))}
        </div>
      </fieldset>
      {filled.length > 0 && (
        <Row label="Fill">
          {(
            [
              ['solid', 'Solid', 'bg-current'],
              ['tint', 'Light', 'border border-current bg-current/25'],
              ['none', 'Outline', 'border border-current'],
            ] as const
          ).map(([fill, label, look]) => (
            <Choice
              key={fill}
              label={label}
              on={all(filled, (s) => s.fill === fill)}
              onClick={() => setShapes(filled, { fill })}
            >
              <span className={clsx('h-3 w-4 rounded-[2px]', look)} />
            </Choice>
          ))}
        </Row>
      )}
      {written.length > 0 && (
        <Row label="Text size">
          {(['s', 'm', 'l', 'xl'] as const).map((size, i) => (
            <Choice
              key={size}
              label={['Small', 'Medium', 'Large', 'Extra large'][i]!}
              on={all(written, (s) => s.size === size)}
              onClick={() => setShapes(written, { size })}
            >
              <span style={{ fontSize: 11 + i * 2.5, lineHeight: 1 }}>A</span>
            </Choice>
          ))}
        </Row>
      )}
      {links.length > 0 && (
        <>
          <Row label="Line">
            {[true, false].map((dashed) => (
              <Choice
                key={String(dashed)}
                label={dashed ? 'Dashed' : 'Solid'}
                on={all(links, (l) => l.dashed === dashed)}
                onClick={() => setLinks({ dashed })}
              >
                <svg width={24} height={4} aria-hidden>
                  <path
                    d="M0 2H24"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeDasharray={dashed ? '5 4' : undefined}
                  />
                </svg>
              </Choice>
            ))}
          </Row>
          <Row label="Path">
            {[false, true].map((straight) => (
              <Choice
                key={String(straight)}
                label={straight ? 'Straight' : 'Right angles'}
                on={all(links, (l) => l.straight === straight)}
                onClick={() => setLinks({ straight }, true)}
              >
                <svg width={22} height={14} aria-hidden>
                  <path
                    d={straight ? 'M2 12L20 2' : 'M2 12H11V2H20'}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.7}
                  />
                </svg>
              </Choice>
            ))}
          </Row>
          <Row label="Arrowheads">
            {(['end', 'both', 'none'] as const).map((heads) => (
              <Choice
                key={heads}
                label={{ end: 'One end', both: 'Both ends', none: 'None' }[heads]}
                on={all(links, (l) => l.heads === heads)}
                onClick={() => setLinks({ heads })}
              >
                <svg width={24} height={10} fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                  <path
                    d={`M2 5H22${heads === 'none' ? '' : 'M18 1L22 5L18 9'}${heads === 'both' ? 'M6 1L2 5L6 9' : ''}`}
                  />
                </svg>
              </Choice>
            ))}
          </Row>
        </>
      )}
      <div className="flex gap-0.5 border-t border-rule pt-2">
        <ToolButton label="Duplicate" hint="Ctrl+D" onClick={onDuplicate}>
          <Copy size={15} />
        </ToolButton>
        {shapes.length > 0 && (
          <>
            <ToolButton label="Bring to front" onClick={() => order(true)}>
              <BringToFront size={16} />
            </ToolButton>
            <ToolButton label="Send to back" onClick={() => order(false)}>
              <SendToBack size={16} />
            </ToolButton>
          </>
        )}
        <span className="flex-1" />
        <ToolButton label="Delete" hint="Delete" onClick={onDelete}>
          <Trash2 size={15} />
        </ToolButton>
      </div>
      {chosen.length === 1 && (written.length > 0 || links.length > 0) && (
        <p className="text-[12.5px] leading-[1.4] text-quiet">
          Double-click to type.
          {written.length > 0 &&
            !['text', 'note'].includes(shapes[0]!.kind) &&
            ' Put technology in [brackets] on its own line.'}
        </p>
      )}
    </aside>
  );
}
