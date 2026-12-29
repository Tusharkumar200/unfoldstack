import clsx from 'clsx';
import { ArrowUpRight, Palette, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleId, SymbolId, type Diagram, type DiagramEdits, type DiagramNode } from '@unfoldstack/shared';
import { colorOf, STYLES, SYMBOLS } from '@unfoldstack/visual-engine/draw';
import type { Change } from './diagram';
import { StyleThumb, SymbolTile } from './drawn';
import { useApp } from './store';
import { Button, fieldClass } from './ui';

export function Popover({
  label,
  icon,
  title,
  width,
  children,
}: {
  label: string;
  icon: ReactNode;
  title: string;
  width: number;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    // Captured, because the canvas keeps pointer events to itself.
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <Button aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        {icon} {label}
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute left-0 top-9 z-40 max-h-[72vh] overflow-auto rounded-[6px] border border-rule bg-frame p-3 shadow-xl"
          style={{ width: `min(${width}px, 80vw)` }}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function StylePicker() {
  const { style, act } = useApp();
  return (
    <Popover label={STYLES[style].label} icon={<Palette size={15} aria-hidden />} title="Visual style" width={620}>
      {(close) => (
        <div className="grid grid-cols-3 gap-3 max-[760px]:grid-cols-2">
          {StyleId.options.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === style}
              onClick={() => {
                close();
                void act('style.set', { style: id });
              }}
              className={clsx(
                'overflow-hidden rounded-[6px] border-2 text-left hover:border-(--focus)',
                id === style ? 'border-(--focus)' : 'border-rule',
              )}
            >
              <StyleThumb id={id} />
              <span className="block px-2.5 pt-1.5 font-semibold">{STYLES[id].label}</span>
              <span className="block px-2.5 pb-2 text-[12px] leading-[1.4] text-quiet">{STYLES[id].hint}</span>
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}

export function AddPicker({ onAdd }: { onAdd: (s: SymbolId) => void }) {
  const { style } = useApp();
  return (
    <Popover label="Add" icon={<Plus size={15} aria-hidden />} title="Add a component" width={380}>
      {(close) => (
        <>
          <p className="mb-2 text-quiet">
            For parts the code does not show, such as a load balancer. Drag from a component’s edge to connect two of
            them.
          </p>
          <div className="grid grid-cols-3 gap-1">
            {SymbolId.options.map((s) => (
              <button
                key={s}
                type="button"
                className="flex flex-col items-center gap-1 rounded-[4px] px-1 py-2 text-center text-[12px] leading-tight hover:bg-hover"
                onClick={() => {
                  close();
                  onAdd(s);
                }}
              >
                <SymbolTile symbol={s} size={30} color={symbolColor(s, style)} />
                {SYMBOLS[s].name}
              </button>
            ))}
          </div>
        </>
      )}
    </Popover>
  );
}
/** The colour a symbol gets when added by hand. */
const symbolColor = (symbol: SymbolId, style: StyleId) =>
  colorOf({ type: symbol === 'users' ? 'actor' : 'service', symbol }, STYLES[style]);

/** Saves when you leave the field or press Enter, so each edit is one step to undo. */
function Field({
  label,
  value,
  placeholder,
  focus,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  focus?: boolean;
  onSave: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) input.current?.select();
  }, [focus]);
  return (
    <label className="block">
      <span className="mb-1 block text-quiet">{label}</span>
      <input
        ref={input}
        className={fieldClass}
        value={text}
        placeholder={placeholder}
        maxLength={200}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() !== value && onSave(text.trim())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setText(value);
        }}
      />
    </label>
  );
}

/** Reports a colour once it has been settled on, not for every shade passed on the way. */
function CustomColor({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    const el = input.current!;
    const done = () => pick.current(el.value);
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  return (
    <input
      key={value}
      ref={input}
      type="color"
      aria-label="Another colour"
      title="Another colour"
      defaultValue={value}
      className="h-7 w-10 cursor-pointer rounded-[4px] border border-field-line bg-field p-0.5"
    />
  );
}

const without = <T,>(r: Record<string, T>, id: string) =>
  Object.fromEntries(Object.entries(r).filter(([k]) => k !== id));
export const removeNode = (e: DiagramEdits, id: string): DiagramEdits =>
  id.startsWith('custom:')
    ? {
        ...e,
        added: e.added.filter((a) => a.id !== id),
        links: e.links.filter((l) => l.from !== id && l.to !== id),
        nodes: without(e.nodes, id),
        positions: without(e.positions, id),
        iconPositions: without(e.iconPositions, id),
      }
    : { ...e, hidden: [...e.hidden, id] };
export const removeLink = (e: DiagramEdits, id: string): DiagramEdits =>
  id.startsWith('custom:')
    ? { ...e, links: e.links.filter((l) => l.id !== id), edges: without(e.edges, id) }
    : { ...e, edges: { ...e.edges, [id]: { ...e.edges[id], hidden: true } } };

export function Appearance({
  fresh,
  n,
  d,
  change,
  onGone,
}: {
  fresh: boolean;
  n: DiagramNode;
  d: Diagram;
  change: Change;
  onGone: () => void;
}) {
  const s = STYLES[d.style];
  const set = (x: Partial<DiagramEdits['nodes'][string]>) =>
    change((e) => ({ ...e, nodes: { ...e.nodes, [n.id]: { ...e.nodes[n.id], ...x } } }));
  const color = colorOf(n, s);
  const edited = !!d.edits.nodes[n.id];
  return (
    <section aria-label="Appearance" className="space-y-3.5 border-b border-rule pb-5">
      <Field label="Name" value={n.title} focus={fresh} onSave={(title) => set({ title: title || undefined })} />
      {!n.fields && (
        <Field
          label="Description"
          value={n.subtitle ?? ''}
          placeholder="None"
          onSave={(subtitle) => set({ subtitle })}
        />
      )}
      <fieldset>
        <legend className="mb-1 text-quiet">Colour</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {[...new Set(Object.values(s.layers))].map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              aria-pressed={c === color}
              onClick={() => set({ color: c })}
              className={clsx(
                'size-7 rounded-[4px] border border-black/20 outline-offset-2',
                c === color && 'outline-2 outline-(--focus)',
              )}
              style={{ background: c }}
            />
          ))}
          <CustomColor value={color} onPick={(c) => set({ color: c })} />
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-quiet">Symbol: {SYMBOLS[n.symbol].name}</legend>
        <div className="grid grid-cols-8 gap-0.5">
          {SymbolId.options.map((x) => (
            <button
              key={x}
              type="button"
              title={SYMBOLS[x].name}
              aria-label={SYMBOLS[x].name}
              aria-pressed={x === n.symbol}
              onClick={() => set({ symbol: x })}
              className={clsx(
                'grid h-9 place-items-center rounded-[4px] hover:bg-hover',
                x === n.symbol && 'bg-active',
              )}
            >
              <SymbolTile symbol={x} color={color} />
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        {edited && !n.custom && (
          <Button small onClick={() => change((e) => ({ ...e, nodes: without(e.nodes, n.id) }))}>
            Restore original
          </Button>
        )}
        {d.kind === 'graph' && (
          <Button
            small
            onClick={() => {
              change((e) => removeNode(e, n.id));
              onGone();
            }}
          >
            {n.custom ? (
              <>
                <Trash2 size={14} aria-hidden /> Delete
              </>
            ) : (
              'Hide from diagram'
            )}
          </Button>
        )}
      </div>
    </section>
  );
}

export const panelClass =
  'absolute inset-y-0 right-0 z-20 w-[330px] max-w-full overflow-auto border-l border-rule bg-side p-4 shadow-xl';

export function LinkPanel({ id, d, change, onClose }: { id: string; d: Diagram; change: Change; onClose: () => void }) {
  const { act } = useApp();
  const e = d.edges.find((x) => x.id === id);
  if (!e) return null;
  const name = (x: string) => d.nodes.find((n) => n.id === x)?.title ?? x;
  return (
    <aside aria-label="Selected link" className={panelClass}>
      <div className="mb-4 flex items-start justify-between gap-2">
        <h2 className="break-words text-[16px] font-semibold">
          {name(e.from)} to {name(e.to)}
        </h2>
        <Button small kind="quiet" onClick={onClose} aria-label="Close details">
          <X size={15} />
        </Button>
      </div>
      <div className="space-y-4">
        <p className="text-quiet">
          {e.custom
            ? 'Added by you. It was not found in the code.'
            : e.status === 'detected'
              ? 'Found in code.'
              : e.status === 'inferred'
                ? 'Inferred. Likely, but not proven by the source.'
                : 'Recommended.'}
        </p>
        <Field
          label="Label"
          value={e.label ?? ''}
          placeholder="None"
          onSave={(label) => change((x) => ({ ...x, edges: { ...x.edges, [id]: { ...x.edges[id], label } } }))}
        />
        <div className="flex flex-wrap gap-2">
          {e.evidence && (
            <Button onClick={() => void act('source.open', { file: e.evidence!.file, line: e.evidence!.line })}>
              <ArrowUpRight size={15} aria-hidden /> Open source
            </Button>
          )}
          <Button
            onClick={() => {
              change((x) => removeLink(x, id));
              onClose();
            }}
          >
            {e.custom ? 'Delete link' : 'Hide link'}
          </Button>
        </div>
      </div>
    </aside>
  );
}
