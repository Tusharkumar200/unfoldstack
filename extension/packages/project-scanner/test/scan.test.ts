import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createExclusions, DEFAULT_EXCLUDES, discover, parsePrisma, parseSource, parseSql, scanProject } from '../src';

let root: string;
const put = async (file: string, text: string) => {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text);
};
beforeEach(async () => void (root = await mkdtemp(path.join(tmpdir(), 'unfoldstack-scan-'))));
afterEach(() => rm(root, { recursive: true, force: true }));

describe('file discovery', () => {
  it('skips dependencies, build output, secrets, and whatever .gitignore lists', async () => {
    for (const f of [
      'src/a.ts',
      'node_modules/x/index.js',
      'dist/a.js',
      '.env',
      '.env.local',
      'certs/server.pem',
      'private.key',
      'generated/b.ts',
    ])
      await put(f, 'export {}');
    await put('.gitignore', 'generated/\n');
    const found = (await discover(root, DEFAULT_EXCLUDES)).files.map((f) => f.path);
    expect(found).toContain('src/a.ts');
    expect(found.filter((f) => /node_modules|dist|\.env|\.pem|\.key|generated/.test(f))).toEqual([]);
  });
  it('honours user exclusion rules', async () => {
    const m = await createExclusions(root, ['legacy/', '*.spec.ts']);
    expect([m.ignores('legacy/a.ts'), m.ignores('src/a.spec.ts'), m.ignores('src/a.ts')]).toEqual([true, true, false]);
  });
  it('does not follow links out of the project', async () => {
    const outside = await mkdtemp(path.join(tmpdir(), 'unfoldstack-outside-'));
    await writeFile(path.join(outside, 'secret.ts'), 'export const s = 1');
    await put('a.ts', 'export {}');
    await symlink(outside, path.join(root, 'link'), 'junction');
    expect((await discover(root, [])).files.map((f) => f.path)).toEqual(['a.ts']);
    await rm(outside, { recursive: true, force: true });
  });
});

describe('scanProject', () => {
  it('reuses unchanged files and re-reads changed ones', async () => {
    await put('a.ts', `export const a = 1`);
    await put('b.ts', `import { a } from './a'; export const b = a`);
    const first = await scanProject({ root, excludes: [] });
    expect(first.scan.parsed).toBe(2);
    const second = await scanProject({ root, excludes: [], cache: first.cache });
    expect(second.scan.parsed).toBe(0);
    await put('b.ts', `export const b = 2222`);
    await utimes(path.join(root, 'b.ts'), new Date(), new Date(Date.now() + 5000));
    expect((await scanProject({ root, excludes: [], cache: second.cache })).scan.parsed).toBe(1);
  });
  it('survives an empty folder, broken syntax, and broken package.json', async () => {
    expect((await scanProject({ root, excludes: [] })).scan.parsed).toBe(0);
    await put('package.json', '{ not json');
    await put('bad.ts', 'export const = = {{{');
    await expect(scanProject({ root, excludes: [] })).resolves.toBeDefined();
  });
  it('never executes project code', async () => {
    const flag = path.join(root, 'executed.txt').replaceAll('\\', '/');
    const boom = `require('fs').writeFileSync('${flag}', 'x')`;
    await put('index.js', boom);
    await put('vite.config.js', `${boom}; module.exports = {}`);
    await put('package.json', JSON.stringify({ name: 'x', scripts: { preinstall: 'node index.js' } }));
    await scanProject({ root, excludes: [] });
    expect((await discover(root, [])).files.map((f) => f.path)).not.toContain('executed.txt');
  });
});

describe('parsers', () => {
  it('extracts imports, routes, and calls with line numbers', () => {
    const f = parseSource(
      'routes.ts',
      `import { Router } from 'express';\nimport { list } from './ctl';\nconst r = Router();\nr.get('/items', guard, list);\nexport default r;\n`,
    );
    expect(f.imports.map((i) => [i.spec, i.line])).toEqual([
      ['express', 1],
      ['./ctl', 2],
    ]);
    expect(f.routes).toMatchObject([{ method: 'GET', path: '/items', line: 4, handlers: ['guard', 'list'] }]);
  });
  it('reads Prisma relations', () => {
    const r = parsePrisma(
      `datasource db { provider = "postgresql" }\nmodel User {\n  id Int @id\n  email String @unique\n  posts Post[]\n}\nmodel Post {\n  id Int @id\n  author User @relation(fields: [authorId], references: [id])\n  authorId Int\n}`,
    );
    expect(r.provider).toBe('postgresql');
    expect(r.entities.map((e) => e.name)).toEqual(['User', 'Post']);
    expect(r.entities[1]!.fields.find((f) => f.name === 'authorId')).toMatchObject({ key: 'FK', references: 'User' });
  });
  it('reads SQL tables, inline and separate foreign keys', () => {
    const e = parseSql(
      `CREATE TABLE users (id serial PRIMARY KEY, email text NOT NULL);\nCREATE TABLE IF NOT EXISTS "orders" (\n  id serial PRIMARY KEY,\n  user_id int REFERENCES users(id),\n  total numeric(10,2)\n);\nALTER TABLE orders ADD COLUMN x int;`,
    );
    expect(e.map((t) => t.name)).toEqual(['users', 'orders']);
    expect(e[1]!.fields.find((f) => f.name === 'user_id')).toMatchObject({ key: 'FK', references: 'users' });
  });
});
