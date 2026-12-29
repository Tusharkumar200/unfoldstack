// @vitest-environment jsdom
import mermaid from 'mermaid';
import { describe, expect, it } from 'vitest';
import type { ViewId } from '@unfoldstack/shared';
import { DiagramEdits, NO_EDITS, StyleId, ViewId as Views } from '@unfoldstack/shared';
import { buildScene, buildView, layoutView, symbolFor, toMermaid, toSvg } from '@unfoldstack/visual-engine';
import { modelOf } from './helpers';

const views = Views.options.filter((v): v is ViewId => v !== 'impact');
describe.each(['mern-application', 'nextjs-application', 'nodejs-api'])('%s', async (name) => {
  const m = await modelOf(name);
  it.each(views)('%s: Mermaid parses', async (view) => {
    await expect(mermaid.parse(toMermaid(m, { view, model: 'project' }))).resolves.toBeTruthy();
  });
  it.each(views)('%s: layout is complete and does not overlap', async (view) => {
    const d = await layoutView(m, { view, model: 'project' });
    if (d.empty) return expect(d.nodes).toEqual([]);
    const ids = new Set(d.nodes.map((n) => n.id));
    expect(d.edges.every((e) => ids.has(e.from) && ids.has(e.to))).toBe(true);
    for (const [i, a] of d.nodes.entries())
      for (const b of d.nodes.slice(i + 1))
        expect(
          a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height,
          `${a.title} overlaps ${b.title}`,
        ).toBe(false);
    for (const style of StyleId.options) {
      const text = toSvg(buildScene(await layoutView(m, { view, model: 'project' }, style)));
      expect(text, style).not.toMatch(/NaN|undefined/);
      const svg = new DOMParser().parseFromString(text, 'image/svg+xml');
      expect(svg.querySelector('parsererror'), style).toBeNull();
    }
  });
});
describe('hostile names', async () => {
  const m = structuredClone(await modelOf('mern-application'));
  for (const n of m.nodes) n.name = `"]; click x "javascript:alert(1)" <script>alert(1)</script> & end %% ${n.name}`;
  it.each(views)('%s: stay text in Mermaid and SVG', async (view) => {
    const text = toMermaid(m, { view, model: 'project' });
    await expect(mermaid.parse(text)).resolves.toBeTruthy();
    expect(text).not.toMatch(/^\s*click /m);
    expect(toSvg(buildScene(await layoutView(m, { view, model: 'project' })))).not.toContain('<script');
  });
});
it('keeps moved and hidden components as the user left them', async () => {
  const m = await modelOf('mern-application');
  const [a, b] = (await layoutView(m, { view: 'er', model: 'project' })).nodes;
  const d = await layoutView(m, { view: 'er', model: 'project' }, 'bright', {
    ...NO_EDITS,
    positions: { [a!.id]: { x: -300, y: 40 } },
    hidden: [b!.id],
  });
  expect(d.nodes.find((n) => n.id === a!.id)).toMatchObject({ x: -300, y: 40 });
  expect(d.nodes.some((n) => n.id === b!.id)).toBe(false);
  expect(d.x).toBeLessThanOrEqual(-300);
});
it('draws what the user added, renamed, recoloured and connected, in the picture and in Mermaid', async () => {
  const m = await modelOf('mern-application');
  const request = { view: 'high-level', model: 'project' } as const;
  const before = await layoutView(m, request);
  const [n] = before.nodes;
  const edge = before.edges[0]!;
  const edits: DiagramEdits = {
    ...NO_EDITS,
    title: 'My shop',
    nodes: { [n!.id]: { title: 'Storefront', symbol: 'phone', color: '#123456' } },
    edges: { [edge.id]: { hidden: true } },
    added: [{ id: 'custom:lb', symbol: 'balancer', title: 'Load balancer' }],
    links: [{ id: 'custom:l', from: 'custom:lb', to: n!.id }],
  };
  const d = await layoutView(m, request, 'bright', edits);
  expect(d.title).toBe('My shop');
  expect(d.nodes.find((x) => x.id === n!.id)).toMatchObject({
    title: 'Storefront',
    symbol: 'phone',
    color: '#123456',
  });
  expect(d.nodes.find((x) => x.id === 'custom:lb')).toMatchObject({ custom: true, symbol: 'balancer' });
  expect(d.edges.some((e) => e.id === edge.id)).toBe(false);
  expect(d.edges.find((e) => e.id === 'custom:l')).toMatchObject({ custom: true, to: n!.id });
  const text = toMermaid(m, request, undefined, edits);
  await expect(mermaid.parse(text)).resolves.toBeTruthy();
  expect(text).toContain('Load balancer');
  expect(text).toContain('Storefront');
});
it('accepts only plain colours and its own identifiers in edits', () => {
  const ok = (e: object) => DiagramEdits.safeParse({ ...NO_EDITS, ...e }).success;
  expect(ok({ nodes: { a: { color: '#12abEF' } } })).toBe(true);
  expect(ok({ nodes: { a: { color: 'url(https://example.com)' } } })).toBe(false);
  expect(ok({ nodes: { a: { symbol: '<script>' } } })).toBe(false);
  expect(ok({ added: [{ id: 'file:server.js', symbol: 'api', title: 'x' }] })).toBe(false);
});
it.each([
  ['database', 'MongoDB', 'database'],
  ['database', 'Redis', 'cache'],
  ['integration', 'Stripe', 'payment'],
  ['application', 'React client', 'browser'],
  ['application', 'React Native app', 'phone'],
  ['application', 'Express server', 'server'],
  ['actor', 'User', 'users'],
  ['infrastructure', 'mongo', 'database'],
] as const)('%s “%s” gets the %s symbol', (type, title, symbol) => {
  expect(symbolFor({ type, title })).toBe(symbol);
});
it('caps very large views and says how much was left out', async () => {
  const m = structuredClone(await modelOf('mern-application'));
  const file = m.nodes.find((n) => n.id.startsWith('file:'))!;
  for (let i = 0; i < 1000; i++) m.nodes.push({ ...file, id: `file:big/${i}.js`, name: `${i}.js` });
  const v = buildView(m, { view: 'low-level', model: 'project' });
  expect(v.nodes.length).toBeLessThanOrEqual(220);
  expect(v.omitted).toBeGreaterThan(700);
});
it('draws a very tangled project in reasonable time, keeping the strongest links', async () => {
  const m = structuredClone(await modelOf('mern-application'));
  const file = m.nodes.find((n) => n.id.startsWith('file:'))!;
  const module = m.nodes.find((n) => n.type === 'module')!;
  for (let i = 0; i < 60; i++) {
    m.nodes.push(
      { ...module, id: `module:t${i}`, name: `t${i}` },
      { ...file, id: `file:t${i}/a.js`, name: 'a.js', parent: `module:t${i}` },
    );
    for (let k = 0; k < i; k++)
      m.edges.push({
        id: `t${i}-${k}`,
        from: `file:t${i}/a.js`,
        to: `file:t${k}/a.js`,
        kind: 'imports',
        status: 'detected',
        confidence: 1,
        evidence: [],
      });
  }
  const d = await layoutView(m, { view: 'modules', model: 'project' });
  expect(d.edges).toHaveLength(300);
  expect(d.omittedEdges).toBeGreaterThan(1400);
}, 20_000);
