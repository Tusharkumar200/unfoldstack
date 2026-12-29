#!/usr/bin/env node
// Checks an architecture JSON file against its format and the project it describes. Reads files only.
// Usage: node check.mjs <architecture.json> [project root]
import { readFileSync } from 'node:fs';
import path from 'node:path';

const [file, root] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node check.mjs <architecture.json> [project root]');
  process.exit(2);
}
const TYPES = 'actor application module page component endpoint route controller service middleware model entity utility config test source database integration infrastructure'.split(' ');
const KINDS = 'imports calls handles guards reads writes references requests integrates hosts uses'.split(' ');
const CATEGORIES = 'language framework database auth integration testing tooling infrastructure'.split(' ');
const STATUSES = ['detected', 'inferred', 'recommended'];
const problems = [];
const bad = (m) => problems.push(m);

let model;
try {
  model = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`Could not read ${file}: ${e.message}`);
  process.exit(1);
}
const list = (key) => (Array.isArray(model[key]) ? model[key] : (bad(`"${key}" must be a list`), []));
const lines = new Map();
const lineCount = (f) => {
  if (!lines.has(f)) {
    const full = path.resolve(root, f);
    const inside = !path.relative(path.resolve(root), full).startsWith('..') && !path.isAbsolute(f);
    try {
      lines.set(f, inside ? readFileSync(full, 'utf8').split('\n').length : -1);
    } catch {
      lines.set(f, 0);
    }
  }
  return lines.get(f);
};
function evidence(items, where, needed) {
  if (!Array.isArray(items)) return bad(`${where}: "evidence" must be a list`);
  if (needed && !items.length) bad(`${where}: marked detected but cites no source`);
  for (const e of items) {
    if (typeof e?.file !== 'string' || !Number.isInteger(e.line) || e.line < 1) {
      bad(`${where}: evidence needs a file and a line of 1 or more`);
      continue;
    }
    if (e.text && e.text.length > 240) bad(`${where}: evidence text is over 240 characters`);
    if (!root) continue;
    const n = lineCount(e.file);
    if (n === -1) bad(`${where}: ${e.file} is outside the project`);
    else if (n === 0) bad(`${where}: ${e.file} does not exist`);
    else if (e.line > n) bad(`${where}: ${e.file} has ${n} lines, but line ${e.line} is cited`);
  }
}
const claim = (x, where, needed = true) => {
  if (!STATUSES.includes(x.status)) bad(`${where}: unknown status "${x.status}"`);
  if ('confidence' in x && !(x.confidence >= 0 && x.confidence <= 1)) bad(`${where}: confidence must be from 0 to 1`);
  evidence(x.evidence, where, needed && x.status === 'detected');
};

if (model.schemaVersion !== 1) bad('"schemaVersion" must be 1');
if (typeof model.name !== 'string' || !model.name) bad('"name" is missing');
if (!['scan', 'design'].includes(model.origin)) bad('"origin" must be "scan" or "design"');
if (Number.isNaN(Date.parse(model.createdAt))) bad('"createdAt" must be a date');
if (!Number.isInteger(model.filesScanned) || model.filesScanned < 0) bad('"filesScanned" must be a whole number');
for (const t of list('technologies')) {
  if (!CATEGORIES.includes(t.category)) bad(`Technology ${t.name}: unknown category "${t.category}"`);
  evidence(t.evidence, `Technology ${t.name}`, model.origin === 'scan');
}
const ids = new Set();
for (const n of list('nodes')) {
  const where = `Component ${n.id}`;
  if (!n.id || !n.name) bad(`${where}: needs an id and a name`);
  if (ids.has(n.id)) bad(`${where}: duplicate id`);
  ids.add(n.id);
  if (!TYPES.includes(n.type)) bad(`${where}: unknown type "${n.type}"`);
  if (!('confidence' in n)) bad(`${where}: "confidence" is missing`);
  if (model.origin === 'design' && n.status !== 'recommended') bad(`${where}: everything in a design is "recommended"`);
  claim(n, where, n.type !== 'module');
}
for (const n of list('nodes')) if (n.parent && !ids.has(n.parent)) bad(`Component ${n.id}: parent ${n.parent} is not listed`);
const edges = new Set();
for (const e of list('edges')) {
  const where = `Relationship ${e.id}`;
  if (!e.id || edges.has(e.id)) bad(`${where}: missing or duplicate id`);
  edges.add(e.id);
  if (!KINDS.includes(e.kind)) bad(`${where}: unknown kind "${e.kind}"`);
  if (!('confidence' in e)) bad(`${where}: "confidence" is missing`);
  for (const end of [e.from, e.to]) if (!ids.has(end)) bad(`${where}: ${end} is not a listed component`);
  claim(e, where);
}
for (const w of list('workflows')) {
  if (!Array.isArray(w.steps)) bad(`Workflow ${w.id}: "steps" must be a list`);
  for (const [i, s] of (w.steps ?? []).entries()) {
    const where = `Workflow ${w.id}, step ${i + 1}`;
    if (!KINDS.includes(s.kind)) bad(`${where}: unknown kind "${s.kind}"`);
    for (const end of [s.from, s.to]) if (!ids.has(end)) bad(`${where}: ${end} is not a listed component`);
    claim(s, where);
  }
}
for (const v of list('envNames')) evidence(v.evidence, `Variable ${v.name}`, true);
list('unknowns');

if (problems.length) {
  console.log(`${problems.length} problem${problems.length === 1 ? '' : 's'}:`);
  for (const p of problems.slice(0, 100)) console.log(`- ${p}`);
  process.exit(1);
}
console.log(`Valid: ${ids.size} components, ${edges.size} relationships, ${model.workflows.length} workflows.${root ? ' Every cited line exists.' : ' Pass the project root to check citations too.'}`);
