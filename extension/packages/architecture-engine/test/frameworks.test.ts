import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_EXCLUDES, scanProject } from '@unfoldstack/project-scanner';
import type { ArchitectureModel } from '@unfoldstack/shared';
import { buildModel } from '../src';

const files: Record<string, string> = {
  'package.json': '{"name":"t","dependencies":{"next":"15.0.0","@nestjs/common":"11.0.0"}}',
  'src/cats.controller.ts': `
import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CatsService } from './cats.service';
@UseGuards(SessionGuard)
@Controller('cats')
export class CatsController {
  constructor(private readonly cats: CatsService) {}
  @Get(':id') find() { return this.cats.find(); }
  @UseGuards(AdminGuard) @Post() create() { return this.cats.create(); }
}`,
  'src/cats.service.ts': 'export class CatsService { find() { return 1; } create() { return 2; } }',
  'pages/api/hello.ts': 'export default function handler(req, res) { res.json({}); }',
};

describe('decorator and file based routes', () => {
  let root: string;
  let m: ArchitectureModel;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'unfoldstack-frameworks-'));
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), text);
    }
    m = buildModel((await scanProject({ root, excludes: DEFAULT_EXCLUDES })).scan);
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('reads NestJS controllers with class and method guards', () => {
    const guards = (n: string) => m.nodes.find((x) => x.type === 'endpoint' && x.name === n)?.guards;
    expect(guards('GET /cats/:id')).toEqual(['SessionGuard']);
    expect(guards('POST /cats')).toEqual(['SessionGuard', 'AdminGuard']);
  });
  it('follows a NestJS injected service', () =>
    expect(
      m.edges.some((e) => e.kind === 'calls' && /cats\.controller/.test(e.from) && /cats\.service/.test(e.to)),
    ).toBe(true));
  it('reads Next.js Pages Router API files', () =>
    expect(m.nodes.some((n) => n.type === 'endpoint' && n.name === 'ANY /api/hello')).toBe(true));
});
