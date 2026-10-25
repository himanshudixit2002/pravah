import { type EventEnvelope, type EventPublisher } from '@pravah/events';
import {
  err,
  ok,
  type AsyncResult,
  type Clock,
  type CustomerId,
  type IdGenerator,
  type UserId,
} from '@pravah/kernel';
import { type Contact } from '../../domain/contact';
import { Customer, type CustomerProps } from '../../domain/customer';
import { CustomerErrors } from '../../domain/errors';
import {
  LINK_STARTS_PER_HOUR,
  capVerification,
  checkOtp,
  isRateLimited,
  otpHashInput,
  toLinkVerificationView,
  type LinkVerificationProps,
  type LinkVerificationView,
} from '../../domain/link-verification';
import {
  isLinkRejectionCode,
  type LinkConfirmOutcome,
  type LinkRejectionCode,
  type LinkVerificationRepository,
  type LinkedBusiness,
  type LinkedRef,
  type OtpHasher,
  type QrLinkOutcome,
  type UnitOfWorkMeta,
} from '../../domain/ports';
import { type LinkVerificationId, type LinkVia } from '../../domain/types';
import { holdsContact, isLiveCustomer, type InMemoryCustomersStore } from './store';

export interface InMemoryLinkVerificationDeps {
  /** Receives `CustomerLinked`, one per row linked (ADR-0051). */
  readonly publisher: EventPublisher | null;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  /** The same hasher the use case used to store the code, so the fake can check it. */
  readonly hasher: OtpHasher;
  readonly startsPerHour?: number | undefined;
}

function rejectionCode(code: string): LinkRejectionCode {
  return isLinkRejectionCode(code) ? code : 'LINK_OTP_INVALID';
}

export class InMemoryLinkVerificationRepository implements LinkVerificationRepository {
  constructor(
    private readonly store: InMemoryCustomersStore,
    private readonly deps: InMemoryLinkVerificationDeps,
  ) {}

  /**
   * Like `customers_start_link`: rate limit first, then expiry and attempts capped; a contact no business
   * recorded is stored exhausted (it still counts toward the limit) and reported as `LINK_NO_MATCH`.
   */
  start(verification: LinkVerificationProps): AsyncResult<LinkVerificationView> {
    const now = this.deps.clock.now();
    const startedAt = [...this.store.verifications.values()]
      .filter((v) => v.userId === verification.userId)
      .map((v) => v.createdAt);
    const limit = this.deps.startsPerHour ?? LINK_STARTS_PER_HOUR;
    if (isRateLimited(startedAt, now, limit)) {
      return Promise.resolve(err(CustomerErrors.LinkRateLimited({ limit })));
    }
    const capped = capVerification(verification, now);
    const matched = [...this.store.customers.values()].some(
      (c) => isLiveCustomer(c) && holdsContact(c, verification.contact),
    );
    if (!matched) {
      this.store.verifications.set(capped.id, { ...capped, attempts: capped.maxAttempts });
      return Promise.resolve(
        err(CustomerErrors.LinkNoMatch({ contactType: verification.contact.type })),
      );
    }
    this.store.verifications.set(capped.id, capped);
    return Promise.resolve(ok(toLinkVerificationView(capped)));
  }

  findById(id: LinkVerificationId): AsyncResult<LinkVerificationView | null> {
    const found = this.store.verifications.get(id);
    return Promise.resolve(ok(found === undefined ? null : toLinkVerificationView(found)));
  }

  async confirm(
    id: LinkVerificationId,
    userId: UserId,
    otp: string,
    meta: UnitOfWorkMeta,
  ): AsyncResult<LinkConfirmOutcome> {
    const verification = this.store.verifications.get(id);
    if (verification?.userId !== userId) {
      return err(CustomerErrors.LinkVerificationNotFound({ verificationId: id }));
    }
    const now = this.deps.clock.now();
    const candidate = await this.deps.hasher.sha256Hex(otpHashInput(id, otp));
    const check = checkOtp(verification, candidate, now);
    if (!check.ok) {
      return ok({
        status: 'rejected',
        code: rejectionCode(check.error.code),
        attemptsRemaining: Math.max(0, verification.maxAttempts - verification.attempts),
      });
    }
    this.store.verifications.set(id, check.value.verification);
    if (check.value.outcome === 'rejected') {
      const v = check.value.verification;
      return ok({
        status: 'rejected',
        code: rejectionCode(check.value.error.code),
        attemptsRemaining: Math.max(0, v.maxAttempts - v.attempts),
      });
    }
    this.store.addVerified(userId, verification.contact, now);
    const via: LinkVia = verification.contact.type === 'phone' ? 'phone_otp' : 'email_otp';
    const candidates = [...this.store.customers.values()].filter(
      (c) => isLiveCustomer(c) && c.userId === null && holdsContact(c, verification.contact),
    );
    const linked = await this.linkRows(candidates, userId, via, now, meta);
    return ok({ status: 'linked', linked });
  }

  listVerifiedContacts(userId: UserId): AsyncResult<Contact[]> {
    return Promise.resolve(ok(this.store.verifiedContactsOf(userId)));
  }

  async linkByQr(
    userId: UserId,
    customerId: CustomerId,
    via: LinkVia,
    meta: UnitOfWorkMeta,
  ): AsyncResult<QrLinkOutcome> {
    const customer = this.store.customers.get(customerId);
    if (customer === undefined || !isLiveCustomer(customer)) {
      return err(CustomerErrors.NotFound({ customerId }));
    }
    const ref: LinkedRef = { organizationId: customer.organizationId, customerId: customer.id };
    if (customer.userId === userId) return ok({ outcome: 'already_linked', ref });
    if (customer.userId !== null) return err(CustomerErrors.AlreadyLinked({ customerId }));
    const contacts = Customer.rehydrate(customer).contacts();
    const verified = contacts.find((contact) => this.store.hasVerified(userId, contact));
    if (verified !== undefined) {
      await this.linkRows([customer], userId, via, this.deps.clock.now(), meta);
      return ok({ outcome: 'linked', ref });
    }
    const contact = contacts[0];
    if (contact === undefined) return err(CustomerErrors.LinkContactMissing({ customerId }));
    return ok({ outcome: 'verification_required', ref, contact });
  }

  listLinkedBusinesses(userId: UserId): AsyncResult<LinkedBusiness[]> {
    const rows = [...this.store.customers.values()]
      .filter((c) => isLiveCustomer(c) && c.userId === userId)
      .sort((a, b) => (b.linkedAt?.getTime() ?? 0) - (a.linkedAt?.getTime() ?? 0))
      .map((c) => {
        const org = this.store.organizationRef(c.organizationId);
        return {
          organizationId: c.organizationId,
          organizationSlug: org.slug,
          organizationName: org.name,
          customerId: c.id,
          linkedAt: c.linkedAt ?? c.updatedAt,
        };
      });
    return Promise.resolve(ok(rows));
  }

  private async linkRows(
    rows: readonly CustomerProps[],
    userId: UserId,
    via: LinkVia,
    now: Date,
    meta: UnitOfWorkMeta,
  ): Promise<LinkedRef[]> {
    const events: EventEnvelope[] = [];
    const linked: LinkedRef[] = [];
    for (const row of rows) {
      const aggregate = Customer.rehydrate(row);
      const result = aggregate.link(userId, via, now, {
        eventId: this.deps.ids.next(),
        correlationId: meta.correlationId,
      });
      if (!result.ok) continue;
      this.store.customers.set(row.id, { ...aggregate.snapshot(), version: row.version + 1 });
      events.push(...aggregate.pullEvents());
      linked.push({ organizationId: row.organizationId, customerId: row.id });
    }
    if (this.deps.publisher !== null && events.length > 0)
      await this.deps.publisher.publish(events);
    return linked;
  }
}
