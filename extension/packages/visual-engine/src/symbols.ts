import type { NodeType, SymbolId } from '@unfoldstack/shared';

/**
 * Symbols are drawn on a 64 by 64 grid from filled parts. Each part names a role, not a colour,
 * so every visual style can paint the same drawing its own way.
 *   a main, b light, d dark, k detail on top of main, g status light
 */
export type Role = 'a' | 'b' | 'd' | 'k' | 'g';
export interface Part {
  /** Absolute M, L, C, Q and Z commands only, so a part can be scaled by scaling its numbers. */
  d: string;
  fill?: Role;
  stroke?: Role;
  width?: number;
}

const P = (d: string, fill: Role): Part => ({ d, fill });
const L = (points: string, stroke: Role, width = 3): Part => ({
  d: points
    .split(' ')
    .map((p, i) => `${i ? 'L' : 'M'}${p.replace(',', ' ')}`)
    .join(''),
  stroke,
  width,
});
/** How far a cubic's handles reach to follow a quarter circle. */
const K = 0.5523;
export const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
  if (!r) return `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
  const [X, Y, c] = [x + w, y + h, r * (1 - K)];
  return `M${x + r} ${y}L${X - r} ${y}C${X - c} ${y} ${X} ${y + c} ${X} ${y + r}L${X} ${Y - r}C${X} ${Y - c} ${X - c} ${Y} ${X - r} ${Y}L${x + r} ${Y}C${x + c} ${Y} ${x} ${Y - c} ${x} ${Y - r}L${x} ${y + r}C${x} ${y + c} ${x + c} ${y} ${x + r} ${y}Z`;
};
export const ellipse = (x: number, y: number, rx: number, ry: number) =>
  `M${x - rx} ${y}C${x - rx} ${y - ry * K} ${x - rx * K} ${y - ry} ${x} ${y - ry}C${x + rx * K} ${y - ry} ${x + rx} ${y - ry * K} ${x + rx} ${y}C${x + rx} ${y + ry * K} ${x + rx * K} ${y + ry} ${x} ${y + ry}C${x - rx * K} ${y + ry} ${x - rx} ${y + ry * K} ${x - rx} ${y}Z`;
const R = (x: number, y: number, w: number, h: number, r: number, fill: Role) => P(roundRect(x, y, w, h, r), fill);
const O = (x: number, y: number, r: number, fill: Role) => P(ellipse(x, y, r, r), fill);
const ring = (x: number, y: number, rx: number, ry: number, stroke: Role, width: number): Part => ({
  d: ellipse(x, y, rx, ry),
  stroke,
  width,
});
const gear = (cx: number, cy: number, outer: number, inner: number, teeth: number) => {
  const step = (Math.PI * 2) / teeth;
  const at = (r: number, a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  const out: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    out.push(
      at(inner, a - step * 0.3),
      at(outer, a - step * 0.18),
      at(outer, a + step * 0.18),
      at(inner, a + step * 0.3),
    );
  }
  return `M${out.join('L')}Z`;
};
const rack = (y: number) => [
  R(5, y, 54, 16, 4, 'a'),
  L(`12,${y + 6} 32,${y + 6}`, 'k', 2),
  L(`12,${y + 10.5} 26,${y + 10.5}`, 'k', 2),
  O(50, y + 8, 3, 'g'),
];
const slab = (y: number, top: Role) => [
  P(`M4 ${y}L32 ${y + 13}L32 ${y + 23}L4 ${y + 10}Z`, 'a'),
  P(`M60 ${y}L32 ${y + 13}L32 ${y + 23}L60 ${y + 10}Z`, 'd'),
  P(`M32 ${y - 13}L60 ${y}L32 ${y + 13}L4 ${y}Z`, top),
];

export const SYMBOLS: Record<SymbolId, { name: string; parts: Part[] }> = {
  users: {
    name: 'Users',
    parts: [
      O(13, 25, 7.5, 'b'),
      P('M1 52C1 42 6 36 13 36C20 36 25 42 25 52Z', 'b'),
      O(51, 25, 7.5, 'b'),
      P('M39 52C39 42 44 36 51 36C58 36 63 42 63 52Z', 'b'),
      O(32, 18, 10.5, 'a'),
      P('M14 58C14 42 21 33 32 33C43 33 50 42 50 58Z', 'a'),
    ],
  },
  browser: {
    name: 'Web app',
    parts: [
      R(3, 9, 58, 46, 6, 'a'),
      R(7, 20, 50, 31, 3, 'b'),
      O(11, 14.5, 2, 'k'),
      O(18, 14.5, 2, 'k'),
      O(25, 14.5, 2, 'k'),
      R(12, 25, 18, 21, 2, 'a'),
      R(34, 25, 18, 5, 2, 'a'),
      R(34, 33, 18, 5, 2, 'a'),
      R(34, 41, 11, 5, 2, 'a'),
    ],
  },
  phone: {
    name: 'Mobile app',
    parts: [
      R(16, 3, 32, 58, 7, 'a'),
      R(20, 10, 24, 40, 2, 'b'),
      R(23, 14, 8, 8, 2, 'a'),
      R(33, 14, 8, 8, 2, 'a'),
      R(23, 25, 8, 8, 2, 'a'),
      R(33, 25, 8, 8, 2, 'a'),
      R(23, 37, 18, 8, 2, 'a'),
      O(32, 55.5, 2.4, 'k'),
    ],
  },
  component: {
    name: 'Component',
    parts: [R(5, 5, 25, 25, 5, 'a'), R(34, 5, 25, 25, 5, 'b'), R(5, 34, 25, 25, 5, 'b'), R(34, 34, 25, 25, 5, 'a')],
  },
  api: {
    name: 'API',
    parts: [
      R(3, 9, 58, 46, 9, 'a'),
      L('21,23 12,32 21,41', 'k', 4),
      L('43,23 52,32 43,41', 'k', 4),
      L('36,19 28,45', 'k', 4),
    ],
  },
  router: {
    name: 'Router',
    parts: [
      R(4, 4, 56, 56, 13, 'a'),
      L('11,32 26,32 38,19 51,19', 'k', 4),
      L('26,32 38,45 51,45', 'k', 4),
      L('45,13 51,19 45,25', 'k', 4),
      L('45,39 51,45 45,51', 'k', 4),
    ],
  },
  balancer: {
    name: 'Load balancer',
    parts: [
      O(32, 32, 29, 'a'),
      L('32,19 32,30 18,42', 'k', 3.5),
      L('32,30 46,42', 'k', 3.5),
      O(32, 17, 6.5, 'k'),
      O(17, 43, 6.5, 'k'),
      O(47, 43, 6.5, 'k'),
    ],
  },
  server: { name: 'Server', parts: [...rack(4), ...rack(24), ...rack(44)] },
  controller: {
    name: 'Controller',
    parts: [
      L('32,32 11,13', 'b', 4),
      L('32,32 53,13', 'b', 4),
      L('32,32 11,51', 'b', 4),
      L('32,32 53,51', 'b', 4),
      O(11, 13, 8, 'a'),
      O(53, 13, 8, 'a'),
      O(11, 51, 8, 'a'),
      O(53, 51, 8, 'a'),
      O(32, 32, 14, 'a'),
      O(32, 32, 6, 'k'),
    ],
  },
  gear: { name: 'Service', parts: [P(gear(32, 32, 30, 22, 8), 'a'), O(32, 32, 10, 'k')] },
  function: {
    name: 'Function',
    parts: [R(4, 4, 56, 56, 13, 'a'), L('21,15 28,15 45,49', 'k', 5), L('33,28 20,49', 'k', 5)],
  },
  shield: {
    name: 'Middleware',
    parts: [
      P('M32 3L57 12L57 30C57 45 47 55 32 61C17 55 7 45 7 30L7 12Z', 'a'),
      P('M32 3L57 12L57 30C57 45 47 55 32 61Z', 'd'),
      L('20,31 29,40 45,22', 'k', 5),
    ],
  },
  lock: {
    name: 'Sign-in',
    parts: [
      { d: 'M19 30L19 19C19 2 45 2 45 19L45 30', stroke: 'b', width: 6 },
      R(10, 27, 44, 33, 7, 'a'),
      O(32, 40, 4.5, 'k'),
      L('32,42 32,50', 'k', 4),
    ],
  },
  database: {
    name: 'Database',
    parts: [
      P('M6 13L6 51C6 57 18 61 32 61C46 61 58 57 58 51L58 13Z', 'a'),
      { d: 'M6 27C6 33 18 37 32 37C46 37 58 33 58 27', stroke: 'k', width: 2.5 },
      { d: 'M6 41C6 47 18 51 32 51C46 51 58 47 58 41', stroke: 'k', width: 2.5 },
      P(ellipse(32, 13, 26, 10), 'b'),
    ],
  },
  table: {
    name: 'Data model',
    parts: [
      R(4, 7, 56, 50, 6, 'a'),
      R(8, 21, 14, 9, 1, 'b'),
      R(25, 21, 31, 9, 1, 'b'),
      R(8, 33, 14, 9, 1, 'b'),
      R(25, 33, 31, 9, 1, 'b'),
      R(8, 45, 14, 8, 1, 'b'),
      R(25, 45, 31, 8, 1, 'b'),
    ],
  },
  cache: { name: 'Cache', parts: [...slab(41, 'a'), ...slab(29, 'a'), ...slab(17, 'b')] },
  queue: {
    name: 'Message queue',
    parts: [
      R(2, 17, 60, 30, 6, 'a'),
      R(7, 23, 10, 18, 2, 'k'),
      R(20, 23, 10, 18, 2, 'k'),
      R(33, 23, 10, 18, 2, 'k'),
      L('49,25 56,32 49,39', 'k', 3.5),
    ],
  },
  storage: {
    name: 'File storage',
    parts: [
      P('M7 14L14 54C15 62 49 62 50 54L57 14Z', 'a'),
      P(ellipse(32, 14, 25, 8), 'b'),
      L('32,32 52,40', 'k', 3),
      O(32, 32, 4, 'k'),
    ],
  },
  cloud: {
    name: 'Outside service',
    parts: [
      P(
        'M17 53C8 53 2 47 2 39C2 31 8 26 15 25C17 16 24 10 33 10C43 10 50 17 51 26C58 27 62 32 62 39C62 47 56 53 48 53Z',
        'a',
      ),
      P('M17 53C8 53 2 47 2 39C2 31 8 26 15 25C15 38 28 47 48 53Z', 'b'),
    ],
  },
  globe: {
    name: 'DNS or CDN',
    parts: [
      O(32, 32, 29, 'a'),
      ring(32, 32, 12, 27, 'k', 2.5),
      L('5,32 59,32', 'k', 2.5),
      { d: 'M10 18C22 24 42 24 54 18', stroke: 'k', width: 2.5 },
      { d: 'M10 46C22 40 42 40 54 46', stroke: 'k', width: 2.5 },
    ],
  },
  mail: {
    name: 'Email',
    parts: [R(3, 11, 58, 42, 6, 'a'), P('M5 14L32 37L59 14C58 12 57 11 55 11L9 11C7 11 6 12 5 14Z', 'b')],
  },
  bell: {
    name: 'Notifications',
    parts: [
      P('M8 48C14 42 14 36 14 27C14 15 21 8 32 8C43 8 50 15 50 27C50 36 50 42 56 48Z', 'a'),
      O(32, 7, 4, 'a'),
      P('M24 52L40 52C40 58 37 61 32 61C27 61 24 58 24 52Z', 'b'),
    ],
  },
  payment: {
    name: 'Payments',
    parts: [
      R(3, 11, 58, 42, 6, 'a'),
      R(3, 20, 58, 9, 0, 'd'),
      R(9, 37, 20, 4, 2, 'k'),
      R(9, 44, 12, 4, 2, 'k'),
      O(44, 42, 5.5, 'b'),
      O(51, 42, 5.5, 'k'),
    ],
  },
  chart: {
    name: 'Monitoring',
    parts: [R(5, 34, 14, 25, 3, 'b'), R(25, 20, 14, 39, 3, 'a'), R(45, 5, 14, 54, 3, 'a')],
  },
  search: { name: 'Search', parts: [L('42,42 57,57', 'a', 9), O(26, 26, 23, 'a'), O(26, 26, 14, 'b')] },
  ai: {
    name: 'AI model',
    parts: [
      P('M27 5C30 22 38 30 55 33C38 36 30 44 27 61C24 44 16 36 1 33C16 30 24 22 27 5Z', 'a'),
      P('M51 3C52 10 55 13 62 14C55 15 52 18 51 25C50 18 47 15 40 14C47 13 50 10 51 3Z', 'b'),
    ],
  },
  container: {
    name: 'Container',
    parts: [
      P('M32 3L59 17L32 31L5 17Z', 'b'),
      P('M5 17L32 31L32 61L5 47Z', 'a'),
      P('M59 17L32 31L32 61L59 47Z', 'd'),
      L('14,26 14,47', 'k', 2.5),
      L('23,31 23,52', 'k', 2.5),
    ],
  },
  pipeline: {
    name: 'Pipeline',
    parts: [
      L('12,16 52,16', 'b', 4),
      { d: 'M12 16C32 16 28 48 50 48', stroke: 'b', width: 4 },
      O(12, 16, 9, 'a'),
      O(52, 16, 9, 'a'),
      O(50, 48, 11, 'a'),
      L('45,48 49,52 56,44', 'k', 3.5),
    ],
  },
  folder: {
    name: 'Module',
    parts: [
      P('M4 15C4 11 6 9 10 9L23 9L30 16L54 16C58 16 60 18 60 22L60 30L4 30Z', 'd'),
      P('M4 23L60 23L60 49C60 53 58 55 54 55L10 55C6 55 4 53 4 49Z', 'a'),
      R(11, 43, 20, 4, 2, 'k'),
    ],
  },
  file: {
    name: 'Source file',
    parts: [
      P('M10 8C10 5 12 3 15 3L39 3L55 19L55 56C55 59 53 61 50 61L15 61C12 61 10 59 10 56Z', 'a'),
      P('M39 3L55 19L43 19C40 19 39 18 39 15Z', 'b'),
      L('19,31 45,31', 'k', 3),
      L('19,40 45,40', 'k', 3),
      L('19,49 35,49', 'k', 3),
    ],
  },
  settings: {
    name: 'Settings',
    parts: [
      R(4, 4, 56, 56, 11, 'a'),
      L('14,19 50,19', 'k', 3),
      L('14,32 50,32', 'k', 3),
      L('14,45 50,45', 'k', 3),
      O(24, 19, 5, 'k'),
      O(42, 32, 5, 'k'),
      O(29, 45, 5, 'k'),
    ],
  },
};

/** Whole words where a short name could hide inside another. First match wins. */
const NAMED: [RegExp, SymbolId][] = [
  [/redis|memcache|valkey|\bcache/i, 'cache'],
  [/queue|rabbitmq|kafka|\bsqs\b|\bsns\b|\bnats\b|bullmq|pub.?sub|event.?bus/i, 'queue'],
  [/\bs3\b|blob|bucket|storage|cloudinary|minio|upload/i, 'storage'],
  [/smtp|mail|sendgrid|resend|postmark/i, 'mail'],
  [/stripe|paypal|razorpay|braintree|payment|billing|checkout/i, 'payment'],
  [/openai|anthropic|claude|gemini|\bllm\b|\bai\b|hugging/i, 'ai'],
  [/auth|\bjwt\b|cognito|clerk|sign.?in|log.?in|session/i, 'lock'],
  [/elastic|algolia|meilisearch|typesense|search/i, 'search'],
  [/sentry|datadog|analytics|grafana|prometheus|posthog|mixpanel|monitor/i, 'chart'],
  [/load.?balanc|nginx|haproxy|traefik|\balb\b/i, 'balancer'],
  [/\bcdn\b|cloudfront|cloudflare|\bdns\b|route ?53/i, 'globe'],
  [/slack|twilio|\bsms\b|notif|firebase cloud messaging|push/i, 'bell'],
  [/github actions|gitlab|circleci|jenkins|workflow|pipeline/i, 'pipeline'],
  [/lambda|serverless|cloud function/i, 'function'],
  [/mongo|postgres|mysql|mariadb|sqlite|sql.?server|dynamodb|cassandra/i, 'database'],
  [/docker|compose|kubernetes|\bk8s\b|container|helm|\bimage\b/i, 'container'],
];
const BY_TYPE: Record<NodeType, SymbolId> = {
  actor: 'users',
  application: 'server',
  module: 'folder',
  page: 'browser',
  component: 'component',
  endpoint: 'api',
  route: 'router',
  controller: 'controller',
  service: 'gear',
  middleware: 'shield',
  model: 'table',
  entity: 'table',
  utility: 'function',
  config: 'settings',
  test: 'file',
  source: 'file',
  database: 'database',
  integration: 'cloud',
  infrastructure: 'server',
};
/** The usual diagram symbol for a component, from its type and, where that is too broad, its name. */
export function symbolFor(n: { type: NodeType; title: string; subtitle?: string | undefined }): SymbolId {
  const text = `${n.title} ${n.subtitle ?? ''}`;
  if (n.type === 'application') {
    if (/react native|expo|flutter|ionic|\bios\b|android|mobile/i.test(text)) return 'phone';
    if (/react|vue|angular|svelte|solid|preact|astro|next\.js|nuxt|remix|vite|frontend|web app/i.test(text))
      return 'browser';
    return 'server';
  }
  const found = (t: string) => NAMED.find(([r]) => r.test(t))?.[1];
  if (n.type === 'database') {
    const kind = found(text);
    return kind && ['cache', 'queue', 'storage', 'search'].includes(kind) ? kind : 'database';
  }
  const named = ['integration', 'infrastructure'].includes(n.type) ? text : n.type === 'service' ? n.title : undefined;
  return (named && found(named)) || BY_TYPE[n.type];
}
