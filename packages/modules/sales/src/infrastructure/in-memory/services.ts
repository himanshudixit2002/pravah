import {
  CommonErrors,
  Money,
  err,
  ok,
  type AsyncResult,
  type BranchId,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type LineSnapshot } from '../../domain/line';
import {
  type CustomerDirectory,
  type CustomerRecord,
  type ProductCatalog,
  type ProductHit,
  type SalesSettingsSource,
  type SellerProfile,
  type SellerProfileSource,
  type StockGateway,
  type StockLine,
  type WriteMeta,
} from '../../domain/ports';
import { type SalesSettings } from '../../domain/settings';
import { SalesErrors } from '../../domain/errors';
import { type InMemorySalesStore } from './store';

/** Organization settings for in-memory runs (defaults unless a test sets them). */
export class InMemorySalesSettings implements SalesSettingsSource {
  constructor(private readonly store: InMemorySalesStore) {}

  set(organizationId: OrganizationId, settings: SalesSettings): void {
    this.store.settings.set(organizationId, settings);
  }

  get(organizationId: OrganizationId): AsyncResult<SalesSettings> {
    return Promise.resolve(ok(this.store.settingsOf(organizationId)));
  }
}

export class InMemorySellerProfiles implements SellerProfileSource {
  private readonly profiles = new Map<string, SellerProfile>();

  set(profile: SellerProfile): void {
    this.profiles.set(profile.organizationId, profile);
  }

  get(organizationId: OrganizationId, _branchId: BranchId | null): AsyncResult<SellerProfile> {
    return Promise.resolve(
      ok(
        this.profiles.get(organizationId) ?? {
          organizationId,
          legalName: 'Demo Business',
          displayName: 'Demo Business',
          gstin: null,
          pan: null,
          stateCode: null,
          address: {},
          phone: null,
          email: null,
          logoFileId: null,
          brandColor: null,
          branchName: null,
          footerNote: null,
          termsAndConditions: null,
          signatureFileId: null,
        },
      ),
    );
  }
}

/** Customers known to in-memory runs; linking a user mirrors `customers.user_id`. */
export class InMemoryCustomerDirectory implements CustomerDirectory {
  private readonly records = new Map<string, CustomerRecord & { organizationId: string }>();

  constructor(private readonly store: InMemorySalesStore) {}

  add(organizationId: OrganizationId, record: CustomerRecord, linkedUserId: UserId | null = null): void {
    this.records.set(`${organizationId}|${record.id}`, { ...record, organizationId });
    if (linkedUserId !== null) this.store.customerUsers.set(record.id, linkedUserId);
  }

  find(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerRecord | null> {
    const found = this.records.get(`${organizationId}|${customerId}`);
    if (found === undefined) return Promise.resolve(ok(null));
    const { organizationId: _org, ...record } = found;
    return Promise.resolve(ok(record));
  }
}

/** Catalog snapshots for in-memory runs, with substring search like a tiny POS index. */
export class InMemoryProductCatalog implements ProductCatalog {
  private readonly snapshotsByVariant = new Map<string, LineSnapshot & { organizationId: string }>();

  add(organizationId: OrganizationId, snapshot: LineSnapshot): void {
    this.snapshotsByVariant.set(snapshot.variantId, { ...snapshot, organizationId });
  }

  private of(org: OrganizationId): LineSnapshot[] {
    return [...this.snapshotsByVariant.values()]
      .filter((s) => s.organizationId === org)
      .map(({ organizationId: _org, ...s }) => s);
  }

  snapshots(org: OrganizationId, variantIds: readonly string[]): AsyncResult<LineSnapshot[]> {
    return Promise.resolve(ok(this.of(org).filter((s) => variantIds.includes(s.variantId))));
  }

  productSnapshots(org: OrganizationId, productIds: readonly string[]): AsyncResult<LineSnapshot[]> {
    const seen = new Set<string>();
    return Promise.resolve(
      ok(
        this.of(org).filter((s) => {
          if (!productIds.includes(s.productId) || seen.has(s.productId)) return false;
          seen.add(s.productId);
          return true;
        }),
      ),
    );
  }

  search(org: OrganizationId, query: string, limit: number): AsyncResult<ProductHit[]> {
    const q = query.trim().toLowerCase();
    const hits = this.of(org)
      .filter((s) => [s.name, s.sku ?? '', s.barcode ?? ''].some((f) => f.toLowerCase().includes(q)))
      .slice(0, limit)
      .map((s) => ({
        productId: s.productId,
        variantId: s.variantId,
        name: s.name,
        variantName: s.variantName,
        sku: s.sku,
        barcode: s.barcode,
        unit: s.unit,
        sellingPrice: Money.fromJSON(s.sellingPrice),
        score: s.name.toLowerCase().startsWith(q) ? 1 : 0.5,
      }));
    return Promise.resolve(ok(hits));
  }

  lookupCode(org: OrganizationId, code: string): AsyncResult<LineSnapshot | null> {
    return Promise.resolve(ok(this.of(org).find((s) => s.barcode === code || s.sku === code) ?? null));
  }
}

export interface StockCall {
  readonly kind: 'issue' | 'return';
  readonly organizationId: string;
  readonly referenceType: 'invoice' | 'credit_note' | 'invoice_void';
  readonly referenceId: string;
  readonly lines: readonly StockLine[] | null;
}

/**
 * Records stock movements of in-memory units of work and can refuse them like inventory does
 * (`INSUFFICIENT_STOCK` for variants marked short), so tests prove an issue rolls back whole.
 */
export class InMemoryStockGateway implements StockGateway {
  readonly calls: StockCall[] = [];
  private readonly short = new Set<string>();

  markShort(variantId: string): void {
    this.short.add(variantId);
  }

  issue(
    command: { organizationId: OrganizationId; branchId: BranchId | null; invoiceId: string; lines: readonly StockLine[] },
    _meta: WriteMeta,
  ): AsyncResult<void> {
    const short = command.lines.find((l) => l.variantId !== null && this.short.has(l.variantId));
    if (short !== undefined) return Promise.resolve(err(SalesErrors.InsufficientStock({ variantId: short.variantId })));
    this.calls.push({ kind: 'issue', organizationId: command.organizationId, referenceType: 'invoice', referenceId: command.invoiceId, lines: command.lines });
    return Promise.resolve(ok());
  }

  returnStock(
    command: { organizationId: OrganizationId; referenceType: 'credit_note' | 'invoice_void'; referenceId: string; invoiceId: string; lines: readonly StockLine[] | null },
    _meta: WriteMeta,
  ): AsyncResult<void> {
    if (!this.calls.some((c) => c.kind === 'issue' && c.referenceId === command.invoiceId) && command.lines !== null) {
      return Promise.resolve(err(CommonErrors.ValidationFailed({ reason: 'nothing was issued for this invoice' })));
    }
    this.calls.push({ kind: 'return', organizationId: command.organizationId, referenceType: command.referenceType, referenceId: command.referenceId, lines: command.lines });
    return Promise.resolve(ok());
  }
}
