import { describe, expect, it } from 'vitest';
import type { Rule } from '@unfoldstack/shared';
import {
  analyzeImpact,
  DEFAULT_RULES,
  detectDrift,
  findCycles,
  globToRegExp,
  onboardingDocument,
  parseDiff,
  reviewModel,
  staleDocs,
  buildTour,
  architectureDocument,
} from '../src';
import { example, graph } from './helpers';

describe('cycles', () => {
  it('finds a cycle once and ignores acyclic graphs', () => {
    expect(
      findCycles(
        graph('file:a imports file:b', 'file:b imports file:c', 'file:c imports file:a', 'file:c imports file:d'),
      ),
    ).toHaveLength(1);
    expect(findCycles(graph('file:a imports file:b', 'file:a imports file:c', 'file:b imports file:c'))).toEqual([]);
  });
  it('handles very deep chains without overflowing the stack', () => {
    const lines = Array.from({ length: 20_000 }, (_, i) => `file:n${i} imports file:n${i + 1}`);
    expect(findCycles(graph(...lines))).toEqual([]);
  });
});
describe('globs', () => {
  it('matches folders and single segments', () => {
    expect(globToRegExp('src/**/*.ts').test('src/a/b/c.ts')).toBe(true);
    expect(globToRegExp('src/*.ts').test('src/a/b.ts')).toBe(false);
    expect(globToRegExp('a.b').test('axb')).toBe(false);
  });
});
describe('parseDiff', () => {
  it('reads modifications, additions, deletions, and renames', () => {
    const d = parseDiff(
      [
        'diff --git a/x.ts b/x.ts',
        '--- a/x.ts',
        '+++ b/x.ts',
        '@@ -3 +3,2 @@ f',
        '-old',
        '+new',
        '+new2',
        'diff --git a/gone.ts b/gone.ts',
        'deleted file mode 100644',
        '--- a/gone.ts',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-x',
        'diff --git a/new.ts b/new.ts',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/new.ts',
        '@@ -0,0 +1 @@',
        '+x',
      ].join('\n'),
    );
    expect(d.map((c) => [c.file, c.change, c.added, c.removed])).toEqual([
      ['x.ts', 'modified', 2, 1],
      ['gone.ts', 'deleted', 0, 1],
      ['new.ts', 'added', 1, 0],
    ]);
    expect(d[0]!.ranges).toEqual([[3, 4]]);
  });
});
describe('impact', async () => {
  const { model } = await example('mern-application');
  const run = (file: string) =>
    analyzeImpact(model, [{ file, change: 'modified', added: 1, removed: 1, ranges: [[1, 200]] }], { base: 'HEAD' });
  it('separates direct from indirect and lowers confidence with distance', () => {
    const r = run('server/services/orderService.js');
    expect(r.direct.map((i) => i.name)).toContain('orderController.js');
    expect(r.indirect.length).toBeGreaterThan(0);
    expect(Math.min(...r.direct.map((i) => i.confidence))).toBeGreaterThanOrEqual(
      Math.max(...r.indirect.map((i) => i.confidence)),
    );
    expect(r.endpoints.map((i) => i.name)).toContain('POST /api/orders');
  });
  it('keeps unrelated areas out', () => {
    const r = run('client/src/components/ProductCard.jsx');
    expect([...r.direct, ...r.indirect].some((i) => i.name.includes('orderService'))).toBe(false);
  });
});
describe('review', async () => {
  const { model } = await example('mern-application');
  const review = (rules: Rule[]) => reviewModel(model, rules, 'project').findings;
  it('finds the three planted flaws', () => {
    const t = review(DEFAULT_RULES.rules).map((f) => f.title);
    expect(t).toEqual(
      expect.arrayContaining([
        'POST /api/products has no authentication middleware',
        'server/controllers/productController.js queries Product directly',
        '2 files import each other in a circle',
      ]),
    );
  });
  it('gives every finding a location', () =>
    expect(review(DEFAULT_RULES.rules).every((f) => f.evidence.length > 0)).toBe(true));
  it('limits a review to changed files', () => {
    expect(reviewModel(model, DEFAULT_RULES.rules, 'changes', ['client/src/App.jsx']).findings).toEqual([]);
  });
});
describe('drift', async () => {
  const { model, scan } = await example('mern-application');
  it('is quiet when nothing changed', () => expect(detectDrift(model, model).findings).toEqual([]));
  it('reports removed and added endpoints', () => {
    const drop = model.nodes.find((n) => n.name === 'GET /api/products/:id')!.id;
    const without = {
      ...model,
      nodes: model.nodes.filter((n) => n.id !== drop),
      edges: model.edges.filter((e) => e.from !== drop && e.to !== drop),
      workflows: [],
    };
    expect(
      detectDrift(model, without)
        .findings.map((f) => f.title)
        .join(),
    ).toContain('GET /api/products/:id');
    expect(
      detectDrift(without, model)
        .findings.map((f) => f.title)
        .join(),
    ).toContain('GET /api/products/:id');
  });
  it('flags documentation that points at missing files', () => {
    expect(staleDocs(model, scan.docs).map((f) => f.title)).toEqual([
      'README.md mentions server/services/refundService.js, which is not in the code',
    ]);
  });
});
describe('documents', async () => {
  const { model, scan } = await example('mern-application');
  it('writes an onboarding guide and an architecture document from the model', () => {
    const tour = buildTour(model, scan);
    expect(tour.length).toBeGreaterThan(6);
    expect(onboardingDocument(model, tour)).toContain('server/server.js');
    expect(architectureDocument(model, [{ title: 'Overview', text: 'flowchart TB' }])).toContain('```mermaid');
  });
});
