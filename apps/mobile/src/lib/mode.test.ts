import { type OrganizationSummaryDto } from '@pravah/organizations';
import { InMemoryKeyValueStorage } from './key-value-storage';
import { readModePreference, resolveMode, writeModePreference } from './mode';
import { STORAGE_KEYS } from './storage-keys';

function organization(
  id: string,
  status: OrganizationSummaryDto['status'] = 'active',
): OrganizationSummaryDto {
  return {
    organizationId: id,
    slug: `shop-${id.slice(0, 4)}`,
    displayName: `Shop ${id.slice(0, 4)}`,
    logoFileId: null,
    status,
    planCode: 'starter',
    roleKey: 'owner',
    membershipId: id,
  };
}

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('resolveMode', () => {
  it('is customer mode without a saved choice or without memberships', () => {
    expect(resolveMode(null, [organization(A)])).toEqual({ mode: 'customer', organization: null });
    expect(resolveMode({ mode: 'business', organizationId: A }, [])).toEqual({
      mode: 'customer',
      organization: null,
    });
  });

  it('opens the remembered organization in business mode', () => {
    const resolved = resolveMode({ mode: 'business', organizationId: B }, [
      organization(A),
      organization(B),
    ]);

    expect(resolved.mode).toBe('business');
    expect(resolved.organization?.organizationId).toBe(B);
  });

  it('falls back to the first open organization when the remembered one is gone or closed', () => {
    expect(
      resolveMode({ mode: 'business', organizationId: B }, [organization(A)]).organization
        ?.organizationId,
    ).toBe(A);
    expect(
      resolveMode({ mode: 'business', organizationId: B }, [organization(B, 'closed')]).mode,
    ).toBe('customer');
  });
});

describe('mode preference storage', () => {
  it('round-trips a valid choice and ignores tampered values', async () => {
    const storage = new InMemoryKeyValueStorage();
    await writeModePreference(storage, { mode: 'business', organizationId: A });
    expect(await readModePreference(storage)).toEqual({ mode: 'business', organizationId: A });

    await storage.setItem(STORAGE_KEYS.mode, JSON.stringify({ mode: 'admin', organizationId: A }));
    expect(await readModePreference(storage)).toBeNull();

    await storage.setItem(
      STORAGE_KEYS.mode,
      JSON.stringify({ mode: 'business', organizationId: 'x' }),
    );
    expect(await readModePreference(storage)).toBeNull();
  });
});
