import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import {
  type BlocklistKind,
  type CaptchaOutcome,
  type CaptchaVerifier,
  type ClaimEvidenceFiles,
  type ClaimantResolver,
  type CodeExportStore,
  type CustomerFactsSource,
  type CustomerProfileFacts,
  type FraudBlocklist,
  type InvoiceLookup,
  type InvoiceOcr,
  type InvoiceQrVerifier,
  type InvoiceSnapshot,
  type OcrInvoiceDetails,
  type RiskSignalInput,
  type RiskSignalReporter,
} from '../domain/ports';
import { type ClaimId, type CodeJobId } from '../domain/types';

/**
 * In-memory stand-ins for the ports other modules and external services implement. Tests, demos and
 * other modules' tests seed them; production composition uses the adapters in `integrations.ts`.
 */
export class InMemoryInvoiceLookup implements InvoiceLookup {
  private readonly invoices = new Map<string, InvoiceSnapshot>();

  add(invoice: InvoiceSnapshot): void {
    this.invoices.set(invoice.id, invoice);
  }

  byId(organizationId: OrganizationId, invoiceId: string): AsyncResult<InvoiceSnapshot | null> {
    const invoice = this.invoices.get(invoiceId);
    return Promise.resolve(ok(invoice?.organizationId === organizationId ? invoice : null));
  }

  byNumber(organizationId: OrganizationId, invoiceNumber: string): AsyncResult<InvoiceSnapshot | null> {
    const wanted = invoiceNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const invoice = [...this.invoices.values()].find(
      (i) => i.organizationId === organizationId && i.number.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === wanted,
    );
    return Promise.resolve(ok(invoice ?? null));
  }
}

/** QR payloads the test knows to be validly signed. */
export class InMemoryInvoiceQrVerifier implements InvoiceQrVerifier {
  private readonly tokens = new Map<string, { organizationId: OrganizationId; invoiceId: string }>();

  register(payload: string, organizationId: OrganizationId, invoiceId: string): void {
    this.tokens.set(payload, { organizationId, invoiceId });
  }

  verify(payload: string): AsyncResult<{ organizationId: OrganizationId; invoiceId: string } | null> {
    return Promise.resolve(ok(this.tokens.get(payload) ?? null));
  }
}

export class InMemoryCustomerFacts implements CustomerFactsSource {
  private readonly profiles = new Map<string, CustomerProfileFacts>();
  /** merged loser → survivor, as the customers module resolves `merged_into_id`. */
  private readonly merged = new Map<string, CustomerId>();

  set(organizationId: OrganizationId, profile: CustomerProfileFacts): void {
    this.profiles.set(`${organizationId}:${profile.customerId}`, profile);
  }

  merge(loser: CustomerId, survivor: CustomerId): void {
    this.merged.set(loser, survivor);
  }

  forCustomer(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerProfileFacts | null> {
    const resolved = this.merged.get(customerId) ?? customerId;
    const profile = this.profiles.get(`${organizationId}:${resolved}`);
    return Promise.resolve(
      ok(profile ?? { customerId: resolved, segmentIds: [], segmentKeys: [], birthday: null, linkedUserId: null }),
    );
  }
}

export class InMemoryClaimantResolver implements ClaimantResolver {
  private readonly links = new Map<string, CustomerId>();

  link(organizationId: OrganizationId, userId: UserId, customerId: CustomerId): void {
    this.links.set(`${organizationId}:${userId}`, customerId);
  }

  customerFor(organizationId: OrganizationId, userId: UserId): AsyncResult<CustomerId | null> {
    return Promise.resolve(ok(this.links.get(`${organizationId}:${userId}`) ?? null));
  }
}

/** Claim uploads: files a user uploaded for a business (`claim_upload`, ready). */
export class InMemoryClaimEvidenceFiles implements ClaimEvidenceFiles {
  private readonly uploads = new Set<string>();
  readonly attached = new Map<string, ClaimId>();

  upload(organizationId: OrganizationId, userId: UserId, fileId: string): void {
    this.uploads.add(`${organizationId}:${userId}:${fileId}`);
  }

  verify(organizationId: OrganizationId, userId: UserId, fileIds: readonly string[]): AsyncResult<void> {
    const missing = fileIds.filter((id) => !this.uploads.has(`${organizationId}:${userId}:${id}`));
    return Promise.resolve(missing.length === 0 ? ok() : err(CommonErrors.NotFound({ fileIds: missing })));
  }

  attach(fileIds: readonly string[], claimId: ClaimId): AsyncResult<void> {
    for (const id of fileIds) this.attached.set(id, claimId);
    return Promise.resolve(ok());
  }
}

export class InMemoryCodeExportStore implements CodeExportStore {
  readonly files = new Map<string, { organizationId: OrganizationId; jobId: CodeJobId; fileName: string; csv: string }>();

  constructor(private readonly nextId: () => string) {}

  store(organizationId: OrganizationId, jobId: CodeJobId, fileName: string, csv: string): AsyncResult<string> {
    const id = this.nextId();
    this.files.set(id, { organizationId, jobId, fileName, csv });
    return Promise.resolve(ok(id));
  }
}

/** Local CAPTCHA: `pass` (or any token in `accepted`) succeeds, everything else fails. */
export class MockCaptchaVerifier implements CaptchaVerifier {
  readonly checked: { token: string; remoteIp: string | null }[] = [];

  constructor(private readonly accepted: readonly string[] = ['pass']) {}

  verify(token: string, remoteIp: string | null): AsyncResult<CaptchaOutcome> {
    this.checked.push({ token, remoteIp });
    return Promise.resolve(
      ok(this.accepted.includes(token) ? { success: true, errorCodes: [] } : { success: false, errorCodes: ['invalid-input-response'] }),
    );
  }
}

export class InMemoryFraudBlocklist implements FraudBlocklist {
  private readonly entries: { entryId: string; kind: BlocklistKind; value: string; reason: string }[] = [];

  block(kind: BlocklistKind, value: string, reason = 'fraud'): void {
    this.entries.push({ entryId: `block-${this.entries.length + 1}`, kind, value, reason });
  }

  match(candidates: readonly { readonly kind: BlocklistKind; readonly value: string }[]) {
    return Promise.resolve(ok(this.entries.filter((e) => candidates.some((c) => c.kind === e.kind && c.value === e.value))));
  }
}

export class InMemoryRiskSignalReporter implements RiskSignalReporter {
  readonly signals: RiskSignalInput[] = [];

  record(signal: RiskSignalInput): AsyncResult<unknown> {
    const duplicate = signal.dedupeKey !== undefined && signal.dedupeKey !== null && this.signals.some((s) => s.dedupeKey === signal.dedupeKey);
    if (!duplicate) this.signals.push(signal);
    return Promise.resolve(ok(signal));
  }
}

/** The "designed now, built later" OCR: extracts nothing until a provider adapter exists. */
export class MockInvoiceOcr implements InvoiceOcr {
  extract(_fileId: string): AsyncResult<OcrInvoiceDetails | null> {
    return Promise.resolve(ok(null));
  }
}
