import { fileURLToPath } from 'node:url';
import { reactConfig } from '@pravah/config/vitest';

const resolveFromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Unit and component tests (jsdom + Testing Library). `server-only` resolves to Next's empty
 * module so server helpers can be unit-tested; JSX uses the automatic runtime (the Next tsconfig
 * says `preserve`, which only Next's compiler understands).
 */
export default reactConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      'server-only': resolveFromHere('./node_modules/next/dist/compiled/server-only/empty.js'),
    },
  },
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
});
