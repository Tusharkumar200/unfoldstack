import type { NodeType, StyleId, SymbolId } from '@unfoldstack/shared';

export type Layer = 'ui' | 'api' | 'logic' | 'data' | 'external' | 'people';
export interface Style {
  label: string;
  hint: string;
  /** How components are drawn while there is room for symbols. */
  form: 'icon' | 'card';
  icon: 'flat' | 'tile' | 'block' | 'outline';
  card: 'tint' | 'solid' | 'panel' | 'outline';
  /** Links take the colour of the component they start from, which makes them easier to follow. */
  colorLinks: boolean;
  dark: boolean;
  grid?: string;
  paper: string;
  panel: string;
  ink: string;
  muted: string;
  /** Names under symbols, where they differ from other text. */
  name?: string;
  line: string;
  rule: string;
  signal: string;
  layers: Record<Layer, string>;
}
const VIVID: Style['layers'] = {
  ui: '#2563EB',
  api: '#7C3AED',
  logic: '#0B8F63',
  data: '#E8710A',
  external: '#DC2F4F',
  people: '#22334A',
};

export const STYLES: Record<StyleId, Style> = {
  bright: {
    label: 'Bright icons',
    name: '#0F1B2D',
    hint: 'Large colour symbols on white, with dashed zones',
    form: 'icon',
    icon: 'flat',
    card: 'tint',
    colorLinks: false,
    dark: false,
    paper: '#FFFFFF',
    panel: '#FFFFFF',
    ink: '#0F1B2D',
    muted: '#56657A',
    line: '#24334A',
    rule: '#D3DBE6',
    signal: '#D6006E',
    layers: VIVID,
  },
  cloud: {
    label: 'Cloud tiles',
    name: '#8CC4FF',
    hint: 'Colour service tiles on deep navy, like a cloud provider diagram',
    form: 'icon',
    icon: 'tile',
    card: 'panel',
    colorLinks: false,
    dark: true,
    paper: '#0E1020',
    panel: '#191C31',
    ink: '#F5F7F9',
    muted: '#ACB5BF',
    line: '#D9DEE3',
    rule: '#4A4F55',
    signal: '#FFD43B',
    layers: {
      ui: '#8C4FFF',
      api: '#E7157B',
      logic: '#ED7100',
      data: '#3F67F0',
      external: '#DD344C',
      people: '#5E9A1B',
    },
  },
  night: {
    label: 'Night 3D',
    name: '#E9EEF5',
    hint: 'Solid blocks with glowing details on near black',
    form: 'icon',
    icon: 'block',
    card: 'panel',
    colorLinks: false,
    dark: true,
    paper: '#070A12',
    panel: '#151C2B',
    ink: '#EEF2F8',
    muted: '#94A2B8',
    line: '#6B7C99',
    rule: '#2A3550',
    signal: '#FFFFFF',
    layers: {
      ui: '#38BDF8',
      api: '#A78BFA',
      logic: '#34D399',
      data: '#FBBF24',
      external: '#FB7185',
      people: '#CBD5E1',
    },
  },
  cards: {
    label: 'Colour cards',
    name: '#0F1B2D',
    hint: 'Compact tinted cards with colour-matched links',
    form: 'card',
    icon: 'tile',
    card: 'tint',
    colorLinks: true,
    dark: false,
    paper: '#F5F7FC',
    panel: '#FFFFFF',
    ink: '#0F1B2D',
    muted: '#53627A',
    line: '#7486A0',
    rule: '#CFD8E6',
    signal: '#D6006E',
    layers: VIVID,
  },
  bold: {
    label: 'Bold blocks',
    name: '#131A33',
    hint: 'Solid colour blocks that read well on a projector',
    form: 'card',
    icon: 'tile',
    card: 'solid',
    colorLinks: true,
    dark: false,
    paper: '#ECEFFC',
    panel: '#FFFFFF',
    ink: '#131A33',
    muted: '#525C7D',
    line: '#6A7599',
    rule: '#C3CBE8',
    signal: '#FF2E88',
    layers: {
      ui: '#3355F0',
      api: '#8E2BD6',
      logic: '#007F5F',
      data: '#C24A00',
      external: '#D11A55',
      people: '#1D2747',
    },
  },
  blueprint: {
    label: 'Blueprint',
    name: '#F2F8FF',
    hint: 'Line drawing on a blue grid',
    form: 'icon',
    icon: 'outline',
    card: 'outline',
    colorLinks: false,
    dark: true,
    grid: '#1B4F8C',
    paper: '#113F78',
    panel: '#154A8A',
    ink: '#F2F8FF',
    muted: '#BAD4F0',
    line: '#D6E8FB',
    rule: '#5A8AC0',
    signal: '#FFE14D',
    layers: {
      ui: '#8FD8FF',
      api: '#D3C2FF',
      logic: '#A2F2CE',
      data: '#FFDB91',
      external: '#FFB9B9',
      people: '#FFFFFF',
    },
  },
};

const typeLayer = (t: NodeType): Layer => {
  switch (t) {
    case 'page':
    case 'component':
      return 'ui';
    case 'endpoint':
    case 'route':
    case 'controller':
    case 'middleware':
      return 'api';
    case 'model':
    case 'entity':
    case 'database':
      return 'data';
    case 'integration':
    case 'infrastructure':
      return 'external';
    case 'actor':
      return 'people';
    default:
      return 'logic';
  }
};
/** An application is only known to be an interface by what it is built with, which its symbol already reflects. */
export const layerOf = (n: { type: NodeType; symbol: SymbolId }): Layer =>
  n.type === 'application' && (n.symbol === 'browser' || n.symbol === 'phone') ? 'ui' : typeLayer(n.type);
export const colorOf = (n: { type: NodeType; symbol: SymbolId; color?: string | undefined }, s: Style) =>
  n.color ?? s.layers[layerOf(n)];
export const DASH = { detected: undefined, inferred: [6, 4], recommended: [2, 3] } as const;
