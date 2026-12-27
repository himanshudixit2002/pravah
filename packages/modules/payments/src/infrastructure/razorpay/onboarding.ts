import { ok, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import {
  type GatewayOnboarding,
  type LinkedAccount,
  type LinkedAccountRequest,
} from '../../domain/gateway';
import { PRAVAH_NOTES } from '../../domain/notes';
import { RazorpayHttp, type FetchLike } from './http';

const AccountSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  activation_status: z.string().nullable().optional(),
});

/** Razorpay account statuses -> ours: only `activated` may receive transfers. */
export function linkedAccountStatus(status: string): LinkedAccount['status'] {
  if (status === 'activated') return 'active';
  if (status === 'rejected' || status === 'suspended') return 'rejected';
  return 'pending';
}

/**
 * Route linked accounts through Razorpay's v2 Accounts API. Creating the account is real; the KYC
 * steps that follow (stakeholder, bank account through the Route product configuration, document
 * uploads) are not built yet, so a new account stays `pending` until activated on the dashboard.
 * TODO(later-kyc): add stakeholders and the route product configuration with the bank account.
 */
export class RazorpayOnboarding implements GatewayOnboarding {
  private readonly http: RazorpayHttp;

  constructor(options: {
    readonly keyId: string;
    readonly keySecret: string;
    readonly fetch: FetchLike;
    readonly baseUrl?: string;
  }) {
    this.http = new RazorpayHttp(options);
  }

  async createLinkedAccount(request: LinkedAccountRequest): AsyncResult<LinkedAccount> {
    const account = await this.http.post(
      '/v2/accounts',
      {
        email: request.email,
        phone: request.phone,
        type: 'route',
        legal_business_name: request.legalName,
        business_type: request.businessType,
        contact_name: request.bankAccount.beneficiaryName,
        notes: { [PRAVAH_NOTES.organizationId]: request.organizationId },
      },
      AccountSchema,
    );
    if (!account.ok) return account;
    return ok({
      linkedAccountId: account.value.id,
      status: linkedAccountStatus(account.value.status),
      rejectionReason: null,
    });
  }

  async status(linkedAccountId: string): AsyncResult<LinkedAccount> {
    const account = await this.http.get(
      `/v2/accounts/${encodeURIComponent(linkedAccountId)}`,
      {},
      AccountSchema,
    );
    if (!account.ok) return account;
    const status = linkedAccountStatus(account.value.status);
    return ok({
      linkedAccountId,
      status,
      rejectionReason:
        status === 'rejected' ? (account.value.activation_status ?? account.value.status) : null,
    });
  }
}
