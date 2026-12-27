import { EventDispatcher, InMemoryEventBus, InMemoryProcessedEventStore, InvoiceIssued } from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  Money,
  SeededRandomnessSource,
  SequentialIdGenerator,
  asId,
  createActorContext,
  unlimitedEntitlements,
  type ActorContext,
  type ActorContextInput,
  type CustomerId,
  type EntitlementService,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type RewardsConfig } from '../application/config';
import { type CampaignSettingsInput } from '../contracts/campaigns';
import { type InvoiceSnapshot } from '../domain/ports';
import { type LineFact } from '../domain/rules/types';
import { createInMemoryRewards, type InMemoryRewards } from './factories';
import { SalesInvoiceFingerprinter } from './integrations/sales';

export const KIT_ORG: OrganizationId = asId('a0000000-0000-4000-8000-000000000001');
export const KIT_OTHER_ORG: OrganizationId = asId('b0000000-0000-4000-8000-000000000001');
export const KIT_OWNER: UserId = asId('a0000000-0000-4000-8000-0000000000aa');
export const KIT_BRANCH = 'a0000000-0000-4000-8000-0000000000b1';

export interface KitInvoice {
  readonly id: string;
  readonly number: string;
  readonly organizationId?: OrganizationId;
  readonly customerId: CustomerId | null;
  /** Rupees. */
  readonly total: number;
  readonly issuedAt?: Date;
  readonly branchId?: string | null;
  readonly lines?: readonly LineFact[];
  readonly paymentMethods?: readonly string[];
}

export interface RewardsTestKit extends InMemoryRewards {
  readonly clock: FixedClock;
  readonly bus: InMemoryEventBus;
  readonly logger: MemoryLogger;
  ctx(overrides?: Partial<ActorContextInput>): ActorContext;
  customerCtx(userId: UserId): ActorContext;
  serviceCtx(): ActorContext;
  /** A customer record linked to a platform user (claims, wallet). */
  linkCustomer(customerId: CustomerId, userId: UserId, organizationId?: OrganizationId): void;
  /** Creates and publishes a campaign; returns its id. */
  activeCampaign(settings?: Partial<CampaignSettingsInput>, ctx?: ActorContext): Promise<string>;
  /** Registers the invoice with the sales stand-ins and publishes `InvoiceIssued` (handlers run). */
  issueInvoice(invoice: KitInvoice): Promise<InvoiceSnapshot>;
}

const fingerprinter = new SalesInvoiceFingerprinter();

/**
 * A deterministic rewards module for tests and demos: fixed clock (1 April 2026, 14:30 IST), sequential
 * ids, seeded randomness, an event bus with this module's handlers attached.
 */
export function createRewardsTestKit(
  options: { entitlements?: EntitlementService; config?: Partial<RewardsConfig>; now?: string } = {},
): RewardsTestKit {
  const clock = new FixedClock(options.now ?? '2026-04-01T09:00:00.000Z');
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const ids = new SequentialIdGenerator();
  const base = createInMemoryRewards({
    clock,
    ids,
    random: new SeededRandomnessSource(7),
    publisher: bus,
    entitlements: options.entitlements ?? unlimitedEntitlements,
    logger,
    ...(options.config ? { config: options.config } : {}),
  });
  bus.attach(new EventDispatcher(base.module.handlers, new InMemoryProcessedEventStore(), logger));
  const ctx = (overrides: Partial<ActorContextInput> = {}) =>
    createActorContext({ organizationId: KIT_ORG, actorId: KIT_OWNER, permissions: '*', correlationId: 'corr-test', clock, logger, ...overrides });
  const kit: RewardsTestKit = {
    ...base,
    clock,
    bus,
    logger,
    ctx,
    customerCtx: (userId) => createActorContext({ actorId: userId, permissions: [], correlationId: 'corr-customer', clock, logger }),
    serviceCtx: () => createActorContext({ permissions: '*', correlationId: 'corr-worker', clock, logger }),
    linkCustomer(customerId, userId, organizationId = KIT_ORG) {
      base.fakes.claimants.link(organizationId, userId, customerId);
      base.store.customerUsers.set(customerId, userId);
    },
    async activeCampaign(settings = {}, asCtx = ctx()) {
      const created = await base.module.useCases.createCampaign.execute(
        {
          settings: {
            ...settings,
            name: settings.name ?? 'Test campaign',
            terms: settings.terms === undefined ? 'One reward per bill. Valid at participating branches.' : settings.terms,
            schedule: settings.schedule ?? { startsAt: '2026-03-01T00:00:00.000Z', endsAt: '2026-12-31T00:00:00.000Z' },
            rules: settings.rules ?? {
              v: 1,
              rules: [
                {
                  id: 'spend-500',
                  name: 'Spend 500',
                  priority: 10,
                  when: { all: [{ type: 'invoice_total', gte: '50000' }] },
                  then: [{ type: 'issue_voucher', value: '10000', validDays: 30 }],
                },
              ],
            },
          },
        },
        asCtx,
      );
      if (!created.ok) throw new Error(`campaign: ${created.error.code} ${JSON.stringify(created.error.details)}`);
      const activated = await base.module.useCases.activateCampaign.execute(
        { campaignId: created.value.id, expectedVersion: created.value.version },
        asCtx,
      );
      if (!activated.ok) throw new Error(`activate: ${activated.error.code} ${JSON.stringify(activated.error.details)}`);
      return activated.value.id;
    },
    async issueInvoice(invoice) {
      const organizationId = invoice.organizationId ?? KIT_ORG;
      const issuedAt = invoice.issuedAt ?? clock.now();
      const total = Money.fromMajor(invoice.total, 'INR');
      const lines = invoice.lines ?? [
        { productId: null, variantId: null, categoryId: null, quantityScaled: 1000n, total },
      ];
      const fingerprint = await fingerprinter.fingerprint({
        organizationId,
        invoiceNumber: invoice.number,
        grandTotal: total,
        issuedOn: issuedAt.toISOString().slice(0, 10),
      });
      const snapshot: InvoiceSnapshot = {
        id: invoice.id,
        organizationId,
        number: invoice.number,
        customerId: invoice.customerId,
        branchId: invoice.branchId === undefined ? KIT_BRANCH : invoice.branchId,
        issuedAt,
        voided: false,
        grandTotal: total,
        fingerprint,
        lines,
        paymentMethods: invoice.paymentMethods ?? ['upi'],
      };
      base.fakes.invoices.add(snapshot);
      await bus.publish([
        InvoiceIssued.create(
          {
            organizationId,
            branchId: snapshot.branchId,
            invoiceId: snapshot.id,
            invoiceNumber: snapshot.number,
            customerId: snapshot.customerId,
            issuedAt: issuedAt.toISOString(),
            dueAt: null,
            placeOfSupplyStateCode: '27',
            reverseCharge: false,
            currency: 'INR',
            subtotal: total.toJSON(),
            discountTotal: { amount: '0', currency: 'INR' },
            taxTotal: { amount: '0', currency: 'INR' },
            roundOff: { amount: '0', currency: 'INR' },
            grandTotal: total.toJSON(),
            taxBreakup: [],
            lines: lines.map((l, i) => ({
              lineId: `c0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
              productId: l.productId,
              variantId: l.variantId,
              categoryId: l.categoryId,
              description: `Line ${i + 1}`,
              hsnSac: null,
              quantity: { scaled: l.quantityScaled.toString(), unit: 'pcs' },
              unitPrice: l.total.toJSON(),
              discount: { amount: '0', currency: 'INR' },
              taxableAmount: l.total.toJSON(),
              taxAmount: { amount: '0', currency: 'INR' },
              total: l.total.toJSON(),
            })),
            fingerprint,
          },
          { id: ids.next(), occurredAt: clock.now(), organizationId, correlationId: `invoice-${snapshot.id}` },
        ),
      ]);
      return snapshot;
    },
  };
  return kit;
}
