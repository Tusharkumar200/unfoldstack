import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NO_EDITS, type Method, type Params, type Result } from '@unfoldstack/shared';
import * as ai from '../src/ai';
import { Controller } from '../src/controller';
import { buildEngine, copyExample, git } from './helpers';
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
const out = (...p: string[]) => path.join(project.root, '.unfoldstack', ...p);

describe('messages from the webview', () => {
  it('ignores malformed messages and rejects unknown methods and bad parameters', async () => {
    expect(await c.receive('hello')).toBeUndefined();
    expect(await c.receive({ kind: 'request', id: 1, method: 'fs.read', params: {} })).toBeUndefined();
    expect(
      await c.receive({ kind: 'request', id: 1, method: 'source.open', params: { file: 5, line: 1 } }),
    ).toMatchObject({ ok: false });
  });
  it('will not open paths outside the project', async () => {
    for (const file of ['../outside.txt', '..\\outside.txt', 'C:/Windows/win.ini', '/etc/passwd', 'a/../../b', 'a\0b'])
      expect(
        await c.receive({ kind: 'request', id: 1, method: 'source.open', params: { file, line: 1 } }),
        file,
      ).toMatchObject({ ok: false });
    expect(host.record.opened).toEqual([]);
  });
  it('never includes the API key in anything sent to the page', async () => {
    host.record.nextSecret = 'very-secret-key-123';
    await call('ai.setKey');
    await call('project.analyze');
    expect((await call('app.state')).ai.hasKey).toBe(true);
    const everything = JSON.stringify([host.record.messages, host.record.logs, host.record.config]);
    expect(everything).not.toContain('very-secret-key-123');
    expect(
      readdirSync(host.platform.storageDir, { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.json'))
        .map((f) => readFileSync(path.join(host.platform.storageDir, f), 'utf8'))
        .join(),
    ).not.toContain('very-secret-key-123');
  });
});
describe('analysis', () => {
  it('scans, remembers the result, and writes nothing into the project', async () => {
    const s = await call('project.analyze');
    expect(s.project).toMatchObject({ counts: { endpoints: 7, entities: 3 } });
    expect(git(project.root, 'status', '--porcelain').toString()).toBe('');
    const again = new Controller(host.platform, () => ai);
    expect(await again.call('app.state', {})).toMatchObject({ project: { counts: { endpoints: 7 } }, stale: true });
    again.dispose();
  });
  it('can be cancelled, and then run again', async () => {
    const run = call('project.analyze').catch((e: Error) => e.message);
    await new Promise((r) => setTimeout(r, 30));
    await call('project.cancel');
    expect(await run).toBe('Cancelled.');
    expect((await call('app.state')).busy).toBeNull();
    expect((await call('project.analyze')).project).not.toBeNull();
  });
  it('saves edits as a whole, so undo can also take one back', async () => {
    await call('project.analyze');
    const request = { view: 'er', model: 'project' } as const;
    const draw = () => call('view.get', { request, style: 'bright' });
    const [a, b] = (await draw()).nodes;
    const at = (id: string, x: number, y: number) => ({ ...NO_EDITS, positions: { [id]: { x, y } } });
    await call('view.saveEdits', { request, edits: at(a!.id, 900, 1) });
    expect((await draw()).nodes.find((n) => n.id === a!.id)!.x).toBe(900);
    await call('view.saveEdits', { request, edits: at(b!.id, 5, 900) });
    const d = await draw();
    expect(d.nodes.find((n) => n.id === b!.id)!.y).toBe(900);
    expect(d.nodes.find((n) => n.id === a!.id)!.x).not.toBe(900);
    await call('view.saveEdits', { request, edits: NO_EDITS });
    expect((await draw()).nodes.find((n) => n.id === a!.id)!.x).toBe(a!.x);
  });
  it('remembers the chosen style', async () => {
    await call('style.set', { style: 'night' });
    expect((await call('app.state')).style).toBe('night');
  });
});
describe('Git', () => {
  it('stays off in an untrusted workspace, while scanning still works', async () => {
    host.record.trusted = false;
    expect((await call('project.analyze')).project).not.toBeNull();
    await expect(call('impact.run', { base: 'HEAD' })).rejects.toThrow('Trust this workspace');
  });
  it('rejects anything that is not a revision', async () => {
    await expect(call('impact.run', { base: '--output=x' })).rejects.toThrow('Enter a branch');
    await expect(call('impact.run', { base: 'no-such-branch' })).rejects.toThrow('not a branch');
  });
  it('does not run programs named in the repository config', async () => {
    const flag = path.join(project.root, 'ran.txt').replaceAll('\\', '/');
    git(project.root, 'config', 'diff.external', `sh -c "touch '${flag}'"`);
    git(project.root, 'config', 'core.fsmonitor', `touch '${flag}'`);
    project.write('server/server.js', '// changed\n');
    await call('impact.run', { base: 'HEAD' });
    expect(existsSync(flag)).toBe(false);
  });
});
describe('files', () => {
  it('saves a baseline once, and asks before replacing it', async () => {
    expect(await call('drift.saveBaseline')).toEqual({ saved: true });
    const before = readFileSync(out('architecture', 'architecture.json'), 'utf8');
    host.record.answer = false;
    expect(await call('drift.saveBaseline')).toEqual({ saved: false });
    expect(readFileSync(out('architecture', 'architecture.json'), 'utf8')).toBe(before);
    host.record.answer = true;
    expect(await call('drift.saveBaseline')).toEqual({ saved: true });
    expect(readdirSync(out('history'))).toHaveLength(1);
    expect((await call('drift.run')).findings.every((f) => f.rule !== 'endpoint-added')).toBe(true);
  });
  it('replaces, keeps both, or leaves an existing export alone', async () => {
    await call('project.analyze');
    const save = () => call('export.document', { document: 'architecture' });
    expect((await save()).files).toEqual(['.unfoldstack/documentation/architecture.md']);
    expect((await save()).files[0]).toMatch(/architecture-.+\.md$/);
    host.record.existing = 'cancel';
    expect((await save()).files).toEqual([]);
    await expect(
      call('export.diagram', { requests: [{ view: 'er', model: 'project' }], format: 'gif', style: 'bright' }),
    ).rejects.toThrow('sequence');
  });
  it('refuses an output folder outside the project', async () => {
    host.record.config.outputDirectory = '../elsewhere';
    await call('project.analyze');
    await expect(call('export.document', { document: 'model' })).rejects.toThrow('outside the workspace');
  });
  it('explains an invalid rules file', async () => {
    await call('rules.open');
    project.write('.unfoldstack/rules.json', '{"version":1,"rules":[{"type":"nope"}]}');
    await expect(call('review.run', { scope: 'project' })).rejects.toThrow('rules.json is not valid');
  });
});
