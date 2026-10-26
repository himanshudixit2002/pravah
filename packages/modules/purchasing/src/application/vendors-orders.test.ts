import { describe, expect, it } from 'vitest';
import { buildGstin } from '../domain/gstin';
import {
  MAIN_BRANCH_A,
  PURCHASING_ORG_A,
  PURCHASING_ORG_B,
  SECOND_BRANCH_A,
  createPurchasingTestKit,
} from '../infrastructure/test-kit';

const GSTIN_MH = buildGstin('27', 'AAPFU0939F');

describe('vendors', () => {
  it('creates, updates and archives a vendor with masked bank details', async () => {
    const kit = createPurchasingTestKit();
    const created = await kit.module.useCases.createVendor.execute(
      {
        name: 'Sharma Traders',
        gstTreatment: 'registered',
        gstin: GSTIN_MH,
        paymentTermsDays: 15,
        bank: { accountNumber: '123456789012', ifsc: 'HDFC0001234' },
      },
      kit.ownerA,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value).toMatchObject({ stateCode: '27', pan: 'AAPFU0939F', version: 1 });
    expect(created.value.bank?.accountNumberMasked).toBe('XXXXXXXX9012');
    expect(JSON.stringify(created.value)).not.toContain('123456789012');
    const updated = await kit.module.useCases.updateVendor.execute(
      { vendorId: created.value.id, expectedVersion: 1, phone: '+91 98765 43210' },
      kit.ownerA,
    );
    expect(updated.ok && updated.value).toMatchObject({
      phone: '+91 98765 43210',
      version: 2,
      gstin: GSTIN_MH,
    });
    const stale = await kit.module.useCases.updateVendor.execute(
      { vendorId: created.value.id, expectedVersion: 1, phone: '+91 90000 00000' },
      kit.ownerA,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const archived = await kit.module.useCases.archiveVendor.execute(
      { vendorId: created.value.id, expectedVersion: 2 },
      kit.ownerA,
    );
    expect(archived.ok && archived.value.archivedAt).not.toBeNull();
    const again = await kit.module.useCases.archiveVendor.execute(
      { vendorId: created.value.id, expectedVersion: 3 },
      kit.ownerA,
    );
    expect(again.ok).toBe(true);
  });

  it('refuses a second live vendor with the same GSTIN, but allows it in another organization', async () => {
    const kit = createPurchasingTestKit();
    await kit.seedVendor({ gstTreatment: 'registered', gstin: GSTIN_MH });
    const duplicate = await kit.module.useCases.createVendor.execute(
      { name: 'Sharma Again', gstTreatment: 'registered', gstin: GSTIN_MH },
      kit.ownerA,
    );
    expect(!duplicate.ok && duplicate.error.code).toBe('PURCHASING_VENDOR_GSTIN_TAKEN');
    const elsewhere = await kit.module.useCases.createVendor.execute(
      { name: 'Sharma Traders', gstTreatment: 'registered', gstin: GSTIN_MH },
      kit.ownerB,
    );
    expect(elsewhere.ok).toBe(true);
  });

  it('needs purchase.manage to write and a reading permission to read', async () => {
    const kit = createPurchasingTestKit();
    const vendor = await kit.seedVendor();
    const viewer = kit.context({ permissions: ['ledger.view'] });
    const write = await kit.module.useCases.createVendor.execute({ name: 'Nope Traders' }, viewer);
    expect(!write.ok && write.error.code).toBe('FORBIDDEN');
    const read = await kit.module.queries.getVendor.execute({ vendorId: vendor.id }, viewer);
    expect(read.ok).toBe(true);
    const stranger = kit.context({ permissions: ['invoice.view'] });
    const refused = await kit.module.queries.listVendors.execute({}, stranger);
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    const anonymous = kit.context({ actorId: null, organizationId: null });
    const unauthenticated = await kit.module.useCases.createVendor.execute(
      { name: 'Anon Shop' },
      anonymous,
    );
    expect(!unauthenticated.ok && unauthenticated.error.code).toBe('UNAUTHENTICATED');
    const otherOrg = await kit.module.queries.getVendor.execute(
      { vendorId: vendor.id },
      kit.ownerB,
    );
    expect(!otherOrg.ok && otherOrg.error.code).toBe('PURCHASING_VENDOR_NOT_FOUND');
  });

  it('validates input through the contract', async () => {
    const kit = createPurchasingTestKit();
    const invalid = await kit.module.useCases.createVendor.execute({ name: 'X' }, kit.ownerA);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('purchase orders', () => {
  async function setup() {
    const kit = createPurchasingTestKit();
    const vendor = await kit.seedVendor({
      gstTreatment: 'registered',
      gstin: buildGstin('29', 'AAPFU0939F'),
    });
    const tea = kit.seedProduct({
      name: 'Masala Chai 250g',
      costPrice: null,
      taxRateBasisPoints: 500,
    });
    const sugar = kit.seedProduct({ name: 'Sugar', unit: 'kg' });
    return { kit, vendor, tea, sugar };
  }

  it('drafts an order priced from the catalog with inter-state IGST, numbered in the PO series', async () => {
    const { kit, vendor, tea, sugar } = await setup();
    const created = await kit.module.useCases.createPurchaseOrder.execute(
      {
        vendorId: vendor.id,
        locationId: MAIN_BRANCH_A,
        lines: [
          {
            variantId: tea.variantId,
            quantity: '10',
            unitCost: { amount: '5000', currency: 'INR' },
          },
          { variantId: sugar.variantId, quantity: '2.5' },
        ],
      },
      kit.ownerA,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const order = created.value;
    expect(order).toMatchObject({
      status: 'draft',
      number: 'PO/2026-27/0001',
      locationId: MAIN_BRANCH_A,
    });
    expect(
      order.lines.map((l) => [l.description, l.taxableAmount.amount, l.taxAmount.amount]),
    ).toEqual([
      ['Masala Chai 250g', '50000', '2500'],
      ['Sugar', '25000', '4500'],
    ]);
    expect(order.taxBreakup.every((b) => b.taxType === 'IGST')).toBe(true);
    expect(order.totals).toMatchObject({
      subtotal: { amount: '75000' },
      taxTotal: { amount: '7000' },
      total: { amount: '82000' },
    });
    const second = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(second.ok && second.value.number).toBe('PO/2026-27/0002');
    expect(second.ok && second.value.lines[0]?.unitCost.amount).toBe('0');
  });

  it('is idempotent by key and refuses services, unknown products, archived vendors and foreign branches', async () => {
    const { kit, vendor, tea } = await setup();
    const input = {
      vendorId: vendor.id,
      lines: [{ variantId: tea.variantId, quantity: '1' }],
      idempotencyKey: 'po-key-0001',
    };
    const first = await kit.module.useCases.createPurchaseOrder.execute(input, kit.ownerA);
    const retry = await kit.module.useCases.createPurchaseOrder.execute(input, kit.ownerA);
    expect(first.ok && retry.ok && first.value.id === retry.value.id).toBe(true);
    const service = kit.seedProduct({ type: 'service', hsnSac: '998314' });
    const svc = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: service.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!svc.ok && svc.error.code).toBe('PURCHASING_NOT_STOCKABLE');
    const foreign = kit.seedProduct({}, PURCHASING_ORG_B);
    const unknown = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: foreign.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('PURCHASING_PRODUCT_NOT_FOUND');
    const scoped = kit.context({ branchIds: [MAIN_BRANCH_A] });
    const wrongBranch = await kit.module.useCases.createPurchaseOrder.execute(
      {
        vendorId: vendor.id,
        locationId: SECOND_BRANCH_A,
        lines: [{ variantId: tea.variantId, quantity: '1' }],
      },
      scoped,
    );
    expect(!wrongBranch.ok && wrongBranch.error.code).toBe('FORBIDDEN');
    await kit.module.useCases.archiveVendor.execute(
      { vendorId: vendor.id, expectedVersion: 1 },
      kit.ownerA,
    );
    const archived = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!archived.ok && archived.error.code).toBe('PURCHASING_VENDOR_ARCHIVED');
  });

  it('needs the stock feature and a state code for taxed orders', async () => {
    const { kit, vendor, tea } = await setup();
    kit.business.set(PURCHASING_ORG_A, {
      stateCode: null,
      defaultLocationId: null,
    });
    const noState = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!noState.ok && noState.error.code).toBe('PURCHASING_STATE_CODE_REQUIRED');
    kit.entitlements.deny('inventory.basic');
    const gated = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    expect(!gated.ok && gated.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('edits drafts, sends, cancels and closes through the state machine', async () => {
    const { kit, vendor, tea, sugar } = await setup();
    const created = await kit.module.useCases.createPurchaseOrder.execute(
      { vendorId: vendor.id, lines: [{ variantId: tea.variantId, quantity: '1' }] },
      kit.ownerA,
    );
    if (!created.ok) throw new Error('create');
    const updated = await kit.module.useCases.updatePurchaseOrder.execute(
      {
        purchaseOrderId: created.value.id,
        expectedVersion: 1,
        vendorId: vendor.id,
        notes: ' deliver before Diwali ',
        lines: [{ variantId: sugar.variantId, quantity: '4' }],
      },
      kit.ownerA,
    );
    expect(updated.ok && updated.value).toMatchObject({
      version: 2,
      notes: 'deliver before Diwali',
      number: 'PO/2026-27/0001',
    });
    const sent = await kit.module.useCases.sendPurchaseOrder.execute(
      { purchaseOrderId: created.value.id, expectedVersion: 2 },
      kit.ownerA,
    );
    expect(sent.ok && sent.value.status).toBe('sent');
    const editSent = await kit.module.useCases.updatePurchaseOrder.execute(
      {
        purchaseOrderId: created.value.id,
        expectedVersion: 3,
        vendorId: vendor.id,
        lines: [{ variantId: sugar.variantId, quantity: '1' }],
      },
      kit.ownerA,
    );
    expect(!editSent.ok && editSent.error.code).toBe('PURCHASING_PO_NOT_EDITABLE');
    const closeEarly = await kit.module.useCases.closePurchaseOrder.execute(
      { purchaseOrderId: created.value.id, expectedVersion: 3 },
      kit.ownerA,
    );
    expect(!closeEarly.ok && closeEarly.error.code).toBe('INVALID_STATE_TRANSITION');
    const cancelled = await kit.module.useCases.cancelPurchaseOrder.execute(
      { purchaseOrderId: created.value.id, expectedVersion: 3, reason: 'price too high' },
      kit.ownerA,
    );
    expect(cancelled.ok && cancelled.value).toMatchObject({
      status: 'cancelled',
      cancelReason: 'price too high',
    });
    const stale = await kit.module.useCases.sendPurchaseOrder.execute(
      { purchaseOrderId: created.value.id, expectedVersion: 1 },
      kit.ownerA,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const missing = await kit.module.useCases.sendPurchaseOrder.execute(
      { purchaseOrderId: vendor.id, expectedVersion: 1 },
      kit.ownerA,
    );
    expect(!missing.ok && missing.error.code).toBe('PURCHASING_PO_NOT_FOUND');
  });
});
