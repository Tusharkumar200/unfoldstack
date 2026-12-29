// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import mermaid from 'mermaid';
import { describe, expect, it } from 'vitest';
import { ArchitectureModel } from '@unfoldstack/shared';
import { modelOf, repo } from './helpers';

// The skill is a separate product beside this folder. These tests only run when it is there.
const skill = path.join(repo, '../claude-skill/unfoldstack');
const present = existsSync(skill);
const files = (present ? readdirSync(skill, { recursive: true, encoding: 'utf8' }) : [])
  .filter((f) => f.endsWith('.md'))
  .map((f) => f.replaceAll('\\', '/'));
const read = (f: string) => readFileSync(path.join(skill, f), 'utf8');
const check = (model: unknown, root: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'unfoldstack-skill-'));
  writeFileSync(path.join(dir, 'a.json'), JSON.stringify(model));
  try {
    return execFileSync(process.execPath, [path.join(skill, 'scripts/check.mjs'), path.join(dir, 'a.json'), root], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
  } catch (e) {
    return (e as { stdout: string }).stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe.skipIf(!present)('Claude Skill', () => {
  it('has valid front matter within the published limits', () => {
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(read('SKILL.md'))![1]!;
    const name = /^name: (.+)$/m.exec(front)![1]!;
    expect(name).toBe(path.basename(skill));
    expect(name).toMatch(/^[a-z0-9-]{1,64}$/);
    const description = /^description: (.+)$/m.exec(front)![1]!;
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(description).not.toMatch(/[<>]/);
    expect(read('SKILL.md').split('\n').length).toBeLessThan(500);
  });
  it('only refers to files it contains', () => {
    const wanted = files.flatMap((f) =>
      [...read(f).matchAll(/`((?:references|templates|examples|scripts)\/[\w./-]+)`/g)].map((m) => m[1]!),
    );
    expect(wanted.length).toBeGreaterThan(10);
    const have = readdirSync(skill, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'));
    expect(wanted.filter((w) => !have.includes(w))).toEqual([]);
  });
  it('contains only Mermaid that parses', async () => {
    const blocks = files.flatMap((f) => [...read(f).matchAll(/```mermaid\r?\n([\s\S]*?)```/g)].map((m) => m[1]!));
    expect(blocks.length).toBeGreaterThan(3);
    for (const b of blocks) await expect(mermaid.parse(b)).resolves.toBeTruthy();
  });
  it('documents JSON that the extension accepts', () => {
    const json = JSON.parse(/```json\r?\n([\s\S]*?)```/.exec(read('references/architecture-json.md'))![1]!) as {
      nodes: { id: string }[];
      edges: unknown[];
      workflows: unknown[];
    };
    const nodes = ['a.js', 'b.js'].map((f) => ({ ...json.nodes[0]!, id: `file:${f}` }));
    expect(() => ArchitectureModel.parse({ ...json, nodes: [...json.nodes, ...nodes] })).not.toThrow();
  });
  it('cites lines that exist in the worked example', () => {
    const cites = [...read('examples/order-flow.md').matchAll(/`((?:client|server)\/[\w./]+):(\d+)`/g)];
    expect(cites.length).toBeGreaterThan(12);
    for (const [, f, line] of cites)
      expect(
        readFileSync(path.join(repo, 'test-fixtures/mern-application', f!), 'utf8')
          .split('\n')
          [Number(line) - 1]?.trim(),
        `${f}:${line}`,
      ).toBeTruthy();
  });
  it('the checker accepts a real analysis and catches invented facts', async () => {
    const root = path.join(repo, 'test-fixtures/mern-application');
    const m = await modelOf('mern-application');
    expect(check(m, root)).toContain('Valid');
    const bad = structuredClone(m);
    bad.nodes[1]!.evidence = [{ file: 'server/server.js', line: 9999 }];
    bad.edges[0]!.to = 'file:ghost.js';
    expect(check(bad, root)).toMatch(/line 9999 is cited[\s\S]*ghost\.js is not a listed component/);
  });
});
