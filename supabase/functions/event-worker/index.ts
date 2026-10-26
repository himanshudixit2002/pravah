// The edge runtime cannot load the workspace packages' extensionless TypeScript imports, so the
// function runs the esbuild bundle of ./main.ts. Build it first with
// `pnpm exec tsx supabase/functions/_build/bundle.ts` (README.md, "Building").
import '../_dist/event-worker.js';
