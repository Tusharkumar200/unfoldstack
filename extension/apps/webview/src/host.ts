import type { HostMessage, Method, Params, Result } from '@unfoldstack/shared';

interface VsCodeApi {
  postMessage(m: unknown): void;
  getState(): unknown;
  setState(s: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;
const api = acquireVsCodeApi();

const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
const listeners = new Set<(m: HostMessage) => void>();
let next = 1;

window.addEventListener('message', (e: MessageEvent<HostMessage>) => {
  const m = e.data;
  if (m.kind === 'response') {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.ok) p?.resolve(m.result as never);
    else p?.reject(new Error(m.error));
  } else for (const l of listeners) l(m);
});

export function call<M extends Method>(method: M, params?: Params<M>): Promise<Result<M>> {
  const id = next++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    api.postMessage({ kind: 'request', id, method, params: params ?? {} });
  });
}
export const onHost = (l: (m: HostMessage) => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const remembered = <T>(fallback: T): T => ({ ...fallback, ...(api.getState() as Partial<T> | undefined) });
export const remember = (s: unknown): void => void api.setState(s);
