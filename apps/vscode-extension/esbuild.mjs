import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { notices } from '../../scripts/notices.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv.find((a) => a.startsWith('--outdir='))?.slice(9) ?? path.join(here, 'dist');
const production = !process.argv.includes('--dev');
const from = (pkg, id) => createRequire(path.join(here, '../../packages', pkg, 'package.json')).resolve(id);
const result = await build({
  metafile: true,
  absWorkingDir: here,
  // Separate files on purpose. Antivirus software checks a new file before its first use, which took 15 seconds
  // for one 7 MB engine. Smaller files are checked side by side, and exports only when needed.
  entryPoints: {
    extension: 'src/extension.ts',
    engine: 'src/engine.ts',
    exports: 'src/exports.ts',
    ai: 'src/ai.ts',
    typescript: from('project-scanner', 'typescript'),
    elk: from('visual-engine', 'elkjs/lib/elk.bundled.js'),
  },
  outdir: out,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['vscode', './ai.js', './exports.js'],
  minify: production,
  sourcemap: !production,
  legalComments: 'none',
  logLevel: 'warning',
  // elkjs only reaches for this when a separate worker file is configured, which it is not.
  plugins: [
    {
      name: 'separate-large-libraries',
      setup: (b) =>
        b.onResolve({ filter: /^(?:typescript|elkjs\/lib\/elk\.bundled\.js)$/ }, (a) =>
          a.kind === 'entry-point'
            ? undefined
            : { path: a.path === 'typescript' ? './typescript.js' : './elk.js', external: true },
        ),
    },
    {
      // The Node variant reads a file next to itself, which a bundle does not have. This one carries its data.
      name: 'embed-unicode-data',
      setup: (b) =>
        b.onLoad({ filter: /unicode-properties[\\/]binaryTrie\.node\.js$/ }, () => ({
          contents: "export * from './binaryTrie.browser.js';",
        })),
    },
  ],
  alias: { 'web-worker': './src/empty.ts' },
});
const req = createRequire(path.join(here, '../../packages/export-engine/package.json'));
const fonts = path.dirname(req.resolve('@expo-google-fonts/ibm-plex-sans/package.json'));
await mkdir(path.join(out, 'assets'), { recursive: true });
await Promise.all([
  copyFile(req.resolve('@resvg/resvg-wasm/index_bg.wasm'), path.join(out, 'assets/resvg.wasm')),
  copyFile(path.join(fonts, '400Regular/IBMPlexSans_400Regular.ttf'), path.join(out, 'assets/IBMPlexSans-Regular.ttf')),
  copyFile(
    path.join(fonts, '600SemiBold/IBMPlexSans_600SemiBold.ttf'),
    path.join(out, 'assets/IBMPlexSans-SemiBold.ttf'),
  ),
]);
if (production && out === path.join(here, 'dist')) {
  const webview = JSON.parse(
    await readFile(path.join(here, '../../node_modules/.cache/webview-modules.json'), 'utf8').catch(() => '[]'),
  );
  const bundled = Object.keys(result.metafile.inputs).map((f) => path.resolve(here, f));
  const list = notices([
    ...bundled,
    ...webview,
    req.resolve('@resvg/resvg-wasm/index_bg.wasm'),
    path.join(fonts, 'package.json'),
  ]);
  await writeFile(
    path.join(out, 'THIRD_PARTY_NOTICES.txt'),
    `ArchVision AI includes the following third-party software.\n\n${list.join(`\n\n${'='.repeat(80)}\n\n`)}\n`,
  );
  await copyFile(path.join(here, '../../LICENSE'), path.join(here, 'LICENSE'));
}
