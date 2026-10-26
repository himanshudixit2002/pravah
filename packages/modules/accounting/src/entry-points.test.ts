import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as testingEntry from './infrastructure/__contracts__';
import * as runtimeEntry from './index';

// The contract suites import Vitest. Re-exporting them from the runtime entry would pull Vitest
// into the Next.js and Metro bundles of every app that imports this module.
describe('@pravah/accounting entry points', () => {
  it('keeps the Vitest contract suites out of the runtime entry and publishes them as /testing', () => {
    expect(Object.keys(runtimeEntry).filter((name) => name.endsWith('Contract'))).toEqual([]);
    const manifest: unknown = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
    );
    expect(manifest).toMatchObject({
      exports: {
        '.': { types: './src/index.ts', default: './src/index.ts' },
        './testing': {
          types: './src/infrastructure/__contracts__/index.ts',
          default: './src/infrastructure/__contracts__/index.ts',
        },
      },
    });
    expect(
      Object.keys(testingEntry)
        .filter((name) => name.endsWith('Contract'))
        .sort(),
    ).toEqual([
      'accountRepositoryContract',
      'bankAccountRepositoryContract',
      'fixedAssetRepositoryContract',
      'journalRepositoryContract',
      'periodRepositoryContract',
      'reportReadModelContract',
      'statementRepositoryContract',
    ]);
  });

  it('never imports Vitest or @pravah/testing from runtime code', () => {
    const root = import.meta.dirname;
    const runtimeFiles = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
      (file) =>
        file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.includes('__contracts__'),
    );
    expect(runtimeFiles.length).toBeGreaterThan(100);
    const offenders = runtimeFiles.filter((file) =>
      /from '(vitest|@pravah\/testing)'|__contracts__/.test(readFileSync(join(root, file), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
