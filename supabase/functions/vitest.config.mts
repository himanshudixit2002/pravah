import denoJson from './deno.json' with { type: 'json' };

/**
 * Unit tests of the functions' shared code. `supabase/functions` is not a workspace package, so it
 * borrows the catalog Vitest of `@pravah/events` (README.md, "Tests") and resolves `@pravah/*`
 * through the same import map the bundler applies.
 */
function absolute(relative: string): string {
  return decodeURIComponent(new URL(relative, import.meta.url).pathname);
}

const workspaceAliases = Object.fromEntries(
  Object.entries(denoJson.imports)
    .filter(([, target]) => target.startsWith('.'))
    .map(([specifier, target]) => [specifier, absolute(target)]),
);

export default {
  resolve: {
    alias: {
      ...workspaceAliases,
      '@supabase/supabase-js': absolute(
        '../../packages/modules/files/node_modules/@supabase/supabase-js',
      ),
    },
  },
  test: {
    include: ['_shared/**/*.test.ts'],
    environment: 'node',
  },
};
