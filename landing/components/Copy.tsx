'use client';

import { useState } from 'react';

export function Copy({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('done');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2500);
  };
  return (
    <button className="copy" onClick={copy}>
      <span aria-live="polite">{{ idle: 'Copy commands', done: 'Copied', failed: 'Select the text to copy it' }[state]}</span>
    </button>
  );
}
