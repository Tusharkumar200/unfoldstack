import { Worker } from 'node:worker_threads';
import type { ArchitectureModel } from '@unfoldstack/shared';
import type { OpName, Ops } from './engine';

type Progress = (p: { done: number; total: number; label: string }) => void;
type OpParams<O extends OpName> = Parameters<Ops[O]>[0];
type OpResult<O extends OpName> = Awaited<ReturnType<Ops[O]>>;

export class CancelledError extends Error {
  constructor() {
    super('Cancelled.');
  }
}

/** Owns the worker, restarting it (and restoring its models) after a cancel or crash. */
export class EngineClient {
  private worker: Worker | undefined;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: Progress }
  >();
  private readonly models = new Map<string, ArchitectureModel>();

  constructor(private readonly script: string) {}

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(this.script);
    this.worker = w;
    w.on(
      'message',
      (m: { id: number; ok?: boolean; result?: unknown; error?: string; progress?: Parameters<Progress>[0] }) => {
        const p = this.pending.get(m.id);
        if (!p) return;
        if (m.progress) return p.progress?.(m.progress);
        this.pending.delete(m.id);
        if (m.ok) p.resolve(m.result);
        else p.reject(new Error(m.error));
      },
    );
    w.on('error', (e) => this.fail(w, new Error(`The analysis engine stopped: ${e.message}`)));
    w.on('exit', () => this.fail(w, new Error('The analysis engine stopped unexpectedly.')));
    for (const [key, model] of this.models)
      w.postMessage({ id: this.nextId++, op: 'setModel', params: { key, model } });
    return w;
  }
  private fail(w: Worker, e: Error) {
    if (this.worker !== w) return;
    this.worker = undefined;
    for (const p of this.pending.values()) p.reject(e);
    this.pending.clear();
  }

  call<O extends OpName>(op: O, params: OpParams<O>, progress?: Progress): Promise<OpResult<O>> {
    const w = this.start();
    const id = this.nextId++;
    return new Promise<OpResult<O>>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, ...(progress ? { progress } : {}) });
      w.postMessage({ id, op, params });
    });
  }
  async setModel(key: 'project' | 'design', model: ArchitectureModel) {
    this.models.set(key, model);
    await this.call('setModel', { key, model });
  }
  /** Records a model the worker already holds, so a restart can restore it. */
  remember(key: 'project' | 'design', model: ArchitectureModel) {
    this.models.set(key, model);
  }
  cancel() {
    const w = this.worker;
    if (!w) return;
    this.fail(w, new CancelledError());
    void w.terminate();
  }
  dispose() {
    this.cancel();
  }
}
