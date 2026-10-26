import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// A server module that imports a non-component value from a 'use client' module receives a client
// reference instead of the value, so calling it (`PLAYGROUND_TODAY.getTime()`, `money(...)`) throws
// as soon as any server page imports `@pravah/ui-web`. Vitest ignores the directive, so the crash
// only shows in Next.js: this test guards the rule statically.

const SRC = resolve(import.meta.dirname, '..');
const IMPORT = /import\s+(type\s+)?\{([^}]*)\}\s+from\s+'(\.{1,2}\/[^']+)'/g;
const COMPONENT = /^[A-Z][A-Za-z0-9]*$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function isClientModule(path: string): boolean {
  return /^\s*['"]use client['"]/.test(readFileSync(path, 'utf8'));
}

function resolveImport(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  return [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((p) =>
    existsSync(p),
  );
}

/** Value (non-type) names a server module imports from client modules, as `file: name`. */
function crossBoundaryValues(): string[] {
  return sourceFiles(SRC)
    .filter((file) => !isClientModule(file))
    .flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(IMPORT)].flatMap(([, typeOnly, names, specifier]) => {
        const target = specifier === undefined ? undefined : resolveImport(file, specifier);
        if (typeOnly !== undefined || target === undefined || !isClientModule(target)) return [];
        return (names ?? '')
          .split(',')
          .map((name) => name.trim())
          .filter((name) => name !== '' && !name.startsWith('type '))
          .map((name) => name.split(/\s+as\s+/).pop() ?? name)
          .filter((name) => !COMPONENT.test(name))
          .map((name) => `${file.slice(SRC.length + 1)}: ${name}`);
      }),
    );
}

describe('client boundary', () => {
  it('server modules import only components and types from client modules', () => {
    expect(crossBoundaryValues()).toEqual([]);
  });

  it('keeps the playground fixtures in a plain module', () => {
    expect(isClientModule(join(SRC, 'playground', 'fixtures.ts'))).toBe(false);
  });
});
