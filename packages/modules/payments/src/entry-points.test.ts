import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as testingEntry from './infrastructure/__contracts__';
import * as runtimeEntry from './index';

// The contract suites import Vitest. Re-exporting them from the runtime entry would pull Vitest into
// the Next.js and Metro bundles of every app that imports this module (ADR-0085).
describe('@pravah/payments entry points', () => {
  it('keeps the Vitest contract suites out of the runtime entry and publishes them as /testing', () => {
    expect(Object.keys(runtimeEntry).filter((name) => name.endsWith('Contract'))).toEqual([]);
    const manifest: unknown = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
    );
    expect(manifest).toMatchObject({
      exports: {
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
      'gatewayAccountRepositoryContract',
      'paymentEventStoreContract',
      'paymentGatewayContract',
      'paymentRepositoryContract',
    ]);
  });

  it('keeps test helpers (fakes, fixtures, scripted clients) out of the runtime entry', () => {
    const names = Object.keys(runtimeEntry);
    for (const helper of [
      'FakeRazorpayApi',
      'ScriptedPaymentsDb',
      'createPaymentsHarness',
      'paymentCapturedFixture',
    ]) {
      expect(names).not.toContain(helper);
    }
  });
});
