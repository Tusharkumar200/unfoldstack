// Loads the built extension in a real VS Code window, with its own profile, against a copy of an example.
// Usage: pnpm build && pnpm test:vscode [path to an unpacked VSIX]
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const extension = path.resolve(process.argv[2] ?? path.join(root, 'apps/vscode-extension'));
const code = [
  process.env.VSCODE_PATH,
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs/Microsoft VS Code/Code.exe'),
  'C:/Program Files/Microsoft VS Code/Code.exe',
  '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
  '/usr/share/code/code',
].find((p) => p && existsSync(p));
if (!code) throw new Error('VS Code was not found. Set VSCODE_PATH.');

const temp = mkdtempSync(path.join(tmpdir(), 'unfoldstack-vscode-'));
const project = path.join(temp, 'mern-application');
cpSync(path.join(root, 'test-fixtures/mern-application'), project, { recursive: true });
const report = path.join(temp, 'report.json');
writeFileSync(
  path.join(temp, 'suite.cjs'),
  `const vscode = require('vscode'); const fs = require('fs'); const path = require('path');
exports.run = async () => {
  const done = []; const ok = (name, v, detail) => done.push({ name, ok: !!v, detail: String(detail ?? '') });
  const until = async (f, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; ) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } };
  try {
    const ext = vscode.extensions.all.find((e) => e.packageJSON.name === 'unfoldstack-vscode');
    ok('extension is installed', ext);
    const api = await ext.activate();
    const commands = await vscode.commands.getCommands(true);
    const missing = ext.packageJSON.contributes.commands.filter((c) => !commands.includes(c.command));
    ok('every contributed command is registered', !missing.length, missing.map((c) => c.command));
    await vscode.commands.executeCommand('unfoldstack.analyzeProject');
    ok('the panel opens', api.panel());
    // The page itself must load, pass the content security policy, and ask for a scan.
    const seen = []; const began = Date.now(); const receive = api.controller.receive;
    api.controller.receive = function (m) { seen.push((m && m.method) + ' at ' + (Date.now() - began) + ' ms'); return receive.call(this, m); };
    let last; const state = await until(async () => { last = await api.controller.call('app.state', {}); return last.project && !last.busy && last; });
    ok('the page loads and its request scans the project', state && state.project.counts.endpoints === 7, JSON.stringify({ seen, waited: Date.now() - began, busy: last.busy, counts: last.project && last.project.counts, visible: api.panel().visible, focused: vscode.window.state.focused }));
    for (const c of ['generateArchitecture', 'generateErDiagram', 'generateSequenceDiagram', 'reviewArchitecture', 'startOnboarding', 'exportDocumentation', 'configureProvider', 'designSystem', 'draw']) await vscode.commands.executeCommand('unfoldstack.' + c);
    const d = await api.controller.call('view.get', { request: { view: 'er' }, style: 'bright' });
    ok('diagrams are drawn', d.nodes.length === 3, d.nodes.length);
    const files = (await api.controller.call('export.diagram', { requests: [{ view: 'high-level' }, { view: 'sequence' }], format: 'pdf', style: 'bright' })).files;
    ok('PDF export from the packaged worker', files.length === 1 && fs.readFileSync(path.join(${JSON.stringify(project)}, files[0])).subarray(0, 5).toString() === '%PDF-', files);
    await api.controller.call('source.open', { file: 'server/server.js', line: 3 });
    const editor = vscode.window.activeTextEditor;
    ok('source opens at the line', editor && editor.document.fileName.endsWith('server.js') && editor.selection.active.line === 2, editor && editor.selection.active.line);
    const p = await api.controller.call('ai.prepare', { task: 'enrich' }).then(() => 'no error', (e) => e.message);
    ok('the AI bundle loads and asks for a key', /API key/.test(p), p);
  } catch (e) { ok('no unexpected error', false, e && e.stack); }
  fs.writeFileSync(${JSON.stringify(report)}, JSON.stringify(done));
};`,
);
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ELECTRON_|VSCODE_)/.test(k)));
const child = spawn(
  code,
  [
    project,
    `--extensionDevelopmentPath=${extension}`,
    `--extensionTestsPath=${path.join(temp, 'suite.cjs')}`,
    `--user-data-dir=${path.join(temp, 'user')}`,
    `--extensions-dir=${path.join(temp, 'extensions')}`,
    '--disable-workspace-trust',
    '--disable-updates',
    '--skip-welcome',
    '--skip-release-notes',
    '--disable-telemetry',
    '--disable-gpu',
  ],
  { env, stdio: 'ignore' },
);
const timer = setTimeout(() => child.kill(), 80_000);
await new Promise((r) => child.on('exit', r));
clearTimeout(timer);
const results = existsSync(report)
  ? JSON.parse(readFileSync(report, 'utf8'))
  : [{ name: 'VS Code finished the checks', ok: false, detail: 'no report was written' }];
const all = process.env.VERBOSE;
for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'}  ${r.name}${r.ok && !all ? '' : `: ${r.detail}`}`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
await new Promise((r) => setTimeout(r, 1500));
rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
