// Drives the built webview in Chrome against the real controller and engine, on a copy of the MERN example.
// Usage: pnpm build && pnpm test:ui [screenshot folder]
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'apps/vscode-extension/dist');
const shots = path.resolve(process.argv[2] ?? path.join(root, 'node_modules/.cache/ui-shots'));
mkdirSync(shots, { recursive: true });
if (!existsSync(path.join(dist, 'webview/main.js'))) throw new Error('Run "pnpm build" first.');

// The controller, bundled for Node together with the in-memory platform.
const harness = path.join(root, 'node_modules/.cache/ui-harness.mjs');
await build({
  stdin: {
    contents: `export { Controller } from './src/controller'; export { memoryPlatform } from './test/memory-platform';`,
    resolveDir: path.join(root, 'apps/vscode-extension'),
    loader: 'ts',
  },
  outfile: harness,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'warning',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
const { Controller, memoryPlatform } = await import(pathToFileURL(harness).href);

const project = path.join(mkdtempSync(path.join(tmpdir(), 'unfoldstack-ui-')), 'mern-application');
cpSync(path.join(root, 'test-fixtures/mern-application'), project, { recursive: true });
const git = (...a) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a],
    { cwd: project, stdio: 'ignore' },
  );
git('init', '-q');
git('add', '.');
git('commit', '-qm', 'first');
const service = path.join(project, 'server/services/orderService.js');

// A local stand-in for a model server. It proves the request flow, not the quality of any real model.
const received = [];
const ai = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url.endsWith('/models'))
      return res
        .setHeader('content-type', 'application/json')
        .end(JSON.stringify({ object: 'list', data: [{ id: 'local-model', object: 'model' }] }));
    received.push(JSON.parse(body));
    const content = JSON.stringify(
      body.includes('<description>')
        ? {
            items: [
              { name: 'Rider', kind: 'person', technology: '', description: '', group: '' },
              { name: 'Taxi app', kind: 'box', technology: 'Kotlin', description: 'Books rides', group: '' },
              { name: 'Rides', kind: 'database', technology: '', description: '', group: '' },
            ],
            links: [
              { from: 'Rider', to: 'Taxi app', label: 'Books with', technology: '', both: false },
              { from: 'Taxi app', to: 'Rides', label: 'Saves to', technology: 'SQL', both: false },
            ],
          }
        : {
            narrative: 'Reply from the local test server.',
            checks: ['Place an order and confirm the stock count drops.'],
          },
    );
    res.setHeader('content-type', 'text/event-stream');
    res.write(
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'local-model', choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'local-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`,
    );
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => ai.listen(0, '127.0.0.1', r));

const { platform, record } = memoryPlatform(project, path.join(dist, 'engine.js'));
const controller = new Controller(platform, () => createRequire(import.meta.url)(path.join(dist, 'ai.js')));
const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome was not found. Set CHROME_PATH.');
const browser = await chromium.launch({ executablePath: chrome });
const page = await (
  await browser.newContext({
    viewport: { width: 1360, height: 860 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
record.onEmit = (m) => void page.evaluate((x) => window.postMessage(x, '*'), m).catch(() => undefined);
await page.exposeFunction('__host', (m) => controller.receive(JSON.parse(JSON.stringify(m))));
await page.addInitScript(() => {
  let saved;
  window.acquireVsCodeApi = () => ({
    postMessage: (m) => window.__host(m).then((r) => r && window.postMessage(r, '*')),
    getState: () => saved,
    setState: (s) => (saved = s),
  });
});
// Same policy as the extension's page, so a violation shows up here too.
const csp =
  "default-src 'none'; script-src 'nonce-test'; style-src-elem http://localhost; style-src-attr 'unsafe-inline'; font-src http://localhost; img-src http://localhost data:";
const TOKENS = {
  'vscode-dark':
    '--vscode-editor-background:#1e1e1e;--vscode-foreground:#ccc;--vscode-font-size:13px;--vscode-font-family:Segoe UI',
  'vscode-light':
    '--vscode-editor-background:#fff;--vscode-foreground:#3b3b3b;--vscode-font-size:13px;--vscode-font-family:Segoe UI',
};
await page.route('http://localhost/**', (r) => {
  const f = new URL(r.request().url()).pathname.slice(1);
  if (!f)
    return r.fulfill({
      contentType: 'text/html',
      body: `<!DOCTYPE html><html lang="en" style="${TOKENS['vscode-light']}"><head><meta http-equiv="Content-Security-Policy" content="${csp}"><link rel="stylesheet" href="main.css"><title>UnfoldStack</title></head><body class="vscode-light"><div id="root"></div><script type="module" nonce="test" src="main.js"></script></body></html>`,
    });
  if (f === 'favicon.ico') return r.fulfill({ status: 204 });
  return r.fulfill({ path: path.join(dist, 'webview', f) });
});
const theme = (t) =>
  page.evaluate(
    ([c, s]) => {
      document.body.className = c;
      document.documentElement.setAttribute('style', s);
    },
    [t, TOKENS[t]],
  );

let failed = 0;
let blocked = false;
const step = async (name, fn, essential = false) => {
  if (blocked) return;
  const t = Date.now();
  try {
    await fn();
    console.log(`ok    ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    failed++;
    blocked = essential;
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`);
    await page.screenshot({ path: path.join(shots, `fail-${failed}.png`) }).catch(() => undefined);
  }
};
const expect = (v, m) => {
  if (!v) throw new Error(m);
};
const shot = (n) => page.waitForTimeout(350).then(() => page.screenshot({ path: path.join(shots, `${n}.png`) }));
const nav = (n) =>
  page
    .getByRole('navigation', { name: 'UnfoldStack', exact: true })
    .getByRole('button', { name: n, exact: true })
    .click();
const button = (n) => page.getByRole('main').getByRole('button', { name: n, exact: true });
const saved = async (text) => {
  const notice = page.getByText(text).first();
  await notice.waitFor({ timeout: 12_000 });
  for (const f of (await notice.textContent()).replace(/^Saved /, '').split(', '))
    expect(statSync(path.join(project, f)).size > 100, `${f} is empty`);
};
page.setDefaultTimeout(4_000);

await page.goto('http://localhost/');
await step('welcome', async () => {
  await button('Analyze mern-application').waitFor();
  await shot('01-welcome');
});
await step(
  'analyze shows an overview of real counts',
  async () => {
    await button('Analyze mern-application').click();
    await page.getByRole('heading', { name: 'Technologies' }).waitFor({ timeout: 12_000 });
    await shot('02-overview');
    await theme('vscode-dark');
    await shot('03-overview-dark');
    await theme('vscode-light');
  },
  true,
);
const views = page.getByRole('navigation', { name: 'Diagrams' });
await step('every diagram opens', async () => {
  await nav('Architecture');
  for (const v of await views.getByRole('button').allTextContents()) {
    await views.getByRole('button', { name: v, exact: true }).click();
    await page
      .locator('.react-flow__node, [aria-label^="Inspect "]')
      .first()
      .or(page.getByText('Nothing to draw here'))
      .first()
      .waitFor();
    await shot(`view-${v.toLowerCase().replace(/\W+/g, '-')}`);
  }
});
await step('selecting a component shows evidence and opens its source', async () => {
  await views.getByRole('button', { name: 'File structure' }).click();
  await page.locator('.react-flow__node').first().waitFor();
  await page.getByLabel('Find a component').fill('orderController');
  await page.keyboard.press('Enter');
  const panel = page.getByRole('complementary', { name: 'Selected component' });
  await panel.getByRole('heading', { name: /^Depends on/ }).waitFor();
  await shot('04-inspector');
  await panel.getByRole('button', { name: 'Open source' }).click();
  await page.waitForTimeout(200);
  expect(record.opened.at(-1)?.file.endsWith('orderController.js'), `opened ${record.opened.at(-1)?.file}`);
});
await step('slow drawings: the last view asked for wins, and search waits for it', async () => {
  const { call } = controller;
  const slow = { er: 900, 'low-level': 300 };
  controller.call = async function (method, params) {
    const reply = await call.call(this, method, params);
    if (method === 'view.get') await new Promise((r) => setTimeout(r, slow[params.request.view] ?? 0));
    return reply;
  };
  try {
    await views.getByRole('button', { name: 'Database entities' }).click();
    await views.getByRole('button', { name: 'File structure' }).click();
    await page.getByLabel('Find a component').fill('orderController');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1300); // Past the late reply.
    // In the whole file structure, not in one module of it and not in the entities.
    await page.locator('[data-id="file:client/src/App.jsx"]').waitFor({ timeout: 1000 });
    await page.locator('.react-flow__node.selected[data-id$="orderController.js"]').waitFor({ timeout: 1000 });
  } finally {
    controller.call = call;
  }
});
await step('a dragged component stays where it was put', async () => {
  const node = page.locator('.react-flow__node').first();
  const id = await node.getAttribute('data-id');
  const b = await node.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 45, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const moved = await page.locator(`[data-id="${id}"]`).first().getAttribute('style');
  await views.getByRole('button', { name: 'Database entities' }).click();
  await page.waitForTimeout(300);
  await views.getByRole('button', { name: 'File structure' }).click();
  await page.locator('.react-flow__node').first().waitFor();
  const again = await page.locator(`[data-id="${id}"]`).first().getAttribute('style');
  const at = (s) => /translate\([^)]*\)/.exec(s)?.[0];
  expect(at(again) === at(moved), `${at(moved)} became ${at(again)}`);
});
const place = (l) => l.evaluate((e) => (({ x, y }) => ({ x, y }))(e.getBoundingClientRect()));
const names = () => page.locator('.react-flow__node').evaluateAll((all) => all.map((n) => n.textContent));
await step('selecting a component neither moves nor resizes the drawing', async () => {
  await views.getByRole('button', { name: 'System overview' }).click();
  const node = page.locator('.react-flow__node').first();
  await node.waitFor();
  await page.waitForTimeout(400);
  const before = await place(node);
  await node.click();
  await page.getByRole('region', { name: 'Appearance' }).waitFor();
  await page.waitForTimeout(400);
  const after = await place(node);
  expect(Math.abs(before.x - after.x) + Math.abs(before.y - after.y) < 1, JSON.stringify({ before, after }));
  await shot('14-selected');
});
await step('rename, recolour and change the symbol, then undo and redo', async () => {
  const panel = page.getByRole('complementary', { name: 'Selected component' });
  await panel.getByLabel('Name', { exact: true }).fill('Storefront');
  await page.keyboard.press('Enter');
  await panel.getByRole('heading', { name: 'Storefront' }).waitFor();
  await panel.getByRole('button', { name: 'Mobile app' }).click();
  await panel.locator('button[aria-label="Mobile app"][aria-pressed="true"]').waitFor();
  await panel
    .getByRole('button', { name: /^Colour #/ })
    .nth(3)
    .click();
  await page.waitForTimeout(400);
  await shot('15-edited');
  await panel.getByRole('button', { name: 'Close details' }).click();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
  }
  expect(!(await names()).some((t) => t.includes('Storefront')), 'undo left the new name');
  await button('Redo').click();
  await page.locator('.react-flow__node', { hasText: 'Storefront' }).waitFor();
});
await step('double-click renames in place', async () => {
  await page.locator('.react-flow__node', { hasText: 'Storefront' }).dblclick();
  await page.keyboard.type('Shop window');
  await page.keyboard.press('Enter');
  await page.locator('.react-flow__node', { hasText: 'Shop window' }).waitFor();
  await page.keyboard.press('Escape');
});
await step('add a component, connect it, label the link, then delete it', async () => {
  await button('Add').click();
  await shot('16-add');
  await page.getByRole('dialog', { name: 'Add a component' }).getByRole('button', { name: 'Load balancer' }).click();
  const added = page.locator('.react-flow__node[data-id^="custom:"]');
  await added.waitFor();
  await page.getByText('It was not found in the code').waitFor();
  await page
    .getByRole('complementary', { name: 'Selected component' })
    .getByRole('button', { name: 'Close details' })
    .click();
  // Out of the way of whatever is in the middle, so the grip can be reached.
  const b = await added.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 30);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 130, b.y + 90, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await added.hover();
  const grip = await added.locator('.joins').first().boundingBox();
  const to = await page.locator('.react-flow__node', { hasText: 'Shop window' }).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 4, { steps: 12 });
  await page.mouse.up();
  const link = page.getByRole('complementary', { name: 'Selected link' });
  await link.getByLabel('Label', { exact: true }).fill('sends visitors');
  await page.keyboard.press('Enter');
  await page.locator('.react-flow__edgelabel-renderer', { hasText: 'sends visitors' }).waitFor();
  await shot('17-connected');
  await added.click();
  await page.keyboard.press('Delete');
  await added.waitFor({ state: 'detached' });
  expect(!(await page.getByText('sends visitors').count()), 'the link outlived its component');
});
await step('every visual style draws, and the choice is kept', async () => {
  for (const s of ['Bright', 'Cloud', 'Night', 'Colour', 'Bold', 'Blueprint']) {
    await page.locator('button[aria-haspopup="dialog"]').first().click();
    const picker = page.getByRole('dialog', { name: 'Visual style' });
    if (s === 'Bright') await shot('18-styles');
    await picker.getByRole('button', { name: new RegExp(`^${s}`) }).click();
    await page.locator('button[aria-haspopup="dialog"]', { hasText: new RegExp(`^\\s*${s}`) }).waitFor();
    await page.waitForTimeout(400);
    await shot(`style-${s.toLowerCase()}`);
  }
  expect((await controller.call('app.state', {})).style === 'blueprint', 'the style was not saved');
  await controller.call('style.set', { style: 'bright' });
});
await step('menus hide, and the flow animates', async () => {
  await button('Hide menus').click();
  await page.getByRole('button', { name: 'Animate flow' }).click();
  await page.locator('.react-flow animateMotion').first().waitFor({ state: 'attached' });
  await shot('19-wide');
  await page.getByRole('button', { name: 'Stop flow' }).click();
  await button('Show menus').click();
});
await step('remove all edits brings back what the code says', async () => {
  await button('Remove all edits').click();
  await page.waitForTimeout(400);
  expect(!(await names()).some((t) => t.includes('Shop window')), 'an edit survived');
});
await step('exports from the toolbar', async () => {
  await page.getByLabel('Export this diagram').selectOption('png');
  await saved(/^Saved .+\.png/);
  await page.getByLabel('Export this diagram').selectOption('copy');
  await page.getByText('Copied the Mermaid source.').waitFor();
  expect(
    (await page.evaluate(() => navigator.clipboard.readText())).startsWith('flowchart'),
    'clipboard does not hold a flowchart',
  );
});
const board = () => controller.call('board.list', {}).then((l) => controller.call('board.get', { id: l.at(-1).id }));
const stage = page.getByRole('application', { name: 'Drawing' });
const tool = (n) => page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: n, exact: true });
const settled = () => page.waitForTimeout(450); // Past the delayed save.
const spot = async (fx, fy) => {
  const b = await stage.boundingBox();
  return [b.x + b.width * fx, b.y + b.height * fy];
};
await step('draw: shapes, typing on the page, an arrow and its label', async () => {
  await nav('Draw');
  await button('Write it as text').waitFor();
  await shot('20-draw-start');
  await tool('Box').click();
  await page.mouse.click(...(await spot(0.3, 0.45)));
  await page.keyboard.type('Web app\n[React]\nShows the shop');
  await page.keyboard.press('Escape');
  await page.keyboard.press('d');
  await page.mouse.click(...(await spot(0.65, 0.45)));
  await page.keyboard.type('Orders');
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  const [from, to] = [await spot(0.3, 0.45), await spot(0.65, 0.45)];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Saves to');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(...(await spot(0.3, 0.8)));
  await page.keyboard.type('Drawn by hand');
  await shot('21-draw-typing');
  await page.keyboard.press('Escape');
  await settled();
  const b = await board();
  expect(
    b.shapes.map((s) => s.text).join('|') === 'Web app\n[React]\nShows the shop|Orders|Drawn by hand',
    JSON.stringify(b.shapes),
  );
  expect(b.links.length === 1 && b.links[0].text === 'Saves to', JSON.stringify(b.links));
  expect(b.links[0].from === b.shapes[0].id && b.links[0].to === b.shapes[1].id, 'the arrow is not attached');
});
await step('draw: move with its arrow, grow by a dot, undo', async () => {
  const [x, y] = await spot(0.65, 0.45);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 90, { steps: 6 });
  await page.mouse.up();
  await shot('22-draw-selected');
  await page.locator('[data-grip="dot:2"]').click();
  await page.keyboard.type('Backup');
  await page.keyboard.press('Escape');
  await settled();
  let b = await board();
  expect(b.shapes.length === 4 && b.links.length === 2, `${b.shapes.length} shapes, ${b.links.length} arrows`);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await settled();
  b = await board();
  expect(
    b.shapes.length === 3 && b.links.length === 1 && Math.abs(b.shapes[1].x + 84 - (b.shapes[0].x + 88)) > 100,
    'undo',
  );
});
await step('draw: pen, delete, and colour', async () => {
  await tool('Pen').click();
  const [x, y] = await spot(0.45, 0.75);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i < 20; i++) await page.mouse.move(x + i * 6, y + Math.sin(i / 2) * 18);
  await page.mouse.up();
  await tool('Select').click();
  await page.mouse.click(x, y);
  await page.getByRole('complementary', { name: 'Appearance' }).getByRole('button', { name: 'Red' }).click();
  await settled();
  expect((await board()).shapes.at(-1).color === '#C93A52', 'the stroke kept its colour');
  await page.keyboard.press('Delete');
  await settled();
  expect((await board()).shapes.length === 3, 'the stroke was not deleted');
});
await step('draw: text and picture follow each other, without disturbing a manual layout', async () => {
  const before = (await board()).shapes[0];
  await button('Write as text').click();
  const text = page.getByLabel('Diagram text');
  expect((await text.inputValue()).startsWith('Web app [React]: Shows the shop'), await text.inputValue());
  await text.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nShopper -> Web app: Browses', { delay: 15 });
  await page.waitForTimeout(700);
  await shot('23-draw-text');
  await settled();
  const b = await board();
  expect(b.shapes.length === 4 && b.links.length === 2, JSON.stringify(b.shapes.map((s) => s.text)));
  expect(
    b.shapes.some((s) => s.kind === 'person' && s.text === 'Shopper'),
    'no person was drawn',
  );
  const after = b.shapes.find((s) => s.id === before.id);
  expect(after.x === before.x && after.y === before.y, 'a hand-placed shape moved');
});
await step('draw: a new drawing from the example, on both papers', async () => {
  await button('Close text').click();
  await button('Drawings').click();
  await page.getByRole('button', { name: 'New drawing' }).click();
  await button('Open an example').click();
  await page.locator('[data-shape="database"]').waitFor();
  await shot('24-draw-example');
  await button('Use dark paper').click();
  await shot('25-draw-dark');
  await settled();
  const b = await board();
  expect(
    b.name === 'Status dashboard' && b.shapes.length === 8 && b.links.length === 7,
    `${b.shapes.length}, ${b.links.length}`,
  );
});
await step('draw: play writes it step by step', async () => {
  await button('Play').click();
  const player = page.getByRole('dialog', { name: 'Play drawing' });
  await page.waitForTimeout(2600);
  await shot('26-draw-play');
  const count = () => player.locator('svg').first().locator('text').count();
  const early = await count();
  for (let i = 0; i < 16; i++) await page.keyboard.press('ArrowRight');
  await player.getByRole('button', { name: 'Replay' }).waitFor();
  expect((await count()) > early, 'nothing was added while playing');
  await page.keyboard.press('Escape');
  await player.waitFor({ state: 'detached' });
});
await step('draw: every export is saved', async () => {
  for (const f of ['png', 'svg', 'pdf', 'pptx']) {
    await page.getByLabel('Export this drawing').selectOption(f);
    await saved(new RegExp(`^Saved .+status-dashboard\\.${f}`));
  }
});
await step('draw: start from the project, then delete the drawing', async () => {
  await button('Drawings').click();
  await page.getByRole('button', { name: 'New drawing' }).click();
  await button('Start from my project').click();
  await page.locator('[data-shape]').first().waitFor();
  await shot('27-draw-project');
  await settled();
  await button('Drawings').click();
  const list = page.getByRole('dialog', { name: 'Your drawings' });
  await list.getByRole('listitem').nth(2).waitFor();
  expect((await list.getByRole('listitem').count()) === 3, 'three drawings were expected');
  await list.getByRole('button', { name: 'Delete mern-application' }).click();
  await page.waitForTimeout(400);
  expect((await controller.call('board.list', {})).length === 2, 'the drawing was not deleted');
  await page.keyboard.press('Escape');
});
await step('impact: no changes, then a real change', async () => {
  await nav('Change impact');
  await button('Analyze changes').click();
  await page.getByText('Nothing has changed since HEAD').waitFor({ timeout: 12_000 });
  writeFileSync(
    service,
    readFileSync(service, 'utf8').replace(/(async function \w+\([^)]*\) \{|=> \{)/, '$1\n  // changed by the UI check'),
  );
  await button('Analyze changes').click();
  await page.getByRole('heading', { name: 'Direct dependents', exact: true }).waitFor({ timeout: 12_000 });
  await shot('05-impact');
});
await step('AI: preview shows the exact text and nothing is sent until approved', async () => {
  await nav('AI provider');
  await page.getByRole('combobox', { name: /^Provider/ }).selectOption('custom');
  await page.getByLabel(/^Model/).fill('local-model');
  await page.getByLabel(/^Endpoint address/).fill(`http://127.0.0.1:${ai.address().port}/v1`);
  await button('Save settings').click();
  await page.getByText('Saved the provider settings.').waitFor();
  await shot('06-provider');
  await button('Load models').click();
  await page.getByText('Loaded 1 model.').waitFor();
  await nav('Change impact');
  await button('Explain with AI').click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 12_000 });
  await shot('07-ai-preview');
  expect(received.length === 0, 'a request was sent before approval');
  const shown = await dialog.locator('pre').textContent();
  await dialog.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByText('Reply from the local test server.').waitFor({ timeout: 12_000 });
  const sent = received[0].messages.map((m) => m.content).join('\n\n');
  expect(
    received.length === 1 && shown.trim() === sent.trim(),
    `sent text differs from the preview (${shown.length} and ${sent.length} characters)`,
  );
  await shot('08-impact-explained');
});
await step('draw: a description becomes a drawing through AI, after approval', async () => {
  await nav('Draw');
  await button('Drawings').click();
  await page.getByRole('button', { name: 'New drawing' }).click();
  await button('Write it as text').click();
  await page.getByLabel('Describe it to AI').fill('A taxi booking app');
  const before = received.length;
  await button('Draw with AI').click();
  const dialog = page.getByRole('dialog', { name: /^Run this with/ });
  await dialog.waitFor();
  expect(received.length === before, 'sent before approval');
  await dialog.getByRole('button', { name: 'Run', exact: true }).click();
  await page.locator('[data-shape]').nth(2).waitFor();
  expect((await page.getByLabel('Diagram text').inputValue()).includes('Taxi app -> Rides: Saves to [SQL]'), 'text');
  await shot('28-draw-ai');
});
await step('drift: save a baseline, change the code, see the difference', async () => {
  await nav('Drift');
  await button('Save current architecture as baseline').click();
  await page
    .getByRole('heading', { name: /drift|difference/i })
    .nth(1)
    .waitFor({ timeout: 12_000 });
  const routes = path.join(project, 'server/routes/orderRoutes.js');
  writeFileSync(
    routes,
    readFileSync(routes, 'utf8').replace(
      /(\w*[rR]outer)\.post\(/,
      "$1.delete('/drift-check', (req, res) => res.end());\n$1.post(",
    ),
  );
  await button('Check for drift').click();
  await page
    .getByText(/drift-check/)
    .first()
    .waitFor({ timeout: 12_000 });
  await shot('09-drift');
});
await step('review', async () => {
  await nav('Review');
  await button('Run review').click();
  await page.getByRole('heading', { name: /finding/ }).waitFor({ timeout: 12_000 });
  await shot('10-review');
});
await step('project tour, saved as a document', async () => {
  await nav('Project tour');
  await button('Start the tour').click();
  await page.getByRole('navigation', { name: 'Tour' }).waitFor({ timeout: 12_000 });
  await shot('11-tour');
  while (await page.getByRole('button', { name: /^Next: / }).count())
    await page.getByRole('button', { name: /^Next: / }).click();
  await button('Save as a document').click();
  await saved(/^Saved .+onboarding\.md/);
});
await step('documents: a deck and a PDF', async () => {
  await nav('Documents');
  await page.locator('.react-flow__node').first().waitFor();
  await shot('12-documents');
  await button('Export 4 diagrams').click();
  await saved(/^Saved .+\.pptx/);
  await page.getByLabel('Format').selectOption('pdf');
  await button('Export 4 diagrams').click();
  await saved(/^Saved .+\.pdf/);
});
await step('design screen', async () => {
  await nav('New system');
  await shot('13-design');
});
await step('narrow window, dark theme', async () => {
  await page.setViewportSize({ width: 620, height: 800 });
  await theme('vscode-dark');
  for (const s of ['Overview', 'Architecture', 'Draw', 'Change impact', 'Documents']) {
    await nav(s);
    await page.waitForTimeout(500);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await shot(`narrow-${s.toLowerCase().replace(' ', '-')}`);
    expect(over <= 0, `${s} scrolls sideways by ${over}px`);
  }
});
await step('no browser errors', async () =>
  expect(errors.length === 0, [...new Set(errors)].join(' | ').slice(0, 900)),
);

await browser.close();
controller.dispose();
ai.close();
rmSync(path.dirname(project), { recursive: true, force: true });
rmSync(platform.storageDir, { recursive: true, force: true });
if (blocked) console.log('Stopped: the remaining steps depend on the failed one.');
if (failed) console.log([...record.logs.slice(-5), ...new Set(errors)].join('\n').slice(0, 2000));
console.log(`Screenshots: ${shots}`);
process.exitCode = failed ? 1 : 0;
