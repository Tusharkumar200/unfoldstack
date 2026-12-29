import type { EntityFact, FileFacts, FunctionFact, ProjectScan } from '@unfoldstack/project-scanner';

const READ =
  /^(?:find|findOne|findById|findUnique|findFirst|findMany|findAll|findByPk|findOneBy|count|countDocuments|aggregate|distinct|exists|groupBy|select|paginate)/;
const WRITE =
  /^(?:create|createMany|insert|insertMany|insertOne|bulkCreate|bulkWrite|save|update|updateOne|updateMany|upsert|delete|deleteOne|deleteMany|destroy|remove|replaceOne|findOneAnd|findByIdAnd|increment)/;

export type Target =
  | { kind: 'fn'; file: FileFacts; fn: FunctionFact }
  | { kind: 'file'; file: FileFacts }
  | { kind: 'entity'; entity: EntityFact; op: 'reads' | 'writes'; method: string }
  | { kind: 'external'; spec: string };

/** Resolves names in one file to functions, data models, or packages elsewhere. Purely syntactic. */
export class Linker {
  readonly byPath: Map<string, FileFacts>;
  private readonly entities = new Map<string, EntityFact>();

  constructor(private readonly scan: ProjectScan) {
    this.byPath = new Map(scan.files.map((f) => [f.path, f]));
    for (const f of scan.files)
      for (const e of f.entities)
        if (!this.entities.has(e.name.toLowerCase())) this.entities.set(e.name.toLowerCase(), e);
  }

  entityNamed(name: string): EntityFact | undefined {
    const n = name.toLowerCase();
    return this.entities.get(n) ?? this.entities.get(n + 's') ?? this.entities.get(n.replace(/s$/, ''));
  }

  /** The file and original export name behind a local identifier, following re-exports. */
  binding(file: FileFacts, local: string): { file?: FileFacts; spec: string; imported: string } | undefined {
    for (const i of file.imports) {
      const imported = i.names[local];
      if (i.reexport || imported === undefined) continue;
      return this.follow(file.path, i.spec, imported, 0);
    }
    return undefined;
  }

  private follow(
    from: string,
    spec: string,
    imported: string,
    depth: number,
  ): { file?: FileFacts; spec: string; imported: string } {
    const target = this.scan.resolve(from, spec);
    const file = target ? this.byPath.get(target) : undefined;
    if (!file || depth > 4) return file ? { file, spec, imported } : { spec, imported };
    if (imported !== '*' && !file.functions.some((f) => f.name === imported))
      for (const r of file.imports) {
        if (!r.reexport) continue;
        const original = r.names[imported] ?? (r.names['*'] ? imported : undefined);
        if (original === undefined) continue;
        const next = this.follow(file.path, r.spec, original, depth + 1);
        if (r.names[imported] || next.file?.exports.includes(original)) return next;
      }
    return { file, spec, imported };
  }

  private fnIn(file: FileFacts, names: string[], suffix?: string): Target | undefined {
    for (const n of names) {
      const fn = file.functions.find((f) => f.name === n);
      if (fn) return { kind: 'fn', file, fn };
    }
    const fn = suffix ? file.functions.find((f) => f.name.endsWith(`.${suffix}`)) : undefined;
    return fn && { kind: 'fn', file, fn };
  }

  private dataOp(entity: EntityFact | undefined, method: string | undefined): Target | undefined {
    if (!entity || !method) return undefined;
    if (WRITE.test(method)) return { kind: 'entity', entity, op: 'writes', method };
    if (READ.test(method)) return { kind: 'entity', entity, op: 'reads', method };
    return undefined;
  }

  resolve(file: FileFacts, callee: string, inFn = ''): Target | undefined {
    if (callee.startsWith('inline@')) return this.fnIn(file, [callee]);
    if (callee.startsWith('require:')) {
      const p = this.scan.resolve(file.path, callee.slice(8));
      const f = p && this.byPath.get(p);
      return f ? { kind: 'file', file: f } : { kind: 'external', spec: callee.slice(8) };
    }
    const jsx = /^<([\w]+)/.exec(callee);
    if (jsx) {
      const b = this.binding(file, jsx[1]!);
      return b?.file ? (this.fnIn(b.file, [b.imported, jsx[1]!]) ?? { kind: 'file', file: b.file }) : undefined;
    }
    const isNew = callee.startsWith('new ');
    const parts = callee.replace(/^new /, '').split('.');
    let [head = ''] = parts;
    let rest = parts.slice(1);
    const cls = inFn.includes('.') ? inFn.split('.')[0]! : '';

    if (head === 'this') {
      if (rest.length === 1) return this.fnIn(file, [`${cls}.${rest[0]}`]);
      const type = file.props[`${cls}.${rest[0]}`];
      if (!type) return undefined;
      // An injected Prisma/ORM client: this.prisma.user.findMany()
      if (rest.length === 3) return this.dataOp(this.entityNamed(rest[1]!), rest[2]);
      head = type.split('.')[0]!;
      rest = rest.slice(1);
    }
    const method = rest[rest.length - 1];
    // prisma.user.findMany(), db.users.find()
    if (rest.length === 2 && /prisma|db|client|tx/i.test(head)) {
      const hit = this.dataOp(this.entityNamed(rest[0]!), method);
      if (hit) return hit;
    }
    const localEntity = file.entities.find((e) => e.variable === head);
    if (localEntity)
      return isNew
        ? { kind: 'entity', entity: localEntity, op: 'writes', method: 'new' }
        : this.dataOp(localEntity, method);

    const instance = file.instances[head];
    const b = this.binding(file, head) ?? (instance ? this.binding(file, instance.split('.')[0]!) : undefined);
    if (!b) {
      const name = instance ?? head;
      return this.fnIn(file, method ? [`${name}.${method}`] : [name]);
    }
    if (!b.file) return { kind: 'external', spec: b.spec };
    const entity =
      b.file.entities.find((e) => e.variable === b.imported || e.name === b.imported) ??
      (b.imported === 'default' ? b.file.entities[0] : undefined);
    if (entity) return isNew ? { kind: 'entity', entity, op: 'writes', method: 'new' } : this.dataOp(entity, method);
    if (isNew) return this.fnIn(b.file, [`${b.imported}.constructor`]) ?? { kind: 'file', file: b.file };
    if (!method) return this.fnIn(b.file, [b.imported, head]) ?? { kind: 'file', file: b.file };
    const className = b.file.instances[b.imported];
    return (
      this.fnIn(b.file, [`${className ?? b.imported}.${method}`, method, `default.${method}`], method) ?? {
        kind: 'file',
        file: b.file,
      }
    );
  }
}
