import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  AppState,
  ContextPreview,
  DesignBrief,
  DriftReport,
  ImpactReport,
  Method,
  Params,
  Result,
  ReviewReport,
  Screen,
  Sketch,
  StyleId,
  TourStep,
  ViewRequest,
} from '@unfoldstack/shared';
import { call, onHost, remember, remembered } from './host';

export interface Results {
  impact?: ImpactReport;
  drift?: DriftReport;
  review?: ReviewReport;
  tour?: TourStep[];
  brief?: DesignBrief;
  /** A diagram the AI wrote, waiting to be drawn. */
  sketch?: Sketch | undefined;
  questions?: Result<'ai.run'>['questions'];
  /** AI fixes waiting to be applied to a drawing. */
  structure?: Result<'ai.run'>['structure'];
}
export interface Notice {
  text: string;
  error?: boolean;
  file?: string;
}
interface Store {
  state: AppState | null;
  failed?: string;
  screen: Screen;
  view: ViewRequest;
  results: Results;
  notice?: Notice;
  preview?: ContextPreview;
  /** Increments when a command asks the current screen to run. */
  runToken: number;
  theme: 'light' | 'dark';
  /** The look of every diagram. */
  style: StyleId;
  go: (s: Screen, v?: ViewRequest) => void;
  setResults: (r: Partial<Results>) => void;
  notify: (n?: Notice) => void;
  /** Calls the host and reports failures. Resolves to undefined when it failed. */
  act: <M extends Method>(m: M, p?: Params<M>) => Promise<Result<M> | undefined>;
  askAi: (p: Params<'ai.prepare'>) => Promise<void>;
  closePreview: () => void;
}
const Ctx = createContext<Store | null>(null);
export const useApp = () => useContext(Ctx)!;

const themeNow = () =>
  document.body.classList.contains('vscode-dark') ||
  (document.body.classList.contains('vscode-high-contrast') &&
    !document.body.classList.contains('vscode-high-contrast-light'))
    ? 'dark'
    : 'light';

export function Provider({ children }: { children: ReactNode }) {
  const saved = useRef(
    remembered<{ screen: Screen; view: ViewRequest }>({
      screen: 'welcome',
      view: { view: 'high-level', model: 'project' },
    }),
  );
  const [state, setState] = useState<AppState | null>(null);
  const [failed, setFailed] = useState<string>();
  const [screen, setScreen] = useState<Screen>(saved.current.screen);
  const [view, setView] = useState<ViewRequest>(saved.current.view);
  const [results, merge] = useState<Results>({});
  const [notice, notify] = useState<Notice>();
  const [preview, setPreview] = useState<ContextPreview>();
  const [runToken, setRun] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>(themeNow);

  const go = useCallback((s: Screen, v?: ViewRequest) => {
    setScreen(s);
    if (v) setView(v);
    notify(undefined);
  }, []);
  const setResults = useCallback((r: Partial<Results>) => merge((x) => ({ ...x, ...r })), []);
  const act = useCallback(async <M extends Method>(m: M, p?: Params<M>) => {
    try {
      return await call(m, p);
    } catch (e) {
      const text = (e as Error).message;
      notify(text === 'Cancelled.' ? { text: 'Cancelled. Nothing was changed.' } : { text, error: true });
      return undefined;
    }
  }, []);
  const askAi = useCallback(
    async (p: Params<'ai.prepare'>) => {
      const r = await act('ai.prepare', p);
      if (r) setPreview(r);
    },
    [act],
  );

  useEffect(() => remember({ screen, view }), [screen, view]);
  // Good news clears itself. Problems stay until they are read.
  useEffect(() => {
    if (!notice || notice.error) return;
    const t = setTimeout(() => notify(undefined), notice.file ? 12_000 : 5_000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(themeNow()));
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const off = onHost((m) => {
      if (m.kind === 'state') setState(m.state);
      if (m.kind === 'navigate') {
        go(m.screen, m.view);
        if (m.run) setRun((n) => n + 1);
      }
    });
    call('app.state').then(setState, (e: Error) => setFailed(e.message));
    return () => {
      off();
      observer.disconnect();
    };
  }, [go]);

  const value = useMemo<Store>(
    () => ({
      state,
      screen,
      view,
      results,
      runToken,
      theme,
      // Until one is chosen, follow the editor: a white sheet in a dark window is a glare.
      style: state?.style ?? (theme === 'dark' ? 'cloud' : 'bright'),
      go,
      setResults,
      notify,
      act,
      askAi,
      closePreview: () => setPreview(undefined),
      ...(failed ? { failed } : {}),
      ...(notice ? { notice } : {}),
      ...(preview ? { preview } : {}),
    }),
    [state, failed, screen, view, results, notice, preview, runToken, theme, go, setResults, act, askAi],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Runs `fn` when a command asked for it, and tracks whether it is in progress. */
export function useRun(fn: () => Promise<unknown>): [boolean, () => void] {
  const { runToken } = useApp();
  const [running, setRunning] = useState(false);
  const latest = useRef(fn);
  latest.current = fn;
  const active = useRef(false);
  const start = useCallback(() => {
    if (active.current) return;
    active.current = true;
    setRunning(true);
    void latest.current().finally(() => {
      active.current = false;
      setRunning(false);
    });
  }, []);
  const seen = useRef(0);
  useEffect(() => {
    if (runToken > seen.current && runToken > consumed) {
      consumed = runToken;
      start();
    }
    seen.current = runToken;
  }, [runToken, start]);
  return [running, start];
}
/** A run request belongs to the first screen that sees it, not to every screen opened later. */
let consumed = 0;
