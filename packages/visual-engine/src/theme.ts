import type { NodeType, Theme } from '@archvision/shared';

/** Drafting-sheet palette: cool paper or slate ground, one ink, and a hue per architectural layer. */
export interface Palette {
  paper: string;
  panel: string;
  ink: string;
  muted: string;
  line: string;
  groupFill: string;
  groupLine: string;
  signal: string;
  layers: Record<'ui' | 'api' | 'logic' | 'data' | 'external' | 'people', string>;
}
export const PALETTES: Record<Theme, Palette> = {
  light: {
    paper: '#F3F6F8',
    panel: '#FFFFFF',
    ink: '#1C2B36',
    muted: '#56697A',
    line: '#7C8E9D',
    groupFill: '#E8EEF2',
    groupLine: '#C3CFD8',
    signal: '#B4235A',
    layers: {
      ui: '#1F6FB2',
      api: '#6B4FB3',
      logic: '#2C7A5B',
      data: '#9A6212',
      external: '#A43E3E',
      people: '#3F5364',
    },
  },
  dark: {
    paper: '#17212B',
    panel: '#213040',
    ink: '#E6EDF3',
    muted: '#9DB0C0',
    line: '#73899B',
    groupFill: '#1C2935',
    groupLine: '#35495A',
    signal: '#FF7BA8',
    layers: {
      ui: '#63B0F0',
      api: '#AF97F2',
      logic: '#62C39A',
      data: '#E0AA57',
      external: '#EE8A84',
      people: '#A9BCCB',
    },
  },
};
export const layerColor = (t: NodeType): keyof Palette['layers'] => {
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
export const DASH = { detected: undefined, inferred: [6, 4], recommended: [2, 3] } as const;
