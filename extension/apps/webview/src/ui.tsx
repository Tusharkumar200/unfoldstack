import clsx from 'clsx';
import { AlertTriangle, FileCode2, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import type { Evidence, Finding, Severity } from '@unfoldstack/shared';
import { useApp } from './store';

export function Button({
  kind = 'plain',
  small,
  className,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'quiet'; small?: boolean }) {
  return (
    <button
      type="button"
      {...p}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] transition-colors',
        small ? 'h-7 px-2' : 'h-8 px-3',
        kind === 'primary' && 'bg-action font-semibold text-action-text enabled:hover:brightness-110',
        kind === 'plain' && 'border border-field-line bg-field enabled:hover:bg-hover',
        kind === 'quiet' && 'enabled:hover:bg-hover',
        className,
      )}
    />
  );
}
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select
    {...p}
    className={clsx('h-8 min-w-0 rounded-[3px] border border-field-line bg-field px-2 text-text', className)}
  />
);
export const fieldClass =
  'w-full rounded-[3px] border border-field-line bg-field px-2.5 py-1.5 text-text placeholder:text-quiet';

export function Page({
  title,
  intro,
  actions,
  children,
}: {
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-[1040px] px-8 pb-16 pt-8 max-[720px]:px-4">
        <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
          <div className="min-w-0 max-w-[62ch]">
            <h1 className="text-[24px] font-semibold leading-tight">{title}</h1>
            {intro && <p className="mt-1.5 text-quiet">{intro}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
        <div className="mt-7 space-y-9">{children}</div>
      </div>
    </div>
  );
}
export const Section = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <section>
    <div className="mb-2.5 flex items-baseline justify-between gap-4">
      <h2 className="text-[16px] font-semibold">{title}</h2>
      {aside && <span className="text-quiet">{aside}</span>}
    </div>
    {children}
  </section>
);
export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="max-w-[56ch] border-l-2 border-line py-1 pl-4">
    <p className="font-semibold">{title}</p>
    {children && <p className="mt-1 text-quiet">{children}</p>}
    {action && <div className="mt-3">{action}</div>}
  </div>
);
export const Working = ({ label }: { label: string }) => (
  <p className="flex items-center gap-2 text-quiet" role="status">
    <LoaderCircle size={16} className="animate-spin" aria-hidden /> {label}
  </p>
);
export const Problem = ({ message, action }: { message: string; action?: ReactNode }) => (
  <div role="alert" className="flex items-start gap-2.5 border-l-2 border-signal py-1 pl-4">
    <AlertTriangle size={17} className="mt-0.5 shrink-0 text-signal" aria-hidden />
    <div>
      <p>{message}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  </div>
);

/** A source location. Clicking it opens the file at that line. */
export function Source({ at, showText }: { at: Evidence; showText?: boolean }) {
  const { act } = useApp();
  return (
    <button
      type="button"
      onClick={() => act('source.open', { file: at.file, line: at.line })}
      className="group flex max-w-full items-baseline gap-1.5 rounded-[2px] text-left"
      title={`Open ${at.file} at line ${at.line}`}
    >
      <FileCode2 size={13} className="shrink-0 translate-y-0.5 text-quiet" aria-hidden />
      <span className="min-w-0">
        <span className="break-all underline decoration-rule underline-offset-2 group-hover:decoration-current">
          {at.file}:{at.line}
        </span>
        {showText && at.text && <code className="mt-0.5 block truncate text-[12px] text-quiet">{at.text}</code>}
      </span>
    </button>
  );
}

export const SEVERITY: Record<Severity, { label: string; className: string }> = {
  high: { label: 'High', className: 'bg-signal' },
  medium: { label: 'Medium', className: 'bg-data' },
  low: { label: 'Low', className: 'bg-line' },
};
export const SeverityMark = ({ value }: { value: Severity }) => (
  <span className="inline-flex w-[76px] shrink-0 items-center gap-2">
    <span
      className={clsx(
        'size-2.5',
        SEVERITY[value].className,
        value === 'low' && 'rounded-full',
        value === 'medium' && 'rotate-45',
      )}
      aria-hidden
    />
    {SEVERITY[value].label}
  </span>
);

export function Findings({ items, none }: { items: Finding[]; none: string }) {
  if (!items.length) return <p className="text-quiet">{none}</p>;
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {items.map((f) => (
        <li key={f.id}>
          <details className="group">
            <summary className="flex list-none items-baseline gap-3 py-2.5 hover:bg-hover">
              <SeverityMark value={f.severity} />
              <span className="min-w-0 flex-1 font-semibold">{f.title}</span>
              {f.source === 'ai' && (
                <span className="shrink-0 rounded-[2px] border border-dashed border-line px-1.5 text-[12px] text-quiet">
                  From AI, verify
                </span>
              )}
            </summary>
            <div className="space-y-2.5 pb-4 pl-[88px] pr-2 max-[720px]:pl-2">
              {f.detail && <p className="break-words">{f.detail}</p>}
              {f.evidence.length > 0 && (
                <ul className="space-y-1">
                  {f.evidence.map((e, i) => (
                    <li key={i}>
                      <Source at={e} showText />
                    </li>
                  ))}
                </ul>
              )}
              <p>
                <span className="font-semibold">Suggested: </span>
                {f.suggestion}
              </p>
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function Dialog({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto flex max-h-[86vh] w-[min(760px,92vw)] flex-col rounded-[5px] border border-rule bg-frame p-0 text-text backdrop:bg-black/50"
    >
      <h2 className="px-6 pt-5 text-[18px] font-semibold">{title}</h2>
      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">{children}</div>
      <div className="flex justify-end gap-2 border-t border-rule px-6 py-3.5">{footer}</div>
    </dialog>
  );
}
