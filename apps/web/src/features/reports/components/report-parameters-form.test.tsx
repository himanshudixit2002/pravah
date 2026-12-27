import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/features/accounting/shared/test-utils';
import { fieldsFromJsonSchema, initialParamValues, toReportParams } from '../model/report-params';
import { ReportParametersForm } from './report-parameters-form';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/app/chai-point/reports/run/sales.top-products',
}));

/** What `z.toJSONSchema(schema, { io: 'input' })` emits for a typical report (see report-params.ts). */
const SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    branchId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] },
    limit: { default: 50, type: 'integer', minimum: 1, maximum: 500 },
    status: { type: 'string', enum: ['active', 'paused'] },
    includeClosing: { default: false, type: 'boolean' },
  },
  required: ['from', 'to'],
};

const BRANCH = '00000000-0000-4000-8000-0000000000d1';

function renderForm(url: Record<string, string> = {}) {
  const fields = fieldsFromJsonSchema(SCHEMA);
  const initial = initialParamValues(fields, url, {
    from: '2026-10-01',
    to: '2026-10-26',
    month: '2026-09',
  });
  return renderWithIntl(
    <ReportParametersForm
      fields={fields}
      initialValues={initial}
      branches={[{ id: BRANCH, name: 'MG Road' }]}
    />,
  );
}

describe('report parameter form generation', { timeout: 20_000 }, () => {
  beforeEach(() => replace.mockReset());

  it('reads every field kind Zod emits, with required flags and defaults', () => {
    expect(fieldsFromJsonSchema(SCHEMA)).toEqual([
      { kind: 'date', name: 'from', required: true, defaultValue: null },
      { kind: 'date', name: 'to', required: true, defaultValue: null },
      { kind: 'branch', name: 'branchId', required: false, defaultValue: null },
      { kind: 'integer', name: 'limit', required: false, min: 1, max: 500, defaultValue: 50 },
      {
        kind: 'enum',
        name: 'status',
        required: false,
        options: ['active', 'paused'],
        defaultValue: null,
      },
      { kind: 'boolean', name: 'includeClosing', required: false, defaultValue: false },
    ]);
    expect(fieldsFromJsonSchema({ type: 'object' })).toEqual([]);
    expect(fieldsFromJsonSchema(null)).toEqual([]);
  });

  it('renders one labelled control per parameter, prefilled from defaults', () => {
    renderForm();
    expect(screen.getByLabelText(/^From/)).toHaveValue('2026-10-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2026-10-26');
    expect(screen.getByLabelText('Rows')).toHaveValue(50);
    expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveTextContent('All branches');
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Any');
    expect(
      screen.getByRole('checkbox', { name: 'Include year-end closing entries' }),
    ).not.toBeChecked();
  });

  it('refuses to run with a missing or out-of-range value and says why', async () => {
    const { user } = renderForm();
    await user.clear(screen.getByLabelText(/^From/));
    await user.clear(screen.getByLabelText('Rows'));
    await user.type(screen.getByLabelText('Rows'), '900');
    await user.click(screen.getByRole('button', { name: 'Run report' }));
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(screen.getByText('Too large')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('runs with the chosen values written to the URL', async () => {
    const { user } = renderForm();
    await user.click(screen.getByRole('combobox', { name: 'Branch' }));
    await user.click(await screen.findByRole('option', { name: 'MG Road' }));
    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'Paused' }));
    await user.click(screen.getByRole('checkbox', { name: 'Include year-end closing entries' }));
    await user.click(screen.getByRole('button', { name: 'Run report' }));
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    const url = new URL(String(replace.mock.calls[0]?.[0]), 'http://localhost');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: '2026-10-01',
      to: '2026-10-26',
      branchId: BRANCH,
      limit: '50',
      status: 'paused',
      includeClosing: 'true',
      run: '1',
    });
  });

  it('turns form values into typed report parameters, leaving empty optional fields out', () => {
    const fields = fieldsFromJsonSchema(SCHEMA);
    expect(
      toReportParams(fields, {
        from: '2026-10-01',
        to: '2026-10-26',
        branchId: '',
        limit: '25',
        status: '',
        includeClosing: 'false',
      }),
    ).toEqual({ from: '2026-10-01', to: '2026-10-26', limit: 25, includeClosing: false });
  });

  it('prefers values from the URL, so a shared link reruns the same report', () => {
    renderForm({ from: '2026-04-01', status: 'active' });
    expect(screen.getByLabelText(/^From/)).toHaveValue('2026-04-01');
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Active');
  });
});
