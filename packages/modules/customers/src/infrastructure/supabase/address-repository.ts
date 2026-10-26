import { ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type AddressProps } from '../../domain/address';
import { CustomerErrors } from '../../domain/errors';
import { type AddressRepository } from '../../domain/ports';
import { TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { ADDRESS_COLUMNS, AddressRowSchema, addressToRow, parseRows, toAddressProps } from './rows';

/** Plain table access under RLS; the single-default rule is a trigger, so it holds for every writer. */
export class SupabaseAddressRepository implements AddressRepository {
  constructor(private readonly db: SupabaseLike) {}

  async insert(address: AddressProps): AsyncResult<AddressProps> {
    const row = addressToRow(address);
    const { data, error } = await this.db
      .from(TABLES.addresses)
      .insert({
        id: row.id,
        customer_id: row.customer_id,
        organization_id: row.organization_id,
        label: row.label,
        line1: row.line1,
        line2: row.line2,
        city: row.city,
        state_code: row.state_code,
        pincode: row.pincode,
        country: row.country,
        latitude: row.latitude,
        longitude: row.longitude,
        is_default: row.is_default,
      })
      .select(ADDRESS_COLUMNS);
    // `(customer_id, organization_id)` references the customer: another tenant's id is "not found".
    if (error) return failed(error, { foreignKey: CustomerErrors.NotFound });
    const rows = parseRows(AddressRowSchema, data);
    if (!rows.ok) return rows;
    const inserted = rows.value[0];
    return ok(inserted === undefined ? address : toAddressProps(inserted));
  }

  async listForCustomer(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<AddressProps[]> {
    const { data, error } = await this.db
      .from(TABLES.addresses)
      .select(ADDRESS_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('customer_id', customerId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (error) return failed(error);
    const rows = parseRows(AddressRowSchema, data);
    return rows.ok ? ok(rows.value.map(toAddressProps)) : rows;
  }
}
