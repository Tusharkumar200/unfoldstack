import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptSketch, previewText, structurePrompt, sketchPrompt, SketchReply } from '@unfoldstack/ai-engine';
import { Board, type BoardLink, type BoardShape } from '@unfoldstack/shared';
import {
  applyArrangement,
  arrangeBoard,
  boardScene,
  covers,
  fitted,
  hits,
  linkPoints,
  mergeSketch,
  parentsOf,
  parseScript,
  restructure,
  settle,
  toSvg,
  writeScript,
} from '@unfoldstack/visual-engine';
import * as ai from '../src/ai';
import { Controller } from '../src/controller';
import { buildEngine, copyExample } from './helpers';
import { memoryPlatform } from './memory-platform';

const TEXT = `Support staff
Alert system (external): Sends SMS notifications
Status dashboard:
  Web application [HTML5, JavaScript]: Status dashboard
  API service [Java]
Metrics database [Influx]

Web application -> Alert system: Makes API calls to [REST]
Alert system -> Support staff: Sends notifications to [SMS]
Web application <-> API service: Talks to [JSON]
API service -> Metrics database: Reads`;
let n = 0;
const id = () => `id${n++}`;
const empty: Board = { id: 'b', name: 'Test', paper: 'light', shapes: [], links: [] };
const draw = async (text: string, on = empty) => {
  const m = mergeSketch(on, parseScript(text), id);
  return applyArrangement(m.board, await arrangeBoard(m.board, m.parents));
};
const byName = (b: Board, name: string) => b.shapes.find((s) => s.text.split('\n')[0] === name)!;

describe('text to drawing', () => {
  it('reads names, kinds, technology, groups and arrows', () => {
    const s = parseScript(TEXT);
    expect(s.items.map((i) => [i.name, i.kind, i.group])).toEqual([
      ['Support staff', 'person', ''],
      ['Alert system', 'external', ''],
      ['Status dashboard', 'group', ''],
      ['Web application', 'box', 'Status dashboard'],
      ['API service', 'box', 'Status dashboard'],
      ['Metrics database', 'database', ''],
    ]);
    expect(s.items[3]).toMatchObject({ technology: 'HTML5, JavaScript', description: 'Status dashboard' });
    expect(s.links[0]).toEqual({
      from: 'Web application',
      to: 'Alert system',
      label: 'Makes API calls to',
      technology: 'REST',
      both: false,
    });
    expect(s.links[2]!.both).toBe(true);
  });
  it('understands chains, reversed arrows, quotes and unfinished lines', () => {
    const s = parseScript('A -> B -> C: then\nD <- A\n"x: y -> z" -> A\nA ->\n-> \n:\n[');
    expect(s.links.map((l) => `${l.from}>${l.to}`)).toEqual(['A>B', 'B>C', 'A>D', 'x: y -> z>A']);
    expect(s.items.map((i) => i.name)).toContain('x: y -> z');
  });
  it('comes back as the same text', async () => {
    const once = writeScript(await draw(TEXT));
    expect(once).toBe(TEXT);
    const odd = 'Plan (v2)\nBox (person) (box)\n"a: b"\nQueue (queue)\nShop (group)';
    expect(parseScript(writeScript(await draw(odd)))).toEqual(parseScript(odd));
  });
  it('keeps ids, colours and places when text is edited or a thing is renamed', async () => {
    const b = await draw(TEXT);
    const api = byName(b, 'API service');
    const painted = { ...b, shapes: b.shapes.map((s) => (s.id === api.id ? { ...s, color: '#C93A52' } : s)) };
    const next = mergeSketch(painted, parseScript(TEXT.replaceAll('API service', 'Core API')), id);
    expect(byName(next.board, 'Core API')).toMatchObject({ id: api.id, color: '#C93A52', x: api.x, y: api.y });
    expect(next.fresh).toEqual([]);
    expect(next.board.links).toHaveLength(4);
    expect(mergeSketch(b, parseScript(writeScript(b)), id)).toMatchObject({ layout: false, board: b });
  });
  it('leaves notes, free text and pen strokes alone, and removes what was deleted', async () => {
    const b = await draw('A -> B');
    const note: BoardShape = {
      id: 'note',
      kind: 'note',
      x: 900,
      y: 0,
      w: 100,
      h: 100,
      text: 'Keep',
      fill: 'solid',
      size: 'm',
    };
    const next = mergeSketch({ ...b, shapes: [...b.shapes, note] }, parseScript('A'), id).board;
    expect(next.shapes.map((s) => s.text)).toEqual(['A', 'Keep']);
    expect(next.links).toEqual([]);
  });
});
describe('arrangement', () => {
  it('never overlaps, keeps groups around their members, and is stable', async () => {
    const b = await draw(TEXT);
    const solid = b.shapes.filter((s) => s.kind !== 'group');
    for (const [i, a] of solid.entries())
      for (const c of solid.slice(i + 1)) expect(hits(a, c, 0), `${a.text} / ${c.text}`).toBe(false);
    const parents = parentsOf(b.shapes);
    const group = byName(b, 'Status dashboard').id;
    expect(Object.entries(parents).map(([k, v]) => [b.shapes.find((s) => s.id === k)!.text.split('\n')[0], v])).toEqual(
      [
        ['Web application', group],
        ['API service', group],
      ],
    );
    for (const s of b.shapes) expect(fitted(s)).toMatchObject({ w: s.w, h: s.h });
  });
  it('fits new parts around an arrangement made by hand', async () => {
    const b = await draw(TEXT);
    const m = mergeSketch(b, parseScript(`${TEXT}\nAPI service -> Billing\nStatus dashboard:\n  Worker`), id);
    const next = settle(m);
    for (const s of b.shapes)
      if (s.kind !== 'group') expect(next.shapes.find((x) => x.id === s.id)).toMatchObject({ x: s.x, y: s.y });
    const solid = next.shapes.filter((s) => s.kind !== 'group');
    expect(solid).toHaveLength(7);
    for (const [i, a] of solid.entries())
      for (const c of solid.slice(i + 1)) expect(hits(a, c, 0), `${a.text} / ${c.text}`).toBe(false);
    expect(parentsOf(next.shapes)[byName(next, 'Worker').id]).toBe(byName(next, 'Status dashboard').id);
  });
});
describe('arrows', () => {
  const shape = (kind: BoardShape['kind'], x: number, y: number): BoardShape => ({
    id: `${kind}${x}_${y}`,
    kind,
    x,
    y,
    w: 150,
    h: 120,
    text: '',
    fill: 'solid',
    size: 'm',
  });
  const link = (from: string, to: string, straight: boolean): BoardLink => ({
    id: `${from}-${to}`,
    from,
    to,
    text: '',
    dashed: false,
    straight,
    heads: 'end',
  });
  it.each(['box', 'person', 'database', 'circle', 'decision', 'icon', 'group'] as const)(
    'end on the outline of a %s',
    (kind) => {
      const a = shape('box', 0, 0);
      for (const [x, y] of [
        [400, 0],
        [0, 300],
        [-400, 40],
        [420, 330],
        [60, -350],
      ] as const)
        for (const straight of [true, false]) {
          const b = shape(kind, x, y);
          const l = link(a.id, b.id, straight);
          const pts = linkPoints(l, { shapes: [a, { ...b, id: b.id }], links: [l] });
          const [end, before] = [pts.at(-1)!, pts.at(-2)!];
          const d = Math.hypot(end.x - before.x, end.y - before.y);
          const step = (k: number) => ({
            x: end.x + ((end.x - before.x) / d) * k,
            y: end.y + ((end.y - before.y) / d) * k,
          });
          expect(covers(b, step(2)), `${kind} ${x},${y} ${straight}: inside`).toBe(true);
          expect(covers(b, step(-2)), `${kind} ${x},${y} ${straight}: outside`).toBe(false);
        }
    },
  );
  it('run side by side between the same two shapes', () => {
    const shapes = [shape('box', 0, 0), shape('circle', 400, 0)];
    const links = [link('box0_0', 'circle400_0', false), link('circle400_0', 'box0_0', false)];
    const [a, b] = links.map((l) => linkPoints(l, { shapes, links }));
    expect(Math.abs(a![0]!.y - b![0]!.y)).toBeGreaterThan(15);
  });
});
describe('AI drawing', () => {
  it('sends only the description, with secrets masked, and limits the reply', () => {
    const text = previewText(
      { provider: 'anthropic', model: 'x', baseUrl: '' },
      { ...sketchPrompt('A shop. api_key = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456"'), schema: SketchReply },
    );
    expect(text).toContain('A shop.');
    expect(text).not.toContain('abcdefghijklmnopqrstuvwxyz123456');
    const long = {
      name: 'x'.repeat(500),
      kind: 'box' as const,
      technology: '[a]',
      description: 'two\nlines',
      group: '',
    };
    const r = acceptSketch({ items: Array.from({ length: 500 }, () => long), links: [] });
    expect(r.items).toHaveLength(80);
    expect(r.items[0]).toEqual({
      name: 'x'.repeat(80),
      kind: 'box',
      technology: 'a',
      description: 'two lines',
      group: '',
    });
  });
});
describe('saving and exporting', () => {
  let built: Awaited<ReturnType<typeof buildEngine>>;
  let project: ReturnType<typeof copyExample>;
  let host: ReturnType<typeof memoryPlatform>;
  let c: Controller;
  beforeAll(async () => {
    built = await buildEngine();
    project = copyExample('mern-application');
    host = memoryPlatform(project.root, built.engine);
    c = new Controller(host.platform, () => ai);
  }, 60_000);
  afterAll(async () => {
    c.dispose();
    await new Promise((r) => setTimeout(r, 50));
    project.remove();
    rmSync(host.platform.storageDir, { recursive: true, force: true, maxRetries: 5 });
    built.remove();
  });
  it('keeps drawings, renames them, and asks before deleting one', async () => {
    const b = await draw(TEXT);
    await Promise.all(['one', 'two', 'three'].map((x) => c.call('board.save', { board: { ...b, id: x, name: x } })));
    await c.call('board.save', { board: { ...b, id: 'one', name: 'First' } });
    expect((await c.call('board.list', {})).map((x) => x.name).sort()).toEqual(['First', 'three', 'two']);
    expect(await c.call('board.get', { id: 'one' })).toEqual({ ...b, id: 'one', name: 'First' });
    host.record.answer = false;
    expect(await c.call('board.delete', { id: 'one' })).toEqual({ deleted: false });
    host.record.answer = true;
    expect(await c.call('board.delete', { id: 'one' })).toEqual({ deleted: true });
    await expect(c.call('board.get', { id: 'one' })).rejects.toThrow('no longer exists');
  });
  it('refuses colours and sizes that are not what they claim to be', async () => {
    const b = await draw('A');
    for (const bad of [{ color: 'red"/><script>' }, { x: Infinity }, { kind: 'script' }])
      await expect(c.call('board.save', { board: { ...b, shapes: [{ ...b.shapes[0], ...bad }] } })).rejects.toThrow();
  });
  it.each(['png', 'svg', 'pdf', 'pptx'] as const)('writes a valid %s, without needing an analysis', async (format) => {
    const b = await draw(TEXT);
    const pen: BoardShape = {
      id: 'pen',
      kind: 'pen',
      x: 0,
      y: -60,
      w: 40,
      h: 20,
      text: '',
      fill: 'solid',
      size: 'm',
      points: [
        { x: 0, y: 0 },
        { x: 40, y: 20 },
      ],
    };
    const board = Board.parse({ ...b, name: '../My: drawing', shapes: [...b.shapes, pen] });
    const [file] = (await c.call('board.export', { board, format })).files;
    expect(file).toBe(`.unfoldstack/drawings/my-drawing.${format}`);
    const data = readFileSync(path.join(project.root, file!));
    expect(data.toString('latin1', 0, 5)).toBe(
      { png: '\x89PNG\r', svg: '<svg ', pdf: '%PDF-', pptx: 'PK\x03\x04' + data.toString('latin1', 4, 5) }[format],
    );
    if (format === 'svg') expect(data.toString()).toContain('Web application');
  });
  it('draws hostile text as text', () => {
    const board = Board.parse({
      ...empty,
      shapes: [{ id: 'a', kind: 'box', x: 0, y: 0, w: 900, h: 90, text: '<script>alert(1)</script>' }],
    });
    expect(toSvg(boardScene(board))).not.toContain('<script');
  });
});

describe('fixing a drawing with AI', () => {
  const item = (s: BoardShape, over: object) => ({
    id: s.id,
    name: s.text.split('\n')[0]!,
    kind: 'box' as const,
    technology: '',
    description: '',
    group: '',
    ...over,
  });
  it('improves wording, kinds and grouping without removing anything', async () => {
    const before = await draw('web ap: shows shop\ndb\nweb ap -> db: save');
    const [app, db] = [byName(before, 'web ap'), byName(before, 'db')];
    expect(structurePrompt(before).prompt).toContain('web ap');
    const m = restructure(
      before,
      {
        items: [
          item(app, { name: 'Web app', group: 'new1' }),
          item(db, { name: 'Database', kind: 'database', group: 'new1' }),
          item(app, { id: 'new1', name: 'Shop', kind: 'group' }),
        ],
        links: [{ id: before.links[0]!.id, label: 'Saves orders', technology: 'SQL' }],
      },
      id,
    );
    expect(m.board.shapes).toHaveLength(3);
    expect(byName(m.board, 'Web app')).toMatchObject({ id: app.id, text: 'Web app\nshows shop' });
    expect(byName(m.board, 'Database').id).toBe(db.id);
    expect(m.parents[app.id]).toBe(byName(m.board, 'Shop').id);
    expect(m.board.links[0]!.text).toBe('Saves orders\n[SQL]');
  });
  it('leaves text that holds a secret, and anything the reply skips', async () => {
    const before = await draw('api: password = "hunter2hunter2"\nworker');
    expect(structurePrompt(before).prompt).not.toContain('hunter2');
    const api = byName(before, 'api');
    const m = restructure(before, { items: [item(api, { name: 'API' })], links: [] }, id);
    expect(m.board.shapes.map((s) => s.text)).toEqual(before.shapes.map((s) => s.text));
  });
});
