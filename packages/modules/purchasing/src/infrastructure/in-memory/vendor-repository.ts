import { err, ok, type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { PurchasingErrors } from '../../domain/errors';
import { type VendorListQuery, type VendorRepository } from '../../domain/ports';
import { type VendorId } from '../../domain/types';
import { type VendorProps } from '../../domain/vendor';
import { keysetPage, sameVersion, type InMemoryPurchasingDatabase } from './database';

/** Vendors; a live GSTIN is unique per organization (`vendors_organization_id_gstin_idx`). */
export class InMemoryVendorRepository implements VendorRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  private gstinTaken(vendor: VendorProps): boolean {
    if (vendor.gstin === null || vendor.archivedAt !== null) return false;
    return [...this.db.vendors.values()].some(
      (v) =>
        v.id !== vendor.id &&
        v.organizationId === vendor.organizationId &&
        v.archivedAt === null &&
        v.gstin === vendor.gstin,
    );
  }

  insert(vendor: VendorProps): AsyncResult<VendorProps> {
    if (this.gstinTaken(vendor))
      return Promise.resolve(err(PurchasingErrors.VendorGstinTaken({ gstin: vendor.gstin })));
    this.db.vendors.set(vendor.id, vendor);
    return Promise.resolve(ok(vendor));
  }

  save(vendor: VendorProps): AsyncResult<VendorProps> {
    const stored = this.db.vendors.get(vendor.id);
    const fresh = sameVersion(
      stored?.organizationId === vendor.organizationId ? stored : undefined,
      vendor,
      'vendor',
    );
    if (!fresh.ok) return Promise.resolve(fresh);
    if (this.gstinTaken(vendor))
      return Promise.resolve(err(PurchasingErrors.VendorGstinTaken({ gstin: vendor.gstin })));
    const saved = { ...vendor, version: vendor.version + 1 };
    this.db.vendors.set(vendor.id, saved);
    return Promise.resolve(ok(saved));
  }

  findById(organizationId: OrganizationId, id: VendorId): AsyncResult<VendorProps | null> {
    const vendor = this.db.vendors.get(id);
    return Promise.resolve(ok(vendor?.organizationId === organizationId ? vendor : null));
  }

  findByIds(
    organizationId: OrganizationId,
    ids: readonly VendorId[],
  ): AsyncResult<readonly VendorProps[]> {
    const wanted = new Set<string>(ids);
    return Promise.resolve(
      ok(
        [...this.db.vendors.values()].filter(
          (v) => v.organizationId === organizationId && wanted.has(v.id),
        ),
      ),
    );
  }

  list(query: VendorListQuery): AsyncResult<Page<VendorProps>> {
    const needle = query.search?.trim().toLowerCase() ?? '';
    const rows = [...this.db.vendors.values()].filter(
      (v) =>
        v.organizationId === query.organizationId &&
        (query.includeArchived || v.archivedAt === null) &&
        (needle === '' ||
          [v.name, v.legalName, v.gstin, v.phone, v.email].some((field) =>
            (field ?? '').toLowerCase().includes(needle),
          )),
    );
    return Promise.resolve(
      ok(keysetPage(rows, (v) => [v.name.toLowerCase(), v.id], 'asc', query.limit, query.cursor)),
    );
  }
}
