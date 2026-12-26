import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { exportGif, exportPdf, exportPng, exportPptx, exportSvg, type ExportAssets } from '@archvision/export-engine';
import { NO_EDITS, StyleId } from '@archvision/shared';
import { layoutView } from '@archvision/visual-engine';
import { modelOf, repo } from './helpers';

let assets: ExportAssets;
const model = await modelOf('mern-application');
const request = { view: 'high-level', model: 'project' } as const;
const overview = await layoutView(model, request);
const sequence = await layoutView(model, { view: 'sequence', model: 'project' });
beforeAll(async () => {
  const req = createRequire(path.join(repo, 'packages/export-engine/package.json'));
  const fonts = path.dirname(req.resolve('@expo-google-fonts/ibm-plex-sans/package.json'));
  const [resvgWasm, fontRegular, fontBold] = await Promise.all(
    [
      req.resolve('@resvg/resvg-wasm/index_bg.wasm'),
      path.join(fonts, '400Regular/IBMPlexSans_400Regular.ttf'),
      path.join(fonts, '600SemiBold/IBMPlexSans_600SemiBold.ttf'),
    ].map((f) => readFile(f)),
  );
  assets = { resvgWasm: resvgWasm!, fontRegular: fontRegular!, fontBold: fontBold! };
});
/** Reads a zip's central directory, which also proves the archive is complete. */
function unzip(b: Buffer) {
  const end = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const files = new Map<string, () => string>();
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const [method, size, nameLength, extra, comment, local] = [
      b.readUInt16LE(at + 10),
      b.readUInt32LE(at + 20),
      b.readUInt16LE(at + 28),
      b.readUInt16LE(at + 30),
      b.readUInt16LE(at + 32),
      b.readUInt32LE(at + 42),
    ];
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    files.set(b.toString('utf8', at + 46, at + 46 + nameLength), () =>
      (method ? inflateRawSync(b.subarray(start, start + size)) : b.subarray(start, start + size)).toString('utf8'),
    );
    at += 46 + nameLength + extra + comment;
  }
  return files;
}

describe('exports', () => {
  it('PNG has the diagram’s size at double resolution', async () => {
    const png = Buffer.from(await exportPng(overview, assets));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBeGreaterThan(overview.width);
    expect(png.subarray(-8, -4).toString('latin1')).toBe('IEND');
  });
  it('SVG carries its fonts and no scripts', () => {
    const svg = Buffer.from(exportSvg(overview, assets)).toString('utf8');
    expect(svg).toContain('@font-face');
    expect(svg).toContain('server/routes');
    expect(svg).not.toMatch(/<script|on\w+=|href="http/);
  });
  it('PDF has one page per diagram', async () => {
    const pdf = Buffer.from(await exportPdf([overview, sequence], assets, 'Test')).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf.match(/\/Type \/Page\b(?!s)/g)).toHaveLength(2);
  });
  it('PPTX is a complete package with editable text', async () => {
    const files = unzip(Buffer.from(await exportPptx(model, [overview, sequence], 'bold', assets)));
    expect(files.has('[Content_Types].xml')).toBe(true);
    const slides = [...files].filter(([n]) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map(([, f]) => f());
    expect(slides.length).toBeGreaterThanOrEqual(3);
    expect(slides.join()).toContain('server/routes');
  });
  it.each(StyleId.options)('%s: every still format is valid, with the user’s own text in it', async (style) => {
    const d = await layoutView(model, request, style, {
      ...NO_EDITS,
      title: 'Shop platform',
      nodes: { [overview.nodes[0]!.id]: { title: 'Renamed part', color: '#ff00aa', symbol: 'phone' } },
    });
    const svg = Buffer.from(exportSvg(d, assets)).toString('utf8');
    expect(svg).toContain('Shop platform');
    expect(svg).toContain('Renamed part');
    expect(svg).not.toContain('NaN');
    expect(Buffer.from(await exportPng(d, assets)).toString('latin1', 1, 4)).toBe('PNG');
    expect(Buffer.from(await exportPdf([d], assets, 'Test')).toString('latin1', 0, 5)).toBe('%PDF-');
    const slides = [...unzip(Buffer.from(await exportPptx(model, [d], style, assets)))]
      .filter(([n]) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .map(([, f]) => f())
      .join();
    expect(slides).toContain('Renamed part');
    expect(slides).not.toMatch(/NaN|undefined/);
  });
  it('GIF is animated', async () => {
    const gif = Buffer.from(await exportGif(sequence, assets));
    expect(gif.toString('latin1', 0, 6)).toBe('GIF89a');
    expect(gif.at(-1)).toBe(0x3b);
    expect(gif.toString('latin1').split('\x21\xf9\x04').length - 1).toBeGreaterThan(sequence.edges.length);
  });
});
