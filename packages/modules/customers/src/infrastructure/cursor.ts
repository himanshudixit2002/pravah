import { CommonErrors, decodeCursor, encodeCursor, err, ok, type Result } from '@pravah/kernel';

/** Keyset position for customer lists: newest first by `(created_at desc, id desc)`. */
export interface CustomerCursor {
  readonly c: string;
  readonly id: string;
}

export function customerCursorOf(row: { readonly createdAt: Date; readonly id: string }): string {
  return encodeCursor({ c: row.createdAt.toISOString(), id: row.id });
}

/** `undefined` means "from the top"; a cursor that does not decode is a client error, not a crash. */
export function parseCustomerCursor(cursor: string | undefined): Result<CustomerCursor | null> {
  if (cursor === undefined) return ok(null);
  const decoded = decodeCursor<Partial<CustomerCursor>>(cursor);
  if (
    decoded === null ||
    typeof decoded !== 'object' ||
    typeof decoded.c !== 'string' ||
    typeof decoded.id !== 'string' ||
    Number.isNaN(new Date(decoded.c).getTime())
  ) {
    return err(CommonErrors.ValidationFailed({ field: 'cursor', reason: 'invalid cursor' }));
  }
  return ok({ c: decoded.c, id: decoded.id });
}

/** True when `row` comes strictly after the cursor in `(created_at desc, id desc)` order. */
export function isAfterCursor(
  row: { readonly createdAt: Date; readonly id: string },
  cursor: CustomerCursor,
): boolean {
  const at = new Date(cursor.c).getTime();
  const created = row.createdAt.getTime();
  return created < at || (created === at && row.id < cursor.id);
}
