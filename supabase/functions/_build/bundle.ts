/**
 * Bundles every Edge Function (`supabase/functions/<name>/main.ts`) into `supabase/functions/_dist/
 * <name>.js`, which the function's `index.ts` imports.
 *
 * Why: the Supabase edge runtime (1.77, Deno 2.1) builds its module graph with sloppy imports but its
 * loader cannot resolve extensionless relative imports at run time ("Module not found
 * .../packages/kernel/src/brand"), and every workspace package imports its siblings that way. The
 * import map in `deno.json` stays the single source of truth: `@pravah/*` entries become aliases
 * onto the workspace sources, `npm:` entries stay external and the runtime fetches them.
 *
 * Run from the repository root: `pnpm exec tsx supabase/functions/_build/bundle.ts`.
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const FUNCTIONS_DIR = path.resolve('supabase/functions');
const DIST_DIR = path.join(FUNCTIONS_DIR, '_dist');
const IMPORT_MAP = path.join(FUNCTIONS_DIR, 'deno.json');
const ENTRY_FILE = 'main.ts';

/** The parts of esbuild's API this script uses (esbuild is reached through tsx, untyped here). */
interface ResolveArgs {
  readonly path: string;
  readonly importer: string;
}
interface ResolveResult {
  readonly path?: string;
  readonly external?: boolean;
  readonly errors?: readonly { readonly text: string }[];
}
interface PluginBuild {
  onResolve(
    options: { readonly filter: RegExp },
    callback: (args: ResolveArgs) => ResolveResult | undefined,
  ): void;
}
interface Plugin {
  readonly name: string;
  setup(build: PluginBuild): void;
}
interface BuildResult {
  readonly metafile?: { readonly outputs: Readonly<Record<string, { readonly bytes: number }>> };
}
interface Esbuild {
  readonly version: string;
  build(options: Readonly<Record<string, unknown>>): Promise<BuildResult>;
}

/** esbuild ships with tsx, a root dev dependency, so bundling needs no extra install. */
function loadEsbuild(): Esbuild {
  const fromRoot = createRequire(path.resolve('package.json'));
  const fromTsx = createRequire(fromRoot.resolve('tsx/package.json'));
  const esbuild: Esbuild = fromTsx('esbuild');
  return esbuild;
}

function readImportMap(): Readonly<Record<string, string>> {
  const parsed: unknown = JSON.parse(readFileSync(IMPORT_MAP, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || !('imports' in parsed)) {
    throw new Error(`${IMPORT_MAP} has no "imports" map`);
  }
  if (typeof parsed.imports !== 'object' || parsed.imports === null) {
    throw new Error(`${IMPORT_MAP}: "imports" must be an object`);
  }
  const imports: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed.imports)) {
    if (typeof value !== 'string') throw new Error(`deno.json: "${key}" must map to a string`);
    imports[key] = value;
  }
  return imports;
}

/** Bare specifier → workspace file (aliased into the bundle) or `npm:` specifier (left external). */
function resolveBare(
  specifier: string,
  imports: Readonly<Record<string, string>>,
): ResolveResult | null {
  const exact = imports[specifier];
  const prefix = Object.keys(imports)
    .filter((key) => key.endsWith('/') && specifier.startsWith(key))
    .sort((a, b) => b.length - a.length)[0];
  const target =
    exact ??
    (prefix === undefined ? undefined : `${imports[prefix]}${specifier.slice(prefix.length)}`);
  if (target === undefined) return null;
  if (/^(npm|jsr|node|https?):/.test(target)) return { path: target, external: true };
  return { path: path.resolve(FUNCTIONS_DIR, target) };
}

function importMapPlugin(imports: Readonly<Record<string, string>>): Plugin {
  return {
    name: 'deno-import-map',
    setup(build) {
      // Every bare specifier, from function code and workspace packages alike, goes through the map,
      // so `zod` is one external `npm:zod@...` module however many packages import it.
      build.onResolve({ filter: /^[^./]/ }, (args) => {
        if (/^(npm|jsr|node|https?):/.test(args.path)) return { path: args.path, external: true };
        const resolved = resolveBare(args.path, imports);
        if (resolved !== null) return resolved;
        return {
          errors: [
            {
              text: `"${args.path}" (imported by ${path.relative(process.cwd(), args.importer)}) is not in supabase/functions/deno.json`,
            },
          ],
        };
      });
    },
  };
}

function functionNames(): readonly string[] {
  return readdirSync(FUNCTIONS_DIR)
    .filter((name) => !name.startsWith('_') && !name.startsWith('.'))
    .filter((name) => statSync(path.join(FUNCTIONS_DIR, name)).isDirectory())
    .filter((name) => existsSync(path.join(FUNCTIONS_DIR, name, ENTRY_FILE)))
    .sort();
}

async function main(): Promise<void> {
  if (!existsSync(IMPORT_MAP)) {
    throw new Error(
      'Run from the repository root: pnpm exec tsx supabase/functions/_build/bundle.ts',
    );
  }
  const esbuild = loadEsbuild();
  const imports = readImportMap();
  const names = functionNames();
  rmSync(DIST_DIR, { recursive: true, force: true });
  const result = await esbuild.build({
    entryPoints: Object.fromEntries(
      names.map((name) => [name, path.join(FUNCTIONS_DIR, name, ENTRY_FILE)]),
    ),
    outdir: DIST_DIR,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    sourcemap: 'linked',
    legalComments: 'none',
    metafile: true,
    logLevel: 'warning',
    plugins: [importMapPlugin(imports)],
    banner: { js: '// Generated by supabase/functions/_build/bundle.ts. Do not edit.' },
  });
  const outputs = Object.entries(result.metafile?.outputs ?? {}).filter(([file]) =>
    file.endsWith('.js'),
  );
  for (const [file, output] of outputs) {
    console.log(`  ${path.relative(process.cwd(), file)}  ${(output.bytes / 1024).toFixed(0)} KiB`);
  }
  console.log(`bundled ${names.length} functions with esbuild ${esbuild.version}`);
}

main().catch((cause: unknown) => {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exitCode = 1;
});
