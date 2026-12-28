import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { errorMessage, type HostMessage, type Screen, type ViewRequest } from '@archvision/shared';
import type * as Ai from './ai';
import { Controller } from './controller';
import type { Platform } from './platform';

type Navigate = Extract<HostMessage, { kind: 'navigate' }>;
const view = (v: ViewRequest['view']): ViewRequest => ({ view: v, model: 'project' });

const COMMANDS: Record<string, Omit<Navigate, 'kind'>> = {
  'archvision.openWorkspace': { screen: 'overview' },
  'archvision.analyzeProject': { screen: 'overview', run: true },
  'archvision.generateArchitecture': { screen: 'architecture', view: view('high-level'), run: true },
  'archvision.generateErDiagram': { screen: 'architecture', view: view('er'), run: true },
  'archvision.generateSequenceDiagram': { screen: 'architecture', view: view('sequence'), run: true },
  'archvision.analyzeImpact': { screen: 'impact', run: true },
  'archvision.detectDrift': { screen: 'drift', run: true },
  'archvision.reviewArchitecture': { screen: 'review', run: true },
  'archvision.startOnboarding': { screen: 'onboarding', run: true },
  'archvision.exportDocumentation': { screen: 'documents' },
  'archvision.configureProvider': { screen: 'provider' },
  'archvision.draw': { screen: 'draw' },
  'archvision.designSystem': { screen: 'design' },
};

const NAV: { label: string; icon: string; command: string }[] = [
  { label: 'Overview', icon: 'home', command: 'archvision.openWorkspace' },
  { label: 'Architecture', icon: 'type-hierarchy', command: 'archvision.generateArchitecture' },
  { label: 'Draw', icon: 'edit', command: 'archvision.draw' },
  { label: 'Change impact', icon: 'git-compare', command: 'archvision.analyzeImpact' },
  { label: 'Drift', icon: 'diff', command: 'archvision.detectDrift' },
  { label: 'Review', icon: 'checklist', command: 'archvision.reviewArchitecture' },
  { label: 'Onboarding', icon: 'compass', command: 'archvision.startOnboarding' },
  { label: 'Design a new system', icon: 'lightbulb', command: 'archvision.designSystem' },
  { label: 'Documents and exports', icon: 'export', command: 'archvision.exportDocumentation' },
  { label: 'AI provider', icon: 'key', command: 'archvision.configureProvider' },
];

export function activate(context: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel('ArchVision AI', { log: true });
  let panel: vscode.WebviewPanel | undefined;
  /** Navigation requested before the webview has loaded. */
  let queued: Navigate | undefined;
  let ready = false;

  // Antivirus software checks these on first use after an install. Start that now, side by side, not one by one later.
  for (const f of ['typescript', 'elk', 'engine', 'exports', 'ai'])
    readFile(context.asAbsolutePath(`dist/${f}.js`)).catch((e: unknown) => log.warn(errorMessage(e)));

  const cfg = () => vscode.workspace.getConfiguration('archvision');
  const platform: Platform = {
    workspace() {
      const f = vscode.workspace.workspaceFolders?.find((x) => x.uri.scheme === 'file');
      return f && { root: f.uri.fsPath, name: f.name, trusted: vscode.workspace.isTrusted };
    },
    storageDir: context.globalStorageUri.fsPath,
    engineScript: context.asAbsolutePath('dist/engine.js'),
    emit: (m) => void panel?.webview.postMessage(m),
    config: () => ({
      exclude: cfg().get<string[]>('exclude', []),
      outputDirectory: cfg().get('outputDirectory', '.archvision'),
      provider: cfg().get('ai.provider', 'anthropic'),
      model: cfg().get('ai.model', ''),
      baseUrl: cfg().get('ai.baseUrl', ''),
    }),
    async setConfig(v) {
      // User settings only: a repository must not be able to choose where code is sent.
      for (const k of ['provider', 'model', 'baseUrl'] as const)
        await cfg().update(`ai.${k}`, v[k], vscode.ConfigurationTarget.Global);
    },
    openSettings: async (key) =>
      void (await vscode.commands.executeCommand('workbench.action.openSettings', `archvision.${key}`)),
    secrets: {
      get: async (k) => context.secrets.get(k),
      set: async (k, v) => context.secrets.store(k, v),
      delete: async (k) => context.secrets.delete(k),
    },
    promptSecret: async (title) =>
      vscode.window.showInputBox({
        title,
        password: true,
        ignoreFocusOut: true,
        prompt: 'Stored in your operating system keychain through VS Code. It is never written to settings or files.',
      }),
    memory: { get: (k) => context.workspaceState.get(k), set: async (k, v) => context.workspaceState.update(k, v) },
    confirm: async (message, detail, action) =>
      (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action,
    async onExisting(file) {
      const c = await vscode.window.showWarningMessage(
        `${file} already exists.`,
        { modal: true, detail: 'Replace it, or save this one next to it with a timestamp?' },
        'Replace',
        'Keep both',
      );
      return c === 'Replace' ? 'replace' : c === 'Keep both' ? 'keep-both' : 'cancel';
    },
    async openSource(file, line) {
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      const at = new vscode.Position(Math.min(line, doc.lineCount) - 1, 0);
      const beside = panel?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;
      await vscode.window.showTextDocument(doc, {
        viewColumn: panel ? beside : vscode.ViewColumn.Active,
        selection: new vscode.Range(at, at),
      });
    },
    reveal: async (file) => void (await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file))),
    log: (m) => log.info(m),
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on demand from its own bundle
  const controller = new Controller(platform, () => require('./ai.js') as typeof Ai);

  const html = (webview: vscode.Webview) => {
    const nonce = randomBytes(16).toString('base64');
    const uri = (f: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview', f)).toString();
    const csp = [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src-elem ${webview.cspSource}`,
      "style-src-attr 'unsafe-inline'", // React Flow positions nodes with style attributes
      `font-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri('main.css')}">
<title>ArchVision AI</title>
</head>
<body><div id="root"></div><script type="module" nonce="${nonce}" src="${uri('main.js')}"></script></body>
</html>`;
  };

  const attach = (p: vscode.WebviewPanel) => {
    panel = p;
    ready = false;
    p.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
    p.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview')],
    };
    p.webview.html = html(p.webview);
    p.webview.onDidReceiveMessage(async (raw: unknown) => {
      const reply = await controller.receive(raw);
      if (reply) void p.webview.postMessage(reply);
      if (!ready) {
        ready = true;
        if (queued) void p.webview.postMessage(queued);
        queued = undefined;
      }
    });
    p.onDidDispose(() => {
      if (panel === p) panel = undefined;
    });
  };
  const open = (nav: Omit<Navigate, 'kind'>) => {
    const message: Navigate = { kind: 'navigate', ...nav };
    if (!panel)
      attach(
        vscode.window.createWebviewPanel('archvision', 'ArchVision AI', vscode.ViewColumn.Active, {
          retainContextWhenHidden: true,
        }),
      );
    else panel.reveal();
    if (ready) void panel!.webview.postMessage(message);
    else queued = message;
  };

  for (const [id, nav] of Object.entries(COMMANDS))
    context.subscriptions.push(vscode.commands.registerCommand(id, () => open(nav)));

  const tree: vscode.TreeDataProvider<(typeof NAV)[number]> = {
    getChildren: (e) => (e ? [] : NAV),
    getTreeItem: (n) => {
      const item = new vscode.TreeItem(n.label);
      item.iconPath = new vscode.ThemeIcon(n.icon);
      item.command = { command: n.command, title: n.label };
      return item;
    },
  };
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs,prisma,sql}');
  const touched = (u: vscode.Uri) => {
    if (!/[\\/](?:node_modules|\.git|dist|build|\.next|\.archvision)[\\/]/.test(u.fsPath)) controller.markStale();
  };
  context.subscriptions.push(
    log,
    { dispose: () => controller.dispose() },
    vscode.window.registerTreeDataProvider('archvision.navigation', tree),
    vscode.window.registerWebviewPanelSerializer('archvision', {
      async deserializeWebviewPanel(p) {
        attach(p);
      },
    }),
    watcher,
    watcher.onDidChange(touched),
    watcher.onDidCreate(touched),
    watcher.onDidDelete(touched),
    vscode.workspace.onDidChangeWorkspaceFolders(() => controller.workspaceChanged()),
    vscode.workspace.onDidGrantWorkspaceTrust(() => void controller.pushState()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('archvision')) controller.pushState().catch((x: unknown) => log.warn(errorMessage(x)));
    }),
  );
  log.info(`Ready. Storage: ${path.basename(context.globalStorageUri.fsPath)}`);
  // Returned for the integration test only.
  return { controller, panel: () => panel, screens: Object.values(COMMANDS).map((c): Screen => c.screen) };
}

export function deactivate() {}
