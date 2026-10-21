import { asId, type BranchId, type OrganizationId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  Branch,
  EMPTY_ADDRESS,
  EMPTY_OPENING_HOURS,
  validateOpeningHours,
  type NewBranch,
} from './branch';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const ID = asId<'BranchId'>('44444444-4444-4444-8444-444444444444') as BranchId;
const NOW = new Date('2026-04-01T09:00:00.000Z');

function input(overrides: Partial<NewBranch> = {}): NewBranch {
  return { id: ID, organizationId: ORG, name: 'Andheri', code: 'and-1', now: NOW, ...overrides };
}

describe('Branch', () => {
  it('creates with a normalized code, defaults and records BranchCreated', () => {
    const r = Branch.create(input());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.props.code).toBe('AND-1');
    expect(r.value.props.isDefault).toBe(false);
    expect(r.value.isActive).toBe(true);
    expect(r.value.props.address).toEqual(EMPTY_ADDRESS);
    expect(r.value.props.openingHours).toEqual(EMPTY_OPENING_HOURS);
    expect(r.value.pullEvents()).toEqual([
      {
        name: 'BranchCreated',
        payload: { organizationId: ORG, branchId: ID, name: 'Andheri', isDefault: false },
      },
    ]);
  });

  it('validates code, name, gstin, hours and coordinates', () => {
    expect(Branch.create(input({ code: 'a b' })).ok).toBe(false);
    expect(Branch.create(input({ code: 'x'.repeat(21) })).ok).toBe(false);
    expect(Branch.create(input({ name: ' ' })).ok).toBe(false);
    expect(Branch.create(input({ gstin: 'nope' })).ok).toBe(false);
    expect(Branch.create(input({ gstin: '27AAPFU0939F1ZV' })).ok).toBe(true);
    expect(Branch.create(input({ latitude: 19.1 })).ok).toBe(false);
    expect(Branch.create(input({ latitude: 95, longitude: 72 })).ok).toBe(false);
    expect(Branch.create(input({ latitude: 19, longitude: 181 })).ok).toBe(false);
    expect(Branch.create(input({ latitude: 19.1, longitude: 72.8 })).ok).toBe(true);
    const hours = {
      weekly: { mon: [{ open: '09:00', close: '18:00' }] },
      holidays: ['2026-10-02'],
    };
    expect(Branch.create(input({ openingHours: hours })).ok).toBe(true);
    expect(
      validateOpeningHours({ weekly: { mon: [{ open: '18:00', close: '09:00' }] }, holidays: [] })
        .ok,
    ).toBe(false);
    expect(
      validateOpeningHours({ weekly: { mon: [{ open: '9am', close: '18:00' }] }, holidays: [] }).ok,
    ).toBe(false);
    expect(validateOpeningHours({ weekly: { funday: [] } as never, holidays: [] }).ok).toBe(false);
    expect(validateOpeningHours({ weekly: {}, holidays: ['tomorrow'] }).ok).toBe(false);
  });

  it('updates, deactivates and reactivates; the default branch stays active', () => {
    const r = Branch.create(input());
    if (!r.ok) throw new Error('setup');
    const branch = r.value;
    expect(
      branch.update({ name: 'Andheri West', phone: '+912212345678', latitude: 19, longitude: 72 })
        .ok,
    ).toBe(true);
    expect(branch.props.name).toBe('Andheri West');
    expect(branch.props.latitude).toBe(19);
    expect(branch.update({ name: '' }).ok).toBe(false);
    expect(branch.update({ gstin: 'bad' }).ok).toBe(false);
    expect(branch.update({ openingHours: { weekly: {}, holidays: ['x'] } }).ok).toBe(false);
    expect(branch.update({ latitude: null }).ok).toBe(false);
    expect(branch.update({ latitude: null, longitude: null, email: 'a@b.co' }).ok).toBe(true);
    expect(branch.props.email).toBe('a@b.co');
    expect(branch.deactivate().ok).toBe(true);
    expect(branch.deactivate().ok).toBe(false);
    expect(branch.reactivate().ok).toBe(true);
    expect(branch.reactivate().ok).toBe(false);

    const main = Branch.create(input({ code: 'MAIN', isDefault: true }));
    if (!main.ok) throw new Error('setup');
    const refused = main.value.deactivate();
    expect(!refused.ok && refused.error.code).toBe('ORG_DEFAULT_BRANCH_REQUIRED');
  });
});
