import { rmSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Method, Params, Result } from '@unfoldstack/shared';
import * as ai from '../src/ai';
import { Controller } from '../src/controller';
import { buildEngine, copyExample, git, modelServer, openAiReply } from './helpers';
import { memoryPlatform } from './memory-platform';

let built: Awaited<ReturnType<typeof buildEngine>>;
let project: ReturnType<typeof copyExample>;
let host: ReturnType<typeof memoryPlatform>;
let c: Controller;
beforeAll(async () => void (built = await buildEngine()), 60_000);
afterAll(() => built.remove());
beforeEach(() => {
  project = copyExample('mern-application');
  host = memoryPlatform(project.root, built.engine);
  c = new Controller(host.platform, () => ai);
});
afterEach(async () => {
  c.dispose();
  await new Promise((r) => setTimeout(r, 50));
  project.remove();
  rmSync(host.platform.storageDir, { recursive: true, force: true, maxRetries: 5 });
});
const call = <M extends Method>(m: M, p?: Params<M>): Promise<Result<M>> => c.call(m, p);

describe('AI requests', () => {
  const impactReply = openAiReply(JSON.stringify({ narrative: 'n', checks: ['c'] }));
  let server: Awaited<ReturnType<typeof modelServer>>;
  beforeEach(async () => {
    server = await modelServer(() => impactReply);
    Object.assign(host.record.config, { provider: 'custom', model: 'm', baseUrl: `${server.url}/v1` });
  });
  afterEach(() => server.close());

  it('sends nothing on preview, never includes excluded files, and masks secrets', async () => {
    host.record.config.exclude.push('server/models/');
    project.write('.env', 'DB_PASSWORD=from-dotenv\n');
    git(project.root, 'add', '-f', '.env');
    git(project.root, 'commit', '-qm', 'oops');
    project.write('.env', 'DB_PASSWORD=changed-dotenv\n');
    project.write('server/models/User.js', '// excluded-model-text\n');
    project.write('server/services/authService.js', `const apiKey = "abcdef1234567890";\n// visible-change\n`);
    const p = await call('ai.prepare', { task: 'impact' });
    expect(server.requests).toHaveLength(0);
    expect(p.payload).toContain('visible-change');
    expect(p.payload).not.toMatch(/dotenv|excluded-model-text|abcdef1234567890/);
    expect(p.redactions).toBeGreaterThan(0);
    await call('ai.run', { previewId: p.id });
    expect(JSON.stringify(server.requests[0]!.body)).not.toMatch(/dotenv|excluded-model-text|abcdef1234567890/);
  });
  it('a preview works once, and not after the provider changes', async () => {
    project.write('server/server.js', '// x\n');
    const p = await call('ai.prepare', { task: 'impact' });
    await call('ai.run', { previewId: p.id });
    await expect(call('ai.run', { previewId: p.id })).rejects.toThrow('expired');
    const q = await call('ai.prepare', { task: 'impact' });
    host.record.config.model = 'another';
    await expect(call('ai.run', { previewId: q.id })).rejects.toThrow('provider changed');
    expect(server.requests).toHaveLength(1);
  });
  it('draws from a description, sending nothing about the project', async () => {
    const reply = {
      items: [{ name: 'Web app', kind: 'box', technology: 'React', description: '', group: '' }],
      links: [],
    };
    const own = await modelServer(() => openAiReply(JSON.stringify(reply)));
    try {
      host.record.config.baseUrl = `${own.url}/v1`;
      await call('project.analyze');
      const p = await call('ai.prepare', { task: 'sketch', idea: 'A small shop' });
      expect(own.requests).toHaveLength(0);
      expect(p.files).toEqual([]);
      expect(p.payload).toContain('A small shop');
      expect(p.payload).not.toMatch(/orderController|mern-application|shopfront/);
      expect((await call('ai.run', { previewId: p.id })).sketch).toEqual(reply);
    } finally {
      await own.close();
    }
  });
  it('needs a key before a hosted provider can be used', async () => {
    Object.assign(host.record.config, { provider: 'anthropic', model: '', baseUrl: '' });
    await expect(call('ai.prepare', { task: 'enrich' })).rejects.toThrow('API key');
  });
});
