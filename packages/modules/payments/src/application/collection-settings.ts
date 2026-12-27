import {
  asId,
  CommonErrors,
  err,
  hasPermission,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type GatewayAccountDto } from '../contracts/dtos';
import { OrganizationInputSchema, UpdateCollectionProfileInputSchema } from '../contracts/inputs';
import { PERMISSIONS } from '../domain/constants';
import { type GatewayAccount } from '../domain/gateway-account';
import { isServiceContext, requireBillingManager, requirePaymentViewer } from './access';
import { parseInput, type PaymentsDeps } from './deps';
import { toAccountDto } from './dto';
import { collectionProfile } from './setup-collections';

/** Changes the UPI VPA and payee name shown on QR codes and in checkout (optimistic version). */
export class UpdateCollectionProfileUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<GatewayAccountDto> {
    const input = parseInput(UpdateCollectionProfileInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requireBillingManager(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const account = await this.deps.accounts.find(organizationId);
    if (!account.ok) return account;
    if (account.value === null) return err(CommonErrors.NotFound({ record: 'gateway_account' }));
    if (account.value.version !== input.value.expectedVersion) {
      return err(
        CommonErrors.Conflict({ record: 'gateway_account', expected: input.value.expectedVersion }),
      );
    }
    const profile = collectionProfile(input.value);
    if (!profile.ok) return profile;
    const saved = await this.deps.accounts.updateProfile(
      organizationId,
      {
        upiVpa: profile.value.upiVpa === undefined ? account.value.upiVpa : profile.value.upiVpa,
        payeeName:
          profile.value.payeeName === undefined ? account.value.payeeName : profile.value.payeeName,
      },
      input.value.expectedVersion,
      { actorId: ctx.actorId, correlationId: ctx.correlationId },
    );
    return saved.ok ? ok(toAccountDto(saved.value)) : saved;
  }
}

/**
 * The organization's collection account, or null before setup. A pending Route account is checked
 * with the onboarding port and updated when the caller may manage billing (the write needs it).
 */
export class GetCollectionsStatusQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<GatewayAccountDto | null> {
    const input = parseInput(OrganizationInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requirePaymentViewer(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const account = await this.deps.accounts.find(organizationId);
    if (!account.ok) return account;
    if (account.value === null) return ok(null);
    const canRefresh = isServiceContext(ctx) || hasPermission(ctx, PERMISSIONS.manageBilling);
    if (
      account.value.status !== 'pending' ||
      account.value.linkedAccountId === null ||
      !canRefresh
    ) {
      return ok(toAccountDto(account.value));
    }
    const refreshed = await this.refresh(account.value, account.value.linkedAccountId, ctx);
    return refreshed.ok ? ok(toAccountDto(refreshed.value)) : refreshed;
  }

  private async refresh(
    account: GatewayAccount,
    linkedAccountId: string,
    ctx: ActorContext,
  ): AsyncResult<GatewayAccount> {
    const status = await this.deps.onboarding.status(linkedAccountId);
    if (!status.ok) return status;
    if (status.value.status === account.status) return ok(account);
    const now = ctx.clock.now();
    return this.deps.accounts.save(
      {
        ...account,
        status: status.value.status,
        rejectionReason: status.value.rejectionReason,
        activatedAt: status.value.status === 'active' ? now : account.activatedAt,
        updatedAt: now,
      },
      account.version,
      { actorId: ctx.actorId, correlationId: ctx.correlationId },
    );
  }
}
