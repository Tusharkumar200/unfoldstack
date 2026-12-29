import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isRemote, PROVIDERS } from '@unfoldstack/ai-engine/catalog';
import { DEFAULT_RULES } from '@unfoldstack/architecture-engine/review';
import type { FileChange } from '@unfoldstack/architecture-engine/impact';
import { createExclusions } from '@unfoldstack/project-scanner/discover';
import {
  ArchitectureModel,
  Board,
  DiagramEdits,
  NO_EDITS,
  StyleId,
  errorMessage,
  METHODS,
  ProviderId,
  RequestMessage,
  RuleFile,
  viewKey,
  type AppState,
  type ContextPreview,
  type DesignBrief,
  type DriftReport,
  type HostMessage,
  type ImpactReport,
  type Method,
  type NodeDetail,
  type ParsedParams,
  type ProjectSummary,
  type Result,
  type ReviewReport,
  type Rule,
  type ViewRequest,
} from '@unfoldstack/shared';
import type * as Ai from './ai';
import { CancelledError, EngineClient } from './engine-client';
import { changesSince, headCommit, isRepository, readableDiff } from './git';
import type { Platform } from './platform';
import { insideWorkspace } from './safe-path';

/** Always excluded, whatever the settings say: these hold secrets or are never source. */
const LOCKED = ['node_modules/', '.git/', '.unfoldstack/', '.env*', '*.pem', '*.key', '*.p12', '*.pfx'];

interface PendingAi {
  fingerprint: string;
  label: string;
  run(signal: AbortSignal, onProgress: (chars: number) => void): Promise<Result<'ai.run'>>;
}
type Handlers = { [M in Method]: (params: ParsedParams<M>) => Promise<Result<M>> };

export class Controller {
  private readonly engine: EngineClient;
  private project: ArchitectureModel | undefined;
  private design: ArchitectureModel | undefined;
  private brief: DesignBrief | undefined;
  private summaries: { project: ProjectSummary | null; design: ProjectSummary | null } = {
    project: null,
    design: null,
  };
  private impact: ImpactReport | undefined;
  private drift: DriftReport | undefined;
  private review: ReviewReport | undefined;
  private busy: AppState['busy'] = null;
  private stale = false;
  private scanning: Promise<void> | undefined;
  private cancelled = false;
  private abort: AbortController | undefined;
  private restored: Promise<void> | undefined;
  private readonly previews = new Map<string, PendingAi>();
  private aiModule: typeof Ai | undefined;
  private readonly pushes = new Set<Promise<void>>();

  constructor(
    private readonly platform: Platform,
    private readonly loadAi: () => typeof Ai,
  ) {
    this.engine = new EngineClient(platform.engineScript);
  }
  dispose() {
    this.abort?.abort();
    this.engine.dispose();
  }

  /** Validates and answers one message from the webview. */
  async receive(raw: unknown): Promise<HostMessage | undefined> {
    const msg = RequestMessage.safeParse(raw);
    if (!msg.success) {
      this.platform.log('Ignored a malformed message from the webview.');
      return undefined;
    }
    const { id, method } = msg.data;
    try {
      return { kind: 'response', id, ok: true, result: await this.call(method as Method, msg.data.params) };
    } catch (e) {
      if (!(e instanceof CancelledError)) this.platform.log(`${method} failed: ${errorMessage(e)}`);
      return { kind: 'response', id, ok: false, error: errorMessage(e) };
    }
  }
  async call<M extends Method>(method: M, params: unknown): Promise<Result<M>> {
    const parsed = METHODS[method].params.parse(params ?? {}) as ParsedParams<M>;
    return this.handlers[method](parsed);
  }

  markStale() {
    if (!this.project || this.stale || this.scanning) return;
    this.stale = true;
    void this.pushState();
  }
  workspaceChanged() {
    this.engine.cancel();
    this.project = this.design = this.brief = this.impact = this.drift = this.review = undefined;
    this.summaries = { project: null, design: null };
    this.restored = undefined;
    this.stale = false;
    this.previews.clear();
    void this.pushState();
  }
  pushState(): Promise<void> {
    const push = this.state()
      .then((state) => this.platform.emit({ kind: 'state', state }))
      .catch((e: unknown) => this.platform.log(`Could not refresh the page: ${errorMessage(e)}`));
    this.pushes.add(push);
    return push.finally(() => this.pushes.delete(push));
  }
  /** Resolves once no page refresh is running. Each one may have Git working inside the project folder. */
  async idle() {
    while (this.pushes.size) await Promise.allSettled(this.pushes);
  }

  // ---------- State ----------
  private ws() {
    const w = this.platform.workspace();
    if (!w) throw new Error('Open a folder first.');
    return w;
  }
  private get ai() {
    return (this.aiModule ??= this.loadAi());
  }
  private storage(name: string) {
    const id = createHash('sha256').update(this.ws().root).digest('hex').slice(0, 16);
    return path.join(this.platform.storageDir, id, name);
  }
  private excludes() {
    return [...new Set([...this.platform.config().exclude, ...LOCKED])];
  }
  private async output(...parts: string[]) {
    const dir = this.platform.config().outputDirectory.trim() || '.unfoldstack';
    return insideWorkspace(this.ws().root, path.join(dir, ...parts));
  }
  private async readModel(file: string): Promise<ArchitectureModel | undefined> {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
    return ArchitectureModel.parse(JSON.parse(text));
  }
  /** Brings back the last analysis so reopening VS Code does not start from nothing. */
  private restore() {
    return (this.restored ??= (async () => {
      if (!this.platform.workspace()) return;
      for (const key of ['project', 'design'] as const) {
        const m = await this.readModel(this.storage(`${key}.json`)).catch(() => undefined);
        if (!m || this[key]) continue;
        this[key] = m;
        await this.engine.setModel(key, m);
        await this.summarize(key);
        if (key === 'project') this.stale = true;
      }
    })());
  }
  private async summarize(key: 'project' | 'design') {
    const rules = await this.rules().catch(() => DEFAULT_RULES.rules);
    this.summaries[key] = await this.engine.call('summary', { key, rules });
  }
  private async persist(key: 'project' | 'design') {
    const file = this.storage(`${key}.json`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(this[key]));
  }
  private providerConfig(): { provider: ProviderId; model: string; baseUrl: string } {
    const c = this.platform.config();
    const provider = ProviderId.catch('anthropic').parse(c.provider);
    return { provider, model: c.model || PROVIDERS[provider].model, baseUrl: c.baseUrl };
  }
  private secretKey(p: ProviderId) {
    return `unfoldstack.apiKey.${p}`;
  }
  private async state(): Promise<AppState> {
    await this.restore();
    const w = this.platform.workspace();
    const c = this.providerConfig();
    const style = StyleId.safeParse(this.platform.memory.get('style'));
    return {
      workspace: w ? { name: w.name, trusted: w.trusted, git: w.trusted && (await isRepository(w.root)) } : null,
      project: this.summaries.project,
      design: this.summaries.design,
      // An output folder that cannot be used is reported when something is saved, not by refusing to open.
      hasBaseline: w
        ? await this.output('architecture', 'architecture.json')
            .then((f) => readFile(f))
            .then(
              () => true,
              () => false,
            )
        : false,
      stale: this.stale,
      busy: this.busy,
      ai: {
        ...c,
        hasKey: !!(await this.platform.secrets.get(this.secretKey(c.provider))),
        needsKey: PROVIDERS[c.provider].needsKey,
        defaults: Object.fromEntries(
          Object.entries(PROVIDERS).map(([k, v]) => [
            k,
            { name: v.name, model: v.model, baseUrl: v.baseUrl, remote: v.remote },
          ]),
        ) as AppState['ai']['defaults'],
      },
      exclusions: this.excludes(),
      outputDir: this.platform.config().outputDirectory || '.unfoldstack',
      ...(style.success ? { style: style.data } : {}),
    };
  }
  private async setBusy(busy: AppState['busy']) {
    this.busy = busy;
    await this.pushState();
  }

  // ---------- Analysis ----------
  private scan(force = false): Promise<void> {
    return (this.scanning ??= (async () => {
      this.cancelled = false;
      try {
        const { root, trusted } = this.ws();
        await this.restore();
        await this.setBusy({ label: 'Starting the analysis engine', done: 0, total: 1 });
        const cacheFile = this.storage('facts.json');
        if (force) await writeFile(cacheFile, '{}').catch(() => undefined);
        const commit = trusted ? await headCommit(root) : undefined;
        if (this.cancelled) throw new CancelledError(); // Cancelled before the worker had started.
        const { model } = await this.engine.call(
          'scan',
          { root, excludes: this.excludes(), cacheFile, ...(commit ? { commit } : {}) },
          (p) => {
            this.busy = p;
            void this.pushState();
          },
        );
        this.project = model;
        this.engine.remember('project', model);
        this.stale = false;
        await this.summarize('project');
        await this.persist('project');
      } finally {
        this.scanning = undefined;
        this.busy = null;
        void this.pushState();
      }
    })());
  }
  private async rules(): Promise<Rule[]> {
    const file = await this.output('rules.json');
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return DEFAULT_RULES.rules;
      throw e;
    }
    try {
      return RuleFile.parse(JSON.parse(text)).rules;
    } catch (e) {
      throw new Error(`rules.json is not valid. ${errorMessage(e)}`, { cause: e });
    }
  }
  private async changes(base: string): Promise<FileChange[]> {
    const w = this.ws();
    if (!w.trusted) throw new Error('Trust this workspace to let UnfoldStack run Git.');
    const all = await changesSince(w.root, base);
    const matcher = await createExclusions(w.root, this.excludes());
    return all.filter((c) => !matcher.ignores(c.file));
  }
  private async runImpact(base: string) {
    const changes = await this.changes(base);
    await this.scan();
    return (this.impact = await this.engine.call('impact', { changes, base }));
  }
  private async runReview(scope: 'project' | 'changes') {
    const rules = await this.rules();
    const files = scope === 'changes' ? (await this.changes('HEAD')).map((c) => c.file) : [];
    await this.scan();
    return (this.review = await this.engine.call('review', { rules, scope, files }));
  }

  // ---------- Files ----------
  private async save(parts: string[], data: string | Uint8Array): Promise<string | undefined> {
    let target = await this.output(...parts);
    const exists = await readFile(target).then(
      () => true,
      () => false,
    );
    if (exists) {
      const choice = await this.platform.onExisting(path.relative(this.ws().root, target));
      if (choice === 'cancel') return undefined;
      if (choice === 'keep-both') {
        const { dir, name, ext } = path.parse(target);
        target = path.join(dir, `${name}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${ext}`);
      }
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
    return path.relative(this.ws().root, target).split(path.sep).join('/');
  }
  /** Checked on the way out too, because an older version may have saved less. */
  private editsFor(request: ViewRequest): DiagramEdits {
    const saved = DiagramEdits.safeParse(this.platform.memory.get(`layout:${viewKey(request)}`) ?? {});
    return saved.success ? saved.data : NO_EDITS;
  }

  // ---------- Boards ----------
  private boards(): { id: string; name: string }[] {
    return this.platform.memory.get<{ id: string; name: string }[]>('boards') ?? [];
  }
  /** One at a time, because each save reads the list before writing it. */
  private saving: Promise<unknown> = Promise.resolve();
  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    const next = this.saving.then(f);
    this.saving = next.catch(() => undefined);
    return next;
  }

  // ---------- AI ----------
  private async fingerprint() {
    const c = this.providerConfig();
    const key = (await this.platform.secrets.get(this.secretKey(c.provider))) ?? '';
    return {
      config: { ...c, ...(key ? { apiKey: key } : {}) },
      fingerprint: createHash('sha256')
        .update(JSON.stringify([c, key]))
        .digest('hex'),
    };
  }
  /** Source files allowed to leave the machine: analyzed ones only, so exclusions always hold. */
  private async sourceFor(files: string[]): Promise<{ file: string; text: string }[]> {
    const known = new Set(this.project!.nodes.filter((n) => n.id.startsWith('file:')).map((n) => n.id.slice(5)));
    const matcher = await createExclusions(this.ws().root, this.excludes());
    const out: { file: string; text: string }[] = [];
    for (const file of files) {
      if (!known.has(file) || matcher.ignores(file)) continue;
      const text = await readFile(await insideWorkspace(this.ws().root, file), 'utf8').catch(() => undefined);
      if (text !== undefined && text.length < 60_000) out.push({ file, text });
    }
    return out;
  }
  private async prepare(p: ParsedParams<'ai.prepare'>): Promise<ContextPreview> {
    const ai = this.ai;
    const { config, fingerprint } = await this.fingerprint();
    ai.createProvider(config); // Fails early with a clear message when settings are incomplete.
    if (!config.model) throw new ai.AiError('Choose a model in AI provider settings first.');
    let prompt: Ai.Prompt;
    let schema: Parameters<typeof Ai.previewText>[1]['schema'];
    let run: PendingAi['run'];
    if (p.task === 'enrich') {
      if (!this.project) await this.scan();
      const target = this.project!;
      schema = ai.EnrichReply;
      prompt = ai.enrichPrompt(target);
      run = async (signal, onProgress) => {
        const reply = await ai.generate(config, { ...prompt, schema: ai.EnrichReply, signal, onProgress });
        if (this.project !== target)
          throw new Error('The project was analyzed again while waiting. Describe it again to use the new analysis.');
        const r = ai.applyEnrichment(target, reply);
        this.project = r.model;
        await this.engine.setModel('project', r.model);
        await this.summarize('project');
        await this.persist('project');
        return {
          message: `Added a summary, ${r.described} descriptions, and ${r.inferred} inferred relationships.${r.rejected ? ` Discarded ${r.rejected} that did not match the code.` : ''}`,
        };
      };
    } else if (p.task === 'impact') {
      const report = this.impact ?? (await this.runImpact('HEAD'));
      const w = this.ws();
      if (!w.trusted) throw new Error('Trust this workspace to let UnfoldStack run Git.');
      const matcher = await createExclusions(w.root, this.excludes());
      const parts = (await readableDiff(w.root, report.base)).split(/^(?=diff --git )/m).filter((x) => {
        // Both names, so renaming an excluded file cannot expose it.
        const m = /^diff --git a\/(.+) b\/(.+)$/m.exec(x);
        return m && !matcher.ignores(m[1]!) && !matcher.ignores(m[2]!);
      });
      schema = ai.ImpactReply;
      prompt = ai.impactPrompt(report, parts.join(''));
      run = async (signal, onProgress) => {
        const r = await ai.generate(config, { ...prompt, schema: ai.ImpactReply, signal, onProgress });
        this.impact = {
          ...report,
          narrative: r.narrative,
          validation: [...new Set([...report.validation, ...r.checks])],
        };
        return { message: 'Added an explanation to the impact report.', impact: this.impact };
      };
    } else if (p.task === 'review') {
      const report = this.review ?? (await this.runReview('project'));
      const rules = await this.rules();
      const m = this.project!;
      const wanted =
        report.scope === 'changes'
          ? (await this.changes('HEAD')).map((c) => c.file)
          : ['middleware', 'controller', 'route', 'service', 'model'].flatMap((t) =>
              m.nodes.filter((n) => n.type === t && n.id.startsWith('file:')).map((n) => n.id.slice(5)),
            );
      const files = await this.sourceFor(wanted);
      if (!files.length) throw new Error('There is no analyzed source in this scope to review.');
      schema = ai.ReviewReply;
      prompt = ai.reviewPrompt(m, rules, report.findings, files);
      const sent = files.filter((f) => prompt.files.some((x) => x.file === f.file));
      run = async (signal, onProgress) => {
        const reply = await ai.generate(config, { ...prompt, schema: ai.ReviewReply, signal, onProgress });
        const { findings, rejected } = ai.acceptFindings(reply, m, sent);
        this.review = { ...report, findings: [...report.findings.filter((f) => f.source === 'static'), ...findings] };
        return {
          message: `${findings.length} AI finding${findings.length === 1 ? '' : 's'} added.${rejected ? ` Discarded ${rejected} without a valid source location.` : ''}`,
          review: this.review,
        };
      };
    } else if (p.task === 'sketch') {
      if (!p.idea?.trim()) throw new Error('Describe what to draw first.');
      schema = ai.SketchReply;
      prompt = ai.sketchPrompt(p.idea);
      run = async (signal, onProgress) => {
        const reply = await ai.generate(config, { ...prompt, schema: ai.SketchReply, signal, onProgress });
        const sketch = ai.acceptSketch(reply);
        if (!sketch.items.length) throw new Error('The reply had nothing to draw. Add more detail and try again.');
        return { message: 'Drew your description. Check it before you share it.', sketch };
      };
    } else if (p.task === 'structure') {
      const board = p.board;
      if (!board?.shapes.length) throw new Error('Draw something first.');
      schema = ai.StructureReply;
      prompt = ai.structurePrompt(board);
      run = async (signal, onProgress) => {
        const reply = await ai.generate(config, { ...prompt, schema: ai.StructureReply, signal, onProgress });
        return {
          message: 'Fixed the diagram. Press Undo if you prefer it as it was.',
          structure: { boardId: board.id, changes: ai.acceptStructure(reply) },
        };
      };
    } else {
      if (!p.idea?.trim()) throw new Error('Describe your idea first.');
      const answers = (p.answers ?? []).map((a) => ({ question: a.question ?? '', answer: a.answer ?? '' }));
      schema = ai.DesignReply;
      prompt = ai.designPrompt(p.idea, answers);
      run = async (signal, onProgress) => {
        const r = await ai.generate(config, { ...prompt, schema: ai.DesignReply, signal, onProgress });
        this.design = ai.designToModel(r);
        this.brief = r.brief;
        await this.engine.setModel('design', this.design);
        await this.summarize('design');
        await this.persist('design');
        return {
          message: `Designed ${this.design.name}.`,
          brief: r.brief,
          questions: answers.length ? [] : r.questions,
        };
      };
    }
    const id = randomUUID();
    this.previews.clear(); // Only the preview on screen may be sent.
    const info = PROVIDERS[config.provider];
    this.previews.set(id, { fingerprint, label: `Waiting for ${info.name}`, run });
    const payload = ai.previewText(config, { ...prompt, schema });
    return {
      id,
      task: p.task,
      provider: info.name,
      model: config.model,
      remote: isRemote(config),
      destination: config.baseUrl || info.baseUrl || `${info.name} API`,
      estimatedTokens: ai.estimateTokens(payload),
      files: prompt.files,
      redactions: prompt.redactions,
      payload,
    };
  }

  // ---------- Methods ----------
  private readonly handlers: Handlers = {
    'app.state': () => this.state(),
    'project.analyze': async ({ force }) => {
      await this.scan(force);
      return this.state();
    },
    'project.cancel': async () => {
      this.abort?.abort();
      if (this.scanning) {
        this.cancelled = true;
        this.engine.cancel();
      }
      return { ok: true };
    },
    'view.get': async ({ request, style }) => {
      await this.restore();
      return this.engine.call('layout', {
        request,
        style,
        edits: this.editsFor(request),
        ...(this.impact ? { impact: this.impact } : {}),
      });
    },
    'view.saveEdits': async ({ request, edits }) => {
      await this.platform.memory.set(`layout:${viewKey(request)}`, edits);
      return { ok: true };
    },
    'style.set': async ({ style }) => {
      await this.platform.memory.set('style', style);
      await this.pushState();
      return { ok: true };
    },
    'view.mermaid': async (r) => ({
      text: await this.engine.call('mermaid', {
        request: r,
        edits: this.editsFor(r),
        ...(this.impact ? { impact: this.impact } : {}),
      }),
    }),
    'node.get': async ({ model, id }) => {
      const m = this[model];
      // Overview boxes stand for a layer of a module: "layer:api/module:server/routes".
      const real = id.startsWith('layer:') ? id.slice(id.indexOf('/') + 1) : id;
      const node = m?.nodes.find((n) => n.id === real);
      if (!m || !node) throw new Error('That component is not in the current analysis.');
      const names = new Map(m.nodes.map((n) => [n.id, n.name]));
      const links = (a: 'from' | 'to', b: 'from' | 'to'): NodeDetail['incoming'] =>
        m.edges
          .filter((e) => e[a] === real)
          .slice(0, 60)
          .map((edge) => ({ edge, name: names.get(edge[b])! }));
      return { node, incoming: links('to', 'from'), outgoing: links('from', 'to') };
    },
    'node.search': async ({ model, query }) => {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      const score = (name: string) => (name === q ? 0 : name.startsWith(q) ? 1 : 2);
      return (this[model]?.nodes ?? [])
        .filter((n) => n.name.toLowerCase().includes(q) || n.id.toLowerCase().includes(q))
        .sort((a, b) => score(a.name.toLowerCase()) - score(b.name.toLowerCase()))
        .slice(0, 30)
        .map((n) => ({ id: n.id, name: n.name, type: n.type, ...(n.evidence[0] ? { file: n.evidence[0].file } : {}) }));
    },
    'source.open': async ({ file, line }) => {
      await this.platform.openSource(await insideWorkspace(this.ws().root, file), line);
      return { ok: true };
    },
    'impact.run': ({ base }) => this.runImpact(base),
    'drift.run': async () => {
      const file = await this.output('architecture', 'architecture.json');
      const baseline = await this.readModel(file).catch((e: unknown) => {
        throw new Error(`The saved baseline could not be read. ${errorMessage(e)}`, { cause: e });
      });
      if (!baseline) throw new Error('Save the current architecture as a baseline first.');
      await this.scan();
      return (this.drift = await this.engine.call('drift', { baseline }));
    },
    'drift.saveBaseline': async () => {
      await this.scan();
      const file = await this.output('architecture', 'architecture.json');
      const previous = await readFile(file, 'utf8').catch(() => undefined);
      if (previous !== undefined) {
        const go = await this.platform.confirm(
          'Replace the architecture baseline?',
          'Future drift checks will compare against the code as it is now. The old baseline is kept in the history folder.',
          'Replace baseline',
        );
        if (!go) return { saved: false };
        const archived = await this.output(
          'history',
          `architecture-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`,
        );
        await mkdir(path.dirname(archived), { recursive: true });
        await rename(file, archived);
      }
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(this.project, null, 2));
      await this.pushState();
      return { saved: true };
    },
    'review.run': ({ scope }) => this.runReview(scope),
    'rules.open': async () => {
      const file = await this.output('rules.json');
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(DEFAULT_RULES, null, 2) + '\n', { flag: 'wx' }).catch(
        (e: NodeJS.ErrnoException) => {
          if (e.code !== 'EEXIST') throw e;
        },
      );
      await this.platform.openSource(file, 1);
      return { ok: true };
    },
    'onboarding.get': async () => {
      await this.scan();
      return this.engine.call('tour', undefined as never);
    },
    'export.diagram': async ({ requests, format, style }) => {
      const impact = this.impact ? { impact: this.impact } : {};
      const files: string[] = [];
      const outputs =
        format === 'mermaid'
          ? await Promise.all(
              requests.map(async (r) => ({
                name: r.view,
                data: await this.engine.call('mermaid', { request: r, edits: this.editsFor(r), ...impact }),
              })),
            )
          : await this.engine.call('export', {
              items: requests.map((request) => ({ request, style, edits: this.editsFor(request) })),
              format,
              ...impact,
            });
      for (const o of outputs) {
        const saved = await this.save(
          [
            'diagrams',
            `${requests[0]!.model === 'design' ? 'design-' : ''}${o.name}.${format === 'mermaid' ? 'mmd' : format}`,
          ],
          o.data,
        );
        if (saved) files.push(saved);
      }
      return { files };
    },
    'export.document': async ({ document }) => {
      const text = await this.engine.call('document', {
        document,
        ...(this.brief ? { brief: this.brief } : {}),
        ...(this.impact ? { impact: this.impact } : {}),
        ...(this.drift ? { drift: this.drift } : {}),
        ...(this.review ? { review: this.review } : {}),
      });
      const report = document === 'impact' || document === 'drift' || document === 'review';
      const saved = await this.save(
        [report ? 'reports' : 'documentation', `${document}.${document === 'model' ? 'json' : 'md'}`],
        text,
      );
      return { files: saved ? [saved] : [] };
    },
    'board.list': async () => this.boards(),
    'board.get': async ({ id }) => {
      const saved = this.platform.memory.get(`board:${id}`);
      if (!saved) throw new Error('That drawing no longer exists.');
      return Board.parse(saved);
    },
    'board.save': ({ board }) =>
      this.inTurn(async () => {
        await this.platform.memory.set(`board:${board.id}`, board);
        const list = this.boards();
        const entry = { id: board.id, name: board.name };
        const i = list.findIndex((b) => b.id === board.id);
        if (list[i]?.name !== board.name)
          await this.platform.memory.set('boards', i < 0 ? [...list, entry] : list.with(i, entry));
        return { ok: true as const };
      }),
    'board.delete': ({ id }) =>
      this.inTurn(async () => {
        const name = this.boards().find((b) => b.id === id)?.name ?? 'this drawing';
        if (!(await this.platform.confirm(`Delete "${name}"?`, 'This cannot be undone.', 'Delete drawing')))
          return { deleted: false };
        await this.platform.memory.set(
          'boards',
          this.boards().filter((b) => b.id !== id),
        );
        await this.platform.memory.set(`board:${id}`, undefined);
        return { deleted: true };
      }),
    'board.arrange': (p) => this.engine.call('arrange', p),
    'board.export': async ({ board, format }) => {
      if (!board.shapes.length && !board.links.length) throw new Error('Draw something first.');
      this.ws(); // Fails before the slow part when there is no folder to save into.
      const data = await this.engine.call('exportBoard', { board, format });
      const name = board.name
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 60);
      const saved = await this.save(['drawings', `${name || 'drawing'}.${format}`], data);
      return { files: saved ? [saved] : [] };
    },
    'files.reveal': async ({ file }) => {
      await this.platform.reveal(await insideWorkspace(this.ws().root, file));
      return { ok: true };
    },
    'settings.open': async ({ key }) => {
      await this.platform.openSettings(key);
      return { ok: true };
    },
    'ai.configure': async (c) => {
      await this.platform.setConfig(c);
      this.previews.clear();
      await this.pushState();
      return this.state();
    },
    'ai.setKey': async () => {
      const { provider } = this.providerConfig();
      const key = (await this.platform.promptSecret(`${PROVIDERS[provider].name} API key`))?.trim();
      if (key) await this.platform.secrets.set(this.secretKey(provider), key);
      this.previews.clear();
      await this.pushState();
      return this.state();
    },
    'ai.removeKey': async () => {
      await this.platform.secrets.delete(this.secretKey(this.providerConfig().provider));
      this.previews.clear();
      await this.pushState();
      return this.state();
    },
    'ai.test': async () => ({ message: await this.ai.testConnection((await this.fingerprint()).config) }),
    'ai.models': async () => this.ai.listModels((await this.fingerprint()).config),
    'ai.prepare': (p) => this.prepare(p),
    'ai.run': async ({ previewId }) => {
      const pending = this.previews.get(previewId);
      if (!pending) throw new Error('This preview has expired. Prepare the request again.');
      this.previews.delete(previewId);
      if ((await this.fingerprint()).fingerprint !== pending.fingerprint)
        throw new Error('The AI provider changed since this preview. Prepare the request again.');
      const abort = (this.abort = new AbortController());
      await this.setBusy({ label: pending.label, done: 0, total: 0 });
      let last = 0;
      try {
        return await pending.run(abort.signal, (chars) => {
          if (Date.now() - last < 250) return;
          last = Date.now();
          this.busy = { label: `Receiving the reply (${Math.round(chars / 100) / 10}k characters)`, done: 0, total: 0 };
          void this.pushState();
        });
      } finally {
        this.abort = undefined;
        await this.setBusy(null);
      }
    },
  };
}
