import type { EntityField } from '@unfoldstack/shared';

/** Bump when extraction changes, so cached facts are discarded. */
export const FACTS_VERSION = 1;

export interface ImportFact {
  spec: string;
  line: number;
  /** local name -> imported name ("default", "*", or the export's name) */
  names: Record<string, string>;
  reexport: boolean;
  typeOnly: boolean;
}
export interface CallFact {
  callee: string;
  line: number;
}
export interface FunctionFact {
  name: string;
  line: number;
  endLine: number;
  calls: CallFact[];
}
export interface RouteFact {
  method: string;
  path: string;
  line: number;
  receiver: string;
  /** Handler expressions in order; the last one is the handler, earlier ones are middleware. */
  handlers: string[];
}
export interface MountFact {
  receiver: string;
  path: string;
  line: number;
  args: string[];
}
export interface ClientCallFact {
  method: string;
  path: string;
  line: number;
  fn: string;
}
export interface EntityFact {
  name: string;
  /** Variable that holds the model, used to resolve data access. */
  variable: string;
  line: number;
  fields: EntityField[];
  technology: string;
}
export interface SqlFact {
  table: string;
  write: boolean;
  line: number;
  fn: string;
}
export interface FileFacts {
  path: string;
  lines: number;
  imports: ImportFact[];
  exports: string[];
  functions: FunctionFact[];
  routes: RouteFact[];
  mounts: MountFact[];
  clientCalls: ClientCallFact[];
  entities: EntityFact[];
  sql: SqlFact[];
  env: { name: string; line: number }[];
  uiRoutes: { path: string; component: string; line: number }[];
  /** "Class.prop" -> type name, from constructor injection or `this.x = new X()`. */
  props: Record<string, string>;
  /** variable -> class name, from `const x = new X()` */
  instances: Record<string, string>;
  hasJsx: boolean;
  /** Redacted source text for lines used as evidence. */
  snippets: Record<number, string>;
}

export const emptyFacts = (path: string): FileFacts => ({
  path,
  lines: 0,
  imports: [],
  exports: [],
  functions: [],
  routes: [],
  mounts: [],
  clientCalls: [],
  entities: [],
  sql: [],
  env: [],
  uiRoutes: [],
  props: {},
  instances: {},
  hasJsx: false,
  snippets: {},
});
