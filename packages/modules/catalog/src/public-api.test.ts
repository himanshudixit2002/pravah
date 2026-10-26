import { describe, expect, it, vi } from 'vitest';

/*
 * Apps, Edge Functions and other modules import this package's entry point at runtime, so nothing it
 * loads may pull in a dev-only package: `@pravah/testing` re-exports Vitest helpers and `fast-check`
 * is a dev dependency. Both are mocked with throwing factories, so any such import fails the load.
 */
vi.mock('@pravah/testing', () => {
  throw new Error('@pravah/testing was imported by runtime code');
});
vi.mock('fast-check', () => {
  throw new Error('fast-check was imported by runtime code');
});

describe('public entry point', () => {
  it('loads without dev-only packages: no contract suites, a self-contained test kit', async () => {
    const api = await import('./index');
    expect(Object.keys(api).filter((name) => name.endsWith('Contract'))).toEqual([]);
    const kit = api.createCatalogTestKit();
    const product = await kit.seedProduct();
    expect(product).toMatchObject({ name: 'Masala Chai', organizationId: api.TEST_ORGANIZATION_A });
  });
});
