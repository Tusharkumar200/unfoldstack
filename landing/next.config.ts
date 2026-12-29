import type { NextConfig } from 'next';

// A fully static page: `npm run build` writes plain files to out/.
const config: NextConfig = { output: 'export', turbopack: { root: import.meta.dirname }, devIndicators: false };
export default config;
