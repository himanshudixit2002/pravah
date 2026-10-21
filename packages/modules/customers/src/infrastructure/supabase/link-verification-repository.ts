import { asId, ok, type AsyncResult, type CustomerId, type UserId } from '@pravah/kernel';
import { type Contact } from '../../domain/contact';
import {
  type LinkVerificationProps,
  type LinkVerificationView,
} from '../../domain/link-verification';
import {
  type LinkConfirmOutcome,
  type LinkVerificationRepository,
  type LinkedBusiness,
  type QrLinkOutcome,
  type UnitOfWorkMeta,
} from '../../domain/ports';
import { type LinkVerificationId, type LinkVia } from '../../domain/types';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import {
  ConfirmLinkResultSchema,
  LinkedBusinessRowSchema,
  QrLinkResultSchema,
  VERIFICATION_COLUMNS,
  VerificationViewRowSchema,
  VerifiedContactRowSchema,
  customerIdOf,
  parseRow,
  parseRows,
  toLinkedBusiness,
  toVerificationView,
} from './rows';

/**
 * Every write is a SQL function running as the signed-in user: the rate limit, the attempt counter and
 * the cross-organization linking must be atomic, and the OTP hash never leaves the database.
 */
export class SupabaseLinkVerificationRepository implements LinkVerificationRepository {
  constructor(private readonly db: SupabaseLike) {}

  async start(verification: LinkVerificationProps): AsyncResult<LinkVerificationView> {
    const { data, error } = await this.db.rpc(FUNCTIONS.startLink, {
      p_id: verification.id,
      p_contact_type: verification.contact.type,
      p_contact_value: verification.contact.value,
      p_contact_masked: verification.contactMasked,
      p_otp_hash: verification.otpHash,
      p_expires_at: verification.expiresAt.toISOString(),
      p_max_attempts: verification.maxAttempts,
    });
    if (error) return failed(error);
    const row = parseRow(VerificationViewRowSchema, data);
    return row.ok ? ok(toVerificationView(row.value)) : row;
  }

  async findById(id: LinkVerificationId): AsyncResult<LinkVerificationView | null> {
    const { data, error } = await this.db
      .from(TABLES.verifications)
      .select(VERIFICATION_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) return failed(error);
    if (data === null || data === undefined) return ok(null);
    const row = parseRow(VerificationViewRowSchema, data);
    return row.ok ? ok(toVerificationView(row.value)) : row;
  }

  async contactExists(contact: Contact): AsyncResult<boolean> {
    const { data, error } = await this.db.rpc(FUNCTIONS.contactExists, {
      p_contact_type: contact.type,
      p_contact_value: contact.value,
    });
    if (error) return failed(error);
    return ok(data === true);
  }

  async confirm(
    id: LinkVerificationId,
    _userId: UserId,
    otp: string,
    meta: UnitOfWorkMeta,
  ): AsyncResult<LinkConfirmOutcome> {
    const { data, error } = await this.db.rpc(FUNCTIONS.confirmLink, {
      p_verification_id: id,
      p_otp: otp,
      p_correlation_id: meta.correlationId ?? null,
    });
    if (error) return failed(error);
    const result = parseRow(ConfirmLinkResultSchema, data);
    if (!result.ok) return result;
    if (result.value.status === 'rejected') {
      return ok({
        status: 'rejected',
        code: result.value.code,
        attemptsRemaining: result.value.attemptsRemaining,
      });
    }
    return ok({
      status: 'linked',
      linked: result.value.linked.map((l) => ({
        organizationId: asId<'OrganizationId'>(l.organizationId),
        customerId: customerIdOf(l.customerId),
      })),
    });
  }

  async listVerifiedContacts(userId: UserId): AsyncResult<Contact[]> {
    const { data, error } = await this.db
      .from(TABLES.verifiedContacts)
      .select('user_id, contact_type, contact_value, verified_at')
      .eq('user_id', userId)
      .order('verified_at', { ascending: true });
    if (error) return failed(error);
    const rows = parseRows(VerifiedContactRowSchema, data);
    return rows.ok
      ? ok(rows.value.map((r) => ({ type: r.contact_type, value: r.contact_value })))
      : rows;
  }

  async linkByQr(
    _userId: UserId,
    customerId: CustomerId,
    _via: LinkVia,
    meta: UnitOfWorkMeta,
  ): AsyncResult<QrLinkOutcome> {
    const { data, error } = await this.db.rpc(FUNCTIONS.linkByQr, {
      p_customer_id: customerId,
      p_correlation_id: meta.correlationId ?? null,
    });
    if (error) return failed(error);
    const result = parseRow(QrLinkResultSchema, data);
    if (!result.ok) return result;
    const ref = {
      organizationId: asId<'OrganizationId'>(result.value.organizationId),
      customerId: customerIdOf(result.value.customerId),
    };
    if (result.value.outcome === 'verification_required') {
      const contact = result.value.contact;
      // The function always names the contact to verify; a missing one is a server bug, not a user state.
      if (contact === null) return failed({ message: 'LINK_CONTACT_MISSING: no contact returned' });
      return ok({
        outcome: 'verification_required',
        ref,
        contact: { type: contact.type, value: contact.value },
      });
    }
    return ok({ outcome: result.value.outcome, ref });
  }

  async listLinkedBusinesses(_userId: UserId): AsyncResult<LinkedBusiness[]> {
    const { data, error } = await this.db.rpc(FUNCTIONS.myLinkedBusinesses, {});
    if (error) return failed(error);
    const rows = parseRows(LinkedBusinessRowSchema, data);
    return rows.ok ? ok(rows.value.map(toLinkedBusiness)) : rows;
  }
}
