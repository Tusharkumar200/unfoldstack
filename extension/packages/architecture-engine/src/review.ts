import {
  RuleFile,
  type ArchitectureModel,
  type ArchNode,
  type Finding,
  type NodeType,
  type ReviewReport,
  type Rule,
} from '@unfoldstack/shared';
import { describe, findCycles, globToRegExp, nodeMap } from './graph';

export const DEFAULT_RULES: RuleFile = RuleFile.parse({
  version: 1,
  rules: [
    {
      id: 'controllers-no-queries',
      type: 'forbid-data-access',
      from: ['controller', 'route'],
      severity: 'medium',
      description: 'Controllers and routes must not contain database queries.',
    },
    {
      id: 'ui-no-models',
      type: 'forbid-dependency',
      from: ['component', 'page'],
      to: ['model', 'entity'],
      severity: 'high',
      description: 'Frontend components must not access database models.',
    },
    {
      id: 'services-below-controllers',
      type: 'forbid-dependency',
      from: ['service', 'model'],
      to: ['controller', 'route'],
      severity: 'medium',
      description: 'Services and models must not depend on controllers or routes.',
    },
    {
      id: 'writes-need-auth',
      type: 'require-middleware',
      path: '/**',
      middleware: 'auth|protect|session|jwt|guard|verify|passport',
      except: ['**/login', '**/signin', '**/register', '**/signup', '**/webhook*', '**/webhooks/**', '**/health*'],
      severity: 'high',
      description: 'Endpoints that change data must use authentication middleware.',
    },
    {
      id: 'no-cycles',
      type: 'no-cycles',
      severity: 'medium',
      description: 'Modules must not import each other in a circle.',
    },
    {
      id: 'no-duplicate-endpoints',
      type: 'no-duplicate-endpoints',
      severity: 'high',
      description: 'An endpoint must be registered once.',
    },
    {
      id: 'consistent-paths',
      type: 'consistent-paths',
      severity: 'low',
      description: 'Endpoint paths must use one word style.',
    },
    {
      id: 'max-dependencies',
      type: 'max-dependencies',
      max: 20,
      severity: 'low',
      description: 'A file should not import more than 20 other project files.',
    },
  ],
});

const matches = (sel: NodeType[] | string, n: ArchNode | undefined) => {
  if (!n || n.type === 'test') return false;
  if (Array.isArray(sel)) return sel.includes(n.type);
  return n.id.startsWith('file:') && globToRegExp(sel).test(n.id.slice(5));
};

export function reviewModel(
  model: ArchitectureModel,
  rules: Rule[],
  scope: 'project' | 'changes',
  changedFiles: string[] = [],
  now = new Date(),
): ReviewReport {
  const nodes = nodeMap(model);
  const findings: Finding[] = [];
  const name = (id: string) => describe(nodes.get(id), id);
  const add = (r: Rule, key: string, f: Pick<Finding, 'title' | 'detail' | 'nodes' | 'evidence' | 'suggestion'>) =>
    findings.push({ ...f, id: `${r.id}:${key}`, rule: r.id, severity: r.severity, source: 'static' });
  const checked: string[] = [];

  for (const r of rules) {
    if (r.type === 'ai') continue;
    checked.push(r.id);
    switch (r.type) {
      case 'forbid-data-access': {
        const byFile = new Map<string, { entities: Set<string>; evidence: Finding['evidence'] }>();
        for (const e of model.edges) {
          if ((e.kind !== 'reads' && e.kind !== 'writes') || !matches(r.from, nodes.get(e.from))) continue;
          const g = byFile.get(e.from) ?? { entities: new Set(), evidence: [] };
          g.entities.add(nodes.get(e.to)!.name);
          g.evidence.push(...e.evidence);
          byFile.set(e.from, g);
        }
        for (const [id, g] of byFile)
          add(r, id, {
            title: `${name(id)} queries ${[...g.entities].join(', ')} directly`,
            detail: r.description,
            nodes: [id, ...[...g.entities].map((x) => `entity:${x}`)],
            evidence: g.evidence.slice(0, 6),
            suggestion: `Move the ${[...g.entities].join(' and ')} queries into a service, and call that service from here.`,
          });
        break;
      }
      case 'forbid-dependency':
        for (const e of model.edges) {
          if (
            e.label === 'defines' ||
            e.label === 'registers' ||
            e.label === 'types only' ||
            e.kind === 'requests' ||
            e.kind === 'handles'
          )
            continue;
          if (!matches(r.from, nodes.get(e.from)) || !matches(r.to, nodes.get(e.to))) continue;
          // An import and the calls through it are one problem.
          if (findings.some((f) => f.id === `${r.id}:${e.from}>${e.to}`)) continue;
          add(r, `${e.from}>${e.to}`, {
            title: `${name(e.from)} depends on ${name(e.to)}`,
            detail: r.description,
            nodes: [e.from, e.to],
            evidence: e.evidence.slice(0, 3),
            suggestion: 'Route this through an allowed layer, or move the shared code somewhere both sides may use.',
          });
        }
        break;
      case 'require-middleware': {
        const path = globToRegExp(r.path);
        const except = r.except.map(globToRegExp);
        const guard = new RegExp(r.middleware, 'i');
        const writes = r.id === 'writes-need-auth';
        for (const n of model.nodes) {
          if (n.type !== 'endpoint') continue;
          const [method = '', p = ''] = n.name.split(' ');
          if (writes && !/^(?:POST|PUT|PATCH|DELETE)$/.test(method)) continue;
          if (!path.test(p) || except.some((x) => x.test(p)) || n.guards?.some((g) => guard.test(g))) continue;
          // Handlers may check the session themselves (common in Next.js).
          const inline = model.workflows
            .find((w) => w.id === n.id)
            ?.steps.some((s) => guard.test(s.label) && s.kind === 'calls');
          if (inline) continue;
          add(r, n.id, {
            title: `${n.name} has no authentication middleware`,
            detail: n.guards?.length
              ? `Found only: ${n.guards.join(', ')}. ${r.description}`
              : `No middleware found on this route. ${r.description}`,
            nodes: [n.id],
            evidence: n.evidence.slice(0, 2),
            suggestion: `Add the authentication middleware to this route, or list the path under "except" for rule "${r.id}" if it is public on purpose.`,
          });
        }
        break;
      }
      case 'no-cycles':
        for (const c of findCycles(model)) {
          const loop = [...c, c[0]!];
          const evidence = c.flatMap(
            (id, i) =>
              model.edges
                .find((e) => e.kind === 'imports' && e.from === id && e.to === loop[i + 1])
                ?.evidence.slice(0, 1) ?? [],
          );
          add(r, c.join('>'), {
            title: `${c.length} files import each other in a circle`,
            detail: loop.map(name).join(' > '),
            nodes: c,
            evidence,
            suggestion: 'Move what they share into a third file that neither of them is imported by.',
          });
        }
        break;
      case 'max-dependencies': {
        const count = new Map<string, number>();
        for (const e of model.edges)
          if (e.kind === 'imports' && nodes.get(e.from)?.type !== 'test')
            count.set(e.from, (count.get(e.from) ?? 0) + 1);
        for (const [id, n] of count)
          if (n > r.max)
            add(r, id, {
              title: `${name(id)} imports ${n} project files`,
              detail: r.description,
              nodes: [id],
              evidence: nodes.get(id)!.evidence.slice(0, 1),
              suggestion: 'Split it by responsibility.',
            });
        break;
      }
      case 'no-duplicate-endpoints':
        for (const n of model.nodes)
          if (n.type === 'endpoint' && n.evidence.length > 1)
            add(r, n.id, {
              title: `${n.name} is registered ${n.evidence.length} times`,
              detail: 'Only the first registration normally answers requests.',
              nodes: [n.id],
              evidence: n.evidence,
              suggestion: 'Remove the registrations that never run.',
            });
        break;
      case 'consistent-paths': {
        const styles = new Map<string, ArchNode[]>();
        for (const n of model.nodes) {
          if (n.type !== 'endpoint') continue;
          for (const s of n.name.split(' ')[1]!.split('/')) {
            if (!s || s.startsWith(':')) continue;
            const style = /-/.test(s)
              ? 'kebab-case'
              : /_/.test(s)
                ? 'snake_case'
                : /[a-z][A-Z]/.test(s)
                  ? 'camelCase'
                  : '';
            if (style) styles.set(style, [...new Set([...(styles.get(style) ?? []), n])]);
          }
        }
        if (styles.size > 1) {
          const [main, ...others] = [...styles].sort((a, b) => b[1].length - a[1].length);
          for (const [style, ns] of others)
            add(r, style, {
              title: `${ns.length} endpoint path${ns.length > 1 ? 's use' : ' uses'} ${style} while most use ${main![0]}`,
              detail: ns.map((n) => n.name).join(', '),
              nodes: ns.map((n) => n.id),
              evidence: ns.flatMap((n) => n.evidence.slice(0, 1)).slice(0, 6),
              suggestion: `Pick ${main![0]} for new endpoints. Renaming existing ones breaks callers, so keep redirects.`,
            });
        }
      }
    }
  }
  const changed = new Set(changedFiles);
  const order = { high: 0, medium: 1, low: 2 };
  return {
    createdAt: now.toISOString(),
    scope,
    rulesChecked: checked,
    findings: findings
      .filter(
        (f) =>
          scope === 'project' ||
          f.evidence.some((e) => changed.has(e.file)) ||
          f.nodes.some((n) => changed.has(n.slice(5))),
      )
      .sort((a, b) => order[a.severity] - order[b.severity]),
  };
}
