import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/features/company/shared/test-utils';
import { KpiCards } from './kpi-cards';
import { type KpiView } from './kpi-view';

const view = (patch: Partial<KpiView>): KpiView => ({
  key: 'sales',
  unit: 'money',
  currency: 'INR',
  value: 12345650,
  deltaPercent: 12.5,
  trend: 'up',
  invert: false,
  sparkline: [],
  unavailableReason: null,
  ...patch,
});

function cardOf(label: string): HTMLElement {
  const title = screen.getByText(label);
  const card = title.closest('[class*="rounded"]');
  if (!(card instanceof HTMLElement)) throw new Error(`no card for ${label}`);
  return card;
}

describe('KpiCards', () => {
  it('shows the amount in rupees with Indian grouping and the change as a signed percentage', () => {
    renderWithIntl(<KpiCards views={[view({})]} />);
    const card = within(cardOf('Sales'));
    expect(card.getAllByText('₹1,23,456.50').length).toBeGreaterThan(0);
    const delta = card.getByText('+12.5%');
    expect(delta).toHaveClass('text-success');
    expect(card.getByText('vs previous period')).toBeInTheDocument();
  });

  it('shows a rise in expenses as bad news and a fall as good news', () => {
    renderWithIntl(
      <KpiCards
        views={[
          view({ key: 'expenses', invert: true, deltaPercent: 8, trend: 'up' }),
          view({ key: 'payables', invert: true, deltaPercent: -4.5, trend: 'down' }),
        ]}
      />,
    );
    expect(within(cardOf('Expenses')).getByText('+8%')).toHaveClass('text-destructive');
    expect(within(cardOf('Payables')).getByText('-4.5%')).toHaveClass('text-success');
  });

  it('says "new" when the previous period had nothing, and counts without a currency', () => {
    renderWithIntl(
      <KpiCards views={[view({ key: 'newCustomers', unit: 'count', value: 120000, trend: 'new', deltaPercent: null })]} />,
    );
    const card = within(cardOf('New customers'));
    expect(card.getAllByText('1,20,000').length).toBeGreaterThan(0);
    expect(card.getByText('New')).toBeInTheDocument();
  });

  it('explains why a card has no value', () => {
    renderWithIntl(
      <KpiCards
        views={[view({ key: 'cashAndBank', value: null, deltaPercent: null, trend: null, unavailableReason: 'no_source' })]}
      />,
    );
    const card = within(cardOf('Cash and bank'));
    expect(card.getByText('—')).toBeInTheDocument();
    expect(card.getByText('Appears once accounting is set up.')).toBeInTheDocument();
  });
});
