import {
  redactSecrets,
  SketchKind,
  SymbolId,
  type Board,
  type BoardLink,
  type BoardShape,
  type Diagram,
  type Sketch,
  type SketchItem,
  type Structure,
} from '@unfoldstack/shared';
import { BOARD_COLORS, boundsOf, fitted, parentsOf, reshape, START_COLOR, START_SIZE, type Rect } from './board';

/*
 * The text form of a drawing, one line per thing:
 *   Support staff (person): Monitors the production line
 *   Status dashboard:
 *     Web application [HTML5, JavaScript]: Status dashboard
 *   Web application -> API service: Makes requests to [JSON]
 */
const ALIAS: Record<string, SketchItem['kind']> = {
  user: 'person',
  actor: 'person',
  customer: 'person',
  db: 'database',
  system: 'box',
  app: 'box',
  service: 'box',
  'external system': 'external',
  boundary: 'group',
  question: 'decision',
  'load balancer': 'balancer',
};
const kindNamed = (s: string): SketchItem['kind'] | undefined => {
  const k = s.trim().toLowerCase();
  const own = SketchKind.safeParse(k);
  if (own.success) return own.data;
  if (Object.hasOwn(ALIAS, k)) return ALIAS[k];
  const symbol = SymbolId.safeParse(k);
  return symbol.success ? symbol.data : undefined;
};
const PERSON = /\b(users?|customers?|staff|admins?|administrators?|people|person|visitors?|operators?|shoppers?)$/i;
const STORE =
  /\b(database|db|datastore|data store|mongo(db)?|postgres(ql)?|mysql|mariadb|sqlite|redis|dynamodb|influx(db)?)$/i;
const OUTSIDE =
  /\b(stripe|paypal|razorpay|twilio|sendgrid|mailgun|mailchimp|auth0|okta|github|slack|cloudinary|google maps)\b/i;
/** What a thing most likely is, judged by its name. A word in (brackets) always wins. */
const guess = (name: string, technology: string): SketchItem['kind'] =>
  PERSON.test(name)
    ? 'person'
    : STORE.test(name) || STORE.test(technology)
      ? 'database'
      : OUTSIDE.test(name)
        ? 'external'
        : 'box';

const keyOf = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

function parseItem(raw: string): Omit<SketchItem, 'group'> & { stated: boolean } {
  let s = raw.trim();
  let quoted: string | undefined;
  const q = /^"([^"]*)"\s*/.exec(s);
  if (q) {
    quoted = q[1]!;
    s = s.slice(q[0].length);
  }
  const m = /^(.*?)(?:\s*\[([^\]]*)\])?\s*(?::(?:\s+(.*))?)?$/.exec(s)!;
  let name = m[1]!.trim();
  let kind: SketchItem['kind'] | undefined;
  const tag = /^(.*?)\s*\(([^()]+)\)$/.exec(name);
  if (tag && (tag[1] || quoted !== undefined)) {
    kind = kindNamed(tag[2]!);
    if (kind) name = tag[1]!;
  }
  if (quoted !== undefined) name = quoted;
  name = clean(name);
  const technology = clean(m[2] ?? '');
  return { name, kind: kind ?? guess(name, technology), technology, description: clean(m[3] ?? ''), stated: !!kind };
}
const ARROW = /\s*(<-->|<->|↔|-->|->|→|<--|<-)\s*/;
/** Splits on arrows, leaving anything in quotes alone. */
function splitArrows(line: string): string[] {
  const kept: string[] = [];
  const masked = line.replace(/"[^"]*"/g, (q) => `\u0001${kept.push(q) - 1}\u0001`);
  // Arrows after the colon belong to the label.
  const colon = masked.search(/:(\s|$)/);
  const head = colon < 0 ? masked : masked.slice(0, colon);
  const parts = head.split(ARROW);
  if (colon >= 0) parts[parts.length - 1] += masked.slice(colon);
  return parts.map((p) => p.replace(/\u0001(\d+)\u0001/g, (_, i: string) => kept[Number(i)] ?? ''));
}

export function parseScript(text: string): Sketch {
  const items = new Map<string, SketchItem>();
  const links: Sketch['links'] = [];
  const open: { indent: number; name: string }[] = [];
  const add = (it: ReturnType<typeof parseItem>, group: string) => {
    if (!it.name) return;
    const { stated, ...rest } = it;
    const had = items.get(keyOf(it.name));
    if (!had) return void items.set(keyOf(it.name), { ...rest, group: keyOf(group) === keyOf(it.name) ? '' : group });
    // Named earlier, for example by an arrow above its own line.
    if (stated) had.kind = rest.kind;
    had.technology ||= rest.technology;
    had.description ||= rest.description;
    if (group && !had.group && keyOf(group) !== keyOf(it.name)) had.group = group;
  };
  const rows = text
    .replace(/\t/g, '  ')
    .replace(/\u0001/g, '')
    .split(/\r?\n/)
    .filter((r) => r.trim());
  rows.forEach((row, i) => {
    const indentOf = (r: string) => r.length - r.trimStart().length;
    const indent = indentOf(row);
    while (open.length && open.at(-1)!.indent >= indent) open.pop();
    const group = open.at(-1)?.name ?? '';
    const line = row.trim();
    const parts = splitArrows(line);
    if (parts.length > 1) {
      const ends = parts.filter((_, n) => n % 2 === 0).map(parseItem);
      const last = ends.at(-1)!;
      const said = /^(.*?)\s*(?:\[([^\]]*)\])?$/.exec(last.description)!;
      const label = said[1]!;
      // "A -> B [JSON]" describes the arrow, not B.
      const technology = clean(said[2] ?? '') || last.technology;
      ends.forEach((e) =>
        add({ ...e, description: '', technology: '', kind: e.stated ? e.kind : guess(e.name, '') }, group),
      );
      for (let n = 1; n < parts.length; n += 2) {
        const [a, b] = [ends[(n - 1) / 2]!.name, ends[(n + 1) / 2]!.name];
        if (!a || !b || keyOf(a) === keyOf(b)) continue;
        const [arrow, back] = [parts[n]!, /^<-+$/.test(parts[n]!)];
        links.push({ from: back ? b : a, to: back ? a : b, label, technology, both: /^(<-+>|↔)$/.test(arrow) });
      }
      return;
    }
    const item = parseItem(line);
    const next = rows[i + 1];
    if (/:\s*$/.test(line) && next && indentOf(next) > indent) item.kind = 'group';
    // Said outright, so an arrow that mentioned it first does not decide what it is.
    add(item.kind === 'group' ? { ...item, stated: true } : item, group);
    if (item.kind === 'group') open.push({ indent, name: item.name });
  });
  return { items: [...items.values()], links };
}

const FREE = new Set<BoardShape['kind']>(['text', 'note', 'pen']);
const nameOf = (s: BoardShape) => clean(s.text.split('\n')[0]!).replaceAll('"', "'");
const readText = (text: string) => {
  const [, ...rest] = text.split('\n');
  const tech = rest.findIndex((r) => /^\s*\[.*\]\s*$/.test(r));
  return {
    technology: tech < 0 ? '' : clean(rest[tech]!.trim().slice(1, -1)),
    description: clean(rest.filter((_, i) => i !== tech).join(' ')),
  };
};
const kindOf = (s: BoardShape): SketchItem['kind'] => {
  if (s.kind === 'icon') return s.symbol ?? 'component';
  if (s.kind === 'box')
    return s.color === BOARD_COLORS.Grey ? 'external' : s.color === BOARD_COLORS['Dark blue'] ? 'component' : 'box';
  return s.kind as SketchKind;
};
const look = (kind: SketchItem['kind']): Pick<BoardShape, 'kind' | 'color' | 'symbol' | 'fill'> => {
  if (kind === 'external') return { kind: 'box', color: BOARD_COLORS.Grey, fill: 'solid' };
  if (kind === 'component') return { kind: 'box', color: BOARD_COLORS['Dark blue'], fill: 'solid' };
  const own = SketchKind.safeParse(kind);
  if (!own.success) return { kind: 'icon', symbol: kind as SymbolId, color: START_COLOR.icon!, fill: 'solid' };
  const k = own.data as 'box';
  return {
    kind: k,
    ...(START_COLOR[k] ? { color: START_COLOR[k] } : {}),
    fill: (k as string) === 'group' ? 'none' : 'solid',
  };
};
const wordsOf = (i: Pick<SketchItem, 'name' | 'technology' | 'description'>) =>
  [i.name, i.technology && `[${i.technology}]`, i.description].filter(Boolean).join('\n');
const labelOf = (l: Sketch['links'][number]) =>
  [clean(l.label), l.technology && `[${clean(l.technology)}]`].filter(Boolean).join('\n');

/** Shapes the text can speak about: named ones, and the first of any that share a name. */
function named(shapes: BoardShape[]): Map<string, BoardShape> {
  const out = new Map<string, BoardShape>();
  for (const s of shapes) {
    const key = keyOf(nameOf(s));
    if (!FREE.has(s.kind) && key && !out.has(key)) out.set(key, s);
  }
  return out;
}
export function writeScript(b: Board): string {
  const all = named(b.shapes);
  const shown = new Map([...all.values()].map((s) => [s.id, s]));
  const parents = parentsOf([...shown.values()]);
  const quote = (n: string) => (/[[\]]|<-|->|→|↔|:(\s|$)/.test(n) ? `"${n}"` : n);
  const lines: string[] = [];
  const write = (s: BoardShape, depth: number) => {
    const name = nameOf(s);
    const { technology, description } = readText(s.text);
    const kind = kindOf(s);
    const children = [...shown.values()].filter((c) => parents[c.id] === s.id);
    const plain = kind === 'group' && children.length > 0 && !technology && !description;
    const tail = /\(([^()]+)\)$/.exec(name);
    const tag = (!plain && kind !== guess(name, technology)) || (tail && kindNamed(tail[1]!)) ? ` (${kind})` : '';
    lines.push(
      `${'  '.repeat(depth)}${quote(name)}${tag}${technology ? ` [${technology}]` : ''}${description ? `: ${description}` : plain ? ':' : ''}`,
    );
    children.forEach((c) => write(c, depth + 1));
  };
  for (const s of shown.values()) if (!parents[s.id]) write(s, 0);
  const arrows: string[] = [];
  for (const l of b.links) {
    const [from, to] = [shown.get(l.from as string), shown.get(l.to as string)];
    if (!from || !to || from === to) continue;
    const text = l.text.split('\n').map(clean).filter(Boolean).join(' ');
    arrows.push(
      `${quote(nameOf(from))} ${l.heads === 'both' ? '<->' : '->'} ${quote(nameOf(to))}${text ? `: ${text}` : ''}`,
    );
  }
  return [...lines, ...(lines.length && arrows.length ? [''] : []), ...arrows].join('\n');
}

export interface Merged {
  board: Board;
  parents: Record<string, string>;
  /** Shapes that have no place yet. */
  fresh: string[];
  /** Whether anything about the arrangement may have to change. */
  layout: boolean;
}
/** Makes the board say what the sketch says, keeping ids, colours and places wherever it can. */
export function mergeSketch(b: Board, sketch: Sketch, newId: () => string): Merged {
  const old = named(b.shapes);
  const oldParents = parentsOf([...old.values()]);
  const want = new Map<string, SketchItem>();
  for (const i of sketch.items) if (keyOf(i.name) && !want.has(keyOf(i.name))) want.set(keyOf(i.name), i);
  const gone = [...old.keys()].filter((k) => !want.has(k));
  const added = [...want.keys()].filter((k) => !old.has(k));
  const same = new Map([...want.keys()].filter((k) => old.has(k)).map((k) => [k, old.get(k)!]));
  // One name went and one came: it was renamed.
  if (gone.length === 1 && added.length === 1) same.set(added[0]!, old.get(gone.pop()!)!);

  const fresh: string[] = [];
  const changed = new Map<string, BoardShape>();
  const made: BoardShape[] = [];
  const ids = new Map<string, string>();
  let layout = gone.length > 0;
  for (const [key, item] of want) {
    const s = same.get(key);
    if (!s) {
      const id = newId();
      const l = look(item.kind);
      made.push(fitted({ id, ...l, x: 0, y: 0, ...START_SIZE[l.kind], text: wordsOf(item).slice(0, 4000), size: 'm' }));
      ids.set(key, id);
      fresh.push(id);
      layout = true;
      continue;
    }
    ids.set(key, s.id);
    let next = s;
    const had = readText(s.text);
    if (
      nameOf(s) !== clean(item.name).replaceAll('"', "'") ||
      had.technology !== item.technology ||
      had.description !== item.description
    )
      next = { ...next, text: wordsOf(item).slice(0, 4000) };
    if (kindOf(s) !== item.kind) next = { ...next, ...look(item.kind) };
    if (next !== s) {
      const size = next.kind === s.kind ? s : START_SIZE[next.kind];
      next = fitted({ ...next, w: size.w, h: size.h });
      if (next.w !== s.w || next.h !== s.h) layout = true;
      changed.set(s.id, next);
    }
  }
  const parents: Record<string, string> = {};
  for (const [key, item] of want) {
    const g = item.group ? ids.get(keyOf(item.group)) : undefined;
    const id = ids.get(key)!;
    if (g && g !== id && want.get(keyOf(item.group))!.kind === 'group') parents[id] = g;
  }
  // A group cannot end up inside itself.
  for (const id of Object.keys(parents)) {
    const seen = new Set([id]);
    for (let p = parents[id]; p; p = parents[p]) {
      if (seen.has(p)) {
        delete parents[id];
        break;
      }
      seen.add(p);
    }
  }
  for (const id of ids.values()) if (!fresh.includes(id) && oldParents[id] !== parents[id]) layout = true;

  const goneIds = new Set(gone.map((k) => old.get(k)!.id));
  const moved = reshape(b, changed);
  const byId = new Map([...moved.shapes, ...made].map((s) => [s.id, s]));
  const inText = new Set(ids.values());
  const shapes = [
    ...[...ids.values()].map((id) => byId.get(id)!),
    ...moved.shapes.filter((s) => !inText.has(s.id) && !goneIds.has(s.id)),
  ];

  const spoken = new Set([...old.values()].map((s) => s.id));
  const mine = (l: BoardLink) =>
    typeof l.from === 'string' && typeof l.to === 'string' && spoken.has(l.from) && spoken.has(l.to) && l.from !== l.to;
  const free = moved.links.filter(mine);
  const links: BoardLink[] = [];
  for (const l of sketch.links) {
    const [from, to] = [ids.get(keyOf(l.from)), ids.get(keyOf(l.to))];
    if (!from || !to || from === to) continue;
    const text = labelOf(l).slice(0, 1000);
    const heads = l.both ? 'both' : 'end';
    const flat = (t: string) => clean(t.replaceAll('\n', ' '));
    const candidates = free.filter((x) => x.from === from && x.to === to);
    const had = candidates.find((x) => flat(x.text) === flat(text)) ?? candidates[0];
    if (had) {
      free.splice(free.indexOf(had), 1);
      const kept = flat(had.text) === flat(text);
      if (!kept) layout = true;
      links.push({ ...had, ...(kept ? {} : { text }), ...((had.heads === 'both') === l.both ? {} : { heads }) });
    } else {
      layout = true;
      links.push({ id: newId(), from, to, text, dashed: true, straight: false, heads });
    }
  }
  if (free.length) layout = true;
  const others = moved.links.filter(
    (l) => !mine(l) && ![l.from, l.to].some((e) => typeof e === 'string' && goneIds.has(e)),
  );
  return {
    board: { ...moved, shapes: shapes.slice(0, 1000), links: [...links, ...others].slice(0, 2000) },
    parents,
    fresh,
    layout,
  };
}

/**
 * Applies better wording, kinds and grouping to what is drawn. Nothing is removed and no arrow is added.
 * Text that held a secret was masked before sending, so it is left exactly as it was.
 */
export function restructure(b: Board, s: Structure, newId: () => string): Merged {
  const shapes = new Map(b.shapes.filter((x) => !FREE.has(x.kind)).map((x) => [x.id, x]));
  const secret = (text: string) => redactSecrets(text).count > 0;
  const changed = new Map<string, BoardShape>();
  for (const item of s.items) {
    const old = shapes.get(item.id);
    if (!old) continue;
    let next = old;
    const had = readText(old.text);
    const now = {
      name: clean(item.name) || nameOf(old),
      technology: item.technology || had.technology,
      description: item.description || had.description,
    };
    const differs =
      now.name !== nameOf(old) || now.technology !== had.technology || now.description !== had.description;
    if (differs && nameOf(old) && !secret(old.text)) next = { ...next, text: wordsOf(now).slice(0, 4000) };
    // A group stays a group, and an icon keeps the picture that was chosen for it.
    if (item.kind !== kindOf(old) && item.kind !== 'group' && old.kind !== 'group' && old.kind !== 'icon')
      next = { ...next, ...look(item.kind) };
    if (next === old) continue;
    const size = next.kind === old.kind ? old : START_SIZE[next.kind];
    changed.set(old.id, fitted({ ...next, w: size.w, h: size.h }));
  }

  // Groups that did not exist, kept only when something goes into them.
  const made: BoardShape[] = [];
  const groups = new Map([...shapes.values()].filter((x) => x.kind === 'group').map((x) => [x.id, x.id]));
  for (const item of s.items) {
    if (shapes.has(item.id) || groups.has(item.id) || item.kind !== 'group' || !clean(item.name)) continue;
    if (!s.items.some((x) => x.group === item.id && shapes.has(x.id))) continue;
    const id = newId();
    groups.set(item.id, id);
    made.push({ id, ...look('group'), x: 0, y: 0, ...START_SIZE.group, text: wordsOf(item), size: 'm' });
  }

  const parents = parentsOf([...shapes.values()]);
  for (const item of s.items) {
    const id = shapes.has(item.id) ? item.id : groups.get(item.id);
    const g = groups.get(item.group);
    if (!id || !g || id === g) continue;
    let p: string | undefined = g;
    for (let i = 0; p && p !== id && i < 50; i++) p = parents[p];
    if (!p) parents[id] = g;
  }

  const labels = new Map(s.links.map((l) => [l.id, l]));
  return {
    board: {
      ...b,
      shapes: [...made, ...b.shapes.map((x) => changed.get(x.id) ?? x)].slice(0, 1000),
      links: b.links.map((l) => {
        const to = labels.get(l.id);
        const text = to && labelOf({ ...to, from: '', to: '', both: false }).slice(0, 1000);
        return text && !secret(l.text) ? { ...l, text } : l;
      }),
    },
    parents,
    fresh: made.map((x) => x.id),
    layout: true,
  };
}

export const hits = (a: Rect, b: Rect, gap = 24) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
/** Finds room for new shapes without disturbing an arrangement made by hand. */
export function settle({ board, parents, fresh }: Merged): Board {
  const now = parentsOf(board.shapes.filter((s) => !fresh.includes(s.id)));
  const byId = new Map(board.shapes.map((s) => [s.id, s]));
  const childrenOf = (id: string) => board.shapes.filter((s) => parents[s.id] === id);
  const homeless = new Set(
    board.shapes
      .filter((s) => fresh.includes(s.id) || (parents[s.id] !== undefined && now[s.id] !== parents[s.id]))
      .map((s) => s.id),
  );
  const changed = new Map<string, BoardShape>();
  const at = (id: string) => changed.get(id) ?? byId.get(id)!;
  const placed = () => board.shapes.filter((s) => !homeless.has(s.id) && s.kind !== 'group').map((s) => at(s.id));
  const put = (s: BoardShape) => {
    changed.set(s.id, s);
    homeless.delete(s.id);
  };
  for (const s of board.shapes) {
    if (!homeless.has(s.id) || s.kind === 'group') continue;
    const near = board.links.flatMap((l) => (l.from === s.id ? [l.to] : l.to === s.id ? [l.from] : []));
    const siblings = childrenOf(parents[s.id] ?? '').map((c) => c.id);
    const beside = [...near, ...siblings].find(
      (e): e is string => typeof e === 'string' && byId.has(e) && !homeless.has(e),
    );
    const parent = parents[s.id];
    const all = boundsOf({ shapes: placed(), links: [] });
    let spot: Rect = { x: 0, y: 0, w: s.w, h: s.h };
    if (beside && (!parent || siblings.includes(beside))) {
      const n = at(beside);
      spot = { ...spot, x: n.x + n.w + 90, y: n.y + (n.h - s.h) / 2 };
    } else if (parent && !homeless.has(parent)) spot = { ...spot, x: at(parent).x + 24, y: at(parent).y + 24 };
    else if (all) spot = { ...spot, x: all.x, y: all.y + all.h + 60 };
    while (placed().some((o) => hits(spot, o))) spot = { ...spot, y: spot.y + 30 };
    put({ ...byId.get(s.id)!, ...spot });
  }
  // Inner groups first, so outer ones can wrap them.
  const depth = (id: string): number => (parents[id] ? 1 + depth(parents[id]) : 0);
  for (const g of board.shapes.filter((s) => s.kind === 'group').sort((a, b) => depth(b.id) - depth(a.id))) {
    const inside = childrenOf(g.id).map((s) => at(s.id));
    const isNew = homeless.has(g.id);
    if (!isNew && !inside.some((s) => changed.has(s.id))) continue;
    const r = boundsOf({ shapes: inside, links: [] });
    if (!r) {
      const all = boundsOf({ shapes: placed(), links: [] });
      put({ ...at(g.id), x: all?.x ?? 0, y: all ? all.y + all.h + 60 : 0 });
      continue;
    }
    const was = at(g.id);
    const [x, y] = [Math.min(r.x - 24, isNew ? Infinity : was.x), Math.min(r.y - 24, isNew ? Infinity : was.y)];
    const [X, Y] = [
      Math.max(r.x + r.w + 24, isNew ? -Infinity : was.x + was.w),
      Math.max(r.y + r.h + 52, isNew ? -Infinity : was.y + was.h),
    ];
    put({ ...was, x, y, w: X - x, h: Y - y });
  }
  return reshape(board, changed);
}

/** Reads a diagram of the code as a sketch, so it can be continued by hand. */
export function sketchDiagram(d: Pick<Diagram, 'nodes' | 'edges' | 'groups'>): Sketch {
  const names = new Map<string, string>();
  const used = new Set<string>();
  const claim = (id: string, title: string) => {
    let name = clean(title) || 'Untitled';
    for (let i = 2; used.has(keyOf(name)); i++) name = `${clean(title)} ${i}`;
    used.add(keyOf(name));
    names.set(id, name);
    return name;
  };
  const groups = d.groups.map((g) => ({
    name: claim(g.id, g.title),
    kind: 'group' as const,
    technology: '',
    description: '',
    group: '',
  }));
  const nodes = d.nodes.map((n): SketchItem => ({
    name: claim(n.id, n.title),
    kind:
      n.type === 'actor'
        ? 'person'
        : n.symbol === 'database' || n.type === 'database'
          ? 'database'
          : n.type === 'integration'
            ? 'external'
            : 'box',
    technology: '',
    description: clean(n.subtitle ?? ''),
    group: (n.group && names.get(n.group)) || '',
  }));
  return {
    items: [...groups, ...nodes],
    links: d.edges.flatMap((e) => {
      const [from, to] = [names.get(e.from), names.get(e.to)];
      return from && to ? [{ from, to, label: e.label ?? '', technology: '', both: false }] : [];
    }),
  };
}
