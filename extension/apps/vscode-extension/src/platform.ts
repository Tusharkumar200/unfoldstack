import type { HostMessage } from '@unfoldstack/shared';

/** What the controller needs from its host. VS Code implements it; tests use an in-memory version. */
export interface Platform {
  workspace(): { root: string; name: string; trusted: boolean } | undefined;
  /** Private storage for caches, outside the workspace. */
  readonly storageDir: string;
  readonly engineScript: string;
  emit(message: HostMessage): void;
  config(): { exclude: string[]; outputDirectory: string; provider: string; model: string; baseUrl: string };
  setConfig(values: { provider: string; model: string; baseUrl: string }): Promise<void>;
  openSettings(key: 'exclude' | 'outputDirectory'): Promise<void>;
  secrets: {
    get(key: string): Promise<string | undefined>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
  };
  /** Masked input owned by the host. Undefined when dismissed. */
  promptSecret(title: string): Promise<string | undefined>;
  memory: { get<T>(key: string): T | undefined; set(key: string, value: unknown): Promise<void> };
  confirm(message: string, detail: string, action: string): Promise<boolean>;
  onExisting(file: string): Promise<'replace' | 'keep-both' | 'cancel'>;
  openSource(absolute: string, line: number): Promise<void>;
  reveal(absolute: string): Promise<void>;
  log(message: string): void;
}
