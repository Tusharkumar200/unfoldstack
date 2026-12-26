import { z } from 'zod';
import { EntityField, Evidence, FactStatus, NodeType } from './model';

export const ViewId = z.enum([
  'high-level',
  'low-level',
  'c4-context',
  'c4-container',
  'c4-component',
  'modules',
  'er',
  'api-flow',
  'auth-flow',
  'sequence',
  'deployment',
  'data-flow',
  'impact',
]);
export type ViewId = z.infer<typeof ViewId>;

export const VIEW_INFO: Record<ViewId, { title: string; hint: string }> = {
  'high-level': {
    title: 'System overview',
    hint: 'Layers and how they talk to each other. Links inside a layer are in Module dependencies.',
  },
  'low-level': { title: 'File structure', hint: 'Every source file, grouped by module' },
  'c4-context': { title: 'C4 context', hint: 'The system, its users, and outside services' },
  'c4-container': { title: 'C4 containers', hint: 'Deployable apps and data stores' },
  'c4-component': { title: 'C4 components', hint: 'Building blocks inside each app' },
  modules: { title: 'Module dependencies', hint: 'Which folders import which' },
  er: { title: 'Database entities', hint: 'Entities, fields, and references' },
  'api-flow': { title: 'API flow', hint: 'Endpoints through to the data they touch' },
  'auth-flow': { title: 'Authentication flow', hint: 'What happens at sign-in' },
  sequence: { title: 'Request sequence', hint: 'One request, call by call' },
  deployment: { title: 'Deployment', hint: 'Containers, hosting, and pipelines found in config' },
  'data-flow': { title: 'Data flow', hint: 'Who reads and writes each entity' },
  impact: { title: 'Change impact', hint: 'What your uncommitted changes can reach' },
};

export const Point = z.object({ x: z.number(), y: z.number() });
export type Point = z.infer<typeof Point>;

export const DiagramNode = z.object({
  id: z.string(),
  type: NodeType,
  title: z.string(),
  subtitle: z.string().optional(),
  status: FactStatus,
  group: z.string().optional(),
  fields: z.array(EntityField).optional(),
  /** Set in impact views. */
  emphasis: z.enum(['changed', 'direct', 'indirect']).optional(),
  evidence: Evidence.optional(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export type DiagramNode = z.infer<typeof DiagramNode>;

export const DiagramEdge = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
  status: FactStatus,
  points: z.array(Point),
  /** Center of the label, chosen by the layout engine to avoid collisions. */
  labelAt: Point.optional(),
  evidence: Evidence.optional(),
});
export type DiagramEdge = z.infer<typeof DiagramEdge>;

export const DiagramGroup = z.object({
  id: z.string(),
  title: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export type DiagramGroup = z.infer<typeof DiagramGroup>;

export const Diagram = z.object({
  view: ViewId,
  kind: z.enum(['graph', 'sequence']),
  title: z.string(),
  /** Facts for the title block. */
  project: z.string(),
  revision: z.string(),
  filesScanned: z.number(),
  nodes: z.array(DiagramNode),
  edges: z.array(DiagramEdge),
  groups: z.array(DiagramGroup),
  /** Top-left corner of the drawing; negative once nodes are dragged past zero. */
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  /** Nodes left out because the view was too large. */
  omitted: z.number(),
  omittedEdges: z.number(),
  /** Why the diagram is empty, when it is. */
  empty: z.string().optional(),
});
export type Diagram = z.infer<typeof Diagram>;

export const LayoutOverride = z.object({
  positions: z.record(z.string(), Point).default({}),
  hidden: z.array(z.string()).default([]),
});
export type LayoutOverride = z.infer<typeof LayoutOverride>;

export const ViewRequest = z.object({
  view: ViewId,
  model: z.enum(['project', 'design']).default('project'),
  workflow: z.string().optional(),
  /** Limit to one module (and what it touches). */
  focus: z.string().optional(),
});
export type ViewRequest = z.infer<typeof ViewRequest>;
export const viewKey = (r: ViewRequest) => [r.model, r.view, r.workflow ?? '', r.focus ?? ''].join('~');

export const ExportFormat = z.enum(['png', 'svg', 'pdf', 'pptx', 'gif', 'mermaid']);
export type ExportFormat = z.infer<typeof ExportFormat>;
export const Theme = z.enum(['light', 'dark']);
export type Theme = z.infer<typeof Theme>;
