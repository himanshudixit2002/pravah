import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { type CollectionMode, type GatewayAccountStatus, type GatewayProvider } from './constants';
import { PaymentErrors } from './errors';

/** Only these parts of a bank account are ever stored (`bank_details_masked`). */
export interface MaskedBankDetails {
  readonly ifsc: string;
  readonly accountLast4: string;
  readonly beneficiaryName: string;
}

export interface BankAccountInput {
  readonly accountNumber: string;
  readonly ifsc: string;
  readonly beneficiaryName: string;
}

/**
 * How one organization collects money (`gateway_accounts`). Route: a linked account under the
 * platform's gateway account (ADR-0009 default). Connected: the business's own keys, kept in the
 * vault and referenced by name only.
 */
export interface GatewayAccount {
  readonly organizationId: OrganizationId;
  readonly provider: GatewayProvider;
  readonly mode: CollectionMode;
  readonly status: GatewayAccountStatus;
  readonly linkedAccountId: string | null;
  readonly credentialsRef: string | null;
  readonly bankDetailsMasked: MaskedBankDetails | null;
  readonly upiVpa: string | null;
  readonly payeeName: string | null;
  readonly rejectionReason: string | null;
  readonly activatedAt: Date | null;
  readonly version: number;
  readonly updatedAt: Date;
}

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const BANK_ACCOUNT_PATTERN = /^\d{9,18}$/;

/** Validates bank details and keeps only what may be stored: IFSC, last four digits, beneficiary. */
export function maskBankAccount(input: BankAccountInput): Result<MaskedBankDetails, DomainError> {
  const accountNumber = input.accountNumber.replace(/\s+/g, '');
  const ifsc = input.ifsc.trim().toUpperCase();
  const beneficiaryName = input.beneficiaryName.trim().replace(/\s+/g, ' ');
  if (!BANK_ACCOUNT_PATTERN.test(accountNumber)) {
    return err(PaymentErrors.BankDetailsInvalid({ field: 'accountNumber' }));
  }
  if (!IFSC_PATTERN.test(ifsc)) return err(PaymentErrors.BankDetailsInvalid({ field: 'ifsc' }));
  if (beneficiaryName.length < 2 || beneficiaryName.length > 120) {
    return err(PaymentErrors.BankDetailsInvalid({ field: 'beneficiaryName' }));
  }
  return ok({ ifsc, accountLast4: accountNumber.slice(-4), beneficiaryName });
}

/** Business collections need an active account; platform billing never does. */
export function canCollect(account: GatewayAccount | null): boolean {
  return account !== null && account.status === 'active';
}
