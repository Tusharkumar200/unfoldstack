import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Diagram, DiagramEdits, StyleId, ViewRequest } from '@unfoldstack/shared';
import { call } from './host';
import { useApp } from './store';

/** Drawings already seen, so going back to one is instant. */
const seen = new Map<string, Diagram>();
/** The newest edits per diagram, ahead of any drawing still being laid out. */
const edits = new Map<string, DiagramEdits>();
const history = new Map<string, { past: DiagramEdits[]; future: DiagramEdits[] }>();

export type Change = (f: (e: DiagramEdits) => DiagramEdits) => void;
export interface DiagramHandle {
  d: Diagram | undefined;
  error: string | undefined;
  reload: () => void;
  change: Change;
  undo?: () => void;
  redo?: () => void;
}

export function useDiagram(request: ViewRequest, options: { style?: StyleId; enabled?: boolean } = {}): DiagramHandle {
  const { act, state, results, style: chosen } = useApp();
  const { style = chosen, enabled = true } = options;
  const id = JSON.stringify(request);
  const summary = state?.[request.model ?? 'project'];
  const stamp = request.view === 'impact' ? results.impact?.createdAt : summary?.createdAt;
  const described = summary?.summary;
  const key = `${id}|${style}|${stamp}|${described ?? ''}`;
  const [got, setGot] = useState<{ id: string; d: Diagram }>();
  const [error, setError] = useState<{ id: string; text: string }>();
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current; // A slow reply must not replace the drawing that was asked for after it.
    try {
      const d = await call('view.get', { request: JSON.parse(id) as ViewRequest, style });
      if (mine !== turn.current) return;
      if (seen.size > 40) seen.clear();
      seen.set(key, d);
      edits.set(id, d.edits);
      setGot({ id, d });
      setError(undefined);
    } catch (e) {
      if (mine === turn.current) setError({ id, text: (e as Error).message });
    }
  }, [id, style, key]);
  useEffect(() => {
    if (enabled) void load();
    const asked = turn;
    return () => void asked.current++;
  }, [load, enabled]);

  const save = useCallback(
    (next: DiagramEdits) => {
      turn.current++; // Whatever is on its way was drawn before this change.
      edits.set(id, next);
      for (const k of seen.keys()) if (k.startsWith(`${id}|`)) seen.delete(k);
      void act('view.saveEdits', { request: JSON.parse(id) as ViewRequest, edits: next }).then(load);
    },
    [id, act, load],
  );
  // While a new style is being drawn, the old drawing stays up instead of a blank page.
  const d = got?.id === id ? got.d : seen.get(key);
  return useMemo(() => {
    const h = history.get(id) ?? { past: [], future: [] };
    history.set(id, h);
    const now = () => edits.get(id) ?? d!.edits;
    return {
      d,
      error: error?.id === id ? error.text : undefined,
      reload: () => void load(),
      change: (f) => {
        if (!d) return;
        const before = now();
        const next = f(before);
        if (JSON.stringify(next) === JSON.stringify(before)) return;
        h.past.push(before);
        h.future = [];
        save(next);
      },
      ...(h.past.length
        ? {
            undo: () => {
              const last = h.past.pop();
              if (!last) return;
              h.future.push(now());
              save(last);
            },
          }
        : {}),
      ...(h.future.length
        ? {
            redo: () => {
              const next = h.future.pop();
              if (!next) return;
              h.past.push(now());
              save(next);
            },
          }
        : {}),
    };
  }, [d, error, id, load, save]);
}
