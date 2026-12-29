import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HostMessage } from '@unfoldstack/shared';
import type { Platform } from '../src/platform';

/** A VS Code stand-in that records what the controller asked for. Used by tests and the UI check. */
export function memoryPlatform(root: string, engineScript: string) {
  const secrets = new Map<string, string>();
  const memory = new Map<string, unknown>();
  const record = {
    messages: [] as HostMessage[],
    logs: [] as string[],
    opened: [] as { file: string; line: number }[],
    revealed: [] as string[],
    confirms: [] as string[],
    answer: true,
    existing: 'keep-both' as 'replace' | 'keep-both' | 'cancel',
    nextSecret: undefined as string | undefined,
    trusted: true,
    config: {
      exclude: ['node_modules/', '.git/', 'dist/'],
      outputDirectory: '.unfoldstack',
      provider: 'anthropic',
      model: '',
      baseUrl: '',
    },
    onEmit: undefined as ((m: HostMessage) => void) | undefined,
  };
  const platform: Platform = {
    workspace: () => ({ root, name: path.basename(root), trusted: record.trusted }),
    storageDir: mkdtempSync(path.join(tmpdir(), 'unfoldstack-storage-')),
    engineScript,
    emit(m) {
      record.messages.push(m);
      record.onEmit?.(m);
    },
    config: () => record.config,
    setConfig: async (v) => void Object.assign(record.config, v),
    openSettings: async () => undefined,
    secrets: {
      get: async (k) => secrets.get(k),
      set: async (k, v) => void secrets.set(k, v),
      delete: async (k) => void secrets.delete(k),
    },
    promptSecret: async () => record.nextSecret,
    memory: { get: <T>(k: string) => memory.get(k) as T | undefined, set: async (k, v) => void memory.set(k, v) },
    confirm: async (m) => {
      record.confirms.push(m);
      return record.answer;
    },
    onExisting: async () => record.existing,
    openSource: async (file, line) => void record.opened.push({ file, line }),
    reveal: async (file) => void record.revealed.push(file),
    log: (m) => void record.logs.push(m),
  };
  return { platform, record };
}
