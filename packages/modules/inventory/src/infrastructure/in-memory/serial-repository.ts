import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type SerialRepository } from '../../domain/ports';
import { type SerialView } from '../../domain/read-models';
import { type SerialRecord } from '../../domain/serial';
import { type SerialId } from '../../domain/types';
import { InMemoryInventoryDatabase } from './database';

export class InMemorySerialRepository implements SerialRepository {
  constructor(private readonly db: InMemoryInventoryDatabase) {}

  lookup(organizationId: OrganizationId, serial: string): AsyncResult<SerialView | null> {
    const record = this.db.serials.get(
      InMemoryInventoryDatabase.serialKey(organizationId, serial.trim()),
    );
    return this.view(record);
  }

  findById(organizationId: OrganizationId, id: SerialId): AsyncResult<SerialView | null> {
    const record = [...this.db.serials.values()].find(
      (s) => s.id === id && s.organizationId === organizationId,
    );
    return this.view(record);
  }

  private async view(record: SerialRecord | undefined): AsyncResult<SerialView | null> {
    if (record === undefined) return ok(null);
    const facts = await this.db.catalog.findVariants(record.organizationId, [record.variantId]);
    if (!facts.ok) return facts;
    const f = facts.value[0];
    return ok(
      f === undefined
        ? null
        : {
            ...record,
            productId: f.productId,
            productName: f.productName,
            variantName: f.variantName,
          },
    );
  }
}
