import {
  asId,
  ensureFeature,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
  type Result,
  type DomainError,
} from '@pravah/kernel';
import { type GatewayAccountDto } from '../contracts/dtos';
import { SetupCollectionsInputSchema, type SetupCollectionsValues } from '../contracts/inputs';
import { maskBankAccount, type GatewayAccount } from '../domain/gateway-account';
import { validateVpa } from '../domain/upi';
import { requireBillingManager } from './access';
import { CONNECTED_COLLECTIONS_FEATURE, parseInput, type PaymentsDeps } from './deps';
import { toAccountDto } from './dto';

type RouteSetup = Extract<SetupCollectionsValues, { mode: 'route' }>;
type ConnectedSetup = Extract<SetupCollectionsValues, { mode: 'connected' }>;

export interface CollectionProfile {
  upiVpa?: string | null;
  payeeName?: string | null;
}

/** UPI VPA and payee name: a field left out stays as it is; a blank or null one is cleared. */
export function collectionProfile(input: {
  readonly upiVpa?: string | null | undefined;
  readonly payeeName?: string | null | undefined;
}): Result<CollectionProfile, DomainError> {
  const profile: CollectionProfile = {};
  if (input.upiVpa !== undefined) {
    const raw = input.upiVpa?.trim() ?? '';
    const vpa = raw === '' ? ok(null) : validateVpa(raw);
    if (!vpa.ok) return vpa;
    profile.upiVpa = vpa.value;
  }
  if (input.payeeName !== undefined) {
    const payee = input.payeeName?.trim() ?? '';
    profile.payeeName = payee === '' ? null : payee;
  }
  return ok(profile);
}

/**
 * The organization chooses how it collects (ADR-0009). Route (default): a linked account is created
 * through the onboarding port (the mock approves at once; real KYC is `TODO(later-kyc)`) and only the
 * masked bank details are kept. Connected (Pro): the business's own keys go to the vault and only
 * their reference is stored.
 */
export class SetupCollectionsUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<GatewayAccountDto> {
    const input = parseInput(SetupCollectionsInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requireBillingManager(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const profile = collectionProfile(input.value);
    if (!profile.ok) return profile;
    const existing = await this.deps.accounts.find(organizationId);
    if (!existing.ok) return existing;
    const account =
      input.value.mode === 'route'
        ? await this.route(input.value, organizationId, existing.value, ctx)
        : await this.connected(input.value, organizationId, existing.value, ctx);
    if (!account.ok) return account;
    const saved = await this.deps.accounts.save(
      { ...account.value, ...profile.value },
      existing.value?.version ?? null,
      { actorId: ctx.actorId, correlationId: ctx.correlationId },
    );
    return saved.ok ? ok(toAccountDto(saved.value)) : saved;
  }

  private async route(
    input: RouteSetup,
    organizationId: OrganizationId,
    existing: GatewayAccount | null,
    ctx: ActorContext,
  ): AsyncResult<GatewayAccount> {
    const masked = maskBankAccount(input.bankAccount);
    if (!masked.ok) return masked;
    const linked = await this.deps.onboarding.createLinkedAccount({
      organizationId,
      legalName: input.legalName,
      email: input.email,
      phone: input.phone,
      businessType: input.businessType,
      bankAccount: input.bankAccount,
    });
    if (!linked.ok) return linked;
    const now = ctx.clock.now();
    return ok({
      organizationId,
      provider: this.deps.gateways.provider,
      mode: 'route',
      status: linked.value.status,
      linkedAccountId: linked.value.linkedAccountId,
      credentialsRef: null,
      bankDetailsMasked: masked.value,
      upiVpa: existing?.upiVpa ?? null,
      payeeName: existing?.payeeName ?? null,
      rejectionReason: linked.value.rejectionReason,
      activatedAt: linked.value.status === 'active' ? now : null,
      version: existing?.version ?? 1,
      updatedAt: now,
    });
  }

  private async connected(
    input: ConnectedSetup,
    organizationId: OrganizationId,
    existing: GatewayAccount | null,
    ctx: ActorContext,
  ): AsyncResult<GatewayAccount> {
    const inPlan = await ensureFeature(
      this.deps.entitlements,
      organizationId,
      CONNECTED_COLLECTIONS_FEATURE,
    );
    if (!inPlan.ok) return inPlan;
    const ref = await this.deps.credentials.saveForOrganization(organizationId, {
      keyId: input.keyId,
      keySecret: input.keySecret,
      webhookSecret: input.webhookSecret,
    });
    if (!ref.ok) return ref;
    const now = ctx.clock.now();
    return ok({
      organizationId,
      provider: this.deps.gateways.provider,
      mode: 'connected',
      status: 'active',
      linkedAccountId: null,
      credentialsRef: ref.value,
      bankDetailsMasked: null,
      upiVpa: existing?.upiVpa ?? null,
      payeeName: existing?.payeeName ?? null,
      rejectionReason: null,
      activatedAt: now,
      version: existing?.version ?? 1,
      updatedAt: now,
    });
  }
}
