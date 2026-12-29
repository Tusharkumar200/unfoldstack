import { z } from 'zod';
import { ArchEdge, ArchNode, DriftReport, Evidence, Finding, ImpactReport, ReviewReport, Technology } from './model';
import { Arrangement, Board, BoardFormat, Sketch, Structure } from './board';
import { Diagram, DiagramEdits, ExportFormat, StyleId, ViewRequest } from './diagram';

export const ProviderId = z.enum(['anthropic', 'openai', 'gemini', 'groq', 'openrouter', 'ollama', 'custom']);
export type ProviderId = z.infer<typeof ProviderId>;

export const AiTask = z.enum(['enrich', 'impact', 'review', 'design', 'sketch', 'structure']);
export type AiTask = z.infer<typeof AiTask>;

export const Screen = z.enum([
  'welcome',
  'overview',
  'architecture',
  'draw',
  'impact',
  'drift',
  'review',
  'onboarding',
  'design',
  'documents',
  'provider',
]);
export type Screen = z.infer<typeof Screen>;

export const ProjectSummary = z.object({
  name: z.string(),
  summary: z.string().optional(),
  summaryStatus: z.string().optional(),
  createdAt: z.string(),
  commit: z.string().optional(),
  filesScanned: z.number(),
  technologies: z.array(Technology),
  counts: z.object({
    modules: z.number(),
    endpoints: z.number(),
    entities: z.number(),
    components: z.number(),
    integrations: z.number(),
    edges: z.number(),
    inferred: z.number(),
  }),
  /** Counts of checks that actually ran. */
  health: z.object({ cycles: z.number(), high: z.number(), medium: z.number(), low: z.number(), rules: z.number() }),
  findings: z.array(Finding),
  workflows: z.array(z.object({ id: z.string(), name: z.string(), auth: z.boolean(), steps: z.number() })),
  modules: z.array(z.object({ id: z.string(), name: z.string() })),
  unknowns: z.array(z.string()),
});
export type ProjectSummary = z.infer<typeof ProjectSummary>;

export const TourStep = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  points: z.array(z.object({ text: z.string(), evidence: Evidence.optional() })),
  view: ViewRequest.optional(),
  status: z.enum(['detected', 'inferred']),
});
export type TourStep = z.infer<typeof TourStep>;

export const ProviderState = z.object({
  provider: ProviderId,
  model: z.string(),
  baseUrl: z.string(),
  hasKey: z.boolean(),
  needsKey: z.boolean(),
  defaults: z.record(
    ProviderId,
    z.object({ name: z.string(), model: z.string(), baseUrl: z.string(), remote: z.boolean() }),
  ),
});
export type ProviderState = z.infer<typeof ProviderState>;

export const AppState = z.object({
  workspace: z.object({ name: z.string(), trusted: z.boolean(), git: z.boolean() }).nullable(),
  project: ProjectSummary.nullable(),
  design: ProjectSummary.nullable(),
  hasBaseline: z.boolean(),
  /** Source files changed after the last analysis. */
  stale: z.boolean(),
  busy: z.object({ label: z.string(), done: z.number(), total: z.number() }).nullable(),
  ai: ProviderState,
  exclusions: z.array(z.string()),
  outputDir: z.string(),
  /** Unset until the user picks one. */
  style: StyleId.optional(),
});
export type AppState = z.infer<typeof AppState>;

/** What will leave the machine, shown to the user before anything is sent. */
export const ContextPreview = z.object({
  id: z.string(),
  task: AiTask,
  provider: z.string(),
  model: z.string(),
  remote: z.boolean(),
  destination: z.string(),
  estimatedTokens: z.number(),
  files: z.array(z.object({ file: z.string(), chars: z.number() })),
  redactions: z.number(),
  payload: z.string(),
});
export type ContextPreview = z.infer<typeof ContextPreview>;

export const DesignQuestion = z.object({ question: z.string(), why: z.string() });
export const DesignBrief = z.object({
  functional: z.array(z.string()),
  nonFunctional: z.array(z.string()),
  assumptions: z.array(z.string()),
  decisions: z.array(z.object({ decision: z.string(), reason: z.string() })),
});
export type DesignBrief = z.infer<typeof DesignBrief>;

export const NodeDetail = z.object({
  node: ArchNode,
  incoming: z.array(z.object({ edge: ArchEdge, name: z.string() })),
  outgoing: z.array(z.object({ edge: ArchEdge, name: z.string() })),
});
export type NodeDetail = z.infer<typeof NodeDetail>;

const none = z.object({}).default({});
const ok = z.object({ ok: z.literal(true) });

/** Every call the webview may make. The host validates params with these before acting. */
export const METHODS = {
  'app.state': { params: none, result: AppState },
  'project.analyze': { params: z.object({ force: z.boolean().default(false) }), result: AppState },
  'project.cancel': { params: none, result: ok },
  'view.get': { params: z.object({ request: ViewRequest, style: StyleId }), result: Diagram },
  /** Replaces everything the user changed about this diagram. */
  'view.saveEdits': { params: z.object({ request: ViewRequest, edits: DiagramEdits }), result: ok },
  'style.set': { params: z.object({ style: StyleId }), result: ok },
  'view.mermaid': { params: ViewRequest, result: z.object({ text: z.string() }) },
  'node.get': {
    params: z.object({ model: z.enum(['project', 'design']).default('project'), id: z.string() }),
    result: NodeDetail,
  },
  'node.search': {
    params: z.object({ model: z.enum(['project', 'design']).default('project'), query: z.string().max(200) }),
    result: z.array(z.object({ id: z.string(), name: z.string(), type: z.string(), file: z.string().optional() })),
  },
  'source.open': { params: z.object({ file: z.string().max(1000), line: z.number().int().positive() }), result: ok },
  'impact.run': { params: z.object({ base: z.string().max(200).default('HEAD') }), result: ImpactReport },
  'drift.run': { params: none, result: DriftReport },
  'drift.saveBaseline': { params: none, result: z.object({ saved: z.boolean() }) },
  'review.run': { params: z.object({ scope: z.enum(['project', 'changes']) }), result: ReviewReport },
  'rules.open': { params: none, result: ok },
  'onboarding.get': { params: none, result: z.array(TourStep) },
  'export.diagram': {
    params: z.object({ requests: z.array(ViewRequest).min(1).max(20), format: ExportFormat, style: StyleId }),
    result: z.object({ files: z.array(z.string()) }),
  },
  'export.document': {
    params: z.object({
      document: z.enum(['architecture', 'onboarding', 'impact', 'drift', 'review', 'design', 'model']),
    }),
    result: z.object({ files: z.array(z.string()) }),
  },
  'board.list': { params: none, result: z.array(z.object({ id: z.string(), name: z.string() })) },
  'board.get': { params: z.object({ id: Board.shape.id }), result: Board },
  'board.save': { params: z.object({ board: Board }), result: ok },
  /** Asks first, in a native dialog. */
  'board.delete': { params: z.object({ id: Board.shape.id }), result: z.object({ deleted: z.boolean() }) },
  'board.arrange': {
    params: z.object({ board: Board, parents: z.record(Board.shape.id, Board.shape.id).optional() }),
    result: Arrangement,
  },
  'board.export': {
    params: z.object({ board: Board, format: BoardFormat }),
    result: z.object({ files: z.array(z.string()) }),
  },
  'files.reveal': { params: z.object({ file: z.string().max(1000) }), result: ok },
  'settings.open': { params: z.object({ key: z.enum(['exclude', 'outputDirectory']) }), result: ok },
  'ai.configure': {
    params: z.object({ provider: ProviderId, model: z.string().max(200), baseUrl: z.string().max(500) }),
    result: AppState,
  },
  /** Opens a native password box in the extension host. The key never reaches the webview. */
  'ai.setKey': { params: none, result: AppState },
  'ai.removeKey': { params: none, result: AppState },
  'ai.test': { params: none, result: z.object({ message: z.string() }) },
  'ai.models': { params: none, result: z.array(z.string()) },
  'ai.prepare': {
    params: z.object({
      task: AiTask,
      idea: z.string().max(20000).optional(),
      answers: z.array(z.object({ question: z.string(), answer: z.string().max(4000) })).optional(),
      board: Board.optional(),
    }),
    result: ContextPreview,
  },
  'ai.run': {
    params: z.object({ previewId: z.string() }),
    result: z.object({
      message: z.string(),
      questions: z.array(DesignQuestion).optional(),
      brief: DesignBrief.optional(),
      impact: ImpactReport.optional(),
      review: ReviewReport.optional(),
      sketch: Sketch.optional(),
      structure: z.object({ boardId: Board.shape.id, changes: Structure }).optional(),
    }),
  },
} as const;

export type Method = keyof typeof METHODS;
export type Params<M extends Method> = z.input<(typeof METHODS)[M]['params']>;
export type ParsedParams<M extends Method> = z.output<(typeof METHODS)[M]['params']>;
export type Result<M extends Method> = z.output<(typeof METHODS)[M]['result']>;

export const RequestMessage = z.object({
  kind: z.literal('request'),
  id: z.number().int(),
  method: z.string().refine((m): m is Method => Object.hasOwn(METHODS, m), 'Unknown method'),
  params: z.unknown(),
});

export const HostMessage = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('response'), id: z.number(), ok: z.literal(true), result: z.unknown() }),
  z.object({ kind: z.literal('response'), id: z.number(), ok: z.literal(false), error: z.string() }),
  z.object({ kind: z.literal('state'), state: AppState }),
  z.object({ kind: z.literal('navigate'), screen: Screen, view: ViewRequest.optional(), run: z.boolean().optional() }),
]);
export type HostMessage = z.infer<typeof HostMessage>;
