import { describe, expect, it } from 'vitest';
import { ArchitectureModel } from '@unfoldstack/shared';
import { example } from './helpers';

const names = (m: ArchitectureModel, type: string) =>
  m.nodes
    .filter((n) => n.type === type)
    .map((n) => n.name)
    .sort();
const has = (m: ArchitectureModel, from: RegExp, kind: string, to: RegExp) =>
  m.edges.some((e) => e.kind === kind && from.test(e.from) && to.test(e.to));

describe('MERN example', async () => {
  const { model: m } = await example('mern-application');
  it('is a valid model with evidence on every detected component', () => {
    expect(() => ArchitectureModel.parse(m)).not.toThrow();
    expect(
      m.nodes.filter((n) => n.status === 'detected' && !n.evidence.length && n.type !== 'module').map((n) => n.id),
    ).toEqual([]);
  });
  it('joins router prefixes into full endpoint paths', () => {
    expect(names(m, 'endpoint')).toEqual([
      'GET /api/orders/:id',
      'GET /api/products',
      'GET /api/products/:id',
      'POST /api/auth/login',
      'POST /api/auth/register',
      'POST /api/orders',
      'POST /api/products',
    ]);
  });
  it('records which endpoints are guarded', () => {
    const g = (n: string) => m.nodes.find((x) => x.name === n)!.guards;
    expect(g('POST /api/orders')).toEqual(['protect']);
    expect(g('POST /api/products')).toEqual([]);
  });
  it('follows a request from the page to the database and the payment service', () => {
    const w = m.workflows.find((x) => x.name.includes('POST /api/orders'))!;
    const path = w.steps.map((s) => `${s.from} > ${s.to}`).join('\n');
    expect(path).toMatch(/Checkout/);
    expect(path).toMatch(/orderController.* > .*orderService/);
    expect(path).toMatch(/paymentService.* > .*[Ss]tripe/);
  });
  it('finds entities and references, including nested ones', () => {
    expect(names(m, 'entity')).toEqual(['Order', 'Product', 'User']);
    expect(has(m, /Order/, 'references', /User/)).toBe(true);
    expect(has(m, /Order/, 'references', /Product/)).toBe(true);
  });
});
describe('Next.js example', async () => {
  const { model: m } = await example('nextjs-application');
  it('maps route files to endpoints and pages', () => {
    expect(names(m, 'endpoint')).toEqual(
      expect.arrayContaining(['GET /api/posts', 'POST /api/posts', 'DELETE /api/posts/:id']),
    );
    expect(m.technologies.map((t) => t.name)).toEqual(expect.arrayContaining(['Next.js', 'Prisma']));
  });
  it('resolves tsconfig path aliases', () =>
    expect(has(m, /file:app\/api\/posts\/route/, 'imports', /file:lib\/posts/)).toBe(true));
});
describe('Node API example', async () => {
  const { model: m } = await example('nodejs-api');
  it('reads SQL migrations and calls through injected classes', () => {
    expect(names(m, 'entity')).toEqual(expect.arrayContaining(['customers', 'orders']));
    expect(has(m, /order\.controller/, 'calls', /order\.service/)).toBe(true);
    expect(has(m, /order\.service/, 'calls', /order\.repository/)).toBe(true);
  });
  it('applies router.use guards to the endpoints below it', () => {
    const orders = m.nodes.filter((n) => n.type === 'endpoint' && n.name.includes('/v1/orders'));
    expect(orders.length).toBeGreaterThan(0);
    expect(orders.every((n) => n.guards!.length === 1)).toBe(true);
  });
});
