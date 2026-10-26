import { type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { buildGstin } from '../../domain/gstin';
import { type VendorRepository } from '../../domain/ports';
import { type VendorId } from '../../domain/types';
import { createVendor, type VendorFields, type VendorProps } from '../../domain/vendor';

export interface VendorRepositoryFixture {
  readonly vendors: VendorRepository;
  readonly organizationId: OrganizationId;
  readonly otherOrganizationId: OrganizationId;
  nextId(): string;
  now(): Date;
}

function vendorOf(
  f: VendorRepositoryFixture,
  fields: VendorFields & { name: string },
  organizationId = f.organizationId,
): VendorProps {
  const created = createVendor({
    id: f.nextId() as VendorId,
    organizationId,
    fields,
    now: f.now(),
  });
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

/** Every `VendorRepository` adapter: tenancy, live GSTIN uniqueness, versions and keyset paging. */
export const vendorRepositoryContract: ContractSuite<VendorRepositoryFixture> = (factory) => {
  it('stores and finds vendors only within their organization', async () => {
    const f = await factory();
    const vendor = vendorOf(f, { name: 'Sharma Traders', paymentTermsDays: 15 });
    const inserted = await f.vendors.insert(vendor);
    expect(inserted.ok && inserted.value).toMatchObject({
      id: vendor.id,
      name: 'Sharma Traders',
      version: 1,
    });
    const found = await f.vendors.findById(f.organizationId, vendor.id);
    expect(found.ok && found.value?.paymentTermsDays).toBe(15);
    const elsewhere = await f.vendors.findById(f.otherOrganizationId, vendor.id);
    expect(elsewhere).toEqual({ ok: true, value: null });
    const many = await f.vendors.findByIds(f.organizationId, [vendor.id]);
    expect(many.ok && many.value.map((v) => v.id)).toEqual([vendor.id]);
  });

  it('keeps a live GSTIN unique per organization', async () => {
    const f = await factory();
    const gstin = buildGstin('27', 'AAPFU0939F');
    const first = vendorOf(f, { name: 'Registered One', gstTreatment: 'registered', gstin });
    expect((await f.vendors.insert(first)).ok).toBe(true);
    const duplicate = await f.vendors.insert(
      vendorOf(f, { name: 'Registered Two', gstTreatment: 'registered', gstin }),
    );
    expect(!duplicate.ok && duplicate.error.code).toBe('PURCHASING_VENDOR_GSTIN_TAKEN');
    const otherOrg = await f.vendors.insert(
      vendorOf(
        f,
        { name: 'Registered Elsewhere', gstTreatment: 'registered', gstin },
        f.otherOrganizationId,
      ),
    );
    expect(otherOrg.ok).toBe(true);
  });

  it('saves under optimistic concurrency and bumps the version', async () => {
    const f = await factory();
    const vendor = vendorOf(f, { name: 'Version Vendor' });
    const inserted = await f.vendors.insert(vendor);
    if (!inserted.ok) throw new Error('insert');
    const saved = await f.vendors.save({ ...inserted.value, phone: '+91 98765 43210' });
    expect(saved.ok && saved.value).toMatchObject({ version: 2, phone: '+91 98765 43210' });
    const stale = await f.vendors.save({ ...inserted.value, phone: '+91 90000 00000' });
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('pages by name and id, searches and hides archived vendors unless asked', async () => {
    const f = await factory();
    for (const name of ['Delta Foods', 'alpha Agencies', 'Charlie Mart', 'Bravo Wholesale']) {
      await f.vendors.insert(vendorOf(f, { name }));
    }
    const archived = vendorOf(f, { name: 'Echo Old' });
    await f.vendors.insert({ ...archived, archivedAt: f.now() });
    const first = await f.vendors.list({
      organizationId: f.organizationId,
      search: null,
      includeArchived: false,
      limit: 2,
      cursor: null,
    });
    expect(first.ok && first.value.items.map((v) => v.name)).toEqual([
      'alpha Agencies',
      'Bravo Wholesale',
    ]);
    const cursor = first.ok ? first.value.nextCursor : null;
    const second = await f.vendors.list({
      organizationId: f.organizationId,
      search: null,
      includeArchived: false,
      limit: 2,
      cursor,
    });
    expect(second.ok && second.value.items.map((v) => v.name)).toEqual([
      'Charlie Mart',
      'Delta Foods',
    ]);
    expect(second.ok && second.value.nextCursor).toBeNull();
    const all = await f.vendors.list({
      organizationId: f.organizationId,
      search: 'echo',
      includeArchived: true,
      limit: 10,
      cursor: null,
    });
    expect(all.ok && all.value.items.map((v) => v.name)).toEqual(['Echo Old']);
  });
};
