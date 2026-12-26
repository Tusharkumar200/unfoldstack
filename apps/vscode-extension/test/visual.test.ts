// @vitest-environment jsdom
import mermaid from 'mermaid';
import { describe, expect, it } from 'vitest';
import type { ViewId } from '@archvision/shared';
import { ViewId as Views } from '@archvision/shared';
import { buildScene, buildView, layoutView, toMermaid, toSvg } from '@archvision/visual-engine';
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
    const svg = new DOMParser().parseFromString(toSvg(buildScene(d, 'light')), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
  });
});
describe('hostile names', async () => {
  const m = structuredClone(await modelOf('mern-application'));
  for (const n of m.nodes) n.name = `"]; click x "javascript:alert(1)" <script>alert(1)</script> & end %% ${n.name}`;
  it.each(views)('%s: stay text in Mermaid and SVG', async (view) => {
    const text = toMermaid(m, { view, model: 'project' });
    await expect(mermaid.parse(text)).resolves.toBeTruthy();
    expect(text).not.toMatch(/^\s*click /m);
    expect(toSvg(buildScene(await layoutView(m, { view, model: 'project' }), 'dark'))).not.toContain('<script');
  });
});
it('keeps moved and hidden components as the user left them', async () => {
  const m = await modelOf('mern-application');
  const [a, b] = (await layoutView(m, { view: 'er', model: 'project' })).nodes;
  const d = await layoutView(
    m,
    { view: 'er', model: 'project' },
    { positions: { [a!.id]: { x: -300, y: 40 } }, hidden: [b!.id] },
  );
  expect(d.nodes.find((n) => n.id === a!.id)).toMatchObject({ x: -300, y: 40 });
  expect(d.nodes.some((n) => n.id === b!.id)).toBe(false);
  expect(d.x).toBeLessThanOrEqual(-300);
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
