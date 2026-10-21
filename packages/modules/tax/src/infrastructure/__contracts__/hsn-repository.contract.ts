import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type HsnRepository } from '../../domain/ports';

/** Expects the seeded master (hsnMasterEntries) behind the adapter. */
export const hsnRepositoryContract: ContractSuite<HsnRepository> = (factory) => {
  it('finds a code, tolerates spaces and answers null for unknown codes', async () => {
    const repo = await factory();
    const tea = await repo.findByCode('0902');
    expect(tea.ok && tea.value).toMatchObject({ code: '0902', isService: false, chapter: '09' });
    expect(tea.ok && tea.value?.defaultRateBasisPoints).toBe(500n);
    const spaced = await repo.findByCode('99 83 14');
    expect(spaced.ok && spaced.value?.isService).toBe(true);
    const missing = await repo.findByCode('12345678');
    expect(missing).toEqual({ ok: true, value: null });
    const invalid = await repo.findByCode('x');
    expect(invalid.ok).toBe(false);
  });

  it('finds several codes at once, ignoring unknown ones', async () => {
    const repo = await factory();
    const found = await repo.findByCodes(['0902', '8517', 'nope', '0902']);
    expect(found.ok && found.value.map((e) => e.code).sort()).toEqual(['0902', '8517']);
    const none = await repo.findByCodes([]);
    expect(none).toEqual({ ok: true, value: [] });
  });

  it('suggests by code prefix and by description, best first, within the limit', async () => {
    const repo = await factory();
    const byCode = await repo.suggest('0902', 5);
    expect(byCode.ok && byCode.value[0]?.code).toBe('0902');
    const byPrefix = await repo.suggest('09', 3);
    expect(byPrefix.ok && byPrefix.value.length).toBe(3);
    expect(byPrefix.ok && byPrefix.value.every((e) => e.code.startsWith('09'))).toBe(true);
    const byWord = await repo.suggest('tea', 10);
    expect(byWord.ok && byWord.value[0]?.code).toBe('0902');
    const service = await repo.suggest('software', 10);
    expect(service.ok && service.value[0]?.isService).toBe(true);
    const nothing = await repo.suggest('zzzzzz', 10);
    expect(nothing).toEqual({ ok: true, value: [] });
    const blank = await repo.suggest('', 10);
    expect(blank).toEqual({ ok: true, value: [] });
  });
};
