import clsx from 'clsx';
import {
  Compass,
  FileDown,
  GitCompareArrows,
  House,
  KeyRound,
  Lightbulb,
  ListChecks,
  PenTool,
  Ruler,
  Waypoints,
  X,
} from 'lucide-react';
import { Component, StrictMode, useState, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Screen } from '@unfoldstack/shared';
import { Architecture } from './architecture';
import { Draw } from './draw';
import './index.css';
import { Design, Documents, Drift, Impact, Onboarding, Overview, ProviderSettings, Review, Welcome } from './screens';
import { Provider, useApp } from './store';
import { Button, Dialog, Problem, Working } from './ui';

const NAV: [Screen, string, ComponentType<{ size?: number; className?: string; color?: string }>, string][] = [
  ['overview', 'Overview', House, 'ui'],
  ['architecture', 'Architecture', Waypoints, 'api'],
  ['draw', 'Draw', PenTool, 'external'],
  ['impact', 'Change impact', GitCompareArrows, 'external'],
  ['drift', 'Drift', Ruler, 'data'],
  ['review', 'Review', ListChecks, 'logic'],
  ['onboarding', 'Project tour', Compass, 'ui'],
  ['design', 'New system', Lightbulb, 'data'],
  ['documents', 'Documents', FileDown, 'api'],
  ['provider', 'AI provider', KeyRound, 'logic'],
];
const SCREENS: Record<Screen, ComponentType> = {
  welcome: Welcome,
  overview: Overview,
  architecture: Architecture,
  draw: Draw,
  impact: Impact,
  drift: Drift,
  review: Review,
  onboarding: Onboarding,
  design: Design,
  documents: Documents,
  provider: ProviderSettings,
};

const Logo = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden className="shrink-0 text-action">
    <path
      d="M16.5 6.25 12 4 3 8.5l9 4.5 5-2.5M16.5 6.25v4.25L21 3.5zM3 12.75l9 4.5 9-4.5M3 17l9 4.5 9-4.5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  </svg>
);

function SendDialog() {
  const { preview: p, closePreview, act, setResults, notify, go } = useApp();
  if (!p) return null;
  const send = async () => {
    closePreview();
    const r = await act('ai.run', { previewId: p.id });
    if (!r) return;
    setResults({
      ...(r.impact ? { impact: r.impact } : {}),
      ...(r.review ? { review: r.review } : {}),
      ...(r.brief ? { brief: r.brief } : {}),
      ...(r.sketch ? { sketch: r.sketch } : {}),
      ...(r.questions ? { questions: r.questions } : {}),
      ...(r.structure ? { structure: r.structure } : {}),
    });
    if (p.task === 'design') go('design');
    if (p.task === 'sketch' || p.task === 'structure') go('draw');
    notify({ text: r.message });
  };
  return (
    <Dialog
      title={p.remote ? `Send this to ${p.provider}?` : `Run this with ${p.provider}?`}
      onClose={closePreview}
      footer={
        <>
          <Button onClick={closePreview}>Cancel</Button>
          <Button kind="primary" onClick={() => void send()}>
            {p.remote ? `Send to ${p.provider}` : 'Run'}
          </Button>
        </>
      }
    >
      <dl className="grid grid-cols-[130px_1fr] gap-y-1.5">
        <dt className="text-quiet">Destination</dt>
        <dd className="break-all">
          {p.destination}
          {p.remote ? '' : ' (this computer)'}
        </dd>
        <dt className="text-quiet">Model</dt>
        <dd>{p.model}</dd>
        <dt className="text-quiet">Size</dt>
        <dd>
          About {p.estimatedTokens.toLocaleString()} tokens, plus the reply.{' '}
          {p.remote && 'Your provider bills you for both.'}
        </dd>
        <dt className="text-quiet">Source files</dt>
        <dd>
          {p.files.length ? p.files.map((f) => f.file).join(', ') : 'None. Only names and structure are included.'}
        </dd>
        <dt className="text-quiet">Secrets removed</dt>
        <dd>{p.redactions || 'None found'}</dd>
      </dl>
      <details className="mt-4" open>
        <summary className="font-semibold">Exact text</summary>
        <pre
          tabIndex={0}
          className="mt-2 max-h-[38vh] overflow-auto whitespace-pre-wrap break-words rounded-[3px] border border-rule bg-side p-3 text-[12px] leading-[1.55]"
        >
          {p.payload}
        </pre>
      </details>
      <p className="mt-2 text-quiet">
        If the reply is not in the required format, this is sent once more with a note about what was wrong.
      </p>
    </Dialog>
  );
}

/** One broken screen must not blank the whole workspace. */
class Guard extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="p-8">
        <Problem
          message={`This screen could not be shown. ${this.state.error.message}`}
          action={<Button onClick={() => this.setState({ error: undefined as never })}>Try again</Button>}
        />
      </div>
    );
  }
}

function App() {
  const { state, failed, screen, go, notice, notify, act } = useApp();
  const [closing, setClosing] = useState(false);
  if (failed)
    return (
      <div className="p-8">
        <Problem message={`UnfoldStack could not start. ${failed}`} />
      </div>
    );
  if (!state)
    return (
      <div className="p-8">
        <Working label="Opening the workspace" />
      </div>
    );
  const Current = SCREENS[screen];
  const b = state.busy;
  return (
    <div className="flex h-full">
      <nav
        aria-label="UnfoldStack"
        className="flex w-[164px] shrink-0 flex-col border-r border-rule bg-side py-3 max-[760px]:w-12"
      >
        <button
          type="button"
          onClick={() => go('welcome')}
          className="mb-3 px-4 text-left text-[15px] font-semibold max-[760px]:px-0 max-[760px]:text-center"
        >
          <span className="flex items-center gap-2 max-[760px]:justify-center">
            <Logo />
            <span className="max-[760px]:hidden">UnfoldStack</span>
          </span>
          <span className="mt-0.5 block text-[11px] font-normal text-quiet max-[760px]:hidden">
            Your architecture, unfolded.
          </span>
        </button>
        {NAV.map(([id, label, Icon, color]) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-current={screen === id ? 'page' : undefined}
            onClick={() => go(id)}
            className={clsx(
              'flex items-center gap-2.5 px-4 py-1.5 text-left',
              screen === id ? 'bg-active text-active-text' : 'hover:bg-hover',
            )}
          >
            <Icon size={17} className="shrink-0" color={screen === id ? 'currentColor' : `var(--${color})`} />
            <span className="max-[760px]:hidden">{label}</span>
          </button>
        ))}
      </nav>
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
          <Guard key={screen}>
            <Current />
          </Guard>
        </div>
        {(b || notice) && (
          <div className="relative z-40 border-t border-rule bg-side">
            {b && (
              <div className="flex items-center gap-4 px-4 py-2" role="status">
                <span className="w-[210px] truncate">{b.label}</span>
                <progress
                  className="h-1.5 flex-1 accent-(--action)"
                  {...(b.total > 1 ? { value: b.done, max: b.total } : {})}
                  aria-label={b.label}
                />
                <Button
                  small
                  disabled={closing}
                  onClick={() => {
                    setClosing(true);
                    void act('project.cancel').finally(() => setClosing(false));
                  }}
                >
                  Cancel
                </Button>
              </div>
            )}
            {notice && (
              <div className="flex items-center gap-3 px-4 py-2" role={notice.error ? 'alert' : 'status'}>
                <p
                  className={clsx(
                    'min-w-0 flex-1 break-words border-l-2 pl-3',
                    notice.error ? 'border-signal' : 'border-(--logic)',
                  )}
                >
                  {notice.text}
                </p>
                {notice.file && (
                  <Button small onClick={() => void act('files.reveal', { file: notice.file! })}>
                    Show file
                  </Button>
                )}
                <Button small kind="quiet" aria-label="Dismiss" onClick={() => notify(undefined)}>
                  <X size={15} />
                </Button>
              </div>
            )}
          </div>
        )}
      </main>
      <SendDialog />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider>
      <App />
    </Provider>
  </StrictMode>,
);
