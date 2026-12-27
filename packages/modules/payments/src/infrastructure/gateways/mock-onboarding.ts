import { err, ok, type AsyncResult } from '@pravah/kernel';
import { PaymentErrors } from '../../domain/errors';
import {
  type GatewayOnboarding,
  type LinkedAccount,
  type LinkedAccountRequest,
} from '../../domain/gateway';
import { type MockGatewayState } from './mock-state';

/**
 * Route onboarding for local development and tests: every linked account is approved at once
 * (ADR-0009). Real KYC lives in the Razorpay adapter (`TODO(later-kyc)` there).
 */
export class MockGatewayOnboarding implements GatewayOnboarding {
  constructor(private readonly state: MockGatewayState) {}

  createLinkedAccount(_request: LinkedAccountRequest): AsyncResult<LinkedAccount> {
    const id = this.state.nextId('acc');
    this.state.linkedAccounts.set(id, { status: 'active' });
    return Promise.resolve(ok({ linkedAccountId: id, status: 'active', rejectionReason: null }));
  }

  status(linkedAccountId: string): AsyncResult<LinkedAccount> {
    const account = this.state.linkedAccounts.get(linkedAccountId);
    if (!account)
      return Promise.resolve(
        err(PaymentErrors.GatewayRejected({ reason: 'unknown linked account' })),
      );
    return Promise.resolve(ok({ linkedAccountId, status: account.status, rejectionReason: null }));
  }
}
