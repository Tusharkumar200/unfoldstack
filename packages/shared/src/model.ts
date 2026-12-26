import { z } from 'zod';

/** How a fact entered the model. The UI encodes this as line style: solid, dashed, dotted. */
export const FactStatus = z.enum(['detected', 'inferred', 'recommended']);
export type FactStatus = z.infer<typeof FactStatus>;

export const Evidence = z.object({
  file: z.string().min(1),
  line: z.number().int().positive(),
  text: z.string().max(240).optional(),
});
export type Evidence = z.infer<typeof Evidence>;

export const NodeType = z.enum([
  'actor',
  'application',
  'module',
  'page',
  'component',
  'endpoint',
  'route',
  'controller',
  'service',
  'middleware',
  'model',
  'entity',
  'utility',
  'config',
  'test',
  'source',
  'database',
  'integration',
  'infrastructure',
]);
export type NodeType = z.infer<typeof NodeType>;

export const EntityField = z.object({
  name: z.string(),
  type: z.string(),
  required: z.boolean().default(false),
  unique: z.boolean().default(false),
  key: z.enum(['PK', 'FK']).optional(),
  references: z.string().optional(),
});
export type EntityField = z.infer<typeof EntityField>;

export const ArchNode = z.object({
  id: z.string().min(1),
  type: NodeType,
  name: z.string().min(1),
  description: z.string().optional(),
  /** Containing module or application node. */
  parent: z.string().optional(),
  status: FactStatus,
  confidence: z.number().min(0).max(1),
  evidence: z.array(Evidence),
  technology: z.string().optional(),
  /** Entity columns, present only on `entity` nodes. */
  fields: z.array(EntityField).optional(),
  /** Exported symbols, present only on file nodes. */
  exports: z.array(z.string()).optional(),
  /** Middleware names in call order, present only on `endpoint` nodes. */
  guards: z.array(z.string()).optional(),
});
export type ArchNode = z.infer<typeof ArchNode>;

export const EdgeKind = z.enum([
  'imports',
  'calls',
  'handles',
  'guards',
  'reads',
  'writes',
  'references',
  'requests',
  'integrates',
  'hosts',
  'uses',
]);
export type EdgeKind = z.infer<typeof EdgeKind>;

export const ArchEdge = z.object({
  id: z.string().min(1),
  from: z.string(),
  to: z.string(),
  kind: EdgeKind,
  label: z.string().optional(),
  status: FactStatus,
  confidence: z.number().min(0).max(1),
  evidence: z.array(Evidence),
});
export type ArchEdge = z.infer<typeof ArchEdge>;

export const WorkflowStep = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string(),
  kind: EdgeKind,
  status: FactStatus,
  evidence: z.array(Evidence),
});
export type WorkflowStep = z.infer<typeof WorkflowStep>;

export const Workflow = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  auth: z.boolean().default(false),
  steps: z.array(WorkflowStep),
});
export type Workflow = z.infer<typeof Workflow>;

export const Technology = z.object({
  name: z.string(),
  category: z.enum([
    'language',
    'framework',
    'database',
    'auth',
    'integration',
    'testing',
    'tooling',
    'infrastructure',
  ]),
  version: z.string().optional(),
  evidence: z.array(Evidence),
});
export type Technology = z.infer<typeof Technology>;

export const ArchitectureModel = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1),
    origin: z.enum(['scan', 'design']),
    summary: z.string().optional(),
    summaryStatus: FactStatus.optional(),
    createdAt: z.string(),
    commit: z.string().optional(),
    filesScanned: z.number().int().nonnegative(),
    technologies: z.array(Technology),
    nodes: z.array(ArchNode),
    edges: z.array(ArchEdge),
    workflows: z.array(Workflow),
    envNames: z.array(z.object({ name: z.string(), evidence: z.array(Evidence) })),
    /** Things the analyzer could not establish, stated in plain language. */
    unknowns: z.array(z.string()),
  })
  .superRefine((m, ctx) => {
    const ids = new Set<string>();
    for (const n of m.nodes) {
      if (ids.has(n.id)) ctx.addIssue({ code: 'custom', message: `Duplicate node id: ${n.id}` });
      ids.add(n.id);
    }
    const need = (id: string, where: string) => {
      if (!ids.has(id)) ctx.addIssue({ code: 'custom', message: `${where} refers to a missing node: ${id}` });
    };
    for (const n of m.nodes) if (n.parent) need(n.parent, `Parent of ${n.id}`);
    for (const e of m.edges) {
      need(e.from, `Edge ${e.id}`);
      need(e.to, `Edge ${e.id}`);
    }
    for (const w of m.workflows)
      for (const s of w.steps) {
        need(s.from, `Workflow ${w.id}`);
        need(s.to, `Workflow ${w.id}`);
      }
  });
export type ArchitectureModel = z.infer<typeof ArchitectureModel>;

export const edgeId = (from: string, kind: EdgeKind, to: string) => `${from}|${kind}|${to}`;

// ---------- Reports ----------

export const Severity = z.enum(['high', 'medium', 'low']);
export type Severity = z.infer<typeof Severity>;

export const Finding = z.object({
  id: z.string(),
  rule: z.string(),
  title: z.string(),
  detail: z.string(),
  severity: Severity,
  source: z.enum(['static', 'ai']),
  nodes: z.array(z.string()),
  evidence: z.array(Evidence),
  suggestion: z.string(),
});
export type Finding = z.infer<typeof Finding>;

export const ImpactItem = z.object({
  node: z.string(),
  name: z.string(),
  type: NodeType,
  distance: z.number().int().nonnegative(),
  confidence: z.number(),
  /** Node ids from the changed file to this node. */
  path: z.array(z.string()),
  reason: z.string(),
  evidence: z.array(Evidence),
});
export type ImpactItem = z.infer<typeof ImpactItem>;

export const ImpactReport = z.object({
  base: z.string(),
  createdAt: z.string(),
  changed: z.array(
    z.object({
      file: z.string(),
      change: z.enum(['added', 'modified', 'deleted', 'renamed']),
      added: z.number(),
      removed: z.number(),
      symbols: z.array(z.string()),
      node: z.string().optional(),
    }),
  ),
  direct: z.array(ImpactItem),
  indirect: z.array(ImpactItem),
  endpoints: z.array(ImpactItem),
  entities: z.array(ImpactItem),
  workflows: z.array(z.object({ id: z.string(), name: z.string() })),
  tests: z.array(z.string()),
  docs: z.array(Evidence),
  risks: z.array(Finding),
  validation: z.array(z.string()),
  narrative: z.string().optional(),
});
export type ImpactReport = z.infer<typeof ImpactReport>;

export const DriftReport = z.object({
  baselineCreatedAt: z.string(),
  baselineCommit: z.string().optional(),
  createdAt: z.string(),
  findings: z.array(Finding),
});
export type DriftReport = z.infer<typeof DriftReport>;

export const ReviewReport = z.object({
  createdAt: z.string(),
  scope: z.enum(['project', 'changes']),
  rulesChecked: z.array(z.string()),
  findings: z.array(Finding),
});
export type ReviewReport = z.infer<typeof ReviewReport>;

// ---------- Rules ----------

const ruleBase = { id: z.string().min(1), description: z.string().min(1), severity: Severity.default('medium') };
export const Rule = z.discriminatedUnion('type', [
  z.object({ ...ruleBase, type: z.literal('forbid-data-access'), from: z.array(NodeType).min(1) }),
  z.object({
    ...ruleBase,
    type: z.literal('forbid-dependency'),
    from: z.union([z.array(NodeType).min(1), z.string().min(1)]),
    to: z.union([z.array(NodeType).min(1), z.string().min(1)]),
  }),
  z.object({
    ...ruleBase,
    type: z.literal('require-middleware'),
    path: z.string().min(1),
    middleware: z.string().min(1),
    except: z.array(z.string()).default([]),
  }),
  z.object({ ...ruleBase, type: z.literal('no-cycles') }),
  z.object({ ...ruleBase, type: z.literal('max-dependencies'), max: z.number().int().positive() }),
  z.object({ ...ruleBase, type: z.literal('no-duplicate-endpoints') }),
  z.object({ ...ruleBase, type: z.literal('consistent-paths') }),
  /** Plain-language rule. Only evaluated during an AI review. */
  z.object({ ...ruleBase, type: z.literal('ai') }),
]);
export type Rule = z.infer<typeof Rule>;
export const RuleFile = z.object({ version: z.literal(1), rules: z.array(Rule) });
export type RuleFile = z.infer<typeof RuleFile>;

export const errorMessage = (e: unknown): string =>
  e instanceof z.ZodError
    ? e.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ')
    : e instanceof Error
      ? e.message
      : String(e);
