import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type CustomerProps } from './customer';
import { findDuplicateGroups, trigramSimilarity, trigrams } from './duplicates';

let n = 0;
function c(displayName: string, overrides: Partial<CustomerProps> = {}): CustomerProps {
  n += 1;
  return {
    id: asId(`cccccccc-0000-4000-8000-${n.toString(16).padStart(12, '0')}`),
    organizationId: WELL_KNOWN.organizationA,
    displayName,
    phone: null,
    email: null,
    gstin: null,
    isB2b: false,
    birthday: null,
    tags: [],
    notes: null,
    consent: { marketing: false, whatsapp: false },
    userId: null,
    linkedAt: null,
    mergedIntoId: null,
    source: 'manual',
    status: 'active',
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('trigram similarity', () => {
  it('matches pg_trgm on known values', () => {
    // pg_trgm: select similarity('word', 'two words') = 0.36363637
    expect(trigrams('word')).toEqual(new Set(['  w', ' wo', 'wor', 'ord', 'rd ']));
    expect(trigramSimilarity('word', 'two words')).toBeCloseTo(0.3636, 3);
    expect(trigramSimilarity('Ravi Kumar', 'ravi kumar')).toBe(1);
    expect(trigramSimilarity('', '')).toBe(0);
    expect(trigramSimilarity('abc', 'xyz')).toBe(0);
  });
});

describe('findDuplicateGroups', () => {
  it('groups near-duplicate names and ignores inactive rows', () => {
    const ravi = c('Ravi Kumar');
    const ravi2 = c('ravi kumar');
    const ravi3 = c('Ravi Kumar Jr');
    const meera = c('Meera Nair');
    const merged = c('Ravi Kumar', { status: 'merged', deletedAt: new Date() });
    const groups = findDuplicateGroups([ravi, meera, ravi2, merged, ravi3]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.customerIds).toEqual([ravi.id, ravi2.id, ravi3.id].sort());
    expect(groups[0]?.reason).toBe('similar_name');
    expect(groups[0]?.score).toBeGreaterThan(0.5);
    expect(findDuplicateGroups([ravi, meera])).toEqual([]);
  });
});
