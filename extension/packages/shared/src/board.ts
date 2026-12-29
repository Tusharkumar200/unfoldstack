import { z } from 'zod';
import { HexColor, Point, SymbolId } from './diagram';

/** A drawing made by hand or from text. It is separate from diagrams of the code. */
export const BoardKind = z.enum([
  'box',
  'person',
  'database',
  'circle',
  'decision',
  'icon',
  'group',
  'text',
  'note',
  'pen',
]);
export type BoardKind = z.infer<typeof BoardKind>;

const id = z.string().min(1).max(60);
const at = z.number().min(-1e6).max(1e6);
const side = z.number().min(1).max(20_000);
const place = z.object({ x: at, y: at });
export const TextSize = z.enum(['s', 'm', 'l', 'xl']);
export type TextSize = z.infer<typeof TextSize>;

export const BoardShape = z.object({
  id,
  kind: BoardKind,
  x: at,
  y: at,
  w: side,
  h: side,
  /** First line is the name, a line in [brackets] is the technology, and the rest describes it. */
  text: z.string().max(4000).default(''),
  /** Unset follows the paper, so plain text stays readable on light and dark. */
  color: HexColor.optional(),
  fill: z.enum(['solid', 'tint', 'none']).default('solid'),
  size: TextSize.default('m'),
  symbol: SymbolId.optional(),
  /** A pen stroke, relative to the top left corner. */
  points: z.array(place).max(3000).optional(),
  /** Placed by hand, so automatic layout leaves the arrangement alone. */
  moved: z.boolean().optional(),
});
export type BoardShape = z.infer<typeof BoardShape>;

/** An arrow ends on a shape, or on a bare point. */
export const BoardEnd = z.union([id, place]);
export type BoardEnd = z.infer<typeof BoardEnd>;
export const BoardLink = z.object({
  id,
  from: BoardEnd,
  to: BoardEnd,
  text: z.string().max(1000).default(''),
  color: HexColor.optional(),
  dashed: z.boolean().default(true),
  straight: z.boolean().default(false),
  heads: z.enum(['end', 'both', 'none']).default('end'),
  /** Path chosen by automatic layout. Dropped once an end moves. */
  route: z.array(place).min(2).max(60).optional(),
  labelAt: place.optional(),
});
export type BoardLink = z.infer<typeof BoardLink>;

export const Board = z.object({
  id,
  name: z.string().max(100),
  paper: z.enum(['light', 'dark']),
  shapes: z.array(BoardShape).max(1000).default([]),
  links: z.array(BoardLink).max(2000).default([]),
});
export type Board = z.infer<typeof Board>;

/** Where automatic layout put everything. */
export const Arrangement = z.object({
  shapes: z.record(id, z.object({ x: at, y: at, w: side, h: side })),
  links: z.record(id, z.object({ route: z.array(Point), labelAt: Point.optional() })),
});
export type Arrangement = z.infer<typeof Arrangement>;

/** What a drawing says, without how it looks. Written by hand, by the text panel, or by AI. */
export const SketchKind = z.enum(['box', 'person', 'database', 'external', 'component', 'circle', 'decision', 'group']);
export type SketchKind = z.infer<typeof SketchKind>;
export const ItemKind = z.enum([...new Set([...SketchKind.options, ...SymbolId.options])]);
export type ItemKind = z.infer<typeof ItemKind>;
export const Sketch = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      kind: ItemKind,
      technology: z.string(),
      description: z.string(),
      /** Name of the group it sits in, or "". */
      group: z.string(),
    }),
  ),
  links: z.array(
    z.object({ from: z.string(), to: z.string(), label: z.string(), technology: z.string(), both: z.boolean() }),
  ),
});
export type Sketch = z.infer<typeof Sketch>;
export type SketchItem = Sketch['items'][number];

/** Better wording, kinds and grouping for things already drawn. An id that is not on the board is a new group. */
export const Structure = z.object({
  items: z.array(Sketch.shape.items.element.extend({ id: z.string() })),
  links: z.array(z.object({ id: z.string(), label: z.string(), technology: z.string() })),
});
export type Structure = z.infer<typeof Structure>;

export const BoardFormat = z.enum(['png', 'svg', 'pdf', 'pptx']);
export type BoardFormat = z.infer<typeof BoardFormat>;
