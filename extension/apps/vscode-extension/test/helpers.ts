import { execFile, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildModel } from '@unfoldstack/architecture-engine';
import { DEFAULT_EXCLUDES, scanProject } from '@unfoldstack/project-scanner';

export const repo = path.resolve(import.meta.dirname, '../../..');
export const modelOf = async (name: string) =>
  buildModel((await scanProject({ root: path.join(repo, 'test-fixtures', name), excludes: DEFAULT_EXCLUDES })).scan);

/** Builds the real worker into a temporary folder, so tests never run a stale bundle. */
export async function buildEngine() {
  const out = mkdtempSync(path.join(tmpdir(), 'unfoldstack-dist-'));
  await promisify(execFile)(process.execPath, [
    path.join(repo, 'apps/vscode-extension/esbuild.mjs'),
    '--dev',
    `--outdir=${out}`,
  ]);
  return {
    engine: path.join(out, 'engine.js'),
    remove: () => rmSync(out, { recursive: true, force: true, maxRetries: 5 }),
  };
}
export const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, stdio: 'pipe' },
  );
export const fixtures = path.join(repo, 'test-fixtures');
export function copyExample(name: string) {
  const root = path.join(mkdtempSync(path.join(tmpdir(), 'unfoldstack-project-')), name);
  cpSync(path.join(repo, 'test-fixtures', name), root, { recursive: true });
  git(root, 'init', '-q');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'first');
  return {
    root,
    write: (f: string, text: string) => writeFileSync(path.join(root, f), text),
    remove: () => rmSync(path.dirname(root), { recursive: true, force: true, maxRetries: 5 }),
  };
}

/** A local HTTP server standing in for a model service. */
export async function modelServer(
  reply: (body: Record<string, unknown>, n: number) => { status?: number; type: string; body: string } | 'hang',
) {
  const requests: { url: string; headers: IncomingMessage['headers']; body: Record<string, unknown> }[] = [];
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (c: Buffer) => (text += c.toString()));
    req.on('end', () => {
      const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      requests.push({ url: req.url!, headers: req.headers, body });
      const r = reply(body, requests.length);
      if (r === 'hang') return;
      res.writeHead(r.status ?? 200, { 'content-type': r.type }).end(r.body);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () => (server.closeAllConnections(), server.close()),
  };
}
const events = (xs: [string | undefined, unknown][]) => ({
  type: 'text/event-stream',
  body: xs
    .map(([e, d]) => `${e ? `event: ${e}\n` : ''}data: ${typeof d === 'string' ? d : JSON.stringify(d)}\n\n`)
    .join(''),
});
export const openAiReply = (content: string, finish = 'stop') => {
  const chunk = (delta: object, finish_reason: string | null) => ({
    id: '1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'm',
    choices: [{ index: 0, delta, finish_reason }],
  });
  return events([
    [undefined, chunk({ role: 'assistant', content }, null)],
    [undefined, chunk({}, finish)],
    [undefined, '[DONE]'],
  ]);
};
export const claudeReply = (text: string, stop = 'end_turn') =>
  events([
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'm',
          type: 'message',
          role: 'assistant',
          model: 'claude',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
    ],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    [
      'message_delta',
      { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } },
    ],
    ['message_stop', { type: 'message_stop' }],
  ]);
export const geminiReply = (text: string) =>
  events([
    [undefined, { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', index: 0 }] }],
  ]);
