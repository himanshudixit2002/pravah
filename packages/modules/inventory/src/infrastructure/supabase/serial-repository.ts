import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type SerialRepository } from '../../domain/ports';
import { type SerialView } from '../../domain/read-models';
import { SERIAL_STATUSES, type SerialId } from '../../domain/types';
import { call, type InventoryClientLike } from './client';
import { Timestamp, Uuid, ids } from './results';

const SerialJson = z
  .object({
    id: Uuid,
    organizationId: Uuid,
    variantId: Uuid,
    productId: Uuid,
    productName: z.string(),
    variantName: z.string().nullable(),
    serial: z.string(),
    status: z.enum(SERIAL_STATUSES),
    locationId: Uuid.nullable(),
    batchId: Uuid.nullable(),
    movementId: Uuid.nullable(),
    updatedAt: Timestamp,
  })
  .nullable();

function toSerial(s: NonNullable<z.output<typeof SerialJson>>): SerialView {
  return {
    id: asId<'SerialId'>(s.id),
    organizationId: ids.org(s.organizationId),
    variantId: ids.variant(s.variantId),
    productId: ids.product(s.productId),
    productName: s.productName,
    variantName: s.variantName,
    serial: s.serial,
    status: s.status,
    locationId: s.locationId === null ? null : ids.location(s.locationId),
    batchId: ids.batch(s.batchId),
    movementId: s.movementId === null ? null : ids.movement(s.movementId),
    updatedAt: s.updatedAt,
  };
}

/** Serial lookups through `inventory_lookup_serial` (names joined, branch scope checked). */
export class SupabaseSerialRepository implements SerialRepository {
  constructor(private readonly client: InventoryClientLike) {}

  async lookup(organizationId: OrganizationId, serial: string): AsyncResult<SerialView | null> {
    const result = await call(
      this.client,
      'inventory_lookup_serial',
      { p_org: organizationId, p_serial: serial.trim(), p_id: null },
      SerialJson,
    );
    return result.ok ? ok(result.value === null ? null : toSerial(result.value)) : result;
  }

  async findById(organizationId: OrganizationId, id: SerialId): AsyncResult<SerialView | null> {
    const result = await call(
      this.client,
      'inventory_lookup_serial',
      { p_org: organizationId, p_serial: null, p_id: id },
      SerialJson,
    );
    return result.ok ? ok(result.value === null ? null : toSerial(result.value)) : result;
  }
}
