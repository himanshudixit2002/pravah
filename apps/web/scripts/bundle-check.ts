/**
 * Fails when a route's first-load JavaScript (gzip) exceeds its budget in `bundle-budgets.json`:
 * 200 kB for public routes, 350 kB for the dashboard areas. Run after `next build`:
 *
 *   pnpm --filter @pravah/web bundle:check
 *
 * Next.js 16 (Turbopack) no longer writes `app-build-manifest.json`, so first-load JS is computed
 * from what the build does write: the shared `rootMainFiles` of `.next/build-manifest.json` plus
 * the `entryJSFiles` of each route's `page_client-reference-manifest.js` (its layouts, boundaries
 * and page), sized from `.next/static/chunks`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { runInNewContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { routeFromEntry, violations, type Budget, type RouteSize } from './bundle-budget';

const ROOT = join(import.meta.dirname, '..');
const NEXT = join(ROOT, '.next');

interface ClientReferenceManifest {
  readonly entryJSFiles?: Readonly<Record<string, readonly string[]>>;
}

function manifestFiles(directory: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) found.push(...manifestFiles(path));
    else if (name === 'page_client-reference-manifest.js') found.push(path);
  }
  return found;
}

function readManifest(path: string): [string, ClientReferenceManifest] | null {
  const sandbox: { globalThis: { __RSC_MANIFEST?: Record<string, ClientReferenceManifest> } } = {
    globalThis: {},
  };
  runInNewContext(readFileSync(path, 'utf8'), sandbox);
  const [entry] = Object.entries(sandbox.globalThis.__RSC_MANIFEST ?? {});
  return entry ?? null;
}

const gzipCache = new Map<string, number>();
function gzipSize(file: string): number {
  const cached = gzipCache.get(file);
  if (cached !== undefined) return cached;
  const size = gzipSync(readFileSync(join(NEXT, file))).length;
  gzipCache.set(file, size);
  return size;
}

function main(): void {
  const budgets = (
    JSON.parse(readFileSync(join(ROOT, 'bundle-budgets.json'), 'utf8')) as {
      budgets: Budget[];
    }
  ).budgets;
  const buildManifest = JSON.parse(readFileSync(join(NEXT, 'build-manifest.json'), 'utf8')) as {
    rootMainFiles: string[];
  };
  const sizes: RouteSize[] = [];
  for (const file of manifestFiles(join(NEXT, 'server', 'app'))) {
    const manifest = readManifest(file);
    if (!manifest) continue;
    const [entry, { entryJSFiles = {} }] = manifest;
    if (entry.startsWith('/_')) continue;
    const chunks = new Set<string>(buildManifest.rootMainFiles);
    for (const files of Object.values(entryJSFiles)) for (const chunk of files) chunks.add(chunk);
    const gzipBytes = [...chunks]
      .filter((chunk) => chunk.endsWith('.js'))
      .reduce((total, chunk) => total + gzipSize(chunk), 0);
    sizes.push({ route: routeFromEntry(entry), gzipBytes });
  }
  sizes.sort((a, b) => a.route.localeCompare(b.route));
  for (const size of sizes) {
    console.warn(`${(size.gzipBytes / 1000).toFixed(1).padStart(7)} kB  ${size.route}`);
  }
  const failed = violations(sizes, budgets);
  if (failed.length > 0) {
    for (const violation of failed) {
      console.error(
        `Over budget: ${violation.route} ${(violation.gzipBytes / 1000).toFixed(1)} kB > ${violation.budget.maxKb} kB (${violation.budget.kind}, ${relative(ROOT, join(ROOT, 'bundle-budgets.json'))})`,
      );
    }
    process.exitCode = 1;
  }
}

main();
