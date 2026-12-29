import type { ArchitectureModel, Evidence, Finding, ProjectSummary, TourStep } from '@unfoldstack/shared';
import type { ProjectScan } from '@unfoldstack/project-scanner';
import { findCycles, nodeMap } from './graph';

export function summarize(m: ArchitectureModel, findings: Finding[], rules: number): ProjectSummary {
  const count = (t: string) => m.nodes.filter((n) => n.type === t).length;
  const sev = (s: string) => findings.filter((f) => f.severity === s).length;
  return {
    name: m.name,
    ...(m.summary ? { summary: m.summary, summaryStatus: m.summaryStatus ?? 'inferred' } : {}),
    createdAt: m.createdAt,
    ...(m.commit ? { commit: m.commit } : {}),
    filesScanned: m.filesScanned,
    technologies: m.technologies,
    counts: {
      modules: count('module'),
      endpoints: count('endpoint'),
      entities: count('entity'),
      components: count('component') + count('page'),
      integrations: count('integration'),
      edges: m.edges.length,
      inferred: m.edges.filter((e) => e.status === 'inferred').length,
    },
    health: { cycles: findCycles(m).length, high: sev('high'), medium: sev('medium'), low: sev('low'), rules },
    findings: findings.slice(0, 6),
    workflows: m.workflows.map((w) => ({ id: w.id, name: w.name, auth: w.auth, steps: w.steps.length })),
    modules: m.nodes.filter((n) => n.type === 'module').map((n) => ({ id: n.id, name: n.name })),
    unknowns: m.unknowns.slice(0, 50),
  };
}

export function buildTour(m: ArchitectureModel, scan?: ProjectScan): TourStep[] {
  const nodes = nodeMap(m);
  const of = (...types: string[]) => m.nodes.filter((n) => types.includes(n.type));
  const point = (text: string, evidence?: Evidence) => ({ text, ...(evidence ? { evidence } : {}) });
  const top = (types: string[], max = 8) => {
    const inbound = new Map<string, number>();
    for (const e of m.edges)
      if (e.kind === 'imports' || e.kind === 'requests' || e.kind === 'handles')
        inbound.set(e.to, (inbound.get(e.to) ?? 0) + 1);
    return of(...types)
      .sort((a, b) => (inbound.get(b.id) ?? 0) - (inbound.get(a.id) ?? 0))
      .slice(0, max)
      .map((n) =>
        point(
          `${n.name}${n.description ? `: ${n.description}` : ''}${inbound.get(n.id) ? ` (used by ${inbound.get(n.id)})` : ''}`,
          n.evidence[0],
        ),
      );
  };
  const step = (
    id: string,
    title: string,
    body: string,
    points: TourStep['points'],
    view?: TourStep['view'],
    status: TourStep['status'] = 'detected',
  ): TourStep => ({ id, title, body, points, status, ...(view ? { view } : {}) });
  const apps = of('application');
  const pages = of('page');
  const comps = of('component');
  const endpoints = of('endpoint');
  const entities = of('entity');
  const integrations = of('integration');
  const tech = m.technologies.filter((t) => t.category !== 'tooling');
  const described = m.summary ?? apps.find((a) => a.description)?.description;
  const importedBy = new Set(m.edges.filter((e) => e.kind === 'imports').map((e) => e.to));
  const starts = m.nodes.filter(
    (n) =>
      n.id.startsWith('file:') &&
      !importedBy.has(n.id) &&
      /(?:^|\/)(?:index|main|server|app|App)\.[cm]?[jt]sx?$/.test(n.id),
  );
  const auth = m.technologies.filter((t) => t.category === 'auth');
  const guards = new Set(
    endpoints.flatMap((e) => (e.guards ?? []).filter((g) => /auth|protect|session|jwt|guard|verify/i.test(g))),
  );
  const guarded = endpoints.filter((e) => e.guards?.some((g) => guards.has(g)));
  const flows = [...m.workflows].sort((a, b) => b.steps.length - a.steps.length).slice(0, 6);
  const scripts =
    scan?.manifests.flatMap((x) =>
      Object.entries(x.scripts)
        .filter(([k]) => /^(?:dev|start|build|test|lint|migrate|seed)/.test(k))
        .map(([k, v]) => ({ x, k, v })),
    ) ?? [];
  const pm = scan?.allFiles.has('pnpm-workspace.yaml') ? 'pnpm' : 'npm';

  return [
    step(
      'purpose',
      'What this project is',
      described ??
        `${m.name} has no description in its package.json. Run "Describe with AI" on the overview to add one.`,
      apps.map((a) => point(`${a.name}${a.technology ? ` uses ${a.technology}` : ''}`, a.evidence[0])),
      { view: 'c4-context', model: 'project' },
      m.summary && m.summaryStatus !== 'detected' ? 'inferred' : 'detected',
    ),
    step(
      'technology',
      'Main technologies',
      `${tech.length} technologies were identified from package manifests and config files.`,
      tech.map((t) => point(`${t.name}${t.version ? ` ${t.version}` : ''} (${t.category})`, t.evidence[0])),
    ),
    step(
      'structure',
      'Project structure',
      `${m.filesScanned} files in ${of('module').length} modules.`,
      of('module')
        .map((n) => ({ n, size: m.nodes.filter((x) => x.parent === n.id && x.id.startsWith('file:')).length }))
        .sort((a, b) => b.size - a.size)
        .slice(0, 12)
        .map(({ n, size }) => point(`${n.name}: ${size} file${size === 1 ? '' : 's'}`, n.evidence[0])),
      { view: 'modules', model: 'project' },
    ),
    step(
      'entry',
      'Where it starts',
      starts.length
        ? 'Nothing imports these files, and their names mark them as entry points. Start reading here.'
        : 'No conventional entry file was found.',
      starts.map((n) => point(n.id.slice(5), n.evidence[0])),
    ),
    ...(pages.length + comps.length
      ? [
          step(
            'frontend',
            'Frontend',
            `${pages.length} pages and ${comps.length} components.`,
            top(['page', 'component']),
            { view: 'data-flow', model: 'project' },
          ),
        ]
      : []),
    ...(endpoints.length
      ? [
          step(
            'backend',
            'Backend',
            `${endpoints.length} endpoints. The most used backend files:`,
            top(['controller', 'service', 'middleware', 'route']),
            { view: 'api-flow', model: 'project' },
          ),
        ]
      : []),
    ...(entities.length
      ? [
          step(
            'data',
            'Data',
            `${entities.length} entities in ${
              of('database')
                .map((d) => d.name)
                .join(', ') || 'an unidentified database'
            }.`,
            entities.map((e) => point(`${e.name}: ${e.fields?.length ?? 0} fields`, e.evidence[0])),
            { view: 'er', model: 'project' },
          ),
        ]
      : []),
    step(
      'auth',
      'Authentication',
      auth.length || guards.size
        ? `${guarded.length} of ${endpoints.length} endpoints run authentication middleware${guards.size ? ` (${[...guards].join(', ')})` : ''}.`
        : 'No authentication library or middleware was detected. It may be handled outside this codebase.',
      auth.map((t) => point(t.name, t.evidence[0])),
      { view: 'auth-flow', model: 'project' },
    ),
    ...(flows.length
      ? [
          step(
            'workflows',
            'Main workflows',
            'The requests that pass through the most code, traced from the source.',
            flows.map((w) =>
              point(
                `${w.name}: ${w.steps
                  .map((s) => nodes.get(s.to)?.name)
                  .filter((x, i, a) => x && a.indexOf(x) === i)
                  .slice(0, 7)
                  .join(', then ')}`,
                nodes.get(w.id)?.evidence[0],
              ),
            ),
            { view: 'sequence', workflow: flows[0]!.id, model: 'project' },
          ),
        ]
      : []),
    step(
      'integrations',
      'External services',
      integrations.length ? 'Outside services this code calls.' : 'No known external service was detected.',
      integrations.map((i) => point(i.name, i.evidence[0])),
    ),
    step(
      'config',
      'Configuration',
      m.envNames.length
        ? `The code reads ${m.envNames.length} environment variables. Only names are shown; values are never read.`
        : 'No environment variables are read by the code.',
      m.envNames.map((e) => point(e.name, e.evidence[0])),
    ),
    step(
      'develop',
      'Start developing',
      scripts.length
        ? 'Install dependencies, set the variables above, then run:'
        : 'No run scripts were found in package.json.',
      scripts.map(({ x, k, v }) =>
        point(`${x.dir === '.' ? '' : `cd ${x.dir} && `}${pm} run ${k}  (${v})`, { file: x.file, line: 1 }),
      ),
    ),
  ];
}
