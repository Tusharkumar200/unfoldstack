import { useEffect, useState } from 'react';
import type {
  ExportFormat,
  ImpactReport,
  Params,
  ProviderId,
  ReviewReport,
  StyleId,
  SymbolId,
  ViewId,
  ViewRequest,
} from '@unfoldstack/shared';
import { VIEW_INFO } from '@unfoldstack/shared';
import { STYLES, type Layer } from '@unfoldstack/visual-engine/draw';
import { SymbolTile } from './drawn';
import { DiagramPreview, useExport } from './architecture';
import { useApp, useRun } from './store';
import { Button, Empty, fieldClass, Findings, Page, Section, Select, Source, Working } from './ui';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function useSaveDocument() {
  const { act, notify } = useApp();
  return async (document: Params<'export.document'>['document']) => {
    const r = await act('export.document', { document });
    if (r?.files[0]) notify({ text: `Saved ${r.files[0]}`, file: r.files[0] });
  };
}
const NeedsWorkspace = () => (
  <Page title="No folder is open">
    <Empty title="Open a project folder in VS Code">
      UnfoldStack reads the files on your disk. Use File, then Open Folder.
    </Empty>
  </Page>
);

export function Welcome() {
  const { state, go, act } = useApp();
  const w = state?.workspace;
  return (
    <Page
      title="Your architecture, unfolded."
      intro="UnfoldStack reads your source, draws what it finds, and links every box and line back to the code that proves it. Nothing leaves this computer unless you send it."
    >
      <div className="flex flex-wrap gap-2">
        <Button
          kind="primary"
          disabled={!w || !!state?.busy}
          onClick={() => void act('project.analyze', {}).then((r) => r && go('overview'))}
        >
          {w ? `Analyze ${w.name}` : 'Open a folder to analyze it'}
        </Button>
        <Button onClick={() => go('design')}>Design a new system</Button>
        <Button onClick={() => go('provider')}>Set up an AI provider</Button>
      </div>
      {state?.busy && <Working label={state.busy.label} />}
      <Section title="How to read a drawing">
        <dl className="max-w-[64ch] space-y-3">
          {(
            [
              ['solid', 'Found in code', 'Static analysis located it. Open the component to see the file and line.'],
              ['dashed', 'Inferred', 'Likely, but not proven by the source. AI suggestions always look like this.'],
              ['dotted', 'Recommended', 'Part of a proposed design. It does not exist yet.'],
            ] as const
          ).map(([s, t, d]) => (
            <div key={s} className="flex gap-4">
              <span className="mt-2.5 w-12 shrink-0 border-t-2 border-line" style={{ borderTopStyle: s }} />
              <div>
                <dt className="font-semibold">{t}</dt>
                <dd className="text-quiet">{d}</dd>
              </div>
            </div>
          ))}
        </dl>
      </Section>
      <Section title="What works without AI">
        <p className="max-w-[64ch]">
          Scanning, all diagrams, change impact, drift detection, rule checks, the project tour, and every export. An AI
          provider adds written descriptions, deeper review, and new-system design, using your own key.
        </p>
      </Section>
    </Page>
  );
}

export function Overview() {
  const { state, act, go, askAi } = useApp();
  const [running, run] = useRun(() => act('project.analyze', {}));
  const p = state?.project;
  if (state && !state.workspace) return <NeedsWorkspace />;
  const busy = running || !!state?.busy;
  if (!p)
    return (
      <Page title={state?.workspace?.name ?? 'Overview'}>
        {busy ? (
          <Working label={state?.busy?.label ?? 'Starting'} />
        ) : (
          <Empty
            title="This project has not been analyzed"
            action={
              <Button kind="primary" onClick={run}>
                Analyze project
              </Button>
            }
          >
            Reading a typical project takes a few seconds. Your code is parsed, never run.
          </Empty>
        )}
      </Page>
    );
  const c = p.counts;
  const problems = p.health.high + p.health.medium + p.health.low;
  const open = (view: ViewId) => go('architecture', { view, model: 'project' });
  const facts: [number, string, ViewId, SymbolId, Layer][] = [
    [c.modules, c.modules === 1 ? 'module' : 'modules', 'modules', 'folder', 'logic'],
    [c.endpoints, c.endpoints === 1 ? 'endpoint' : 'endpoints', 'api-flow', 'api', 'api'],
    [c.entities, c.entities === 1 ? 'data entity' : 'data entities', 'er', 'table', 'data'],
    [c.components, 'pages and components', 'high-level', 'browser', 'ui'],
    [
      c.integrations,
      c.integrations === 1 ? 'external service' : 'external services',
      'c4-context',
      'cloud',
      'external',
    ],
  ];
  const kinds: [string, string][] = [
    ['framework', 'Frameworks'],
    ['language', 'Languages'],
    ['database', 'Databases'],
    ['auth', 'Authentication'],
    ['integration', 'External services'],
    ['infrastructure', 'Infrastructure'],
    ['testing', 'Testing'],
    ['tooling', 'Tooling'],
  ];
  return (
    <Page
      title={p.name}
      intro={
        <>
          {p.summary ?? `${p.filesScanned} files read.`}
          {p.summary && (
            <span className="block text-[12.5px]">
              Summary {p.summaryStatus === 'inferred' ? 'written by AI from the analysis' : 'from the project'}
            </span>
          )}
        </>
      }
      actions={
        <>
          <Button onClick={() => void askAi({ task: 'enrich' })} disabled={busy}>
            Describe with AI
          </Button>
          <Button kind="primary" onClick={run} disabled={busy}>
            Analyze again
          </Button>
        </>
      }
    >
      {state?.stale && !busy && (
        <p className="border-l-2 border-data py-0.5 pl-4">
          Files may have changed since this analysis on {when(p.createdAt)}.
        </p>
      )}
      <ul className="flex flex-wrap border-y border-rule">
        {facts.map(([n, label, view, symbol, layer]) => (
          <li key={label} className="flex-1 border-r border-rule last:border-r-0">
            <button
              type="button"
              className="flex h-full w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
              onClick={() => open(view)}
            >
              <SymbolTile symbol={symbol} color={STYLES.bright.layers[layer]} size={34} />
              <span>
                <span className="block text-[24px] font-semibold leading-tight tabular-nums">{n}</span>
                <span className="text-quiet">{label}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Section title="Findings" aside={`${count(p.health.rules, 'rule')} checked`}>
        <Findings items={p.findings} none="Every rule passed." />
        <div className="mt-3 flex items-center gap-4">
          {problems > p.findings.length && (
            <span className="text-quiet">
              Showing {p.findings.length} of {problems}.
            </span>
          )}
          <Button onClick={() => go('review')}>Open the full review</Button>
        </div>
      </Section>
      <Section title="Technologies">
        <dl className="grid grid-cols-[150px_1fr] gap-x-6 gap-y-1.5 max-[600px]:grid-cols-1">
          {kinds.map(([k, label]) => {
            const ts = p.technologies.filter((t) => t.category === k);
            return ts.length ? (
              <div key={k} className="contents">
                <dt className="text-quiet">{label}</dt>
                <dd className="flex flex-wrap gap-x-4">
                  {ts.map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      className="underline decoration-rule underline-offset-2 hover:decoration-current"
                      disabled={!t.evidence[0]}
                      title={t.evidence[0] && `Found at ${t.evidence[0].file}:${t.evidence[0].line}`}
                      onClick={() =>
                        t.evidence[0] && void act('source.open', { file: t.evidence[0].file, line: t.evidence[0].line })
                      }
                    >
                      {t.name}
                      {t.version && <span className="text-quiet"> {t.version.replace(/^[\^~]/, '')}</span>}
                    </button>
                  ))}
                </dd>
              </div>
            ) : null;
          })}
        </dl>
      </Section>
      {p.unknowns.length > 0 && (
        <Section title="Not established" aside={count(p.unknowns.length, 'item')}>
          <details>
            <summary>Things the analysis saw but could not resolve</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {p.unknowns.map((u) => (
                <li key={u} className="break-words">
                  {u}
                </li>
              ))}
            </ul>
          </details>
        </Section>
      )}
      <p className="text-quiet">
        Last analyzed {when(p.createdAt)}
        {p.commit ? ` at commit ${p.commit}` : ''}.
      </p>
    </Page>
  );
}

const ImpactList = ({ title, items }: { title: string; items: ImpactReport['direct'] }) =>
  items.length ? (
    <Section title={title} aside={String(items.length)}>
      <ul className="divide-y divide-rule border-y border-rule">
        {items.map((i) => (
          <li
            key={i.node}
            className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto] items-baseline gap-4 py-2 max-[720px]:grid-cols-1 max-[720px]:gap-1"
          >
            <span className="break-all font-semibold">{i.name}</span>
            <span className="min-w-0">
              <span className="block">{i.reason}</span>
              {i.evidence[0] && <Source at={i.evidence[0]} />}
            </span>
            <span className="text-quiet tabular-nums" title="Drops with each step away from the change">
              {Math.round(i.confidence * 100)}% likely
            </span>
          </li>
        ))}
      </ul>
    </Section>
  ) : null;

export function Impact() {
  const { state, act, results, setResults, askAi } = useApp();
  const [base, setBase] = useState('HEAD');
  const saveDoc = useSaveDocument();
  const [running, run] = useRun(async () => {
    const impact = await act('impact.run', { base: base.trim() || 'HEAD' });
    if (impact) setResults({ impact });
  });
  if (state && !state.workspace) return <NeedsWorkspace />;
  const r = results.impact;
  return (
    <Page
      title="Change impact"
      intro="Follows dependencies outward from your changed files. These are possible effects, not certainties: confidence falls with each step."
      actions={
        <>
          <label className="flex items-center gap-2 whitespace-nowrap">
            Compare with
            <input
              className={`${fieldClass} h-8 w-32!`}
              value={base}
              onChange={(e) => setBase(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && run()}
              title="A branch, tag, or commit"
            />
          </label>
          <Button kind="primary" onClick={run} disabled={running}>
            Analyze changes
          </Button>
        </>
      }
    >
      {running && <Working label={state?.busy?.label ?? 'Following dependencies'} />}
      {!r && !running && (
        <Empty title="No impact analysis yet">
          Edit some code, then analyze to see what it can reach. HEAD compares with your last commit; enter a branch
          name to compare with that instead.
        </Empty>
      )}
      {r &&
        !running &&
        (r.changed.length === 0 ? (
          <Empty title={`Nothing has changed since ${r.base}`}>Edit a file, or compare with an older commit.</Empty>
        ) : (
          <>
            {r.narrative && (
              <Section title="Explanation" aside="Written by AI">
                <p className="max-w-[72ch] whitespace-pre-line">{r.narrative}</p>
              </Section>
            )}
            <div className="h-[420px] border border-rule">
              <DiagramPreview request={{ view: 'impact', model: 'project' }} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void askAi({ task: 'impact' })}>Explain with AI</Button>
              <Button onClick={() => void saveDoc('impact')}>Save report</Button>
            </div>
            <Section title="Risks" aside={String(r.risks.length)}>
              <Findings items={r.risks} none="No specific risk was identified." />
            </Section>
            <Section title="Changed files" aside={String(r.changed.length)}>
              <ul className="divide-y divide-rule border-y border-rule">
                {r.changed.map((c) => (
                  <li key={c.file} className="flex flex-wrap items-baseline gap-x-4 py-2">
                    <span className="min-w-0 flex-1 break-all">
                      {c.change === 'deleted' ? c.file : <Source at={{ file: c.file, line: 1 }} />}
                    </span>
                    {c.symbols.length > 0 && <span className="text-quiet">{c.symbols.join(', ')}</span>}
                    <span className="tabular-nums">
                      {c.change}, +{c.added} -{c.removed}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
            <ImpactList title="Endpoints that may be affected" items={r.endpoints} />
            <ImpactList title="Data that may be affected" items={r.entities} />
            <ImpactList title="Direct dependents" items={r.direct} />
            <ImpactList title="Indirect dependents" items={r.indirect} />
            {r.validation.length > 0 && (
              <Section title="Before you merge">
                <ul className="space-y-1.5">
                  {r.validation.map((v) => (
                    <li key={v}>
                      <label className="flex items-start gap-2.5">
                        <input type="checkbox" className="mt-1" />
                        {v}
                      </label>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        ))}
    </Page>
  );
}

export function Drift() {
  const { state, act, results, setResults, notify } = useApp();
  const saveDoc = useSaveDocument();
  const [running, run] = useRun(async () => {
    if (!state?.hasBaseline) return;
    const drift = await act('drift.run');
    if (drift) setResults({ drift });
  });
  const [saving, setSaving] = useState(false);
  const baseline = async () => {
    setSaving(true);
    const r = await act('drift.saveBaseline');
    setSaving(false);
    if (r?.saved) {
      notify({ text: `Saved the baseline to ${state!.outputDir}/architecture/architecture.json` });
      run();
    }
  };
  if (state && !state.workspace) return <NeedsWorkspace />;
  const r = results.drift;
  return (
    <Page
      title="Architecture drift"
      intro="Compares the code with the architecture you last approved, and checks that your Markdown docs still point at real files and endpoints."
      actions={
        state?.hasBaseline && (
          <Button kind="primary" onClick={run} disabled={running || saving}>
            Check for drift
          </Button>
        )
      }
    >
      {(running || saving) && <Working label={state?.busy?.label ?? 'Comparing'} />}
      {!state?.hasBaseline && !saving && (
        <Empty
          title="There is no approved architecture yet"
          action={
            <Button kind="primary" onClick={() => void baseline()}>
              Save current architecture as baseline
            </Button>
          }
        >
          The baseline is a JSON file in {state?.outputDir}. Commit it, and the whole team compares against the same
          picture.
        </Empty>
      )}
      {state?.hasBaseline && !r && !running && (
        <Empty title="Ready to compare">
          A baseline exists. Check for drift to see what has changed since it was saved.
        </Empty>
      )}
      {r && !running && (
        <>
          <Section
            title={r.findings.length ? count(r.findings.length, 'difference') : 'No drift'}
            aside={`Baseline from ${when(r.baselineCreatedAt)}${r.baselineCommit ? ` at ${r.baselineCommit}` : ''}`}
          >
            <Findings
              items={r.findings}
              none="The code matches the approved architecture, and the docs point at real code."
            />
          </Section>
          <Section title="Resolve">
            <p className="mb-3 max-w-[64ch] text-quiet">
              Fix the code, or accept these changes as the new design. UnfoldStack never edits your documents on its
              own; accepting asks you first and keeps the old baseline.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void baseline()} disabled={saving}>
                Accept as new baseline
              </Button>
              <Button onClick={() => void saveDoc('drift')}>Save report</Button>
            </div>
          </Section>
        </>
      )}
    </Page>
  );
}

export function Review() {
  const { state, act, results, setResults, askAi } = useApp();
  const [scope, setScope] = useState<ReviewReport['scope']>('project');
  const saveDoc = useSaveDocument();
  const [running, run] = useRun(async () => {
    const review = await act('review.run', { scope });
    if (review) setResults({ review });
  });
  if (state && !state.workspace) return <NeedsWorkspace />;
  const r = results.review;
  return (
    <Page
      title="Architecture review"
      intro="Checks the code against rules you control. Every finding points at the lines that caused it."
      actions={
        <>
          <Select aria-label="Scope" value={scope} onChange={(e) => setScope(e.target.value as ReviewReport['scope'])}>
            <option value="project">Whole project</option>
            <option value="changes">Uncommitted changes</option>
          </Select>
          <Button kind="primary" onClick={run} disabled={running}>
            Run review
          </Button>
        </>
      }
    >
      {running && <Working label={state?.busy?.label ?? 'Checking rules'} />}
      {!r && !running && (
        <Empty title="Run a review to see findings">
          The default rules cover layering, database access, authentication middleware, import cycles, and endpoint
          naming.
        </Empty>
      )}
      {r && !running && (
        <Section
          title={r.findings.length ? count(r.findings.length, 'finding') : 'No findings'}
          aside={`${count(r.rulesChecked.length, 'rule')} checked in ${r.scope === 'project' ? 'the whole project' : 'uncommitted changes'}`}
        >
          <Findings items={r.findings} none="Every rule passed." />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => void askAi({ task: 'review' })}>Review deeper with AI</Button>
            <Button onClick={() => void saveDoc('review')}>Save report</Button>
          </div>
        </Section>
      )}
      <Section title="Rules">
        <p className="mb-3 max-w-[64ch] text-quiet">
          Rules live in {state?.outputDir}/rules.json. Add your own dependency limits there, or write a rule in plain
          language with type "ai" to have it checked during AI review.
        </p>
        <Button onClick={() => void act('rules.open')}>Edit rules</Button>
      </Section>
    </Page>
  );
}

export function Onboarding() {
  const { state, act, results, setResults, go } = useApp();
  const [at, setAt] = useState(0);
  const saveDoc = useSaveDocument();
  const [running, run] = useRun(async () => {
    const tour = await act('onboarding.get');
    if (tour) {
      setResults({ tour });
      setAt(0);
    }
  });
  if (state && !state.workspace) return <NeedsWorkspace />;
  const tour = results.tour;
  const s = tour?.[at];
  if (!tour || !s || running)
    return (
      <Page title="Project tour">
        {running ? (
          <Working label={state?.busy?.label ?? 'Preparing the tour'} />
        ) : (
          <Empty
            title="New to this codebase?"
            action={
              <Button kind="primary" onClick={run}>
                Start the tour
              </Button>
            }
          >
            Walk through what the project does, where it starts, and how requests reach the data, with links into the
            source at every stop.
          </Empty>
        )}
      </Page>
    );
  return (
    <div className="flex h-full max-[800px]:flex-col">
      <nav
        aria-label="Tour"
        className="w-[230px] shrink-0 overflow-auto border-r border-rule bg-side py-6 max-[800px]:hidden"
      >
        <h1 className="px-5 pb-3 text-[16px] font-semibold">Project tour</h1>
        <ol>
          {tour.map((x, i) => (
            <li key={x.id}>
              <button
                type="button"
                aria-current={i === at ? 'step' : undefined}
                onClick={() => setAt(i)}
                className={`flex w-full gap-3 px-5 py-1.5 text-left ${i === at ? 'bg-active text-active-text' : 'hover:bg-hover'}`}
              >
                <span className="w-5 text-right tabular-nums opacity-70">{i + 1}</span>
                {x.title}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className="min-w-0 flex-1 overflow-auto px-10 py-8 max-[800px]:px-4">
        <div className="max-w-[72ch]">
          <h2 className="text-[24px] font-semibold leading-tight">{s.title}</h2>
          <p className="mt-2">{s.body}</p>
          {s.status === 'inferred' && (
            <p className="mt-1 text-quiet">This summary was written by AI from the analysis.</p>
          )}
          <ul className="mt-5 space-y-2.5">
            {s.points.map((p, i) => (
              <li key={i} className="border-l-2 border-group-line pl-3.5">
                <p className="break-words">{p.text}</p>
                {p.evidence && <Source at={p.evidence} />}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap gap-2">
            <Button onClick={() => setAt(at - 1)} disabled={at === 0}>
              Back
            </Button>
            {at < tour.length - 1 ? (
              <Button kind="primary" onClick={() => setAt(at + 1)}>
                Next: {tour[at + 1]!.title}
              </Button>
            ) : (
              <Button kind="primary" onClick={() => void saveDoc('onboarding')}>
                Save as a document
              </Button>
            )}
            {s.view && (
              <Button onClick={() => go('architecture', s.view)}>Open diagram: {VIEW_INFO[s.view.view].title}</Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Design() {
  const { state, askAi, results, go } = useApp();
  const [idea, setIdea] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const saveDoc = useSaveDocument();
  const d = state?.design;
  const questions = results.questions ?? [];
  const brief = results.brief;
  const list = (title: string, xs: string[]) =>
    xs.length > 0 && (
      <Section title={title}>
        <ul className="max-w-[72ch] list-disc space-y-1 pl-5">
          {xs.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </Section>
    );
  return (
    <Page
      title="Design a new system"
      intro="Describe what you want to build. Your AI provider proposes requirements, components, data, and endpoints, and UnfoldStack draws them. Everything is marked as recommended, since none of it exists yet."
    >
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1.5 block font-semibold">Your idea</span>
          <textarea
            className={fieldClass}
            rows={6}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="A booking app for small clinics. Patients pick a slot, staff confirm it, and both get reminders. About 50 clinics in the first year."
          />
        </label>
        <Button
          kind="primary"
          disabled={!idea.trim() || !!state?.busy}
          onClick={() => void askAi({ task: 'design', idea })}
        >
          Preview request
        </Button>
      </div>
      {questions.length > 0 && (
        <Section title="Answer these to improve the design">
          <div className="max-w-[72ch] space-y-4">
            {questions.map((q) => (
              <label key={q.question} className="block">
                <span className="font-semibold">{q.question}</span>
                <span className="mb-1.5 block text-quiet">{q.why}</span>
                <input
                  className={fieldClass}
                  value={answers[q.question] ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [q.question]: e.target.value })}
                />
              </label>
            ))}
            <Button
              disabled={!idea.trim() || !!state?.busy}
              onClick={() =>
                void askAi({
                  task: 'design',
                  idea,
                  answers: questions.map((q) => ({ question: q.question, answer: answers[q.question] ?? '' })),
                })
              }
            >
              Preview revised request
            </Button>
          </div>
        </Section>
      )}
      {d && (
        <Section title={d.name} aside={when(d.createdAt)}>
          <p className="max-w-[72ch]">{d.summary}</p>
          <p className="mt-2 text-quiet">
            {count(d.counts.endpoints, 'endpoint')}, {count(d.counts.entities, 'data entity', 'data entities')},{' '}
            {count(d.workflows.length, 'workflow')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button kind="primary" onClick={() => go('architecture', { view: 'high-level', model: 'design' })}>
              Open diagrams
            </Button>
            <Button onClick={() => go('architecture', { view: 'er', model: 'design' })}>Open entities</Button>
            <Button onClick={() => void saveDoc('design')} disabled={!state?.workspace}>
              Save design document
            </Button>
          </div>
        </Section>
      )}
      {brief && (
        <>
          {list('Functional requirements', brief.functional)}
          {list('Non-functional requirements', brief.nonFunctional)}
          {list('Assumptions', brief.assumptions)}
          {list(
            'Decisions',
            brief.decisions.map((x) => `${x.decision}: ${x.reason}`),
          )}
        </>
      )}
    </Page>
  );
}

const DOC_VIEWS: ViewId[] = [
  'high-level',
  'modules',
  'c4-context',
  'c4-container',
  'c4-component',
  'er',
  'api-flow',
  'sequence',
  'auth-flow',
  'data-flow',
  'deployment',
  'low-level',
];
export function Documents() {
  const { state, act, style, results } = useApp();
  const [picked, setPicked] = useState<ViewId[]>(['high-level', 'c4-container', 'er', 'sequence']);
  const [format, setFormat] = useState<ExportFormat>('pptx');
  const [chosen, setAs] = useState<StyleId>();
  const as = chosen ?? style;
  const [model, setModel] = useState<'project' | 'design'>(state?.project || !state?.design ? 'project' : 'design');
  const [preview, setPreview] = useState<ViewId>('high-level');
  const [working, setWorking] = useState(false);
  const save = useExport();
  const saveDoc = useSaveDocument();
  if (state && !state.workspace) return <NeedsWorkspace />;
  if (!state?.project && !state?.design)
    return (
      <Page title="Documents and exports">
        <Empty
          title="Analyze the project first"
          action={
            <Button kind="primary" disabled={!!state?.busy} onClick={() => void act('project.analyze', {})}>
              Analyze project
            </Button>
          }
        >
          Documents are generated from the analysis.
        </Empty>
      </Page>
    );
  const views = format === 'gif' ? picked.filter((v) => v === 'sequence' || v === 'auth-flow') : picked;
  const request = (view: ViewId): ViewRequest => ({ view, model });
  const guard = (job: Promise<unknown>) => {
    setWorking(true);
    void job.finally(() => setWorking(false));
  };
  const docs: [Params<'export.document'>['document'], string, string, boolean][] = [
    [
      'architecture',
      'Architecture document',
      'Technologies, diagrams, endpoints, data, and open questions, as Markdown',
      !!state.project,
    ],
    ['onboarding', 'Onboarding guide', 'The project tour as a page for new developers', !!state.project],
    ['model', 'Architecture data', 'The full validated model as JSON, for other tools', !!state.project],
    ['design', 'Design document', 'The proposed system from "Design a new system"', !!state.design],
    ['impact', 'Impact report', 'The latest change impact analysis', !!results.impact],
    ['drift', 'Drift report', 'The latest drift check', !!results.drift],
    ['review', 'Review report', 'The latest architecture review', !!results.review],
  ];
  return (
    <Page
      title="Documents and exports"
      intro={<>Files are saved in {state.outputDir}. Existing files are never replaced without asking.</>}
      actions={<Button onClick={() => void act('settings.open', { key: 'outputDirectory' })}>Change folder</Button>}
    >
      <Section title="Diagrams">
        <div className="grid grid-cols-[250px_minmax(0,1fr)] gap-6 max-[820px]:grid-cols-1">
          <div>
            <ul>
              {DOC_VIEWS.map((v) => (
                <li key={v} className={`flex items-center gap-2.5 px-2 ${preview === v ? 'bg-hover' : ''}`}>
                  <input
                    id={`pick-${v}`}
                    type="checkbox"
                    checked={picked.includes(v)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, v] : picked.filter((x) => x !== v))}
                  />
                  <label htmlFor={`pick-${v}`} className="sr-only">
                    Include {VIEW_INFO[v].title}
                  </label>
                  <button type="button" className="flex-1 py-1 text-left" onClick={() => setPreview(v)}>
                    {VIEW_INFO[v].title}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="h-[330px] border border-rule bg-paper">
              <DiagramPreview key={preview + model} request={request(preview)} style={as} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {state.design && state.project && (
                <Select
                  aria-label="Architecture"
                  value={model}
                  onChange={(e) => setModel(e.target.value as 'project' | 'design')}
                >
                  <option value="project">This project</option>
                  <option value="design">Design: {state.design.name}</option>
                </Select>
              )}
              <Select aria-label="Format" value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
                <option value="pptx">PowerPoint deck</option>
                <option value="pdf">PDF, one page each</option>
                <option value="png">PNG images</option>
                <option value="svg">SVG images</option>
                <option value="gif">Animated GIF (sequences)</option>
                <option value="mermaid">Mermaid files</option>
              </Select>
              <Select
                aria-label="Visual style"
                value={as}
                onChange={(e) => setAs(e.target.value as StyleId)}
                disabled={format === 'mermaid'}
              >
                {Object.entries(STYLES).map(([id, s]) => (
                  <option key={id} value={id}>
                    {s.label}
                  </option>
                ))}
              </Select>
              <Button
                kind="primary"
                disabled={!views.length || working}
                onClick={() => guard(save(DOC_VIEWS.filter((v) => views.includes(v)).map(request), format, as))}
              >
                {working ? 'Exporting' : `Export ${count(views.length, 'diagram')}`}
              </Button>
            </div>
          </div>
        </div>
      </Section>
      <Section title="Documents">
        <ul className="divide-y divide-rule border-y border-rule">
          {docs.map(([id, title, text, ready]) => (
            <li key={id} className="flex items-center justify-between gap-4 py-2.5">
              <div>
                <p className="font-semibold">{title}</p>
                <p className="text-quiet">{ready ? text : `${text}. Run it first.`}</p>
              </div>
              <Button disabled={!ready || working} onClick={() => guard(saveDoc(id))}>
                Save
              </Button>
            </li>
          ))}
        </ul>
      </Section>
    </Page>
  );
}

export function ProviderSettings() {
  const { state, act, notify } = useApp();
  const ai = state?.ai;
  const [provider, setProvider] = useState<ProviderId>('anthropic');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  // Follow the saved settings when they change, not on every progress update.
  const { provider: savedProvider, model: savedModel, baseUrl: savedUrl } = ai ?? {};
  useEffect(() => {
    if (!savedProvider) return;
    setProvider(savedProvider);
    setModel(savedModel ?? '');
    setBaseUrl(savedUrl ?? '');
  }, [savedProvider, savedModel, savedUrl]);
  if (!ai)
    return (
      <Page title="AI provider">
        <Working label="Loading settings" />
      </Page>
    );
  const info = ai.defaults[provider]!;
  const dirty = provider !== ai.provider || model !== ai.model || baseUrl !== ai.baseUrl;
  const doing = async (label: string, job: () => Promise<unknown>) => {
    setBusy(label);
    await job();
    setBusy('');
  };
  const saved = provider === ai.provider;
  return (
    <Page
      title="AI provider"
      intro="Bring your own key. You pay the provider directly, and you see exactly what will be sent before each request."
    >
      <form
        className="max-w-[560px] space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void doing('save', () =>
            act('ai.configure', { provider, model: model.trim(), baseUrl: baseUrl.trim() }).then(
              (r) => r && notify({ text: 'Saved the provider settings.' }),
            ),
          );
        }}
      >
        <label className="block">
          <span className="mb-1.5 block font-semibold">Provider</span>
          <Select
            className="w-full"
            value={provider}
            onChange={(e) => {
              const p = e.target.value as ProviderId;
              setProvider(p);
              setModel(p === ai.provider ? ai.model : ai.defaults[p]!.model);
              setBaseUrl(p === ai.provider ? ai.baseUrl : '');
              setModels([]);
            }}
          >
            {Object.entries(ai.defaults).map(([id, d]) => (
              <option key={id} value={id}>
                {d.name}
              </option>
            ))}
          </Select>
          {!info.remote && (
            <span className="mt-1.5 block text-quiet">Runs on this computer. Your code stays here.</span>
          )}
        </label>
        <label className="block">
          <span className="mb-1.5 block font-semibold">Model</span>
          <input
            className={fieldClass}
            list="models"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="Load the list below, or type a model name"
          />
          <datalist id="models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          {models.length > 0 && (
            <span className="mt-1.5 block text-quiet">
              {models.length} models loaded. Clear the field to see them all.
            </span>
          )}
        </label>
        {provider !== 'gemini' && (
          <label className="block">
            <span className="mb-1.5 block font-semibold">
              Endpoint address{provider === 'custom' ? '' : ' (optional)'}
            </span>
            <input
              className={fieldClass}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={info.baseUrl || (provider === 'custom' ? 'https://example.com/v1' : 'Provider default')}
            />
          </label>
        )}
        <Button kind="primary" type="submit" disabled={!dirty || !!busy}>
          Save settings
        </Button>
      </form>
      <Section title="API key">
        {!saved ? (
          <p className="text-quiet">Save the settings above before adding a key for {info.name}.</p>
        ) : (
          <div className="space-y-3">
            <p>
              {ai.hasKey
                ? `A key for ${info.name} is stored in your system keychain.`
                : ai.needsKey
                  ? `No key is stored for ${info.name}.`
                  : `${info.name} works without a key. Add one only if your server asks for it.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void act('ai.setKey')}>{ai.hasKey ? 'Replace key' : 'Add key'}</Button>
              {ai.hasKey && <Button onClick={() => void act('ai.removeKey')}>Remove key</Button>}
              <Button
                disabled={!!busy || dirty}
                onClick={() =>
                  void doing('test', async () => {
                    const r = await act('ai.test');
                    if (r) notify({ text: r.message });
                  })
                }
              >
                {busy === 'test' ? 'Testing' : 'Test connection'}
              </Button>
              <Button
                disabled={!!busy || dirty}
                onClick={() =>
                  void doing('models', async () => {
                    const r = await act('ai.models');
                    if (r) {
                      setModels(r);
                      notify({ text: `Loaded ${count(r.length, 'model')}.` });
                    }
                  })
                }
              >
                {busy === 'models' ? 'Loading' : 'Load models'}
              </Button>
            </div>
            <p className="text-quiet">VS Code asks for the key in its own window. This page never sees it.</p>
          </div>
        )}
      </Section>
      <Section title="Files never read or sent">
        <p className="max-w-[72ch] break-words text-quiet">{state.exclusions.join('  ')}</p>
        <Button className="mt-3" onClick={() => void act('settings.open', { key: 'exclude' })}>
          Edit exclusions
        </Button>
      </Section>
    </Page>
  );
}
