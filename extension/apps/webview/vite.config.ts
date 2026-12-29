import { mkdirSync, writeFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      // The extension build turns this list into the third-party notices.
      name: 'list-modules',
      generateBundle() {
        mkdirSync('../../node_modules/.cache', { recursive: true });
        writeFileSync('../../node_modules/.cache/webview-modules.json', JSON.stringify([...this.getModuleIds()]));
      },
    },
  ],
  base: './',
  build: {
    outDir: '../vscode-extension/dist/webview',
    emptyOutDir: true,
    assetsInlineLimit: 0, // the CSP does not allow data: fonts
    modulePreload: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: 'src/main.tsx',
      output: {
        entryFileNames: 'main.js',
        assetFileNames: (a) => (a.names[0]?.endsWith('.css') ? 'main.css' : '[name][extname]'),
      },
    },
  },
});
