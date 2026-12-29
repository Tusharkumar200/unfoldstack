import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  acceptFindings,
  applyEnrichment,
  createProvider,
  designToModel,
  enrichPrompt,
  generate,
  jsonSchema,
  previewText,
  testConnection,
  type DesignReply,
  type ProviderConfig,
} from '@unfoldstack/ai-engine';
import { claudeReply, geminiReply, modelOf, modelServer, openAiReply } from './helpers';

const Reply = z.object({ answer: z.string().max(10), tags: z.array(z.string()) });
const good = JSON.stringify({ answer: 'yes', tags: [] });
let server: Awaited<ReturnType<typeof modelServer>> | undefined;
afterEach(() => server?.close());
const start = async (...a: Parameters<typeof modelServer>) => (server = await modelServer(...a));
const ask = (c: ProviderConfig, signal?: AbortSignal) =>
  generate(c, { schema: Reply, system: 'S', prompt: 'P', ...(signal ? { signal } : {}) });

// These run against a local server that speaks each protocol. They do not prove anything about live services.
describe('requests', () => {
  it('Claude: key in its header, schema as a setting', async () => {
    const s = await start(() => claudeReply(good));
    await expect(
      ask({ provider: 'anthropic', model: 'claude-opus-5-6', baseUrl: s.url, apiKey: 'k1' }),
    ).resolves.toEqual({ answer: 'yes', tags: [] });
    expect(s.requests[0]!.headers.authorization).toBe('Bearer k1');
    expect(s.requests[0]!.body).toMatchObject({
      model: 'claude-opus-5-6',
      system: 'S',
      output_config: { format: { type: 'json_schema' } },
    });
  });
  it('OpenAI: strict schema', async () => {
    const s = await start(() => openAiReply(good));
    await ask({ provider: 'openai', model: 'm', baseUrl: `${s.url}/v1`, apiKey: 'k2' });
    expect(s.requests[0]!.headers.authorization).toBe('Bearer k2');
    expect(s.requests[0]!.body).toMatchObject({
      response_format: { type: 'json_schema', json_schema: { strict: true } },
    });
  });
  it('Gemini', async () => {
    const s = await start(() => geminiReply(good));
    await ask({ provider: 'gemini', model: 'gem', baseUrl: s.url, apiKey: 'k3' });
    expect(s.requests[0]!.url).toContain('gem:streamGenerateContent');
    expect(s.requests[0]!.url).not.toContain('k3');
  });
  it.each(['groq', 'openrouter', 'custom'] as const)('%s: sends exactly the previewed text', async (provider) => {
    const s = await start(() => openAiReply(good));
    const c = { provider, model: 'm', baseUrl: `${s.url}/v1`, apiKey: 'k' };
    await ask(c);
    const sent = (s.requests[0]!.body.messages as { content: string }[]).map((m) => m.content).join('\n\n');
    expect(sent).toBe(previewText(c, { system: 'S', prompt: 'P', schema: Reply }));
  });
});
describe('failures', () => {
  const c = (url: string): ProviderConfig => ({
    provider: 'custom',
    model: 'm',
    baseUrl: `${url}/v1`,
    apiKey: 'secret-key-value',
  });
  it('asks once more when the reply is invalid, then accepts the correction', async () => {
    const s = await start((_b, n) => openAiReply(n === 1 ? '{"answer": 5}' : '```json\n' + good + '\n```'));
    await expect(ask(c(s.url))).resolves.toEqual({ answer: 'yes', tags: [] });
    expect(s.requests).toHaveLength(2);
  });
  it('gives up after two invalid replies', async () => {
    const s = await start(() => openAiReply('nonsense'));
    await expect(ask(c(s.url))).rejects.toThrow('did not return a usable answer');
    expect(s.requests).toHaveLength(2);
  });
  it.each([
    [401, 'rejected the API key'],
    [404, 'does not know that model'],
    [400, 'returned an error'],
  ])('HTTP %i is explained without repeating the key', async (status, text) => {
    const s = await start(() => ({
      status,
      type: 'application/json',
      body: JSON.stringify({ error: { message: 'no' } }),
    }));
    const e = await ask(c(s.url)).catch((x: Error) => x);
    expect((e as Error).message).toContain(text);
    expect((e as Error).message).not.toContain('secret-key-value');
  });
  it('reports truncated replies', async () => {
    const s = await start(() => openAiReply('{"answ', 'length'));
    await expect(ask(c(s.url))).rejects.toThrow('cut off');
    s.close();
    const s2 = await start(() => claudeReply('{', 'refusal'));
    await expect(ask({ provider: 'anthropic', model: 'x', baseUrl: s2.url, apiKey: 'k' })).rejects.toThrow('declined');
  });
  it('can be cancelled', async () => {
    const s = await start(() => 'hang');
    const a = new AbortController();
    setTimeout(() => a.abort(), 100);
    await expect(ask(c(s.url), a.signal)).rejects.toThrow('Cancelled');
  });
  it('refuses plain http to other computers', () => {
    expect(() => createProvider({ provider: 'custom', model: 'm', baseUrl: 'http://example.com/v1' })).toThrow('https');
    expect(() =>
      createProvider({ provider: 'custom', model: 'm', baseUrl: 'http://localhost.example.com/v1' }),
    ).toThrow('https');
    expect(() => createProvider({ provider: 'custom', model: 'm', baseUrl: 'http://localhost:1234/v1' })).not.toThrow();
  });
  it('ignores addresses and account ids from the environment', async () => {
    const [trap, s] = [await modelServer(() => openAiReply(good)), await start(() => openAiReply(good))];
    Object.assign(process.env, {
      OPENAI_BASE_URL: trap.url,
      OPENAI_ORG_ID: 'org-env',
      OPENAI_PROJECT_ID: 'proj-env',
      ANTHROPIC_BASE_URL: trap.url,
    });
    try {
      await ask({ provider: 'openai', model: 'm', baseUrl: `${s.url}/v1`, apiKey: 'k' });
      expect(JSON.stringify(s.requests[0]!.headers)).not.toMatch(/org-env|proj-env/);
      const client = createProvider({ provider: 'anthropic', model: 'm', baseUrl: '', apiKey: 'k' }) as unknown as {
        client: { baseURL: string };
      };
      expect(client.client.baseURL).toBe('https://api.anthropic.com');
      expect(trap.requests).toHaveLength(0);
    } finally {
      for (const k of ['OPENAI_BASE_URL', 'OPENAI_ORG_ID', 'OPENAI_PROJECT_ID', 'ANTHROPIC_BASE_URL'])
        delete process.env[k];
      trap.close();
    }
  });
  it('tests a connection by listing models', async () => {
    const s = await start(() => ({
      type: 'application/json',
      body: JSON.stringify({ object: 'list', data: [{ id: 'm', object: 'model' }] }),
    }));
    await expect(testConnection(c(s.url))).resolves.toContain('Connected');
  });
});
describe('replies are checked against the code', async () => {
  const m = await modelOf('mern-application');
  it('drops invented components, and marks AI relationships as inferred', () => {
    const [a, b] = [
      m.nodes.find((n) => n.name === 'Login.jsx')!.id,
      m.nodes.find((n) => n.name === 'paymentService.js')!.id,
    ];
    const rel = (from: string, to: string) => ({ from, to, label: 'x', confidence: 1, reason: '' });
    const r = applyEnrichment(m, {
      summary: 'S',
      descriptions: [{ id: 'made-up', description: 'x' }],
      relationships: [rel(a, b), rel(a, 'made-up')],
    });
    expect([r.described, r.inferred, r.rejected]).toEqual([0, 1, 2]);
    const added = r.model.edges.filter((e) => !m.edges.some((x) => x.id === e.id));
    expect(added).toMatchObject([{ status: 'inferred', from: a, to: b }]);
    expect(added[0]!.confidence).toBeLessThan(1);
  });
  it('drops findings that cite a file or line that was not sent', () => {
    const f = (file: string, line: number) => ({
      rule: 'general',
      title: 't',
      detail: '',
      severity: 'low' as const,
      components: [],
      file,
      line,
      suggestion: '',
    });
    const r = acceptFindings({ findings: [f('a.ts', 1), f('a.ts', 99), f('b.ts', 1)] }, m, [
      { file: 'a.ts', text: 'x' },
    ]);
    expect([r.findings.length, r.rejected]).toEqual([1, 2]);
  });
  it('masks secrets before they reach a prompt', () => {
    const leaky = { ...m, unknowns: [`apiKey = "abcdef1234567890"`] };
    const p = enrichPrompt(leaky);
    expect(p.redactions).toBe(1);
    expect(p.prompt).not.toContain('abcdef1234567890');
  });
  it('turns a design into a valid model where everything is recommended', () => {
    const c = (key: string, type: 'application' | 'service', parent: string) => ({
      key,
      name: key,
      type,
      description: '',
      technology: '',
      parent,
    });
    const reply: DesignReply = {
      questions: [],
      name: 'Clinic',
      summary: 's',
      brief: { functional: [], nonFunctional: [], assumptions: [], decisions: [] },
      technologies: [],
      components: [c('api', 'application', 'loop'), c('loop', 'application', 'api'), c('booking', 'service', 'api')],
      connections: [{ from: 'api', to: 'ghost', label: 'x' }],
      entities: [{ name: 'Slot', fields: [{ name: 'id', type: 'uuid', required: true, key: 'PK', references: '' }] }],
      endpoints: [{ method: 'POST', path: '/slots', purpose: 'Book', handler: 'booking', requiresAuth: true }],
      workflows: [],
    };
    const d = designToModel(reply);
    expect(d.nodes.every((n) => n.status === 'recommended')).toBe(true);
    expect(d.unknowns[0]).toContain('1 proposed connection');
  });
});
it('schemas for strict modes list every property and allow no others', () => {
  expect(jsonSchema(Reply)).toMatchObject({ required: ['answer', 'tags'], additionalProperties: false });
  expect(JSON.stringify(jsonSchema(Reply))).not.toContain('maxLength');
});
