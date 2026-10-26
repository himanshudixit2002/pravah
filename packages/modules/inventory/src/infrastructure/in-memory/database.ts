import {
  type Clock,
  type CurrencyCode,
  type IdGenerator,
  type OrganizationId,
  type UnitCode,
} from '@pravah/kernel';
import { type Batch } from '../../domain/batch';
import { type LowStockAlert } from '../../domain/low-stock';
import { type StockMovement } from '../../domain/movement';
import { type AdjustOutcome } from '../../domain/operations';
import { type VariantCatalog } from '../../domain/ports';
import { type SerialRecord } from '../../domain/serial';
import { type InventorySettings } from '../../domain/settings';
import { type StockPosition } from '../../domain/stock-level';
import { type TransferProps } from '../../domain/transfer';
import {
  type BatchId,
  type LocationId,
  type ProductId,
  type ReservationId,
  type ReservationReferenceType,
  type ReservationStatus,
  type StockReference,
  type TransferId,
  type VariantId,
} from '../../domain/types';

/** A branch as inventory sees it (organizations owns the real rows). */
export interface LocationRecord {
  readonly id: LocationId;
  readonly organizationId: OrganizationId;
  readonly isDefault: boolean;
  readonly isActive: boolean;
}

export interface ReservationRecord {
  readonly id: ReservationId;
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly unit: UnitCode;
  readonly reference: StockReference<ReservationReferenceType>;
  readonly quantity: bigint;
  readonly status: ReservationStatus;
  readonly updatedAt: Date;
}

interface Snapshot {
  readonly settings: Map<OrganizationId, InventorySettings>;
  readonly positions: Map<string, StockPosition>;
  readonly movements: StockMovement[];
  readonly batches: Map<BatchId, Batch>;
  readonly batchStock: Map<string, bigint>;
  readonly serials: Map<string, SerialRecord>;
  readonly transfers: Map<TransferId, TransferProps>;
  readonly alerts: LowStockAlert[];
  readonly reservations: ReservationRecord[];
  readonly adjustments: Map<string, AdjustOutcome>;
  readonly counters: Map<string, number>;
  readonly layerSequence: number;
}

/**
 * The in-memory store behind every adapter of this module. Records are immutable values that
 * operations replace, so a snapshot is a set of shallow copies and `atomically` can roll a failed
 * multi-line operation back like the SQL transaction would.
 */
export class InMemoryInventoryDatabase {
  readonly locations = new Map<LocationId, LocationRecord>();
  readonly currencies = new Map<OrganizationId, CurrencyCode>();
  settings = new Map<OrganizationId, InventorySettings>();
  positions = new Map<string, StockPosition>();
  movements: StockMovement[] = [];
  batches = new Map<BatchId, Batch>();
  batchStock = new Map<string, bigint>();
  serials = new Map<string, SerialRecord>();
  transfers = new Map<TransferId, TransferProps>();
  alerts: LowStockAlert[] = [];
  reservations: ReservationRecord[] = [];
  adjustments = new Map<string, AdjustOutcome>();
  counters = new Map<string, number>();
  layerSequence = 0;

  constructor(
    readonly ids: IdGenerator,
    readonly clock: Clock,
    readonly catalog: VariantCatalog,
  ) {}

  /** Registers a branch; the first branch of an organization is its default unless told otherwise. */
  registerLocation(
    organizationId: OrganizationId,
    id: LocationId,
    options: { isDefault?: boolean; isActive?: boolean; currency?: CurrencyCode } = {},
  ): void {
    const hasDefault = [...this.locations.values()].some(
      (l) => l.organizationId === organizationId && l.isDefault,
    );
    this.locations.set(id, {
      id,
      organizationId,
      isDefault: options.isDefault ?? !hasDefault,
      isActive: options.isActive ?? true,
    });
    if (options.currency !== undefined || !this.currencies.has(organizationId)) {
      this.currencies.set(organizationId, options.currency ?? 'INR');
    }
  }

  currencyOf(organizationId: OrganizationId): CurrencyCode {
    return this.currencies.get(organizationId) ?? 'INR';
  }

  static positionKey(variantId: VariantId, locationId: LocationId): string {
    return `${variantId}|${locationId}`;
  }

  static batchStockKey(batchId: BatchId, locationId: LocationId): string {
    return `${batchId}|${locationId}`;
  }

  static serialKey(organizationId: OrganizationId, serial: string): string {
    return `${organizationId}|${serial}`;
  }

  /** Runs `work`; a failed result (or a throw) restores everything it changed. */
  async atomically<T extends { ok: boolean }>(work: () => Promise<T>): Promise<T> {
    const snapshot = this.snapshot();
    try {
      const result = await work();
      if (!result.ok) this.restore(snapshot);
      return result;
    } catch (cause) {
      this.restore(snapshot);
      throw cause;
    }
  }

  private snapshot(): Snapshot {
    return {
      settings: new Map(this.settings),
      positions: new Map(this.positions),
      movements: [...this.movements],
      batches: new Map(this.batches),
      batchStock: new Map(this.batchStock),
      serials: new Map(this.serials),
      transfers: new Map(this.transfers),
      alerts: [...this.alerts],
      reservations: [...this.reservations],
      adjustments: new Map(this.adjustments),
      counters: new Map(this.counters),
      layerSequence: this.layerSequence,
    };
  }

  private restore(s: Snapshot): void {
    this.settings = s.settings;
    this.positions = s.positions;
    this.movements = s.movements;
    this.batches = s.batches;
    this.batchStock = s.batchStock;
    this.serials = s.serials;
    this.transfers = s.transfers;
    this.alerts = s.alerts;
    this.reservations = s.reservations;
    this.adjustments = s.adjustments;
    this.counters = s.counters;
    this.layerSequence = s.layerSequence;
  }
}
