import { Money, asId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { unsafeLocalDate } from '../../domain/local-date';
import {
  REPORT_READY_TEMPLATE,
  type CashPositionSource,
  type ReportDeliveryPort,
  type ReportFileStore,
  type ReportRenderer,
} from '../../domain/ports';
import { reportTable } from '../../domain/report-table';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

const table = reportTable(
  [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'amount', label: 'Amount', type: 'money' },
  ],
  [
    { name: 'Masala chai', amount: Money.of(11_800, 'INR') },
    { name: '=cmd', amount: Money.of(-500, 'INR') },
  ],
  { name: 'Total', amount: Money.of(11_300, 'INR') },
);

/** Every export renderer: non-empty content, a content type and a file extension, deterministically. */
export function reportRendererContract(
  factory: () => ReportRenderer | Promise<ReportRenderer>,
): void {
  it('renders a table to a named, typed document', async () => {
    const renderer = await factory();
    const meta = { title: 'Contract', generatedAt: new Date('2026-10-26T06:30:00.000Z') };
    const rendered = renderer.render(table, meta);
    expect(rendered.ok).toBe(true);
    if (!rendered.ok) return;
    expect(rendered.value.content.length).toBeGreaterThan(0);
    expect(rendered.value.contentType).toMatch(/^[a-z]+\/[a-z0-9.+-]+/);
    expect(rendered.value.extension).toMatch(/^[a-z0-9]{2,5}$/);
    expect(renderer.render(table, meta)).toEqual(rendered);
  });
}

/** Where generated files go: each save returns a new file id. */
export function reportFileStoreContract(
  factory: () => ReportFileStore | Promise<ReportFileStore>,
): void {
  it('stores files and returns distinct ids', async () => {
    const store = await factory();
    const file = {
      organizationId: ORG,
      reportId: 'sales.daily-summary',
      fileName: 'a.csv',
      contentType: 'text/csv',
      content: 'x',
    };
    const first = await store.save(file);
    const second = await store.save({ ...file, fileName: 'b.csv' });
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) expect(first.value).not.toBe(second.value);
  });
}

/** Scheduled delivery: accepts a well-formed delivery. */
export function reportDeliveryContract(
  factory: () => ReportDeliveryPort | Promise<ReportDeliveryPort>,
): void {
  it('delivers a ready report to its recipients', async () => {
    const delivery = await factory();
    const sent = await delivery.deliver({
      templateKey: REPORT_READY_TEMPLATE,
      organizationId: ORG,
      scheduleId: asId<'ReportScheduleId'>('11111111-0000-4000-8000-000000000001'),
      reportId: 'sales.daily-summary',
      reportTitle: 'Daily sales summary',
      recipients: ['ca@example.com'],
      fileId: asId<'FileId'>('22222222-0000-4000-8000-000000000001'),
      fileName: 'daily.csv',
      format: 'csv',
      rowCount: 3,
      generatedAt: new Date('2026-10-26T06:30:00.000Z'),
    });
    expect(sent.ok).toBe(true);
  });
}

/**
 * Cash and bank balances: `null` when nothing is known for the organization, otherwise a Money.
 * `seed` lets the suite give the adapter a balance on `2026-10-20` when the adapter supports it.
 */
export function cashPositionSourceContract(
  factory: () => CashPositionSource | Promise<CashPositionSource>,
  seed?: (source: CashPositionSource) => void,
): void {
  it('answers null or a money amount, never an error, for a known organization', async () => {
    const source = await factory();
    seed?.(source);
    const balance = await source.cashAndBankBalance(ORG, unsafeLocalDate('2026-10-26'));
    expect(balance.ok).toBe(true);
    if (balance.ok && balance.value !== null) expect(balance.value).toBeInstanceOf(Money);
  });
}
