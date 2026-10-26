import { libraryConfig } from '../../packages/config/eslint/index.js';

/**
 * The repository's library rules for the functions' code. `supabase/functions` is not a workspace
 * package, so the shared config is imported by path.
 */
export default [
  { ignores: ['_dist/**', '_build/**', '*/index.ts', 'eslint.config.mjs'] },
  ...libraryConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    // The console is the edge runtime's log transport; the JSON logger's sink is the only writer.
    files: ['_shared/logger.ts'],
    rules: { 'no-console': ['error', { allow: ['log', 'warn', 'error'] }] },
  },
];
