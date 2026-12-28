/** Worker thread: everything slow or CPU-bound. Terminating it is how work gets cancelled. */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parentPort } from 'node:worker_threads';
import {
  analyzeImpact,
  architectureDocument,
  buildModel,
  buildTour,
  carryEnrichment,
  detectDrift,
  driftDocument,
  impactDocument,
  onboardingDocument,
  reviewDocument,
  reviewModel,
  staleDocs,
  summarize,
  type FileChange,
} from '@archvision/architecture-engine';
import { scanProject, type ProjectScan, type ScanCache } from '@archvision/project-scanner';
import type { ExportAssets } from '@archvision/export-engine';
import type {
  ArchitectureModel,
  Board,
  BoardFormat,
  Diagram,
  DiagramEdits,
  DesignBrief,
  DriftReport,
  ExportFormat,
  ImpactReport,
  ProjectSummary,
  StyleId,
  ReviewReport,
  Rule,
  TourStep,
  ViewRequest,
} from '@archvision/shared';
import { errorMessage, VIEW_INFO } from '@archvision/shared';
import { arrangeBoard, boardScene, layoutView, toMermaid } from '@archvision/visual-engine';
import type * as Exports from './exports';

export interface ScanParams {
  root: string;
  excludes: string[];
  cacheFile: string;
  commit?: string;
}
interface Drawn {
  request: ViewRequest;
  style: StyleId;
  edits: DiagramEdits;
}
let scan: ProjectScan | undefined;
let assets: Promise<ExportAssets> | undefined;
const models = new Map<string, ArchitectureModel>();

const model = (key: string): ArchitectureModel => {
  const m = models.get(key);
  if (!m) throw new Error(key === 'design' ? 'There is no design yet.' : 'Analyze the project first.');
  return m;
};
const loadAssets = () =>
  (assets ??= (async () => {
    const dir = path.join(__dirname, 'assets');
    const [resvgWasm, fontRegular, fontBold] = await Promise.all(
      ['resvg.wasm', 'IBMPlexSans-Regular.ttf', 'IBMPlexSans-SemiBold.ttf'].map((f) => readFile(path.join(dir, f))),
    );
    return { resvgWasm: resvgWasm!, fontRegular: fontRegular!, fontBold: fontBold! };
  })());

async function readCache(file: string): Promise<ScanCache | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as ScanCache;
  } catch {
    return undefined; // Missing or damaged: a full scan rebuilds it.
  }
}

const ops = {
  async scan(p: ScanParams, progress: (done: number, total: number, label: string) => void) {
    const result = await scanProject({
      root: p.root,
      excludes: p.excludes,
      cache: await readCache(p.cacheFile),
      onProgress: progress,
    });
    scan = result.scan;
    progress(1, 1, 'Connecting the pieces');
    const next = carryEnrichment(models.get('project'), buildModel(scan, p.commit ? { commit: p.commit } : {}));
    models.set('project', next);
    if (scan.parsed > 0) {
      await mkdir(path.dirname(p.cacheFile), { recursive: true });
      const tmp = `${p.cacheFile}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify(result.cache));
      await rename(tmp, p.cacheFile);
    }
    return { model: next, parsed: scan.parsed, reused: scan.reused };
  },
  async setModel(p: { key: string; model: ArchitectureModel }) {
    models.set(p.key, p.model);
  },
  async summary(p: { key: string; rules: Rule[] }): Promise<ProjectSummary> {
    const m = model(p.key);
    const r = p.key === 'design' ? undefined : reviewModel(m, p.rules, 'project');
    return summarize(m, r?.findings ?? [], r?.rulesChecked.length ?? 0);
  },
  layout: (p: Drawn & { impact?: ImpactReport }): Promise<Diagram> =>
    layoutView(model(p.request.model), p.request, p.style, p.edits, p.impact),
  async mermaid(p: { request: ViewRequest; edits: DiagramEdits; impact?: ImpactReport }) {
    return toMermaid(model(p.request.model), p.request, p.impact, p.edits);
  },
  async export(p: {
    items: Drawn[];
    format: Exclude<ExportFormat, 'mermaid'>;
    impact?: ImpactReport;
  }): Promise<{ name: string; data: Uint8Array }[]> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on demand from its own bundle
    const { exportGif, exportPdf, exportPng, exportPptx, exportSvg } = require('./exports.js') as typeof Exports;
    const a = await loadAssets();
    const drawn = await Promise.all(
      p.items.map((i) => layoutView(model(i.request.model), i.request, i.style, i.edits, p.impact)),
    );
    const usable = drawn.filter((d) => !d.empty && d.nodes.length);
    if (!usable.length) throw new Error(drawn[0]?.empty ?? 'There is nothing to export.');
    const m = model(p.items[0]!.request.model);
    if (p.format === 'pdf')
      return [
        {
          name: usable.length > 1 ? 'architecture' : usable[0]!.view,
          data: await exportPdf(usable, a, `${m.name} architecture`),
        },
      ];
    if (p.format === 'pptx')
      return [
        {
          name: usable.length > 1 ? 'architecture' : usable[0]!.view,
          data: await exportPptx(m, usable, p.items[0]!.style, a),
        },
      ];
    const out: { name: string; data: Uint8Array }[] = [];
    for (const d of usable) {
      if (p.format === 'gif' && d.kind !== 'sequence') {
        if (usable.length > 1) continue;
        throw new Error('Animated export works on request sequences, because they have an order to play.');
      }
      out.push({
        name: d.view,
        data: p.format === 'svg' ? exportSvg(d, a) : p.format === 'gif' ? await exportGif(d, a) : await exportPng(d, a),
      });
    }
    if (!out.length) throw new Error('Animated export works on request sequences, because they have an order to play.');
    return out;
  },
  arrange: (p: { board: Board; parents?: Record<string, string> | undefined }) => arrangeBoard(p.board, p.parents),
  async exportBoard(p: { board: Board; format: BoardFormat }): Promise<Uint8Array> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on demand from its own bundle
    const { scenePdf, scenePng, scenePptx, sceneSvg } = require('./exports.js') as typeof Exports;
    const a = await loadAssets();
    const scene = boardScene(p.board);
    if (p.format === 'svg') return sceneSvg(scene, a);
    if (p.format === 'png') return scenePng(scene, a);
    const page = { title: p.board.name, scene };
    return p.format === 'pdf' ? scenePdf([page], a, p.board.name) : scenePptx(page, a);
  },
  async impact(p: { changes: FileChange[]; base: string }): Promise<ImpactReport> {
    const facts = new Map(scan?.files.map((f) => [f.path, f.functions]));
    return analyzeImpact(model('project'), p.changes, {
      base: p.base,
      docs: scan?.docs ?? [],
      functions: (f) => facts.get(f) ?? [],
    });
  },
  async drift(p: { baseline: ArchitectureModel }): Promise<DriftReport> {
    return detectDrift(p.baseline, model('project'), scan?.docs ?? []);
  },
  async review(p: { rules: Rule[]; scope: 'project' | 'changes'; files: string[] }): Promise<ReviewReport> {
    const r = reviewModel(model('project'), p.rules, p.scope, p.files);
    // Broken documentation links belong to the whole-project picture only.
    if (p.scope === 'project') r.findings.push(...staleDocs(model('project'), scan?.docs ?? []));
    return r;
  },
  async tour(): Promise<TourStep[]> {
    return buildTour(model('project'), scan);
  },
  async document(p: {
    document: string;
    brief?: DesignBrief;
    impact?: ImpactReport;
    drift?: DriftReport;
    review?: ReviewReport;
  }): Promise<string> {
    const key = p.document === 'design' ? 'design' : 'project';
    if (p.document === 'model') return JSON.stringify(model('project'), null, 2);
    if (p.document === 'onboarding') return onboardingDocument(model(key), buildTour(model(key), scan));
    if (p.document === 'impact' && p.impact) return impactDocument(p.impact);
    if (p.document === 'drift' && p.drift) return driftDocument(p.drift);
    if (p.document === 'review' && p.review) return reviewDocument(p.review);
    if (p.document !== 'architecture' && p.document !== 'design')
      throw new Error('Run this analysis first, then save it.');
    const m = model(key);
    const views = (['c4-context', 'c4-container', 'high-level', 'er', 'sequence', 'deployment'] as const).map(
      (view) => ({ title: VIEW_INFO[view].title, text: toMermaid(m, { view, model: key }) }),
    );
    return architectureDocument(
      m,
      views.filter((v) => !v.text.includes('empty["')),
      p.brief,
    );
  },
};
export type Ops = typeof ops;
export type OpName = keyof Ops;

parentPort?.on('message', (msg: { id: number; op: OpName; params: never }) => {
  void (async () => {
    let last = 0;
    const progress = (done: number, total: number, label: string) => {
      const now = Date.now();
      if (now - last < 80) return;
      last = now;
      parentPort!.postMessage({ id: msg.id, progress: { done, total, label } });
    };
    try {
      const op = ops[msg.op] as (p: never, progress: unknown) => Promise<unknown>;
      parentPort!.postMessage({ id: msg.id, ok: true, result: await op(msg.params, progress) });
    } catch (e) {
      parentPort!.postMessage({ id: msg.id, ok: false, error: errorMessage(e) });
    }
  })();
});
