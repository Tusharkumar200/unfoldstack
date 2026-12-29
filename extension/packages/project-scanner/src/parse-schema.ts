import type { EntityField } from '@unfoldstack/shared';
import type { EntityFact } from './facts';

export function parsePrisma(text: string): { entities: EntityFact[]; provider?: string } {
  const lines = text.split(/\r?\n/);
  const entities: EntityFact[] = [];
  const names = new Set([...text.matchAll(/^\s*model\s+(\w+)\s*\{/gm)].map((m) => m[1]!));
  const pendingFks: { entity: EntityFact; fk: string; to: string }[] = [];
  let current: EntityFact | undefined;
  lines.forEach((raw, i) => {
    const line = raw.replace(/\/\/.*$/, '').trim();
    const open = /^model\s+(\w+)\s*\{/.exec(line);
    if (open) {
      current = { name: open[1]!, variable: open[1]!, line: i + 1, fields: [], technology: 'Prisma' };
      entities.push(current);
      return;
    }
    if (line === '}') current = undefined;
    if (!current || !line || line.startsWith('@@')) return;
    const m = /^(\w+)\s+(\w+)(\[\])?(\?)?/.exec(line);
    if (!m) return;
    const [, name, type, list, optional] = m;
    if (names.has(type!)) {
      // Relation field: attach the reference to its scalar foreign key when declared.
      const fk = /@relation\([^)]*fields:\s*\[(\w+)/.exec(line)?.[1];
      const target = current.fields.find((f) => f.name === fk);
      if (target) Object.assign(target, { key: 'FK', references: type });
      else if (fk) pendingFks.push({ entity: current, fk, to: type! });
      return;
    }
    const field: EntityField = {
      name: name!,
      type: type! + (list ?? ''),
      required: !optional && !list,
      unique: /@unique\b/.test(line),
    };
    if (/@id\b/.test(line)) field.key = 'PK';
    current.fields.push(field);
  });
  for (const p of pendingFks) {
    const f = p.entity.fields.find((x) => x.name === p.fk);
    if (f) Object.assign(f, { key: 'FK', references: p.to });
  }
  const provider = /datasource\s+\w+\s*\{[^}]*provider\s*=\s*"(\w+)"/.exec(text)?.[1];
  return provider ? { entities, provider } : { entities };
}

const ident = (s: string) =>
  s
    .replace(/["`[\]]/g, '')
    .split('.')
    .pop()!;

/** CREATE TABLE statements. Splits on top-level commas so NUMERIC(10,2) survives. */
export function parseSql(text: string): EntityFact[] {
  const out: EntityFact[] = [];
  const clean = text
    .replace(/--[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?([\w."`[\]]+)\s*\(/gi;
  for (let m = re.exec(clean); m; m = re.exec(clean)) {
    let depth = 1;
    let i = re.lastIndex;
    let part = '';
    const parts: string[] = [];
    for (; i < clean.length && depth > 0; i++) {
      const c = clean[i]!;
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (depth === 0) break;
      if (c === ',' && depth === 1) {
        parts.push(part);
        part = '';
      } else part += c;
    }
    parts.push(part);
    const fields: EntityField[] = [];
    for (const p of parts.map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
      const pk = /^(?:constraint \S+ )?primary key\s*\(([^)]+)\)/i.exec(p);
      const fk = /^(?:constraint \S+ )?foreign key\s*\(([^)]+)\)\s*references\s+([\w."`[\]]+)/i.exec(p);
      if (pk) {
        for (const c of pk[1]!.split(',')) {
          const f = fields.find((x) => x.name === ident(c.trim()));
          if (f) f.key = 'PK';
        }
        continue;
      }
      if (fk) {
        const f = fields.find((x) => x.name === ident(fk[1]!.trim()));
        if (f) Object.assign(f, { key: 'FK', references: ident(fk[2]!) });
        continue;
      }
      if (/^(?:unique|check|index|key|constraint|exclude)\b/i.test(p)) continue;
      const c = /^([\w"`[\]]+)\s+([\w]+(?:\s*\([^)]*\))?)/.exec(p);
      if (!c) continue;
      const f: EntityField = {
        name: ident(c[1]!),
        type: c[2]!.toLowerCase(),
        required: /not null|primary key/i.test(p),
        unique: /\bunique\b/i.test(p),
      };
      if (/primary key/i.test(p)) f.key = 'PK';
      const ref = /references\s+([\w."`[\]]+)/i.exec(p);
      if (ref) Object.assign(f, { key: 'FK', references: ident(ref[1]!) });
      fields.push(f);
    }
    const name = ident(m[1]!);
    out.push({ name, variable: name, line: clean.slice(0, m.index).split('\n').length, fields, technology: 'SQL' });
    re.lastIndex = i;
  }
  return out;
}
