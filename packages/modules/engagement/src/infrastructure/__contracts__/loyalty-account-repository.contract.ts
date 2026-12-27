import { asId, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type EarnCommand, type LoyaltyAccountRepository } from '../../domain/ports';

export interface LoyaltyAccountRepositoryFixture {
  readonly accounts: LoyaltyAccountRepository;
  /** An organization with an active program: min redeem 10 points, 25 paise per point. */
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly now: Date;
}

let next = 0;
const entryId = () => {
  next += 1;
  return asId<'LedgerEntryId'>(`e1000000-0000-4000-8000-${next.toString(16).padStart(12, '0')}`);
};

function earn(
  f: LoyaltyAccountRepositoryFixture,
  points: number,
  sourceId: string,
  expiresAt: Date | null = null,
): EarnCommand {
  return {
    organizationId: f.organizationId,
    customerId: f.customerId,
    entryId: entryId(),
    points,
    sourceType: 'reward',
    sourceId,
    sourceInvoiceId: null,
    campaignId: null,
    expiresAt,
    details: {},
    now: f.now,
  };
}

export const loyaltyAccountRepositoryContract: ContractSuite<LoyaltyAccountRepositoryFixture> = (
  factory,
) => {
  it('earns once per source and keeps a running balance', async () => {
    const f = await factory();
    const first = await f.accounts.earn(earn(f, 100, '80000000-0000-4000-8000-000000000101'));
    expect(first.ok && [first.value.replayed, first.value.entries[0]?.balanceAfter]).toEqual([
      false,
      100,
    ]);
    const again = await f.accounts.earn(earn(f, 100, '80000000-0000-4000-8000-000000000101'));
    expect(again.ok && again.value.replayed).toBe(true);
    await f.accounts.earn(earn(f, 50, '80000000-0000-4000-8000-000000000102'));
    const account = await f.accounts.find(f.organizationId, f.customerId);
    expect(account.ok && account.value?.balance).toBe(150);
  });

  it('redeems with a row lock: insufficient points and minimum refused, idempotency key replayed', async () => {
    const f = await factory();
    await f.accounts.earn(earn(f, 40, '80000000-0000-4000-8000-000000000201'));
    const base = {
      organizationId: f.organizationId,
      customerId: f.customerId,
      invoiceId: null,
      reference: null,
      now: f.now,
    };
    const tooMany = await f.accounts.redeem({
      ...base,
      entryId: entryId(),
      points: 41,
      idempotencyKey: null,
    });
    expect(!tooMany.ok && tooMany.error.code).toBe('POINTS_INSUFFICIENT');
    const tooFew = await f.accounts.redeem({
      ...base,
      entryId: entryId(),
      points: 5,
      idempotencyKey: null,
    });
    expect(!tooFew.ok && tooFew.error.code).toBe('POINTS_BELOW_MINIMUM');
    const spent = await f.accounts.redeem({
      ...base,
      entryId: entryId(),
      points: 30,
      idempotencyKey: 'contract-key-1',
    });
    expect(spent.ok && spent.value.entries[0]?.balanceAfter).toBe(10);
    const replay = await f.accounts.redeem({
      ...base,
      entryId: entryId(),
      points: 30,
      idempotencyKey: 'contract-key-1',
    });
    expect(replay.ok && replay.value.replayed).toBe(true);
  });

  it('expires the lots past their date, oldest first, once', async () => {
    const f = await factory();
    const past = new Date(f.now.getTime() - 86_400_000);
    await f.accounts.earn(earn(f, 30, '80000000-0000-4000-8000-000000000301', past));
    await f.accounts.earn(earn(f, 20, '80000000-0000-4000-8000-000000000302', null));
    const expired = await f.accounts.expireDue(f.now, 100);
    expect(expired.ok && expired.value.flatMap((w) => w.entries.map((e) => e.delta))).toEqual([
      -30,
    ]);
    const twice = await f.accounts.expireDue(f.now, 100);
    expect(twice.ok && twice.value.length).toBe(0);
    const account = await f.accounts.find(f.organizationId, f.customerId);
    expect(account.ok && account.value?.balance).toBe(20);
  });
};
