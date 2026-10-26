import { asId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type RecentSearchRepository } from '../../domain/ports';

export interface RecentSearchRepositoryFixture {
  readonly searches: RecentSearchRepository;
  readonly now: Date;
}

const USER = asId<'UserId'>('53000000-0000-4000-8000-000000000001');
const OTHER = asId<'UserId'>('53000000-0000-4000-8000-000000000002');

/** Every RecentSearchRepository adapter: newest ten per user, repeats move up, clear. */
export const recentSearchRepositoryContract: ContractSuite<RecentSearchRepositoryFixture> = (
  factory,
) => {
  it('keeps the newest ten, moves a repeated query to the top and clears per user', async () => {
    const f = await factory();
    for (let i = 0; i < 12; i += 1) {
      await f.searches.record(USER, `query ${i}`, new Date(f.now.getTime() + i * 1000));
    }
    await f.searches.record(USER, 'Query 3', new Date(f.now.getTime() + 60_000));
    await f.searches.record(OTHER, 'mine', f.now);
    const listed = await f.searches.list(USER, 20);
    expect(listed.ok && listed.value).toHaveLength(10);
    expect(listed.ok && listed.value[0]?.query).toBe('Query 3');
    expect(
      listed.ok && listed.value.filter((r) => r.query.toLowerCase() === 'query 3'),
    ).toHaveLength(1);
    expect((await f.searches.clear(USER)).ok).toBe(true);
    expect(await f.searches.list(USER, 20)).toEqual({ ok: true, value: [] });
    const other = await f.searches.list(OTHER, 20);
    expect(other.ok && other.value.map((r) => r.query)).toEqual(['mine']);
  });
};
