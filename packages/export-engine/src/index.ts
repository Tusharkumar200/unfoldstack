import PDFDocument from 'pdfkit';
import PptxModule from 'pptxgenjs';
import * as gifenc from 'gifenc';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import type { ArchitectureModel, Diagram, StyleId } from '@archvision/shared';
import { arrowHead, buildScene, GRID, roundedPath, STYLES, toSvg, type Scene } from '@archvision/visual-engine';

/** Binary assets, loaded by the host. Bundling the font keeps every export identical across machines. */
export interface ExportAssets {
  resvgWasm: Uint8Array;
  fontRegular: Uint8Array;
  fontBold: Uint8Array;
}

let wasm: Promise<void> | undefined;
const ready = (a: ExportAssets) => (wasm ??= initWasm(a.resvgWasm));

function render(scene: Scene, assets: ExportAssets, scale: number) {
  const r = new Resvg(toSvg(scene), {
    fitTo: { mode: 'zoom', value: scale },
    font: {
      fontBuffers: [assets.fontRegular, assets.fontBold],
      defaultFontFamily: 'IBM Plex Sans',
      sansSerifFamily: 'IBM Plex Sans',
    },
  });
  const image = r.render();
  r.free();
  return image;
}

export const exportSvg = (d: Diagram, assets: ExportAssets) => sceneSvg(buildScene(d), assets);
export function sceneSvg(scene: Scene, assets: ExportAssets): Uint8Array {
  // Embedding the font keeps text inside its boxes in browsers that lack Plex.
  const face = (w: number, b: Uint8Array) =>
    `@font-face{font-family:'IBM Plex Sans';font-weight:${w};src:url(data:font/ttf;base64,${Buffer.from(b).toString('base64')})}`;
  return Buffer.from(toSvg(scene, { fontCss: face(400, assets.fontRegular) + face(600, assets.fontBold) }));
}

const MAX_PIXELS = 40_000_000;
export const exportPng = (d: Diagram, assets: ExportAssets) => scenePng(buildScene(d), assets);
export async function scenePng(scene: Scene, assets: ExportAssets): Promise<Uint8Array> {
  await ready(assets);
  const scale = Math.min(2, Math.sqrt(MAX_PIXELS / (scene.width * scene.height)));
  const image = render(scene, assets, scale);
  const png = image.asPng();
  image.free();
  return png;
}

export const exportPdf = (diagrams: Diagram[], assets: ExportAssets, title: string) =>
  scenePdf(
    diagrams.map((d) => ({ title: d.title, scene: buildScene(d) })),
    assets,
    title,
  );
export interface Drawing {
  title: string;
  scene: Scene;
}
export async function scenePdf(drawings: Drawing[], assets: ExportAssets, title: string): Promise<Uint8Array> {
  // Passing a font up front stops PDFKit from looking for its built-in metric files on disk.
  const doc = new PDFDocument({
    autoFirstPage: false,
    info: { Title: title, Creator: 'ArchVision AI' },
    font: Buffer.from(assets.fontRegular) as unknown as string,
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('regular', Buffer.from(assets.fontRegular));
  doc.registerFont('bold', Buffer.from(assets.fontBold));
  for (const { title: name, scene } of drawings) {
    // PDF viewers reject pages over 14400 units.
    const k = Math.min(1, 14000 / Math.max(scene.width, scene.height));
    doc.addPage({ size: [scene.width * k, scene.height * k], margin: 0 });
    doc.outline.addItem(name);
    doc.scale(k);
    doc.rect(0, 0, scene.width, scene.height).fill(scene.background);
    if (scene.grid) {
      doc.lineWidth(1).strokeColor(scene.grid);
      for (let x = 0; x < scene.width; x += GRID) doc.moveTo(x, 0).lineTo(x, scene.height);
      for (let y = 0; y < scene.height; y += GRID) doc.moveTo(0, y).lineTo(scene.width, y);
      doc.stroke();
    }
    doc.lineCap('round').lineJoin('round');
    for (const s of scene.shapes) {
      doc.undash();
      if ('dash' in s && s.dash) doc.dash(s.dash[0]!, { space: s.dash[1]! });
      if (s.kind === 'rect') {
        if (s.r) doc.roundedRect(s.x, s.y, s.w, s.h, Math.min(s.r, s.h / 2));
        else doc.rect(s.x, s.y, s.w, s.h);
        if (s.stroke) doc.lineWidth(s.width ?? 1);
        if (s.fill && s.stroke) doc.fillAndStroke(s.fill, s.stroke);
        else if (s.fill) doc.fill(s.fill);
        else doc.stroke(s.stroke ?? '#000000');
      } else if (s.kind === 'line') {
        doc.path(roundedPath(s.points)).lineWidth(s.width).stroke(s.stroke);
        if (s.arrow)
          doc
            .undash()
            .polygon(...arrowHead(s.points).map((p) => [p.x, p.y] as [number, number]))
            .fill(s.stroke);
      } else if (s.kind === 'path') {
        doc.path(s.d);
        if (s.stroke) doc.lineWidth(s.width ?? 1);
        if (s.fill && s.stroke) doc.fillAndStroke(s.fill, s.stroke);
        else if (s.fill) doc.fill(s.fill);
        else doc.stroke(s.stroke!);
      } else if (s.kind === 'marker') doc.circle(s.x, s.y, s.r).fill(s.fill);
      else {
        doc
          .font(s.bold ? 'bold' : 'regular')
          .fontSize(s.size)
          .fillColor(s.color);
        const w = doc.widthOfString(s.text);
        const x = s.align === 'center' ? s.x - w / 2 : s.align === 'right' ? s.x - w : s.x;
        doc.text(s.text, x, s.y, {
          lineBreak: false,
          baseline: 'alphabetic',
          // Ligatures would make "file" unfindable when searching the PDF.
          features: { liga: false } as never,
        });
      }
    }
  }
  doc.end();
  return done;
}

type SlidePoint = NonNullable<PptxModule.ShapeProps['points']>[number];
/** Turns path data into an editable PowerPoint freeform. Its points are relative to its own box. */
function outline(d: string, k: number) {
  const commands = [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map(
    ([, c, rest]) => [c!, (rest!.match(/-?[\d.]+/g) ?? []).map((n) => Number(n) * k)] as const,
  );
  const all = commands.flatMap(([, n]) => n);
  const xs = all.filter((_, i) => i % 2 === 0);
  const ys = all.filter((_, i) => i % 2 === 1);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const points = commands.map(([c, n]): SlidePoint => {
    if (c === 'Z') return { close: true };
    const end = { x: n.at(-2)! - x, y: n.at(-1)! - y };
    if (c === 'M') return { ...end, moveTo: true };
    if (c === 'L') return end;
    return { ...end, curve: { type: 'cubic', x1: n[0]! - x, y1: n[1]! - y, x2: n[2]! - x, y2: n[3]! - y } };
  });
  // A perfectly straight line still needs a box with some area.
  return { points, x, y, w: Math.max(0.001, Math.max(...xs) - x), h: Math.max(0.001, Math.max(...ys) - y) };
}
const hex = (c: string) => c.replace('#', '');
// Bundlers disagree about the default export of this CommonJS package.
const Pptx = ((PptxModule as unknown as { default?: typeof PptxModule }).default ?? PptxModule) as typeof PptxModule;

type Slide = ReturnType<InstanceType<typeof PptxModule>['addSlide']>;
const FONT = 'IBM Plex Sans';
const [W, H] = [13.333, 7.5];
/** Fills a slide with one drawing. */
async function drawSlide(slide: Slide, { title, scene }: Drawing, large: boolean, assets: ExportAssets) {
  const text = { fontFace: FONT, margin: 0 } as const;
  const box = { x: 0.15, y: 0.15, w: W - 0.3, h: H - 0.3 };
  const k = Math.min(box.w / scene.width, box.h / scene.height, 1 / 72);
  const ox = box.x + (box.w - scene.width * k) / 2;
  const oy = box.y + (box.h - scene.height * k) / 2;
  const pt = k * 72;
  // Native shapes stay editable. Past this size they are unreadable on a slide and slow to open.
  if (large) {
    const png = await scenePng(scene, assets);
    slide.addImage({
      data: `image/png;base64,${Buffer.from(png).toString('base64')}`,
      x: ox,
      y: oy,
      w: scene.width * k,
      h: scene.height * k,
      altText: title,
    });
    return;
  }
  for (const s of scene.shapes) {
    const dashType = 'dash' in s && s.dash ? (s.dash[0]! > 3 ? 'dash' : 'sysDot') : 'solid';
    if (s.kind === 'rect')
      slide.addShape(s.r ? 'roundRect' : 'rect', {
        x: ox + s.x * k,
        y: oy + s.y * k,
        w: s.w * k,
        h: s.h * k,
        ...(s.r ? { rectRadius: Math.min(s.r, s.h / 2) * k } : {}),
        ...(s.fill ? { fill: { color: hex(s.fill) } } : {}),
        ...(s.stroke ? { line: { color: hex(s.stroke), width: Math.max(0.25, (s.width ?? 1) * pt), dashType } } : {}),
      });
    else if (s.kind === 'line')
      s.points.slice(1).forEach((b, i) => {
        const a = s.points[i]!;
        const last = i === s.points.length - 2;
        slide.addShape('line', {
          x: ox + Math.min(a.x, b.x) * k,
          y: oy + Math.min(a.y, b.y) * k,
          w: Math.abs(b.x - a.x) * k,
          h: Math.abs(b.y - a.y) * k,
          flipH: b.x < a.x,
          flipV: b.y < a.y,
          line: {
            color: hex(s.stroke),
            width: Math.max(0.25, s.width * pt),
            dashType,
            ...(s.arrow && last ? { endArrowType: 'triangle' as const } : {}),
          },
        });
      });
    else if (s.kind === 'path') {
      const { points, ...at } = outline(s.d, k);
      slide.addShape('custGeom' as never, {
        x: ox + at.x,
        y: oy + at.y,
        w: at.w,
        h: at.h,
        points,
        ...(s.fill ? { fill: { color: hex(s.fill) } } : {}),
        ...(s.stroke ? { line: { color: hex(s.stroke), width: Math.max(0.25, (s.width ?? 1) * pt) } } : {}),
      });
    } else if (s.kind === 'text') {
      const w = s.width * k * 1.15 + 0.02;
      const x = s.align === 'center' ? s.x * k - w / 2 : s.align === 'right' ? s.x * k - w : s.x * k;
      slide.addText(s.text, {
        ...text,
        x: ox + x,
        y: oy + (s.y - s.size * 1.05) * k,
        w,
        h: s.size * 1.35 * k,
        fontSize: Math.max(1, Math.round(s.size * pt * 10) / 10),
        color: hex(s.color),
        bold: !!s.bold,
        align: s.align ?? 'left',
        valign: 'middle',
        wrap: false,
      });
    }
  }
}

export async function exportPptx(
  model: ArchitectureModel,
  diagrams: Diagram[],
  style: StyleId,
  assets: ExportAssets,
): Promise<Uint8Array> {
  await ready(assets);
  const p = STYLES[style];
  const pptx = new Pptx();
  const font = FONT;
  pptx.defineLayout({ name: 'WIDE', width: W, height: H });
  pptx.layout = 'WIDE';
  pptx.title = `${model.name} architecture`;
  pptx.theme = { headFontFace: font, bodyFontFace: font };
  const blank = () => {
    const s = pptx.addSlide();
    s.background = { color: hex(p.paper) };
    return s;
  };
  const text = { fontFace: font, color: hex(p.ink), margin: 0 } as const;

  const cover = blank();
  cover.addText(model.name, { ...text, x: 0.8, y: 2.3, w: 11.7, h: 1, fontSize: 44, bold: true, fit: 'shrink' });
  cover.addText(model.origin === 'design' ? 'Proposed architecture' : 'Architecture, as found in the code', {
    ...text,
    x: 0.8,
    y: 3.35,
    w: 11.7,
    h: 0.5,
    fontSize: 22,
    color: hex(p.muted),
  });
  cover.addText(`Revision ${model.commit ?? model.createdAt.slice(0, 10)}`, {
    ...text,
    x: 0.8,
    y: 6.5,
    w: 11.7,
    h: 0.3,
    fontSize: 14,
    color: hex(p.muted),
  });

  const count = (t: string) => model.nodes.filter((n) => n.type === t).length;
  const facts: [string, string][] = [
    [
      'Technologies',
      model.technologies
        .filter((t) => t.category !== 'tooling')
        .map((t) => t.name)
        .slice(0, 14)
        .join(', ') || 'None identified',
    ],
    [
      'Size',
      [
        `${model.nodes.filter((n) => n.type === 'module').length} modules`,
        `${count('endpoint')} endpoints`,
        `${count('entity')} data entities`,
      ].join(', '),
    ],
    [
      'Data stores',
      model.nodes
        .filter((n) => n.type === 'database')
        .map((n) => n.name)
        .join(', ') || 'None identified',
    ],
    [
      'External services',
      model.nodes
        .filter((n) => n.type === 'integration')
        .map((n) => n.name)
        .slice(0, 12)
        .join(', ') || 'None identified',
    ],
  ];
  const overview = blank();
  overview.addText('At a glance', { ...text, x: 0.8, y: 0.6, w: 11.7, h: 0.6, fontSize: 30, bold: true });
  let y = 1.5;
  if (model.summary) {
    overview.addText(model.summary.slice(0, 420), {
      ...text,
      x: 0.8,
      y,
      w: 11.7,
      h: 1.2,
      fontSize: 16,
      valign: 'top',
      fit: 'shrink',
    });
    y += 1.4;
  }
  for (const [k, v] of facts) {
    overview.addText(k, { ...text, x: 0.8, y, w: 2.6, h: 0.8, fontSize: 16, bold: true, valign: 'top' });
    overview.addText(v, { ...text, x: 3.5, y, w: 9, h: 0.8, fontSize: 16, valign: 'top', fit: 'shrink' });
    y += 0.95;
  }

  for (const d of diagrams)
    await drawSlide(blank(), { title: d.title, scene: buildScene(d) }, d.nodes.length > 60, assets);
  return (await pptx.write({ outputType: 'nodebuffer' })) as Uint8Array;
}
/** A single slide holding a drawing, in shapes that can still be edited. */
export async function scenePptx(d: Drawing, assets: ExportAssets): Promise<Uint8Array> {
  const pptx = new Pptx();
  pptx.defineLayout({ name: 'WIDE', width: W, height: H });
  pptx.layout = 'WIDE';
  pptx.title = d.title;
  pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };
  const slide = pptx.addSlide();
  slide.background = { color: hex(d.scene.background) };
  await drawSlide(slide, d, d.scene.shapes.length > 900, assets);
  return (await pptx.write({ outputType: 'nodebuffer' })) as Uint8Array;
}

/** Animates a request travelling through the system, one real call per step. */
export async function exportGif(d: Diagram, assets: ExportAssets): Promise<Uint8Array> {
  if (!d.edges.length) throw new Error('This view has no steps to animate.');
  await ready(assets);
  const still = buildScene(d);
  const scale = Math.min(1.25, 1200 / still.width, Math.sqrt(1_400_000 / (still.width * still.height)));
  const FRAMES = 4;
  const gif = gifenc.GIFEncoder();
  let palette: [number, number, number][] | undefined;
  /** Renders once per step. The marker is drawn onto copies, because a full render per frame takes minutes. */
  const draw = (step: number | undefined) => {
    const scene = buildScene(d, step);
    const marker = scene.shapes.find((x) => x.kind === 'marker');
    const image = render({ ...scene, shapes: scene.shapes.filter((x) => x !== marker) }, assets, scale);
    const { pixels, width, height } = image;
    palette ??= gifenc.quantize(pixels, 128);
    const out = { index: gifenc.applyPalette(pixels, palette), width, height, marker };
    image.free();
    return out;
  };
  const write = (f: { index: Uint8Array; width: number; height: number }, delay: number) =>
    gif.writeFrame(f.index, f.width, f.height, { palette: palette!, delay, repeat: 0 });

  // The first step already shows every colour, so its palette serves the whole animation.
  for (let e = 0; e < d.edges.length; e++) {
    const base = draw(e + 0.5);
    const color = base.marker?.kind === 'marker' ? nearest(palette!, base.marker.fill) : 0;
    for (let i = 0; i < FRAMES; i++) {
      const index = base.index.slice();
      const dot = buildScene(d, e + (i + 0.5) / FRAMES).shapes.find((x) => x.kind === 'marker');
      if (dot?.kind === 'marker')
        disc(index, base.width, base.height, dot.x * scale, dot.y * scale, dot.r * scale, color);
      write({ ...base, index }, i === FRAMES - 1 ? 320 : 110);
    }
  }
  write(draw(undefined), 2200);
  gif.finish();
  return gif.bytes();
}

function nearest(palette: [number, number, number][], hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const far = (p: [number, number, number]) => p.reduce((sum, v, i) => sum + (v - c[i]!) ** 2, 0);
  return palette.reduce((best, p, i) => (far(p) < far(palette[best]!) ? i : best), 0);
}
function disc(index: Uint8Array, width: number, height: number, cx: number, cy: number, r: number, color: number) {
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(height - 1, Math.ceil(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(width - 1, Math.ceil(cx + r)); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) index[y * width + x] = color;
}
