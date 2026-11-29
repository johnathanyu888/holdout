import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { devvit } from '@devvit/start/vite';
import { defineConfig } from 'vite';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The Reddit build (Devvit Web): the devvit() plugin reads devvit.json and builds the
// client entrypoints (src/client/splash.html inline in the feed, src/client/index.html
// for the game) into dist/client, and src/server/index.ts into dist/server/index.cjs.
// It only supports `vite build`, so `npm run dev` keeps using vite.config.ts.
export default defineConfig({
  plugins: [
    preact(),
    devvit({
      client: {
        build: {
          target: 'es2022',
          // everything in dist/client is uploaded to Reddit: no source maps (smaller, and the source stays private)
          sourcemap: false,
          // Phaser alone is ~1.2 MB minified (~320 KB gzipped); don't warn about it.
          chunkSizeWarningLimit: 1500,
        },
      },
    }),
  ],
  resolve: {
    alias: {
      '@shared': r('./src/shared'),
      '@client': r('./src/client'),
    },
  },
});
