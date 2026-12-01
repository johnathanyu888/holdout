// Config for `the calendar only, kept out of `npm test`.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@shared': r('./src/shared'),
      '@client': r('./src/client'),
    },
  },
  test: {
    include: ['scripts/calendar.test.ts', 'scripts/house.test.ts', 'scripts/unlocks.test.ts', 'scripts/homes.test.ts', 'scripts/amounts.test.ts'],
    environment: 'node',
    silent: false,
  },
});
